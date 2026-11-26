/**
 * The floor plan panel's maths: which home is under a point, where its label
 * goes, and a zoom-and-pan view that can never leave the plan.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  clampView,
  clientToPlan,
  FIT_VIEW,
  labelPoint,
  panBy,
  PLAN_ZOOM,
  planPointInPolygon,
  polygonArea,
  slotAtPoint,
  viewBox,
  zoomAt,
  zoomCentered,
} from "../src/lib/explore/plan-geometry.ts";
import { FIXTURE_MANIFEST } from "../src/lib/explore/fixtures.ts";

const SIZE = { width: 1000, height: 750 };
const near = (actual: number, expected: number, tolerance = 1e-6) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);

const typical = FIXTURE_MANIFEST.plans.find((p) => p.id === "typical")!;

test("a point on the plan resolves to the slot that contains it, and to nothing in the corridor", () => {
  // Building (−8, −5) m is inside slot "a"; the plan is 30 units to the metre about its centre.
  assert.equal(slotAtPoint(typical.slots, 500 - 8 * 30, 375 - 5 * 30)?.id, "a");
  assert.equal(slotAtPoint(typical.slots, 500 + 8 * 30, 375 + 1.5 * 30)?.id, "d", "the L-shaped unit's arm");
  assert.equal(slotAtPoint(typical.slots, 500, 375 - 0.5 * 30), null, "the corridor");
  assert.equal(slotAtPoint(typical.slots, 500 + 8 * 30, 375 + 6 * 30), null, "the building's notch");
  assert.equal(slotAtPoint(typical.slots, -50, -50), null);
});

test("every fixture slot's label sits inside the slot", () => {
  for (const plan of FIXTURE_MANIFEST.plans) {
    for (const slot of plan.slots) {
      const [x, y] = labelPoint(slot.polygon);
      assert.ok(planPointInPolygon(x, y, slot.polygon), `${plan.id}/${slot.id}`);
    }
  }
});

test("a label never lands in the hollow of a U-shaped unit", () => {
  const u = [
    [0, 0],
    [100, 0],
    [100, 100],
    [80, 100],
    [80, 20],
    [20, 20],
    [20, 100],
    [0, 100],
  ] as const;
  // Its centroid is in the hollow.
  assert.equal(planPointInPolygon(50, 60, u), false);
  const [x, y] = labelPoint(u);
  assert.ok(planPointInPolygon(x, y, u));
  near(Math.abs(polygonArea(u)), 100 * 20 + 2 * 20 * 80);
});

test("zooming keeps the point under the pointer where it is", () => {
  const zoomed = zoomAt(FIT_VIEW, SIZE, 2, 600, 300);
  assert.equal(zoomed.zoom, 2);
  // The plan point (600, 300) was 60% across and 40% down; it still is.
  near((600 - zoomed.x) / (SIZE.width / zoomed.zoom), 0.6);
  near((300 - zoomed.y) / (SIZE.height / zoomed.zoom), 0.4);
  // And back out to the fitted view.
  assert.deepEqual(zoomAt(zoomed, SIZE, 0.5, 600, 300), FIT_VIEW);
});

test("the view stays inside the plan and inside the zoom limits", () => {
  assert.deepEqual(clampView({ x: -500, y: 9000, zoom: 0.2 }, SIZE), { x: 0, y: 0, zoom: PLAN_ZOOM.min });
  const far = clampView({ x: 99999, y: 99999, zoom: 100 }, SIZE);
  assert.equal(far.zoom, PLAN_ZOOM.max);
  near(far.x, SIZE.width - SIZE.width / PLAN_ZOOM.max);
  near(far.y, SIZE.height - SIZE.height / PLAN_ZOOM.max);
  assert.deepEqual(clampView({ x: Number.NaN, y: Number.POSITIVE_INFINITY, zoom: Number.NaN }, SIZE), FIT_VIEW);

  // Fitted, there is nowhere to pan to.
  assert.deepEqual(panBy(FIT_VIEW, SIZE, 300, -200), FIT_VIEW);
  const zoomed = zoomCentered(FIT_VIEW, SIZE, 2);
  assert.deepEqual(zoomed, { x: 250, y: 187.5, zoom: 2 });
  assert.deepEqual(panBy(zoomed, SIZE, -1000, 0), { x: 0, y: 187.5, zoom: 2 });
  assert.equal(viewBox(zoomed, SIZE), "250 187.5 500 375");
});

test("a point on the rendered plan maps back to plan coordinates, letterboxing included", () => {
  // Same aspect ratio: a straight scale.
  assert.deepEqual(clientToPlan(FIT_VIEW, SIZE, { width: 500, height: 375 }, 250, 187.5), [500, 375]);
  // A wider element letterboxes the plan left and right.
  const [x, y] = clientToPlan(FIT_VIEW, SIZE, { width: 1000, height: 375 }, 500, 0);
  near(x, 500);
  near(y, 0);
  // Zoomed: the element's centre is the centre of what is visible.
  const zoomed = zoomCentered(FIT_VIEW, SIZE, 4);
  const [cx, cy] = clientToPlan(zoomed, SIZE, { width: 400, height: 300 }, 200, 150);
  near(cx, 500);
  near(cy, 375);
});
