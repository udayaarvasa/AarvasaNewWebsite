"use client";

import { useEffect, useRef } from "react";
import { ArrowLeft } from "lucide-react";
import { PanoramaTourViewer } from "@/components/viewer/panorama-tour";
import { cn } from "@/lib/utils";
import type { ExperiencePlan, ExperienceUnit } from "@/lib/explore/resolve";
import type { TourScene } from "@/lib/viewer/tour";
import { useExplore } from "./explore-context";

/**
 * A home's 360° tour: the existing room-to-room panorama viewer, plus a plan
 * minimap showing where each room's camera stood and a way back to the floor
 * plan. Fullscreen, loading and error states, mouse, touch and keyboard look
 * are the viewer's own.
 */
export function UnitTour({ unit, onBack }: { unit: ExperienceUnit; onBack: () => void }) {
  const { experience, selection, dispatch } = useExplore();
  const tour = unit.tour;
  const floor = experience.floors.find((f) => f.id === unit.floorId);
  const plan = experience.plans.find((p) => p.id === floor?.planId) ?? null;
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // If the tour mounts while partially off-screen or below the fold (e.g. from history navigation), ensure it is visible.
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const rect = containerRef.current?.getBoundingClientRect();
    if (rect && (rect.top < 0 || rect.top > window.innerHeight * 0.5)) {
      containerRef.current?.scrollIntoView({ block: "start", behavior: reduce ? "instant" : "smooth" });
    }
  }, []);

  if (!tour) return null;

  return (
    <div ref={containerRef} data-unit-tour={unit.id}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-10 items-center gap-2 rounded-full border border-border px-4 text-[13px] font-semibold text-foreground hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Back to floor plan
        </button>
        <p className="text-[13px] text-muted-foreground">
          {unit.label} · {unit.type.label} · {tour.tour.scenes.length === 1 ? "1 room" : `${tour.tour.scenes.length} rooms`}
        </p>
      </div>
      <PanoramaTourViewer
        // On a phone the panorama gets most of the screen; a 4:3 strip leaves too little room to look around.
        className="max-sm:aspect-auto max-sm:h-[62svh] max-sm:min-h-[380px] lg:aspect-auto lg:h-[min(80vh,820px)]"
        tour={tour.tour}
        analyticsId={experience.projectId}
        loadOn="visible"
        initialSceneId={selection.roomId}
        // Room to room is one history entry: Back leaves the tour rather than retracing every door.
        onSceneChange={(roomId) => dispatch({ type: "set-room", roomId }, undefined, { replace: true })}
        onExit={onBack}
        exitLabel="Back to floor plan"
        aside={({ scene, goTo }) => (plan ? <TourMinimap plan={plan} slotId={unit.slotId} positions={tour.positions} scenes={tour.tour.scenes} current={scene} onGo={goTo} /> : null)}
      />
    </div>
  );
}

/**
 * The home's outline with a dot where each room's camera stood. Only rooms
 * whose position was recorded appear; with none, there is no minimap at all
 * rather than one with made-up dots.
 */
function TourMinimap({
  plan,
  slotId,
  positions,
  scenes,
  current,
  onGo,
}: {
  plan: ExperiencePlan;
  slotId: string;
  positions: Record<string, { x: number; y: number }>;
  scenes: readonly TourScene[];
  current: TourScene;
  onGo: (sceneId: string) => void;
}) {
  const slot = plan.slots.find((s) => s.id === slotId);
  const placed = scenes.filter((s) => positions[s.id]);
  if (!slot || placed.length === 0) return null;

  const xs = slot.polygon.map((p) => p[0]);
  const ys = slot.polygon.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const margin = Math.max(maxX - minX, maxY - minY) * 0.14;
  const box = { x: minX - margin, y: minY - margin, width: maxX - minX + margin * 2, height: maxY - minY + margin * 2 };
  const dot = Math.max(box.width, box.height) / 16;

  return (
    <nav
      aria-label="Rooms on the plan"
      data-tour-minimap
      className="absolute right-3 top-16 z-10 w-24 rounded-xl bg-[var(--glass-strong)] p-1.5 backdrop-blur-md sm:bottom-3 sm:top-auto sm:w-44 sm:p-2"
    >
      <svg viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`} className="block w-full" role="group" aria-label="Plan of this home">
        <polygon points={slot.polygon.map(([x, y]) => `${x},${y}`).join(" ")} className="fill-accent stroke-foreground [fill-opacity:0.12]" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
        {placed.map((scene) => {
          const { x, y } = positions[scene.id];
          const here = scene.id === current.id;
          return (
            <circle
              key={scene.id}
              cx={x}
              cy={y}
              r={here ? dot * 1.25 : dot}
              role="button"
              tabIndex={0}
              aria-label={here ? `${scene.title}, you are here` : `Go to ${scene.title}`}
              aria-current={here ? "location" : undefined}
              data-minimap-scene={scene.id}
              onClick={() => onGo(scene.id)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onGo(scene.id);
                }
              }}
              vectorEffect="non-scaling-stroke"
              strokeWidth={2}
              className={cn(
                "cursor-pointer outline-none stroke-background focus-visible:stroke-ring",
                here ? "fill-accent" : "fill-foreground [fill-opacity:0.55] hover:[fill-opacity:1]",
              )}
            />
          );
        })}
      </svg>
      <p className="mt-1 truncate text-center text-[11px] font-medium text-foreground">{current.title}</p>
    </nav>
  );
}
