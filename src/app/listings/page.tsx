import { Suspense } from "react";
import { matchesProjectQuery } from "@/lib/project-filter";
import { PageHero } from "@/components/lux/page-hero";
import Link from "next/link";
import { ListingsGrid } from "@/components/property/listings-grid";
import { ProjectCards } from "@/components/property/project-cards";
import { resolveAreaStatus } from "@/lib/coming-soon";
import { PropertyGridSkeleton } from "@/components/property/property-skeleton";
import { CompareProvider } from "@/components/property/compare-store";
import { SectionHead, Wrap } from "@/components/av/primitives";
import { SectionIndex } from "@/components/av/graphics";
import { CinematicBanner } from "@/components/av/banner";
import { projectImageSrc } from "@/lib/project-types";
import { FunnelBeacon } from "@/components/analytics/funnel-beacon";
import { analyticsId } from "@/lib/analytics/funnel";
import { publishedProjects } from "@/lib/projects";

export const metadata = {
  title: "Properties | Aarvasa",
  alternates: { canonical: "/listings" },
  description:
    "Browse premium homes, plots and offices. Filter on specification, explore what has been captured in 3D and 360°, and compare a shortlist side by side." };

/** Filters that change WHICH results are asked for. `sortBy` only reorders the
 *  same set, so it does not count as a search intent. */
const RESULT_FILTERS = [
  "search",
  "city",
  "propertyType",
  "minPrice",
  "maxPrice",
  "bedrooms",
  "verified",
] as const;

/** The property-filter types (components/property/property-filters.tsx). */
const ANALYTICS_PROPERTY_TYPES = ["APARTMENT", "1BHK", "2BHK", "3BHK", "VILLA", "STUDIO", "PENTHOUSE", "PLOT", "OFFICE", "COMMERCIAL"];

type Query = Partial<Record<(typeof RESULT_FILTERS)[number] | "sortBy" | "page", string>>;

/**
 * DISCOVER.
 *
 * The previous hero carried "94% AI accuracy", "Live ROI modeling" and
 * "highest predicted capital appreciation and rental yield". None of those are
 * verifiable, and this system makes no yield claim, so they are gone rather
 * than restyled. What replaces them is the search itself.
 *
 * The page reads its own URL. That matters: it used to render a fixed
 * editorial lead and the full developer list regardless of the query, so
 * /listings?city=Mumbai put a Dubai project and two Bhopal projects above the
 * real Mumbai results, where they read as Mumbai matches. Under a filter,
 * search intent leads and promotional content stands down.
 */
export default async function ListingsPage({
  searchParams }: {
  searchParams: Promise<Query>;
}) {
  const q = await searchParams;
  const city = q.city?.trim() ?? "";
  const isFiltered = RESULT_FILTERS.some((k) => q[k]);

  // The lead is whichever published project actually has photography.
  const lead = publishedProjects().find((p) => p.images[0]) ?? null;
  /* Whether the Projects band has anything to show under this query. Rendering
     its heading and note above an empty grid read as "we have inventory here"
     when we have none. */
  const matchingProjects = publishedProjects().filter((p) => matchesProjectQuery(p, q));
  /* The amenity frame, so the listings lead, the card below it and the project
     page each open on a different picture. */
  const leadImage = lead?.imagery?.gallery[1] ?? null;
  const leadSrc = leadImage ? projectImageSrc(leadImage, "16x9") : (lead?.images[0] ?? null);
  const leadNote = leadImage?.origin === "render" ? "Developer render" : undefined;

  /* Unfiltered browse only. Under a query this sits above the results as an
     unrelated location, which is exactly the misreading being fixed. */
  const showEditorialLead = !isFiltered && lead && leadSrc;

  /* Search intent only: which filters, never the free-text query itself. City
     and type are reported only when they are values the platform offers, so a
     hand-typed URL cannot carry arbitrary text into analytics. */
  const bedrooms = q.bedrooms ? Number(q.bedrooms) : Number.NaN;
  const knownCity = publishedProjects().some((p) => p.city.toLowerCase() === city.toLowerCase());
  const knownType = ANALYTICS_PROPERTY_TYPES.includes(q.propertyType ?? "");
  return (
    <div className="pb-[var(--s-24)]">
      {isFiltered ? (
        <FunnelBeacon
          name="property_search"
          props={{
            surface: "listings",
            via: "filter",
            city: knownCity ? analyticsId(city) : undefined,
            category: knownType ? analyticsId(q.propertyType) : undefined,
            bedrooms: Number.isInteger(bedrooms) ? bedrooms : undefined,
            count: RESULT_FILTERS.filter((k) => q[k]).length,
          }}
        />
      ) : (
        <FunnelBeacon name="landing_visit" props={{ surface: "listings" }} />
      )}
      <PageHero
        eyebrow="Discover"
        title={city ? `Properties in *${city}*` : "Every address, *examined.*"}
        image="/images/reef-997/hero/reef-997-pool-deck-16x9.jpg"
        caption="REEF 997 · Developer render"
        size="compact"
        body={
          isFiltered ? (
            <span className="flex flex-wrap items-center gap-3">
              Showing filtered results{city ? ` for ${city}` : ""}.
              <Link
                href="/listings"
                className="rounded-full border border-gold/50 px-4 py-1.5 text-[13px] text-gold transition-colors hover:bg-gold hover:text-[var(--action-ink)]"
              >
                Clear all filters
              </Link>
            </span>
          ) : (
            <span className="flex flex-wrap items-center gap-3">
              Browse properties, compare up to three listings, or submit your own property for review.
              <Link
                href="/properties/create"
                className="rounded-full border border-gold/50 px-4 py-1.5 text-[13px] text-gold transition-colors hover:bg-gold hover:text-[var(--action-ink)]"
              >
                List your property
              </Link>
            </span>
          )
        }
      />

      {/* A large visual lead, on an unfiltered browse only. The frame differs
          from the project page hero, and says whether it is a photograph or a
          render. */}
      {showEditorialLead && (
        <CinematicBanner
          src={leadSrc}
          alt={leadImage?.alt ?? `${lead.name}, ${lead.location}`}
          note={leadNote}
          eyebrow={`${lead.location} · ${lead.developer}`}
          title={lead.name}
          body={lead.usps[0] ?? undefined}
          href={`/projects/${lead.slug}`}
          cta="Open the project"
          height="short"
          position="50% 42%"
        />
      )}

      {/* Developer projects — these carry real immersive media, so they lead.
          Under a city filter they are filtered too, and the section disappears
          when none match rather than standing in for results. */}
      {matchingProjects.length === 0 && city && !resolveAreaStatus(city).covered && (
        <Wrap className="pt-[var(--s-8)]">
          <div className="rounded-2xl border border-ink/10 bg-paper-raised p-6">
            <p className="av-label text-gold-ink">Area coverage</p>
            <h2 className="av-display mt-1 text-2xl">{resolveAreaStatus(city).headline}</h2>
            <p className="mt-2 text-sm text-ink-muted">{resolveAreaStatus(city).detail}</p>
          </div>
        </Wrap>
      )}

      {matchingProjects.length > 0 && (
        <Wrap className="pt-[var(--band)]">
          <SectionIndex n={1} total={2} className="mb-[var(--s-3)]" />
          <SectionHead
            label="Projects"
            title={city ? `Developer inventory in ${city}` : "Developer inventory"}
            note="Listed by the developer or their appointed channel partner. Aarvasa holds no inventory and charges buyers nothing."
          />
          <ProjectCards query={q} />
        </Wrap>
      )}

      <Wrap className="pt-[var(--band)]">
        <SectionIndex n={matchingProjects.length > 0 ? 2 : 1} total={matchingProjects.length > 0 ? 2 : 1} className="mb-[var(--s-3)]" />
        <SectionHead
          label="All listings"
          title={city ? `Listings in ${city}` : "Everything on the platform"}
        />
        {/* The shortlist context wraps only the grid and its tray; the static
            header and project plates above stay outside the client boundary. */}
        <div id="listing-filters" className="scroll-mt-[calc(var(--nav-h)+16px)]">
          <CompareProvider>
            <Suspense fallback={<PropertyGridSkeleton count={6} />}>
              <ListingsGrid />
            </Suspense>
          </CompareProvider>
        </div>
      </Wrap>
    </div>
  );
}
