import type { SampleRoom } from "./sample-room.ts";

/**
 * The TEST-TOWER sample flat T 101: a two-bedroom flat of five rooms, in
 * metres (see explore/fixtures.ts). An open living and dining room with
 * full-height glazing to the north; the main bedroom and the bathroom to its
 * west; the second bedroom and an open kitchen to its east.
 *
 * Room sizes match the fixture's dollhouse shell; the camera positions match
 * the tour's plan positions. The furniture here is a box sketch for the
 * generated fallback views; the Blender build furnishes the flat from
 * sample-flat-scene.ts.
 */
const WALNUT = [118, 84, 58] as const;
const OAK = [196, 160, 118] as const;
const FABRIC = [196, 186, 170] as const;
const LINEN = [244, 242, 236] as const;
const STONE = [236, 232, 224] as const;

export const SAMPLE_ROOMS = {
  living: {
    width: 5.5,
    depth: 7.5,
    height: 2.9,
    eye: { x: 2.6, z: 3.45 },
    floor: [186, 146, 104],
    wall: [240, 235, 225],
    openings: [
      // Floor-to-ceiling glazing across the north wall.
      { wall: "north", kind: "window", center: 2.75, width: 5.1, bottom: 0.05, top: 2.6 },
      { wall: "west", kind: "door", center: 4.2, width: 0.9, bottom: 0, top: 2.1 },
      { wall: "west", kind: "door", center: 6.25, width: 0.8, bottom: 0, top: 2.1 },
      { wall: "east", kind: "door", center: 3.4, width: 0.9, bottom: 0, top: 2.1 },
      // A wide opening into the kitchen.
      { wall: "east", kind: "door", center: 5.75, width: 2.4, bottom: 0, top: 2.4 },
      // The front door, from the corridor.
      { wall: "south", kind: "door", center: 4.6, width: 1.0, bottom: 0, top: 2.2 },
    ],
    furniture: [
      { min: [0.7, 0, 0.6], max: [3.7, 0.012, 3.2], finish: "rug", colour: [214, 204, 186] },
      // Media wall on the west wall, sofa facing it.
      { min: [0, 0, 0.6], max: [0.42, 0.62, 3.2], finish: "walnut", colour: WALNUT },
      { min: [0.02, 0.95, 1.2], max: [0.06, 1.75, 2.6], finish: "metal", colour: [24, 24, 26] },
      { min: [3.35, 0, 0.5], max: [4.35, 0.82, 3.3], finish: "fabric", colour: FABRIC },
      { min: [1.8, 0, 1.6], max: [2.4, 0.39, 2.8], finish: "walnut", colour: WALNUT },
      // Dining table for six.
      { min: [1.55, 0.72, 4.7], max: [3.65, 0.76, 5.7], finish: "stone", colour: STONE },
      { min: [2.5, 0, 5.1], max: [2.7, 0.72, 5.3], finish: "metal", colour: [120, 104, 86] },
      { min: [1.75, 0, 3.95], max: [2.15, 0.46, 4.4], finish: "fabric", colour: FABRIC },
      { min: [2.4, 0, 3.95], max: [2.8, 0.46, 4.4], finish: "fabric", colour: FABRIC },
      { min: [3.05, 0, 3.95], max: [3.45, 0.46, 4.4], finish: "fabric", colour: FABRIC },
      { min: [1.75, 0, 6.0], max: [2.15, 0.46, 6.45], finish: "fabric", colour: FABRIC },
      { min: [2.4, 0, 6.0], max: [2.8, 0.46, 6.45], finish: "fabric", colour: FABRIC },
      { min: [3.05, 0, 6.0], max: [3.45, 0.46, 6.45], finish: "fabric", colour: FABRIC },
    ],
    downlights: [
      { x: 1.2, z: 5.2 },
      { x: 4.0, z: 5.2 },
      { x: 2.6, z: 6.6 },
      { x: 4.6, z: 2.0 },
    ],
  },
  bedroom: {
    width: 4,
    depth: 5,
    height: 2.9,
    eye: { x: 2.0, z: 1.4 },
    // Walking in from the east door faces the reading chair in the corner; arrive facing the bed instead.
    arrivalYawDeg: -165,
    floor: [178, 140, 102],
    wall: [236, 232, 224],
    openings: [
      { wall: "north", kind: "window", center: 1.8, width: 2.8, bottom: 0.05, top: 2.6 },
      { wall: "west", kind: "window", center: 2.2, width: 1.6, bottom: 0.6, top: 2.4 },
      { wall: "east", kind: "door", center: 4.2, width: 0.9, bottom: 0, top: 2.1 },
    ],
    furniture: [
      { min: [0.45, 0, 2.4], max: [3.05, 0.012, 4.8], finish: "rug", colour: [210, 200, 186] },
      // King bed, headboard on the south wall.
      { min: [0.85, 0, 2.85], max: [2.65, 0.4, 4.95], finish: "fabric", colour: [190, 180, 166] },
      { min: [0.87, 0.4, 2.9], max: [2.63, 0.58, 4.9], finish: "linen", colour: LINEN },
      { min: [0.8, 0, 4.88], max: [2.7, 1.15, 5.0], finish: "fabric", colour: [196, 186, 172] },
      { min: [0.2, 0, 4.38], max: [0.65, 0.55, 4.93], finish: "oak", colour: OAK },
      { min: [2.83, 0, 4.38], max: [3.28, 0.55, 4.93], finish: "oak", colour: OAK },
      // Wardrobe on the east wall, by the window.
      { min: [3.4, 0, 0.3], max: [4.0, 2.4, 2.3], finish: "walnut", colour: WALNUT },
    ],
    downlights: [
      { x: 1.0, z: 1.4 },
      { x: 3.0, z: 1.4 },
      { x: 0.9, z: 4.2 },
      { x: 2.6, z: 4.2 },
    ],
  },
  bathroom: {
    width: 4,
    depth: 2.5,
    height: 2.6,
    eye: { x: 2.5, z: 1.25 },
    floor: [214, 210, 202],
    floorFinish: "tile",
    wall: [226, 222, 214],
    openings: [
      { wall: "west", kind: "window", center: 1.25, width: 1.0, bottom: 1.3, top: 2.2 },
      { wall: "east", kind: "door", center: 1.25, width: 0.8, bottom: 0, top: 2.1 },
    ],
    furniture: [
      // Bath along the north wall, double vanity and mirror on the south wall, WC by the door.
      { min: [0.08, 0, 0.06], max: [1.8, 0.58, 0.82], finish: "stone", colour: [246, 246, 244] },
      { min: [1.2, 0.3, 2.0], max: [2.8, 0.85, 2.5], finish: "oak", colour: OAK },
      { min: [1.2, 0.85, 1.98], max: [2.8, 0.88, 2.5], finish: "stone", colour: [238, 236, 230] },
      { min: [1.25, 1.1, 2.48], max: [2.75, 1.9, 2.5], finish: "mirror", colour: [200, 200, 200] },
      { min: [3.21, 0.2, 0.03], max: [3.59, 0.42, 0.58], finish: "stone", colour: [246, 246, 244] },
    ],
    downlights: [
      { x: 1.0, z: 1.0 },
      { x: 2.6, z: 1.0 },
      { x: 2.0, z: 2.0 },
    ],
  },
  guest: {
    width: 3.5,
    depth: 4,
    height: 2.9,
    eye: { x: 1.2, z: 2.4 },
    floor: [178, 140, 102],
    wall: [236, 232, 224],
    openings: [
      { wall: "north", kind: "window", center: 1.75, width: 2.4, bottom: 0.05, top: 2.6 },
      { wall: "west", kind: "door", center: 3.4, width: 0.9, bottom: 0, top: 2.1 },
    ],
    furniture: [
      // Double bed, headboard on the east wall; desk on the west wall; wardrobe on the south wall.
      { min: [1.47, 0, 1.75], max: [3.47, 0.55, 3.25], finish: "linen", colour: LINEN },
      { min: [3.4, 0, 1.7], max: [3.5, 1.05, 3.3], finish: "fabric", colour: [176, 168, 156] },
      { min: [0.02, 0.72, 0.4], max: [0.57, 0.75, 1.6], finish: "oak", colour: OAK },
      { min: [1.65, 0, 3.4], max: [3.25, 2.4, 4.0], finish: "walnut", colour: WALNUT },
    ],
    downlights: [
      { x: 1.2, z: 1.2 },
      { x: 2.4, z: 3.0 },
    ],
  },
  kitchen: {
    width: 3.5,
    depth: 3.5,
    height: 2.9,
    eye: { x: 2.35, z: 3.05 },
    // Walking in through the opening faces the corner of the worktop at arm's length; arrive facing the island and the run.
    arrivalYawDeg: -25,
    floor: [186, 146, 104],
    wall: [240, 235, 225],
    openings: [{ wall: "west", kind: "door", center: 1.75, width: 2.4, bottom: 0, top: 2.4 }],
    furniture: [
      // Kitchen run along the east wall, island with stools facing the living room.
      { min: [2.9, 0, 0], max: [3.5, 0.9, 3.5], finish: "walnut", colour: WALNUT },
      { min: [3.15, 1.5, 0], max: [3.5, 2.3, 3.5], finish: "walnut", colour: WALNUT },
      { min: [0.95, 0, 0.85], max: [1.85, 0.88, 2.65], finish: "walnut", colour: WALNUT },
      { min: [0.7, 0.88, 0.85], max: [1.85, 0.92, 2.65], finish: "stone", colour: STONE },
    ],
    downlights: [
      { x: 1.4, z: 0.8 },
      { x: 1.4, z: 2.7 },
      { x: 2.6, z: 0.9 },
      { x: 2.6, z: 2.6 },
    ],
  },
} as const satisfies Record<string, SampleRoom>;

/** Where each room's north-west corner stands on the floor, in building metres (x east, z south). */
export const SAMPLE_ROOM_ORIGINS: Record<keyof typeof SAMPLE_ROOMS, readonly [number, number]> = {
  living: [-8, -9],
  bedroom: [-12, -9],
  bathroom: [-12, -4],
  guest: [-2.5, -9],
  kitchen: [-2.5, -5],
};
