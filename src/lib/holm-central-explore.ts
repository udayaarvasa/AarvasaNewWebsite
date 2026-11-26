import type { BuildingExploreManifest, XZ } from "./explore/manifest.ts";

/**
 * HOLM Central: floors, as far as the sources go. A DRAFT.
 *
 * This file exists so the gap between "we have a model" and "a buyer can pick
 * a floor" is written down next to the data rather than carried in someone's
 * head. The gate (src/lib/explore/resolve.ts) refuses a draft on the project
 * page in every build; it can be opened in the development lab only, where it
 * is labelled as a draft.
 *
 * What the developer's documents establish:
 * - the level structure, "G + 2 PODIUMS + 8 RESIDENTIAL FLOORS + ROOF"
 *   (HOLM Central factsheet, assets.holm.ae, read 16 November 2026).
 *
 * What they do not:
 * - any level, section or storey height. The bands below are the working
 *   assumptions of Aarvasa's exterior study (tools/holm-central-massing.py:
 *   podium deck at 10.3 m, 3.2 m floor to floor) and fit that model exactly,
 *   which is why they are usable to test with and not to publish;
 * - floor plans cleared for publication, with a scale and orientation;
 * - a per-unit schedule;
 * - which podium level is which. The study models ground and both podium
 *   levels as one volume.
 *
 * Nothing here is derived from the unreleased gallery, plan or film files, and
 * no plan image is referenced: publication rights for HOLM's material are not
 * recorded in docs/media-rights.md.
 */

/** Tower outlines of the exterior study model, 0.9 m outside its slab edges so the band clears them. Building metres. */
const TOWER_A: readonly XZ[] = [
  [-57.14, -24.37], [-50.36, -24.37], [-50.36, -31.37], [-7.27, -31.37], [-7.27, -6.82], [-17.59, -6.82],
  [-17.59, -8.29], [-33.94, -8.29], [-33.94, 8.97], [-25.59, 8.96], [-25.36, 16.42], [-21.29, 16.43],
  [-21.16, 26.12], [-23.42, 27.25], [-23.55, 31.37], [-52.01, 31.5], [-53.59, 28.11], [-57.14, 27.98],
];
/** Tower B mirrors tower A about x = 0, as the study builds it. */
const TOWER_B: readonly XZ[] = TOWER_A.map(([x, z]) => [-x, z] as const).reverse();

const PODIUM: readonly XZ[] = [
  [-57.3, -32.3],
  [57.3, -32.3],
  [58.3, 30.3],
  [-58.3, 30.3],
];

/** The study's own constants (tools/holm-central-massing.py). Assumptions, not measurements. */
const DECK_M = 10.3;
const FLOOR_TO_FLOOR_M = 3.2;
const RESIDENTIAL_FLOORS = 8;
const MODEL_TOP_M = 37.76;

const ordinal = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;

export const HOLM_CENTRAL_EXPLORE: BuildingExploreManifest = {
  projectId: "holm-central-jumeirah-garden-city",
  modelId: "9c141ec528cce20366f05e2d",
  label: "HOLM Central floors (draft)",
  review: "draft",
  // massing_glb.export: scale 0.1, centred on the model's bounds.
  frame: { metresPerUnit: 10, originM: [0, 18.88, -0.4073] },
  evidence: {
    levels: {
      status: "verified",
      source: "HOLM Central factsheet (developer PDF): “G + 2 PODIUMS + 8 RESIDENTIAL FLOORS + ROOF”.",
    },
    elevations: {
      status: "estimated",
      source: "tools/holm-central-massing.py: DECK_Y 10.3 m and FLOOR_HEIGHT 3.2 m are modelling assumptions.",
      note: "The developer publishes no levels, sections or storey heights.",
    },
    plans: {
      status: "unresolved",
      source: "Developer floor plans (not cleared for publication).",
      note: "Publication rights are not recorded in docs/media-rights.md.",
    },
    unitMapping: {
      status: "unresolved",
      source: "A per-unit schedule from the developer.",
      note: "No per-unit inventory is held.",
    },
    tours: {
      status: "unresolved",
      source: "Developer project page gallery.",
      note: "The developer's interiors are still renders. No 360° capture of any HOLM Central home exists.",
    },
  },
  floors: [
    {
      id: "podium",
      label: "Ground and podium levels",
      shortLabel: "G–P2",
      kind: "podium",
      selectable: false,
      band: { footprints: [PODIUM], baseM: 0, topM: DECK_M },
      note: "Ground floor and two podium levels. The exterior study models them as one volume.",
    },
    ...Array.from({ length: RESIDENTIAL_FLOORS }, (_, index) => {
      const level = index + 1;
      return {
        id: `level-${level}`,
        label: `${ordinal(level)} floor`,
        shortLabel: String(level),
        kind: "residential" as const,
        selectable: true,
        band: { footprints: [TOWER_A, TOWER_B], baseM: DECK_M + index * FLOOR_TO_FLOOR_M, topM: DECK_M + level * FLOOR_TO_FLOOR_M },
      };
    }),
    {
      id: "roof",
      label: "Roof",
      shortLabel: "R",
      kind: "roof",
      selectable: false,
      band: { footprints: [TOWER_A, TOWER_B], baseM: DECK_M + RESIDENTIAL_FLOORS * FLOOR_TO_FLOOR_M, topM: MODEL_TOP_M },
    },
  ],
  plans: [],
  units: [],
  tours: [],
  dollhouses: [],
  presentation: {
    materials: [
      // Balcony guards are clear glass in every developer render; the study draws them as a solid tinted band.
      { material: "balustrade", opacity: 0.32, roughness: 0.06, metalness: 0 },
      // Glazing is dark and mirror-smooth in the renders; the study's 0.37 roughness reads as painted panels.
      { material: "glass", roughness: 0.06, metalness: 0.45 },
    ],
    source:
      "HOLM Central exterior renders (developer project page, read 16 November 2026): clear glass balustrades and dark reflective glazing on every elevation. Runtime looks only; the model file and its geometry are unchanged.",
  },
  mapScene: {
    groundAltitudeM: 3.6,
    source:
      "Measured 18 November 2026 on the live Google 3D scene (camera 190 m, tilt 82°, heading 212°). Projecting the 5th floor's ground-relative outline through Google's reported camera put the offset at about 4.2 m; clicks either side of the 1st/2nd and 6th/7th floor boundaries, checked against Google's own outlines, refined it to 3.6 m, ±0.5 m (a sixth of a storey).",
  },
  unresolved: [
    "Floor levels: a section or level schedule from HOLM, or a survey, giving each floor's height above ground.",
    "Podium: which of the ground and two podium levels is at which height, and what each contains.",
    "Floor plans: written clearance to publish them, with their scale and orientation.",
    "Units: a per-unit schedule (number, floor, type, net area) that reconciles with the factsheet totals.",
    "Tours: 360° captures of a show apartment, or approved interior geometry to render them from, with publication rights.",
  ],
};
