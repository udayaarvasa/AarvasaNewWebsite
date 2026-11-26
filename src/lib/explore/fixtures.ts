import type { ProjectUnitType } from "../project-types";
import { SAMPLE_ROOM_ORIGINS, SAMPLE_ROOMS } from "./sample-rooms.ts";
import type { BuildingExploreManifest, ExploreTourScene, XZ } from "./manifest.ts";
import { arrivalHeading, openingHeading } from "./sample-room.ts";

/**
 * A navigation hotspot between two sample rooms: aimed at the door from this
 * room's camera, and arriving in the next room facing the way the visitor
 * walked through its matching door.
 */
function door(
  room: keyof typeof SAMPLE_ROOMS,
  index: number,
  to: keyof typeof SAMPLE_ROOMS,
  toIndex: number,
): { yawDeg: number; pitchDeg: number; arrivalYawDeg: number } {
  const here = SAMPLE_ROOMS[room];
  const there = SAMPLE_ROOMS[to];
  return { ...openingHeading(here, here.openings[index]), arrivalYawDeg: arrivalHeading(there, there.openings[toIndex]) };
}

const SAMPLE_ROOM_NAMES: Record<keyof typeof SAMPLE_ROOMS, string> = {
  living: "Sample living and dining room",
  kitchen: "Sample kitchen",
  bedroom: "Sample main bedroom",
  guest: "Sample second bedroom",
  bathroom: "Sample bathroom",
};

/**
 * TEST-TOWER: the engineering bench for Building → Floor → Unit → Tour.
 *
 * Entirely synthetic. The building, its floor heights, its plan, its unit
 * numbers, its prices and its rooms were invented here to exercise every state
 * of the explorer; none of it describes a real place. Its model is generated
 * from these same bands by /labs/floor-fixture/tower.glb, its plan drawing by
 * /labs/floor-fixture/plan-typical.svg, and its panoramas are the compass-grid
 * test images. All three routes return 404 in production, and the gate
 * (resolve.ts) refuses a fixture manifest anywhere but the development lab.
 *
 * What it is shaped to prove:
 * - floors of unequal height (level 3 is taller) pick correctly;
 * - a concave footprint picks correctly, including across its notch;
 * - a non-selectable lobby and plant room hide the floors behind them;
 * - level 3 has no plan, unit T-102 has no tour, level 4 has a plan with no
 *   drawing behind it: each unavailable state is reachable.
 */

export const FIXTURE_PROJECT_SLUG = "aarvasa-test-tower";
export const FIXTURE_MODEL_ID = "fixturetower0001";
export const FIXTURE_MODEL_URL = "/labs/floor-fixture/tower.glb";

const TOWER: readonly XZ[] = [
  [-12, -9],
  [12, -9],
  [12, 3],
  [2, 3],
  [2, 9],
  [-12, 9],
];
const LOBBY: readonly XZ[] = [
  [-15, -12],
  [15, -12],
  [15, 12],
  [-15, 12],
];
const PLANT: readonly XZ[] = [
  [-6, -5],
  [4, -5],
  [4, 4],
  [-6, 4],
];

/** Plan space: 1000 × 750, 30 plan units to the metre, plan-up is the building's −Z. */
const PLAN = { width: 1000, height: 750, perMetre: 30 } as const;
const toPlan = ([x, z]: XZ): [number, number] => [PLAN.width / 2 + x * PLAN.perMetre, PLAN.height / 2 + z * PLAN.perMetre];
const rect = (x0: number, z0: number, x1: number, z1: number): XZ[] => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];

/** A room of the sample flat's tour: its generated panorama, and its camera on the plan where the room's own eye stands. */
function scene(id: keyof typeof SAMPLE_ROOMS, title: string, initialView: ExploreTourScene["initialView"], hotspots: ExploreTourScene["hotspots"]): ExploreTourScene {
  const [x0, z0] = SAMPLE_ROOM_ORIGINS[id];
  const [x, y] = toPlan([x0 + SAMPLE_ROOMS[id].eye.x, z0 + SAMPLE_ROOMS[id].eye.z]);
  return { id, title, image: { source: "fixture", fixture: `sample-${id}` }, planYawDeg: 0, initialView, planPosition: { x, y }, hotspots };
}

/** Unit outlines in building metres; the plan slots and the dollhouse both derive from them. */
const SLOTS_M: Record<string, XZ[]> = {
  // The sample flat T 101 / T 201: two bedrooms, the five rooms of SAMPLE_ROOMS.
  a: rect(-12, -9, 1, -1.5),
  b: rect(1, -9, 6.5, -1.5),
  c: rect(6.5, -9, 12, -1.5),
  // L-shaped, wrapping the building's notch.
  d: [
    [-4, 0.5],
    [12, 0.5],
    [12, 3],
    [2, 3],
    [2, 9],
    [-4, 9],
  ],
  e: rect(-12, 0.5, -4, 9),
};

const typicalSlots = Object.entries(SLOTS_M).map(([id, polygon]) => ({ id, polygon: polygon.map(toPlan) }));

export const FIXTURE_UNIT_TYPES: readonly ProjectUnitType[] = [
  { type: "TEST_STUDIO", label: "Test studio", bedrooms: 0, available: null, minSqft: 400, maxSqft: 400, fromPrice: 1_000_000, toPrice: 1_000_000 },
  { type: "TEST_ONE_BED", label: "Test 1 bedroom", bedrooms: 1, available: null, minSqft: 600, maxSqft: 600, fromPrice: 1_500_000, toPrice: 1_500_000 },
  { type: "TEST_TWO_BED", label: "Test 2 bedrooms", bedrooms: 2, available: null, minSqft: 1050, maxSqft: 1050, fromPrice: 2_000_000, toPrice: 2_000_000 },
];

export const FIXTURE_PROJECT = {
  slug: FIXTURE_PROJECT_SLUG,
  name: "Test Tower (synthetic)",
  currency: "AED" as const,
  modelId: FIXTURE_MODEL_ID,
  unitTypes: FIXTURE_UNIT_TYPES,
} as const;

const SYNTHETIC = { status: "synthetic", source: "Invented in src/lib/explore/fixtures.ts for development. Not a real building." } as const;

const typicalUnits = (level: number, floorId: string) =>
  (
    [
      ["a", "TEST_TWO_BED"],
      ["b", "TEST_STUDIO"],
      ["c", "TEST_ONE_BED"],
      ["d", "TEST_TWO_BED"],
      ["e", "TEST_ONE_BED"],
    ] as const
  ).map(([slotId, unitType], index) => ({
    id: `t-${level}0${index + 1}`,
    label: `T ${level}0${index + 1}`,
    floorId,
    slotId,
    unitType,
  }));

export const FIXTURE_MANIFEST: BuildingExploreManifest = {
  projectId: FIXTURE_PROJECT_SLUG,
  modelId: FIXTURE_MODEL_ID,
  label: "TEST-TOWER — synthetic building, not a real place",
  review: "fixture",
  // The generated model is scaled 1:10 and centred on its bounds, like the reconstructions.
  frame: { metresPerUnit: 10, originM: [0, 10.05, 0] },
  evidence: { levels: SYNTHETIC, elevations: SYNTHETIC, plans: SYNTHETIC, unitMapping: SYNTHETIC, tours: SYNTHETIC },
  floors: [
    { id: "lobby", label: "Test lobby", shortLabel: "G", kind: "ground", selectable: false, band: { footprints: [LOBBY], baseM: 0, topM: 4.5 } },
    { id: "level-1", label: "Test level 1", shortLabel: "1", kind: "residential", selectable: true, planId: "typical", band: { footprints: [TOWER], baseM: 4.5, topM: 7.7 } },
    { id: "level-2", label: "Test level 2", shortLabel: "2", kind: "residential", selectable: true, planId: "typical", band: { footprints: [TOWER], baseM: 7.7, topM: 10.9 } },
    {
      id: "level-3",
      label: "Test level 3",
      shortLabel: "3",
      kind: "residential",
      selectable: true,
      band: { footprints: [TOWER], baseM: 10.9, topM: 14.9 },
      note: "Deliberately taller than the others, and deliberately without a plan.",
    },
    { id: "level-4", label: "Test level 4", shortLabel: "4", kind: "residential", selectable: true, planId: "upper", band: { footprints: [TOWER], baseM: 14.9, topM: 18.1 } },
    { id: "plant", label: "Test plant room", shortLabel: "R", kind: "mechanical", selectable: false, band: { footprints: [PLANT], baseM: 18.1, topM: 20.1 } },
  ],
  plans: [
    {
      id: "typical",
      label: "Test typical plan · levels 1 and 2",
      width: PLAN.width,
      height: PLAN.height,
      image: { source: "fixture", path: "/labs/floor-fixture/plan-typical.svg" },
      alt: "Generated test floor plan of an L-shaped floor with five numbered units. Not a real building.",
      metresPerUnit: 1 / PLAN.perMetre,
      rotationDeg: 0,
      slots: typicalSlots,
    },
    {
      id: "upper",
      label: "Test upper plan · level 4",
      width: PLAN.width,
      height: PLAN.height,
      // No drawing: the panel must still show and select the unit outlines.
      image: null,
      alt: "Generated outline of two test units on the upper level. Not a real building.",
      metresPerUnit: 1 / PLAN.perMetre,
      rotationDeg: 0,
      slots: [
        { id: "west", polygon: rect(-12, -9, 0, 9).map(toPlan) },
        {
          id: "east",
          polygon: (
            [
              [0, -9],
              [12, -9],
              [12, 3],
              [2, 3],
              [2, 9],
              [0, 9],
            ] as XZ[]
          ).map(toPlan),
        },
      ],
    },
  ],
  units: [
    ...typicalUnits(1, "level-1").map((unit) =>
      unit.id === "t-101" ? { ...unit, tourId: "tour-a", dollhouseId: "shell-a" } : unit.id === "t-104" ? { ...unit, tourId: "tour-d" } : unit,
    ),
    ...typicalUnits(2, "level-2").map((unit) => (unit.id === "t-201" ? { ...unit, tourId: "tour-a", dollhouseId: "shell-a" } : unit)),
    { id: "t-401", label: "T 401", floorId: "level-4", slotId: "west", unitType: "TEST_TWO_BED" },
    { id: "t-402", label: "T 402", floorId: "level-4", slotId: "east", unitType: "TEST_TWO_BED" },
  ],
  tours: [
    {
      id: "tour-a",
      label: "SAMPLE tour — generated sample rooms, not a real home",
      startSceneId: "living",
      scenes: [
        scene("living", "Sample living and dining room", { yawDeg: -20, pitchDeg: -4, fovDeg: 85 }, [
          { id: "to-bedroom", label: "Go to the sample main bedroom", ...door("living", 1, "bedroom", 2), type: "navigation", targetSceneId: "bedroom" },
          { id: "to-bathroom", label: "Go to the sample bathroom", ...door("living", 2, "bathroom", 1), type: "navigation", targetSceneId: "bathroom" },
          { id: "to-guest", label: "Go to the sample second bedroom", ...door("living", 3, "guest", 1), type: "navigation", targetSceneId: "guest" },
          { id: "to-kitchen", label: "Go to the sample kitchen", ...door("living", 4, "kitchen", 0), type: "navigation", targetSceneId: "kitchen" },
        ]),
        scene("bedroom", "Sample main bedroom", { yawDeg: 160, pitchDeg: -4, fovDeg: 85 }, [
          { id: "to-living", label: "Back to the sample living room", ...door("bedroom", 2, "living", 1), type: "navigation", targetSceneId: "living" },
        ]),
        scene("guest", "Sample second bedroom", { yawDeg: 90, pitchDeg: -4, fovDeg: 85 }, [
          { id: "to-living", label: "Back to the sample living room", ...door("guest", 1, "living", 3), type: "navigation", targetSceneId: "living" },
        ]),
        scene("kitchen", "Sample kitchen", { yawDeg: -30, pitchDeg: -6, fovDeg: 85 }, [
          { id: "to-living", label: "Back to the sample living room", ...door("kitchen", 0, "living", 4), type: "navigation", targetSceneId: "living" },
        ]),
        scene("bathroom", "Sample bathroom", { yawDeg: -60, pitchDeg: -4, fovDeg: 85 }, [
          { id: "to-living", label: "Back to the sample living room", ...door("bathroom", 1, "living", 2), type: "navigation", targetSceneId: "living" },
          {
            id: "note",
            label: "About this image",
            yawDeg: 180,
            pitchDeg: 5,
            type: "info",
            description: "A generated rendering of this sample flat's invented rooms stands in for a 360° photograph. It shows no real home, furniture or finishes.",
          },
        ]),
      ],
    },
    {
      id: "tour-d",
      label: "TEST tour D — generated panoramas, not a real home",
      startSceneId: "main",
      scenes: [
        {
          id: "main",
          title: "Test main room",
          image: { source: "fixture", fixture: "test-room-b" },
          initialView: { yawDeg: 0, pitchDeg: 0, fovDeg: 75 },
          planPosition: { x: toPlan([6, 1.75])[0], y: toPlan([6, 1.75])[1] },
          hotspots: [{ id: "to-wing", label: "Go to the test wing", yawDeg: 180, pitchDeg: -10, type: "navigation", targetSceneId: "wing" }],
        },
        {
          id: "wing",
          title: "Test wing",
          image: { source: "fixture", fixture: "test-room-c" },
          initialView: { yawDeg: 0, pitchDeg: 0, fovDeg: 75 },
          planPosition: { x: toPlan([-1, 6])[0], y: toPlan([-1, 6])[1] },
          hotspots: [{ id: "to-main", label: "Back to the test main room", yawDeg: 0, pitchDeg: -10, type: "navigation", targetSceneId: "main" }],
        },
      ],
    },
  ],
  dollhouses: [
    {
      id: "shell-a",
      evidence: SYNTHETIC,
      model: { source: "fixture", path: "/labs/floor-fixture/flat-t101.glb" },
      ceilingHeightM: 2.9,
      rooms: (["living", "kitchen", "bedroom", "guest", "bathroom"] as const).map((id) => {
        const [x0, z0] = SAMPLE_ROOM_ORIGINS[id];
        return { id, name: SAMPLE_ROOM_NAMES[id], polygonM: rect(x0, z0, x0 + SAMPLE_ROOMS[id].width, z0 + SAMPLE_ROOMS[id].depth) };
      }),
    },
  ],
};

/** For the generated plan drawing: the outlines, in plan units, with their labels. */
export const FIXTURE_PLAN_DRAWING = {
  width: PLAN.width,
  height: PLAN.height,
  outline: TOWER.map(toPlan),
  corridor: rect(-12, -1.5, 12, 0.5).map(toPlan),
  slots: typicalSlots,
} as const;
