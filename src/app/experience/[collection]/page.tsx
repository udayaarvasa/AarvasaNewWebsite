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
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";

/**
 * /experience/reef — the REEF collection in 3D: towers at night, floor picking,
 * a flight into a level and a walkable, labelled illustrative show residence.
 *
 * Not public. The only collection is "reef" (dynamicParams = false makes every
 * other path a real 404), and the page itself is gated at request time:
 * production serves it only while the task runs with AARVASA_REEF_EXPERIENCE=1
 * (lib/experience/flag.ts), so enabling or withdrawing it is a task-definition
 * change, not a rebuild. Signed-out visitors are sent to sign in first.
 */
const COLLECTIONS = ["reef"];

export const dynamicParams = false;

export function generateStaticParams() {
  return COLLECTIONS.map((collection) => ({ collection }));
}

export const metadata: Metadata = {
  title: "The REEF Collection in 3D | Aarvasa",
  description: "Explore the five REEF towers in 3D and walk through an illustrative show residence.",
  robots: { index: false, follow: false, nocache: true },
};

export default async function ReefExperiencePage({ params }: { params: Promise<{ collection: string }> }) {
  // Render per request so the flag is read from the running task, not the build.
  await connection();
  // A request-time render does not enforce dynamicParams, so check the slug here.
  const { collection } = await params;
  if (!COLLECTIONS.includes(collection)) notFound();
  if (!reefExperienceEnabled()) notFound();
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
