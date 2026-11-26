"use client";

import dynamic from "next/dynamic";
import { motion, useReducedMotion } from "framer-motion";
import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, ChevronRight, ChevronUp, Globe2, MousePointerClick, PanelRightClose, PanelRightOpen } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ExperienceFloor } from "@/lib/explore/resolve";
import type { ViewerSource, ViewerStatus } from "@/lib/viewer/types";
import { useExplore } from "./explore-context";
import { FloorPlanPanel } from "./floor-plan-panel";
import { floorElevation, FloorSelector } from "./floor-selector";

// The tour brings the panorama code and the dollhouse its projection: neither
// is downloaded until a visitor opens that view of a home.
const UnitTour = dynamic(() => import("./unit-tour").then((m) => m.UnitTour), { loading: () => <Pending>Opening the tour…</Pending> });
const UnitDollhouse = dynamic(() => import("./unit-dollhouse").then((m) => m.UnitDollhouse), { loading: () => <Pending>Opening the dollhouse view…</Pending> });
const UnitDollhouse3D = dynamic(() => import("./unit-dollhouse-3d").then((m) => m.UnitDollhouse3D), { loading: () => <Pending>Opening the apartment…</Pending> });

function Pending({ children }: { children: React.ReactNode }) {
  return (
    <p role="status" className="rounded-2xl border border-border px-4 py-10 text-center text-sm text-muted-foreground">
      {children}
    </p>
  );
}

export type BuildingExplorerModel = {
  label: string;
  source: ViewerSource;
  poster?: { src: string; width: number; height: number; alt: string };
};

/**
 * Building → Floor → Unit → 360° tour, for one building model.
 *
 * Reads everything from the ExploreProvider above it. The building fills a
 * large stage; the floor's plan and its homes sit in a side panel on a wide
 * screen and in a bottom sheet on a phone, so the model stays the thing being
 * looked at. Full screen takes the stage — model and panel together. A tour or
 * dollhouse takes the stage's place (and the model's GPU context) until the
 * visitor goes back.
 */
export function BuildingExplorer({ model, onShowSurroundings }: { model: BuildingExplorerModel; onShowSurroundings?: () => void }) {
  const { experience, selection, stage, dispatch } = useExplore();
  const floor = experience.floors.find((f) => f.id === selection.floorId) ?? null;
  const unit = experience.units.find((u) => u.id === selection.unitId) ?? null;
  const stageRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  // Once the visitor has loaded the building, coming back from a tour reloads it without asking again.
  const [modelOpened, setModelOpened] = useState(false);
  const onModelStatus = (status: ViewerStatus) => {
    if (status === "ready") setModelOpened(true);
  };
  /* Desktop side panel and phone sheet. Choosing a floor opens it; the visitor
     can fold it away to give the model the whole stage. */
  const [panelOpen, setPanelOpen] = useState(true);
  const lastFloor = useRef(selection.floorId);
  useEffect(() => {
    if (selection.floorId && selection.floorId !== lastFloor.current) setPanelOpen(true);
    lastFloor.current = selection.floorId;
  }, [selection.floorId]);

  const back = () => dispatch({ type: "back" });
  const immersive = stage === "tour" || stage === "dollhouse";
  const reduceMotion = useReducedMotion();

  // A tour or dollhouse replaces the whole explorer, and coming back restores it:
  // either way the top of it should be on screen, not wherever the button was.
  const rootRef = useRef<HTMLDivElement>(null);
  const screen = immersive ? stage : "building";
  const previousScreen = useRef(screen);
  useEffect(() => {
    if (previousScreen.current !== screen) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      // "instant", not "auto": the site sets `scroll-behavior: smooth` on <html>, which "auto" inherits.
      rootRef.current?.scrollIntoView({ block: "start", behavior: reduce ? "instant" : "smooth" });
      requestAnimationFrame(() => {
        rootRef.current?.scrollIntoView({ block: "start", behavior: reduce ? "instant" : "smooth" });
      });
    }
    previousScreen.current = screen;
  }, [screen]);

  // Ensure browser Back/Forward (popstate) restores the explorer top into view rather than restoring an off-screen position.
  useEffect(() => {
    const onPopState = () => {
      requestAnimationFrame(() => {
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        rootRef.current?.scrollIntoView({ block: "start", behavior: reduce ? "instant" : "smooth" });
      });
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const panelBody = floor ? <FloorPlanPanel key={floor.id} floor={floor} /> : <FloorIntro floors={experience.floors} />;
  const panelTitle = floor ? floor.label : "Choose a floor";
  const elevation = floor ? floorElevation(floor, experience.elevations) : null;

  return (
    <div ref={rootRef} data-explore-stage={stage} data-explore-kind={experience.kind} className="scroll-mt-28">
      <Breadcrumb />

      {/* Each step (building and plan, dollhouse, tour) fades and rises in as it replaces the last. */}
      <motion.div
        key={immersive ? `${stage}-${unit?.id ?? ""}` : "explore"}
        initial={reduceMotion ? false : { opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      >
      {stage === "tour" && unit?.tour ? (
        <UnitTour key={unit.id} unit={unit} onBack={back} />
      ) : stage === "dollhouse" && unit?.dollhouse ? (
        unit.dollhouse.modelUrl ? (
          <UnitDollhouse3D key={unit.id} unit={unit} dollhouse={unit.dollhouse} onBack={back} />
        ) : (
          <UnitDollhouse key={unit.id} unit={unit} dollhouse={unit.dollhouse} onBack={back} />
        )
      ) : (
        <div
          ref={stageRef}
          data-explore-panel={panelOpen ? "open" : "closed"}
          className={cn(
            "relative flex flex-col overflow-hidden rounded-[22px] border border-border bg-background lg:flex-row",
            "lg:h-[min(80vh,860px)] lg:min-h-[560px]",
            "[&:fullscreen]:h-screen [&:fullscreen]:max-h-none [&:fullscreen]:rounded-none [&:fullscreen]:border-0",
          )}
        >
          {/* The model: the larger share of the stage everywhere. */}
          <div className="relative h-[62svh] min-h-[380px] shrink-0 lg:h-auto lg:min-h-0 lg:flex-1 [:fullscreen_&]:h-auto [:fullscreen_&]:min-h-0 [:fullscreen_&]:flex-1">
            <FloorSelector
              label={model.label}
              source={model.source}
              poster={model.poster}
              loadOn={modelOpened ? "visible" : "interaction"}
              onStatusChange={onModelStatus}
              fullscreenTarget={stageRef}
            />
            {experience.kind !== "approved" && (
              <p role="note" className="pointer-events-none absolute right-3 top-16 z-[3] whitespace-nowrap rounded-full bg-black/60 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur-sm">
                {experience.kind === "fixture" ? "Synthetic test building" : "Draft · not for publication"}
              </p>
            )}
            {!panelOpen && (
              <button
                type="button"
                onClick={() => setPanelOpen(true)}
                aria-expanded={false}
                aria-controls={panelId}
                className="absolute right-3 top-[6.5rem] z-[3] hidden items-center gap-2 rounded-full bg-[var(--glass-strong)] px-3 py-2 text-[12px] font-semibold text-foreground shadow-sm backdrop-blur-md hover:text-accent lg:inline-flex"
              >
                <PanelRightOpen className="h-4 w-4" aria-hidden />
                {floor ? `${floor.label} plan` : "Floors and homes"}
              </button>
            )}
          </div>

          {/* Desktop: a side panel that folds away. Phone: a sheet under the model. */}
          <aside
            id={panelId}
            aria-label={panelTitle}
            className={cn(
              "relative flex min-h-0 flex-col border-border bg-[var(--glass-strong)] lg:border-l",
              // The sheet's grab bar, on phones.
              "max-lg:before:absolute max-lg:before:left-1/2 max-lg:before:top-1.5 max-lg:before:h-1 max-lg:before:w-10 max-lg:before:-translate-x-1/2 max-lg:before:rounded-full max-lg:before:bg-border",
              "max-lg:rounded-t-[22px] max-lg:border-t max-lg:shadow-[0_-12px_30px_rgba(0,0,0,0.12)]",
              panelOpen ? "lg:w-[400px] lg:shrink-0" : "lg:hidden",
              "[:fullscreen_&]:max-lg:max-h-[45%]",
            )}
          >
            <div className="flex items-start gap-2 px-4 pb-2 pt-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-semibold text-foreground">{panelTitle}</p>
                {elevation && <p className="truncate text-[12px] text-muted-foreground">{elevation}</p>}
              </div>
              {onShowSurroundings && (
                <button
                  type="button"
                  onClick={onShowSurroundings}
                  title="See it in its surroundings"
                  className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border border-border px-3 text-[12px] font-semibold text-foreground hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Globe2 className="h-3.5 w-3.5" aria-hidden />
                  <span className="max-sm:sr-only">Surroundings</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setPanelOpen((open) => !open)}
                aria-expanded={panelOpen}
                aria-controls={`${panelId}-body`}
                aria-label={panelOpen ? "Fold the panel away" : "Open the panel"}
                title={panelOpen ? "Fold away" : "Open"}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-foreground hover:bg-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <PanelRightClose className="hidden h-4 w-4 lg:block" aria-hidden />
                {panelOpen ? <ChevronDown className="h-4 w-4 lg:hidden" aria-hidden /> : <ChevronUp className="h-4 w-4 lg:hidden" aria-hidden />}
              </button>
            </div>
            <div id={`${panelId}-body`} hidden={!panelOpen} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4 sm:px-4">
              {experience.notices.map((notice) => (
                <p key={notice} role="note" className="mb-3 rounded-xl border border-border bg-muted px-3 py-2 text-[12px] leading-relaxed text-foreground">
                  {notice}
                </p>
              ))}
              {panelBody}
            </div>
          </aside>
        </div>
      )}

      </motion.div>

      <p className="sr-only" aria-live="polite">
        {immersive && unit ? `${stage === "tour" ? "360° tour" : "Dollhouse view"} of ${unit.label}.` : unit ? `${unit.label} selected on ${floor?.label ?? "this floor"}.` : floor ? `${floor.label} selected${elevation ? `, ${elevation}` : ""}.` : ""}
      </p>
    </div>
  );
}

/** Where the visitor is, each level a way back to it. */
function Breadcrumb() {
  const { experience, selection, stage, dispatch } = useExplore();
  const floor = experience.floors.find((f) => f.id === selection.floorId);
  const unit = experience.units.find((u) => u.id === selection.unitId);
  if (!floor) return null;

  const deeper = stage === "tour" || stage === "dollhouse";
  const crumbs: { label: string; onClick?: () => void }[] = [
    { label: "Building", onClick: () => dispatch({ type: "clear" }) },
    { label: floor.label, onClick: unit ? () => dispatch({ type: "close-unit" }) : undefined },
    ...(unit ? [{ label: unit.label, onClick: deeper ? () => dispatch({ type: "open-view", view: "plan" }) : undefined }] : []),
    ...(unit && deeper
      ? [{ label: stage === "tour" ? (unit.tour?.tour.scenes.find((s) => s.id === selection.roomId)?.title ?? "360° tour") : "Dollhouse" }]
      : []),
  ];

  return (
    <nav aria-label="Explorer position" className="mb-3">
      <ol className="flex flex-wrap items-center gap-1 text-[13px]">
        {crumbs.map((crumb, index) => (
          <li key={`${index}-${crumb.label}`} className="flex items-center gap-1">
            {index > 0 && <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />}
            {crumb.onClick ? (
              <button type="button" onClick={crumb.onClick} className="min-h-8 rounded-full px-2 font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {crumb.label}
              </button>
            ) : (
              <span aria-current="location" className="px-2 font-semibold text-foreground">
                {crumb.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

function FloorIntro({ floors }: { floors: readonly ExperienceFloor[] }) {
  const selectable = floors.filter((f) => f.selectable);
  const unpickable = selectable.filter((f) => !f.pickable);
  return (
    <div>
      <p className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
        <MousePointerClick className="h-4 w-4 text-accent" aria-hidden />
        How to explore
      </p>
      <ul className="mt-2 space-y-1.5 text-[13px] leading-relaxed text-muted-foreground">
        <li>Point at a floor on the building, or pick one from the floor buttons on its left. On a touch screen, tap a floor.</li>
        <li>Drag to turn the building, right-drag or two fingers to move it, and scroll or pinch to zoom in on any part of it.</li>
        <li>With a keyboard: arrows turn, Shift + arrows move, plus and minus zoom, Page Up and Page Down change floor, Escape clears it.</li>
      </ul>
      <p className="mt-3 text-[12.5px] leading-relaxed text-muted-foreground">
        {selectable.length} {selectable.length === 1 ? "floor" : "floors"} can be explored. Levels shown with a dashed outline cannot.
        {unpickable.length > 0 ? ` ${unpickable.length === 1 ? "One floor is" : `${unpickable.length} floors are`} listed but cannot be pointed at on the model.` : ""}
      </p>
    </div>
  );
}
