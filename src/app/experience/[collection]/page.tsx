import type { Metadata } from "next";
import { REEF_REFERENCES } from "@/lib/reef-reference-data";
import { reefExperienceEnabled, residenceBase } from "@/lib/experience/flag";
import {
  COLLECTION_NOTICE,
  EXTERIOR_PROVENANCE,
  RESIDENCE_LABEL,
  RESIDENCE_NOTICE,
  SCENERY_NOTICE,
  collectionStats,
  reefTowers,
} from "@/lib/experience/reef-scene";
import { ReefExperienceClient } from "@/components/experience/reef-experience-client";
import { auth } from "@/auth";
import { redirect } from "next/navigation";

/**
 * /experience/reef — the REEF collection in 3D: towers at night, floor picking,
 * a flight into a level and a walkable, labelled illustrative show residence.
 *
 * Not public. Like /labs, production exclusion happens at the routing layer: no
 * params are generated unless the build opted in (lib/experience/flag.ts), and
 * dynamicParams = false turns everything else into a real 404.
 */
const COLLECTIONS = reefExperienceEnabled() ? ["reef"] : [];

export const dynamicParams = false;

export function generateStaticParams() {
  return COLLECTIONS.map((collection) => ({ collection }));
}

export const metadata: Metadata = {
  title: "The REEF Collection in 3D | Aarvasa",
  description: "Explore the five REEF towers in 3D and walk through an illustrative show residence.",
  robots: { index: false, follow: false, nocache: true },
};

export default async function ReefExperiencePage() {
  const session = await auth();
  if (!session?.user?.id) redirect(`/login?callbackUrl=${encodeURIComponent("/experience/reef")}`);
  const towers = reefTowers();
  const amenities = Object.fromEntries(REEF_REFERENCES.map((r) => [r.slug, r.amenities]));
  const base = residenceBase();
  return (
    <ReefExperienceClient
      towers={towers}
      stats={collectionStats(towers)}
      amenities={amenities}
      copy={{
        collectionNotice: COLLECTION_NOTICE,
        provenance: EXTERIOR_PROVENANCE,
        residenceLabel: RESIDENCE_LABEL,
        residenceNotice: RESIDENCE_NOTICE,
        sceneryNotice: SCENERY_NOTICE,
      }}
      residence={{ metaUrl: `${base ?? "/missing"}/residence.json`, glbBase: base ?? "/missing" }}
    />
  );
}
