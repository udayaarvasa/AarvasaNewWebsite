import {
  AppBase,
  AppOptions,
  BLEND_NONE,
  BLEND_NORMAL,
  CameraComponentSystem,
  Color,
  ContainerHandler,
  Entity,
  LAYERID_SKYBOX,
  LightComponentSystem,
  RenderComponentSystem,
  RESOLUTION_AUTO,
  SHADOW_PCF5_32F,
  StandardMaterial,
  TextureHandler,
  TONEMAP_ACES,
  TONEMAP_NEUTRAL,
  Vec3,
  WebglGraphicsDevice,
} from "playcanvas";
import { detectDeviceClass } from "../capabilities";
import { LoadGate } from "../load-gate";
import { RenderDemand } from "../render-demand";
import { MEDIA_CDN_ORIGIN, PUBLIC_MODEL_ORIGIN } from "../media-origin";
import { resolveModelUrl, resolvePanoramaUrl, resolveSplatUrl } from "../source";
import type { RGB, ViewerEngine, ViewerEngineOptions, ViewerFloorLayer, ViewerLighting, ViewerMaterialLook, ViewerSource, ViewerTheme, ViewerXrStart } from "../types";
import { shouldReframe } from "./framing";
import { directionFor } from "./look-controls";
import { loadModel } from "./model-loader";
import { loadPanorama } from "./panorama";
import { createProceduralScene } from "./procedural-scene";
import type { FloorLayerRuntime } from "./floor-layer";
import type { SceneContent, ViewerControls } from "./scene-content";
import type { XrRuntime } from "./xr";

/** Field of view for models; panoramas set their own. */
const OBJECT_FOV = 40;
const NEAR_CLIP = 0.05;
const FAR_CLIP = 200;
/** Hotspot projection distance; anything inside the panorama sphere projects the same. */
const PROJECT_DISTANCE = 10;

// Only used to give each canvas a unique id. PlayCanvas keeps a static
// application registry keyed by canvas id, so two viewers sharing an id (or the
// empty id) would overwrite each other's entry.
let canvasSerial = 0;

const toColor = ([r, g, b]: RGB) => new Color(r, g, b);

/**
 * Creates one self-contained PlayCanvas viewer inside `host`.
 *
 * Browser-only. The public React component reaches this module solely through a
 * dynamic `import()` inside an effect, so it is never evaluated on the server
 * and never part of a route's initial JavaScript.
 *
 * Throws if a WebGL 2 context cannot be created.
 */
/** The lighting production pages use. Unchanged from before ViewerLighting existed. */
const STANDARD_LIGHTING: ViewerLighting = { keyPitchDeg: 50, keyYawDeg: 30, intensity: 1.2, ambient: 0.45, shadows: false };

export function createViewerEngine(host: HTMLElement, options: ViewerEngineOptions): ViewerEngine {
  if (typeof window === "undefined") {
    throw new Error("createViewerEngine must only run in the browser");
  }

  const canvas = document.createElement("canvas");
  canvas.id = `aarvasa-viewer-${++canvasSerial}`;
  canvas.className = "block h-full w-full touch-none select-none outline-none";
  canvas.tabIndex = 0;
  canvas.setAttribute("role", "application");
  canvas.setAttribute("aria-label", options.canvasLabel);
  host.appendChild(canvas);

  let device: WebglGraphicsDevice;
  try {
    // xrCompatible: false — the viewer never starts an XR session, so it never asks for an XR-capable context.
    device = new WebglGraphicsDevice(canvas, { antialias: true, alpha: false, powerPreference: "default", xrCompatible: false });
  } catch (error) {
    canvas.remove();
    throw error;
  }
  // The engine takes min(devicePixelRatio, maxPixelRatio) on every resize.
  device.maxPixelRatio = options.maxPixelRatio;

  // AppBase with only the systems we use, rather than `Application`, which
  // registers every component system, audio, XR and the lightmapper.
  const appOptions = new AppOptions();
  appOptions.graphicsDevice = device;
  appOptions.componentSystems = [RenderComponentSystem, CameraComponentSystem, LightComponentSystem];
  appOptions.resourceHandlers = [TextureHandler, ContainerHandler];

  const app = new AppBase(canvas);
  app.init(appOptions);
  app.setCanvasResolution(RESOLUTION_AUTO);

  const camera = new Entity("camera");
  camera.addComponent("camera", {
    fov: OBJECT_FOV,
    nearClip: NEAR_CLIP,
    farClip: FAR_CLIP,
    clearColor: toColor(options.theme.background),
  });
  app.root.addChild(camera);

  const lit = options.lighting ?? STANDARD_LIGHTING;
  if (lit.toneMapping && camera.camera) camera.camera.toneMapping = lit.toneMapping === "aces" ? TONEMAP_ACES : TONEMAP_NEUTRAL;
  const light = new Entity("key-light");
  light.addComponent("light", {
    type: "directional",
    intensity: lit.intensity,
    ...(lit.shadows
      ? { castShadows: true, shadowDistance: 60, shadowResolution: 4096, shadowType: SHADOW_PCF5_32F, shadowBias: 0.02, normalOffsetBias: 0.02 }
      : {}),
  });
  light.setEulerAngles(lit.keyPitchDeg, lit.keyYawDeg, 0);
  app.root.addChild(light);
  app.scene.ambientLight = new Color(lit.ambient, lit.ambient, lit.ambient);

  // Optional generated daylight sky: reflections for glass and glossy surfaces,
  // and soft sky light. Never drawn as a backdrop, so the skybox layer is
  // removed from the camera and the theme's clear colour stays the background.
  let environment: { destroy: () => void } | null = null;
  if (lit.environment) {
    const palette = lit.environment;
    void import("./environment")
      .then(({ createDaylightEnvironment }) => {
        if (destroyed) return;
        const created = createDaylightEnvironment(device, palette);
        environment = created;
        app.scene.envAtlas = created.atlas;
        app.scene.skyboxIntensity = lit.environmentIntensity ?? 0.85;
        if (camera.camera) camera.camera.layers = camera.camera.layers.filter((id) => id !== LAYERID_SKYBOX);
        requestFrame();
      })
      .catch(() => {
        // Lighting without reflections is still a correct picture.
      });
  }

  // ── Render loop ──────────────────────────────────────────────────────────
  // PlayCanvas re-schedules requestAnimationFrame every tick for as long as the
  // app lives, even with autoRender off. Instead the loop is stopped whenever
  // nothing is changing, and restarted on demand.
  let destroyed = false;
  let active = false;
  let running = false;
  // Decides when the loop may stop (pending frames, camera motion, content settle window).
  const demand = new RenderDemand();

  const setLoopState = (state: "running" | "paused") => {
    running = state === "running";
    canvas.dataset.renderLoop = state; // diagnostics only
  };

  const startLoop = () => {
    if (destroyed || running || !active || device.contextLost) return;
    setLoopState("running");
    app.requestAnimationFrame();
  };

  const stopLoop = () => {
    AppBase.cancelTick(app);
    setLoopState("paused");
  };

  const requestFrame = () => {
    demand.request();
    startLoop();
  };

  // Created by the content being shown: orbit for models, look-around for panoramas.
  let controls: ViewerControls | null = null;
  let motion = { autoRotate: false, reducedMotion: false };
  const viewListeners = new Set<() => void>();

  // An XR session drives its own frames and its own camera pose.
  let xr: XrRuntime | null = null;
  let xrActive = false;

  app.on("update", (dt: number) => {
    // Start of a frame: requests made from here on (the splat renderer asks during render) are for the next one.
    demand.frameStarted();
    if (!xrActive) controls?.update(dt);
  });
  app.on("frameend", () => {
    for (const listener of viewListeners) listener();
    // While a session is running the headset asks for every frame: never stand down.
    if (xrActive) return;
    if (!demand.frameEnded({ active, moving: controls?.isMoving ?? false }, performance.now())) stopLoop();
  });

  device.on("devicelost", () => {
    stopLoop();
    options.onContextLost();
  });
  device.on("devicerestored", () => {
    options.onContextRestored();
    requestFrame();
  });

  const resizeObserver = new ResizeObserver(() => {
    app.updateCanvasSize();
    /* The opening view depends on the viewer's width class (framing.ts). If the model
       arrived before the viewer was laid out, or the viewer has since crossed the
       threshold, frame again — unless the visitor has already moved the camera. */
    if (content?.kind === "object" && controls && controls.framedFor !== undefined) {
      const reframe = shouldReframe({
        framedFor: controls.framedFor,
        settled: controls.framingSettled ?? true,
        nowWidthPx: canvas.clientWidth || host.clientWidth,
        interacted: controls.interacted ?? false,
      });
      if (reframe) frameContent(content);
    }
    requestFrame();
  });
  resizeObserver.observe(host);

  // ── Content ──────────────────────────────────────────────────────────────
  let theme: ViewerTheme = options.theme;
  let content: SceneContent | null = null;
  // A newer source makes any in-flight load obsolete: its download is aborted and its result discarded.
  const loads = new LoadGate();

  // ── Floors ───────────────────────────────────────────────────────────────
  // An optional layer over a building model. Requested data is kept so the
  // layer comes back when the model is reloaded; the runtime (and its code)
  // exists only while a model is on screen and a layer has been asked for.
  let floorData: ViewerFloorLayer | null = null;
  let floorLayer: FloorLayerRuntime | null = null;
  let floorState: { hoverId: string | null; selectedId: string | null } = { hoverId: null, selectedId: null };
  let floorBuild = 0;

  const detachFloorLayer = () => {
    floorBuild++;
    floorLayer?.destroy();
    floorLayer = null;
  };

  const attachFloorLayer = () => {
    detachFloorLayer();
    if (!floorData || content?.kind !== "object") return;
    const build = floorBuild;
    const data = floorData;
    // Separate chunk: only projects with a floor manifest ever download it.
    void import("./floor-layer").then(({ FloorLayerRuntime }) => {
      // Superseded by a newer layer, a different source, or teardown.
      if (destroyed || build !== floorBuild || content?.kind !== "object") return;
      floorLayer = new FloorLayerRuntime(app, data, theme.accent);
      floorLayer.setState(floorState);
      requestFrame();
    });
  };

  // ── Material looks ───────────────────────────────────────────────────────
  // Runtime-only adjustments to a model's own materials, by name. The values a
  // look replaces are kept, so clearing the looks restores the file exactly.
  type MaterialLike = {
    name: string;
    opacity: number;
    metalness: number;
    gloss: number;
    useMetalness: boolean;
    blendType: number;
    depthWrite: boolean;
    update(): void;
  };
  let looks: readonly ViewerMaterialLook[] | null = null;
  const originals = new Map<MaterialLike, Omit<MaterialLike, "name" | "update">>();
  const modelMaterials = (): MaterialLike[] => {
    if (content?.kind !== "object") return [];
    const found = new Set<MaterialLike>();
    for (const component of content.root.findComponents("render")) {
      for (const instance of (component as unknown as { meshInstances: { material: MaterialLike }[] }).meshInstances) found.add(instance.material);
    }
    return [...found];
  };
  const applyLooks = () => {
    for (const [material, saved] of originals) {
      Object.assign(material, saved);
      material.update();
    }
    originals.clear();
    if (!looks || looks.length === 0) return;
    for (const material of modelMaterials()) {
      const look = looks.find((l) => l.material === material.name);
      if (!look) continue;
      originals.set(material, {
        opacity: material.opacity,
        metalness: material.metalness,
        gloss: material.gloss,
        useMetalness: material.useMetalness,
        blendType: material.blendType,
        depthWrite: material.depthWrite,
      });
      const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
      if (look.metalness !== undefined || look.roughness !== undefined) material.useMetalness = true;
      if (look.metalness !== undefined) material.metalness = clamp01(look.metalness);
      if (look.roughness !== undefined) material.gloss = 1 - clamp01(look.roughness);
      if (look.opacity !== undefined) {
        material.opacity = clamp01(look.opacity);
        material.blendType = material.opacity < 1 ? BLEND_NORMAL : BLEND_NONE;
        material.depthWrite = material.opacity >= 1;
      }
      material.update();
    }
  };

  // ── Ground ───────────────────────────────────────────────────────────────
  // Optional (lighting.ground): a plain plane at the foot of a model, sized
  // from its bounds, only so its shadow has somewhere to fall. Drawn in a
  // shade of the page background so it reads as the floor of the stage.
  let ground: { entity: Entity; material: StandardMaterial } | null = null;
  const groundColor = ([r, g, b]: RGB) => {
    const k = (r + g + b) / 3 > 0.5 ? 0.9 : 1.35;
    return new Color(Math.min(1, r * k), Math.min(1, g * k), Math.min(1, b * k));
  };
  const removeGround = () => {
    ground?.entity.destroy();
    ground?.material.destroy();
    ground = null;
  };
  const addGround = (next: SceneContent) => {
    removeGround();
    if (!lit.ground || !lit.shadows || next.kind !== "object") return;
    const { center, radius, minY } = next.bounds();
    const bottom = minY ?? next.root.findComponents("render").reduce((low, component) => {
      const meshes = (component as unknown as { meshInstances: { aabb: { getMin(): Vec3 } }[] }).meshInstances;
      return Math.min(low, ...meshes.map((m) => m.aabb.getMin().y));
    }, Infinity);
    const material = new StandardMaterial();
    material.diffuse = groundColor(theme.background);
    material.useMetalness = true;
    material.metalness = 0;
    material.gloss = 0.1;
    material.update();
    const entity = new Entity("ground");
    entity.addComponent("render", { type: "plane", material, castShadows: false, receiveShadows: true });
    // A hair below the model's base, so the two never fight for the same depth.
    entity.setLocalPosition(center.x, (Number.isFinite(bottom) ? bottom : center.y - radius) - radius * 1e-3, center.z);
    entity.setLocalScale(radius * 10, 1, radius * 10);
    app.root.addChild(entity);
    ground = { entity, material };
    // Shadows sized to this model rather than to the engine's generic defaults:
    // they cover the whole model from its farthest orbit, the depth bias is
    // PlayCanvas's own default (the lab's 0.25 lifts a tower's shadow clean off
    // the podium), and the normal offset scales with the model.
    if (light.light) {
      light.light.shadowDistance = radius * 12;
      light.light.shadowResolution = 4096;
      light.light.shadowBias = 0.02;
      light.light.normalOffsetBias = radius * 0.003;
      light.light.shadowType = SHADOW_PCF5_32F;
    }
  };

  /** Make (or remake) the content's controls, which also sets its opening camera. */
  const frameContent = (target: SceneContent) => {
    controls?.destroy();
    controls = target.createControls(camera, canvas, requestFrame);
    controls.setMotion(motion.autoRotate, motion.reducedMotion);
    // Diagnostics only: the opening pose, read by tools/visual-qa to check framing is repeatable.
    const home = (controls as ViewerControls & { state?: { yawDeg: number; pitchDeg: number; distance: number; target: number[] } }).state;
    if (home) {
      canvas.dataset.cameraHome = [home.yawDeg, home.pitchDeg, home.distance, ...home.target].map((v) => v.toFixed(3)).join(",");
      canvas.dataset.framedFor = controls.framedFor ?? "";
    } else {
      delete canvas.dataset.cameraHome;
      delete canvas.dataset.framedFor;
    }
  };

  // Only one piece of content (and so one panorama texture) is resident at a time.
  const show = (next: SceneContent) => {
    detachFloorLayer();
    content?.destroy();
    controls?.destroy();
    content = next;
    app.root.addChild(next.root);
    next.applyTheme(theme);
    if (camera.camera) {
      // Content may set its own (splats scale clip planes to the scene); start from the defaults.
      camera.camera.fov = OBJECT_FOV;
      camera.camera.nearClip = NEAR_CLIP;
      camera.camera.farClip = FAR_CLIP;
    }
    demand.contentShown(next.settleMs ?? 0, performance.now());
    frameContent(next);
    addGround(next);
    // A new model's materials are fresh from its file: nothing to restore, only to apply.
    originals.clear();
    applyLooks();
    attachFloorLayer();
    requestFrame();
  };

  const projected = new Vec3();
  const direction = new Vec3();
  const rayNear = new Vec3();
  const rayFar = new Vec3();

  // start() runs system initialisation and schedules the first tick.
  setLoopState("running");
  app.start();

  return {
    async setSource(source: ViewerSource | undefined) {
      if (destroyed) return;
      const ticket = loads.begin();
      const cdnOrigins = [
        ...(MEDIA_CDN_ORIGIN ? [MEDIA_CDN_ORIGIN] : []),
        ...(PUBLIC_MODEL_ORIGIN.startsWith("https://") ? [PUBLIC_MODEL_ORIGIN] : []),
      ];

      let next: SceneContent;
      if (!source) {
        next = createProceduralScene();
      } else {
        switch (source.kind) {
          case "model": {
            const url = resolveModelUrl(source.url, window.location.origin, cdnOrigins);
            if (!url) throw new Error("Model URL is not allowed: use a same-origin .glb path or the media CDN");
            next = await loadModel(app, url, source.initialView, source.mobileInitialView, {
              onProgress: options.onLoadProgress,
              signal: ticket.signal,
            });
            break;
          }
          case "panorama": {
            const url = resolvePanoramaUrl(source.url, window.location.origin, cdnOrigins);
            if (!url) throw new Error("Panorama URL is not allowed: use a same-origin image or a published panorama on the media CDN");
            next = await loadPanorama(app, url, source.initialView, ticket.signal);
            break;
          }
          case "splat": {
            const url = resolveSplatUrl(source.url, window.location.origin, cdnOrigins);
            if (!url) throw new Error("3D scan URL is not allowed: use a same-origin .sog or a published scan on the media CDN");
            // Separate chunk: the engine's Gaussian splat support is only downloaded for splats.
            const { loadSplat } = await import("./splat");
            if (!ticket.isCurrent()) throw new DOMException("Splat load was superseded", "AbortError");
            next = await loadSplat(app, url, source, ticket.signal, { device: detectDeviceClass(), requestFrame });
            break;
          }
        }
      }

      // Superseded by a newer source, or the viewer went away while loading.
      // After destroy() the app has already released every asset it loaded.
      if (destroyed) return;
      if (!ticket.isCurrent()) {
        next.destroy();
        return;
      }
      show(next);
    },

    setTheme(next: ViewerTheme) {
      if (destroyed) return;
      theme = next;
      if (camera.camera) camera.camera.clearColor = toColor(next.background);
      content?.applyTheme(next);
      floorLayer?.setAccent(next.accent);
      if (ground) {
        ground.material.diffuse = groundColor(next.background);
        ground.material.update();
      }
      requestFrame();
    },

    setActive(next: boolean) {
      if (destroyed || active === next) return;
      active = next;
      if (active) {
        demand.activated(performance.now());
        startLoop();
      } else {
        stopLoop();
      }
    },

    setMotion({ autoRotate, reducedMotion }) {
      if (destroyed) return;
      motion = { autoRotate, reducedMotion };
      controls?.setMotion(autoRotate, reducedMotion);
    },

    resetView() {
      if (destroyed) return;
      controls?.reset();
    },

    setView(yawDeg: number, pitchDeg: number) {
      if (destroyed || !Number.isFinite(yawDeg) || !Number.isFinite(pitchDeg)) return;
      controls?.setView?.(yawDeg, pitchDeg);
    },

    zoomBy(factor: number) {
      if (destroyed || !Number.isFinite(factor) || factor <= 0) return;
      controls?.zoomBy(factor);
    },

    projectDirection(yawDeg: number, pitchDeg: number) {
      if (destroyed || content?.kind !== "panorama" || !camera.camera) return null;
      directionFor(yawDeg, pitchDeg, direction);
      // Behind the camera, a projection would mirror onto the screen.
      if (direction.dot(camera.forward) <= 0.05) return null;
      direction.mulScalar(PROJECT_DISTANCE);
      camera.camera.worldToScreen(direction, projected);
      return { x: projected.x, y: projected.y };
    },

    setFloorLayer(layer: ViewerFloorLayer | null) {
      if (destroyed) return;
      floorData = layer && layer.volumes.length > 0 ? layer : null;
      attachFloorLayer();
      requestFrame();
    },

    pickFloor(x: number, y: number) {
      // No picking inside an XR session: the model is transformed and the camera is the headset's.
      if (destroyed || xrActive || !floorLayer || !camera.camera || !Number.isFinite(x) || !Number.isFinite(y)) return null;
      camera.camera.screenToWorld(x, y, camera.camera.nearClip, rayNear);
      camera.camera.screenToWorld(x, y, camera.camera.farClip, rayFar);
      const hit = floorLayer.pick({
        origin: [rayNear.x, rayNear.y, rayNear.z],
        direction: [rayFar.x - rayNear.x, rayFar.y - rayNear.y, rayFar.z - rayNear.z],
      });
      return hit ? { id: hit.id, selectable: hit.selectable } : null;
    },

    setFloorHighlight(state: { hoverId: string | null; selectedId: string | null }) {
      if (destroyed) return;
      if (state.hoverId === floorState.hoverId && state.selectedId === floorState.selectedId) return;
      floorState = { hoverId: state.hoverId, selectedId: state.selectedId };
      floorLayer?.setState(floorState);
      requestFrame();
    },

    setMaterialLooks(next: readonly ViewerMaterialLook[] | null) {
      if (destroyed) return;
      looks = next && next.length > 0 ? next : null;
      applyLooks();
      requestFrame();
    },

    focusFloor(id: string | null) {
      if (destroyed || content?.kind !== "object" || !controls) return;
      const volume = id ? floorData?.volumes.find((v) => v.id === id) : undefined;
      if (!volume || !controls.focus) {
        controls.reset();
        requestFrame();
        return;
      }
      const xs = volume.footprints.flatMap((ring) => ring.map((p) => p[0]));
      const zs = volume.footprints.flatMap((ring) => ring.map((p) => p[1]));
      const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
      const centre = new Vec3((minX + maxX) / 2, (volume.y0 + volume.y1) / 2, (minZ + maxZ) / 2);
      // Far enough that the whole floor plate fits the view with a margin, whichever side it is seen from.
      const halfSpan = Math.hypot(maxX - minX, maxZ - minZ) / 2;
      const fov = ((camera.camera?.fov ?? OBJECT_FOV) * Math.PI) / 180;
      const aspect = canvas.clientWidth > 0 && canvas.clientHeight > 0 ? canvas.clientWidth / canvas.clientHeight : 16 / 9;
      const fit = halfSpan / Math.tan(fov / 2) / Math.min(1, aspect);
      controls.focus(centre, fit * 1.15);
      requestFrame();
    },

    async prepareXr() {
      // Builds the XR runtime ahead of the visitor's first tap: PlayCanvas checks
      // device availability asynchronously and refuses to start until it answers.
      if (destroyed || xr || content?.kind !== "object") return;
      try {
        const { XrRuntime } = await import("./xr");
        if (destroyed || xr) return;
        xr = new XrRuntime(app, camera, () => content?.root ?? null, requestFrame);
      } catch {
        // Leave it null: startXr reports the failure to the visitor.
      }
    },

    async startXr(options: ViewerXrStart) {
      if (destroyed) return;
      // Only a model can go into XR; the page never offers it for anything else.
      if (content?.kind !== "object") {
        options.onEvent({ type: "failed", kind: "unsupported" });
        return;
      }
      try {
        if (!xr) {
          // Separate chunk: PlayCanvas's XR code is only downloaded when XR is offered or requested.
          const { XrRuntime } = await import("./xr");
          if (destroyed) return;
          xr = new XrRuntime(app, camera, () => content?.root ?? null, requestFrame);
        }
      } catch {
        options.onEvent({ type: "failed", kind: "failed" });
        return;
      }
      xr.start({
        ...options,
        onEvent: (event) => {
          if (event.type === "started") {
            xrActive = true;
            startLoop();
          } else if (event.type === "ended" || event.type === "failed") {
            xrActive = false;
            requestFrame();
          }
          options.onEvent(event);
        },
      });
    },

    endXr() {
      xr?.end();
    },

    xrPlace() {
      xr?.place();
    },

    xrResetPlacement() {
      xr?.resetPlacement();
    },

    xrSetTransform(rotationDeg: number, scale: number) {
      xr?.setTransform(rotationDeg, scale);
    },

    onViewChange(listener: () => void) {
      if (destroyed) return () => {};
      viewListeners.add(listener);
      requestFrame();
      return () => {
        viewListeners.delete(listener);
      };
    },

    destroy() {
      if (destroyed) return;
      destroyed = true;

      loads.close();
      xr?.destroy();
      xr = null;
      xrActive = false;
      viewListeners.clear();
      resizeObserver.disconnect();
      controls?.destroy();
      detachFloorLayer();
      removeGround();
      originals.clear();
      environment?.destroy();
      environment = null;
      content?.destroy();
      content = null;
      stopLoop();

      // Called from React effect cleanup, never from inside a tick, so this is
      // synchronous. It destroys entities, materials, loaded assets and the
      // device, and cancels the pending animation frame.
      const gl = device.gl;
      app.destroy();

      // app.destroy() frees GPU resources but leaves the context alive until
      // garbage collection. Release it now so repeated mounts and client-side
      // navigation cannot run into the browser's live-context limit.
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
      canvas.remove();
    },
  };
}
