/**
 * Sample rooms for the development tour: rendered from the fixture flat's own
 * room sizes, so the image, the hotspots, the minimap and the dollhouse agree,
 * and furnished without the camera ever standing inside the furniture.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { arrivalHeading, eyeIsClear, openingHeading, renderSampleRoom } from "../src/lib/explore/sample-room.ts";
import { FIXTURE_MANIFEST } from "../src/lib/explore/fixtures.ts";
import { PANORAMA_FIXTURES, panoramaFixtureAlt } from "../src/lib/viewer/panorama-fixtures.ts";
import { SAMPLE_ROOMS } from "../src/lib/explore/sample-rooms.ts";
import { equirectUv, headingOf } from "../src/lib/viewer/panorama-math.ts";

const pixel = (image: Uint8Array, width: number, yawDeg: number, pitchDeg: number) => {
  const [u, v] = equirectUv(yawDeg, pitchDeg);
  const x = Math.min(width - 1, Math.floor(u * width));
  const y = Math.min(width / 2 - 1, Math.floor(v * (width / 2)));
  const i = (y * width + x) * 3;
  return [image[i], image[i + 1], image[i + 2]];
};

test("a sample room renders as a 2:1 image with a floor below, a ceiling above and sky in its window", () => {
  const width = 256;
  const image = renderSampleRoom(SAMPLE_ROOMS.bedroom, width, 1);
  assert.equal(image.length, width * (width / 2) * 3);
  const floor = pixel(image, width, 0, -70);
  const ceiling = pixel(image, width, 0, 70);
  assert.ok(ceiling[0] + ceiling[1] + ceiling[2] > floor[0] + floor[1] + floor[2], `ceiling lighter than the floor: ${ceiling} / ${floor}`);
  // The bedroom's window is on its north wall, straight ahead at yaw 0, above eye level.
  const window = pixel(image, width, 0, 30);
  assert.ok(window[2] > window[0] + 20, `blue sky in the window: ${window}`);
});

test("light falls off away from the windows, and furniture shades the floor", () => {
  const width = 256;
  const room = SAMPLE_ROOMS.living;
  const lit = renderSampleRoom(room, width, 1);
  const bare = renderSampleRoom({ ...room, furniture: [] }, width, 1);
  const sum = (p: number[]) => p[0] + p[1] + p[2];
  // Towards the long west window the floor is brighter than towards the east doors.
  assert.ok(sum(pixel(lit, width, -90, -40)) > sum(pixel(lit, width, 90, -40)));
  // Somewhere on the floor, the furniture's shade makes it darker than in the empty room.
  let darker = 0;
  for (let yaw = -180; yaw < 180; yaw += 10) {
    const a = sum(pixel(lit, width, yaw, -35));
    const b = sum(pixel(bare, width, yaw, -35));
    if (a < b - 6) darker++;
  }
  assert.ok(darker > 0, "furniture changes the floor's light somewhere");
});

test("no camera stands inside the furniture", () => {
  for (const [name, room] of Object.entries(SAMPLE_ROOMS)) assert.equal(eyeIsClear(room), true, name);
  assert.equal(eyeIsClear({ ...SAMPLE_ROOMS.living, eye: { x: 2.4, z: 5.4 } }), false, "the dining table is caught");
});

test("hotspots point at the doors, and arriving through a door faces into the room", () => {
  const living = SAMPLE_ROOMS.living;
  const door = living.openings[3];
  const expected = headingOf([living.width - living.eye.x, 1.1 - 1.5, door.center - living.eye.z]);
  const heading = openingHeading(living, door);
  assert.ok(Math.abs(heading.yawDeg - expected.yawDeg) < 0.1);
  assert.ok(heading.pitchDeg < 0, "door handles are below eye level");

  const tour = FIXTURE_MANIFEST.tours.find((t) => t.id === "tour-a")!;
  const toGuest = tour.scenes.find((s) => s.id === "living")!.hotspots.find((h) => h.id === "to-guest")!;
  assert.equal(toGuest.yawDeg, heading.yawDeg);
  // Entering the second bedroom through its west door, the visitor faces east, into the room.
  const arrive = arrivalHeading(SAMPLE_ROOMS.guest, SAMPLE_ROOMS.guest.openings[1]);
  assert.equal(toGuest.arrivalYawDeg, arrive);
  assert.ok(arrive > 0 && arrive < 180, String(arrive));
});

test("the sample rooms are the fixture flat's rooms, at the same size, with cameras where the plan puts them", () => {
  const shell = FIXTURE_MANIFEST.dollhouses.find((d) => d.id === "shell-a")!;
  const tour = FIXTURE_MANIFEST.tours.find((t) => t.id === "tour-a")!;
  const plan = FIXTURE_MANIFEST.plans.find((p) => p.id === "typical")!;
  for (const id of ["living", "kitchen", "bedroom", "guest", "bathroom"] as const) {
    const polygon = shell.rooms.find((r) => r.id === id)!.polygonM;
    const xs = polygon.map((p) => p[0]);
    const zs = polygon.map((p) => p[1]);
    assert.deepEqual([SAMPLE_ROOMS[id].width, SAMPLE_ROOMS[id].depth], [Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)], id);
    // Plan: 30 units to the metre about the plan centre.
    const position = tour.scenes.find((s) => s.id === id)!.planPosition!;
    const worldX = (position.x - plan.width / 2) / 30;
    const worldZ = (position.y - plan.height / 2) / 30;
    assert.ok(Math.abs(worldX - (Math.min(...xs) + SAMPLE_ROOMS[id].eye.x)) < 1e-9, id);
    assert.ok(Math.abs(worldZ - (Math.min(...zs) + SAMPLE_ROOMS[id].eye.z)) < 1e-9, id);
  }
});

test("every generated image says what it is", () => {
  for (const [name, fixture] of Object.entries(PANORAMA_FIXTURES)) {
    const alt = panoramaFixtureAlt(name as keyof typeof PANORAMA_FIXTURES);
    assert.match(alt, "room" in fixture ? /Not a real home/ : /not a real place/, name);
  }
});
