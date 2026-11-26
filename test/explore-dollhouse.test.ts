/**
 * The dollhouse view draws a measured shell and nothing else: each room at its
 * stated outline, with the floor area that outline gives.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { dollhouseScene, projectAxonometric, roomAreaM2 } from "../src/lib/explore/dollhouse-geometry.ts";
import { FIXTURE_MANIFEST } from "../src/lib/explore/fixtures.ts";

const shell = FIXTURE_MANIFEST.dollhouses[0];
const near = (actual: number, expected: number, tolerance = 1e-9) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);

test("room areas come from the outlines, whichever way they are wound", () => {
  const scene = dollhouseScene(shell, 35);
  assert.deepEqual(
    scene.floors.map((room) => [room.id, room.areaM2]),
    [
      ["living", 41.25],
      ["kitchen", 12.25],
      ["bedroom", 20],
      ["guest", 14],
      ["bathroom", 10],
    ],
  );
  const square = [[0, 0], [4, 0], [4, 3], [0, 3]] as const;
  assert.equal(roomAreaM2(square), 12);
  assert.equal(roomAreaM2([...square].reverse()), 12);
});

test("a wall two rooms share is drawn once", () => {
  const scene = dollhouseScene(shell, 0);
  // Twenty room edges; bedroom|bathroom and guest|kitchen each share one whole edge. The living
  // room's long west and east edges span two rooms each, so they are distinct segments and are kept.
  assert.equal(scene.walls.length, 18);
  assert.ok(scene.walls.every((wall) => wall.points.length === 4));
});

test("walls are ordered far to near, and only the near ones are see-through", () => {
  for (const yaw of [0, 35, 120, 250]) {
    const { walls } = dollhouseScene(shell, yaw);
    for (let i = 1; i < walls.length; i++) assert.ok(walls[i].depth >= walls[i - 1].depth, `yaw ${yaw}`);
    assert.ok(walls.some((wall) => wall.near) && walls.some((wall) => !wall.near), `yaw ${yaw}`);
    for (const wall of walls) assert.equal(wall.near, wall.depth > 0);
  }
});

test("a full turn brings the drawing back, and height only ever moves a point up the screen", () => {
  const a = dollhouseScene(shell, 35);
  const b = dollhouseScene(shell, 395);
  a.floors.forEach((room, index) => room.points.forEach(([x, y], i) => {
    near(b.floors[index].points[i][0], x, 1e-9);
    near(b.floors[index].points[i][1], y, 1e-9);
  }));
  const ground = projectAxonometric(70, 3, 0, -2);
  const ceiling = projectAxonometric(70, 3, 2.9, -2);
  near(ceiling.sx, ground.sx);
  assert.ok(ceiling.sy < ground.sy);
  assert.ok(a.bounds.width > 0 && a.bounds.height > 0);
});

test("an empty shell does not break the view", () => {
  const scene = dollhouseScene({ ceilingHeightM: 2.9, rooms: [] }, 0);
  assert.deepEqual(scene.floors, []);
  assert.deepEqual(scene.walls, []);
  assert.ok(Number.isFinite(scene.bounds.width));
});
