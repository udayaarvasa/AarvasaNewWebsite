import { directionVector, headingOf } from "../viewer/panorama-math.ts";

/**
 * Sample rooms for the development tour: a 360° image rendered from a simple
 * scene — a box room, the doors and windows stated for it, and box furniture —
 * seen from a stated camera position, lit by daylight through its windows and
 * a few ceiling downlights.
 *
 * Synthetic by design. The room sizes are the TEST-TOWER fixture's own
 * (invented) outlines, so the panorama, the floor plan, the minimap and the
 * dollhouse agree with one another; none of it depicts a real home, and every
 * image carries that statement across it. The furniture is generic and
 * illustrative. It exists so the tour engine can be exercised with something
 * that reads as rooms, and is replaced by approved 360° captures (or panoramas
 * rendered from verified geometry) without changing the viewer.
 *
 * Pure: /labs/panoramas renders the pixels with this and encodes them; the
 * tour manifest uses `openingHeading` to aim hotspots at doors.
 */

export type RGB = readonly [number, number, number];

/** Walls by the side of the room they face: north is −Z (yaw 0), east is +X. */
export type RoomWall = "north" | "south" | "east" | "west";

export type RoomOpening = {
  wall: RoomWall;
  kind: "door" | "window";
  /** Centre along the wall, metres from its west or north end. */
  center: number;
  width: number;
  bottom: number;
  top: number;
};

/** Surface finishes the renderer knows. Illustrative only. */
export type Finish = "oak" | "fabric" | "linen" | "walnut" | "stone" | "rug" | "mirror" | "metal" | "plaster" | "tile" | "curtain";

/** One piece of furniture: an axis-aligned box in room metres (x west→east, y up, z north→south). */
export type RoomItem = { min: readonly [number, number, number]; max: readonly [number, number, number]; finish: Finish; colour: RGB };

export type SampleRoom = {
  /** Interior size: x (west→east), z (north→south), height. */
  width: number;
  depth: number;
  height: number;
  /** Camera position on the floor, metres from the north-west corner, at eye height. */
  eye: { x: number; z: number };
  eyeHeight?: number;
  /** Heading to face on entering, when walking straight in would face a wall or a cupboard at close range. */
  arrivalYawDeg?: number;
  floor: RGB;
  wall: RGB;
  /** "oak" boards, or large-format "tile". */
  floorFinish?: "oak" | "tile";
  openings: readonly RoomOpening[];
  furniture?: readonly RoomItem[];
  /** Ceiling downlights, metres from the north-west corner. */
  downlights?: readonly { x: number; z: number }[];
};

const EYE_HEIGHT = 1.5;

type Vec = [number, number, number];
type Hit = { t: number; p: Vec; n: Vec; surface: "floor" | "ceiling" | "wall" | "item"; wall?: RoomWall; item?: RoomItem };

/** Deterministic value noise in [0, 1), for grain and texture. */
function hash(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy);
  const b = hash(ix + 1, iy);
  const c = hash(ix, iy + 1);
  const d = hash(ix + 1, iy + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Slab test against a box; the entry distance and the face normal, or null. */
function rayBox(o: Vec, d: Vec, item: RoomItem, tMax: number): { t: number; n: Vec } | null {
  let tEnter = -Infinity;
  let tExit = Infinity;
  let axis = 0;
  let sign = 1;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-12) {
      if (o[a] < item.min[a] || o[a] > item.max[a]) return null;
      continue;
    }
    const t0 = (item.min[a] - o[a]) / d[a];
    const t1 = (item.max[a] - o[a]) / d[a];
    const near = Math.min(t0, t1);
    const far = Math.max(t0, t1);
    if (near > tEnter) {
      tEnter = near;
      axis = a;
      sign = d[a] > 0 ? -1 : 1;
    }
    tExit = Math.min(tExit, far);
    if (tEnter > tExit) return null;
  }
  if (tEnter <= 1e-6 || tEnter >= tMax) return null;
  const n: Vec = [0, 0, 0];
  n[axis] = sign;
  return { t: tEnter, n };
}

function trace(room: SampleRoom, o: Vec, d: Vec): Hit {
  const max = [room.width, room.height, room.depth];
  let best = Infinity;
  let axis = 1;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-12) continue;
    const t = ((d[a] > 0 ? max[a] : 0) - o[a]) / d[a];
    if (t > 1e-6 && t < best) {
      best = t;
      axis = a;
    }
  }
  const positive = d[axis] > 0;
  const n: Vec = [0, 0, 0];
  n[axis] = positive ? -1 : 1;
  let hit: Hit = {
    t: best,
    p: [o[0] + d[0] * best, o[1] + d[1] * best, o[2] + d[2] * best],
    n,
    surface: axis === 1 ? (positive ? "ceiling" : "floor") : "wall",
    wall: axis === 0 ? (positive ? "east" : "west") : axis === 2 ? (positive ? "south" : "north") : undefined,
  };
  for (const item of room.furniture ?? []) {
    const h = rayBox(o, d, item, hit.t);
    if (h) hit = { t: h.t, p: [o[0] + d[0] * h.t, o[1] + d[1] * h.t, o[2] + d[2] * h.t], n: h.n, surface: "item", item };
  }
  return hit;
}

/** Position along a wall, from its west (north and south walls) or north (east and west walls) end. */
function along(wall: RoomWall, p: Vec): number {
  return wall === "north" || wall === "south" ? p[0] : p[2];
}

function openingAt(room: SampleRoom, wall: RoomWall, p: Vec): RoomOpening | undefined {
  const a = along(wall, p);
  return room.openings.find((o) => o.wall === wall && Math.abs(a - o.center) <= o.width / 2 && p[1] >= o.bottom && p[1] <= o.top);
}

/** The middle of an opening, in room metres, and the normal pointing into the room. */
function openingCentre(room: SampleRoom, o: RoomOpening, height = (o.bottom + o.top) / 2): { c: Vec; inward: Vec } {
  switch (o.wall) {
    case "north":
      return { c: [o.center, height, 0], inward: [0, 0, 1] };
    case "south":
      return { c: [o.center, height, room.depth], inward: [0, 0, -1] };
    case "west":
      return { c: [0, height, o.center], inward: [1, 0, 0] };
    case "east":
      return { c: [room.width, height, o.center], inward: [-1, 0, 0] };
  }
}

const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** True when a furniture box lies between two points. */
function blocked(room: SampleRoom, from: Vec, to: Vec): boolean {
  const d: Vec = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  for (const item of room.furniture ?? []) if (rayBox(from, d, item, 1)) return true;
  return false;
}

/** Base colour of a surface point, before lighting. */
function albedo(room: SampleRoom, hit: Hit): RGB {
  const [x, y, z] = hit.p;
  if (hit.surface === "floor") {
    if (room.floorFinish === "tile") {
      const grout = Math.abs(x / 0.6 - Math.round(x / 0.6)) < 0.012 || Math.abs(z / 0.6 - Math.round(z / 0.6)) < 0.012;
      const v = 0.96 + 0.06 * noise(x * 3, z * 3);
      return grout ? [room.floor[0] * 0.8, room.floor[1] * 0.8, room.floor[2] * 0.8] : [room.floor[0] * v, room.floor[1] * v, room.floor[2] * v];
    }
    // Oak boards 0.18 m wide running north–south, staggered ends, grain along the board.
    const board = Math.floor(x / 0.18);
    const offset = hash(board, 7) * 2.4;
    const end = Math.abs(((z + offset) % 1.2) - 0.6) > 0.597;
    const seam = Math.abs(x / 0.18 - Math.round(x / 0.18)) < 0.035;
    const grain = 0.88 + 0.16 * noise(x * 40, z * 2.2) + 0.08 * (hash(board, 3) - 0.5);
    const k = seam || end ? 0.72 : grain;
    return [room.floor[0] * k, room.floor[1] * k, room.floor[2] * k];
  }
  if (hit.surface === "ceiling") return [246, 244, 239];
  if (hit.surface === "wall") {
    const opening = hit.wall ? openingAt(room, hit.wall, hit.p) : undefined;
    if (opening?.kind === "door") {
      const a = along(hit.wall!, hit.p);
      const frame = Math.abs(a - opening.center) > opening.width / 2 - 0.05 || y > opening.top - 0.05;
      const g = 0.9 + 0.12 * noise(a * 30, y * 2);
      return frame ? [206, 198, 186] : [150 * g, 112 * g, 80 * g];
    }
    if (y < 0.08) return [232, 228, 220];
    const v = 0.985 + 0.03 * noise(x * 6 + z * 6, y * 6);
    return [room.wall[0] * v, room.wall[1] * v, room.wall[2] * v];
  }
  const item = hit.item!;
  const [r, g, b] = item.colour;
  switch (item.finish) {
    case "fabric":
    case "linen":
    case "curtain": {
      const v = 0.94 + 0.08 * noise(x * 60 + z * 60, y * 60);
      return [r * v, g * v, b * v];
    }
    case "walnut":
    case "oak": {
      const v = 0.86 + 0.18 * noise((x + z) * 30, y * 3);
      return [r * v, g * v, b * v];
    }
    case "rug": {
      const v = 0.9 + 0.1 * noise(x * 25, z * 25);
      return [r * v, g * v, b * v];
    }
    case "stone": {
      const v = 0.95 + 0.07 * noise(x * 4 + z * 4, y * 4);
      return [r * v, g * v, b * v];
    }
    default:
      return item.colour;
  }
}

/** Light arriving at a point: sky ambient, daylight from each window (shadowed by furniture), and downlights. */
function irradiance(room: SampleRoom, hit: Hit): number {
  const p = hit.p;
  const n = hit.n;
  // Ambient, softened near the floor and in corners.
  let ambient = 0.42;
  if (hit.surface === "floor") {
    const wallGap = Math.min(p[0], room.width - p[0], p[2], room.depth - p[2]);
    ambient *= 1 - 0.28 * Math.exp(-wallGap / 0.22);
    for (const item of room.furniture ?? []) {
      // Contact shadow under and around a piece of furniture standing on the floor.
      if (item.min[1] > 0.05 || item.max[1] < 0.2) continue;
      const dx = Math.max(item.min[0] - p[0], 0, p[0] - item.max[0]);
      const dz = Math.max(item.min[2] - p[2], 0, p[2] - item.max[2]);
      ambient *= 1 - 0.35 * Math.exp(-Math.hypot(dx, dz) / 0.12);
    }
  } else if (hit.surface === "wall") {
    ambient *= 1 - 0.18 * Math.exp(-p[1] / 0.25) - 0.12 * Math.exp(-(room.height - p[1]) / 0.3);
  }
  let light = ambient;
  const lifted: Vec = [p[0] + n[0] * 1e-3, p[1] + n[1] * 1e-3, p[2] + n[2] * 1e-3];
  for (const opening of room.openings) {
    if (opening.kind !== "window") continue;
    const area = opening.width * (opening.top - opening.bottom);
    // Sample the window at a few heights so its light falls as a soft patch.
    let sum = 0;
    const samples = 3;
    for (let s = 0; s < samples; s++) {
      const h = opening.bottom + ((s + 0.5) / samples) * (opening.top - opening.bottom);
      const { c, inward } = openingCentre(room, opening, h);
      const L: Vec = [c[0] - p[0], c[1] - p[1], c[2] - p[2]];
      const dist = Math.hypot(...L) || 1;
      const l: Vec = [L[0] / dist, L[1] / dist, L[2] / dist];
      const cosSurface = dot(n, l);
      const cosWindow = -dot(l, inward);
      if (cosSurface <= 0 || cosWindow <= 0) continue;
      const shade = blocked(room, lifted, c) ? 0.22 : 1;
      sum += (shade * cosSurface * cosWindow) / (dist * dist + 0.6);
    }
    light += (1.15 * area * sum) / samples;
  }
  for (const lamp of room.downlights ?? []) {
    const L: Vec = [lamp.x - p[0], room.height - 0.02 - p[1], lamp.z - p[2]];
    const dist = Math.hypot(...L) || 1;
    const cos = dot(n, [L[0] / dist, L[1] / dist, L[2] / dist]);
    // A downlight throws a cone: strongest straight below.
    const cone = Math.max(0, L[1] / dist);
    if (cos > 0) light += (0.55 * cos * Math.pow(cone, 2)) / (dist * dist + 0.3);
  }
  return light;
}

/** Sky seen through a window: graded blue over a pale, featureless horizon. */
function windowView(d: Vec): RGB {
  const up = d[1];
  if (up > 0) {
    const t = Math.pow(up, 0.6);
    return [228 - 120 * t, 236 - 84 * t, 240 - 24 * t];
  }
  const t = Math.min(1, -up * 4);
  return [214 - 40 * t, 214 - 30 * t, 200 - 40 * t];
}

function shade(room: SampleRoom, o: Vec, d: Vec): RGB {
  const hit = trace(room, o, d);
  if (hit.surface === "wall" && hit.wall) {
    const opening = openingAt(room, hit.wall, hit.p);
    if (opening?.kind === "window") {
      const a = along(hit.wall, hit.p);
      const frame = Math.abs(a - opening.center) > opening.width / 2 - 0.045 || hit.p[1] < opening.bottom + 0.045 || hit.p[1] > opening.top - 0.045 || Math.abs(a - opening.center) < 0.022;
      return frame ? [70, 72, 74] : windowView(d);
    }
  }
  if (hit.surface === "ceiling") {
    for (const lamp of room.downlights ?? []) {
      if (Math.hypot(hit.p[0] - lamp.x, hit.p[2] - lamp.z) < 0.07) return [255, 248, 230];
    }
  }
  if (hit.item?.finish === "mirror") {
    // A mirror shows the room behind the viewer, slightly darkened.
    const r: Vec = [d[0] - 2 * dot(d, hit.n) * hit.n[0], d[1] - 2 * dot(d, hit.n) * hit.n[1], d[2] - 2 * dot(d, hit.n) * hit.n[2]];
    const seen = shade({ ...room, furniture: (room.furniture ?? []).filter((f) => f !== hit.item) }, [hit.p[0] + hit.n[0] * 1e-3, hit.p[1], hit.p[2] + hit.n[2] * 1e-3], r);
    return [seen[0] * 0.85, seen[1] * 0.85, seen[2] * 0.88];
  }
  const base = albedo(room, hit);
  const light = irradiance(room, hit);
  // Filmic-style roll-off so window light does not clip to flat white.
  const k = (1.25 * light) / (1 + 0.32 * light);
  return [base[0] * k, base[1] * k, base[2] * k];
}

/**
 * Renders the room as an equirectangular RGB image, `width` × `width / 2`, in
 * the viewer's convention (yaw 0 at the centre, facing −Z / north). Each pixel
 * averages `samples` × `samples` rays, so edges are smooth.
 */
export function renderSampleRoom(room: SampleRoom, width: number, samples = 2): Uint8Array {
  const height = width / 2;
  const out = new Uint8Array(width * height * 3);
  const o: Vec = [room.eye.x, room.eyeHeight ?? EYE_HEIGHT, room.eye.z];
  const n = samples * samples;
  for (let v = 0; v < height; v++) {
    for (let u = 0; u < width; u++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const yaw = ((u + (sx + 0.5) / samples) / width) * 360 - 180;
          const pitch = 90 - ((v + (sy + 0.5) / samples) / height) * 180;
          const [cr, cg, cb] = shade(room, o, directionVector(yaw, pitch) as Vec);
          r += cr;
          g += cg;
          b += cb;
        }
      }
      const i = (v * width + u) * 3;
      out[i] = Math.max(0, Math.min(255, Math.round(r / n)));
      out[i + 1] = Math.max(0, Math.min(255, Math.round(g / n)));
      out[i + 2] = Math.max(0, Math.min(255, Math.round(b / n)));
    }
  }
  return out;
}

/** The direction from the room's camera to the middle of an opening, for aiming a hotspot at a door. */
export function openingHeading(room: SampleRoom, opening: RoomOpening, heightM = 1.1): { yawDeg: number; pitchDeg: number } {
  const eyeY = room.eyeHeight ?? EYE_HEIGHT;
  const { c } = openingCentre(room, opening, heightM);
  const { yawDeg, pitchDeg } = headingOf([c[0] - room.eye.x, c[1] - eyeY, c[2] - room.eye.z]);
  return { yawDeg: Math.round(yawDeg * 10) / 10, pitchDeg: Math.round(pitchDeg * 10) / 10 };
}

/**
 * Which way a visitor faces on arriving in `room` through `opening`: from the
 * doorway towards the room's camera, the direction they walked in.
 */
export function arrivalHeading(room: SampleRoom, opening: RoomOpening): number {
  if (room.arrivalYawDeg !== undefined) return room.arrivalYawDeg;
  const { c } = openingCentre(room, opening, room.eyeHeight ?? EYE_HEIGHT);
  const { yawDeg } = headingOf([room.eye.x - c[0], 0, room.eye.z - c[2]]);
  return Math.round(yawDeg * 10) / 10;
}

/** True when the camera stands clear of every piece of furniture (it must, or the panorama is inside a sofa). */
export function eyeIsClear(room: SampleRoom): boolean {
  const { x, z } = room.eye;
  return (room.furniture ?? []).every((f) => x < f.min[0] - 0.15 || x > f.max[0] + 0.15 || z < f.min[2] - 0.15 || z > f.max[2] + 0.15);
}
