/**
 * Building → Floor → Unit → Tour, as state and as a URL.
 *
 * A link is input. Whatever it names is checked against what the gate released
 * for this project, and anything that is not there falls back to the deepest
 * level that is — a hand-edited address can never open a floor, a home or a
 * tour that was not published.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  EMPTY_SELECTION,
  parseSelection,
  reduceSelection,
  serializeSelection,
  stageOf,
  stepFloor,
  validateSelection,
  type SelectableExperience,
} from "../src/lib/explore/explore-state.ts";

const EXPERIENCE: SelectableExperience = {
  floors: [
    { id: "lobby", selectable: false },
    { id: "level-1", selectable: true },
    { id: "level-2", selectable: true },
    { id: "plant", selectable: false },
  ],
  units: [
    { id: "u-101", floorId: "level-1", tour: { id: "t" }, dollhouse: { id: "d" } },
    { id: "u-102", floorId: "level-1", tour: null, dollhouse: null },
    { id: "u-201", floorId: "level-2", tour: null, dollhouse: null },
  ],
};

test("the stage follows from the selection", () => {
  assert.equal(stageOf(EMPTY_SELECTION), "building");
  assert.equal(stageOf({ floorId: "level-1", unitId: null, view: "plan" }), "floor");
  assert.equal(stageOf({ floorId: "level-1", unitId: "u-101", view: "plan" }), "unit");
  assert.equal(stageOf({ floorId: "level-1", unitId: "u-101", view: "tour" }), "tour");
  assert.equal(stageOf({ floorId: "level-1", unitId: "u-101", view: "dollhouse" }), "dollhouse");
});

test("a selection survives a round trip through the address bar", () => {
  for (const selection of [
    EMPTY_SELECTION,
    { floorId: "level-2", unitId: null, view: "plan" as const },
    { floorId: "level-1", unitId: "u-101", view: "plan" as const },
    { floorId: "level-1", unitId: "u-101", view: "tour" as const },
    { floorId: "level-1", unitId: "u-101", view: "dollhouse" as const },
  ]) {
    assert.deepEqual(parseSelection(serializeSelection(selection), EXPERIENCE), selection);
  }
  assert.equal(serializeSelection(EMPTY_SELECTION), "");
  assert.equal(serializeSelection({ floorId: "level-1", unitId: "u-101", view: "tour" }), "?floor=level-1&unit=u-101&view=tour");
});

test("other query parameters are kept, and stale explorer ones are removed", () => {
  assert.equal(serializeSelection({ floorId: "level-2", unitId: null, view: "plan" }, "?bench=holm&floor=level-1&unit=u-101&view=tour"), "?bench=holm&floor=level-2");
  assert.equal(serializeSelection(EMPTY_SELECTION, "?utm_source=x&floor=level-1"), "?utm_source=x");
});

test("a link cannot open what was not released", () => {
  // A floor that does not exist, or cannot be explored.
  assert.deepEqual(parseSelection("?floor=level-9", EXPERIENCE), EMPTY_SELECTION);
  assert.deepEqual(parseSelection("?floor=plant", EXPERIENCE), EMPTY_SELECTION);
  // A unit without its floor, or on another floor.
  assert.deepEqual(parseSelection("?unit=u-101", EXPERIENCE), EMPTY_SELECTION);
  assert.deepEqual(parseSelection("?floor=level-2&unit=u-101", EXPERIENCE), { floorId: "level-2", unitId: null, view: "plan" });
  // A tour or dollhouse the home does not have falls back to its plan.
  assert.deepEqual(parseSelection("?floor=level-1&unit=u-102&view=tour", EXPERIENCE), { floorId: "level-1", unitId: "u-102", view: "plan" });
  assert.deepEqual(parseSelection("?floor=level-1&unit=u-102&view=dollhouse", EXPERIENCE), { floorId: "level-1", unitId: "u-102", view: "plan" });
  // A view with no home, and a view that is not one.
  assert.deepEqual(parseSelection("?floor=level-1&view=tour", EXPERIENCE), { floorId: "level-1", unitId: null, view: "plan" });
  assert.deepEqual(parseSelection("?floor=level-1&unit=u-101&view=<script>", EXPERIENCE), { floorId: "level-1", unitId: "u-101", view: "plan" });
  assert.deepEqual(validateSelection({ floorId: null, unitId: "u-101", view: "tour" }, EXPERIENCE), EMPTY_SELECTION);
});

test("selecting moves down a level, and choosing another floor starts over", () => {
  let s = reduceSelection(EMPTY_SELECTION, { type: "select-floor", floorId: "level-1" }, EXPERIENCE);
  assert.deepEqual(s, { floorId: "level-1", unitId: null, view: "plan" });
  s = reduceSelection(s, { type: "select-unit", unitId: "u-101" }, EXPERIENCE);
  assert.deepEqual(s, { floorId: "level-1", unitId: "u-101", view: "plan" });
  // The floor already selected keeps the home.
  assert.equal(reduceSelection(s, { type: "select-floor", floorId: "level-1" }, EXPERIENCE), s);
  s = reduceSelection(s, { type: "open-view", view: "tour" }, EXPERIENCE);
  assert.equal(s.view, "tour");
  assert.deepEqual(reduceSelection(s, { type: "select-floor", floorId: "level-2" }, EXPERIENCE), { floorId: "level-2", unitId: null, view: "plan" });
  // A home on another floor takes its floor with it.
  assert.deepEqual(reduceSelection(s, { type: "select-unit", unitId: "u-201" }, EXPERIENCE), { floorId: "level-2", unitId: "u-201", view: "plan" });
});

test("what cannot be selected leaves the selection alone", () => {
  const s = { floorId: "level-1", unitId: "u-102", view: "plan" as const };
  assert.equal(reduceSelection(s, { type: "select-floor", floorId: "plant" }, EXPERIENCE), s);
  assert.equal(reduceSelection(s, { type: "select-floor", floorId: "nowhere" }, EXPERIENCE), s);
  assert.equal(reduceSelection(s, { type: "select-unit", unitId: "nobody" }, EXPERIENCE), s);
  // No tour for this home: asking for it stays on the plan.
  assert.deepEqual(reduceSelection(s, { type: "open-view", view: "tour" }, EXPERIENCE), s);
});

test("back steps out one level at a time: tour, home, floor, building", () => {
  let s = { floorId: "level-1", unitId: "u-101", view: "tour" as const } as ReturnType<typeof validateSelection>;
  s = reduceSelection(s, { type: "back" }, EXPERIENCE);
  assert.deepEqual(s, { floorId: "level-1", unitId: "u-101", view: "plan" });
  s = reduceSelection(s, { type: "back" }, EXPERIENCE);
  assert.deepEqual(s, { floorId: "level-1", unitId: null, view: "plan" });
  s = reduceSelection(s, { type: "back" }, EXPERIENCE);
  assert.deepEqual(s, EMPTY_SELECTION);
  assert.equal(reduceSelection(s, { type: "back" }, EXPERIENCE), s);

  const deep = { floorId: "level-1", unitId: "u-101", view: "dollhouse" as const };
  assert.deepEqual(reduceSelection(deep, { type: "close-unit" }, EXPERIENCE), { floorId: "level-1", unitId: null, view: "plan" });
  assert.deepEqual(reduceSelection(deep, { type: "clear" }, EXPERIENCE), EMPTY_SELECTION);
});

test("the keyboard steps through explorable floors only, and stops at the ends", () => {
  assert.equal(stepFloor(EXPERIENCE, null, 1), "level-1", "up from nothing starts at the lowest");
  assert.equal(stepFloor(EXPERIENCE, null, -1), "level-2", "down from nothing starts at the highest");
  assert.equal(stepFloor(EXPERIENCE, "level-1", 1), "level-2");
  assert.equal(stepFloor(EXPERIENCE, "level-2", 1), "level-2", "no wrapping past the top");
  assert.equal(stepFloor(EXPERIENCE, "level-1", -1), "level-1", "nor below the bottom, into the lobby");
  assert.equal(stepFloor({ floors: [{ id: "plant", selectable: false }], units: [] }, null, 1), null);
});

test("a room inside a home's tour is part of the link, and only a room the tour has", () => {
  const withRooms: SelectableExperience = {
    floors: EXPERIENCE.floors,
    units: [{ id: "u-101", floorId: "level-1", tour: { tour: { scenes: [{ id: "living" }, { id: "bedroom" }] } }, dollhouse: null }],
  };
  const inBedroom = { floorId: "level-1", unitId: "u-101", view: "tour" as const, roomId: "bedroom" };
  assert.equal(serializeSelection(inBedroom), "?floor=level-1&unit=u-101&view=tour&room=bedroom");
  assert.deepEqual(parseSelection("?floor=level-1&unit=u-101&view=tour&room=bedroom", withRooms), inBedroom);
  // A room the tour does not have, or a room outside a tour, is dropped.
  assert.deepEqual(parseSelection("?floor=level-1&unit=u-101&view=tour&room=garage", withRooms), { floorId: "level-1", unitId: "u-101", view: "tour" });
  assert.deepEqual(parseSelection("?floor=level-1&unit=u-101&room=bedroom", withRooms), { floorId: "level-1", unitId: "u-101", view: "plan" });

  const atPlan = { floorId: "level-1", unitId: "u-101", view: "plan" as const };
  assert.deepEqual(reduceSelection(atPlan, { type: "open-view", view: "tour", roomId: "bedroom" }, withRooms), inBedroom);
  assert.deepEqual(reduceSelection(inBedroom, { type: "set-room", roomId: "living" }, withRooms), { ...inBedroom, roomId: "living" });
  assert.equal(reduceSelection(atPlan, { type: "set-room", roomId: "living" }, withRooms), atPlan, "no room outside a tour");
  // Back from a room goes to the plan, and the room is forgotten.
  assert.deepEqual(reduceSelection(inBedroom, { type: "back" }, withRooms), atPlan);
});
