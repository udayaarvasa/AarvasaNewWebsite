/**
 * Pointing at a floor.
 *
 * The rules under test: the floor under the pointer is the NEAREST volume the
 * view ray enters; a level that cannot be selected still hides what is behind
 * it; floors of different heights are told apart by their own bands, never by
 * dividing the building evenly; and a floor's place in the map scene follows
 * the same anchor and heading the model overlay uses.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  buildingPointToGeo,
  ensureCounterClockwise,
  extrudePrism,
  floorRingsGeo,
  floorVolumes,
  metresPerDegree,
  modelAxisBearings,
  modelOffsetToEastNorth,
  pickFloorId,
  pickVolume,
  pointInPolygon,
  rayPrism,
  signedArea,
  toBuildingMetres,
  toModelUnits,
  triangulate,
  type Ray,
} from "../src/lib/explore/floor-geometry.ts";
import { FIXTURE_MANIFEST } from "../src/lib/explore/fixtures.ts";
import { HOLM_CENTRAL_EXPLORE } from "../src/lib/holm-central-explore.ts";
import { HOLM_CENTRAL_MODEL } from "../src/lib/holm-central-model.ts";

const L_SHAPE = [
  [-12, -9],
  [12, -9],
  [12, 3],
  [2, 3],
  [2, 9],
  [-12, 9],
] as const;

const near = (actual: number, expected: number, tolerance = 1e-6) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);

test("a concave footprint knows its notch is outside", () => {
  assert.equal(pointInPolygon(0, 0, L_SHAPE), true);
  assert.equal(pointInPolygon(-6, 6, L_SHAPE), true);
  assert.equal(pointInPolygon(8, 6, L_SHAPE), false, "the notch");
  assert.equal(pointInPolygon(20, 0, L_SHAPE), false);
});

test("a ray meets a prism at its wall, its cap, or not at all", () => {
  const wall = rayPrism({ origin: [-40, 5, 0], direction: [1, 0, 0] }, L_SHAPE, 4, 6);
  assert.ok(wall !== null);
  near(wall, 28);

  const cap = rayPrism({ origin: [0, 30, 0], direction: [0, -1, 0] }, L_SHAPE, 4, 6);
  assert.ok(cap !== null);
  near(cap, 24);

  assert.equal(rayPrism({ origin: [-40, 20, 0], direction: [1, 0, 0] }, L_SHAPE, 4, 6), null, "passes above");
  assert.equal(rayPrism({ origin: [-40, 5, 0], direction: [-1, 0, 0] }, L_SHAPE, 4, 6), null, "points away");
  assert.equal(rayPrism({ origin: [0, 5, 0], direction: [1, 0, 0] }, L_SHAPE, 4, 6), 0, "starts inside");
});

test("a ray through the notch misses the floor it only appears to cross", () => {
  // Travelling along x at z = 6: the footprint ends at x = 2, so entering from +x passes through open air first.
  const fromNotchSide = rayPrism({ origin: [40, 5, 6], direction: [-1, 0, 0] }, L_SHAPE, 4, 6);
  assert.ok(fromNotchSide !== null);
  near(fromNotchSide, 38, 1e-6);
  // Straight down into the notch hits nothing.
  assert.equal(rayPrism({ origin: [8, 30, 6], direction: [0, -1, 0] }, L_SHAPE, 4, 6), null);
});

test("the nearest volume wins, and a level that cannot be selected still hides the one behind it", () => {
  const front = { id: "front", selectable: false, footprints: [[[-1, -1], [1, -1], [1, 1], [-1, 1]]], y0: 0, y1: 4 } as const;
  const behind = { id: "behind", selectable: true, footprints: [[[4, -1], [6, -1], [6, 1], [4, 1]]], y0: 0, y1: 4 } as const;
  const ray: Ray = { origin: [-10, 2, 0], direction: [1, 0, 0] };

  assert.equal(pickVolume(ray, [behind, front])?.id, "front", "order in the list does not matter");
  assert.equal(pickFloorId(ray, [behind, front]), null, "hidden behind a non-selectable volume");
  assert.equal(pickFloorId({ origin: [-10, 2, 0], direction: [1, 0, 0] }, [behind]), "behind");
  assert.equal(pickFloorId({ origin: [20, 2, 0], direction: [-1, 0, 0] }, [behind, front]), "behind", "from the other side it is in front");
  assert.equal(pickVolume({ origin: [0, 50, 0], direction: [1, 0, 0] }, [behind, front]), null, "empty sky");
});

test("floors of unequal height are picked by their own bands", () => {
  const volumes = floorVolumes(FIXTURE_MANIFEST.frame, FIXTURE_MANIFEST.floors);
  const { frame } = FIXTURE_MANIFEST;
  for (const floor of FIXTURE_MANIFEST.floors) {
    if (!floor.band || !floor.selectable) continue;
    const mid = (floor.band.baseM + floor.band.topM) / 2;
    const origin = toModelUnits(frame, [-60, mid, -3]);
    assert.equal(pickFloorId({ origin, direction: [1, 0, 0] }, volumes), floor.id, `${floor.id} at ${mid} m`);
  }
  // Level 3 is 4 m tall where the others are 3.2 m: a height an even split would give to level 4.
  const even = 4.5 + (18.1 - 4.5) * 0.74; // 14.56 m: three-quarters up the residential stack
  assert.equal(pickFloorId({ origin: toModelUnits(frame, [-60, even, -3]), direction: [1, 0, 0] }, volumes), "level-3");
});

test("the fixture's lobby and plant room hide floors and are never floors themselves", () => {
  const volumes = floorVolumes(FIXTURE_MANIFEST.frame, FIXTURE_MANIFEST.floors);
  const { frame } = FIXTURE_MANIFEST;
  // Straight down onto the plant room: level 4 is underneath, and must not be picked through it.
  assert.equal(pickVolume({ origin: toModelUnits(frame, [0, 60, 0]), direction: [0, -1, 0] }, volumes)?.id, "plant");
  assert.equal(pickFloorId({ origin: toModelUnits(frame, [0, 60, 0]), direction: [0, -1, 0] }, volumes), null);
  // Beside the plant room the roof of level 4 is open to the sky.
  assert.equal(pickFloorId({ origin: toModelUnits(frame, [-10, 60, -7]), direction: [0, -1, 0] }, volumes), "level-4");
  // Looking up from the street at the lobby wall.
  assert.equal(pickFloorId({ origin: toModelUnits(frame, [-60, 2, 0]), direction: [1, 0, 0] }, volumes), null);
});

test("HOLM Central's draft bands fit its model: eight contiguous floors between the deck and the roof", () => {
  const floors = HOLM_CENTRAL_EXPLORE.floors.filter((f) => f.selectable);
  assert.equal(floors.length, 8);
  floors.forEach((floor, index) => {
    assert.ok(floor.band);
    near(floor.band.baseM, 10.3 + index * 3.2, 1e-9);
    near(floor.band.topM - floor.band.baseM, 3.2, 1e-9);
    assert.equal(floor.band.footprints.length, 2, "two towers");
  });
  const roof = HOLM_CENTRAL_EXPLORE.floors.at(-1);
  assert.equal(roof?.selectable, false);
  // The frame is the model's own: its origin is the lift the map overlay applies, and its top is twice that.
  assert.equal(HOLM_CENTRAL_EXPLORE.frame.originM[1], HOLM_CENTRAL_MODEL.mapOverlay?.baseOffsetMetres);
  near(roof?.band?.topM ?? 0, 2 * (HOLM_CENTRAL_MODEL.mapOverlay?.baseOffsetMetres ?? 0), 1e-9);
  assert.equal(HOLM_CENTRAL_EXPLORE.modelId, HOLM_CENTRAL_MODEL.mediaId);
});

test("on HOLM Central each tower’s floors are picked from outside, and the courtyard and podium are never floors", () => {
  const { frame } = HOLM_CENTRAL_EXPLORE;
  const volumes = floorVolumes(frame, HOLM_CENTRAL_EXPLORE.floors);
  for (let level = 1; level <= 8; level++) {
    const mid = 10.3 + (level - 0.5) * 3.2;
    // From the west, at tower A's wing; from the east, at tower B's.
    assert.equal(pickFloorId({ origin: toModelUnits(frame, [-200, mid, -20]), direction: [1, 0, 0] }, volumes), `level-${level}`);
    assert.equal(pickFloorId({ origin: toModelUnits(frame, [200, mid, -20]), direction: [-1, 0, 0] }, volumes), `level-${level}`);
  }
  // Down into the courtyard between the towers: the podium deck, not a floor.
  const courtyard = pickVolume({ origin: toModelUnits(frame, [0, 100, 10]), direction: [0, -1, 0] }, volumes);
  assert.deepEqual(courtyard && { id: courtyard.id, selectable: courtyard.selectable }, { id: "podium", selectable: false });
  // Below the deck, at the podium wall.
  assert.equal(pickFloorId({ origin: toModelUnits(frame, [-200, 5, 0]), direction: [1, 0, 0] }, volumes), null);
});

test("model units and building metres convert both ways", () => {
  const { frame } = HOLM_CENTRAL_EXPLORE;
  const point = [12.5, 20.3, -7.25] as const;
  const back = toBuildingMetres(frame, toModelUnits(frame, point));
  point.forEach((value, axis) => near(back[axis], value, 1e-9));
  // The ground is at the bottom of the model file.
  near(toModelUnits(frame, [0, 0, 0])[1], -1.888, 1e-9);
});

test("triangulation covers a concave polygon exactly, whichever way it is wound", () => {
  for (const polygon of [L_SHAPE, [...L_SHAPE].reverse()]) {
    const triangles = triangulate(polygon);
    assert.equal(triangles.length, (polygon.length - 2) * 3);
    let area = 0;
    for (let i = 0; i < triangles.length; i += 3) {
      const [a, b, c] = [polygon[triangles[i]], polygon[triangles[i + 1]], polygon[triangles[i + 2]]];
      area += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
    }
    near(area, Math.abs(signedArea(polygon)), 1e-9);
  }
  assert.ok(signedArea(ensureCounterClockwise([...L_SHAPE].reverse())) > 0);
});

test("an extruded floor is a closed mesh with one flat normal per vertex", () => {
  const mesh = extrudePrism(L_SHAPE, 4, 6);
  assert.equal(mesh.positions.length, mesh.normals.length);
  assert.equal(mesh.positions.length % 3, 0);
  const vertices = mesh.positions.length / 3;
  // Two caps of six vertices, and four per wall.
  assert.equal(vertices, 6 * 2 + 6 * 4);
  assert.equal(mesh.indices.length, 4 * 3 * 2 + 6 * 6);
  assert.ok(mesh.indices.every((i) => Number.isInteger(i) && i >= 0 && i < vertices));
  for (let i = 0; i < mesh.normals.length; i += 3) near(Math.hypot(mesh.normals[i], mesh.normals[i + 1], mesh.normals[i + 2]), 1, 1e-9);
  const ys = mesh.positions.filter((_, i) => i % 3 === 1);
  assert.deepEqual([Math.min(...ys), Math.max(...ys)], [4, 6]);
});

test("the model's axes point where the live HOLM placement showed them", () => {
  // Heading 302°: the long X axis along 12A Street (≈ 32°), the pool side (+Z) to the south-east (≈ 122°).
  assert.deepEqual(modelAxisBearings(302), { xBearingDeg: 32, zBearingDeg: 122 });
  assert.deepEqual(modelAxisBearings(0), { xBearingDeg: 90, zBearingDeg: 180 });

  const bearing = ({ east, north }: { east: number; north: number }) => ((Math.atan2(east, north) * 180) / Math.PI + 360) % 360;
  near(bearing(modelOffsetToEastNorth(302, 10, 0)), 32, 1e-9);
  near(bearing(modelOffsetToEastNorth(302, 0, 10)), 122, 1e-9);
  const offset = modelOffsetToEastNorth(302, 30, 40);
  near(Math.hypot(offset.east, offset.north), 50, 1e-9);
});

test("a floor's outline lands the right distance from the anchor, at the floor's height", () => {
  const anchor = HOLM_CENTRAL_MODEL.mapOverlay?.coordinates;
  assert.ok(anchor);
  const placement = { anchor, headingDeg: HOLM_CENTRAL_MODEL.mapOverlay?.headingDegrees ?? 0 };
  const { frame } = HOLM_CENTRAL_EXPLORE;

  // The model's origin is the anchor itself.
  const origin = buildingPointToGeo(placement, frame, [frame.originM[0], 0, frame.originM[2]]);
  near(origin.lat, anchor.lat, 1e-12);
  near(origin.lng, anchor.lng, 1e-12);

  // 50 m along +X is 50 m away on the ground, at bearing 32°.
  const per = metresPerDegree(anchor.lat);
  const point = buildingPointToGeo(placement, frame, [frame.originM[0] + 50, 23.1, frame.originM[2]]);
  const north = (point.lat - anchor.lat) * per.lat;
  const east = (point.lng - anchor.lng) * per.lng;
  near(Math.hypot(east, north), 50, 1e-6);
  near(((Math.atan2(east, north) * 180) / Math.PI + 360) % 360, 32, 1e-6);
  assert.equal(point.altitude, 23.1);

  const level3 = HOLM_CENTRAL_EXPLORE.floors.find((f) => f.id === "level-3");
  assert.ok(level3?.band);
  const rings = floorRingsGeo(placement, frame, level3.band, level3.band.topM);
  assert.equal(rings.length, 2);
  assert.ok(rings.every((ring) => ring.length === 18 && ring.every((p) => p.altitude === level3.band?.topM)));
  // Every vertex is within the building's own half-diagonal of the anchor.
  for (const p of rings.flat()) assert.ok(Math.hypot((p.lat - anchor.lat) * per.lat, (p.lng - anchor.lng) * per.lng) < 70);
});

test("a point in the map scene comes back to the same place in the building", async () => {
  const { geoToBuildingPoint } = await import("../src/lib/explore/floor-geometry.ts");
  const anchor = HOLM_CENTRAL_MODEL.mapOverlay!.coordinates!;
  const placement = { anchor, headingDeg: 302 };
  const { frame } = HOLM_CENTRAL_EXPLORE;
  for (const point of [[12.5, 20.3, -7.25], [-40, 3, 25], [0, 0, frame.originM[2]]] as const) {
    const back = geoToBuildingPoint(placement, frame, buildingPointToGeo(placement, frame, point));
    point.forEach((value, axis) => near(back[axis], value, 1e-6));
  }
});

test("Google's camera stands where its centre, range, tilt and heading put it", async () => {
  const { mapCameraPosition } = await import("../src/lib/explore/floor-geometry.ts");
  // The values Google reported on the live HOLM scene on 18 November 2026.
  const camera = mapCameraPosition({ lat: 25.228891, lng: 55.279281, altitude: 18.88 }, 190, 82, 212);
  near(camera.lat, 25.230325951145595, 1e-5);
  near(camera.lng, 55.280272219882676, 1e-5);
  near(camera.altitude, 45.32566743342418, 0.01);
  // Looking straight down, the camera is straight above.
  const down = mapCameraPosition({ lat: 25, lng: 55, altitude: 0 }, 300, 0, 77);
  near(down.lat, 25, 1e-12);
  near(down.altitude, 300, 1e-9);
});

test("a click in the map scene picks the floor its ray enters, after the measured ground datum", async () => {
  const { buildingPointToGeo: toGeo, mapCameraPosition, pickFloorFromMapClick } = await import("../src/lib/explore/floor-geometry.ts");
  const anchor = HOLM_CENTRAL_MODEL.mapOverlay!.coordinates!;
  const placement = { anchor, headingDeg: 302 };
  const { frame, floors } = HOLM_CENTRAL_EXPLORE;
  const ground = HOLM_CENTRAL_EXPLORE.mapScene!.groundAltitudeM;
  // The live camera from the test above, in Google's datum.
  const camera = mapCameraPosition({ lat: anchor.lat, lng: anchor.lng, altitude: 18.88 }, 190, 82, 212);
  const toDatum = (p: { lat: number; lng: number; altitude: number }) => ({ ...p, altitude: p.altitude + ground });
  const cameraM = geoToBuilding(camera);
  function geoToBuilding(p: { lat: number; lng: number; altitude: number }) {
    return toBuildingFrom(p);
  }
  function toBuildingFrom(p: { lat: number; lng: number; altitude: number }) {
    // Building metres of a geo point given in Google's datum.
    const per = metresPerDegree(anchor.lat);
    const north = (p.lat - anchor.lat) * per.lat;
    const east = (p.lng - anchor.lng) * per.lng;
    const h = (302 * Math.PI) / 180;
    return [east * Math.cos(h) - north * Math.sin(h) + frame.originM[0], p.altitude - ground, -east * Math.sin(h) - north * Math.cos(h) + frame.originM[2]] as const;
  }
  // The camera stands off tower B's east end (x ≈ +57 m): aim just inside that facade.
  assert.ok(cameraM[0] > 57.14, `camera beyond the east end: ${cameraM[0]}`);
  const facadeZ = Math.max(-20, Math.min(20, cameraM[2]));
  for (let level = 1; level <= 8; level++) {
    // Through the middle of the floor on the near facade, and on to the ground behind it.
    const targetM = [57.0, 10.3 + (level - 0.5) * 3.2, facadeZ] as const;
    const dir = [targetM[0] - cameraM[0], targetM[1] - cameraM[1], targetM[2] - cameraM[2]];
    const t = cameraM[1] / (cameraM[1] - targetM[1]);
    const groundM = [cameraM[0] + dir[0] * t, 0, cameraM[2] + dir[2] * t] as const;
    const groundGeo = toDatum(toGeo(placement, frame, groundM));
    assert.equal(pickFloorFromMapClick(placement, frame, floors, camera, groundGeo, ground)?.id, `level-${level}`);
  }
  // Without the datum the ray runs one storey high, as observed before it was measured.
  const midTwo = [57.0, 10.3 + 1.5 * 3.2, facadeZ] as const;
  const d = [midTwo[0] - cameraM[0], midTwo[1] - cameraM[1], midTwo[2] - cameraM[2]];
  const t = cameraM[1] / (cameraM[1] - midTwo[1]);
  const g = toDatum(toGeo(placement, frame, [cameraM[0] + d[0] * t, 0, cameraM[2] + d[2] * t]));
  assert.notEqual(pickFloorFromMapClick(placement, frame, floors, camera, g, 0)?.id, "level-2");
  // A ray that misses the building picks nothing.
  const away = toDatum(toGeo(placement, frame, [cameraM[0] + 300, 0, cameraM[2]]));
  assert.equal(pickFloorFromMapClick(placement, frame, floors, camera, away, ground), null);
});
