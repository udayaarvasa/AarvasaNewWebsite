import { PageHero } from "@/components/lux/page-hero";
import { GoldButton as LuxGold, GhostButton as LuxGhost } from "@/components/lux/primitives";
import { Wrap } from "@/components/av/primitives";
import { getVerifiedCoverageAreas } from "@/lib/coming-soon";

export const metadata = {
  title: "For Developers | Aarvasa",
  alternates: { canonical: "/developers" },
  description:
    "Developer onboarding for verified specifications, 3D models, and structured buyer enquiries on Aarvasa.",
};

export default function DevelopersPage() {
  const coverage = getVerifiedCoverageAreas();

  return (
    <div className="pb-[var(--s-24)]">
      <PageHero
        eyebrow="For Developers"
        title="Publish verified *architecture*, not brochure claims."
        body="Submit your filed specifications, floor plans, and unit schedules once. Aarvasa publishes your project with 3D/AR inspection and structured buyer enquiries."
        image="/images/reef-996/architecture/reef-996-tower-elevation-day-3x2.jpg"
        caption="REEF 996 · Developer render"
        size="tall"
      >
        <div className="flex flex-wrap gap-3">
          <LuxGold href="/contact?project=Developer%20Onboarding">Start developer onboarding</LuxGold>
          <LuxGhost href="/listings">View live projects</LuxGhost>
        </div>
      </PageHero>

      <Wrap className="mt-[var(--s-16)] grid gap-8 md:grid-cols-3">
        <div className="rounded-2xl border border-ink/10 bg-paper-raised p-6">
          <p className="av-label text-gold-ink">01 · Filed Data</p>
          <h2 className="av-display mt-2 text-2xl">Specifications &amp; Plans</h2>
          <p className="mt-2 text-sm text-ink-muted">
            Unit schedules, RERA/DLD approvals, payment plans, and floor plans with explicit publication rights.
          </p>
        </div>
        <div className="rounded-2xl border border-ink/10 bg-paper-raised p-6">
          <p className="av-label text-gold-ink">02 · 3D &amp; Tabletop AR</p>
          <h2 className="av-display mt-2 text-2xl">Verified Scale Models</h2>
          <p className="mt-2 text-sm text-ink-muted">
            Interactive 3D inspection and scale-confirmed tabletop AR previews across web and mobile.
          </p>
        </div>
        <div className="rounded-2xl border border-ink/10 bg-paper-raised p-6">
          <p className="av-label text-gold-ink">03 · Active Markets</p>
          <h2 className="av-display mt-2 text-2xl">
            {coverage.map((c) => `${c.city} (${c.activeProjects})`).join(" · ")}
          </h2>
          <p className="mt-2 text-sm text-ink-muted">
            Expanding to new cities as developer-verified inventory is onboarded.
          </p>
        </div>
      </Wrap>
    </div>
  );
}
