import { test } from "node:test";
import assert from "node:assert/strict";
import { getVerifiedCoverageAreas, resolveAreaStatus } from "../src/lib/coming-soon.ts";

test("verified coverage areas reflect only published Dubai and Bhopal projects", () => {
  const areas = getVerifiedCoverageAreas();
  const cities = areas.map((a) => a.city).sort();
  assert.deepEqual(cities, ["Bhopal", "Dubai"]);
});

test("uncovered cities return coming-soon without inventing projects or dates", () => {
  const mumbai = resolveAreaStatus("Mumbai");
  assert.equal(mumbai.covered, false);
  assert.equal(mumbai.activeProjects, 0);
  assert.match(mumbai.headline, /Coming soon to Mumbai/);
  assert.match(mumbai.detail, /Dubai/);
  assert.match(mumbai.detail, /Bhopal/);
});

test("covered cities report exact active project count", () => {
  const dubai = resolveAreaStatus("Dubai");
  assert.equal(dubai.covered, true);
  assert.equal(dubai.activeProjects, 6);
});
