/**
 * Checking a home's 360° tour against its floor plan before publication.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { FIXTURE_MANIFEST } from "../src/lib/explore/fixtures.ts";
import type { ExploreTour } from "../src/lib/explore/manifest.ts";
import { planBearing, validateTourAgainstPlan } from "../src/lib/explore/tour-validation.ts";

const tour = FIXTURE_MANIFEST.tours.find((t) => t.id === "tour-a")!;
const plan = FIXTURE_MANIFEST.plans.find((p) => p.id === "typical")!;
const clone = (): ExploreTour => JSON.parse(JSON.stringify(tour));

test("the sample tour passes every check", () => {
  assert.deepEqual(validateTourAgainstPlan(tour, plan, "a"), []);
});

test("plan bearings run clockwise from plan-up", () => {
  assert.equal(planBearing({ x: 0, y: 0 }, { x: 0, y: -1 }), 0);
  assert.equal(planBearing({ x: 0, y: 0 }, { x: 1, y: 0 }), 90);
  assert.equal(Math.abs(planBearing({ x: 0, y: 0 }, { x: 0, y: 1 })), 180);
});

test("a panorama stitched rotated is caught by its hotspots", () => {
  const rotated = clone();
  const living = rotated.scenes.find((s) => s.id === "living")!;
  for (const h of living.hotspots) h.yawDeg += 150;
  const issues = validateTourAgainstPlan(rotated, plan, "a");
  assert.ok(issues.some((i) => i.level === "error" && i.sceneId === "living" && /may be rotated/.test(i.message)), JSON.stringify(issues));
});

test("a camera outside the home, a one-way door and an unreachable room are reported", () => {
  const broken = clone();
  broken.scenes.find((s) => s.id === "bathroom")!.planPosition = { x: 990, y: 740 };
  broken.scenes.find((s) => s.id === "bedroom")!.hotspots = [];
  const living = broken.scenes.find((s) => s.id === "living")!;
  living.hotspots = living.hotspots.filter((h) => h.targetSceneId !== "bathroom");
  broken.scenes.find((s) => s.id === "bathroom")!.hotspots = [];
  const messages = validateTourAgainstPlan(broken, plan, "a").map((i) => `${i.sceneId}: ${i.message}`);
  assert.ok(messages.some((m) => m.startsWith("bathroom: camera position is outside")), messages.join("\n"));
  assert.ok(messages.some((m) => m.startsWith('living: "bedroom" has no way back')), messages.join("\n"));
  assert.ok(messages.some((m) => m.startsWith("bathroom: cannot be reached")), messages.join("\n"));
});

test("missing arrival directions and plan positions are warnings, not errors", () => {
  const loose = clone();
  for (const scene of loose.scenes) {
    delete scene.planPosition;
    for (const h of scene.hotspots) delete h.arrivalYawDeg;
  }
  const issues = validateTourAgainstPlan(loose, plan, "a");
  assert.ok(issues.length > 0);
  assert.ok(issues.every((i) => i.level === "warning"), JSON.stringify(issues));
});
