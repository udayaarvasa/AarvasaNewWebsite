/**
 * The gate between a floor manifest and a visitor.
 *
 * What is pinned here is refusal. A synthetic fixture and a draft exist for
 * the development lab and must never reach a project page or a production
 * build. An approved manifest still shows no floor until its level structure
 * AND its floor heights are verified, no plan until the drawing may be
 * published, and no home whose type is not in the project's own inventory.
 * What is missing is reported as an unavailable state, never filled in.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { FIXTURE_MANIFEST, FIXTURE_PROJECT, FIXTURE_UNIT_TYPES } from "../src/lib/explore/fixtures.ts";
import type { BuildingExploreManifest, Evidence } from "../src/lib/explore/manifest.ts";
import { EXPLORE_MANIFESTS, exploreManifestFor, exploreMediaAssetIds } from "../src/lib/explore/registry.ts";
import { EXPLORE_NOTICES, EXPLORE_UNAVAILABLE, exploreBinding, resolveExplore } from "../src/lib/explore/resolve.ts";
import { parseSelection } from "../src/lib/explore/explore-state.ts";
import { HOLM_CENTRAL_EXPLORE } from "../src/lib/holm-central-explore.ts";
import { HOLM_CENTRAL_MODEL } from "../src/lib/holm-central-model.ts";
import { holmCentral } from "../src/lib/holm-central.ts";
import { sanitizeViewerEvent } from "../src/lib/viewer/analytics.ts";

const DEV = { nodeEnv: "development" } as const;
const PROD = { nodeEnv: "production" } as const;
const VERIFIED: Evidence = { status: "verified", source: "test: a developer level schedule" };

const holm = exploreBinding({ ...holmCentral, immersive: HOLM_CENTRAL_MODEL });

/** The fixture's geometry and data, relabelled as a reviewed real project, to test the approved path. */
function approved(overrides: Partial<BuildingExploreManifest> = {}): BuildingExploreManifest {
  return {
    ...FIXTURE_MANIFEST,
    review: "approved",
    evidence: { levels: VERIFIED, elevations: VERIFIED, plans: VERIFIED, unitMapping: VERIFIED, tours: VERIFIED },
    plans: FIXTURE_MANIFEST.plans.map((plan) => (plan.image ? { ...plan, image: { source: "site" as const, path: "/images/test-project/plans/typical.webp" } } : plan)),
    tours: [],
    dollhouses: [],
    units: FIXTURE_MANIFEST.units.map((unit) => ({ id: unit.id, label: unit.label, floorId: unit.floorId, slotId: unit.slotId, unitType: unit.unitType })),
    ...overrides,
  };
}

test("the synthetic fixture runs in the development lab and nowhere else", () => {
  const lab = resolveExplore(FIXTURE_MANIFEST, FIXTURE_PROJECT, { surface: "lab", ...DEV });
  assert.ok(lab.experience);
  assert.deepEqual(lab.blockers, []);
  assert.equal(lab.experience.kind, "fixture");
  assert.deepEqual(lab.experience.notices, [EXPLORE_NOTICES.fixture]);

  for (const options of [
    { surface: "project", ...DEV },
    { surface: "project", ...PROD },
    { surface: "lab", ...PROD },
  ] as const) {
    const refused = resolveExplore(FIXTURE_MANIFEST, FIXTURE_PROJECT, options);
    assert.equal(refused.experience, null, JSON.stringify(options));
    assert.equal(refused.blockers.length, 1);
  }
});

test("the fixture exercises every state the explorer has", () => {
  const { experience } = resolveExplore(FIXTURE_MANIFEST, FIXTURE_PROJECT, { surface: "lab", ...DEV });
  assert.ok(experience);
  const floor = (id: string) => experience.floors.find((f) => f.id === id)!;
  const unit = (id: string) => experience.units.find((u) => u.id === id)!;

  // Levels that cannot be explored are listed, and still pickable volumes.
  assert.equal(floor("lobby").selectable, false);
  assert.equal(floor("plant").selectable, false);
  assert.equal(experience.floorLayer.volumes.length, 6);
  assert.deepEqual(experience.floorLayer.volumes.filter((v) => !v.selectable).map((v) => v.id), ["lobby", "plant"]);

  // A floor with no plan says so; a plan with no drawing still has its outlines.
  assert.equal(floor("level-3").planId, null);
  assert.equal(floor("level-3").planUnavailable, EXPLORE_UNAVAILABLE.plan);
  assert.deepEqual(floor("level-3").unitIds, []);
  assert.equal(experience.plans.find((p) => p.id === "upper")?.imageUrl, null);
  assert.deepEqual(floor("level-4").unitIds, ["t-401", "t-402"]);
  assert.equal(experience.plans.find((p) => p.id === "typical")?.imageUrl, "/labs/floor-fixture/plan-typical.svg");

  // A home with a tour, and one without.
  assert.equal(unit("t-101").tour?.tour.scenes.length, 5);
  assert.equal(unit("t-101").tour?.tour.placeholder, true);
  assert.deepEqual(Object.keys(unit("t-101").tour?.positions ?? {}), ["living", "bedroom", "guest", "kitchen", "bathroom"]);
  assert.equal(unit("t-101").tourUnavailable, null);
  assert.equal(unit("t-102").tour, null);
  assert.equal(unit("t-102").tourUnavailable, EXPLORE_UNAVAILABLE.tour);
  assert.equal(unit("t-101").dollhouse?.synthetic, true);
  assert.equal(unit("t-102").dollhouse, null);

  // And the address bar can reach each of them, and nothing else.
  assert.equal(parseSelection("?floor=level-1&unit=t-101&view=tour", experience).view, "tour");
  assert.equal(parseSelection("?floor=level-1&unit=t-102&view=tour", experience).view, "plan");
  assert.equal(parseSelection("?floor=lobby", experience).floorId, null);
});

test("HOLM Central's floors are a draft: never on the project page, in any build", () => {
  assert.equal(HOLM_CENTRAL_EXPLORE.review, "draft");
  assert.equal(HOLM_CENTRAL_EXPLORE.projectId, holmCentral.slug);
  assert.equal(HOLM_CENTRAL_EXPLORE.evidence.levels.status, "verified");
  assert.equal(HOLM_CENTRAL_EXPLORE.evidence.elevations.status, "estimated");
  for (const fact of ["plans", "unitMapping", "tours"] as const) assert.equal(HOLM_CENTRAL_EXPLORE.evidence[fact].status, "unresolved");

  for (const nodeEnv of ["development", "production", "test"]) {
    assert.equal(resolveExplore(HOLM_CENTRAL_EXPLORE, holm, { surface: "project", nodeEnv }).experience, null, nodeEnv);
  }
  assert.equal(resolveExplore(HOLM_CENTRAL_EXPLORE, holm, { surface: "lab", ...PROD }).experience, null);
});

test("in the lab the HOLM draft offers eight floors and nothing it cannot support", () => {
  const { experience, blockers } = resolveExplore(HOLM_CENTRAL_EXPLORE, holm, { surface: "lab", ...DEV });
  assert.ok(experience);
  assert.deepEqual(blockers, []);
  assert.deepEqual(experience.notices, [EXPLORE_NOTICES.draft]);
  assert.deepEqual(experience.floors.filter((f) => f.selectable).map((f) => f.shortLabel), ["1", "2", "3", "4", "5", "6", "7", "8"]);
  assert.deepEqual(experience.floors.filter((f) => !f.selectable).map((f) => f.id), ["podium", "roof"]);
  assert.deepEqual(experience.plans, []);
  assert.deepEqual(experience.units, []);
  assert.ok(experience.floors.filter((f) => f.selectable).every((f) => f.planUnavailable === EXPLORE_UNAVAILABLE.plan && f.unitIds.length === 0));
});

test("simply marking the HOLM draft approved does not release it: its floor heights are estimates", () => {
  const promoted = { ...HOLM_CENTRAL_EXPLORE, review: "approved" as const };
  for (const surface of ["project", "lab"] as const) {
    const result = resolveExplore(promoted, holm, { surface, ...DEV });
    assert.equal(result.experience, null);
    assert.match(result.blockers[0], /floor heights are estimated/);
  }
  // With surveyed heights recorded, the floors — and only the floors — go live.
  const surveyed = { ...promoted, evidence: { ...promoted.evidence, elevations: VERIFIED } };
  const live = resolveExplore(surveyed, holm, { surface: "project", ...PROD });
  assert.ok(live.experience);
  assert.equal(live.experience.kind, "approved");
  assert.deepEqual(live.experience.notices, []);
  assert.equal(live.experience.floors.filter((f) => f.selectable).length, 8);
  assert.deepEqual([live.experience.plans.length, live.experience.units.length], [0, 0]);
});

test("the registry holds HOLM's draft, and nothing in it points at unreleased media", async () => {
  assert.deepEqual(Object.keys(EXPLORE_MANIFESTS), [holmCentral.slug]);
  assert.equal(exploreManifestFor(holmCentral.slug), HOLM_CENTRAL_EXPLORE);
  assert.equal(exploreManifestFor("toString"), null);
  assert.equal(exploreManifestFor("reef-996-dubai-production-city"), null);
  assert.deepEqual(exploreMediaAssetIds(HOLM_CENTRAL_EXPLORE), []);
  assert.deepEqual([HOLM_CENTRAL_EXPLORE.plans.length, HOLM_CENTRAL_EXPLORE.units.length, HOLM_CENTRAL_EXPLORE.tours.length], [0, 0, 0]);

  // No path into the gitignored staging directory where the uncleared HOLM gallery sits.
  for (const file of ["src/lib/holm-central-explore.ts", "src/lib/explore/registry.ts", "src/lib/explore/resolve.ts", "src/lib/services/project-explore.ts"]) {
    const source = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(source, /["'`]\/media\/|public\/media\/holm-central["'`]/, file);
  }
});

test("a manifest is bound to its own project and its own model", () => {
  const manifest = approved();
  assert.ok(resolveExplore(manifest, FIXTURE_PROJECT, { surface: "project", ...PROD }).experience);
  assert.equal(resolveExplore(manifest, { ...FIXTURE_PROJECT, slug: "another-project" }, { surface: "project", ...PROD }).experience, null);
  assert.equal(resolveExplore(manifest, { ...FIXTURE_PROJECT, modelId: "someothermodel01" }, { surface: "project", ...PROD }).experience, null);
  assert.equal(resolveExplore(manifest, { ...FIXTURE_PROJECT, modelId: null }, { surface: "project", ...PROD }).experience, null);
  assert.equal(resolveExplore({ ...manifest, frame: { metresPerUnit: 0, originM: [0, 0, 0] } }, FIXTURE_PROJECT, { surface: "project", ...PROD }).experience, null);
});

test("each part goes live on its own evidence: floors first, then plans, homes and tours", () => {
  const unresolved: Evidence = { status: "unresolved", source: "test" };
  const estimated: Evidence = { status: "estimated", source: "test" };

  // Verified floors, plans not cleared: floors only, each saying why it has no plan.
  const floorsOnly = resolveExplore(approved({ evidence: { levels: VERIFIED, elevations: VERIFIED, plans: estimated, unitMapping: VERIFIED, tours: VERIFIED } }), FIXTURE_PROJECT, {
    surface: "project",
    ...PROD,
  });
  assert.ok(floorsOnly.experience);
  assert.deepEqual([floorsOnly.experience.plans.length, floorsOnly.experience.units.length], [0, 0]);
  assert.equal(floorsOnly.experience.floors.find((f) => f.id === "level-1")?.planUnavailable, EXPLORE_UNAVAILABLE.planRights);
  assert.ok(floorsOnly.blockers.some((b) => b.includes("floor plans are estimated")));

  // Plans cleared, unit mapping unresolved: plans with no homes to select.
  const plansOnly = resolveExplore(approved({ evidence: { levels: VERIFIED, elevations: VERIFIED, plans: VERIFIED, unitMapping: unresolved, tours: VERIFIED } }), FIXTURE_PROJECT, {
    surface: "project",
    ...PROD,
  });
  assert.equal(plansOnly.experience?.plans.length, 2);
  assert.deepEqual(plansOnly.experience?.units, []);

  // Levels unverified: nothing at all.
  assert.equal(resolveExplore(approved({ evidence: { levels: estimated, elevations: VERIFIED, plans: VERIFIED, unitMapping: VERIFIED, tours: VERIFIED } }), FIXTURE_PROJECT, { surface: "project", ...PROD }).experience, null);
  // "synthetic" evidence counts for a fixture only.
  assert.equal(resolveExplore({ ...FIXTURE_MANIFEST, review: "approved" }, FIXTURE_PROJECT, { surface: "project", ...PROD }).experience, null);
});

test("a home takes its figures from the project's inventory, and a type that is not there is not shown", () => {
  const { experience } = resolveExplore(approved(), FIXTURE_PROJECT, { surface: "project", ...PROD });
  assert.ok(experience);
  const studio = experience.units.find((u) => u.id === "t-102")!;
  assert.deepEqual(studio.type, { key: "TEST_STUDIO", label: "Test studio", bedrooms: 0, minSqft: 400, maxSqft: 400, fromPrice: 1_000_000, toPrice: 1_000_000, available: null });

  // The inventory changes; the home follows it, because the manifest holds no figures.
  const repriced = FIXTURE_UNIT_TYPES.map((t) => (t.type === "TEST_STUDIO" ? { ...t, fromPrice: 1_250_000, toPrice: 1_400_000, available: 3 } : t));
  const after = resolveExplore(approved(), { ...FIXTURE_PROJECT, unitTypes: repriced }, { surface: "project", ...PROD });
  assert.deepEqual(
    [after.experience?.units.find((u) => u.id === "t-102")?.type.fromPrice, after.experience?.units.find((u) => u.id === "t-102")?.type.available],
    [1_250_000, 3],
  );

  // A type the project does not sell.
  const without = resolveExplore(approved(), { ...FIXTURE_PROJECT, unitTypes: FIXTURE_UNIT_TYPES.filter((t) => t.type !== "TEST_TWO_BED") }, { surface: "project", ...PROD });
  assert.ok(without.experience);
  assert.equal(without.experience.units.some((u) => u.type.key === "TEST_TWO_BED"), false);
  assert.deepEqual(without.experience.floors.find((f) => f.id === "level-4")?.unitIds, []);
  assert.ok(without.blockers.some((b) => b.includes('unit type "TEST_TWO_BED" is not in the project\'s inventory')));
});

test("malformed parts are dropped and named, never guessed at", () => {
  const manifest = approved({
    floors: [
      ...FIXTURE_MANIFEST.floors,
      { id: "Bad Id", label: "x", shortLabel: "x", kind: "residential", selectable: true, band: null },
      { id: "level-1", label: "Duplicate", shortLabel: "1", kind: "residential", selectable: true, band: null },
      { id: "upside-down", label: "Upside down", shortLabel: "U", kind: "residential", selectable: true, band: { footprints: FIXTURE_MANIFEST.floors[1].band!.footprints, baseM: 30, topM: 25 } },
    ],
    units: [
      ...approved().units,
      { id: "t-901", label: "T 901", floorId: "plant", slotId: "a", unitType: "TEST_STUDIO" },
      { id: "t-902", label: "T 902", floorId: "level-3", slotId: "a", unitType: "TEST_STUDIO" },
      { id: "t-903", label: "T 903", floorId: "level-1", slotId: "nowhere", unitType: "TEST_STUDIO" },
      { id: "t-904", label: "T 904", floorId: "level-1", slotId: "a", unitType: "TEST_STUDIO" },
    ],
  });
  const { experience, blockers } = resolveExplore(manifest, FIXTURE_PROJECT, { surface: "project", ...PROD });
  assert.ok(experience);
  assert.equal(experience.floors.filter((f) => f.id === "level-1").length, 1);
  assert.equal(experience.floors.some((f) => f.id === "Bad Id"), false);
  // A floor whose band makes no sense is still listed, but cannot be pointed at.
  const upsideDown = experience.floors.find((f) => f.id === "upside-down");
  assert.deepEqual([upsideDown?.pickable, upsideDown?.band], [false, null]);
  assert.equal(experience.floorLayer.volumes.some((v) => v.id === "upside-down"), false);
  for (const id of ["t-901", "t-902", "t-903", "t-904"]) assert.equal(experience.units.some((u) => u.id === id), false, id);
  assert.equal(blockers.length, 7);
});

test("a plan image must be a reviewed site image: not a fixture, not the staging directory, not another host", () => {
  const withImage = (image: { source: "site" | "fixture"; path: string }) =>
    resolveExplore(approved({ plans: [{ ...FIXTURE_MANIFEST.plans[0], image }] }), FIXTURE_PROJECT, { surface: "project", ...PROD });

  assert.equal(withImage({ source: "site", path: "/images/test-project/plans/typical.webp" }).experience?.plans[0]?.imageUrl, "/images/test-project/plans/typical.webp");
  for (const image of [
    { source: "fixture", path: "/labs/floor-fixture/plan-typical.svg" },
    { source: "site", path: "/media/holm-central/floor-plan-1.jpg" },
    { source: "site", path: "/labs/floor-fixture/plan-typical.svg" },
    { source: "site", path: "https://assets.holm.ae/plan.jpg" },
    { source: "site", path: "//evil.example/plan.jpg" },
    { source: "site", path: "/images/../media/holm-central/floor-plan-1.jpg" },
  ] as const) {
    const result = withImage(image);
    assert.deepEqual(result.experience?.plans, [], image.path);
    assert.ok(result.blockers.some((b) => b.startsWith('plan "typical"')), image.path);
  }
});

test("a tour needs panoramas that passed publication; test grids never stand in for them", () => {
  const tour = FIXTURE_MANIFEST.tours[0];
  const units = approved().units.map((u) => (u.id === "t-101" ? { ...u, tourId: tour.id } : u));

  // Fixture panoramas in a reviewed manifest: the tour is refused, and the home says it has none.
  const fixtureImages = resolveExplore(approved({ tours: [tour], units }), FIXTURE_PROJECT, { surface: "project", ...DEV, cdnOrigin: "https://cdn.example" });
  assert.equal(fixtureImages.experience?.units.find((u) => u.id === "t-101")?.tour, null);
  assert.equal(fixtureImages.experience?.units.find((u) => u.id === "t-101")?.tourUnavailable, EXPLORE_UNAVAILABLE.tour);

  // Published panoramas of this project, through the same key and origin rules as a project tour.
  const published = new Map(
    tour.scenes.map(({ id: room }) => [
      `asset-${room}`,
      { id: `asset-${room}`, entryKey: `m/abcdef123456/0123456789abcdef/${room}.jpg`, altText: `The ${room}.`, initialView: null },
    ]),
  );
  const realTour = { ...tour, scenes: tour.scenes.map((scene) => ({ ...scene, image: { source: "published" as const, mediaAssetId: `asset-${scene.id}` } })) };
  assert.deepEqual(exploreMediaAssetIds(approved({ tours: [realTour] })), ["asset-living", "asset-bedroom", "asset-guest", "asset-kitchen", "asset-bathroom"]);

  const live = resolveExplore(approved({ tours: [realTour], units }), FIXTURE_PROJECT, { surface: "project", ...DEV, published, cdnOrigin: "https://cdn.example" });
  const resolved = live.experience?.units.find((u) => u.id === "t-101")?.tour;
  assert.equal(resolved?.tour.placeholder, false);
  assert.deepEqual(resolved?.tour.scenes.map((s) => s.imageUrl), tour.scenes.map(({ id: room }) => room).map((room) => `https://cdn.example/m/abcdef123456/0123456789abcdef/${room}.jpg`));
  assert.equal(resolved?.tour.scenes[0].alt, "The living.");

  // One room unpublished: it is dropped, and so are the hotspots that led to it.
  const partial = new Map([...published].filter(([id]) => id !== "asset-bathroom"));
  const two = resolveExplore(approved({ tours: [realTour], units }), FIXTURE_PROJECT, { surface: "project", ...DEV, published: partial, cdnOrigin: "https://cdn.example" });
  const twoRooms = two.experience?.units.find((u) => u.id === "t-101")?.tour;
  assert.deepEqual(twoRooms?.tour.scenes.map((s) => s.id), ["living", "bedroom", "guest", "kitchen"]);
  assert.deepEqual(twoRooms?.tour.scenes[0].hotspots.map((h) => h.id), ["to-bedroom", "to-guest", "to-kitchen"]);
  assert.deepEqual(Object.keys(twoRooms?.positions ?? {}), ["living", "bedroom", "guest", "kitchen"]);

  // Nothing published, or tours not cleared at all: no tour, and the reason says which.
  const none = resolveExplore(approved({ tours: [realTour], units }), FIXTURE_PROJECT, { surface: "project", ...DEV, cdnOrigin: "https://cdn.example" });
  assert.equal(none.experience?.units.find((u) => u.id === "t-101")?.tour, null);
  const uncleared = resolveExplore(
    approved({ tours: [realTour], units, evidence: { levels: VERIFIED, elevations: VERIFIED, plans: VERIFIED, unitMapping: VERIFIED, tours: { status: "unresolved", source: "test" } } }),
    FIXTURE_PROJECT,
    { surface: "project", ...DEV, published, cdnOrigin: "https://cdn.example" },
  );
  assert.equal(uncleared.experience?.units.find((u) => u.id === "t-101")?.tourUnavailable, EXPLORE_UNAVAILABLE.tourRights);
});

test("a dollhouse is shown only for a shell whose evidence is established", () => {
  const shell = FIXTURE_MANIFEST.dollhouses[0];
  const units = approved().units.map((u) => (u.id === "t-101" ? { ...u, dollhouseId: shell.id } : u));
  const synthetic = resolveExplore(approved({ dollhouses: [shell], units }), FIXTURE_PROJECT, { surface: "project", ...PROD });
  assert.equal(synthetic.experience?.units.find((u) => u.id === "t-101")?.dollhouse, null, "a synthetic shell in a reviewed manifest");

  const measured = resolveExplore(approved({ dollhouses: [{ ...shell, evidence: { status: "verified", source: "test: dimensioned unit plan" } }], units }), FIXTURE_PROJECT, { surface: "project", ...PROD });
  const dollhouse = measured.experience?.units.find((u) => u.id === "t-101")?.dollhouse;
  assert.deepEqual([dollhouse?.synthetic, dollhouse?.ceilingHeightM, dollhouse?.rooms.length], [false, 2.9, 5]);
});

test("the development fixtures and the lab are closed in production builds", async () => {
  const route = await readFile(new URL("../src/app/labs/floor-fixture/[file]/route.ts", import.meta.url), "utf8");
  assert.match(route, /if \(process\.env\.NODE_ENV === "production"\) return new Response\("Not found", \{ status: 404 \}\);/);
  const page = await readFile(new URL("../src/app/labs/[lab]/page.tsx", import.meta.url), "utf8");
  assert.match(page, /const LABS = process\.env\.NODE_ENV === "production" \? \[\] : \["viewer", "floors"\];/);
  assert.match(page, /if \(process\.env\.NODE_ENV === "production"\) notFound\(\);/);
  // The fixture is reachable from the lab alone: no project file imports it.
  const service = await readFile(new URL("../src/lib/services/project-explore.ts", import.meta.url), "utf8");
  const projectPage = await readFile(new URL("../src/app/projects/[slug]/page.tsx", import.meta.url), "utf8");
  for (const source of [service, projectPage]) assert.doesNotMatch(source, /explore\/fixtures/);
  assert.match(service, /if \(manifest\.review !== "approved"\) return null;/);
});

test("explorer analytics carry ids and fixed categories only", () => {
  assert.deepEqual(sanitizeViewerEvent("floor_selected", { project: "holm-central-jumeirah-garden-city", floorId: "level-3", via: "model", label: "3rd floor" }), {
    name: "floor_selected",
    props: { project: "holm-central-jumeirah-garden-city", floorId: "level-3", via: "model" },
  });
  assert.deepEqual(sanitizeViewerEvent("unit_view_opened", { unitId: "a-204", unitView: "tour", price: 1_000_000 })?.props, { unitId: "a-204", unitView: "tour" });
  assert.deepEqual(sanitizeViewerEvent("unit_selected", { unitId: "A 204 <b>", via: "anywhere" })?.props, {});
});

test("material looks reach the explorer cleaned, and only stated ones", () => {
  const holmLab = resolveExplore(HOLM_CENTRAL_EXPLORE, holm, { surface: "lab", ...DEV });
  assert.deepEqual(holmLab.experience?.materialLooks.map((l) => l.material), ["balustrade", "glass"]);
  assert.ok(HOLM_CENTRAL_EXPLORE.presentation?.source.includes("renders"));
  const odd = approved({
    presentation: {
      materials: [
        { material: "glass", opacity: 2, roughness: 0.1, metalness: -1 },
        { material: "", opacity: 0.5 },
      ],
      source: "test",
    },
  });
  assert.deepEqual(resolveExplore(odd, FIXTURE_PROJECT, { surface: "project", ...PROD }).experience?.materialLooks, [{ material: "glass", roughness: 0.1 }]);
  assert.deepEqual(resolveExplore(approved(), FIXTURE_PROJECT, { surface: "project", ...PROD }).experience?.materialLooks, []);
});

test("arrival directions survive the tour sanitiser; nonsense ones drop the hotspot", async () => {
  const { sanitizeTour } = await import("../src/lib/viewer/tour.ts");
  const scene = (id: string, target: string, arrival: unknown) => ({
    id,
    title: id,
    alt: id,
    imageUrl: `/labs/panoramas/${id}.jpg`,
    hotspots: [{ id: "go", label: "Go", yawDeg: 10, pitchDeg: 0, targetSceneId: target, arrivalYawDeg: arrival }],
  });
  const { tour, problems } = sanitizeTour({ label: "t", startSceneId: "a", scenes: [scene("a", "b", 370), scene("b", "a", "east")] }, []);
  assert.equal(tour?.scenes[0].hotspots[0].arrivalYawDeg, 10, "normalised to (−180, 180]");
  assert.equal(tour?.scenes[1].hotspots.length, 0);
  assert.ok(problems.some((p) => /arrival yaw/.test(p)));
});

test("a dollhouse model is shown only from an allowed place", () => {
  const fixture = resolveExplore(FIXTURE_MANIFEST, FIXTURE_PROJECT, { surface: "lab", ...DEV });
  assert.equal(fixture.experience?.units.find((u) => u.id === "t-101")?.dollhouse?.modelUrl, "/labs/floor-fixture/flat-t101.glb");

  const measured = { ...FIXTURE_MANIFEST.dollhouses[0], evidence: { status: "verified" as const, source: "test: dimensioned unit plan" } };
  const units = approved().units.map((u) => (u.id === "t-101" ? { ...u, dollhouseId: measured.id } : u));
  const withModel = (model: { source: "site" | "fixture"; path: string }) =>
    resolveExplore(approved({ dollhouses: [{ ...measured, model }], units }), FIXTURE_PROJECT, { surface: "project", ...PROD });

  assert.equal(withModel({ source: "site", path: "/models/test-project/type-a.glb" }).experience?.units.find((u) => u.id === "t-101")?.dollhouse?.modelUrl, "/models/test-project/type-a.glb");
  for (const model of [
    { source: "fixture", path: "/labs/floor-fixture/flat-t101.glb" },
    { source: "site", path: "/media/m/abc/def/scene.glb" },
    { source: "site", path: "https://example.com/flat.glb" },
  ] as const) {
    const result = withModel(model);
    const dollhouse = result.experience?.units.find((u) => u.id === "t-101")?.dollhouse;
    assert.equal(dollhouse?.modelUrl, null, model.path);
    assert.ok(dollhouse, "the outline dollhouse is still offered");
    assert.ok(result.blockers.some((b) => /model path is not allowed/.test(b)), model.path);
  }
});

test("verified levels require a source before release", () => {
  const manifest = approved();
  const result = resolveExplore({ ...manifest, evidence: { ...manifest.evidence, levels: { status: "verified", source: " " } } }, FIXTURE_PROJECT, { surface: "project", ...PROD });
  assert.equal(result.experience, null);
});

test("a staged unit view is unavailable through a deep link as well as the mode bar", () => {
  const { experience } = resolveExplore({ ...FIXTURE_MANIFEST, unitViews: ["apartment"] }, FIXTURE_PROJECT, { surface: "lab", ...DEV });
  assert.ok(experience);
  const query = "?floor=level-1&unit=t-101&view=";
  assert.equal(parseSelection(query + "tour", experience).view, "plan");
  assert.equal(parseSelection(query + "dollhouse", experience).view, "dollhouse");
});
