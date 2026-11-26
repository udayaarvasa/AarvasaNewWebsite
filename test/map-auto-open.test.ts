/**
 * The 3D map is a billed load from the moment it initialises, so whether it
 * may start without a click is policy, tested here rather than left to an
 * effect in a component.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { AUTO_OPEN_DWELL_MS, AUTO_OPEN_VISIBLE_FRACTION, mayAutoOpenMap } from "../src/lib/maps/google-3d.ts";

const LAB = { autoOpen: true, production: false, panelHidden: false, documentHidden: false, visibleFraction: 1, visibleForMs: AUTO_OPEN_DWELL_MS };

test("the lab's demo board opens once its panel is shown and on screen", () => {
  assert.equal(mayAutoOpenMap(LAB), true);
});

test("nothing opens without being asked to", () => {
  assert.equal(mayAutoOpenMap({ ...LAB, autoOpen: false }), false);
});

test("a production build never auto-opens", () => {
  assert.equal(mayAutoOpenMap({ ...LAB, production: true }), false);
});

test("a hidden panel or a background tab starts no map", () => {
  assert.equal(mayAutoOpenMap({ ...LAB, panelHidden: true }), false);
  assert.equal(mayAutoOpenMap({ ...LAB, documentHidden: true }), false);
});

test("a panel below the fold, or one only scrolled past, starts no map", () => {
  assert.equal(mayAutoOpenMap({ ...LAB, visibleFraction: 0 }), false);
  assert.equal(mayAutoOpenMap({ ...LAB, visibleFraction: AUTO_OPEN_VISIBLE_FRACTION - 0.01 }), false);
  assert.equal(mayAutoOpenMap({ ...LAB, visibleForMs: AUTO_OPEN_DWELL_MS - 1 }), false);
});

test("project pages wait for a click: no ExploreArea there is given autoOpen", () => {
  const page = readFileSync(new URL("../src/app/projects/[slug]/page.tsx", import.meta.url), "utf8");
  assert.ok(page.includes("<ExploreArea"), "the project page still renders Explore Area");
  assert.doesNotMatch(page, /\bautoOpen\b/);
});

test("an automatic open never scrolls the page", () => {
  const source = readFileSync(new URL("../src/components/property/explore-area.tsx", import.meta.url), "utf8");
  // The only scrollIntoView is the one guarded by a visitor's own click.
  const calls = source.match(/scrollIntoView\(/g) ?? [];
  assert.equal(calls.length, 1);
  assert.match(source, /if \(byVisitor\)\s*map\.scrollIntoView/);
});
