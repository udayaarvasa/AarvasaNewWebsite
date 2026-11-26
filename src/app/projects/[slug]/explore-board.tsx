"use client";

import dynamic from "next/dynamic";
import { motion } from "framer-motion";
import { Box, Building2, Compass, Globe2, Layers, LayoutGrid } from "lucide-react";
import { useState, type ReactNode } from "react";
import { ExploreProvider, useOptionalExplore, type MapPlacement } from "@/components/explore/explore-context";
import { FloorRail } from "@/components/explore/floor-selector";
import type { BuildingExplorerModel } from "@/components/explore/building-explorer";
import type { ExploreExperience } from "@/lib/explore/resolve";

// Only a project with a released floor manifest ever downloads the explorer.
const BuildingExplorer = dynamic(() => import("@/components/explore/building-explorer").then((m) => m.BuildingExplorer));

type View = "surroundings" | "model" | "floors";

/** What the server released for the floor explorer: null on every project without verified floors. */
export type BoardFloors = {
  experience: ExploreExperience;
  model: BuildingExplorerModel;
  /** Where the model stands on the map, so a selected floor can be outlined there. */
  placement: MapPlacement | null;
};

/**
 * One board for the building and where it stands.
 *
 * "In its surroundings" is the reconstruction standing in Google's
 * photorealistic scene at the project's coordinate; "Model only" is the same
 * model on its own, to orbit and zoom. The map stays mounted while hidden so
 * switching back does not reload it.
 *
 * "Floors and homes" is offered only where the server released a floor
 * manifest for this project (verified levels and floor heights). Without one
 * the board is exactly the two-view board it was.
 */
export function ExploreBoard({
  projectName,
  projectSlug,
  surroundings,
  model,
  floors = null,
}: {
  projectName: string;
  projectSlug?: string;
  surroundings: ReactNode;
  model: ReactNode;
  floors?: BoardFloors | null;
}) {
  if (!floors) return <Board projectName={projectName} surroundings={surroundings} model={model} floorsModel={null} />;
  return (
    <ExploreProvider experience={floors.experience} analyticsId={projectSlug ?? floors.experience.projectId} placement={floors.placement}>
      <Board projectName={projectName} surroundings={surroundings} model={model} floorsModel={floors.model} />
    </ExploreProvider>
  );
}

function Board({
  projectName,
  surroundings,
  model,
  floorsModel,
}: {
  projectName: string;
  surroundings: ReactNode;
  model: ReactNode;
  floorsModel: BuildingExplorerModel | null;
}) {
  const explore = useOptionalExplore();
  const hasFloors = Boolean(explore && floorsModel);
  // Until the visitor picks a view: a link that names a floor opens on the floors, anything else on the surroundings.
  const [chosen, setChosen] = useState<View | null>(null);
  const view: View = chosen ?? (hasFloors && explore?.selection.floorId ? "floors" : "surroundings");

  const tabs = [
    { key: "surroundings" as const, label: "In its surroundings", icon: Globe2 },
    { key: "model" as const, label: "Model only", icon: Box },
  ];
  const caption =
    view === "surroundings"
      ? "The reconstruction among the real neighbourhood, at an approximate position."
      : view === "model"
        ? "Orbit and zoom the reconstruction on its own."
        : "Choose a floor, then a home on its plan.";

  return (
    <div className="lux-glass lux-gold-border rounded-[28px] p-3 sm:p-4">
      {explore && hasFloors ? (
        <ModeBar projectName={projectName} surroundings={view === "surroundings"} onSurroundings={() => setChosen("surroundings")} onFloors={() => setChosen("floors")} />
      ) : (
      <div className="flex flex-wrap items-center justify-between gap-3 px-2 pb-3 pt-1">
        <div>
          <h3 className="av-display text-[26px] font-normal leading-none text-ink">{projectName} in 3D</h3>
          <p className="mt-1 text-[13px] text-ink-muted">{caption}</p>
        </div>
        <div role="tablist" aria-label={`${projectName} 3D views`} className="relative flex flex-wrap rounded-[22px] border border-rule bg-white/[0.04] p-1">
          {tabs.map(({ key, label, icon: Icon }) => {
            const active = view === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setChosen(key)}
                className={`relative isolate flex items-center gap-2 rounded-full px-4 py-2 text-[12.5px] font-semibold transition-colors ${
                  active ? "text-[var(--action-ink)]" : "text-ink-muted hover:text-ink"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="explore-board-tab"
                    className="absolute inset-0 -z-10 rounded-full [background:var(--action)]"
                    transition={{ type: "spring", stiffness: 320, damping: 30 }}
                  />
                )}
                <Icon className="h-4 w-4" aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </div>
      </div>
      )}

      <div hidden={view !== "surroundings"} onPointerDownCapture={() => setChosen((current) => current ?? "surroundings")}>
        {surroundings}
        {explore && hasFloors && (
          /* The map has no pointer picking of its own, so floors are chosen here:
             the chosen floor is outlined on the model in the map scene. */
          <div className="mt-3 border-t border-rule px-2 pt-1">
            <FloorRail
              floors={explore.experience.floors}
              selectedId={explore.selection.floorId}
              hoverId={null}
              onHover={() => {}}
              onSelect={(floorId) => {
                // Stay on the surroundings: the point of choosing here is to see the floor outlined in the scene.
                setChosen("surroundings");
                explore.dispatch({ type: "select-floor", floorId }, "map");
              }}
              onClear={() => explore.dispatch({ type: "clear" })}
            />
            {explore.selection.floorId && (
              <button
                type="button"
                onClick={() => setChosen("floors")}
                className="mt-2 inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-[13px] font-semibold text-[var(--action-ink)] [background:var(--action)]"
              >
                <Layers className="h-4 w-4" aria-hidden="true" />
                Open this floor’s plan
              </button>
            )}
          </div>
        )}
      </div>
      {view === "model" && <div className="-mx-[var(--gutter)]">{model}</div>}
      {view === "floors" && floorsModel && (
        <div className="px-1 pt-1">
          <BuildingExplorer model={floorsModel} onShowSurroundings={() => setChosen("surroundings")} />
        </div>
      )}
    </div>
  );
}

type Mode = "surroundings" | "building" | "apartment" | "tour";

/**
 * The four ways into a project, as one bar: the neighbourhood (Google's real
 * 3D scene), the building (floors on the model), the apartment (its plan and
 * 3D dollhouse) and the 360° tour. Apartment and tour follow the selected
 * home; where a home has none, or the project has none at all, the mode says
 * what it is waiting for rather than opening on an empty view.
 */
function ModeBar({
  projectName,
  surroundings,
  onSurroundings,
  onFloors,
}: {
  projectName: string;
  surroundings: boolean;
  onSurroundings: () => void;
  onFloors: () => void;
}) {
  const explore = useOptionalExplore();
  if (!explore) return null;
  const { experience, selection, dispatch } = explore;
  const unit = experience.units.find((u) => u.id === selection.unitId) ?? null;
  const anyDollhouse = experience.units.some((u) => u.dollhouse);
  const anyTour = experience.units.some((u) => u.tour);
  const active: Mode = surroundings ? "surroundings" : selection.view === "dollhouse" ? "apartment" : selection.view === "tour" ? "tour" : "building";

  const modes: { key: Mode; label: string; detail: string; icon: typeof Globe2; enabled: boolean; go: () => void }[] = [
    { key: "surroundings", label: "Surroundings", detail: "The real neighbourhood in 3D", icon: Globe2, enabled: true, go: onSurroundings },
    {
      key: "building",
      label: "Building",
      detail: "Floors on the model",
      icon: Building2,
      enabled: true,
      go: () => {
        onFloors();
        if (selection.view !== "plan") dispatch({ type: "open-view", view: "plan" });
      },
    },
    {
      key: "apartment",
      label: "Apartment",
      detail: unit?.dollhouse ? `${unit.label} in 3D` : !anyDollhouse ? "Needs a verified layout" : unit ? "No 3D layout for this home" : "Choose a home first",
      icon: LayoutGrid,
      enabled: Boolean(unit?.dollhouse),
      go: () => {
        onFloors();
        dispatch({ type: "open-view", view: "dollhouse" });
      },
    },
    {
      key: "tour",
      label: "360° tour",
      detail: unit?.tour ? `${unit.tour.tour.scenes.length} rooms` : !anyTour ? "Needs 360° captures" : unit ? "No tour for this home" : "Choose a home first",
      icon: Compass,
      enabled: Boolean(unit?.tour),
      go: () => {
        onFloors();
        dispatch({ type: "open-view", view: "tour", roomId: unit?.tour?.tour.startSceneId });
      },
    },
  ];

  return (
    <div className="px-1 pb-3 pt-1">
      <h3 className="av-display px-1 text-[20px] font-normal leading-none text-ink sm:text-[26px]">{projectName} in 3D</h3>
      {/* One compact row at every width: on a phone each mode is an icon and a name (its explanation
          stays available to screen readers and as a tooltip), leaving the screen to the property. */}
      <div role="tablist" aria-label={`Explore ${projectName}`} className="mt-3 grid grid-cols-4 gap-1 sm:gap-1.5" data-explore-modes>
        {modes.map(({ key, label, detail, icon: Icon, enabled, go }, index) => {
          const isActive = key === active;
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-disabled={!enabled}
              onClick={() => enabled && go()}
              title={enabled ? undefined : detail}
              data-mode={key}
              className={`relative isolate flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-2xl border px-1.5 py-1.5 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-row sm:justify-start sm:gap-3 sm:px-3 sm:py-2 sm:text-left ${
                isActive
                  ? "border-transparent text-[var(--action-ink)]"
                  : enabled
                    ? "border-rule text-ink hover:border-gold"
                    : "cursor-not-allowed border-dashed border-rule text-ink-muted opacity-70"
              }`}
            >
              {isActive && (
                <motion.span layoutId="explore-mode" className="absolute inset-0 -z-10 rounded-2xl [background:var(--action)]" transition={{ type: "spring", stiffness: 320, damping: 30 }} />
              )}
              <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full sm:h-8 sm:w-8 ${isActive ? "bg-white/15" : "bg-white/[0.06]"}`}>
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 max-w-full">
                <span className="sr-only">Mode {index + 1}: </span>
                <span className="block truncate text-[11.5px] font-semibold sm:text-[13.5px]">{label}</span>
                <span className="block truncate text-[11.5px] opacity-80 max-sm:sr-only">{detail}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
