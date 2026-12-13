/**
 * The REEF collection as staged in the 3D experience.
 *
 * Facts (district, completion, residence count) come from REEF_REFERENCES, the
 * developer's project pages as checked on 8 November 2026. Models are the
 * owner-approved release reconstructions (REEF_RELEASE_MODELS). Level bands were
 * measured on those GLBs (slab heights; docs/reef-3d-experience.md, "Levels")
 * and are the reconstruction's levels, not a developer level schedule.
 *
 * The arrangement is staging: five towers from four Dubai districts placed on
 * one podium so they can be compared. It is not their location, orientation or
 * surroundings, and every screen that shows it says so.
 */
import { REEF_REFERENCES } from "../reef-reference-data.ts";
import { REEF_RELEASE_MODELS } from "../reef-release-models.ts";
import { PUBLIC_MODEL_ORIGIN } from "../viewer/media-origin.ts";
import type { TowerLevels, TowerSpec } from "./types.ts";

export const COLLECTION_NOTICE =
  "Collection view: the five REEF towers stand in four different Dubai districts. They are shown together here for comparison — not in their real locations, orientation or surroundings.";

export const EXTERIOR_PROVENANCE =
  "Exteriors are Aarvasa reconstructions from developer references — approximate, not surveyed, not official developer models.";

export const RESIDENCE_LABEL = "Illustrative show residence — not a real REEF unit";

export const RESIDENCE_NOTICE =
  "The interior is a generated two-bedroom sample. REEF has not supplied floor plans or a unit schedule, so no real unit, layout, size or price is shown.";

export const SCENERY_NOTICE = "City, river, podium and the view from the windows are generated scenery.";

/** Arc the towers stand on (scene metres): centre z, radius, and each tower's angle. */
const ARC = { cz: 210, radius: 259 };

type Staged = { slug: string; label: string; angleDeg: number; levels: TowerLevels };

/** Measured slab bands of each release GLB (model units, glTF y). */
const STAGED: Staged[] = [
  { slug: "reef-1000-dlrc", label: "REEF 1000", angleDeg: -52, levels: { groundY: -1.643, residentialBaseY: -1.03, levelStep: 0.328, levels: 6 } },
  { slug: "reef-998-dlrc", label: "REEF 998", angleDeg: -26, levels: { groundY: -4.425, residentialBaseY: -2.78, levelStep: 0.32, levels: 20 } },
  { slug: "reef-996-dubai-production-city", label: "REEF 996", angleDeg: 0, levels: { groundY: -4.397, residentialBaseY: -2.66, levelStep: 0.32, levels: 20 } },
  { slug: "reef-997-dubai-islands", label: "REEF 997", angleDeg: 26, levels: { groundY: -2.265, residentialBaseY: -0.96, levelStep: 0.329, levels: 8 } },
  { slug: "reef-999-al-furjan", label: "REEF 999", angleDeg: 52, levels: { groundY: -2.477, residentialBaseY: -1.76, levelStep: 0.3275, levels: 12 } },
];

export function modelUrlFor(slug: string, origin: string = PUBLIC_MODEL_ORIGIN): string {
  const media = REEF_RELEASE_MODELS[slug];
  if (!media) throw new Error(`No release model for ${slug}`);
  return `${origin}/${media.storageKey}/${media.entryFile}`;
}

export function reefTowers(origin: string = PUBLIC_MODEL_ORIGIN): TowerSpec[] {
  return STAGED.map((s) => {
    const ref = REEF_REFERENCES.find((r) => r.slug === s.slug);
    if (!ref) throw new Error(`No developer reference for ${s.slug}`);
    const a = (s.angleDeg * Math.PI) / 180;
    return {
      id: s.slug,
      label: s.label,
      district: ref.location,
      completion: ref.completion,
      residences: ref.residences,
      modelUrl: modelUrlFor(s.slug, origin),
      provenance: EXTERIOR_PROVENANCE,
      levels: s.levels,
      placement: {
        x: Math.round(Math.sin(a) * ARC.radius * 10) / 10,
        z: Math.round((ARC.cz - Math.cos(a) * ARC.radius) * 10) / 10,
        yawDeg: -s.angleDeg,
      },
    };
  });
}

/** Headline figures for the hero panel, all from the developer references. */
export function collectionStats(towers: readonly TowerSpec[]) {
  const residences = towers.every((t) => t.residences !== null)
    ? towers.reduce((n, t) => n + (t.residences ?? 0), 0)
    : null;
  const districts = new Set(towers.map((t) => t.district)).size;
  const order = (c: string) => {
    const m = /^Q([1-4]) (\d{4})$/.exec(c);
    return m ? Number(m[2]) * 4 + Number(m[1]) : Number.NaN;
  };
  const completions = towers.map((t) => t.completion).filter((c): c is string => !!c && !Number.isNaN(order(c)));
  completions.sort((x, y) => order(x) - order(y));
  const years = completions.length ? [completions[0].slice(-4), completions[completions.length - 1].slice(-4)] : [];
  return {
    towers: towers.length,
    residences,
    districts,
    completion: years.length ? (years[0] === years[1] ? years[0] : `${years[0]}–${years[1]}`) : null,
  };
}
