"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import type { MapPlacement } from "@/components/explore/explore-context";
import { BuildingExplorer, type BuildingExplorerModel } from "@/components/explore/building-explorer";
import { ExploreProvider } from "@/components/explore/explore-context";
import { ExploreBoard } from "@/app/projects/[slug]/explore-board";
import type { ExploreExperience } from "@/lib/explore/resolve";

export type FloorsBench = {
  key: "fixture" | "holm" | "board" | "holm-map";
  /** "board": inside the project page's 3D board, to test the tab and the surroundings rail. */
  layout?: "explorer" | "board";
  /** For "board": the real map scene and where the model stands in it, instead of a placeholder. */
  board?: { projectName: string; surroundings: ReactNode; model: ReactNode; placement: MapPlacement | null };
  title: string;
  summary: string;
  experience: ExploreExperience | null;
  model: BuildingExplorerModel | null;
  /** What the gate dropped or refused while resolving for the lab. */
  blockers: string[];
  /** Why the same manifest is not on the project page, when it is not. */
  projectPage: string[];
  /** What is still needed, from the manifest itself. */
  unresolved: string[];
  evidence: { fact: string; status: string; source: string; note?: string }[];
  /** Tour-against-plan checks (src/lib/explore/tour-validation.ts). */
  tourChecks?: string[];
};

/**
 * Development bench for Building → Floor → Unit → 360° tour.
 *
 * Two benches, one at a time (they share the address bar's selection):
 * the synthetic TEST-TOWER, which exercises every state end to end, and the
 * HOLM Central draft, which shows floor selection on the real reconstruction
 * and lists exactly what stands between it and the project page.
 */
export function FloorsLab({ bench, benches }: { bench: FloorsBench; benches: { key: string; title: string }[] }) {
  return (
    <div className="mx-auto max-w-6xl px-4 pb-24 pt-28 sm:px-6 lg:px-8">
      <span className="inline-flex rounded-full border border-border bg-muted px-3 py-1 text-[10px] font-bold uppercase tracking-[0.2em] text-muted-foreground">Development only</span>
      <h1 className="heading-serif mt-4 text-3xl text-foreground sm:text-4xl">Floor explorer lab</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
        Test bench for selecting a floor on a building model, choosing a home on its plan and opening its 360° tour. This route returns 404 in production builds and is not linked from the site.
      </p>

      <nav aria-label="Bench" className="mt-6 flex flex-wrap gap-2">
        {benches.map((b) => (
          <Link
            key={b.key}
            href={`/labs/floors?bench=${b.key}`}
            prefetch={false}
            aria-current={b.key === bench.key ? "page" : undefined}
            className={
              b.key === bench.key
                ? "rounded-full px-4 py-2 text-sm font-semibold text-[var(--action-ink)] [background:var(--action)]"
                : "rounded-full border border-border px-4 py-2 text-sm font-semibold text-foreground hover:border-accent"
            }
          >
            {b.title}
          </Link>
        ))}
      </nav>

      <h2 className="mt-8 text-xl font-semibold text-foreground">{bench.title}</h2>
      <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{bench.summary}</p>

      <div className="mt-5">
        {bench.experience && bench.model && bench.layout === "board" ? (
          <ExploreBoard
            projectName={bench.board?.projectName ?? "TEST-TOWER"}
            projectSlug={bench.experience.projectId}
            floors={{ experience: bench.experience, model: bench.model, placement: bench.board?.placement ?? null }}
            surroundings={
              bench.board?.surroundings ?? (
                <p data-lab-surroundings className="rounded-xl border border-dashed border-border px-4 py-16 text-center text-sm text-muted-foreground">
                  The map scene stands here on a project page. It is left out of this bench: it needs a Maps key and a real location.
                </p>
              )
            }
            model={bench.board?.model ?? <p className="px-6 py-16 text-center text-sm text-muted-foreground">The model-only viewer stands here on a project page.</p>}
          />
        ) : bench.experience && bench.model ? (
          <ExploreProvider experience={bench.experience} analyticsId={bench.experience.projectId}>
            <BuildingExplorer model={bench.model} />
          </ExploreProvider>
        ) : (
          <p role="status" className="rounded-2xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
            Nothing to show: {bench.blockers.join("; ") || "the model for this bench is not staged locally"}.
          </p>
        )}
      </div>

      <div className="mt-8 grid gap-4 lg:grid-cols-2">
        <Report title="Evidence">
          <dl className="space-y-2">
            {bench.evidence.map((e) => (
              <div key={e.fact}>
                <dt className="font-semibold text-foreground">
                  {e.fact}: <span data-evidence={e.fact}>{e.status}</span>
                </dt>
                <dd className="text-muted-foreground">
                  {e.source}
                  {e.note ? ` ${e.note}` : ""}
                </dd>
              </div>
            ))}
          </dl>
        </Report>
        <Report title="On the project page">
          {bench.projectPage.length === 0 ? <p className="text-muted-foreground">Released.</p> : <List items={bench.projectPage} data="project-page-blocker" />}
          {bench.unresolved.length > 0 && (
            <>
              <p className="mt-3 font-semibold text-foreground">Still needed</p>
              <List items={bench.unresolved} />
            </>
          )}
          {bench.blockers.length > 0 && (
            <>
              <p className="mt-3 font-semibold text-foreground">Dropped by the gate in this lab</p>
              <List items={bench.blockers} />
            </>
          )}
          {bench.tourChecks && bench.tourChecks.length > 0 && (
            <>
              <p className="mt-3 font-semibold text-foreground">360° tours checked against the plan</p>
              <List items={bench.tourChecks} data="tour-check" />
            </>
          )}
        </Report>
      </div>
    </div>
  );
}

function Report({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-5 text-[13px] leading-relaxed">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
      {children}
    </section>
  );
}

function List({ items, data }: { items: string[]; data?: string }) {
  return (
    <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
      {items.map((item) => (
        <li key={item} data-item={data}>
          {item}
        </li>
      ))}
    </ul>
  );
}
