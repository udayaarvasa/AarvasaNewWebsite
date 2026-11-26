"use client";

import { useEffect, useRef, type RefObject } from "react";
import { Layers, X } from "lucide-react";
import { Aarvasa3DViewer } from "@/components/viewer/aarvasa-3d-viewer";
import { cn } from "@/lib/utils";
import { stepFloor } from "@/lib/explore/explore-state";
import { canHover, isSelectionPress, pointerKind, TapTracker } from "@/lib/explore/gesture";
import type { ExperienceFloor, ExploreExperience } from "@/lib/explore/resolve";
import type { ViewerEngine, ViewerFloorLayer, ViewerLighting, ViewerSource, ViewerStatus } from "@/lib/viewer/types";
import { useExplore } from "./explore-context";

/**
 * Lighting for the explorer's building: a raking key light with shadows, a
 * ground for them to fall on, and neutral tone mapping so the pale facade keeps
 * its detail. Rendering only — the model's geometry and materials are as built.
 * Production project pages keep the standard light.
 */
export const EXPLORER_LIGHTING: ViewerLighting = {
  keyPitchDeg: 42,
  keyYawDeg: 38,
  intensity: 1.85,
  ambient: 0.38,
  shadows: true,
  toneMapping: "aces",
  ground: true,
  environment: "daylight",
};

/** "23.1–26.3 m above ground", marked as an estimate where the heights are not verified. */
export function floorElevation(floor: Pick<ExperienceFloor, "band">, elevations: ExploreExperience["elevations"]): string | null {
  if (!floor.band) return null;
  const range = `${floor.band.baseM.toFixed(1)}–${floor.band.topM.toFixed(1)} m above ground`;
  return elevations === "estimated" ? `${range} (estimated)` : elevations === "synthetic" ? `${range} (test data)` : range;
}

/**
 * The building, with its floors selectable. Fills its container: the page
 * decides how large the stage is.
 *
 * Three ways in, all equivalent: point at a floor on the model (hover with a
 * mouse, tap with a finger), press a floor in the rail over the model's left
 * edge, or step through floors from the keyboard. The rail is the fallback as
 * well as the alternative — it works before the model has loaded, without
 * WebGL, and for a floor whose extent is not established.
 */
export function FloorSelector({
  source,
  poster,
  label,
  loadOn,
  onStatusChange,
  fullscreenTarget,
}: {
  source: ViewerSource;
  poster?: { src: string; width: number; height: number; alt: string };
  label: string;
  loadOn: "interaction" | "visible";
  onStatusChange?: (status: ViewerStatus) => void;
  fullscreenTarget?: RefObject<HTMLElement | null>;
}) {
  const { experience, selection, dispatch, hoverId, setHoverId } = useExplore();

  const clear = () => {
    dispatch({ type: "clear" });
    setHoverId(null);
  };

  return (
    <div className="relative h-full w-full">
      <Aarvasa3DViewer
        // The floor rail stands over the viewer's left edge: keep its load and status panels clear of it.
        className="h-full rounded-none border-0 aspect-auto sm:aspect-auto [&_[data-viewer-panel]]:pl-20"
        label={label}
        source={source}
        poster={poster}
        loadOn={loadOn}
        loadLabel="Load the building"
        lighting={EXPLORER_LIGHTING}
        fullscreenTarget={fullscreenTarget}
        onStatusChange={onStatusChange}
        overlay={(engine, status) => <FloorPickOverlay engine={engine} status={status} layer={experience.floorLayer} floors={experience.floors} onClear={clear} />}
      />
      {/* Over the viewer's left edge, above its loading panel, so a floor can be
          chosen before the model is loaded. Only the buttons take the pointer. */}
      <div className="pointer-events-none absolute bottom-16 left-3 top-16 z-[3] flex items-center">
        <FloorRail
          orientation="vertical"
          floors={experience.floors}
          selectedId={selection.floorId}
          hoverId={hoverId}
          onHover={setHoverId}
          onSelect={(id) => dispatch({ type: "select-floor", floorId: id }, "list")}
        />
      </div>
    </div>
  );
}

/**
 * Lives inside the viewer once a model is on screen: attaches the floor layer
 * to the engine, turns pointer positions into floors, and keeps the engine's
 * highlight in step with the shared selection.
 */
function FloorPickOverlay({
  engine,
  status,
  layer,
  floors,
  onClear,
}: {
  engine: ViewerEngine;
  status: ViewerStatus;
  layer: ViewerFloorLayer;
  floors: readonly ExperienceFloor[];
  onClear: () => void;
}) {
  const { experience, selection, dispatch, hoverId, setHoverId } = useExplore();
  const anchorRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLParagraphElement>(null);
  const ready = status === "ready";

  useEffect(() => {
    engine.setFloorLayer(layer);
    return () => engine.setFloorLayer(null);
  }, [engine, layer]);

  useEffect(() => {
    engine.setFloorHighlight({ hoverId, selectedId: selection.floorId });
  }, [engine, hoverId, selection.floorId]);

  // The building's stated material looks (explorer only; the file is unchanged).
  const looks = experience.materialLooks;
  useEffect(() => {
    engine.setMaterialLooks(looks.length > 0 ? looks : null);
    return () => engine.setMaterialLooks(null);
  }, [engine, looks]);

  // The camera follows the selection: onto a floor when one is chosen (from
  // the model, the rail, the keyboard or a link), and back to the opening view
  // when it is cleared. Only on a change, so orbiting afterwards is left alone.
  const focused = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!ready) return;
    const id = selection.floorId;
    if (focused.current === id) return;
    // Nothing selected on first load: leave the opening view as it is.
    if (focused.current !== undefined || id !== null) engine.focusFloor(id);
    focused.current = id;
  }, [engine, ready, selection.floorId]);

  // Latest values for the listeners below, which are attached once per engine.
  const live = useRef({ dispatch, setHoverId, experience, selectedId: selection.floorId, onClear });
  useEffect(() => {
    live.current = { dispatch, setHoverId, experience, selectedId: selection.floorId, onClear };
  });

  useEffect(() => {
    const section = anchorRef.current?.closest("section");
    const canvas = section?.querySelector("canvas");
    if (!section || !canvas || !ready) return;

    const taps = new TapTracker();
    let frame = 0;
    let pending: { x: number; y: number } | null = null;
    const local = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    const showTip = (text: string | null, at?: { x: number; y: number }) => {
      const tip = tipRef.current;
      if (!tip) return;
      tip.hidden = text === null;
      if (text !== null && at) {
        tip.textContent = text;
        tip.style.transform = `translate(${Math.round(at.x + 14)}px, ${Math.round(at.y + 14)}px)`;
      }
    };
    const hoverAt = (at: { x: number; y: number }) => {
      const hit = engine.pickFloor(at.x, at.y);
      const id = hit?.selectable ? hit.id : null;
      live.current.setHoverId(id);
      canvas.style.cursor = id ? "pointer" : "";
      showTip(id ? (floors.find((f) => f.id === id)?.label ?? null) : null, at);
    };

    const onLeave = () => {
      pending = null;
      live.current.setHoverId(null);
      canvas.style.cursor = "";
      showTip(null);
    };

    const onDown = (event: PointerEvent) => {
      if (event.target !== canvas || !isSelectionPress(event)) return;
      const at = local(event);
      taps.down(event.pointerId, pointerKind(event.pointerType), at.x, at.y, event.timeStamp);
    };
    const onMove = (event: PointerEvent) => {
      const at = local(event);
      taps.move(event.pointerId, at.x, at.y);
      // Hover is a mouse refinement, and never while dragging the model round.
      if (event.target !== canvas || !canHover(event.pointerType) || taps.pressed) {
        if (taps.pressed) showTip(null);
        return;
      }
      pending = at;
      if (!frame) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (pending) hoverAt(pending);
        });
      }
    };
    const onUp = (event: PointerEvent) => {
      const at = local(event);
      const tap = taps.up(event.pointerId, at.x, at.y, event.timeStamp);
      if (tap) {
        const hit = engine.pickFloor(tap.x, tap.y);
        if (hit?.selectable) live.current.dispatch({ type: "select-floor", floorId: hit.id }, "model");
      }
      // The pointer has not moved since the press, so nothing else would refresh the hover:
      // after a drag the model has turned under it, and after a touch there is no hover at all.
      if (event.target === canvas && canHover(event.pointerType) && !taps.pressed) hoverAt(at);
      else if (!canHover(event.pointerType)) onLeave();
    };
    const onCancel = (event: PointerEvent) => taps.cancel(event.pointerId);
    const onKey = (event: KeyboardEvent) => {
      if (event.target !== canvas) return;
      // Arrow keys already orbit the model; floors take the page keys.
      if (event.key === "PageUp" || event.key === "PageDown") {
        const next = stepFloor(live.current.experience, live.current.selectedId, event.key === "PageUp" ? 1 : -1);
        if (next) live.current.dispatch({ type: "select-floor", floorId: next }, "model");
        event.preventDefault();
      } else if (event.key === "Escape" && live.current.selectedId) {
        live.current.onClear();
        event.preventDefault();
      }
    };

    section.addEventListener("pointerdown", onDown);
    section.addEventListener("pointermove", onMove);
    section.addEventListener("pointerup", onUp);
    section.addEventListener("pointercancel", onCancel);
    canvas.addEventListener("pointerleave", onLeave);
    section.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      section.removeEventListener("pointerdown", onDown);
      section.removeEventListener("pointermove", onMove);
      section.removeEventListener("pointerup", onUp);
      section.removeEventListener("pointercancel", onCancel);
      canvas.removeEventListener("pointerleave", onLeave);
      section.removeEventListener("keydown", onKey);
      canvas.style.cursor = "";
    };
  }, [engine, ready, floors]);

  const selected = floors.find((f) => f.id === selection.floorId) ?? null;
  const elevation = selected ? floorElevation(selected, experience.elevations) : null;

  return (
    <div ref={anchorRef} className="pointer-events-none absolute inset-0 overflow-hidden" data-floor-layer={ready ? "ready" : "waiting"}>
      <p ref={tipRef} hidden aria-hidden className="absolute left-0 top-0 z-10 whitespace-nowrap rounded-full bg-black/75 px-2.5 py-1 text-[11px] font-semibold text-white shadow-lg" />
      {ready && (
        <div className="pointer-events-auto absolute left-3 top-3 z-[2] flex max-w-[calc(100%-13rem)] items-center gap-1 rounded-2xl bg-[var(--glass-strong)] py-1 pl-3 pr-1 text-[12px] font-semibold text-foreground shadow-sm backdrop-blur-md lg:top-12" data-selected-floor={selected?.id ?? ""}>
          <Layers className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
          <span className="min-w-0">
            <span className="block truncate">{selected ? selected.label : "Point at a floor"}</span>
            {elevation && <span className="block truncate text-[11px] font-medium text-muted-foreground">{elevation}</span>}
          </span>
          {selected ? (
            <button
              type="button"
              onClick={onClear}
              aria-label="Clear the selected floor and reset the view"
              title="Clear selection"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full hover:bg-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          ) : (
            <span className="pr-2" />
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Every level as a button, top floor first. Always present: it is how a floor
 * is chosen by keyboard, by screen reader, on a phone where a floor is a thin
 * target, and before or without the 3D view.
 */
export function FloorRail({
  floors,
  selectedId,
  hoverId,
  onHover,
  onSelect,
  onClear,
  orientation = "horizontal",
}: {
  floors: readonly ExperienceFloor[];
  selectedId: string | null;
  hoverId: string | null;
  onHover: (id: string | null) => void;
  onSelect: (id: string) => void;
  /** Shows a "Clear selection" button when a floor is selected. */
  onClear?: () => void;
  orientation?: "horizontal" | "vertical";
}) {
  const ordered = [...floors].reverse();
  const vertical = orientation === "vertical";
  return (
    <div className={cn(vertical ? "pointer-events-auto max-h-full overflow-y-auto rounded-2xl bg-[var(--glass-strong)] p-1 shadow-sm backdrop-blur-md [scrollbar-width:none]" : "mt-3 flex flex-wrap items-center gap-x-3 gap-y-2")}>
      <p id={`floor-rail-label-${orientation}`} className={cn("text-[11px] font-semibold uppercase tracking-wide text-muted-foreground", vertical && "sr-only")}>
        Floors
      </p>
      <ul aria-labelledby={`floor-rail-label-${orientation}`} className={cn("flex gap-1", vertical ? "flex-col" : "flex-wrap gap-1.5")}>
        {ordered.map((floor) => {
          const selected = floor.id === selectedId;
          return (
            <li key={floor.id}>
              <button
                type="button"
                disabled={!floor.selectable}
                aria-pressed={floor.selectable ? selected : undefined}
                aria-label={floor.selectable ? floor.label : `${floor.label}: not explorable`}
                title={floor.selectable ? floor.label : `${floor.label}: not explorable`}
                onClick={() => onSelect(floor.id)}
                onPointerEnter={() => floor.selectable && onHover(floor.id)}
                onPointerLeave={() => onHover(null)}
                onFocus={() => floor.selectable && onHover(floor.id)}
                onBlur={() => onHover(null)}
                data-floor-id={floor.id}
                className={cn(
                  "flex items-center justify-center rounded-full border font-semibold tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                  vertical ? "h-9 w-full min-w-11 px-2 text-[12px]" : "h-10 min-w-10 px-3 text-[13px]",
                  selected
                    ? "border-transparent text-[var(--action-ink)] [background:var(--action)]"
                    : floor.id === hoverId
                      ? "border-accent bg-muted text-foreground"
                      : vertical
                        ? "border-transparent bg-transparent text-foreground hover:border-accent"
                        : "border-border bg-transparent text-foreground hover:border-accent",
                  !floor.selectable && "cursor-not-allowed border-dashed text-muted-foreground opacity-60 hover:border-border",
                  !floor.selectable && vertical && "border-border/60",
                )}
              >
                {floor.shortLabel}
              </button>
            </li>
          );
        })}
      </ul>
      {selectedId && onClear && (
        <button
          type="button"
          onClick={onClear}
          className="ml-auto min-h-10 rounded-full px-3 text-[12px] font-semibold text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Clear selection
        </button>
      )}
    </div>
  );
}
