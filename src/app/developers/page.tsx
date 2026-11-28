import { PageHero } from "@/components/lux/page-hero";
import { GoldButton as LuxGold, GhostButton as LuxGhost } from "@/components/lux/primitives";
import { Wrap } from "@/components/av/primitives";
import { getVerifiedCoverageAreas } from "@/lib/coming-soon";
import { ContactForm } from "@/app/contact/contact-form";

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
          <LuxGold href="#developer-onboarding">Start developer onboarding</LuxGold>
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

      <div id="developer-onboarding">
        <Wrap className="mt-[var(--s-16)] max-w-2xl">
        <p className="av-label text-gold-ink">Developer Onboarding</p>
        <h2 className="av-display mt-2 text-3xl">Submit your project for verification</h2>
        <p className="mt-2 text-sm text-ink-muted">
          Enquiries are persisted directly in-app for the Aarvasa onboarding desk.
        </p>
        <ContactForm>
          <input type="hidden" name="city" value="Developer Onboarding" />
          <label className="grid gap-1 text-sm">
            <span>Developer / contact name</span>
            <input name="name" required maxLength={120} className="rounded-xl border border-ink/15 bg-paper px-4 py-3" />
          </label>
          <label className="grid gap-1 text-sm">
            <span>Work email</span>
            <input name="email" type="email" required maxLength={160} className="rounded-xl border border-ink/15 bg-paper px-4 py-3" />
          </label>
          <label className="grid gap-1 text-sm">
            <span>Phone (optional)</span>
            <input name="phone" type="tel" maxLength={30} className="rounded-xl border border-ink/15 bg-paper px-4 py-3" />
          </label>
          <label className="grid gap-1 text-sm">
            <span>Project name, city &amp; asset readiness</span>
            <textarea name="message" rows={4} required maxLength={2000} className="rounded-xl border border-ink/15 bg-paper px-4 py-3" />
          </label>
        </ContactForm>
        </Wrap>
      </div>
    </div>
  );
}
