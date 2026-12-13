/**
 * Which room of the show residence a point is in, for the room captions.
 * Pure; shared verbatim with the mobile app.
 */

export type Polygon = readonly (readonly [number, number])[];
export type RoomArea = { id: string; name: string; polygon: Polygon };

export function pointInPolygon(x: number, z: number, polygon: Polygon): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, zi] = polygon[i];
    const [xj, zj] = polygon[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * The area at (x, z): a zone (a named part of a room, like the entrance) wins
 * over the room it sits in. Null when the point is in no room, for example in a
 * doorway on the wall line; callers keep the previous caption then.
 */
export function areaAt(x: number, z: number, rooms: readonly RoomArea[], zones: readonly RoomArea[] = []): RoomArea | null {
  for (const zone of zones) if (pointInPolygon(x, z, zone.polygon)) return zone;
  for (const room of rooms) if (pointInPolygon(x, z, room.polygon)) return room;
  return null;
}
