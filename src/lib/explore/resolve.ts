import type { CurrencyCode } from "../currency";
import type { ProjectUnitType } from "../project-types";
import { isPanoramaFixture, panoramaFixtureAlt, panoramaFixtureUrl } from "../viewer/panorama-fixtures.ts";
import type { PublishedPanorama } from "../viewer/published-panoramas";
import { DEFAULT_PANORAMA_VIEW, sanitizeTour, type PanoramaTour } from "../viewer/tour.ts";
import type { ViewerFloorLayer, ViewerMaterialLook } from "../viewer/types";
import { floorVolumes, signedArea } from "./floor-geometry.ts";
import {
  EXPLORE_ID_PATTERN,
  EXPLORE_LIMITS,
  type BuildingExploreManifest,
  type Evidence,
  type ExploreFloorKind,
  type ExploreFrame,
  type ExploreTour,
  type FloorBand,
  type XZ,
} from "./manifest.ts";

/**
 * Turns a building's manifest into what a visitor may actually be shown.
 *
 * This is the gate. It runs on the server, and everything the explorer renders
 * comes out of it — the components never read a manifest. The rules:
 *
 * - "fixture" and "draft" manifests exist for the development lab. Neither is
 *   ever returned for a project page, and neither survives a production build.
 * - An "approved" manifest still needs its level structure AND its floor
 *   heights verified before any floor can be selected. A reconstruction's
 *   estimated storey height is a modelling assumption, not a floor.
 * - Plans, unit mapping and tours are each gated on their own evidence, so a
 *   project can go live with floors only and gain the rest as it is cleared.
 *   What is missing is reported as a reason, shown as an unavailable state —
 *   never filled in.
 * - A unit's type must exist in the project's own inventory. Areas and prices
 *   are read from there and nowhere else.
 *
 * Never throws: a malformed part is dropped and named in `blockers`.
 */

export type ExploreSurface = "project" | "lab" | "review";

/**
 * Where the staging-only review route serves a fixture asset: the lab path
 * in, a hash-pinned static copy out (src/lib/explore/review-assets.ts), or
 * null for anything not staged. Used only on the "review" surface, which shows
 * the synthetic fixture manifest and nothing else.
 */
export type ReviewAssetMap = (labPath: string) => string | null;

/** The slice of a project the explorer binds to. */
export type ExploreProjectBinding = {
  slug: string;
  name: string;
  currency: CurrencyCode;
  /** `Project.immersive.mediaId`, or null when the project has no model. */
  modelId: string | null;
  unitTypes: readonly ProjectUnitType[];
};

export type ExperienceUnitType = {
  key: string;
  label: string;
  bedrooms: number;
  minSqft: number;
  maxSqft: number;
  fromPrice: number;
  toPrice: number;
  available: number | null;
};

export type ExperienceFloor = {
  id: string;
  label: string;
  shortLabel: string;
  kind: ExploreFloorKind;
  selectable: boolean;
  /** Has a band, so it can be pointed at on the model. */
  pickable: boolean;
  /** Building metres, kept for drawing the floor in the map scene. */
  band: FloorBand | null;
  planId: string | null;
  /** Why this floor has no plan to show, or null when it has one. */
  planUnavailable: string | null;
  unitIds: string[];
  note: string | null;
};

export type ExperiencePlan = {
  id: string;
  label: string;
  width: number;
  height: number;
  imageUrl: string | null;
  alt: string;
  metresPerUnit: number | null;
  rotationDeg: number | null;
  slots: { id: string; polygon: [number, number][] }[];
};

export type ExperienceTour = {
  id: string;
  tour: PanoramaTour;
  /** Camera positions on the floor plan, by scene id, for the tour's minimap. */
  positions: Record<string, { x: number; y: number }>;
};

export type ExperienceDollhouse = {
  id: string;
  synthetic: boolean;
  source: string;
  /** The furnished 3D model, when there is one this build may show. */
  modelUrl: string | null;
  ceilingHeightM: number;
  rooms: { id: string; name: string; polygonM: [number, number][] }[];
};

export type ExperienceUnit = {
  id: string;
  label: string;
  floorId: string;
  slotId: string;
  type: ExperienceUnitType;
  tour: ExperienceTour | null;
  tourUnavailable: string | null;
  dollhouse: ExperienceDollhouse | null;
};

export type ExploreExperience = {
  projectId: string;
  projectName: string;
  currency: CurrencyCode;
  modelId: string;
  label: string;
  kind: "fixture" | "draft" | "approved";
  /** Statements that must stay on screen beside the explorer. */
  notices: string[];
  /** How the floor heights were established, so a draft's estimates are never shown as measured. */
  elevations: "verified" | "estimated" | "synthetic";
  /** Google's ground height at the anchor in its camera datum, when measured (map-click picking). */
  mapGroundAltitudeM: number | null;
  /** Runtime material looks for the model (explorer only); empty when none are stated. */
  materialLooks: ViewerMaterialLook[];
  frame: ExploreFrame;
  floorLayer: ViewerFloorLayer;
  floors: ExperienceFloor[];
  plans: ExperiencePlan[];
  units: ExperienceUnit[];
};

export type ExploreResolution = { experience: ExploreExperience | null; blockers: string[] };

export const EXPLORE_NOTICES = {
  fixture: "Synthetic development fixture. This is not a real building, floor plan or home, and it is never shown outside the development lab.",
  draft: "Draft, not for publication. Level heights follow Aarvasa’s reconstruction and are not surveyed.",
} as const;

export const EXPLORE_UNAVAILABLE = {
  plan: "The floor plan for this level has not been published yet.",
  planRights: "Floor plans for this building are awaiting publication clearance.",
  units: "Homes on this level have not been mapped yet.",
  tour: "A 360° tour of this home is not available yet.",
  tourRights: "360° tours for this building are awaiting publication clearance.",
  floor: "This level cannot be explored.",
} as const;

/** A reviewed plan image shipped with the site. Never the gitignored /media staging directory. */
const SITE_PLAN_PATH = /^\/images\/[a-z0-9][a-z0-9/_-]*\.(?:webp|jpe?g|png|svg)$/;
const FIXTURE_PLAN_PATH = /^\/labs\/[a-z0-9][a-z0-9/_-]*\.(?:svg|png|jpe?g|webp)$/;
/** Apartment models: a reviewed file under /models/, or a generated development model under /labs/. */
const SITE_MODEL_PATH = /^\/models\/[a-z0-9][a-z0-9/_-]*\.glb$/;
const FIXTURE_MODEL_PATH = /^\/labs\/[a-z0-9][a-z0-9/_-]*\.glb$/;

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const validId = (v: unknown): v is string => typeof v === "string" && EXPLORE_ID_PATTERN.test(v);

function text(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  return t.length > 0 && t.length <= max ? t : null;
}

function polygon(points: unknown, max: number): [number, number][] | null {
  if (!Array.isArray(points) || points.length < 3 || points.length > max) return null;
  const out: [number, number][] = [];
  for (const p of points) {
    if (!Array.isArray(p) || p.length !== 2 || !finite(p[0]) || !finite(p[1])) return null;
    out.push([p[0], p[1]]);
  }
  return Math.abs(signedArea(out)) > 1e-9 ? out : null;
}

/** Why a band cannot be used, or null. */
function bandProblem(band: FloorBand): string | null {
  if (!finite(band.baseM) || !finite(band.topM) || band.topM <= band.baseM) return "top is not above base";
  if (!Array.isArray(band.footprints) || band.footprints.length === 0 || band.footprints.length > EXPLORE_LIMITS.maxFootprintsPerFloor) return "footprint count";
  for (const ring of band.footprints) if (!polygon(ring, EXPLORE_LIMITS.maxFootprintPoints)) return "footprint is not a polygon";
  return null;
}

export function resolveExplore(
  manifest: BuildingExploreManifest,
  project: ExploreProjectBinding,
  {
    surface,
    nodeEnv = process.env.NODE_ENV,
    published = new Map(),
    cdnOrigin = null,
    reviewAssets,
  }: {
    surface: ExploreSurface;
    /** The staged copies of the fixture assets; required by, and only read on, the "review" surface. */
    reviewAssets?: ReviewAssetMap;
    nodeEnv?: string;
    /** PUBLISHED panoramas of this project, by MediaAsset id. */
    published?: ReadonlyMap<string, PublishedPanorama>;
    cdnOrigin?: string | null;
  },
): ExploreResolution {
  const blocked = (reason: string): ExploreResolution => ({ experience: null, blockers: [reason] });
  const production = nodeEnv === "production";
  const { review } = manifest;

  if (review !== "approved" && review !== "draft" && review !== "fixture") return blocked("unknown review state");
  if (surface === "review") {
    /* The staging review route: the synthetic fixture only, served from its
       staged, hash-pinned copies. Never a draft or a real project's manifest. */
    if (review !== "fixture") return blocked(`a ${review} manifest is never shown on the review surface`);
    if (!reviewAssets) return blocked("the review surface needs the staged synthetic assets");
  } else if (review !== "approved") {
    if (production) return blocked(`a ${review} manifest is never shown in a production build`);
    if (surface !== "lab") return blocked(`a ${review} manifest is shown in the development lab only`);
  }
  /** Set only on the review surface, for the fixture manifest. */
  const staged: ReviewAssetMap | null = surface === "review" && review === "fixture" && reviewAssets ? reviewAssets : null;
  if (manifest.projectId !== project.slug) return blocked("manifest belongs to a different project");
  if (!project.modelId || manifest.modelId !== project.modelId) return blocked("manifest was authored against a different model than the project shows");
  const { frame } = manifest;
  if (!finite(frame?.metresPerUnit) || frame.metresPerUnit <= 0 || !Array.isArray(frame.originM) || frame.originM.length !== 3 || !frame.originM.every(finite)) {
    return blocked("model frame is not stated");
  }

  /* Evidence. "established" is what a visitor may rely on. A draft may also
     work from a reconstruction's estimates — but a draft never left the lab. */
  const established = (e: Evidence | undefined) =>
    (e?.status === "verified" && typeof e.source === "string" && e.source.trim().length > 0) || (review === "fixture" && e?.status === "synthetic");
  const workable = (e: Evidence | undefined) => established(e) || (review === "draft" && e?.status === "estimated");
  const evidence = manifest.evidence;
  if (!workable(evidence?.levels)) return blocked(`level structure is ${evidence?.levels?.status ?? "missing"}, verified evidence with a source is required`);
  if (!workable(evidence?.elevations)) return blocked(`floor heights are ${evidence?.elevations?.status ?? "missing"}, verified evidence with a source is required`);

  const blockers: string[] = [];
  const label = text(manifest.label, EXPLORE_LIMITS.maxLabelLength) ?? `${project.name} floors`;

  /* ── Plans ── */
  const plansEstablished = established(evidence.plans);
  if (!plansEstablished && manifest.plans.length > 0) blockers.push(`floor plans are ${evidence.plans?.status ?? "missing"}: none are shown`);
  const plans: ExperiencePlan[] = [];
  for (const raw of plansEstablished ? manifest.plans.slice(0, EXPLORE_LIMITS.maxPlans) : []) {
    const where = `plan "${String(raw.id)}"`;
    const planLabel = text(raw.label, EXPLORE_LIMITS.maxLabelLength);
    const alt = text(raw.alt, EXPLORE_LIMITS.maxNoteLength);
    if (!validId(raw.id) || plans.some((p) => p.id === raw.id) || !planLabel || !alt) {
      blockers.push(`${where}: invalid id, duplicate, or missing label or alt text`);
      continue;
    }
    if (!finite(raw.width) || !finite(raw.height) || raw.width <= 0 || raw.height <= 0) {
      blockers.push(`${where}: no size`);
      continue;
    }
    let imageUrl: string | null = null;
    if (raw.image) {
      if (raw.image.source === "fixture") {
        if (review !== "fixture" || !FIXTURE_PLAN_PATH.test(raw.image.path)) {
          blockers.push(`${where}: a fixture image belongs to a fixture manifest only`);
          continue;
        }
        imageUrl = staged ? staged(raw.image.path) : raw.image.path;
        if (!imageUrl) {
          blockers.push(`${where}: not among the staged review assets`);
          continue;
        }
      } else if (raw.image.source === "site" && SITE_PLAN_PATH.test(raw.image.path)) {
        imageUrl = raw.image.path;
      } else {
        blockers.push(`${where}: image path is not a reviewed site image`);
        continue;
      }
    }
    const slots: ExperiencePlan["slots"] = [];
    for (const slot of raw.slots.slice(0, EXPLORE_LIMITS.maxSlotsPerPlan)) {
      const shape = polygon(slot.polygon, EXPLORE_LIMITS.maxFootprintPoints);
      if (!validId(slot.id) || slots.some((s) => s.id === slot.id) || !shape) blockers.push(`${where}: slot "${String(slot.id)}" is invalid`);
      else slots.push({ id: slot.id, polygon: shape });
    }
    plans.push({
      id: raw.id,
      label: planLabel,
      width: raw.width,
      height: raw.height,
      imageUrl,
      alt,
      metresPerUnit: finite(raw.metresPerUnit) && raw.metresPerUnit > 0 ? raw.metresPerUnit : null,
      rotationDeg: finite(raw.rotationDeg) ? raw.rotationDeg : null,
      slots,
    });
  }

  /* ── Floors ── */
  const floors: ExperienceFloor[] = [];
  const cleanFloors: { id: string; band: FloorBand | null; selectable: boolean }[] = [];
  for (const raw of manifest.floors.slice(0, EXPLORE_LIMITS.maxFloors)) {
    const where = `floor "${String(raw.id)}"`;
    const floorLabel = text(raw.label, EXPLORE_LIMITS.maxLabelLength);
    const shortLabel = text(raw.shortLabel, 6);
    if (!validId(raw.id) || floors.some((f) => f.id === raw.id) || !floorLabel || !shortLabel) {
      blockers.push(`${where}: invalid id, duplicate, or missing label`);
      continue;
    }
    let band = raw.band;
    if (band) {
      const problem = bandProblem(band);
      if (problem) {
        blockers.push(`${where}: band dropped (${problem})`);
        band = null;
      }
    }
    const selectable = raw.selectable === true;
    const plan = raw.planId ? plans.find((p) => p.id === raw.planId) : undefined;
    const planUnavailable = !selectable
      ? EXPLORE_UNAVAILABLE.floor
      : plan
        ? null
        : !plansEstablished && evidence.plans?.status !== "unresolved" && manifest.plans.length > 0
          ? EXPLORE_UNAVAILABLE.planRights
          : EXPLORE_UNAVAILABLE.plan;
    floors.push({
      id: raw.id,
      label: floorLabel,
      shortLabel,
      kind: raw.kind,
      selectable,
      pickable: band !== null,
      band: band ? { baseM: band.baseM, topM: band.topM, footprints: band.footprints.map((ring) => ring.map(([x, z]) => [x, z] as XZ)) } : null,
      planId: plan?.id ?? null,
      planUnavailable,
      unitIds: [],
      note: raw.note ? text(raw.note, EXPLORE_LIMITS.maxNoteLength) : null,
    });
    cleanFloors.push({ id: raw.id, band, selectable });
  }
  if (!floors.some((f) => f.selectable)) return { experience: null, blockers: [...blockers, "no selectable floor"] };

  /* ── Tours ── */
  const toursEstablished = established(evidence.tours);
  const tours = new Map<string, ExperienceTour>();
  if (toursEstablished) {
    for (const raw of manifest.tours.slice(0, EXPLORE_LIMITS.maxTours)) {
      if (!validId(raw.id) || tours.has(raw.id)) {
        blockers.push(`tour "${String(raw.id)}": invalid or duplicate id`);
        continue;
      }
      const built = buildTour(raw, { review, production, published, cdnOrigin, staged });
      blockers.push(...built.problems.map((p) => `tour "${raw.id}": ${p}`));
      if (built.tour) tours.set(raw.id, built.tour);
    }
  } else if (manifest.tours.length > 0) {
    blockers.push(`360° tours are ${evidence.tours?.status ?? "missing"}: none are shown`);
  }

  /* ── Dollhouses ── */
  const dollhouses = new Map<string, ExperienceDollhouse>();
  for (const raw of manifest.dollhouses) {
    if (!validId(raw.id) || dollhouses.has(raw.id) || !established(raw.evidence)) {
      blockers.push(`dollhouse "${String(raw.id)}": not established, so it is not shown`);
      continue;
    }
    const rooms = raw.rooms.flatMap((room) => {
      const shape = polygon(room.polygonM, EXPLORE_LIMITS.maxFootprintPoints);
      const name = text(room.name, EXPLORE_LIMITS.maxLabelLength);
      return validId(room.id) && shape && name ? [{ id: room.id, name, polygonM: shape }] : [];
    });
    if (!finite(raw.ceilingHeightM) || raw.ceilingHeightM <= 0 || rooms.length === 0) {
      blockers.push(`dollhouse "${raw.id}": no ceiling height or rooms`);
      continue;
    }
    let modelUrl: string | null = null;
    if (raw.model) {
      if (raw.model.source === "fixture" && review === "fixture" && FIXTURE_MODEL_PATH.test(raw.model.path)) {
        modelUrl = staged ? staged(raw.model.path) : raw.model.path;
        if (!modelUrl) blockers.push(`dollhouse "${raw.id}": model is not among the staged review assets, so the outline view is used`);
      } else if (raw.model.source === "site" && SITE_MODEL_PATH.test(raw.model.path)) modelUrl = raw.model.path;
      else blockers.push(`dollhouse "${raw.id}": model path is not allowed, so the outline view is used`);
    }
    dollhouses.set(raw.id, { id: raw.id, synthetic: raw.evidence.status === "synthetic", source: raw.evidence.source, modelUrl, ceilingHeightM: raw.ceilingHeightM, rooms });
  }

  /* ── Units ── */
  const units: ExperienceUnit[] = [];
  const mappingEstablished = established(evidence.unitMapping);
  if (!mappingEstablished && manifest.units.length > 0) blockers.push(`unit mapping is ${evidence.unitMapping?.status ?? "missing"}: no units are shown`);
  for (const raw of mappingEstablished ? manifest.units.slice(0, EXPLORE_LIMITS.maxUnits) : []) {
    const where = `unit "${String(raw.id)}"`;
    const unitLabel = text(raw.label, EXPLORE_LIMITS.maxLabelLength);
    if (!validId(raw.id) || units.some((u) => u.id === raw.id) || !unitLabel) {
      blockers.push(`${where}: invalid or duplicate id, or no label`);
      continue;
    }
    const floor = floors.find((f) => f.id === raw.floorId);
    if (!floor || !floor.selectable) {
      blockers.push(`${where}: its floor is not an explorable floor`);
      continue;
    }
    const plan = plans.find((p) => p.id === floor.planId);
    if (!plan || !plan.slots.some((s) => s.id === raw.slotId)) {
      blockers.push(`${where}: no place on its floor's plan`);
      continue;
    }
    if (units.some((u) => u.floorId === floor.id && u.slotId === raw.slotId)) {
      blockers.push(`${where}: its place on the plan is already taken`);
      continue;
    }
    const type = project.unitTypes.find((t) => t.type === raw.unitType);
    if (!type) {
      blockers.push(`${where}: unit type "${String(raw.unitType)}" is not in the project's inventory`);
      continue;
    }
    const tour = raw.tourId && (manifest.unitViews?.includes("tour") ?? true) ? tours.get(raw.tourId) ?? null : null;
    units.push({
      id: raw.id,
      label: unitLabel,
      floorId: floor.id,
      slotId: raw.slotId,
      type: {
        key: type.type,
        label: type.label,
        bedrooms: type.bedrooms,
        minSqft: type.minSqft,
        maxSqft: type.maxSqft,
        fromPrice: type.fromPrice,
        toPrice: type.toPrice,
        available: type.available,
      },
      tour,
      tourUnavailable: tour ? null : !toursEstablished && manifest.tours.length > 0 ? EXPLORE_UNAVAILABLE.tourRights : EXPLORE_UNAVAILABLE.tour,
      dollhouse: raw.dollhouseId && (manifest.unitViews?.includes("apartment") ?? true) ? dollhouses.get(raw.dollhouseId) ?? null : null,
    });
    floor.unitIds.push(raw.id);
  }

  return {
    experience: {
      projectId: project.slug,
      projectName: project.name,
      currency: project.currency,
      modelId: manifest.modelId,
      label,
      kind: review,
      notices: review === "fixture" ? [EXPLORE_NOTICES.fixture] : review === "draft" ? [EXPLORE_NOTICES.draft] : [],
      elevations: evidence.elevations.status === "verified" ? "verified" : evidence.elevations.status === "synthetic" ? "synthetic" : "estimated",
      materialLooks: (manifest.presentation?.materials ?? []).flatMap((look) => {
        const unit = (v: unknown) => (finite(v) && v >= 0 && v <= 1 ? v : undefined);
        if (typeof look.material !== "string" || look.material.length === 0 || look.material.length > 64) return [];
        const clean: ViewerMaterialLook = { material: look.material };
        const opacity = unit(look.opacity);
        const roughness = unit(look.roughness);
        const metalness = unit(look.metalness);
        if (opacity !== undefined) clean.opacity = opacity;
        if (roughness !== undefined) clean.roughness = roughness;
        if (metalness !== undefined) clean.metalness = metalness;
        return [clean];
      }),
      mapGroundAltitudeM:
        finite(manifest.mapScene?.groundAltitudeM) && Math.abs(manifest.mapScene.groundAltitudeM) < 500 ? manifest.mapScene.groundAltitudeM : null,
      frame: { metresPerUnit: frame.metresPerUnit, originM: [frame.originM[0], frame.originM[1], frame.originM[2]] },
      floorLayer: { volumes: floorVolumes(frame, cleanFloors) },
      floors,
      plans,
      units,
    },
    blockers,
  };
}

/** One unit tour, through the same sanitiser and image rules as a project tour. */
function buildTour(
  raw: ExploreTour,
  ctx: { review: BuildingExploreManifest["review"]; production: boolean; published: ReadonlyMap<string, PublishedPanorama>; cdnOrigin: string | null; staged: ReviewAssetMap | null },
): { tour: ExperienceTour | null; problems: string[] } {
  const problems: string[] = [];
  const origin = ctx.production ? null : ctx.cdnOrigin;
  const scenes = raw.scenes.flatMap((scene) => {
    const image = scene.image;
    let url: string;
    let compactUrl: string | undefined;
    let alt: string | undefined = scene.alt;
    let assetView: object | null = null;
    if (image.source === "fixture") {
      // In a production build only the review surface's staged copies may stand in for the lab's generated images.
      if ((ctx.production && !ctx.staged) || ctx.review !== "fixture") {
        problems.push(`scene "${scene.id}": test panoramas belong to a fixture manifest in development only`);
        return [];
      }
      if (!isPanoramaFixture(image.fixture)) {
        problems.push(`scene "${scene.id}": unknown fixture`);
        return [];
      }
      const full = ctx.staged ? ctx.staged(panoramaFixtureUrl(image.fixture)) : panoramaFixtureUrl(image.fixture);
      if (!full) {
        problems.push(`scene "${scene.id}": not among the staged review assets`);
        return [];
      }
      url = full;
      compactUrl = (ctx.staged ? ctx.staged(panoramaFixtureUrl(image.fixture, true)) : panoramaFixtureUrl(image.fixture, true)) ?? undefined;
      alt ??= panoramaFixtureAlt(image.fixture);
    } else {
      const asset = ctx.published.get(image.mediaAssetId);
      if (!asset) {
        problems.push(`scene "${scene.id}": not a published panorama of this project`);
        return [];
      }
      if (!origin) {
        problems.push(`scene "${scene.id}": no media origin in this build`);
        return [];
      }
      url = `${origin}/${asset.entryKey}`;
      alt ??= asset.altText;
      assetView = asset.initialView;
    }
    return [
      {
        id: scene.id,
        title: scene.title,
        floor: scene.floor,
        imageUrl: url,
        ...(compactUrl ? { compactImageUrl: compactUrl } : {}),
        alt,
        initialView: { ...DEFAULT_PANORAMA_VIEW, ...assetView, ...scene.initialView },
        hotspots: scene.hotspots,
      },
    ];
  });

  const result = sanitizeTour(
    { label: raw.label, startSceneId: raw.startSceneId, placeholder: ctx.review === "fixture", scenes },
    origin ? [origin] : [],
  );
  problems.push(...result.problems);
  if (!result.tour) return { tour: null, problems };

  const positions: Record<string, { x: number; y: number }> = {};
  for (const scene of raw.scenes) {
    const p = scene.planPosition;
    if (p && finite(p.x) && finite(p.y) && result.tour.scenes.some((s) => s.id === scene.id)) positions[scene.id] = { x: p.x, y: p.y };
  }
  return { tour: { id: raw.id, tour: result.tour, positions }, problems };
}

/** The slice of a project the explorer needs. */
export function exploreBinding(project: {
  slug: string;
  name: string;
  currency: CurrencyCode;
  unitTypes: readonly ProjectUnitType[];
  immersive?: { mediaId: string };
}): ExploreProjectBinding {
  return { slug: project.slug, name: project.name, currency: project.currency, modelId: project.immersive?.mediaId ?? null, unitTypes: project.unitTypes };
}
