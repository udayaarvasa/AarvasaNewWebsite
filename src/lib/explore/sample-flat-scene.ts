import { FIXTURE_MANIFEST } from "./fixtures.ts";
import { SAMPLE_ROOMS } from "./sample-rooms.ts";
import type { RoomOpening } from "./sample-room.ts";

/**
 * THE canonical description of the synthetic sample flat T 101.
 *
 * Everything that shows this flat is made from this one scene: the Blender
 * build (tools/sample-flat/build_scene.py) renders its 360° panoramas and
 * exports its dollhouse GLB from it; the hotspots aim at its doors; the plan,
 * minimap and floor picking use the same room outlines. Change a door here and
 * every view moves together.
 *
 * Geometry is preserved from the existing fixture: room outlines and IDs from
 * the dollhouse shell (fixtures.ts), doors, windows and camera positions from
 * the sample rooms (sample-rooms.ts). Furnishings are new: CC0 assets from
 * Poly Haven where a modern piece exists (research/interior-assets/ASSETS.json),
 * and parametric pieces modelled by the build script where none does.
 *
 * Synthetic and lab-only. Building frame, metres: x east, y up, z south.
 */

export type SceneFurnishing = {
  id: string;
  roomId: string;
  /** "asset": a CC0 model placed at its own real-world size. "parametric": modelled by the build script to `size`. */
  kind: "asset" | "parametric";
  /** Poly Haven asset id (asset), or the build script's piece name (parametric). */
  model: string;
  /** Centre of the footprint on the floor (y is the base height). */
  position: readonly [number, number, number];
  /** Turn about the vertical axis, degrees; 0 faces north (−z), 90 faces east. */
  yawDeg: number;
  /** Parametric only: width (along its facing's right), height, depth. */
  size?: readonly [number, number, number];
  /** Parametric only: the finish, by the build script's material names. */
  finish?: string;
};

export type SampleFlatScene = {
  id: "sample-flat-t101";
  synthetic: true;
  ceilingHeightM: number;
  wallThicknessM: number;
  rooms: { id: string; name: string; polygonM: [number, number][]; floor: "oak" | "tile"; floorColour: readonly [number, number, number]; ceiling: "cove" | "flat" }[];
  openings: { id: string; roomId: string; kind: "door" | "window"; from: [number, number]; to: [number, number]; bottom: number; top: number }[];
  furnishings: SceneFurnishing[];
  downlights: { roomId: string; position: readonly [number, number, number] }[];
  /** One 360° camera per tour room, at the same position the tour and minimap use. */
  cameras: { sceneId: string; roomId: string; position: readonly [number, number, number] }[];
};

const EYE = 1.5;

function origin(roomId: string): [number, number] {
  const room = FIXTURE_MANIFEST.dollhouses[0].rooms.find((r) => r.id === roomId);
  if (!room) throw new Error(`no shell room ${roomId}`);
  return [Math.min(...room.polygonM.map((p) => p[0])), Math.min(...room.polygonM.map((p) => p[1]))];
}

/** Room-local (x, z) to building metres. */
const at = (roomId: string, x: number, z: number, y = 0): readonly [number, number, number] => {
  const [x0, z0] = origin(roomId);
  return [x0 + x, y, z0 + z];
};

/** An opening's two ends on the floor, in building metres. */
function openingEnds(roomId: keyof typeof SAMPLE_ROOMS, o: RoomOpening): { from: [number, number]; to: [number, number] } {
  const [x0, z0] = origin(roomId);
  const room = SAMPLE_ROOMS[roomId];
  const a = o.center - o.width / 2;
  const b = o.center + o.width / 2;
  switch (o.wall) {
    case "north":
      return { from: [x0 + a, z0], to: [x0 + b, z0] };
    case "south":
      return { from: [x0 + a, z0 + room.depth], to: [x0 + b, z0 + room.depth] };
    case "west":
      return { from: [x0, z0 + a], to: [x0, z0 + b] };
    case "east":
      return { from: [x0 + room.width, z0 + a], to: [x0 + room.width, z0 + b] };
  }
}

export function sampleFlatScene(): SampleFlatScene {
  const shell = FIXTURE_MANIFEST.dollhouses[0];
  const ids = ["living", "kitchen", "bedroom", "guest", "bathroom"] as const;

  const openings: SampleFlatScene["openings"] = [];
  for (const roomId of ids) {
    SAMPLE_ROOMS[roomId].openings.forEach((o, index) => {
      openings.push({ id: `${roomId}-${o.kind}-${index}`, roomId, kind: o.kind, ...openingEnds(roomId, o), bottom: o.bottom, top: o.top });
    });
  }

  const asset = (id: string, roomId: string, model: string, position: readonly [number, number, number], yawDeg = 0): SceneFurnishing => ({ id, roomId, kind: "asset", model, position, yawDeg });
  const piece = (id: string, roomId: string, model: string, position: readonly [number, number, number], yawDeg: number, size: readonly [number, number, number], finish: string): SceneFurnishing => ({
    id,
    roomId,
    kind: "parametric",
    model,
    position,
    yawDeg,
    size,
    finish,
  });
  // Wall surfaces stand 0.06 m inside each room outline (walls are 0.12 m, centred on it).
  const furnishings: SceneFurnishing[] = [
    // Living and dining: a sectional facing a media wall, floor-to-ceiling glass to the north, a table for six.
    piece("living-rug", "living", "rug", at("living", 2.3, 2.2), 0, [3.0, 0.012, 2.7], "wool-grey"),
    piece("living-media-wall", "living", "media-wall", at("living", 0.27, 2.2), 90, [2.6, 2.55, 0.42], "walnut"),
    piece("living-sofa", "living", "sectional", at("living", 3.85, 2.2), -90, [2.8, 0.82, 1.0], "fabric-oat"),
    asset("living-coffee-table", "living", "modern_coffee_table_01", at("living", 2.2, 2.4)),
    asset("living-coffee-vase", "living", "ceramic_vase_03", at("living", 2.2, 2.15, 0.39)),
    piece("living-books", "living", "books", at("living", 2.2, 2.65, 0.39), 12, [0.26, 0.11, 0.19], "linen-white"),
    piece("living-floor-lamp", "living", "floor-lamp", at("living", 4.9, 1.65), -90, [0.42, 1.95, 1.05], "metal-bronze"),
    asset("living-lounge-chair", "living", "mid_century_lounge_chair", at("living", 1.05, 0.55), 135),
    asset("living-tree", "living", "potted_plant_01", at("living", 5.05, 0.45)),
    asset("living-plant", "living", "potted_plant_02", at("living", 0.5, 7.05), 30),
    piece("living-curtain-west", "living", "curtain", at("living", 0.3, 0.11), 0, [0.42, 2.5, 0.08], "linen-white"),
    piece("living-curtain-east", "living", "curtain", at("living", 5.2, 0.11), 0, [0.42, 2.5, 0.08], "linen-white"),
    piece("living-art", "living", "artwork", at("living", 5.42, 1.9, 1.15), -90, [1.4, 0.95, 0.03], "art-sand"),
    piece("living-dining-table", "living", "dining-table", at("living", 2.6, 5.2), 0, [2.1, 0.75, 1.0], "stone-white"),
    ...[1.95, 2.6, 3.25].flatMap((x, i) => [
      asset(`living-dining-chair-n${i + 1}`, "living", "dining_chair_02", at("living", x, 4.35), 180),
      asset(`living-dining-chair-s${i + 1}`, "living", "dining_chair_02", at("living", x, 6.05), 0),
    ]),
    asset("living-dining-vase", "living", "ceramic_vase_01", at("living", 2.25, 5.2, 0.75)),
    asset("living-pendant", "living", "modern_ceiling_lamp_01", at("living", 2.6, 5.2, 2.9 - 0.95)),

    // Kitchen: a run of walnut units along the east wall, an island with three stools facing the living room.
    piece("kitchen-run", "kitchen", "kitchen-run", at("kitchen", 3.14, 1.75), -90, [3.38, 2.35, 0.6], "walnut"),
    piece("kitchen-island", "kitchen", "island", at("kitchen", 1.4, 1.75), -90, [1.8, 0.92, 0.9], "walnut"),
    ...[1.15, 1.75, 2.35].map((z, i) => piece(`kitchen-stool-${i + 1}`, "kitchen", "stool", at("kitchen", 0.6, z), 90, [0.42, 0.75, 0.42], "fabric-taupe")),
    piece("kitchen-pendant-1", "kitchen", "pendant", at("kitchen", 1.4, 1.3, 2.0), 0, [0.28, 0.9, 0.28], "metal-bronze"),
    piece("kitchen-pendant-2", "kitchen", "pendant", at("kitchen", 1.4, 2.2, 2.0), 0, [0.28, 0.9, 0.28], "metal-bronze"),
    asset("kitchen-vase", "kitchen", "ceramic_vase_02", at("kitchen", 1.4, 2.35, 0.92)),
    asset("kitchen-plant", "kitchen", "potted_plant_04", at("kitchen", 3.2, 3.15, 0.9)),
    piece("kitchen-art", "kitchen", "artwork", at("kitchen", 1.4, 0.075, 1.25), 180, [0.9, 0.6, 0.03], "art-olive"),

    // Main bedroom: a king bed against the south wall, wardrobe east, a reading chair by the west window.
    piece("bedroom-rug", "bedroom", "rug", at("bedroom", 1.75, 3.7), 0, [2.6, 0.012, 2.4], "wool-grey"),
    piece("bedroom-bed", "bedroom", "bed", at("bedroom", 1.75, 3.85), 0, [1.8, 1.15, 2.1], "fabric-taupe"),
    asset("bedroom-nightstand-west", "bedroom", "side_table_01", at("bedroom", 0.45, 4.6)),
    asset("bedroom-nightstand-east", "bedroom", "side_table_01", at("bedroom", 3.07, 4.6)),
    piece("bedroom-lamp-west", "bedroom", "table-lamp", at("bedroom", 0.45, 4.62, 0.55), 0, [0.3, 0.5, 0.3], "linen-white"),
    piece("bedroom-lamp-east", "bedroom", "table-lamp", at("bedroom", 3.07, 4.62, 0.55), 0, [0.3, 0.5, 0.3], "linen-white"),
    piece("bedroom-bench", "bedroom", "bench", at("bedroom", 1.75, 2.5), 0, [1.4, 0.45, 0.42], "fabric-oat"),
    piece("bedroom-wardrobe", "bedroom", "wardrobe", at("bedroom", 3.64, 1.3), -90, [2.0, 2.4, 0.6], "walnut"),
    asset("bedroom-armchair", "bedroom", "modern_arm_chair_01", at("bedroom", 0.65, 0.9), 135),
    piece("bedroom-art", "bedroom", "artwork", at("bedroom", 1.75, 4.92, 1.35), 0, [1.5, 0.8, 0.03], "art-clay"),
    piece("bedroom-curtain-west", "bedroom", "curtain", at("bedroom", 0.26, 0.11), 0, [0.36, 2.5, 0.08], "linen-white"),
    piece("bedroom-curtain-east", "bedroom", "curtain", at("bedroom", 3.15, 0.11), 0, [0.3, 2.5, 0.08], "linen-white"),

    // Second bedroom: a double bed against the east wall, a desk under the west wall, wardrobe south.
    piece("guest-rug", "guest", "rug", at("guest", 2.1, 2.5), 0, [2.2, 0.012, 1.9], "wool-sand"),
    piece("guest-bed", "guest", "bed", at("guest", 2.38, 2.5), -90, [1.5, 1.05, 2.0], "fabric-oat"),
    asset("guest-nightstand", "guest", "side_table_01", at("guest", 3.1, 1.3), -90),
    piece("guest-lamp", "guest", "table-lamp", at("guest", 3.1, 1.3, 0.55), 0, [0.28, 0.46, 0.28], "linen-white"),
    piece("guest-desk", "guest", "desk", at("guest", 0.36, 1.0), 90, [1.2, 0.75, 0.6], "oak-light"),
    asset("guest-desk-chair", "guest", "dining_chair_02", at("guest", 0.95, 1.0), -90),
    asset("guest-photo", "guest", "standing_picture_frame_01", at("guest", 0.25, 1.35, 0.75), 90),
    asset("guest-succulent", "guest", "potted_plant_04", at("guest", 0.3, 0.6, 0.75)),
    piece("guest-wardrobe", "guest", "wardrobe", at("guest", 2.45, 3.64), 0, [1.6, 2.4, 0.6], "oak-light"),
    piece("guest-art", "guest", "artwork", at("guest", 3.42, 2.5, 1.2), -90, [1.1, 0.7, 0.03], "art-olive"),
    piece("guest-curtain-west", "guest", "curtain", at("guest", 0.4, 0.11), 0, [0.3, 2.5, 0.08], "linen-white"),
    piece("guest-curtain-east", "guest", "curtain", at("guest", 3.1, 0.11), 0, [0.3, 2.5, 0.08], "linen-white"),

    // Bathroom: a bath along the north wall, a double vanity and lit mirror south, a wall-hung WC by the door.
    // Stone-clad north and south walls, full height.
    piece("bathroom-stone-north", "bathroom", "wall-panel", at("bathroom", 2.0, 0.0675), 180, [3.88, 2.9, 0.015], "marble"),
    piece("bathroom-stone-south", "bathroom", "wall-panel", at("bathroom", 2.0, 2.4325), 0, [3.88, 2.9, 0.015], "marble"),
    piece("bathroom-bath", "bathroom", "bathtub", at("bathroom", 0.95, 0.455), 180, [1.7, 0.58, 0.75], "ceramic-white"),
    piece("bathroom-vanity", "bathroom", "vanity", at("bathroom", 2.0, 2.17), 0, [1.6, 0.88, 0.5], "oak-light"),
    piece("bathroom-mirror", "bathroom", "mirror", at("bathroom", 2.0, 2.41, 1.1), 0, [1.5, 0.8, 0.02], "mirror"),
    piece("bathroom-wc", "bathroom", "wc", at("bathroom", 3.4, 0.53), 180, [0.38, 0.42, 0.55], "ceramic-white"),
    asset("bathroom-plant", "bathroom", "potted_plant_04", at("bathroom", 1.35, 2.22, 0.88)),
    asset("bathroom-vase", "bathroom", "ceramic_vase_03", at("bathroom", 2.65, 2.25, 0.88)),
  ];

  const downlights: SampleFlatScene["downlights"] = ids.flatMap((roomId) => SAMPLE_ROOMS[roomId].downlights.map((d) => ({ roomId, position: at(roomId, d.x, d.z, SAMPLE_ROOMS[roomId].height) })));

  const tour = FIXTURE_MANIFEST.tours.find((t) => t.id === "tour-a")!;
  const cameras = tour.scenes.map((scene) => {
    const room = SAMPLE_ROOMS[scene.id as keyof typeof SAMPLE_ROOMS];
    return { sceneId: scene.id, roomId: scene.id, position: at(scene.id, room.eye.x, room.eye.z, EYE) };
  });

  return {
    id: "sample-flat-t101",
    synthetic: true,
    ceilingHeightM: shell.ceilingHeightM,
    wallThicknessM: 0.12,
    rooms: shell.rooms.map((r) => {
      const room = SAMPLE_ROOMS[r.id as keyof typeof SAMPLE_ROOMS];
      const tile = "floorFinish" in room && room.floorFinish === "tile";
      // Bedrooms and the living room get a lit cove round a raised ceiling; the kitchen and bathroom a plain one.
      const ceiling = r.id === "living" || r.id === "bedroom" || r.id === "guest" ? "cove" : "flat";
      return { id: r.id, name: r.name, polygonM: r.polygonM.map((p) => [p[0], p[1]] as [number, number]), floor: tile ? "tile" : "oak", floorColour: room.floor, ceiling };
    }),
    openings,
    furnishings,
    downlights,
    cameras,
  };
}
