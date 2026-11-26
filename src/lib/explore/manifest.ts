import type { ProjectTourScene } from "../project-types";
import type { ViewerMaterialLook } from "../viewer/types";

/**
 * Building → Floor → Unit → 360° tour: the data contract.
 *
 * One manifest describes one building model. It is hand-authored from sources
 * somebody can re-check, never inferred from marketing imagery, and every group
 * of facts in it carries its own evidence record. What a visitor is shown is
 * decided from that evidence in src/lib/explore/resolve.ts, on the server:
 *
 * - a floor is pickable only where its vertical band is stated;
 * - a floor plan appears only where the drawing may be published;
 * - a unit appears only where its floor and its place on the plan are mapped,
 *   and its areas and prices come from the project's own data layer
 *   (`Project.unitTypes`), never from this file;
 * - a tour appears only where its panoramas passed publication gating.
 *
 * Pure data and types: no React, no PlayCanvas, no database.
 */

/** Floor, plan, slot, unit, tour and room ids: short, lowercase, URL- and DOM-safe. */
export const EXPLORE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;

export const EXPLORE_LIMITS = {
  maxFloors: 120,
  maxFootprintsPerFloor: 8,
  maxFootprintPoints: 256,
  maxPlans: 60,
  maxSlotsPerPlan: 200,
  maxUnits: 4000,
  maxTours: 400,
  maxLabelLength: 80,
  maxNoteLength: 280,
} as const;

/**
 * How well a group of facts is established.
 *
 * "verified": taken from a source that states it (a developer drawing with
 * levels, a survey, as-built documents) and re-checkable from `source`.
 * "estimated": a reconstruction's working assumption — good enough to build a
 * massing model, not good enough to tell a buyer which floor is which.
 * "unresolved": the sources disagree or are missing.
 * "synthetic": invented for a development fixture; depicts no real building.
 */
export type EvidenceStatus = "verified" | "estimated" | "unresolved" | "synthetic";

export type Evidence = {
  status: EvidenceStatus;
  /** Where the facts came from, precise enough to find again. */
  source: string;
  note?: string;
};

/** One evidence record per group of facts, so a manifest can be part-verified. */
export type ExploreEvidence = {
  /** How many levels there are and what each is (ground, podium, residential, roof). */
  levels: Evidence;
  /** The height of each level above the model's base. */
  elevations: Evidence;
  /** The floor plan drawings, including the right to publish them. */
  plans: Evidence;
  /** Which unit is on which floor, and where on the plan. */
  unitMapping: Evidence;
  /** The 360° captures, including the right to publish them. */
  tours: Evidence;
};

/** A point on the ground plane of the building frame, in metres: [x, z]. */
export type XZ = readonly [number, number];

/**
 * The building frame: metres, Y up, with the ground at y = 0. `metresPerUnit`
 * and `originM` say how that frame maps onto the model file, which is usually
 * scaled and recentred on export:
 *
 *   model = (metres − originM) / metresPerUnit
 *
 * Stated, never measured off a rendering: both numbers come from the script or
 * tool that wrote the model.
 */
export type ExploreFrame = {
  metresPerUnit: number;
  originM: readonly [number, number, number];
};

/**
 * The volume one floor occupies: one or more footprints (a floor of a
 * two-tower building has two) between two heights. Heights are per floor, so
 * a tall lobby and a standard floor are never forced into equal bands.
 */
export type FloorBand = {
  footprints: readonly (readonly XZ[])[];
  baseM: number;
  topM: number;
};

export type ExploreFloorKind = "ground" | "podium" | "residential" | "amenity" | "mechanical" | "roof";

export type ExploreFloor = {
  id: string;
  /** "Level 3", "Podium 1". */
  label: string;
  /** For the compact floor rail: "3", "P1", "G". */
  shortLabel: string;
  kind: ExploreFloorKind;
  /**
   * Null where the floor's extent has not been established. The floor is still
   * listed, but cannot be pointed at on the model.
   */
  band: FloorBand | null;
  /**
   * False for levels a visitor cannot explore (plant, roof). Where it has a
   * band, a non-selectable floor still hides the floors behind it from the
   * pointer, exactly as the building hides them from the eye.
   */
  selectable: boolean;
  /** The plan drawing this floor uses. Typical floors share one. */
  planId?: string;
  note?: string;
};

/** Where a plan image comes from. A fixture image never reaches production. */
export type ExplorePlanImage =
  /** A reviewed file shipped with the site, e.g. "/images/<project>/plans/level-2.webp". */
  | { source: "site"; path: string }
  /** A generated development image under /labs. */
  | { source: "fixture"; path: string };

export type ExplorePlan = {
  id: string;
  label: string;
  /** The plan's own coordinate space; slot polygons and tour positions use it. */
  width: number;
  height: number;
  /** Null draws the slot polygons alone, with no drawing behind them. */
  image: ExplorePlanImage | null;
  alt: string;
  /**
   * The drawing's stated scale, or null where the sheet carries none. Never
   * back-calculated from a unit area.
   */
  metresPerUnit: number | null;
  /**
   * Degrees clockwise from plan-up to the building frame's −Z axis, or null
   * where the sheet has no north point or key plan to establish it.
   */
  rotationDeg: number | null;
  /** A place on the plan a unit can occupy. Typical floors reuse the same slots. */
  slots: readonly { id: string; polygon: readonly (readonly [number, number])[] }[];
};

export type ExploreUnit = {
  id: string;
  /** The unit number as the developer writes it, e.g. "A 204". */
  label: string;
  floorId: string;
  /** Its place on the floor's plan. */
  slotId: string;
  /**
   * `Project.unitTypes[].type`. The only route to areas and prices: this file
   * holds none, so it cannot drift from the inventory the page already shows.
   */
  unitType: string;
  tourId?: string;
  dollhouseId?: string;
};

export type ExploreTourScene = ProjectTourScene & {
  /** Where this room's camera stood, in its floor plan's coordinates. */
  planPosition?: { x: number; y: number };
  /**
   * The panorama yaw that faces plan-up. With it, every hotspot's direction can
   * be checked against the plan (src/lib/explore/tour-validation.ts); a capture
   * stitched with north at the image centre and a plan drawn north-up is 0.
   */
  planYawDeg?: number;
};

export type ExploreTour = {
  id: string;
  label: string;
  startSceneId: string;
  scenes: ExploreTourScene[];
};

/**
 * A measured apartment shell for the dollhouse view: room outlines in metres
 * and one ceiling height. Architectural facts only — furniture and finishes are
 * never part of this, so nothing illustrative can be mistaken for a dimension.
 */
export type ExploreDollhouse = {
  id: string;
  evidence: Evidence;
  ceilingHeightM: number;
  rooms: readonly { id: string; name: string; polygonM: readonly XZ[] }[];
  /**
   * A furnished 3D model of the apartment, in the same building metres as
   * `rooms` (so a room can be pointed at on it). "site" is a reviewed model
   * shipped with the site; "fixture" a generated development model, fixture
   * manifests only. Absent: the outline-only dollhouse is drawn instead.
   */
  model?: { source: "site" | "fixture"; path: string };
};

export type BuildingExploreManifest = {
  /** Optional staged rollout of unit views. Evidence and per-unit bindings still apply. */
  unitViews?: readonly ("apartment" | "tour")[];
  /** `Project.slug`. */
  projectId: string;
  /** `ProjectImmersiveMedia.mediaId` of the model the bands were authored against. */
  modelId: string;
  label: string;
  /**
   * "fixture": a synthetic development building, labs only.
   * "draft": a real project whose facts are not all established; labs only.
   * "approved": reviewed for the public project page.
   */
  review: "fixture" | "draft" | "approved";
  frame: ExploreFrame;
  evidence: ExploreEvidence;
  /** Lowest first. */
  floors: readonly ExploreFloor[];
  plans: readonly ExplorePlan[];
  units: readonly ExploreUnit[];
  tours: readonly ExploreTour[];
  dollhouses: readonly ExploreDollhouse[];
  /**
   * Google's 3D scene at this building. Its camera and its click events report
   * heights in a datum of their own, while the model and the floor outlines
   * stand relative to the ground; `groundAltitudeM` is the ground at the anchor
   * in the camera's datum. Without it, a click on the model in the map cannot
   * be matched to a floor, and the floor buttons are offered instead.
   */
  mapScene?: { groundAltitudeM: number; source: string };
  /**
   * Rendering looks for the model's own materials, applied at runtime in the
   * explorer: the file is unchanged. Each must be supported by the references
   * named in `source` — a look may change how a surface reads (clear rather
   * than solid glass), never what is there.
   */
  presentation?: { materials: readonly ViewerMaterialLook[]; source: string };
  /** What is still missing, in plain words, for whoever picks this up next. */
  unresolved?: readonly string[];
};
