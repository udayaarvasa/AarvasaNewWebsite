import { BoundingBox, type AppBase, type Asset, type ContainerResource, type RenderComponent, type StandardMaterial } from "playcanvas";
import { OrbitControls } from "./orbit-controls";
import { measureViewerWidth, openingView } from "./framing";
import type { SceneContent } from "./scene-content";
import type { LoadProgress, ModelView } from "../types";
import { resolveProtectedMediaUrl } from "@/lib/media/client-signed-url";


// Asset.resource is typed as `object`, and the GLB parser's resource class does
// not extend ContainerResource, so check the shape rather than use instanceof.
function isContainerResource(value: object | null): value is ContainerResource {
  return typeof (value as Partial<ContainerResource> | null)?.instantiateRenderEntity === "function";
}

/**
 * Loads a glTF binary as a container asset and instantiates it.
 *
 * `url` must already have passed `resolveModelUrl`; this function does no URL
 * policy of its own.
 *
 * `view` is the asset's own opening camera, for models the generic object
 * framing does not suit, and `mobileView` the one to use when the viewer itself
 * is narrow. Only the pose and distance are taken from either; the orbit limits,
 * clipping and every control stay exactly as they are, so an asset can choose
 * where the camera starts but not how the viewer behaves.
 */
/**
 * Download a GLB with byte progress and return a blob URL for it.
 *
 * Only used when someone is listening for progress. Same request the asset
 * loader would make: anonymous CORS to the media CDN, so its policy applies
 * unchanged, and the site's own credentials (a session, or a staging
 * deployment's basic auth) for a same-origin file, as PlayCanvas's XHR loader
 * sends them. A failed fetch rejects exactly as a failed asset load does.
 */
async function fetchWithProgress(url: string, onProgress: (p: LoadProgress) => void, signal?: AbortSignal): Promise<string> {
  const res = await fetch(url, { mode: "cors", credentials: "same-origin", signal });
  if (!res.ok || !res.body) throw new Error(`Model failed to load: ${url} (${res.status})`);
  const total = Number(res.headers.get("content-length")) || 0;
  let received = 0;
  let lastUpdate = performance.now();
  onProgress({ fraction: total ? 0 : null, bytes: 0 });
  const stream = res.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      received += chunk.byteLength;
      const now = performance.now();
      if (now - lastUpdate >= 100) {
        onProgress({ fraction: total ? Math.min(1, received / total) : null, bytes: received });
        lastUpdate = now;
      }
      controller.enqueue(chunk);
    },
  }));
  const blob = await new Response(stream, { headers: { "Content-Type": "model/gltf-binary" } }).blob();
  onProgress({ fraction: 1, bytes: received });
  return URL.createObjectURL(blob);
}

export async function loadModel(
  app: AppBase,
  url: string,
  view?: ModelView,
  mobileView?: ModelView,
  load: { onProgress?: (progress: LoadProgress) => void; signal?: AbortSignal } = {},
): Promise<SceneContent> {
  const resolvedUrl = await resolveProtectedMediaUrl(url, { signal: load.signal });
  const blobUrl = load.onProgress ? await fetchWithProgress(resolvedUrl, load.onProgress, load.signal) : null;
  try {
    return await instantiate(app, resolvedUrl, blobUrl, view, mobileView);
  } finally {
    if (blobUrl) URL.revokeObjectURL(blobUrl);
  }
}

function instantiate(
  app: AppBase,
  url: string,
  blobUrl: string | null,
  view?: ModelView,
  mobileView?: ModelView,
): Promise<SceneContent> {
  return new Promise((resolve, reject) => {
    const done = (err: string | null, asset?: Asset) => {
      if (err || !asset) {
        // PlayCanvas keeps a failed asset registered under its URL and hands it back,
        // without the error, on the next loadFromUrl. Drop it so a retry refetches.
        if (asset) {
          app.assets.remove(asset);
          asset.unload();
        }
        reject(new Error(err ?? `Model failed to load: ${url}`));
        return;
      }

      const resource = asset.resource;
      if (!isContainerResource(resource)) {
        app.assets.remove(asset);
        asset.unload();
        reject(new Error(`Not a glTF container: ${url}`));
        return;
      }
      // Casting costs nothing unless the scene's light casts shadows (explorer lighting does).
      const root = resource.instantiateRenderEntity({ castShadows: true, receiveShadows: true });
      // A baked ambient-occlusion map (glTF occlusionTexture) darkens only ambient and sky light by
      // default. Corners and contact shadows are baked for all light, so let it occlude the key light too.
      for (const component of root.findComponents("render") as RenderComponent[]) {
        for (const instance of component.meshInstances) {
          const material = instance.material as StandardMaterial;
          if (material.aoMap && !material.occludeDirect) {
            material.occludeDirect = true;
            material.update();
          }
        }
      }
      /** The model's world-space box, from its own mesh bounds; null for an empty file. */
      let measured: BoundingBox | null = null;
      const worldBox = (): BoundingBox | null => {
        if (measured) return measured;
        root.syncHierarchy();
        const box = new BoundingBox();
        let empty = true;
        for (const component of root.findComponents("render") as RenderComponent[]) {
          for (const instance of component.meshInstances) {
            if (empty) box.copy(instance.aabb);
            else box.add(instance.aabb);
            empty = false;
          }
        }
        measured = empty ? null : box;
        return measured;
      };

      const content: SceneContent = {
        kind: "object",
        root,
        createControls(camera, element, onChange) {
          const controls = new OrbitControls(camera, element, onChange);
          // The measured box, so the camera can come close to the model without entering it.
          const box = worldBox();
          const framingBox = box ?? new BoundingBox();
          /* Measured on the viewer element, then its parent: a narrow viewer in a wide page has the
             same problem a phone does, and the pixels the camera has to work with are the panel's,
             not the viewport's. With no layout yet the window decides provisionally, and the
             engine frames again once the viewer has a size (framing.ts). */
          const width = measureViewerWidth(element, typeof window !== "undefined" ? window.innerWidth : 0);
          const chosen = openingView(width.widthClass, view, mobileView);
          controls.frame(
            framingBox.center.clone(),
            Math.max(framingBox.halfExtents.length(), 0.01),
            chosen ? { yawDeg: chosen.yawDeg, pitchDeg: chosen.pitchDeg, distanceFactor: chosen.distanceFactor } : {},
            box ? { center: box.center.clone(), halfExtents: box.halfExtents.clone() } : undefined,
          );
          controls.framedFor = width.widthClass;
          controls.framingSettled = width.settled;
          return controls;
        },
        bounds() {
          const box = worldBox() ?? new BoundingBox();
          return { center: box.center.clone(), radius: Math.max(box.halfExtents.length(), 0.01), minY: measured?.getMin().y };
        },
        // Model materials come from the file; the theme only affects the backdrop.
        applyTheme() {},
        destroy() {
          root.destroy();
          app.assets.remove(asset);
          asset.unload();
        },
      };
      resolve(content);
    };
    const cb = (err: string | null, asset?: Asset) => done(err, asset);
    // A blob URL carries no extension, so name the file for the glTF parser.
    if (blobUrl) app.assets.loadFromUrlAndFilename(blobUrl, "scene.glb", "container", cb);
    else app.assets.loadFromUrl(url, "container", cb);
  });
}
