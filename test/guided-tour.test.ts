import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { GUIDED_TOUR_DWELL_MS, MODEL_VIEWS, nextTourStep, tourCaption } from "../src/lib/viewer/guided-tour.ts";

test("the tour visits every named view once, in order, then ends", () => {
  const visited: number[] = [];
  for (let step: number | null = 0; step !== null; step = nextTourStep(step, MODEL_VIEWS.length)) visited.push(step);
  assert.deepEqual(visited, MODEL_VIEWS.map((_, i) => i));
  assert.equal(nextTourStep(MODEL_VIEWS.length - 1, MODEL_VIEWS.length), null);
});

test("captions name only the view, never a claim about the building", () => {
  assert.equal(tourCaption(MODEL_VIEWS, 0), "Front · 1 of 4");
  assert.equal(tourCaption(MODEL_VIEWS, 3), "Above · 4 of 4");
  for (const v of MODEL_VIEWS) assert.match(v.label, /^(Front|Side|Rear|Above)$/);
});

test("each view is held long enough to read after the camera eases", () => {
  assert.ok(GUIDED_TOUR_DWELL_MS >= 2500 && GUIDED_TOUR_DWELL_MS <= 6000);
});

test("the viewer hands control back on any interaction and respects reduced motion", () => {
  const viewer = readFileSync(new URL("../src/components/viewer/aarvasa-3d-viewer.tsx", import.meta.url), "utf8");
  assert.match(viewer, /onPointerDownCapture=\{touring \? \(\) => setTourStep\(null\)/);
  assert.match(viewer, /onKeyDownCapture=\{touring \? \(\) => setTourStep\(null\)/);
  // The Tour button sits inside the reduced-motion guard, like the orbit.
  const tour = viewer.indexOf('aria-label="Guided tour of the model\'s views"');
  const guard = viewer.lastIndexOf("{!reducedMotion && (", tour);
  assert.ok(guard > 0 && tour - guard < 400);
  // At the end the camera returns to the opening view.
  assert.match(viewer, /if \(next === null\) engine\.resetView\(\);/);
});
