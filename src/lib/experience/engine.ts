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
import { applyWindowShader, createCity, createLevelBand, createPodium, createSky, NIGHT, setSceneryLighting, tintSky } from "./night-scene.ts";
import { areaAt, type RoomArea } from "./rooms.ts";
import {
  MODEL_SCALE,
  type ExperienceHandle,
  type ExperienceOptions,
  type ExperienceStyle,
  type ExperienceTime,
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
  baseMaterials: Map<StandardMaterial, Color>;
};

/** glTF container resources expose instantiateRenderEntity; check the shape, not the class. */
function isContainer(value: unknown): value is ContainerResource {
  return typeof (value as Partial<ContainerResource> | null)?.instantiateRenderEntity === "function";
}

async function fetchBytes(url: string, onProgress?: (f: number) => void, signal?: AbortSignal): Promise<ArrayBuffer> {
  const resolvedUrl = await resolveProtectedMediaUrl(url, signal);
  const res = await fetch(resolvedUrl, { mode: "cors", credentials: "same-origin", signal });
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

/** Sign allow-listed production models after the viewer route authenticated. */
async function resolveProtectedMediaUrl(rawUrl: string, signal?: AbortSignal): Promise<string> {
  if (process.env.NODE_ENV !== "production") return rawUrl;
  let asset: URL;
  try { asset = new URL(rawUrl, window.location.href); } catch { return rawUrl; }
  const path = asset.pathname.replace(/^\/+/, "");
  if (!path.startsWith("m/")) return rawUrl;
  const response = await fetch("/api/media/signed-url", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path }),
    signal,
  });
  if (!response.ok) throw new Error(`Protected model authorization failed (${response.status})`);
  const body = await response.json() as { url?: unknown };
  if (typeof body.url !== "string") throw new Error("Protected model authorization response is invalid");
  const signed = new URL(body.url);
  if (signed.protocol !== "https:" || !signed.hostname.endsWith(".cloudfront.net") || (!signed.searchParams.has("Expires") && !signed.searchParams.has("Policy"))) {
    throw new Error("Protected model authorization response is invalid");
  }
  return signed.toString();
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

  const lightingPresets: Record<ExperienceTime, { ambient: Color; moon: number; fill: number; sky: Color; skyTint: Color; tone: number; baked: number; interior: number; windowLit: number; windowGain: number; facade: number; street: number; ground: Color; water: Color }> = {
    morning: { ambient: new Color(0.34, 0.38, 0.46), moon: 0.08, fill: 0.78, sky: new Color(0.42, 0.56, 0.78), skyTint: new Color(0.72, 0.82, 1), tone: TONEMAP_ACES, baked: 0.72, interior: 0.34, windowLit: 0.07, windowGain: 0.18, facade: 0.92, street: 0.08, ground: new Color(0.11, 0.12, 0.14), water: new Color(0.035, 0.08, 0.12) },
    day: { ambient: new Color(0.58, 0.64, 0.72), moon: 0.02, fill: 1.18, sky: new Color(0.62, 0.78, 0.98), skyTint: new Color(0.86, 0.94, 1), tone: TONEMAP_ACES, baked: 0.58, interior: 0.2, windowLit: 0.025, windowGain: 0.08, facade: 1.0, street: 0.02, ground: new Color(0.19, 0.2, 0.21), water: new Color(0.04, 0.12, 0.18) },
    "golden-hour": { ambient: new Color(0.36, 0.25, 0.19), moon: 0.03, fill: 0.92, sky: new Color(0.78, 0.40, 0.20), skyTint: new Color(1, 0.72, 0.48), tone: TONEMAP_ACES, baked: 0.68, interior: 0.5, windowLit: 0.14, windowGain: 0.34, facade: 0.86, street: 0.18, ground: new Color(0.12, 0.09, 0.08), water: new Color(0.05, 0.10, 0.14) },
    // Keep the night mood, but retain enough neutral ambient and shell exposure for the
    // entrance waypoint to remain navigable and inspectable. The previous values left the
    // baked shell nearly black/brown on the first frame, hiding the actual residence detail.
    night: { ambient: new Color(0.105, 0.115, 0.16), moon: 0.48, fill: 0.30, sky: NIGHT.horizon.clone(), skyTint: new Color(0.9, 0.92, 1), tone: TONEMAP_ACES, baked: 1.02, interior: 0.86, windowLit: 0.25, windowGain: 1.35, facade: 0.58, street: 0.42, ground: NIGHT.ground.clone(), water: new Color(0.01, 0.015, 0.03) },
  };
  let lightingTime: ExperienceTime = "night";
  const setLighting = (time: ExperienceTime) => {
    lightingTime = time;
    const p = lightingPresets[time];
    scene.ambientLight = p.ambient;
    if (moon.light) moon.light.intensity = p.moon;
    if (warmFill.light) warmFill.light.intensity = p.fill;
    cam.clearColor = p.sky;
    tintSky(sky, p.skyTint);
    setSceneryLighting(city, { windowLit: p.windowLit, windowGain: p.windowGain, street: p.street, ground: p.ground, water: p.water });
    setToneMapping(p.tone);
    for (const tower of towers) {
      for (const material of tower.materials) {
        const name = material.name.toLowerCase();
        const base = tower.baseMaterials.get(material) ?? material.diffuse.clone();
        if (name.includes("glass") || name.includes("glazing")) {
          material.diffuse = new Color(base.r * (time === "night" ? 0.14 : 0.7), base.g * (time === "night" ? 0.16 : 0.78), base.b * (time === "night" ? 0.22 : 0.92));
          applyWindowShader(material, { lit: p.windowLit, floorM: tower.spec.levels.levelStep * MODEL_SCALE, offsetM: PODIUM.height + (tower.spec.levels.residentialBaseY - tower.spec.levels.groundY) * MODEL_SCALE, columnM: 2.4, gain: p.windowGain, seed: tower.spec.label.length * 3.7 });
        } else if (name.includes("water") || name.includes("pool")) {
          material.diffuse = new Color(base.r * 0.75, base.g * 0.85, base.b);
        } else {
          material.diffuse = new Color(clamp(base.r * p.facade, 0, 1), clamp(base.g * p.facade, 0, 1), clamp(base.b * p.facade, 0, 1));
        }
        material.update();
      }
    }
    for (const light of interiorLights) if (light.light) light.light.intensity = p.interior;
    if (interiorRoot) {
      for (const { material } of materialsOf(interiorRoot)) {
        if (material.name.toLowerCase().includes("baked")) {
          material.emissiveIntensity = p.baked;
          material.update();
        }
      }
    }
  };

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
    return { spec, root, min: [-20, 0, -20], max: [20, 60, 20], loaded: false, label: null, materials: [], baseMaterials: new Map() };
  });

  const nightMaterial = (t: TowerRuntime, material: StandardMaterial) => {
    const name = material.name.toLowerCase();
    t.baseMaterials.set(material, material.diffuse.clone());
    const floorM = t.spec.levels.levelStep * MODEL_SCALE;
    const offsetM = PODIUM.height + (t.spec.levels.residentialBaseY - t.spec.levels.groundY) * MODEL_SCALE;
    if (name.includes("glass") || name.includes("glazing")) {
      material.diffuse = new Color(0.03, 0.035, 0.05);
      material.emissive = new Color(0, 0, 0);
      applyWindowShader(material, { lit: 0.25, floorM, offsetM, columnM: 2.4, gain: 1.35, seed: t.spec.label.length * 3.7 });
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
  const dollhouseParts: { component: RenderComponent; enabled: boolean }[] = [];
  let roomHighlight: Entity | null = null;
  let dollhouseRoomId: string | null = null;
  let dollhouseMode = false;

  const setRoofless = (roofless: boolean) => {
    for (const part of dollhouseParts) part.component.enabled = roofless ? false : part.enabled;
  };

  const highlightRoom = (roomId: string | null) => {
    dollhouseRoomId = roomId;
    if (!roomHighlight || !roomId) {
      if (roomHighlight) roomHighlight.enabled = false;
      cb.onDollhouseRoom?.(null);
      return;
    }
    const room = rooms.find((r) => r.id === roomId);
    if (!room) return;
    const xs = room.polygon.map((p) => p[0]);
    const zs = room.polygon.map((p) => p[1]);
    roomHighlight.setLocalPosition(
      (Math.min(...xs) + Math.max(...xs)) / 2,
      0.035,
      (Math.min(...zs) + Math.max(...zs)) / 2,
    );
    roomHighlight.setLocalScale(Math.max(...xs) - Math.min(...xs), 0.05, Math.max(...zs) - Math.min(...zs));
    roomHighlight.enabled = true;
    cb.onDollhouseRoom?.({ id: room.id, name: room.name });
  };
  let residenceStyle: ExperienceStyle = "modern";
  const applyResidenceStyle = (style: ExperienceStyle) => {
    residenceStyle = style;
    const palettes: Record<ExperienceStyle, { wood: Color; fabric: Color; metal: Color; wall: Color; rug: Color; art: Color }> = {
      modern: { wood: new Color(0.28, 0.18, 0.12), fabric: new Color(0.42, 0.43, 0.44), metal: new Color(0.32, 0.34, 0.36), wall: new Color(0.78, 0.76, 0.71), rug: new Color(0.22, 0.24, 0.27), art: new Color(0.45, 0.2, 0.12) },
      scandinavian: { wood: new Color(0.62, 0.46, 0.29), fabric: new Color(0.62, 0.64, 0.62), metal: new Color(0.55, 0.56, 0.53), wall: new Color(0.9, 0.88, 0.82), rug: new Color(0.72, 0.68, 0.58), art: new Color(0.18, 0.38, 0.42) },
      "warm-luxury": { wood: new Color(0.20, 0.09, 0.045), fabric: new Color(0.52, 0.28, 0.18), metal: new Color(0.45, 0.23, 0.08), wall: new Color(0.62, 0.47, 0.34), rug: new Color(0.28, 0.12, 0.08), art: new Color(0.72, 0.42, 0.12) },
    };
    const p = palettes[style];
    if (!interiorRoot) return;
    for (const { material } of materialsOf(interiorRoot)) {
      const n = material.name.toLowerCase();
      if (n.includes("baked")) continue;
      material.diffuse = n.includes("wood") || n.includes("walnut") || n.includes("oak") ? p.wood : n.includes("rug") ? p.rug : n.includes("art") ? p.art : n.includes("fabric") || n.includes("curtain") ? p.fabric : n.includes("metal") || n.includes("bronze") ? p.metal : n.includes("wall") || n.includes("paint") ? p.wall : material.diffuse;
      material.update();
    }
  };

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
      for (const component of model.findComponents("render") as RenderComponent[]) {
        const owner = (component as RenderComponent & { entity?: Entity }).entity;
        const name = `${owner?.name ?? ""} ${component.meshInstances.map((mi) => mi.material?.name ?? "").join(" ")}`.toLowerCase();
        if (name.includes("ceiling") || name.includes("roof")) dollhouseParts.push({ component, enabled: component.enabled });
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
      roomHighlight = new Entity("dollhouse-room-highlight");
      roomHighlight.addComponent("render", { type: "box", castShadows: false, receiveShadows: false });
      const highlightMaterial = new StandardMaterial();
      highlightMaterial.diffuse = new Color(0.45, 0.3, 0.1);
      highlightMaterial.emissive = new Color(0.95, 0.6, 0.16);
      highlightMaterial.emissiveIntensity = 0.7;
      highlightMaterial.opacity = 0.35;
      highlightMaterial.blendType = 2;
      highlightMaterial.update();
      (roomHighlight.render as RenderComponent).meshInstances[0].material = highlightMaterial;
      roomHighlight.enabled = false;
      root.addChild(roomHighlight);
      applyResidenceStyle(residenceStyle);
      setLighting(lightingTime);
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
  const dollhouseOrbit = { yaw: 32, pitch: 46, dist: 25, target: INTERIOR_ORIGIN.clone(), goal: { yaw: 32, pitch: 46, dist: 25, target: INTERIOR_ORIGIN.clone() } };
  const applyDollhouseOrbit = (dt: number) => {
    const rate = 5;
    dollhouseOrbit.yaw = damp(dollhouseOrbit.yaw, dollhouseOrbit.goal.yaw, rate, dt);
    dollhouseOrbit.pitch = damp(dollhouseOrbit.pitch, dollhouseOrbit.goal.pitch, rate, dt);
    dollhouseOrbit.dist = damp(dollhouseOrbit.dist, dollhouseOrbit.goal.dist, rate, dt);
    dollhouseOrbit.target.x = damp(dollhouseOrbit.target.x, dollhouseOrbit.goal.target.x, rate, dt);
    dollhouseOrbit.target.y = damp(dollhouseOrbit.target.y, dollhouseOrbit.goal.target.y, rate, dt);
    dollhouseOrbit.target.z = damp(dollhouseOrbit.target.z, dollhouseOrbit.goal.target.z, rate, dt);
    const cp = Math.cos(dollhouseOrbit.pitch * DEG);
    camera.setPosition(
      dollhouseOrbit.target.x + Math.sin(dollhouseOrbit.yaw * DEG) * cp * dollhouseOrbit.dist,
      dollhouseOrbit.target.y + Math.sin(dollhouseOrbit.pitch * DEG) * dollhouseOrbit.dist,
      dollhouseOrbit.target.z + Math.cos(dollhouseOrbit.yaw * DEG) * cp * dollhouseOrbit.dist,
    );
    camera.lookAt(dollhouseOrbit.target);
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
  const dollhouseRoomAt = (sx: number, sy: number): string | null => {
    if (phase !== "dollhouse") return null;
    cam.screenToWorld(sx, sy, cam.nearClip, rayFrom);
    cam.screenToWorld(sx, sy, cam.farClip, rayTo);
    const d = rayTo.clone().sub(rayFrom).normalize();
    if (Math.abs(d.y) < 0.001) return null;
    const k = (INTERIOR_ORIGIN.y - rayFrom.y) / d.y;
    if (k < 0) return null;
    const x = rayFrom.x + d.x * k - INTERIOR_ORIGIN.x;
    const z = rayFrom.z + d.z * k - INTERIOR_ORIGIN.z;
    return areaAt(x, z, rooms, zones)?.id ?? null;
  };

  let hover: Hit | null = null;
  let pinned: Hit | null = null;
  let callout: HTMLElement | null = null;
  let selectedTower: string | null = null;
  const exteriorTour = { active: false, paused: false, step: 0, elapsed: 0 };
  const exteriorTourStops = [
    { yaw: 0, pitch: 24, dist: 900, target: new Vec3(0, 68, 210), duration: 2.8 },
    { yaw: -18, pitch: 13, dist: 560, target: new Vec3(0, 54, 180), duration: 3.2 },
    { yaw: 6, pitch: 9, dist: 300, target: new Vec3(-80, 48, 60), duration: 3.0 },
    { yaw: 26, pitch: 10, dist: 190, target: new Vec3(0, 66, -45), duration: 3.0 },
  ];
  const notifyExteriorTour = () => cb.onExteriorTour?.({ active: exteriorTour.active, paused: exteriorTour.paused, step: exteriorTour.step, total: exteriorTourStops.length });
  const setExteriorTourStep = (step: number) => {
    exteriorTour.step = clamp(step, 0, exteriorTourStops.length - 1);
    exteriorTour.elapsed = 0;
    const stop = exteriorTourStops[exteriorTour.step];
    orbit.goal.yaw = stop.yaw;
    orbit.goal.pitch = stop.pitch;
    orbit.goal.dist = stop.dist;
    orbit.goal.target.copy(stop.target);
    notifyExteriorTour();
  };
  const startExteriorTour = () => {
    if (phase !== "hero") return;
    exteriorTour.active = true;
    exteriorTour.paused = false;
    setExteriorTourStep(0);
  };
  const pauseExteriorTour = () => { if (exteriorTour.active) { exteriorTour.paused = true; notifyExteriorTour(); } };
  const resumeExteriorTour = () => { if (exteriorTour.active) { exteriorTour.paused = false; notifyExteriorTour(); } };
  const replayExteriorTour = () => { exteriorTour.active = true; exteriorTour.paused = false; setExteriorTourStep(0); };
  const exitExteriorTour = () => {
    exteriorTour.active = false;
    exteriorTour.paused = false;
    exteriorTour.elapsed = 0;
    notifyExteriorTour();
    frameTower(selectedTower ? towers.find((t) => t.spec.id === selectedTower) ?? null : null);
  };
  const advanceExteriorTour = (dt: number) => {
    if (!exteriorTour.active || exteriorTour.paused) return;
    exteriorTour.elapsed += dt;
    const stop = exteriorTourStops[exteriorTour.step];
    if (exteriorTour.elapsed >= stop.duration) {
      if (exteriorTour.step >= exteriorTourStops.length - 1) {
        exteriorTour.active = false;
        notifyExteriorTour();
      } else setExteriorTourStep(exteriorTour.step + 1);
    }
  };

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
  const tour = { active: false, paused: false, index: 0, wait: 0 };
  const keys = new Set<string>();
  const joystick = { x: 0, y: 0 };
  let phase: "loading" | "hero" | "flying" | "dollhouse" | "interior" | "error" = "loading";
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

  const tourRoom = (index: number) => {
    if (!meta || !walkmap || !rooms.length) return;
    tour.index = (index + rooms.length) % rooms.length;
    const room = rooms[tour.index];
    const xs = room.polygon.map((p) => p[0]);
    const zs = room.polygon.map((p) => p[1]);
    const goal = walkmap.nearestFree((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2, 6);
    if (!goal) return;
    const route = walkmap.findPath(walker.x, walker.z, goal.x, goal.z);
    walker.path = route ?? [];
    walker.target = walker.path.shift() ?? goal;
    tour.wait = 0;
    cb.onTourRoom?.({ id: room.id, name: room.name, index: tour.index, total: rooms.length });
  };
  const startTour = () => {
    if (phase !== "interior" || !rooms.length) return;
    tour.active = true;
    tour.paused = false;
    tourRoom(0);
  };
  const exitTour = () => {
    tour.active = false;
    tour.paused = false;
    tour.wait = 0;
    stopWalking();
    cb.onTourRoom?.(null);
  };

  const enterInterior = (spawnRoomId?: string) => {
    if (!interiorRoot || !meta || !walkmap) return;
    exterior.enabled = false;
    interiorRoot.enabled = true;
    dollhouseMode = false;
    setRoofless(false);
    if (roomHighlight) roomHighlight.enabled = false;
    // Furniture is lit live; a warm ambient matched to the baked rooms keeps it from going muddy.
    scene.ambientLight = new Color(0.34, 0.28, 0.21);
    scene.fog.start = 600;
    scene.fog.end = 3200;
    cam.fov = options.touch ? 72 : 68;
    cam.nearClip = 0.05;
    cam.farClip = 4000;
    setToneMapping(TONEMAP_NEUTRAL);
    const requestedRoom = spawnRoomId ? rooms.find((r) => r.id === spawnRoomId) : null;
    const roomPoint = requestedRoom ? {
      x: (Math.min(...requestedRoom.polygon.map((p) => p[0])) + Math.max(...requestedRoom.polygon.map((p) => p[0]))) / 2,
      z: (Math.min(...requestedRoom.polygon.map((p) => p[1])) + Math.max(...requestedRoom.polygon.map((p) => p[1]))) / 2,
    } : null;
    const s = walkmap.nearestFree(roomPoint?.x ?? meta.spawn.x, roomPoint?.z ?? meta.spawn.z, 6) ?? { x: meta.spawn.x, z: meta.spawn.z };
    walker.x = s.x;
    walker.z = s.z;
    // PlayCanvas yaw 0 looks along −z; the spawn's yaw is a compass-style bearing in the plan frame.
    walker.yaw = meta.spawn.yawDeg;
    walker.pitch = -4;
    walker.room = "";
    stopWalking();
    placeWalker();
    updateRoom();
    setLighting(lightingTime);
    setPhase("interior");
    if (spawnRoomId) updateRoom();
  };

  const exitInteriorNow = () => {
    exitTour();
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

  const enterDollhouse = async () => {
    if (phase === "dollhouse") return;
    try {
      await ensureInterior();
    } catch (error) {
      setPhase("hero", error instanceof Error ? error.message : "The show residence could not load");
      return;
    }
    if (destroyed || !interiorRoot || !meta || !walkmap) return;
    exitTour();
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    exterior.enabled = false;
    interiorRoot.enabled = true;
    dollhouseMode = true;
    setRoofless(true);
    if (roomHighlight) roomHighlight.enabled = !!dollhouseRoomId;
    scene.fog.start = 600;
    scene.fog.end = 3200;
    cam.fov = 42;
    cam.nearClip = 0.05;
    cam.farClip = 4000;
    setLighting(lightingTime);
    dollhouseOrbit.goal.target.copy(INTERIOR_ORIGIN);
    dollhouseOrbit.goal.yaw = 32;
    dollhouseOrbit.goal.pitch = 46;
    dollhouseOrbit.goal.dist = 25;
    setPhase("dollhouse");
  };

  const exitDollhouse = () => {
    if (phase !== "dollhouse") return;
    dollhouseMode = false;
    highlightRoom(null);
    setRoofless(false);
    if (interiorRoot) interiorRoot.enabled = false;
    exterior.enabled = true;
    scene.ambientLight = new Color(0.07, 0.08, 0.13);
    scene.fog.start = 380;
    scene.fog.end = 2000;
    cam.fov = 38;
    cam.nearClip = 1;
    cam.farClip = 6000;
    setToneMapping(TONEMAP_ACES);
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
    finish?: () => void;
  } = null;

  const enterDollhouseRoom = (roomId: string) => {
    if (phase !== "dollhouse" || !interiorRoot || !meta || !walkmap) return;
    const room = rooms.find((r) => r.id === roomId);
    if (!room) return;
    highlightRoom(roomId);
    const xs = room.polygon.map((p) => p[0]);
    const zs = room.polygon.map((p) => p[1]);
    const s = walkmap.nearestFree((Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2, 6);
    if (!s) return;
    const from = camera.getPosition().clone();
    const to = new Vec3(INTERIOR_ORIGIN.x + s.x, INTERIOR_ORIGIN.y + (meta.eyeHeightM ?? 1.6), INTERIOR_ORIGIN.z + s.z);
    const via = new Vec3(INTERIOR_ORIGIN.x + s.x, INTERIOR_ORIGIN.y + 8, INTERIOR_ORIGIN.z + s.z);
    const lookFrom = dollhouseOrbit.target.clone();
    const lookTo = new Vec3(to.x, to.y, to.z - 2);
    setPhase("flying");
    flight = { t: 0, duration: options.reducedMotion ? 0.05 : 1.5, from, via, to, lookFrom, lookTo, fovFrom: cam.fov, resolve: () => {}, finish: () => { enterInterior(roomId); } };
  };
  const selectDollhouseRoom = (roomId: string) => {
    if (phase !== "dollhouse" || !rooms.some((room) => room.id === roomId)) return;
    highlightRoom(roomId);
    enterDollhouseRoom(roomId);
  };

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
    if (phase === "hero" && exteriorTour.active) exitExteriorTour();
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
    if (phase === "dollhouse") {
      if (pointers.size === 2 && prev) {
        prev.x = p.x;
        prev.y = p.y;
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinchDist > 0) dollhouseOrbit.goal.dist = clamp(dollhouseOrbit.goal.dist * (pinchDist / d), 12, 42);
        pinchDist = d;
        return;
      }
      if (prev) {
        dollhouseOrbit.goal.yaw = clamp(dollhouseOrbit.goal.yaw - (p.x - prev.x) * 0.24, -180, 180);
        dollhouseOrbit.goal.pitch = clamp(dollhouseOrbit.goal.pitch + (p.y - prev.y) * 0.18, 18, 78);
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
    } else if (phase === "dollhouse") {
      const roomId = dollhouseRoomAt(p.x, p.y);
      if (roomId) selectDollhouseRoom(roomId);
    } else if (phase === "interior" && (options.touch || e.pointerType !== "mouse")) {
      if (tour.active) exitTour();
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
    if (phase === "dollhouse") {
      e.preventDefault();
      dollhouseOrbit.goal.dist = clamp(dollhouseOrbit.goal.dist * Math.exp(e.deltaY * 0.0012), 12, 42);
      return;
    }
    if (phase !== "hero") return;
    e.preventDefault();
    orbit.goal.dist = clamp(orbit.goal.dist * Math.exp(e.deltaY * 0.0012), 120, 1200);
    idle = 0;
  };

  const onKey = (e: KeyboardEvent, down: boolean) => {
    if (phase !== "interior") return;
    const k = e.key.toLowerCase();
    if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift"].includes(k)) {
      if (down && tour.active) exitTour();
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
      if (phase === "hero") advanceExteriorTour(dt);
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
        f.finish?.();
        f.resolve();
      }
    } else if (phase === "dollhouse") {
      applyDollhouseOrbit(dt);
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
        const speed = (tour.active && !tour.paused ? 1.1 : keys.has("shift") ? 3.2 : 1.55) * Math.min(1, len);
        const m = walkmap.move(walker.x, walker.z, (fx / len) * speed * dt, (fz / len) * speed * dt);
        if (walker.target && m.blocked && Math.hypot(m.x - walker.x, m.z - walker.z) < 0.002) stopWalking();
        walker.x = m.x;
        walker.z = m.z;
        updateRoom();
      }
      if (tour.active && !tour.paused && !walker.target && !walker.path.length) {
        tour.wait += dt;
        if (tour.wait > 2.6) {
          if (tour.index >= rooms.length - 1) {
            void enterDollhouse();
          } else {
            tourRoom(tour.index + 1);
          }
        }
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
      if (x || y) exitTour();
      joystick.x = clamp(x, -1, 1);
      joystick.y = clamp(y, -1, 1);
      if (x || y) stopWalking();
    },
    setLighting,
    setStyle(style) {
      applyResidenceStyle(style);
    },
    startTour,
    pauseTour() {
      tour.paused = true;
    },
    resumeTour() {
      if (tour.active) tour.paused = false;
    },
    nextTourRoom() {
      if (!tour.active) return;
      if (tour.index >= rooms.length - 1) {
        void enterDollhouse();
      } else {
        tourRoom(tour.index + 1);
      }
    },
    previousTourRoom() {
      if (tour.active) tourRoom(tour.index - 1);
    },
    exitTour,
    enterDollhouse,
    exitDollhouse,
    selectDollhouseRoom,
    startExteriorTour,
    pauseExteriorTour,
    resumeExteriorTour,
    replayExteriorTour,
    exitExteriorTour,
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
