import type { ExploreFloor, ExploreFrame, XZ } from "./manifest";
import type { ViewerFloorVolume } from "../viewer/types";

/**
 * Geometry for pointing at a floor.
 *
 * A floor is a prism: one or more footprint polygons between two heights. The
 * pointer becomes a ray, and the floor under the pointer is the nearest prism
 * that ray enters — nearest among ALL prisms, including levels that cannot be
 * selected, so a floor hidden behind the other tower or below the podium edge
 * is not picked through the thing that hides it.
 *
 * Pure and dependency-free: the engine, the Google overlay and the tests all
 * use these functions, so they cannot disagree about where a floor is.
 */

export type Vec3 = readonly [number, number, number];
export type Ray = { origin: Vec3; direction: Vec3 };

const EPSILON = 1e-9;

/** Twice-signed area in the (x, z) plane; positive is counter-clockwise with x right and z up. */
export function signedArea(polygon: readonly XZ[]): number {
  let sum = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [ax, az] = polygon[i];
    const [bx, bz] = polygon[(i + 1) % polygon.length];
    sum += ax * bz - bx * az;
  }
  return sum / 2;
}

export function ensureCounterClockwise(polygon: readonly XZ[]): XZ[] {
  return signedArea(polygon) >= 0 ? [...polygon] : [...polygon].reverse();
}

/** Even-odd test. Points exactly on an edge may land on either side. */
export function pointInPolygon(x: number, z: number, polygon: readonly XZ[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, zi] = polygon[i];
    const [xj, zj] = polygon[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Where a ray first meets a prism, as a multiple of the ray's direction, or
 * null if it misses. 0 when the ray starts inside. The footprint may be concave.
 */
export function rayPrism(ray: Ray, footprint: readonly XZ[], y0: number, y1: number): number | null {
  const [ox, oy, oz] = ray.origin;
  const [dx, dy, dz] = ray.direction;
  if (oy >= y0 && oy <= y1 && pointInPolygon(ox, oz, footprint)) return 0;

  let best = Infinity;
  // Top and bottom caps.
  if (Math.abs(dy) > EPSILON) {
    for (const y of [y0, y1]) {
      const t = (y - oy) / dy;
      if (t >= 0 && t < best && pointInPolygon(ox + dx * t, oz + dz * t, footprint)) best = t;
    }
  }
  // Side walls: the ray's ground track against each footprint edge.
  for (let i = 0; i < footprint.length; i++) {
    const [ax, az] = footprint[i];
    const [bx, bz] = footprint[(i + 1) % footprint.length];
    const ex = bx - ax;
    const ez = bz - az;
    const denominator = dx * ez - dz * ex;
    if (Math.abs(denominator) < EPSILON) continue;
    const wx = ax - ox;
    const wz = az - oz;
    const t = (wx * ez - wz * ex) / denominator;
    const s = (wx * dz - wz * dx) / denominator;
    if (t < 0 || t >= best || s < 0 || s > 1) continue;
    const y = oy + dy * t;
    if (y >= y0 && y <= y1) best = t;
  }
  return Number.isFinite(best) ? best : null;
}

export type VolumeHit = { id: string; selectable: boolean; distance: number };

/** The nearest volume the ray enters, selectable or not. */
export function pickVolume(ray: Ray, volumes: readonly ViewerFloorVolume[]): VolumeHit | null {
  let hit: VolumeHit | null = null;
  for (const volume of volumes) {
    for (const footprint of volume.footprints) {
      const distance = rayPrism(ray, footprint, volume.y0, volume.y1);
      if (distance !== null && (hit === null || distance < hit.distance)) hit = { id: volume.id, selectable: volume.selectable, distance };
    }
  }
  return hit;
}

/** The floor under the pointer: the nearest volume, if that volume is a selectable floor. */
export function pickFloorId(ray: Ray, volumes: readonly ViewerFloorVolume[]): string | null {
  const hit = pickVolume(ray, volumes);
  return hit?.selectable ? hit.id : null;
}

/** Building metres → model units. */
export function toModelUnits(frame: ExploreFrame, [x, y, z]: Vec3): Vec3 {
  const [ox, oy, oz] = frame.originM;
  return [(x - ox) / frame.metresPerUnit, (y - oy) / frame.metresPerUnit, (z - oz) / frame.metresPerUnit];
}

/** Model units → building metres. */
export function toBuildingMetres(frame: ExploreFrame, [x, y, z]: Vec3): Vec3 {
  const [ox, oy, oz] = frame.originM;
  return [x * frame.metresPerUnit + ox, y * frame.metresPerUnit + oy, z * frame.metresPerUnit + oz];
}

/**
 * Every floor that has a band, as a pick volume in model units. Floors without
 * one are left out: they can be listed, but there is nothing to point at.
 */
export function floorVolumes(frame: ExploreFrame, floors: readonly Pick<ExploreFloor, "id" | "band" | "selectable">[]): ViewerFloorVolume[] {
  return floors.flatMap((floor) => {
    if (!floor.band) return [];
    const { footprints, baseM, topM } = floor.band;
    return [
      {
        id: floor.id,
        selectable: floor.selectable,
        y0: (baseM - frame.originM[1]) / frame.metresPerUnit,
        y1: (topM - frame.originM[1]) / frame.metresPerUnit,
        footprints: footprints.map((ring) =>
          ring.map(([x, z]) => [(x - frame.originM[0]) / frame.metresPerUnit, (z - frame.originM[2]) / frame.metresPerUnit] as const),
        ),
      },
    ];
  });
}

/** Ear-clipping triangulation of a simple polygon. Returns index triples into `polygon`. */
export function triangulate(polygon: readonly XZ[]): number[] {
  const n = polygon.length;
  if (n < 3) return [];
  const order = signedArea(polygon) >= 0 ? polygon.map((_, i) => i) : polygon.map((_, i) => n - 1 - i);
  const cross = (a: XZ, b: XZ, c: XZ) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inTriangle = (p: XZ, a: XZ, b: XZ, c: XZ) => cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;

  const triangles: number[] = [];
  const remaining = [...order];
  let guard = n * n;
  while (remaining.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let i = 0; i < remaining.length; i++) {
      const ia = remaining[(i + remaining.length - 1) % remaining.length];
      const ib = remaining[i];
      const ic = remaining[(i + 1) % remaining.length];
      const [a, b, c] = [polygon[ia], polygon[ib], polygon[ic]];
      // A reflex or degenerate corner is not an ear.
      if (cross(a, b, c) <= EPSILON) continue;
      if (remaining.some((k) => k !== ia && k !== ib && k !== ic && inTriangle(polygon[k], a, b, c))) continue;
      triangles.push(ia, ib, ic);
      remaining.splice(i, 1);
      clipped = true;
      break;
    }
    // Collinear leftovers: drop one point rather than loop forever.
    if (!clipped) remaining.splice(0, 1);
  }
  if (remaining.length === 3) triangles.push(remaining[0], remaining[1], remaining[2]);
  return triangles;
}

export type PrismMesh = { positions: number[]; normals: number[]; indices: number[] };

/**
 * A closed prism as triangles, with flat normals: both caps and one quad per
 * footprint edge. Used for the highlight drawn over a floor, and to generate
 * the development fixture building from the same bands the picker uses.
 */
export function extrudePrism(footprint: readonly XZ[], y0: number, y1: number, into: PrismMesh = { positions: [], normals: [], indices: [] }): PrismMesh {
  const ring = ensureCounterClockwise(footprint);
  const tris = triangulate(ring);
  const { positions, normals, indices } = into;

  for (const [y, normalY] of [
    [y1, 1],
    [y0, -1],
  ] as const) {
    const base = positions.length / 3;
    for (const [x, z] of ring) {
      positions.push(x, y, z);
      normals.push(0, normalY, 0);
    }
    for (let i = 0; i < tris.length; i += 3) {
      // Counter-clockwise in (x, z) is clockwise seen from above, so the top cap is flipped.
      if (normalY > 0) indices.push(base + tris[i], base + tris[i + 2], base + tris[i + 1]);
      else indices.push(base + tris[i], base + tris[i + 1], base + tris[i + 2]);
    }
  }

  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % ring.length];
    const ex = bx - ax;
    const ez = bz - az;
    const length = Math.hypot(ex, ez);
    if (length < EPSILON) continue;
    // Outward for a counter-clockwise ring.
    const nx = ez / length;
    const nz = -ex / length;
    const base = positions.length / 3;
    positions.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y1, az);
    for (let k = 0; k < 4; k++) normals.push(nx, 0, nz);
    indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  return into;
}

/* ── Standing a floor in Google's scene ─────────────────────────────────── */

export type GeoPoint = { lat: number; lng: number; altitude: number };

const DEG = Math.PI / 180;

/**
 * Compass bearings of the model's axes once Google has placed it with
 * `orientation: { heading, tilt: 270, roll: 0 }` (MODEL_OVERLAY_PLACEMENT).
 *
 * The model's −Z axis faces `heading`; +X is a quarter turn clockwise of −Z's
 * opposite, i.e. heading + 90. Established on the live HOLM Central overlay on
 * 16 November 2026: at heading 302° the model's long (X) axis runs along 12A
 * Street (bearing ≈ 32°) and its pool (+Z of centre) lies to the south-east
 * (bearing ≈ 122°).
 */
export function modelAxisBearings(headingDeg: number): { xBearingDeg: number; zBearingDeg: number } {
  const wrap = (deg: number) => ((deg % 360) + 360) % 360;
  return { xBearingDeg: wrap(headingDeg + 90), zBearingDeg: wrap(headingDeg + 180) };
}

/** Metres east and north of the anchor for a point `x`, `z` metres from the model's origin. */
export function modelOffsetToEastNorth(headingDeg: number, x: number, z: number): { east: number; north: number } {
  const h = headingDeg * DEG;
  return { east: x * Math.cos(h) - z * Math.sin(h), north: -x * Math.sin(h) - z * Math.cos(h) };
}

/** Metres per degree at a latitude (WGS 84 series; centimetre-accurate over a building's width). */
export function metresPerDegree(latDeg: number): { lat: number; lng: number } {
  const phi = latDeg * DEG;
  return {
    lat: 111132.92 - 559.82 * Math.cos(2 * phi) + 1.175 * Math.cos(4 * phi) - 0.0023 * Math.cos(6 * phi),
    lng: 111412.84 * Math.cos(phi) - 93.5 * Math.cos(3 * phi) + 0.118 * Math.cos(5 * phi),
  };
}

/**
 * A point in the building frame as latitude, longitude and height above ground,
 * for the same anchor and heading the model overlay uses. The model's origin
 * sits on the anchor, and the frame's y = 0 is the ground.
 */
export function buildingPointToGeo(
  placement: { anchor: { lat: number; lng: number }; headingDeg: number },
  frame: ExploreFrame,
  [x, y, z]: Vec3,
): GeoPoint {
  const { east, north } = modelOffsetToEastNorth(placement.headingDeg, x - frame.originM[0], z - frame.originM[2]);
  const per = metresPerDegree(placement.anchor.lat);
  return { lat: placement.anchor.lat + north / per.lat, lng: placement.anchor.lng + east / per.lng, altitude: y };
}

/** A floor's outline at a given height, one ring per footprint, for drawing in Google's scene. */
export function floorRingsGeo(
  placement: { anchor: { lat: number; lng: number }; headingDeg: number },
  frame: ExploreFrame,
  band: { footprints: readonly (readonly XZ[])[] },
  heightM: number,
): GeoPoint[][] {
  return band.footprints.map((ring) => ring.map(([x, z]) => buildingPointToGeo(placement, frame, [x, heightM, z])));
}

/** The inverse of `buildingPointToGeo`: a point in the map scene, in building metres. */
export function geoToBuildingPoint(
  placement: { anchor: { lat: number; lng: number }; headingDeg: number },
  frame: ExploreFrame,
  point: { lat: number; lng: number; altitude: number },
): Vec3 {
  const per = metresPerDegree(placement.anchor.lat);
  const north = (point.lat - placement.anchor.lat) * per.lat;
  const east = (point.lng - placement.anchor.lng) * per.lng;
  // Inverse of modelOffsetToEastNorth (a rotation): x = e·cos h − n·sin h, z = −e·sin h − n·cos h.
  const h = (placement.headingDeg * Math.PI) / 180;
  const x = east * Math.cos(h) - north * Math.sin(h);
  const z = -east * Math.sin(h) - north * Math.cos(h);
  return [x + frame.originM[0], point.altitude, z + frame.originM[2]];
}

/**
 * Where Google's 3D map camera stands, from the map's own centre, range, tilt
 * and heading: `range` metres from the centre, raised by `tilt` from straight
 * down (0) towards the horizon (90), on the side opposite to where it faces.
 */
export function mapCameraPosition(center: GeoPoint, rangeM: number, tiltDeg: number, headingDeg: number): GeoPoint {
  const tilt = tiltDeg * DEG;
  const heading = headingDeg * DEG;
  const horizontal = rangeM * Math.sin(tilt);
  const per = metresPerDegree(center.lat);
  return {
    lat: center.lat - (horizontal * Math.cos(heading)) / per.lat,
    lng: center.lng - (horizontal * Math.sin(heading)) / per.lng,
    altitude: center.altitude + rangeM * Math.cos(tilt),
  };
}

/**
 * The floor under a click in Google's 3D scene.
 *
 * Google reports where a click met its own terrain, which passes straight
 * through a model standing on it. The camera position is known exactly, so
 * the line from the camera to that ground point is the ray under the pointer;
 * the floor is the nearest band that ray enters, exactly as on the model
 * viewer, with non-selectable levels still hiding what is behind them.
 *
 * Both points are in the camera's height datum; `groundAltitudeM` (the ground
 * at the anchor in that datum, measured per building) brings them to the
 * ground-relative heights the model and the floor bands use. Measured on the
 * live HOLM scene on 18 November 2026: without it the ray runs about 4 m high,
 * one storey, and every click picked the floor above.
 */
export function pickFloorFromMapClick(
  placement: { anchor: { lat: number; lng: number }; headingDeg: number },
  frame: ExploreFrame,
  floors: readonly Pick<ExploreFloor, "id" | "band" | "selectable">[],
  camera: GeoPoint,
  ground: GeoPoint,
  groundAltitudeM: number,
): { id: string; selectable: boolean } | null {
  const from = geoToBuildingPoint(placement, frame, { ...camera, altitude: camera.altitude - groundAltitudeM });
  const to = geoToBuildingPoint(placement, frame, { ...ground, altitude: ground.altitude - groundAltitudeM });
  // Bands in building metres: the same volumes the viewer uses, without the model's scaling.
  const volumes = floorVolumes({ metresPerUnit: 1, originM: [0, 0, 0] }, floors);
  const hit = pickVolume({ origin: from, direction: [to[0] - from[0], to[1] - from[1], to[2] - from[2]] }, volumes);
  return hit ? { id: hit.id, selectable: hit.selectable } : null;
}
