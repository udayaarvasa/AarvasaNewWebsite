import { Vec3, type Entity } from "playcanvas";
import type { ViewerControls } from "./scene-content";

const DEG = Math.PI / 180;
const MIN_PITCH = 5 * DEG;
const MAX_PITCH = 80 * DEG;
const KEY_ROTATE = 8 * DEG;
const KEY_ZOOM = 1.15;
/** Keyboard pan per arrow press, as a fraction of the visible height. */
const KEY_PAN = 0.08;
const AUTO_ROTATE_SPEED = 10 * DEG; // radians per second
const DAMPING = 14; // higher settles faster
const SETTLED = 1e-4;
/** Wheel zoom per pixel of scroll; a trackpad pinch (ctrl + wheel) sends small deltas, so it is amplified. */
const WHEEL_ZOOM = 0.0015;
const PINCH_WHEEL_GAIN = 6;
/** Field of view assumed when the camera has none (tests). */
const FALLBACK_FOV = 40;

type Pose = { yaw: number; pitch: number; distance: number };

/** Opening pose and limits for `frame`; distances are multiples of the content's radius. Defaults suit a standalone model. */
export type OrbitFraming = {
  yawDeg: number;
  pitchDeg: number;
  distanceFactor: number;
  minPitchDeg: number;
  maxPitchDeg: number;
  minDistanceFactor: number;
  maxDistanceFactor: number;
};

/**
 * The content's own axis-aligned box. With it, the camera may come right up to
 * the surface but never inside it, the orbit centre cannot be panned away from
 * the content, and the clip planes follow the camera instead of being fixed.
 */
export type OrbitBounds = { center: Vec3; halfExtents: Vec3 };

const MODEL_FRAMING: OrbitFraming = {
  yawDeg: 35,
  pitchDeg: 25,
  distanceFactor: 2.8,
  minPitchDeg: MIN_PITCH / DEG,
  maxPitchDeg: MAX_PITCH / DEG,
  minDistanceFactor: 0.6,
  maxDistanceFactor: 8,
};

/**
 * Closest approach to the orbit centre when the content's box is known. The box
 * keeps the camera outside the content, so the centre-based limit can be small:
 * this is what lets a visitor get close enough to read a facade.
 */
const BOUNDED_MIN_DISTANCE_FACTOR = 0.02;
/** How far outside the box the camera stops, as a fraction of the content's radius. */
const SURFACE_MARGIN = 0.02;
/** How far the orbit centre may be panned beyond the box, as a fraction of the radius. */
const PAN_SLACK = 0.5;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Unit vector from the orbit centre towards the camera for a yaw and pitch. */
export function orbitOffset(yaw: number, pitch: number): [number, number, number] {
  return [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
}

/**
 * Where a ray from `origin` along `direction` leaves an axis-aligned box, as a
 * multiple of `direction`, or null when it misses the box or the box is behind it.
 */
export function rayBoxExit(origin: readonly number[], direction: readonly number[], min: readonly number[], max: readonly number[]): number | null {
  let tEnter = -Infinity;
  let tExit = Infinity;
  for (let axis = 0; axis < 3; axis++) {
    const o = origin[axis];
    const d = direction[axis];
    if (Math.abs(d) < 1e-12) {
      if (o < min[axis] || o > max[axis]) return null;
      continue;
    }
    let t0 = (min[axis] - o) / d;
    let t1 = (max[axis] - o) / d;
    if (t0 > t1) [t0, t1] = [t1, t0];
    tEnter = Math.max(tEnter, t0);
    tExit = Math.min(tExit, t1);
    if (tEnter > tExit) return null;
  }
  return tExit > 0 ? tExit : null;
}

/**
 * Orbit camera driven by pointer events (mouse, pen, touch and pinch), the
 * wheel, and the keyboard. It only reports changes; the engine decides when to
 * render, so an idle viewer costs nothing.
 *
 * - Drag orbits. Right-drag, or Shift/Ctrl/⌘ + drag, pans; two fingers pinch
 *   to zoom and move together to pan.
 * - The wheel and the pinch zoom towards the point under the pointer, not the
 *   middle of the model, so any part of it can be approached.
 * - Arrow keys orbit, Shift + arrow keys pan, + and − zoom.
 * - With the content's box (`frame(…, bounds)`), the camera stops at its
 *   surface instead of passing through it, and the clip planes follow the
 *   camera so nothing close up is cut away.
 */
export class OrbitControls implements ViewerControls {
  private readonly target = new Vec3();
  private readonly goalTarget = new Vec3();
  private readonly homeTarget = new Vec3();
  private readonly current: Pose = { yaw: 35 * DEG, pitch: 25 * DEG, distance: 6 };
  private readonly goal: Pose = { ...this.current };
  private home: Pose = { ...this.current };
  private minDistance = 0.5;
  private maxDistance = 50;
  private minPitch = MIN_PITCH;
  private maxPitch = MAX_PITCH;
  private radius = 1;
  /** The content's box, when known: [min, max] per axis. */
  private box: { min: [number, number, number]; max: [number, number, number] } | null = null;
  private dynamicClip = false;

  private readonly pointers = new Map<number, { x: number; y: number; pan: boolean }>();
  private pinchDistance = 0;
  private pinchCentre: { x: number; y: number } | null = null;
  private autoRotate = false;
  private reducedMotion = false;

  /** Set by the model loader: the width class the opening view was chosen for (framing.ts). */
  framedFor?: "narrow" | "wide";
  framingSettled = true;
  private moved = false;
  /** True once anything but frame() has moved the camera. */
  get interacted(): boolean {
    return this.moved;
  }

  private readonly camera: Entity;
  private readonly element: HTMLElement;
  private readonly onChange: () => void;

  // Plain assignments rather than parameter properties, so the class also runs
  // under Node's type stripping (test/orbit-controls.test.ts).
  constructor(camera: Entity, element: HTMLElement, onChange: () => void) {
    this.camera = camera;
    this.element = element;
    this.onChange = onChange;
    element.addEventListener("pointerdown", this.onPointerDown);
    element.addEventListener("pointermove", this.onPointerMove);
    element.addEventListener("pointerup", this.onPointerUp);
    element.addEventListener("pointercancel", this.onPointerUp);
    // Non-passive so the page does not scroll while zooming the model.
    element.addEventListener("wheel", this.onWheel, { passive: false });
    element.addEventListener("keydown", this.onKeyDown);
    // Right-drag pans, so the context menu must not open over the model.
    element.addEventListener("contextmenu", this.onContextMenu);
    this.apply();
  }

  /** True while the camera still has somewhere to go, so frames are needed. */
  get isMoving(): boolean {
    if (this.autoRotateActive) return true;
    return (
      Math.abs(this.goal.yaw - this.current.yaw) > SETTLED ||
      Math.abs(this.goal.pitch - this.current.pitch) > SETTLED ||
      Math.abs(this.goal.distance - this.current.distance) > SETTLED * Math.max(1, this.radius) ||
      this.goalTarget.distance(this.target) > SETTLED * Math.max(1, this.radius)
    );
  }

  private get autoRotateActive(): boolean {
    return this.autoRotate && !this.reducedMotion && this.pointers.size === 0;
  }

  setMotion(autoRotate: boolean, reducedMotion: boolean): void {
    this.autoRotate = autoRotate;
    this.reducedMotion = reducedMotion;
    this.onChange();
  }

  /**
   * Centres the orbit on content and makes that framing the reset pose.
   *
   * `bounds` is the content's measured box. Given it, the closest approach is
   * set by the box rather than by a fixed fraction of the radius, and the clip
   * planes follow the camera (the engine's fixed ones assume a far camera).
   */
  frame(center: Vec3, radius: number, framing: Partial<OrbitFraming> = {}, bounds?: OrbitBounds): void {
    const f = { ...MODEL_FRAMING, ...(bounds ? { minDistanceFactor: BOUNDED_MIN_DISTANCE_FACTOR } : {}), ...framing };
    this.radius = Math.max(radius, 1e-6);
    this.target.copy(center);
    this.goalTarget.copy(center);
    this.homeTarget.copy(center);
    this.minDistance = this.radius * f.minDistanceFactor;
    this.maxDistance = this.radius * f.maxDistanceFactor;
    this.minPitch = f.minPitchDeg * DEG;
    this.maxPitch = f.maxPitchDeg * DEG;
    if (bounds) {
      const { center: c, halfExtents: h } = bounds;
      this.box = { min: [c.x - h.x, c.y - h.y, c.z - h.z], max: [c.x + h.x, c.y + h.y, c.z + h.z] };
      this.dynamicClip = true;
    } else {
      this.box = null;
      this.dynamicClip = false;
    }
    const pitch = clamp(f.pitchDeg * DEG, this.minPitch, this.maxPitch);
    this.home = { yaw: f.yawDeg * DEG, pitch, distance: this.clampDistance(this.radius * f.distanceFactor, f.yawDeg * DEG, pitch, center) };
    Object.assign(this.goal, this.home);
    Object.assign(this.current, this.home);
    this.apply();
    this.onChange();
  }

  reset(): void {
    this.moved = true;
    // Keep yaw continuous so damping takes the short way round.
    const turns = Math.round((this.current.yaw - this.home.yaw) / (2 * Math.PI));
    Object.assign(this.goal, this.home, { yaw: this.home.yaw + turns * 2 * Math.PI });
    this.goalTarget.copy(this.homeTarget);
    this.onChange();
  }

  setView(yawDeg: number, pitchDeg: number): void {
    this.moved = true;
    // Take the short way round from wherever the camera is now.
    const target = yawDeg * DEG;
    const turns = Math.round((this.current.yaw - target) / (2 * Math.PI));
    this.goal.yaw = target + turns * 2 * Math.PI;
    this.goal.pitch = clamp(pitchDeg * DEG, this.minPitch, this.maxPitch);
    // A named view is of the whole content: back to the opening centre and distance.
    this.goalTarget.copy(this.homeTarget);
    this.goal.distance = this.clampDistance(this.home.distance, this.goal.yaw, this.goal.pitch, this.homeTarget);
    this.onChange();
  }

  /**
   * Eases the orbit onto a part of the content (e.g. one floor): its centre
   * becomes the orbit centre and the camera comes to `distance` from it, keeping
   * the current direction. Orbit, zoom, pan and reset all keep working.
   */
  focus(center: Vec3, distance: number): void {
    this.moved = true;
    this.goalTarget.copy(center);
    this.clampTarget(this.goalTarget);
    this.goal.distance = this.clampDistance(distance, this.goal.yaw, this.goal.pitch, this.goalTarget);
    this.onChange();
  }

  update(dt: number): void {
    if (this.autoRotateActive) this.goal.yaw += AUTO_ROTATE_SPEED * dt;

    // Reduced motion: jump straight to the goal instead of easing.
    const t = this.reducedMotion ? 1 : 1 - Math.exp(-DAMPING * dt);
    this.current.yaw += (this.goal.yaw - this.current.yaw) * t;
    this.current.pitch += (this.goal.pitch - this.current.pitch) * t;
    this.current.distance += (this.goal.distance - this.current.distance) * t;
    this.target.lerp(this.target, this.goalTarget, t);
    // The eased pose may cut a corner the goal does not: keep the camera outside the box on the way.
    this.current.distance = this.clampDistance(this.current.distance, this.current.yaw, this.current.pitch, this.target);
    this.apply();
  }

  destroy(): void {
    const el = this.element;
    el.removeEventListener("pointerdown", this.onPointerDown);
    el.removeEventListener("pointermove", this.onPointerMove);
    el.removeEventListener("pointerup", this.onPointerUp);
    el.removeEventListener("pointercancel", this.onPointerUp);
    el.removeEventListener("wheel", this.onWheel);
    el.removeEventListener("keydown", this.onKeyDown);
    el.removeEventListener("contextmenu", this.onContextMenu);
    this.pointers.clear();
  }

  zoomBy(factor: number): void {
    this.zoom(factor);
  }

  /** Pans by a distance on screen, in CSS pixels (right and down are positive). */
  panBy(dxPx: number, dyPx: number): void {
    this.moved = true;
    const scale = this.worldPerPixel();
    const [rx, ry, rz] = this.rightVector(this.goal.yaw);
    const [ux, uy, uz] = this.upVector(this.goal.yaw, this.goal.pitch);
    // Dragging right moves the content right, so the orbit centre moves left.
    this.goalTarget.x += (-dxPx * rx + dyPx * ux) * scale;
    this.goalTarget.y += (-dxPx * ry + dyPx * uy) * scale;
    this.goalTarget.z += (-dxPx * rz + dyPx * uz) * scale;
    this.clampTarget(this.goalTarget);
    this.goal.distance = this.clampDistance(this.goal.distance, this.goal.yaw, this.goal.pitch, this.goalTarget);
    this.onChange();
  }

  /** The camera's current pose, for tests and diagnostics. */
  get state(): { target: [number, number, number]; yawDeg: number; pitchDeg: number; distance: number; minDistance: number; maxDistance: number } {
    return {
      target: [this.target.x, this.target.y, this.target.z],
      yawDeg: this.current.yaw / DEG,
      pitchDeg: this.current.pitch / DEG,
      distance: this.current.distance,
      minDistance: this.minDistance,
      maxDistance: this.maxDistance,
    };
  }

  private apply(): void {
    const { yaw, pitch, distance } = this.current;
    const [ox, oy, oz] = orbitOffset(yaw, pitch);
    const x = this.target.x + ox * distance;
    const y = this.target.y + oy * distance;
    const z = this.target.z + oz * distance;
    this.camera.setPosition(x, y, z);
    this.camera.lookAt(this.target);

    // Clip planes follow the camera: a near plane sized for a far camera cuts
    // away a facade the visitor has come close to, and one sized for a close
    // camera wastes depth precision from far away.
    const cam = this.camera.camera;
    if (this.dynamicClip && cam && this.box) {
      const gap = this.distanceToBox(x, y, z);
      cam.nearClip = clamp(gap * 0.4, this.radius * 5e-4, Math.max(this.radius * 5e-4, distance * 0.2));
      cam.farClip = distance + this.radius * 4;
    }
  }

  /** Distance from a point to the content's box; 0 inside it. */
  private distanceToBox(x: number, y: number, z: number): number {
    if (!this.box) return Infinity;
    const { min, max } = this.box;
    const dx = Math.max(min[0] - x, 0, x - max[0]);
    const dy = Math.max(min[1] - y, 0, y - max[1]);
    const dz = Math.max(min[2] - z, 0, z - max[2]);
    return Math.hypot(dx, dy, dz);
  }

  /** A distance within the limits, and far enough along this direction to be outside the content's box. */
  private clampDistance(distance: number, yaw: number, pitch: number, target: Vec3): number {
    let min = this.minDistance;
    if (this.box) {
      const exit = rayBoxExit([target.x, target.y, target.z], orbitOffset(yaw, pitch), this.box.min, this.box.max);
      if (exit !== null) min = Math.max(min, exit + this.radius * SURFACE_MARGIN);
    }
    return clamp(distance, min, Math.max(min, this.maxDistance));
  }

  /** Keeps the orbit centre on or near the content, so it can never be lost off screen. */
  private clampTarget(target: Vec3): void {
    if (!this.box) return;
    const slack = this.radius * PAN_SLACK;
    target.x = clamp(target.x, this.box.min[0] - slack, this.box.max[0] + slack);
    target.y = clamp(target.y, this.box.min[1] - slack, this.box.max[1] + slack);
    target.z = clamp(target.z, this.box.min[2] - slack, this.box.max[2] + slack);
  }

  private fovRadians(): number {
    return (this.camera.camera?.fov ?? FALLBACK_FOV) * DEG;
  }

  /** World units per CSS pixel at the orbit centre. */
  private worldPerPixel(): number {
    const height = Math.max(this.element.clientHeight || 0, 1);
    return (2 * this.goal.distance * Math.tan(this.fovRadians() / 2)) / height;
  }

  private rightVector(yaw: number): [number, number, number] {
    return [Math.cos(yaw), 0, -Math.sin(yaw)];
  }

  private upVector(yaw: number, pitch: number): [number, number, number] {
    return [-Math.sin(pitch) * Math.sin(yaw), Math.cos(pitch), -Math.sin(pitch) * Math.cos(yaw)];
  }

  private rotate(dYaw: number, dPitch: number): void {
    this.moved = true;
    this.goal.yaw += dYaw;
    this.goal.pitch = clamp(this.goal.pitch + dPitch, this.minPitch, this.maxPitch);
    this.goal.distance = this.clampDistance(this.goal.distance, this.goal.yaw, this.goal.pitch, this.goalTarget);
    this.onChange();
  }

  /**
   * Zooms by `factor` (< 1 is closer). Given a point on the element (CSS pixels
   * from its top-left corner), the point under it stays under it, so zooming
   * approaches what the visitor is pointing at.
   */
  private zoom(factor: number, at?: { x: number; y: number }): void {
    this.moved = true;
    const before = this.goal.distance;
    const after = this.clampDistance(before * factor, this.goal.yaw, this.goal.pitch, this.goalTarget);
    const width = this.element.clientWidth || 0;
    const height = this.element.clientHeight || 0;
    if (at && width > 0 && height > 0 && before > 0) {
      const halfHeight = before * Math.tan(this.fovRadians() / 2);
      const halfWidth = halfHeight * (width / height);
      const nx = (at.x / width) * 2 - 1;
      const ny = 1 - (at.y / height) * 2;
      const [rx, ry, rz] = this.rightVector(this.goal.yaw);
      const [ux, uy, uz] = this.upVector(this.goal.yaw, this.goal.pitch);
      // The point under the pointer, on the plane through the orbit centre facing the camera.
      const px = this.goalTarget.x + rx * nx * halfWidth + ux * ny * halfHeight;
      const py = this.goalTarget.y + ry * nx * halfWidth + uy * ny * halfHeight;
      const pz = this.goalTarget.z + rz * nx * halfWidth + uz * ny * halfHeight;
      const k = after / before;
      this.goalTarget.set(px + (this.goalTarget.x - px) * k, py + (this.goalTarget.y - py) * k, pz + (this.goalTarget.z - pz) * k);
      this.clampTarget(this.goalTarget);
    }
    this.goal.distance = this.clampDistance(after, this.goal.yaw, this.goal.pitch, this.goalTarget);
    this.onChange();
  }

  private local(e: { clientX: number; clientY: number }): { x: number; y: number } {
    const rect = typeof this.element.getBoundingClientRect === "function" ? this.element.getBoundingClientRect() : { left: 0, top: 0 };
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private readonly onContextMenu = (e: Event) => e.preventDefault();

  private readonly onPointerDown = (e: PointerEvent) => {
    try {
      this.element.setPointerCapture(e.pointerId);
    } catch {
      // A synthetic or already-released pointer cannot be captured; the drag still works without it.
    }
    const pan = e.button === 2 || e.shiftKey || e.ctrlKey || e.metaKey;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, pan });
    this.pinchDistance = 0;
    this.pinchCentre = null;
  };

  private readonly onPointerMove = (e: PointerEvent) => {
    const previous = this.pointers.get(e.pointerId);
    if (!previous) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, pan: previous.pan });

    if (this.pointers.size === 1) {
      const dx = e.clientX - previous.x;
      const dy = e.clientY - previous.y;
      if (previous.pan) {
        this.panBy(dx, dy);
      } else {
        // A drag across the full canvas height turns the view half a revolution.
        const scale = Math.PI / Math.max(this.element.clientHeight, 1);
        this.rotate(-dx * scale, dy * scale);
      }
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const spread = Math.hypot(a.x - b.x, a.y - b.y);
      const centre = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      // Two fingers moving together pan; spreading or pinching zooms about the point between them.
      if (this.pinchCentre) this.panBy(centre.x - this.pinchCentre.x, centre.y - this.pinchCentre.y);
      if (this.pinchDistance > 0 && spread > 0) this.zoom(this.pinchDistance / spread, this.local({ clientX: centre.x, clientY: centre.y }));
      this.pinchDistance = spread;
      this.pinchCentre = centre;
    }
  };

  private readonly onPointerUp = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    this.pinchDistance = 0;
    this.pinchCentre = null;
    // Resumes auto-rotate, if enabled, once the last finger lifts.
    this.onChange();
  };

  private readonly onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const pixels = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 16 : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? e.deltaY * 400 : e.deltaY;
    this.zoom(Math.exp(pixels * WHEEL_ZOOM * (e.ctrlKey ? PINCH_WHEEL_GAIN : 1)), this.local(e));
  };

  private readonly onKeyDown = (e: KeyboardEvent) => {
    const pan = e.shiftKey ? Math.max(this.element.clientHeight, 1) * KEY_PAN : 0;
    switch (e.key) {
      case "ArrowLeft":
        if (pan) this.panBy(pan, 0);
        else this.rotate(KEY_ROTATE, 0);
        break;
      case "ArrowRight":
        if (pan) this.panBy(-pan, 0);
        else this.rotate(-KEY_ROTATE, 0);
        break;
      case "ArrowUp":
        if (pan) this.panBy(0, pan);
        else this.rotate(0, KEY_ROTATE);
        break;
      case "ArrowDown":
        if (pan) this.panBy(0, -pan);
        else this.rotate(0, -KEY_ROTATE);
        break;
      case "+":
      case "=":
        this.zoom(1 / KEY_ZOOM);
        break;
      case "-":
      case "_":
        this.zoom(KEY_ZOOM);
        break;
      case "Home":
      case "0":
        this.reset();
        break;
      default:
        return;
    }
    e.preventDefault();
  };
}
