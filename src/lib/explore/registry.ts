import { HOLM_CENTRAL_EXPLORE } from "../holm-central-explore.ts";
import type { BuildingExploreManifest } from "./manifest.ts";

/**
 * Floor manifests by project slug. Adding a project is one entry here plus its
 * manifest file: no component or page changes.
 *
 * Being listed does not make a manifest visible. Only an "approved" manifest
 * whose levels and heights are verified is released to a project page
 * (resolve.ts); HOLM Central's is a draft and is not.
 */
export const EXPLORE_MANIFESTS: Readonly<Record<string, BuildingExploreManifest>> = {
  [HOLM_CENTRAL_EXPLORE.projectId]: HOLM_CENTRAL_EXPLORE,
};

export function exploreManifestFor(slug: string): BuildingExploreManifest | null {
  return Object.prototype.hasOwnProperty.call(EXPLORE_MANIFESTS, slug) ? EXPLORE_MANIFESTS[slug] : null;
}

/** MediaAsset ids a manifest's tours reference; the only ones the server looks up. */
export function exploreMediaAssetIds(manifest: BuildingExploreManifest): string[] {
  if (manifest.unitViews && !manifest.unitViews.includes("tour")) return [];
  const ids = manifest.tours.flatMap((tour) => tour.scenes.flatMap((scene) => (scene.image.source === "published" ? [scene.image.mediaAssetId] : [])));
  return [...new Set(ids)];
}
