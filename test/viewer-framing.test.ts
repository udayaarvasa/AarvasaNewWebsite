/**
 * The apartment's opening camera must be the same on every load of the same
 * viewer size: it may depend on the viewer's final width, never on how far
 * layout had got when the model finished downloading.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Vec3 } from "playcanvas";
import { NARROW_VIEWER_PX, measureViewerWidth, openingView, shouldReframe, viewerWidthClass } from "../src/lib/viewer/playcanvas/framing.ts";
import { OrbitControls } from "../src/lib/viewer/playcanvas/orbit-controls.ts";

// The sample flat's own opening views (src/components/explore/unit-dollhouse-3d.tsx).
const DESKTOP = { yawDeg: 30, pitchDeg: 56, distanceFactor: 2.15 };
const PHONE = { yawDeg: 30, pitchDeg: 60, distanceFactor: 2.6 };
// The furnished flat's measured box, in metres: about 13.6 × 3.1 × 10.4.
const BOX = { center: new Vec3(0.12, 1.4, -0.3), halfExtents: new Vec3(6.8, 1.55, 5.2) };

function home(view: typeof DESKTOP) {
  const camera = { setPosition() {}, lookAt() {}, camera: { fov: 40, nearClip: 0.1, farClip: 1000 } };
  const element = { addEventListener() {}, removeEventListener() {}, setPointerCapture() {}, clientHeight: 600 };
  const controls = new OrbitControls(camera as never, element as never, () => {});
  controls.frame(BOX.center.clone(), BOX.halfExtents.length(), view, { center: BOX.center.clone(), halfExtents: BOX.halfExtents.clone() });
  return controls;
}

describe("opening view", () => {
  it("is chosen by the viewer's width, with the threshold between a phone and a tablet", () => {
    assert.equal(viewerWidthClass(343), "narrow");
    assert.equal(viewerWidthClass(NARROW_VIEWER_PX - 1), "narrow");
    assert.equal(viewerWidthClass(NARROW_VIEWER_PX), "wide");
    assert.equal(viewerWidthClass(720), "wide");
    assert.equal(viewerWidthClass(0), null);
    assert.equal(openingView("narrow", DESKTOP, PHONE), PHONE);
    assert.equal(openingView("wide", DESKTOP, PHONE), DESKTOP);
    assert.equal(openingView("narrow", DESKTOP, undefined), DESKTOP);
  });

  it("measures the panel, not the window, and says when layout has not happened", () => {
    // A narrow panel in a wide window is narrow.
    assert.deepEqual(measureViewerWidth({ clientWidth: 420 }, 1440), { widthClass: "narrow", settled: true });
    // A canvas not sized yet falls back to its parent.
    assert.deepEqual(measureViewerWidth({ clientWidth: 0, parentElement: { clientWidth: 900 } }, 390), { widthClass: "wide", settled: true });
    // A hidden panel has no width at all: provisional, from the window.
    assert.deepEqual(measureViewerWidth({ clientWidth: 0, parentElement: { clientWidth: 0 } }, 390), { widthClass: "narrow", settled: false });
  });

  it("re-frames once layout settles or crosses the threshold, and never after the visitor moves", () => {
    assert.equal(shouldReframe({ framedFor: "narrow", settled: false, nowWidthPx: 1100, interacted: false }), true);
    assert.equal(shouldReframe({ framedFor: "wide", settled: false, nowWidthPx: 1100, interacted: false }), true);
    assert.equal(shouldReframe({ framedFor: "wide", settled: true, nowWidthPx: 1100, interacted: false }), false);
    assert.equal(shouldReframe({ framedFor: "wide", settled: true, nowWidthPx: 380, interacted: false }), true);
    assert.equal(shouldReframe({ framedFor: "wide", settled: true, nowWidthPx: 380, interacted: true }), false);
    assert.equal(shouldReframe({ framedFor: "wide", settled: false, nowWidthPx: 0, interacted: false }), false);
  });

  it("gives the same home pose on every load", () => {
    const poses = Array.from({ length: 5 }, () => home(DESKTOP).state);
    for (const pose of poses) assert.deepEqual(pose, poses[0]);
    const phone = home(PHONE).state;
    assert.ok(phone.distance > poses[0].distance, "the phone view stands further back");
    assert.ok(Math.abs(poses[0].yawDeg - 30) < 1e-9 && Math.abs(poses[0].pitchDeg - 56) < 1e-9);
    assert.ok(Math.abs(poses[0].distance - BOX.halfExtents.length() * 2.15) < 1e-6);
  });

  it("counts camera moves as interaction, but not framing", () => {
    const controls = home(DESKTOP);
    assert.equal(controls.interacted, false);
    controls.frame(BOX.center.clone(), BOX.halfExtents.length(), PHONE);
    assert.equal(controls.interacted, false);
    controls.zoomBy(0.8);
    assert.equal(controls.interacted, true);
  });
});
