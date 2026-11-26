/**
 * The staging-only four-mode review route.
 *
 * It must show the synthetic TEST-TOWER and nothing else, from staged,
 * hash-pinned copies, and it must not exist in any build that was not asked
 * for it. The production lab and project-page gates are unchanged.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { FIXTURE_MANIFEST, FIXTURE_MODEL_URL, FIXTURE_PROJECT } from "../src/lib/explore/fixtures.ts";
import type { BuildingExploreManifest } from "../src/lib/explore/manifest.ts";
import { resolveExplore } from "../src/lib/explore/resolve.ts";
import { REVIEW_ASSETS, REVIEW_ASSETS_BASE, reviewAssetUrl } from "../src/lib/explore/review-assets.ts";
import { HOLM_CENTRAL_EXPLORE } from "../src/lib/holm-central-explore.ts";
import { HOLM_CENTRAL_MODEL } from "../src/lib/holm-central-model.ts";
import { holmCentral } from "../src/lib/holm-central.ts";
import { exploreBinding } from "../src/lib/explore/resolve.ts";
import { isPanoramaFixture, panoramaFixtureUrl } from "../src/lib/viewer/panorama-fixtures.ts";
import { reviewDemoConfig } from "../next.config.ts";
import { keyFor, loadManifest, verifyAsset } from "../tools/review-assets/fetch.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const PROD = { nodeEnv: "production" } as const;
const STAGED = /^\/review-assets\/[a-f0-9]{16}\/[a-z0-9-]+\.(?:glb|jpg|svg)$/;

test("the review surface resolves the synthetic fixture from its staged copies, even in a production build", () => {
  const { experience, blockers } = resolveExplore(FIXTURE_MANIFEST, FIXTURE_PROJECT, { surface: "review", reviewAssets: reviewAssetUrl, ...PROD });
  assert.ok(experience, blockers.join("; "));
  assert.equal(experience.kind, "fixture");
  const urls = [
    ...experience.plans.map((p) => p.imageUrl),
    ...experience.units.map((u) => u.dollhouse?.modelUrl),
    ...experience.units.flatMap((u) => u.tour?.tour.scenes.flatMap((s) => [s.imageUrl, s.compactImageUrl]) ?? []),
  ].filter((u): u is string => typeof u === "string");
  assert.ok(urls.length >= 10, "plan, apartment model and tour images are all staged");
  for (const url of urls) assert.match(url, STAGED);
  assert.ok(!JSON.stringify(experience).includes("/labs/"), "no lab URL reaches the review page");
  assert.ok(experience.units.some((u) => u.tour?.tour.placeholder === true), "the tour still says it is generated");
});

test("the review surface refuses everything but the fixture, and refuses it without staged assets", () => {
  assert.equal(resolveExplore(FIXTURE_MANIFEST, FIXTURE_PROJECT, { surface: "review", ...PROD }).experience, null);
  const holm = exploreBinding({ ...holmCentral, immersive: HOLM_CENTRAL_MODEL });
  assert.equal(resolveExplore(HOLM_CENTRAL_EXPLORE, holm, { surface: "review", reviewAssets: reviewAssetUrl, ...PROD }).experience, null);
  const approved: BuildingExploreManifest = { ...FIXTURE_MANIFEST, review: "approved" };
  assert.equal(resolveExplore(approved, FIXTURE_PROJECT, { surface: "review", reviewAssets: reviewAssetUrl, ...PROD }).experience, null);
});

test("the existing gates are unchanged: no fixture or draft on a project page or in a production lab", () => {
  for (const surface of ["lab", "project"] as const) {
    assert.equal(resolveExplore(FIXTURE_MANIFEST, FIXTURE_PROJECT, { surface, ...PROD }).experience, null, surface);
    // Staged assets offered to another surface are ignored, not used to open it.
    assert.equal(resolveExplore(FIXTURE_MANIFEST, FIXTURE_PROJECT, { surface, reviewAssets: reviewAssetUrl, ...PROD }).experience, null, surface);
  }
  assert.equal(resolveExplore(FIXTURE_MANIFEST, FIXTURE_PROJECT, { surface: "project", nodeEnv: "development" }).experience, null);
  const lab = resolveExplore(FIXTURE_MANIFEST, FIXTURE_PROJECT, { surface: "lab", nodeEnv: "development" }).experience;
  assert.ok(lab && JSON.stringify(lab).includes("/labs/"), "the development lab still serves its own generated assets");
});

test("the staged set is exactly what the fixture needs, pinned by SHA-256", () => {
  const needed = new Set<string>([FIXTURE_MODEL_URL]);
  for (const plan of FIXTURE_MANIFEST.plans) if (plan.image?.source === "fixture") needed.add(plan.image.path);
  for (const d of FIXTURE_MANIFEST.dollhouses ?? []) if (d.model?.source === "fixture") needed.add(d.model.path);
  for (const tour of FIXTURE_MANIFEST.tours) {
    for (const scene of tour.scenes) {
      if (scene.image.source !== "fixture" || !isPanoramaFixture(scene.image.fixture)) continue;
      needed.add(panoramaFixtureUrl(scene.image.fixture));
      needed.add(panoramaFixtureUrl(scene.image.fixture, true));
    }
  }
  assert.deepEqual(new Set(REVIEW_ASSETS.map((a) => a.labPath)), needed);
  for (const asset of REVIEW_ASSETS) {
    assert.match(asset.sha256, /^[a-f0-9]{64}$/);
    assert.ok(asset.bytes > 0);
    assert.equal(reviewAssetUrl(asset.labPath), `${REVIEW_ASSETS_BASE}/${asset.sha256.slice(0, 16)}/${asset.file}`);
  }
  assert.equal(reviewAssetUrl("/labs/floor-fixture/anything-else.glb"), null);
});

test("the route exists only when a build asks for it with an exact, non-Aarvasa host", () => {
  const HOST = "review-branch.example0app.amplifyapp.com";
  assert.deepEqual(reviewDemoConfig({}), { enabled: false, host: null });
  assert.deepEqual(reviewDemoConfig({ AARVASA_REVIEW_DEMO: "staging" }), { enabled: false, host: null });
  assert.deepEqual(reviewDemoConfig({ AARVASA_REVIEW_HOST: HOST }), { enabled: false, host: null });
  assert.deepEqual(reviewDemoConfig({ AARVASA_REVIEW_DEMO: "staging", AARVASA_REVIEW_HOST: HOST }), { enabled: true, host: HOST });
  for (const bad of ["aarvasa.com", "www.aarvasa.com", "review.aarvasa.com", "https://x.example.com", "x.example.com:3000", "X.example.com", "localhost", "*.amplifyapp.com", "x.example.com/review"]) {
    assert.equal(reviewDemoConfig({ AARVASA_REVIEW_DEMO: "staging", AARVASA_REVIEW_HOST: bad }).enabled, false, bad);
  }
  assert.equal(reviewDemoConfig({ AARVASA_REVIEW_DEMO: "production", AARVASA_REVIEW_HOST: HOST }).enabled, false);
});

test("the review page is only a page.review.tsx, so default builds do not route it", () => {
  const dir = path.join(ROOT, "src/app/review/four-modes");
  assert.deepEqual(readdirSync(dir).sort(), ["page.review.tsx"]);
  assert.ok(!existsSync(path.join(ROOT, "src/app/review/page.tsx")));
});

test("the asset fetcher refuses outside a review build and rejects altered files", () => {
  const run = spawnSync(process.execPath, [path.join(ROOT, "tools/review-assets/fetch.mjs")], { env: { PATH: process.env.PATH, NODE_ENV: "test" }, encoding: "utf8" });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /refusing/);
  const assets = loadManifest(ROOT);
  assert.equal(assets.length, REVIEW_ASSETS.length);
  const dir = mkdtempSync(path.join(tmpdir(), "review-assets-"));
  const file = path.join(dir, "x");
  writeFileSync(file, "not the asset");
  assert.equal(verifyAsset(file, assets[0]), false);
  assert.equal(verifyAsset(path.join(dir, "missing"), assets[0]), false);
  assert.equal(keyFor(assets[0]), `${assets[0].sha256.slice(0, 16)}/${assets[0].file}`);
});

test("viewer downloads send the site's own credentials to the site only, and none to the CDN", async () => {
  const { readFile } = await import("node:fs/promises");
  for (const file of ["src/lib/viewer/playcanvas/model-loader.ts", "src/lib/viewer/playcanvas/panorama.ts", "src/components/viewer/panorama-tour.tsx"]) {
    const source = await readFile(path.join(ROOT, file), "utf8");
    // "same-origin": a staging deployment's basic auth reaches its own files; cross-origin (CDN) requests carry nothing.
    assert.match(source, /credentials: "same-origin"/, file);
    assert.doesNotMatch(source, /credentials: "include"/, file);
  }
});
