import manifest from "./review-assets.json" with { type: "json" };

/**
 * The staged copies of the synthetic fixture assets, for the staging-only
 * four-mode review route (src/app/review/four-modes/page.review.tsx).
 *
 * The lab renders these on request from gitignored Blender outputs and returns
 * 404 in production builds. A staging build cannot do that, so the exact bytes
 * the lab serves are pinned here by SHA-256, kept in a private bucket, and
 * downloaded and verified at build time by tools/review-assets/fetch.mjs —
 * only when AARVASA_REVIEW_DEMO=staging. Every one is synthetic and labelled
 * as such; none is developer media.
 */
export type ReviewAsset = { readonly labPath: string; readonly file: string; readonly sha256: string; readonly bytes: number };

export const REVIEW_ASSETS_BASE = "/review-assets";
export const REVIEW_ASSETS: readonly ReviewAsset[] = manifest.assets;

const SHA256 = /^[a-f0-9]{64}$/;
const FILE = /^[a-z0-9][a-z0-9-]*\.(?:glb|jpg|svg)$/;

/** The static URL of a lab path's staged copy, or null if it is not staged. */
export function reviewAssetUrl(labPath: string): string | null {
  const asset = REVIEW_ASSETS.find((a) => a.labPath === labPath);
  if (!asset || !SHA256.test(asset.sha256) || !FILE.test(asset.file)) return null;
  return `${REVIEW_ASSETS_BASE}/${asset.sha256.slice(0, 16)}/${asset.file}`;
}
