/**
 * The REEF collection 3D experience: a night scene of the five reconstructions on
 * a podium, floor picking, a camera flight into a picked level, and a walkable,
 * clearly labelled illustrative show residence.
 *
 * Browser-only. Reached only through a dynamic import from the page component, so
 * PlayCanvas never enters a route's initial JavaScript. Shared verbatim with the
 * mobile app (src/features/experience/engine/ there); keep the two copies equal.
 */
import {
  AppBase,
  AppOptions,
  Asset,
  CameraComponentSystem,
  CameraFrame,
  Color,
  ContainerHandler,
  Entity,
  FOG_LINEAR,
  CULLFACE_BACK,
  LightComponentSystem,
  RenderComponentSystem,
  RESOLUTION_AUTO,
  StandardMaterial,
  TextureHandler,
  TONEMAP_ACES,
  TONEMAP_NEUTRAL,
  Vec3,
  WebglGraphicsDevice,
  type ContainerResource,
  type MeshInstance,
  type RenderComponent,
} from "playcanvas";
import { levelAt, levelSpan, rayBox } from "./levels.ts";
import { applyWindowShader, createCity, createLevelBand, createPodium, createSky, NIGHT } from "./night-scene.ts";
import { areaAt, type RoomArea } from "./rooms.ts";
import {
  MODEL_SCALE,
  type ExperienceHandle,
  type ExperienceOptions,
  type PickedLevel,
  type ResidenceMeta,
  type TowerSpec,
} from "./types.ts";
import { createWalkmap, type Walkmap } from "./walkmap.ts";

const DEG = Math.PI / 180;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const damp = (current: number, target: number, rate: number, dt: number) => lerp(current, target, 1 - Math.exp(-rate * dt));

/** Podium the towers stand on (scene metres). */
const PODIUM = { cx: 0, cz: 210, inner: 200, outer: 318, fromDeg: -66, toDeg: 66, height: 6 };
/** Where the walkable residence is staged: up in the generated city, away from the towers. */
const INTERIOR_ORIGIN = new Vec3(40, 58, 120);

type TowerRuntime = {
  spec: TowerSpec;
  root: Entity;
  /** Local box (scene metres, tower frame, ground at y = 0). */
  min: [number, number, number];
  max: [number, number, number];
  loaded: boolean;
  label: HTMLElement | null;
  materials: StandardMaterial[];
};

/** glTF container resources expose instantiateRenderEntity; check the shape, not the class. */
function isContainer(value: unknown): value is ContainerResource {
  return typeof (value as Partial<ContainerResource> | null)?.instantiateRenderEntity === "function";
}

async function fetchBytes(url: string, onProgress?: (f: number) => void, signal?: AbortSignal): Promise<ArrayBuffer> {
  const res = await fetch(url, { mode: "cors", credentials: "same-origin", signal });
  if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
  const total = Number(res.headers.get("content-length")) || 0;
  if (!res.body || !onProgress) return res.arrayBuffer();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    if (total) onProgress(Math.min(1, received / total));
  }
  const out = new Uint8Array(received);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.byteLength;
  }
  onProgress(1);
  return out.buffer;
}

function loadContainer(app: AppBase, name: string, bytes: ArrayBuffer): Promise<ContainerResource> {
  // A blob URL, as the site's model viewer does: PlayCanvas parses GLBs from a URL,
  // and the bytes were already fetched (with progress, and through the app's native
  // HTTP layer inside Capacitor).
  const url = URL.createObjectURL(new Blob([bytes], { type: "model/gltf-binary" }));
  return new Promise((resolve, reject) => {
    const asset = new Asset(name, "container", { url, filename: `${name}.glb` });
    asset.once("load", () => {
      URL.revokeObjectURL(url);
      if (isContainer(asset.resource)) resolve(asset.resource);
      else reject(new Error(`${name} is not a glTF container`));
    });
    asset.once("error", (err: unknown) => {
      URL.revokeObjectURL(url);
      reject(err instanceof Error ? err : new Error(String(err)));
    });
    app.assets.add(asset);
    app.assets.load(asset);
  });
}

function materialsOf(entity: Entity): { instance: MeshInstance; material: StandardMaterial }[] {
  const out: { instance: MeshInstance; material: StandardMaterial }[] = [];
  for (const r of entity.findComponents("render") as RenderComponent[]) {
    for (const mi of r.meshInstances) out.push({ instance: mi, material: mi.material as StandardMaterial });
  }
  return out;
}

export function createReefExperience(host: HTMLElement, options: ExperienceOptions): ExperienceHandle {
  if (typeof window === "undefined") throw new Error("createReefExperience must run in the browser");
  const lite = options.quality === "lite";
  const cb = options.callbacks;

  const canvas = document.createElement("canvas");
  canvas.style.cssText = "display:block;width:100%;height:100%;touch-action:none;outline:none;user-select:none;-webkit-user-select:none";
  canvas.tabIndex = 0;
  canvas.setAttribute("role", "application");
  canvas.setAttribute("aria-label", options.canvasLabel);
  host.appendChild(canvas);

  const fade = document.createElement("div");
  fade.style.cssText = "position:absolute;inset:0;background:#05060a;opacity:0;pointer-events:none;transition:none;z-index:2";
  host.appendChild(fade);

  let device: WebglGraphicsDevice;
  try {
    device = new WebglGraphicsDevice(canvas, { antialias: !lite, alpha: false, powerPreference: "high-performance", xrCompatible: false });
  } catch (error) {
    canvas.remove();
    fade.remove();
    throw error;
  }
  device.maxPixelRatio = Math.min(window.devicePixelRatio || 1, lite ? 1.25 : 2);

  const appOptions = new AppOptions();
  appOptions.graphicsDevice = device;
  appOptions.componentSystems = [RenderComponentSystem, CameraComponentSystem, LightComponentSystem];
  appOptions.resourceHandlers = [TextureHandler, ContainerHandler];
  const app = new AppBase(canvas);
  app.init(appOptions);
  app.setCanvasResolution(RESOLUTION_AUTO);

  // ── Scene ────────────────────────────────────────────────────────────────
  const scene = app.scene;
  scene.ambientLight = new Color(0.07, 0.08, 0.13);
  scene.fog.type = FOG_LINEAR;
  scene.fog.color = new Color(0.045, 0.045, 0.1);
  scene.fog.start = 380;
  scene.fog.end = 2000;

  const camera = new Entity("camera");
  camera.addComponent("camera", {
    fov: 38,
    nearClip: 1,
    farClip: 6000,
    clearColor: NIGHT.horizon.clone(),
  });
  app.root.addChild(camera);
  const cam = camera.camera!;

  let frame: CameraFrame | null = null;
  if (!lite) {
    try {
      frame = new CameraFrame(app, cam);
      frame.rendering.toneMapping = TONEMAP_ACES;
      frame.rendering.samples = 4;
      frame.bloom.intensity = 0.035;
      frame.bloom.blurLevel = 14;
      frame.vignette.intensity = 0.45;
      frame.vignette.inner = 0.55;
      frame.vignette.outer = 1.25;
      frame.update();
    } catch {
      frame = null;
    }
  }
  const setToneMapping = (t: number) => {
    if (frame) {
      frame.rendering.toneMapping = t;
      frame.update();
    } else {
      cam.toneMapping = t;
    }
  };
  setToneMapping(TONEMAP_ACES);

  const exterior = new Entity("exterior");
  app.root.addChild(exterior);
  const sky = createSky(app);
  app.root.addChild(sky);
  const city = createCity(app, { clearRadius: 470, extent: lite ? 1500 : 2200, lite });
  app.root.addChild(city);
  exterior.addChild(createPodium(app, PODIUM));

  const moon = new Entity("moon");
  moon.addComponent("light", { type: "directional", color: new Color(0.55, 0.62, 0.9), intensity: 0.55, castShadows: false });
  moon.setEulerAngles(-38, 150, 0);
  exterior.addChild(moon);
  const warmFill = new Entity("warm-fill");
  warmFill.addComponent("light", { type: "directional", color: new Color(1.0, 0.7, 0.45), intensity: 0.28, castShadows: false });
  warmFill.setEulerAngles(-12, -20, 0);
  exterior.addChild(warmFill);

  const band = createLevelBand(app);
  band.material.emissiveIntensity = 0.7;
  band.material.update();
  const hoverBand = createLevelBand(app);
  hoverBand.material.emissiveIntensity = 0.16;
  hoverBand.material.update();

  // ── Towers ───────────────────────────────────────────────────────────────
  const towers: TowerRuntime[] = options.towers.map((spec) => {
    const root = new Entity(spec.id);
    root.setPosition(spec.placement.x, PODIUM.height, spec.placement.z);
    root.setEulerAngles(0, spec.placement.yawDeg, 0);
    exterior.addChild(root);
    return { spec, root, min: [-20, 0, -20], max: [20, 60, 20], loaded: false, label: null, materials: [] };
  });

  const nightMaterial = (t: TowerRuntime, material: StandardMaterial) => {
    const name = material.name.toLowerCase();
    const floorM = t.spec.levels.levelStep * MODEL_SCALE;
    const offsetM = PODIUM.height + (t.spec.levels.residentialBaseY - t.spec.levels.groundY) * MODEL_SCALE;
    if (name.includes("glass") || name.includes("glazing")) {
      material.diffuse = new Color(0.03, 0.035, 0.05);
      material.emissive = new Color(0, 0, 0);
      applyWindowShader(material, { lit: 0.58, floorM, offsetM, columnM: 2.4, gain: 2.4, seed: t.spec.label.length * 3.7 });
    } else if (name.includes("crown") || name.includes("brass") || name.includes("bronze") || name.includes("warm")) {
      material.emissive = new Color(1.0, 0.68, 0.38);
      material.emissiveIntensity = 0.55;
      material.update();
    } else if (name.includes("water") || name.includes("pool")) {
      material.emissive = new Color(0.1, 0.45, 0.7);
      material.emissiveIntensity = 0.6;
      material.update();
    } else {
      // Stone, concrete, slabs: keep the colour, drop it into night.
      material.diffuse = new Color(material.diffuse.r * 0.6, material.diffuse.g * 0.6, material.diffuse.b * 0.65);
      material.update();
    }
    t.materials.push(material);
  };

  const ac = new AbortController();
  let exteriorLoaded = 0;
  const loadTower = async (t: TowerRuntime) => {
    const bytes = await fetchBytes(t.spec.modelUrl, undefined, ac.signal);
    if (destroyed) return;
    const res = await loadContainer(app, t.spec.id, bytes);
    if (destroyed) return;
    const model = res.instantiateRenderEntity({ castShadows: false, receiveShadows: false });
    model.setLocalScale(MODEL_SCALE, MODEL_SCALE, MODEL_SCALE);
    model.setLocalPosition(0, -t.spec.levels.groundY * MODEL_SCALE, 0);
    // Measure in the tower's own frame: attach unrotated first.
    const probe = new Entity("probe");
    probe.addChild(model);
    app.root.addChild(probe);
    probe.syncHierarchy();
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    const seen = new Set<StandardMaterial>();
    for (const { instance, material } of materialsOf(model)) {
      const box = instance.aabb;
      const lo = box.getMin();
      const hi = box.getMax();
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], [lo.x, lo.y, lo.z][i]);
        max[i] = Math.max(max[i], [hi.x, hi.y, hi.z][i]);
      }
      if (!seen.has(material)) {
        seen.add(material);
        nightMaterial(t, material);
      }
    }
    probe.removeChild(model);
    probe.destroy();
    t.root.addChild(model);
    t.min = [min[0], 0, min[2]];
    t.max = [max[0], max[1], max[2]];
    t.loaded = true;
    exteriorLoaded += 1;
    cb.onProgress?.(exteriorLoaded / towers.length);
  };

  // ── Residence (lazy: metadata now, the model when a level is picked) ─────
  let meta: ResidenceMeta | null = null;
  let walkmap: Walkmap | null = null;
  let rooms: RoomArea[] = [];
  let zones: RoomArea[] = [];
  let interiorRoot: Entity | null = null;
  let interiorLoading: Promise<void> | null = null;
  const interiorLights: Entity[] = [];

  const metaReady = fetch(options.residence.metaUrl, { credentials: "same-origin", signal: ac.signal })
    .then((r) => {
      if (!r.ok) throw new Error(`Residence metadata ${r.status}`);
      return r.json() as Promise<ResidenceMeta>;
    })
    .then((m) => {
      if (m.synthetic !== true || !m.label) throw new Error("Residence metadata must carry its illustrative label");
      meta = m;
      walkmap = createWalkmap(m.walkmap);
      rooms = m.rooms.map((r) => ({ id: r.id, name: r.name, polygon: r.polygon }));
      zones = (m.zones ?? []).map((r) => ({ id: r.id, name: r.name, polygon: r.polygon }));
      return m;
    });
  metaReady.catch(() => {});

  const ensureInterior = () => {
    if (interiorLoading) return interiorLoading;
    interiorLoading = (async () => {
      const m = await metaReady;
      const bytes = await fetchBytes(options.residence.glbUrl(m), (f) => cb.onInteriorProgress?.(f), ac.signal);
      if (destroyed) return;
      const res = await loadContainer(app, "residence", bytes);
      if (destroyed) return;
      const root = new Entity("residence");
      const model = res.instantiateRenderEntity({ castShadows: false, receiveShadows: false });
      root.addChild(model);
      for (const { material } of materialsOf(model)) {
        if (material.name.startsWith("baked")) {
          // The lightmap bake is the final colour: draw it as it is.
          material.emissiveMap = material.diffuseMap;
          material.emissive = new Color(1, 1, 1);
          material.diffuseMap = null;
          material.diffuse = new Color(0, 0, 0);
          material.useLighting = false;
          material.useSkybox = false;
          material.useFog = false;
          // The exporter points the shell's faces into the rooms; drawing both sides made
          // hidden faces (a casing's back against a door reveal) fight the visible ones.
          material.cull = CULLFACE_BACK;
          material.update();
        } else {
          material.useFog = false;
          material.update();
        }
      }
      // A closed front door: the generated flat has an opening to nowhere there.
      const door = new Entity("front-door");
      door.addComponent("render", { type: "box", castShadows: false });
      door.setLocalPosition(-3.4, 1.1, -1.43);
      door.setLocalScale(1.04, 2.2, 0.05);
      const doorMat = new StandardMaterial();
      doorMat.diffuse = new Color(0.22, 0.14, 0.09);
      doorMat.gloss = 0.45;
      doorMat.update();
      (door.render as RenderComponent).meshInstances[0].material = doorMat;
      root.addChild(door);
      for (const l of m.lights) {
        const e = new Entity(l.id);
        const spot = l.kind === "spot";
        e.addComponent("light", {
          type: "omni",
          color: new Color(l.color[0], l.color[1], l.color[2]),
          intensity: spot ? 1.15 : 0.9,
          range: spot ? 3.6 : 3.0,
          castShadows: false,
        });
        e.setLocalPosition(l.position[0], l.position[1] - (spot ? 0.4 : 0), l.position[2]);
        root.addChild(e);
        interiorLights.push(e);
      }
      root.setPosition(INTERIOR_ORIGIN);
      root.enabled = false;
      app.root.addChild(root);
      interiorRoot = root;
    })();
    interiorLoading.catch(() => {
      interiorLoading = null;
    });
    return interiorLoading;
  };

  // ── Hero camera (orbit) ──────────────────────────────────────────────────
  // Opening view: low and close, the towers filling the right of the frame on wide
  // screens (the hero panel sits on the left); on tall ones aimed below the towers so
  // they stand in the upper half, clear of the bottom sheet.
  const portrait = host.clientWidth < host.clientHeight;
  const DEFAULT_GOAL = portrait
    ? { yaw: 0, pitch: 6, dist: 640, target: new Vec3(0, -30, 30) }
    : { yaw: 6, pitch: 7, dist: 430, target: new Vec3(-95, 46, 10) };
  const orbit = {
    yaw: DEFAULT_GOAL.yaw, pitch: DEFAULT_GOAL.pitch, dist: DEFAULT_GOAL.dist, target: DEFAULT_GOAL.target.clone(),
    goal: { yaw: DEFAULT_GOAL.yaw, pitch: DEFAULT_GOAL.pitch, dist: DEFAULT_GOAL.dist, target: DEFAULT_GOAL.target.clone() },
  };
  let idle = 0;
  const applyOrbit = (dt: number) => {
    const rate = 4.5;
    orbit.yaw = damp(orbit.yaw, orbit.goal.yaw + (idle > 5 ? Math.sin((idle - 5) * 0.12) * 4 : 0), rate, dt);
    orbit.pitch = damp(orbit.pitch, orbit.goal.pitch, rate, dt);
    orbit.dist = damp(orbit.dist, orbit.goal.dist, rate, dt);
    orbit.target.x = damp(orbit.target.x, orbit.goal.target.x, rate, dt);
    orbit.target.y = damp(orbit.target.y, orbit.goal.target.y, rate, dt);
    orbit.target.z = damp(orbit.target.z, orbit.goal.target.z, rate, dt);
    const cp = Math.cos(orbit.pitch * DEG);
    camera.setPosition(
      orbit.target.x + Math.sin(orbit.yaw * DEG) * cp * orbit.dist,
      orbit.target.y + Math.sin(orbit.pitch * DEG) * orbit.dist,
      orbit.target.z + Math.cos(orbit.yaw * DEG) * cp * orbit.dist,
    );
    camera.lookAt(orbit.target);
  };

  // ── Picking ──────────────────────────────────────────────────────────────
  type Hit = { tower: TowerRuntime; level: number | null; point: Vec3; normal: Vec3; local: [number, number, number] };
  const rayFrom = new Vec3();
  const rayTo = new Vec3();
  const pickAt = (sx: number, sy: number): Hit | null => {
    cam.screenToWorld(sx, sy, cam.nearClip, rayFrom);
    cam.screenToWorld(sx, sy, cam.farClip, rayTo);
    const dir = rayTo.clone().sub(rayFrom).normalize();
    let best: Hit | null = null;
    let bestT = Infinity;
    for (const t of towers) {
      if (!t.loaded) continue;
      const p = t.root.getPosition();
      const yaw = t.spec.placement.yawDeg * DEG;
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      // world → tower local (inverse yaw about y)
      const ox = rayFrom.x - p.x;
      const oy = rayFrom.y - p.y;
      const oz = rayFrom.z - p.z;
      const lo: [number, number, number] = [c * ox - s * oz, oy, s * ox + c * oz];
      const ld: [number, number, number] = [c * dir.x - s * dir.z, dir.y, s * dir.x + c * dir.z];
      // Pick on a box slightly inside the measured one: balconies and crowns stick out.
      const shrink = 0.92;
      const cx = (t.min[0] + t.max[0]) / 2;
      const cz = (t.min[2] + t.max[2]) / 2;
      const hx = ((t.max[0] - t.min[0]) / 2) * shrink;
      const hz = ((t.max[2] - t.min[2]) / 2) * shrink;
      const hit = rayBox(lo, ld, [cx - hx, 0, cz - hz], [cx + hx, t.max[1], cz + hz]);
      if (!hit || hit.t >= bestT) continue;
      bestT = hit.t;
      const local: [number, number, number] = [lo[0] + ld[0] * hit.t, lo[1] + ld[1] * hit.t, lo[2] + ld[2] * hit.t];
      // tower local → world normal
      const n = hit.normal;
      const normal = new Vec3(c * n[0] + s * n[2], n[1], -s * n[0] + c * n[2]);
      best = {
        tower: t,
        level: n[1] === 0 ? levelAt(t.spec.levels, local[1]) : null,
        point: rayFrom.clone().add(dir.clone().mulScalar(hit.t)),
        normal,
        local,
      };
    }
    return best;
  };

  let hover: Hit | null = null;
  let pinned: Hit | null = null;
  let callout: HTMLElement | null = null;
  let selectedTower: string | null = null;

  const placeBand = (b: { entity: Entity }, hit: Hit | null) => {
    if (!hit || hit.level === null) {
      b.entity.enabled = false;
      return;
    }
    const t = hit.tower;
    const span = levelSpan(t.spec.levels, hit.level);
    const sx = t.max[0] - t.min[0] + 1.6;
    const sz = t.max[2] - t.min[2] + 1.6;
    if (b.entity.parent !== t.root) {
      b.entity.parent?.removeChild(b.entity);
      t.root.addChild(b.entity);
    }
    b.entity.setLocalPosition((t.min[0] + t.max[0]) / 2, span.middle, (t.min[2] + t.max[2]) / 2);
    b.entity.setLocalScale(sx, span.top - span.bottom - 0.25, sz);
    b.entity.enabled = true;
  };

  const toPick = (h: Hit | null): PickedLevel | null =>
    h && h.level !== null ? { towerId: h.tower.spec.id, towerLabel: h.tower.spec.label, level: h.level } : null;

  const setHover = (h: Hit | null) => {
    const prev = toPick(hover);
    hover = h && h.level !== null ? h : null;
    placeBand(hoverBand, hover && (!pinned || hover.tower !== pinned.tower || hover.level !== pinned.level) ? hover : null);
    const next = toPick(hover);
    if (prev?.towerId !== next?.towerId || prev?.level !== next?.level) cb.onHover?.(next);
  };

  const setPinned = (h: Hit | null) => {
    pinned = h && h.level !== null ? h : null;
    placeBand(band, pinned);
    cb.onPick?.(toPick(pinned));
    if (pinned) void ensureInterior().catch(() => {});
  };

  /** A level picked from the UI rather than the canvas: the facade point facing the camera. */
  const syntheticHit = (t: TowerRuntime, level: number): Hit => {
    const span = levelSpan(t.spec.levels, level);
    const p = t.root.getPosition();
    const yaw = t.spec.placement.yawDeg * DEG;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    // The face whose normal points most towards the camera.
    const cpos = camera.getPosition();
    const toCam = new Vec3(cpos.x - p.x, 0, cpos.z - p.z).normalize();
    const faces: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let bestFace = faces[0];
    let bestDot = -Infinity;
    for (const f of faces) {
      const wx = c * f[0] + s * f[1];
      const wz = -s * f[0] + c * f[1];
      const d = wx * toCam.x + wz * toCam.z;
      if (d > bestDot) {
        bestDot = d;
        bestFace = f;
      }
    }
    const cx = (t.min[0] + t.max[0]) / 2;
    const cz = (t.min[2] + t.max[2]) / 2;
    const lx = bestFace[0] ? (bestFace[0] > 0 ? t.max[0] : t.min[0]) * 0.92 + cx * 0.08 : cx;
    const lz = bestFace[1] ? (bestFace[1] > 0 ? t.max[2] : t.min[2]) * 0.92 + cz * 0.08 : cz;
    const local: [number, number, number] = [lx, span.middle, lz];
    const point = new Vec3(p.x + c * lx + s * lz, p.y + span.middle, p.z - s * lx + c * lz);
    const normal = new Vec3(c * bestFace[0] + s * bestFace[1], 0, -s * bestFace[0] + c * bestFace[1]);
    return { tower: t, level, point, normal, local };
  };

  const frameTower = (t: TowerRuntime | null) => {
    if (!t) {
      orbit.goal.yaw = DEFAULT_GOAL.yaw;
      orbit.goal.pitch = DEFAULT_GOAL.pitch;
      orbit.goal.dist = DEFAULT_GOAL.dist;
      orbit.goal.target.copy(DEFAULT_GOAL.target);
      return;
    }
    const p = t.root.getPosition();
    const h = t.loaded ? t.max[1] : 60;
    const w = t.loaded ? Math.max(t.max[0] - t.min[0], t.max[2] - t.min[2]) : 60;
    orbit.goal.target.set(p.x, p.y + h * 0.5, p.z);
    orbit.goal.dist = Math.max(h, w) * (host.clientWidth < host.clientHeight ? 3.4 : 2.3) + 40;
    orbit.goal.pitch = 8;
    // Look at the tower from the collection's front, along its own facing.
    orbit.goal.yaw = -t.spec.placement.yawDeg;
  };

  // ── Interior walk ────────────────────────────────────────────────────────
  type Point = { x: number; z: number };
  const stopWalking = () => {
    walker.target = null;
    walker.path = [];
  };
  const walker = { x: 0, z: 0, yaw: 0, pitch: 0, room: "" as string, target: null as Point | null, path: [] as Point[] };
  const keys = new Set<string>();
  const joystick = { x: 0, y: 0 };
  let phase: "loading" | "hero" | "flying" | "interior" | "error" = "loading";
  const setPhase = (p: typeof phase, detail?: string) => {
    phase = p;
    cb.onPhase?.(p, detail);
  };

  const placeWalker = () => {
    const eye = meta?.eyeHeightM ?? 1.6;
    camera.setPosition(INTERIOR_ORIGIN.x + walker.x, INTERIOR_ORIGIN.y + eye, INTERIOR_ORIGIN.z + walker.z);
    camera.setEulerAngles(walker.pitch, walker.yaw, 0);
  };

  const updateRoom = () => {
    const a = areaAt(walker.x, walker.z, rooms, zones);
    if (a && a.id !== walker.room) {
      walker.room = a.id;
      cb.onRoom?.({ id: a.id, name: a.name });
    }
  };

  const enterInterior = () => {
    if (!interiorRoot || !meta || !walkmap) return;
    exterior.enabled = false;
    interiorRoot.enabled = true;
    // Furniture is lit live; a warm ambient matched to the baked rooms keeps it from going muddy.
    scene.ambientLight = new Color(0.34, 0.28, 0.21);
    scene.fog.start = 600;
    scene.fog.end = 3200;
    cam.fov = options.touch ? 72 : 68;
    cam.nearClip = 0.05;
    cam.farClip = 4000;
    setToneMapping(TONEMAP_NEUTRAL);
    const s = walkmap.nearestFree(meta.spawn.x, meta.spawn.z) ?? { x: meta.spawn.x, z: meta.spawn.z };
    walker.x = s.x;
    walker.z = s.z;
    // PlayCanvas yaw 0 looks along −z; the spawn's yaw is a compass-style bearing in the plan frame.
    walker.yaw = meta.spawn.yawDeg;
    walker.pitch = -4;
    walker.room = "";
    stopWalking();
    placeWalker();
    updateRoom();
    setPhase("interior");
  };

  const exitInteriorNow = () => {
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    if (interiorRoot) interiorRoot.enabled = false;
    exterior.enabled = true;
    scene.ambientLight = new Color(0.07, 0.08, 0.13);
    scene.fog.start = 380;
    scene.fog.end = 2000;
    cam.fov = 38;
    cam.nearClip = 1;
    cam.farClip = 6000;
    setToneMapping(TONEMAP_ACES);
    keys.clear();
    joystick.x = joystick.y = 0;
    setPhase("hero");
  };

  let flight: null | {
    t: number;
    duration: number;
    from: Vec3;
    via: Vec3;
    to: Vec3;
    lookFrom: Vec3;
    lookTo: Vec3;
    fovFrom: number;
    resolve: () => void;
  } = null;

  const stepInside = async () => {
    if (phase !== "hero" || !pinned) return;
    const hit = pinned;
    setPhase("flying");
    const loading = ensureInterior();
    if (options.reducedMotion) {
      await loading;
      enterInterior();
      return;
    }
    const from = camera.getPosition().clone();
    const to = hit.point.clone().add(hit.normal.clone().mulScalar(3.5));
    const via = hit.point.clone().add(hit.normal.clone().mulScalar(90)).add(new Vec3(0, 14, 0));
    // Start looking where the camera looks now.
    const fwd = camera.forward.clone();
    const lookFrom = from.clone().add(fwd.mulScalar(orbit.dist));
    const lookTo = hit.point.clone().sub(hit.normal.clone().mulScalar(12));
    await new Promise<void>((resolve) => {
      flight = { t: 0, duration: 2.6, from, via, to, lookFrom, lookTo, fovFrom: cam.fov, resolve };
    });
    fade.style.transition = "opacity 260ms ease-in";
    fade.style.opacity = "1";
    await new Promise((r) => setTimeout(r, 280));
    try {
      await loading;
    } catch (error) {
      fade.style.opacity = "0";
      exitInteriorNow();
      setPhase("hero", error instanceof Error ? error.message : "The show residence could not load");
      return;
    }
    if (destroyed) return;
    enterInterior();
    // Arrive from just outside the glazing, gliding in.
    const end = { x: walker.x, z: walker.z };
    walker.z = end.z - 1.3;
    placeWalker();
    fade.style.transition = "opacity 520ms ease-out";
    fade.style.opacity = "0";
    const t0 = performance.now();
    await new Promise<void>((resolve) => {
      const glide = () => {
        if (destroyed) return resolve();
        const k = Math.min(1, (performance.now() - t0) / 1100);
        walker.z = end.z - 1.3 * (1 - easeInOut(k));
        placeWalker();
        if (k < 1) requestAnimationFrame(glide);
        else resolve();
      };
      requestAnimationFrame(glide);
    });
  };

  // ── Input ────────────────────────────────────────────────────────────────
  const pointers = new Map<number, { x: number; y: number; sx: number; sy: number; t: number }>();
  let pinchDist = 0;
  const local = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onPointerDown = (e: PointerEvent) => {
    canvas.focus({ preventScroll: true });
    const p = local(e);
    pointers.set(e.pointerId, { x: p.x, y: p.y, sx: p.x, sy: p.y, t: performance.now() });
    canvas.setPointerCapture(e.pointerId);
    idle = 0;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    }
    if (phase === "interior" && !options.touch && e.pointerType === "mouse" && document.pointerLockElement !== canvas) {
      try {
        const req = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
        req?.catch?.(() => {});
      } catch {
        // Drag-to-look still works without the lock.
      }
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    const p = local(e);
    const prev = pointers.get(e.pointerId);
    if (phase === "interior") {
      if (document.pointerLockElement === canvas) {
        walker.yaw -= e.movementX * 0.14;
        walker.pitch = clamp(walker.pitch - e.movementY * 0.12, -70, 60);
        return;
      }
      if (prev) {
        const k = e.pointerType === "touch" ? 0.28 : 0.2;
        walker.yaw += (p.x - prev.x) * k;
        walker.pitch = clamp(walker.pitch + (p.y - prev.y) * k, -70, 60);
        prev.x = p.x;
        prev.y = p.y;
      }
      return;
    }
    if (phase !== "hero") return;
    if (pointers.size === 2 && prev) {
      prev.x = p.x;
      prev.y = p.y;
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist > 0) orbit.goal.dist = clamp(orbit.goal.dist * (pinchDist / d), 120, 1200);
      pinchDist = d;
      return;
    }
    if (prev) {
      orbit.goal.yaw = clamp(orbit.goal.yaw - (p.x - prev.x) * 0.22, -85, 85);
      orbit.goal.pitch = clamp(orbit.goal.pitch + (p.y - prev.y) * 0.14, 2, 42);
      prev.x = p.x;
      prev.y = p.y;
      idle = 0;
    } else if (e.pointerType === "mouse") {
      setHover(pickAt(p.x, p.y));
      canvas.style.cursor = hover ? "pointer" : "grab";
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    const p = local(e);
    const start = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchDist = 0;
    if (!start) return;
    const tap = Math.hypot(p.x - start.sx, p.y - start.sy) < 8 && performance.now() - start.t < 400;
    if (!tap) return;
    if (phase === "hero") {
      const h = pickAt(p.x, p.y);
      if (h && h.level !== null) {
        setPinned(h);
        if (selectedTower !== h.tower.spec.id) {
          selectedTower = h.tower.spec.id;
          cb.onTowerSelect?.(selectedTower);
          frameTower(h.tower);
        }
      } else if (h) {
        selectedTower = h.tower.spec.id;
        cb.onTowerSelect?.(selectedTower);
        frameTower(h.tower);
      } else {
        setPinned(null);
      }
    } else if (phase === "interior" && (options.touch || e.pointerType !== "mouse")) {
      // Tap to walk: where the tap's ray meets the floor.
      cam.screenToWorld(p.x, p.y, cam.nearClip, rayFrom);
      cam.screenToWorld(p.x, p.y, cam.farClip, rayTo);
      const d = rayTo.clone().sub(rayFrom).normalize();
      if (d.y < -0.05 && walkmap) {
        const k = (INTERIOR_ORIGIN.y - rayFrom.y) / d.y;
        const tx = rayFrom.x + d.x * k - INTERIOR_ORIGIN.x;
        const tz = rayFrom.z + d.z * k - INTERIOR_ORIGIN.z;
        const goal = Math.hypot(tx - walker.x, tz - walker.z) < 14 ? walkmap.nearestFree(tx, tz, 0.8) : null;
        // Walk round the furniture, not into it.
        const route = goal ? walkmap.findPath(walker.x, walker.z, goal.x, goal.z) : null;
        walker.path = route ?? [];
        walker.target = walker.path.shift() ?? null;
      }
    }
  };

  const onWheel = (e: WheelEvent) => {
    if (phase !== "hero") return;
    e.preventDefault();
    orbit.goal.dist = clamp(orbit.goal.dist * Math.exp(e.deltaY * 0.0012), 120, 1200);
    idle = 0;
  };

  const onKey = (e: KeyboardEvent, down: boolean) => {
    if (phase !== "interior") return;
    const k = e.key.toLowerCase();
    if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift"].includes(k)) {
      if (down) keys.add(k);
      else keys.delete(k);
      if (k.startsWith("arrow")) e.preventDefault();
      stopWalking();
    }
  };
  const onKeyDown = (e: KeyboardEvent) => onKey(e, true);
  const onKeyUp = (e: KeyboardEvent) => onKey(e, false);
  const onBlur = () => keys.clear();
  const onLockChange = () => cb.onPointerLock?.(document.pointerLockElement === canvas);
  const onLeave = () => {
    if (phase === "hero" && !pointers.size) setHover(null);
  };

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", onBlur);
  document.addEventListener("pointerlockchange", onLockChange);

  // Tower labels hide under the host page's top bar (marked data-rx-top), measured, so
  // a phone's taller bar and its safe area count too.
  let labelTop = 120;
  const resize = () => {
    app.resizeCanvas(host.clientWidth, host.clientHeight);
    const bar = host.ownerDocument.querySelector<HTMLElement>("[data-rx-top]");
    if (bar) labelTop = bar.getBoundingClientRect().bottom - host.getBoundingClientRect().top + 8;
  };
  const ro = new ResizeObserver(resize);
  ro.observe(host);

  // ── Frame loop ───────────────────────────────────────────────────────────
  const screen = new Vec3();
  const anchor = new Vec3();
  const position = (el: HTMLElement | null, world: Vec3, visible = true, minY = -40) => {
    if (!el) return;
    cam.worldToScreen(world, screen);
    const inFront = screen.z > 0;
    const w = host.clientWidth;
    const h = host.clientHeight;
    const show = visible && inFront && screen.x > -40 && screen.x < w + 40 && screen.y > minY && screen.y < h + 40;
    el.style.transform = `translate3d(${screen.x.toFixed(1)}px, ${screen.y.toFixed(1)}px, 0)`;
    el.style.visibility = show ? "visible" : "hidden";
    // Callouts open away from the side panels: leftwards on the right half of the screen.
    const side = screen.x > w * 0.5 ? "left" : "right";
    if (el.dataset.side !== side) el.dataset.side = side;
  };

  let destroyed = false;
  app.on("update", (dt: number) => {
    dt = Math.min(dt, 0.1);
    if (phase === "hero" || phase === "loading") {
      idle += dt;
      applyOrbit(dt);
    } else if (phase === "flying" && flight) {
      const f = flight;
      f.t += dt;
      const k = easeInOut(Math.min(1, f.t / f.duration));
      // Quadratic Bézier through `via`.
      const a = f.from.clone().mulScalar((1 - k) * (1 - k));
      const b = f.via.clone().mulScalar(2 * (1 - k) * k);
      const c = f.to.clone().mulScalar(k * k);
      camera.setPosition(a.add(b).add(c));
      const look = new Vec3().lerp(f.lookFrom, f.lookTo, Math.min(1, k * 1.35));
      camera.lookAt(look);
      cam.fov = lerp(f.fovFrom, 56, k);
      if (f.t >= f.duration) {
        flight = null;
        f.resolve();
      }
    } else if (phase === "interior" && walkmap) {
      let fx = 0;
      let fz = 0;
      const fwd = (keys.has("w") || keys.has("arrowup") ? 1 : 0) - (keys.has("s") || keys.has("arrowdown") ? 1 : 0) + joystick.y;
      const side = (keys.has("d") || keys.has("arrowright") ? 1 : 0) - (keys.has("a") || keys.has("arrowleft") ? 1 : 0) + joystick.x;
      const yaw = walker.yaw * DEG;
      // PlayCanvas: yaw 0 faces −z; forward = (−sin, −cos), right = (cos, −sin).
      fx = -Math.sin(yaw) * fwd + Math.cos(yaw) * side;
      fz = -Math.cos(yaw) * fwd - Math.sin(yaw) * side;
      let len = Math.hypot(fx, fz);
      if (walker.target && len < 0.01) {
        const dx = walker.target.x - walker.x;
        const dz = walker.target.z - walker.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.08) walker.target = walker.path.shift() ?? null;
        else {
          fx = dx / d;
          fz = dz / d;
          len = 1;
          // Turn gently towards where the walker is heading.
          const want = Math.atan2(-dx, -dz) / DEG;
          let diff = ((want - walker.yaw + 540) % 360) - 180;
          walker.yaw += diff * Math.min(1, dt * 3);
          diff = 0;
        }
      }
      if (len > 0.01) {
        const speed = (keys.has("shift") ? 3.2 : 1.55) * Math.min(1, len);
        const m = walkmap.move(walker.x, walker.z, (fx / len) * speed * dt, (fz / len) * speed * dt);
        if (walker.target && m.blocked && Math.hypot(m.x - walker.x, m.z - walker.z) < 0.002) stopWalking();
        walker.x = m.x;
        walker.z = m.z;
        updateRoom();
      }
      placeWalker();
    }

    // Overlays: tower labels above each roof, the callout at the picked level.
    if (phase === "hero" || phase === "loading") {
      for (const t of towers) {
        const p = t.root.getPosition();
        const yaw = t.spec.placement.yawDeg * DEG;
        const cx = (t.min[0] + t.max[0]) / 2;
        const cz = (t.min[2] + t.max[2]) / 2;
        anchor.set(p.x + Math.cos(yaw) * cx + Math.sin(yaw) * cz, p.y + t.max[1] + 14, p.z - Math.sin(yaw) * cx + Math.cos(yaw) * cz);
        // Not under the top bar.
        // The label stands above its anchor (name and leader line, about 48 px).
        position(t.label, anchor, t.loaded, labelTop + 48);
      }
      if (callout) position(callout, pinned ? pinned.point : anchor, !!pinned);
    } else {
      for (const t of towers) if (t.label) t.label.style.visibility = "hidden";
      if (callout) callout.style.visibility = "hidden";
    }
  });

  app.start();
  resize();
  applyOrbit(1);

  // Towers load in parallel; each appears as it arrives.
  setPhase("loading");
  // Two at a time, each tried up to three times: five multi-megabyte downloads at once
  // overwhelmed the app's native HTTP bridge (some failed), and phones on a weak
  // connection drop the odd request.
  const loadWithRetry = async (t: TowerRuntime) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await loadTower(t);
      } catch (error) {
        if (destroyed || ac.signal.aborted || attempt >= 3) {
          console.warn(`[reef-experience] ${t.spec.label} did not load`, error);
          throw error;
        }
        await new Promise((r) => setTimeout(r, 600 * attempt));
      }
    }
  };
  const queue = [...towers];
  const results: PromiseSettledResult<void>[] = [];
  const worker = async () => {
    for (let t = queue.shift(); t; t = queue.shift()) {
      try {
        await loadWithRetry(t);
        results.push({ status: "fulfilled", value: undefined });
      } catch (reason) {
        results.push({ status: "rejected", reason });
      }
    }
  };
  Promise.all([worker(), worker()]).then(() => {
    if (destroyed) return;
    const failed = results.filter((r) => r.status === "rejected").length;
    if (failed === towers.length) setPhase("error", "The building models could not load. Check the connection and try again.");
    else setPhase("hero", failed ? `${failed} of ${towers.length} models could not load` : undefined);
  });

  return {
    selectTower(id) {
      selectedTower = id;
      const t = towers.find((x) => x.spec.id === id) ?? null;
      frameTower(t);
      if (pinned && pinned.tower.spec.id !== id) setPinned(null);
      idle = 0;
    },
    pickLevel(towerId, level) {
      const t = towers.find((x) => x.spec.id === towerId);
      if (!t || !t.loaded || level < 1 || level > t.spec.levels.levels) return;
      setPinned(syntheticHit(t, level));
    },
    clearPick() {
      setPinned(null);
    },
    stepInside,
    exitInterior() {
      if (phase === "interior") {
        exitInteriorNow();
        if (pinned) frameTower(pinned.tower);
      }
    },
    setMoveInput(x, y) {
      joystick.x = clamp(x, -1, 1);
      joystick.y = clamp(y, -1, 1);
      if (x || y) stopWalking();
    },
    bindTowerLabel(id, element) {
      const t = towers.find((x) => x.spec.id === id);
      if (t) t.label = element;
    },
    bindCallout(element) {
      callout = element;
    },
    residenceMeta: () => meta,
    destroy() {
      destroyed = true;
      ac.abort();
      ro.disconnect();
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("pointerlockchange", onLockChange);
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      frame?.destroy();
      app.destroy();
      canvas.remove();
      fade.remove();
    },
  };
}
