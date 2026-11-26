/**
 * The canonical sample-flat scene: one description the Blender build renders
 * the panoramas and the dollhouse from. It must keep the fixture's validated
 * geometry and IDs, and agree with the tour, the plan and the minimap.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { sampleFlatScene } from "../src/lib/explore/sample-flat-scene.ts";
import { FIXTURE_MANIFEST } from "../src/lib/explore/fixtures.ts";
import { SAMPLE_ROOMS } from "../src/lib/explore/sample-rooms.ts";
import { pointInPolygon } from "../src/lib/explore/floor-geometry.ts";
import { panoramaFixtureUrl } from "../src/lib/viewer/panorama-fixtures.ts";
import { sanitizeTour, sceneSource } from "../src/lib/viewer/tour.ts";

const scene = sampleFlatScene();
const shell = FIXTURE_MANIFEST.dollhouses[0];
const tour = FIXTURE_MANIFEST.tours.find((t) => t.id === "tour-a")!;
const plan = FIXTURE_MANIFEST.plans.find((p) => p.id === "typical")!;

test("the scene keeps the fixture's rooms, IDs and ceiling height exactly", () => {
  assert.deepEqual(
    scene.rooms.map((r) => [r.id, r.polygonM]),
    shell.rooms.map((r) => [r.id, r.polygonM.map((p) => [p[0], p[1]])]),
  );
  assert.equal(scene.ceilingHeightM, shell.ceilingHeightM);
  assert.equal(scene.synthetic, true);
});

test("its doors and windows are the sample rooms' own, one each", () => {
  const stated = Object.values(SAMPLE_ROOMS).reduce((n, room) => n + room.openings.length, 0);
  assert.equal(scene.openings.length, stated);
  // The living room's door to the bedroom and the bedroom's door to the living room are the same gap in the same wall.
  const a = scene.openings.find((o) => o.id === "living-door-1")!;
  const b = scene.openings.find((o) => o.id === "bedroom-door-2")!;
  assert.deepEqual([a.from, a.to], [b.from, b.to]);
});

test("each 360° camera stands where the tour's plan position puts it, at eye height", () => {
  assert.deepEqual(scene.cameras.map((c) => c.sceneId), tour.scenes.map((s) => s.id));
  for (const camera of scene.cameras) {
    const position = tour.scenes.find((s) => s.id === camera.sceneId)!.planPosition!;
    const [x, y, z] = camera.position;
    assert.ok(Math.abs((position.x - plan.width / 2) / 30 - x) < 1e-9, camera.sceneId);
    assert.ok(Math.abs((position.y - plan.height / 2) / 30 - z) < 1e-9, camera.sceneId);
    assert.equal(y, 1.5);
  }
});

test("furnishings stand inside their rooms, and none where a camera stands", () => {
  for (const f of scene.furnishings) {
    const room = scene.rooms.find((r) => r.id === f.roomId)!;
    assert.ok(pointInPolygon(f.position[0], f.position[2], room.polygonM), f.id);
    if (f.kind === "parametric") assert.ok(f.size && f.size.every((v) => v > 0), f.id);
  }
  for (const camera of scene.cameras) {
    for (const f of scene.furnishings.filter((x) => x.roomId === camera.roomId && x.model !== "rug" && x.model !== "pendant" && x.position[1] < 1.4)) {
      const gap = Math.hypot(f.position[0] - camera.position[0], f.position[2] - camera.position[2]);
      assert.ok(gap > 0.7, `${f.id} is ${gap.toFixed(2)} m from the ${camera.sceneId} camera`);
    }
  }
});

test("every asset is a recorded CC0 model; every parametric piece is one the build script knows", () => {
  const assets = new Set([
    "modern_arm_chair_01",
    "modern_coffee_table_01",
    "dining_chair_02",
    "side_table_01",
    "potted_plant_01",
    "potted_plant_02",
    "potted_plant_04",
    "ceramic_vase_01",
    "ceramic_vase_02",
    "ceramic_vase_03",
    "modern_ceiling_lamp_01",
    "mid_century_lounge_chair",
    "standing_picture_frame_01",
  ]);
  const pieces = new Set(["rug", "sectional", "media-wall", "artwork", "bed", "bench", "table-lamp", "wardrobe", "desk", "dining-table", "curtain", "kitchen-run", "island", "stool", "pendant", "bathtub", "vanity", "mirror", "wc", "wall-panel", "floor-lamp", "books"]);
  for (const f of scene.furnishings) assert.ok(f.kind === "asset" ? assets.has(f.model) : pieces.has(f.model), `${f.id}: ${f.model}`);
});

test("rooms get a phone-sized panorama, and the viewer picks it only when asked", () => {
  assert.equal(panoramaFixtureUrl("sample-living"), "/labs/panoramas/sample-living.jpg");
  assert.equal(panoramaFixtureUrl("sample-living", true), "/labs/panoramas/sample-living-2k.jpg");
  const { tour: clean, problems } = sanitizeTour(
    {
      label: "t",
      startSceneId: "a",
      scenes: [
        { id: "a", title: "A", alt: "A", imageUrl: "/labs/panoramas/a.jpg", compactImageUrl: "/labs/panoramas/a-2k.jpg", hotspots: [] },
        { id: "b", title: "B", alt: "B", imageUrl: "/labs/panoramas/b.jpg", compactImageUrl: "https://elsewhere.example/b.jpg", hotspots: [] },
      ],
    },
    [],
  );
  const [a, b] = clean!.scenes;
  assert.equal(sceneSource(a).url, "/labs/panoramas/a.jpg");
  assert.equal(sceneSource(a, true).url, "/labs/panoramas/a-2k.jpg");
  assert.equal(b.compactImageUrl, undefined, "a compact image from another host is dropped");
  assert.equal(sceneSource(b, true).url, "/labs/panoramas/b.jpg", "and the full image is used instead");
  assert.ok(problems.some((p) => /compact image URL is not allowed/.test(p)));
});
