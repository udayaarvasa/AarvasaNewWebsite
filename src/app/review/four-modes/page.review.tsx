import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { ExploreArea } from "@/components/property/explore-area";
import { ExploreBoard } from "@/app/projects/[slug]/explore-board";
import { FIXTURE_MANIFEST, FIXTURE_MODEL_URL, FIXTURE_PROJECT } from "@/lib/explore/fixtures";
import type { BuildingExploreManifest } from "@/lib/explore/manifest";
import { resolveExplore } from "@/lib/explore/resolve";
import { reviewAssetUrl } from "@/lib/explore/review-assets";
import { TEST_TOWER_PRESENTATION, TEST_TOWER_SITE } from "@/lib/explore/test-tower-site";
import { exploreAreaMode } from "@/lib/maps/google-3d";

/**
 * Staging-only review of the complete four-mode experience on the synthetic
 * TEST-TOWER: surroundings, building, apartment and 360° tour.
 *
 * Three gates, each sufficient on its own to keep this out of production:
 * 1. This file is named page.review.tsx. next.config.ts adds "review.tsx" to
 *    pageExtensions only when AARVASA_REVIEW_DEMO=staging and an exact
 *    AARVASA_REVIEW_HOST are set at build time, so every other build has no
 *    such route at all (test/review-route.test.ts checks a real build).
 * 2. The request must arrive on exactly that host.
 * 3. Its assets exist only in that build: tools/review-assets/fetch.mjs
 *    downloads and hash-checks them into public/review-assets/ during a review
 *    build, from a private bucket. The staging branch is behind basic auth.
 *
 * Only the synthetic fixture manifest can be resolved on the "review" surface;
 * no project, draft or developer media is reachable from here.
 */
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Synthetic four-mode review | Aarvasa",
  robots: { index: false, follow: false, nocache: true },
};

export default async function FourModeReviewPage() {
  const host = process.env.AARVASA_REVIEW_HOST;
  if (process.env.AARVASA_REVIEW_DEMO !== "staging" || !host) notFound();
  const requested = ((await headers()).get("host") ?? "").toLowerCase().replace(/:\d+$/, "");
  if (requested !== host) notFound();

  const towerUrl = reviewAssetUrl(FIXTURE_MODEL_URL);
  const manifest: BuildingExploreManifest = { ...FIXTURE_MANIFEST, mapScene: TEST_TOWER_SITE.mapScene, presentation: TEST_TOWER_PRESENTATION };
  const { experience } = resolveExplore(manifest, FIXTURE_PROJECT, { surface: "review", reviewAssets: reviewAssetUrl });
  if (!towerUrl || !experience) notFound();

  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY ?? null;
  const area = exploreAreaMode({ coordinates: TEST_TOWER_SITE.anchor, apiKey });
  // The tower is centred on its bounds at 1:10, so its base is originM[1] below its origin.
  const overlay = { url: towerUrl, baseOffsetMetres: FIXTURE_MANIFEST.frame.originM[1], headingDegrees: TEST_TOWER_SITE.headingDeg, openingRangeM: 150 };
  const model = { label: "TEST-TOWER, a synthetic building", source: { kind: "model" as const, url: towerUrl, initialView: { yawDeg: 35, pitchDeg: 18, distanceFactor: 2.4 } } };

  return (
    <div data-review-demo className="mx-auto max-w-6xl px-4 pb-24 pt-28 sm:px-6 lg:px-8">
      <p role="note" className="rounded-2xl border border-[var(--action)] bg-muted px-4 py-3 text-sm font-semibold text-foreground">
        Synthetic demonstration · not a real building, home or plot. TEST-TOWER, its floors, apartment T 101 and every 360° room are generated for review only.
      </p>
      <h1 className="heading-serif mt-6 text-3xl text-foreground sm:text-4xl">Four-mode review</h1>
      <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
        Surroundings, building, apartment and 360° tour, as a project with a released floor manifest would show them. The tower stands on an arbitrary test site in Google&rsquo;s 3D scene; nothing is planned or built there.
      </p>
      <div className="mt-6">
        <ExploreBoard
          projectName="TEST-TOWER"
          projectSlug={experience.projectId}
          floors={{ experience, model, placement: area.kind === "unavailable" ? null : { anchor: TEST_TOWER_SITE.anchor, headingDeg: TEST_TOWER_SITE.headingDeg } }}
          surroundings={
            <ExploreArea
              name="TEST-TOWER"
              location="Arbitrary test site"
              coordinates={area.kind === "unavailable" ? null : area.center}
              apiKey={apiKey}
              approximate
              locationNote="Synthetic test building on an arbitrary site, for review only. Nothing is planned or built here."
              modelOverlay={overlay}
              modelOverlayText={{ label: "TEST-TOWER, synthetic", note: "Generated test building · arbitrary site · not a real project" }}
            />
          }
          model={<p className="px-6 py-16 text-center text-sm text-muted-foreground">The model-only viewer stands here on a project page.</p>}
        />
      </div>
    </div>
  );
}
