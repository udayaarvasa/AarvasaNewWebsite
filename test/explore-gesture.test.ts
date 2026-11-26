/**
 * Tap or drag: selecting a floor must not fight orbiting the model.
 *
 * A floor is selected only by a press and release in nearly the same place,
 * with one pointer, soon enough to be deliberate. Touch has no hover, so on a
 * phone the tap is the whole interaction.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { canHover, isSelectionPress, pointerKind, TAP_LIMITS, TapTracker } from "../src/lib/explore/gesture.ts";

test("a press and release in place is a tap, for mouse, pen and finger", () => {
  for (const kind of ["mouse", "pen", "touch"] as const) {
    const taps = new TapTracker();
    taps.down(1, kind, 100, 100, 0);
    assert.equal(taps.pressed, true);
    assert.deepEqual(taps.up(1, 101, 100, 120), { x: 101, y: 100, kind });
    assert.equal(taps.pressed, false);
  }
});

test("a drag is not a tap, even if it ends where it began", () => {
  const taps = new TapTracker();
  taps.down(1, "mouse", 100, 100, 0);
  taps.move(1, 160, 100);
  taps.move(1, 100, 100);
  assert.equal(taps.up(1, 100, 100, 200), null);
});

test("a finger is allowed more wobble than a mouse", () => {
  const wobble = TAP_LIMITS.maxMovePx.mouse + 4;
  assert.ok(wobble < TAP_LIMITS.maxMovePx.touch);

  const mouse = new TapTracker();
  mouse.down(1, "mouse", 0, 0, 0);
  mouse.move(1, wobble, 0);
  assert.equal(mouse.up(1, wobble, 0, 100), null);

  const finger = new TapTracker();
  finger.down(1, "touch", 0, 0, 0);
  finger.move(1, wobble, 0);
  assert.deepEqual(finger.up(1, wobble, 0, 100), { x: wobble, y: 0, kind: "touch" });
});

test("a pinch selects nothing, with either finger, and the next tap works again", () => {
  const taps = new TapTracker();
  taps.down(1, "touch", 100, 100, 0);
  taps.down(2, "touch", 200, 100, 10);
  assert.equal(taps.up(2, 200, 100, 80), null);
  assert.equal(taps.up(1, 100, 100, 90), null, "the first finger of a pinch is not a tap either");
  taps.down(3, "touch", 50, 50, 500);
  assert.deepEqual(taps.up(3, 50, 50, 560), { x: 50, y: 50, kind: "touch" });
});

test("a long press, a cancelled touch and an unknown pointer are not taps", () => {
  const slow = new TapTracker();
  slow.down(1, "touch", 0, 0, 0);
  assert.equal(slow.up(1, 0, 0, TAP_LIMITS.maxDurationMs + 1), null);

  const cancelled = new TapTracker();
  cancelled.down(1, "touch", 0, 0, 0);
  cancelled.cancel(1);
  assert.equal(cancelled.pressed, false);
  assert.equal(cancelled.up(1, 0, 0, 50), null);

  assert.equal(new TapTracker().up(9, 0, 0, 0), null);
});

test("only a mouse hovers", () => {
  assert.equal(canHover("mouse"), true);
  assert.equal(canHover("touch"), false);
  assert.equal(canHover("pen"), false);
  assert.equal(pointerKind("touch"), "touch");
  assert.equal(pointerKind("pen"), "pen");
  assert.equal(pointerKind(""), "mouse");
});

test("the camera's pan controls never start a selection", () => {
  const primary = { button: 0, shiftKey: false, ctrlKey: false, metaKey: false };
  assert.equal(isSelectionPress(primary), true);
  for (const modifier of [{ button: 2 }, { button: 1 }, { shiftKey: true }, { ctrlKey: true }, { metaKey: true }]) {
    assert.equal(isSelectionPress({ ...primary, ...modifier }), false);
  }
});
