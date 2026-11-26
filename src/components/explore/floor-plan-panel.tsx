"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { Box, Compass, Maximize, Minus, Plus } from "lucide-react";
import { formatCurrency } from "@/lib/currency";
import { cn } from "@/lib/utils";
import { clampView, clientToPlan, FIT_VIEW, labelPoint, panBy, PLAN_ZOOM, viewBox, zoomAt, zoomCentered, type PlanView } from "@/lib/explore/plan-geometry";
import { EXPLORE_UNAVAILABLE, type ExperienceFloor, type ExperiencePlan, type ExperienceUnit } from "@/lib/explore/resolve";
import { useExplore } from "./explore-context";

/**
 * A floor's plan, with its homes selectable.
 *
 * The unit outlines are drawn from the manifest's polygons over the plan
 * drawing (when there is one to show), so what can be clicked is exactly what
 * was mapped. The list beside the plan offers the same homes to the keyboard
 * and to screen readers, and is the whole interface where a floor has no plan.
 *
 * Figures shown for a home are its TYPE's, from the project's own inventory:
 * this panel has no per-home area or price, and says so.
 */
export function FloorPlanPanel({ floor }: { floor: ExperienceFloor }) {
  const { experience, selection, dispatch } = useExplore();
  const plan = experience.plans.find((p) => p.id === floor.planId) ?? null;
  const units = useMemo(() => experience.units.filter((u) => u.floorId === floor.id), [experience.units, floor.id]);
  const selected = units.find((u) => u.id === selection.unitId) ?? null;
  const headingId = useId();

  return (
    <section aria-labelledby={headingId}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 id={headingId} className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
          Floor plan
        </h4>
        <p className="text-[12px] text-muted-foreground">
          {units.length > 0 ? `${units.length} ${units.length === 1 ? "home" : "homes"} mapped` : "No homes mapped"}
        </p>
      </div>
      {floor.note && <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{floor.note}</p>}

      {plan ? (
        <PlanCanvas
          key={plan.id}
          plan={plan}
          units={units}
          selectedId={selected?.id ?? null}
          onSelect={(unitId) => dispatch({ type: "select-unit", unitId }, "plan")}
        />
      ) : (
        <Unavailable title="Floor plan not available">{floor.planUnavailable ?? EXPLORE_UNAVAILABLE.plan}</Unavailable>
      )}

      {plan && units.length === 0 && <Unavailable title="No homes to select">{EXPLORE_UNAVAILABLE.units}</Unavailable>}

      {units.length > 0 && (
        <UnitList units={units} selectedId={selected?.id ?? null} onSelect={(unitId) => dispatch({ type: "select-unit", unitId }, "list")} />
      )}

      {selected && <UnitCard unit={selected} />}
    </section>
  );
}

function Unavailable({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div role="status" className="mt-3 rounded-xl border border-dashed border-border px-4 py-5 text-center">
      <p className="text-sm font-semibold text-foreground">{title}</p>
      <p className="mx-auto mt-1 max-w-[46ch] text-[12.5px] leading-relaxed text-muted-foreground">{children}</p>
    </div>
  );
}

/** Pan distance per arrow key press, as a fraction of what is visible. */
const KEY_PAN = 0.15;
/** A drag shorter than this still counts as a click on a unit. */
const CLICK_SLOP_PX = 6;

function PlanCanvas({
  plan,
  units,
  selectedId,
  onSelect,
}: {
  plan: ExperiencePlan;
  units: readonly ExperienceUnit[];
  selectedId: string | null;
  onSelect: (unitId: string) => void;
}) {
  const size = useMemo(() => ({ width: plan.width, height: plan.height }), [plan.width, plan.height]);
  const [view, setView] = useState<PlanView>(FIT_VIEW);
  const [imageFailed, setImageFailed] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({ travelled: 0, pinch: 0 });
  const zoomed = view.zoom > PLAN_ZOOM.min + 1e-6;

  const unitBySlot = useMemo(() => new Map(units.map((u) => [u.slotId, u])), [units]);
  const labels = useMemo(() => new Map(plan.slots.map((s) => [s.id, labelPoint(s.polygon)])), [plan.slots]);
  // Label size follows the plan, not the zoom: a zoomed-in label stays the same size on the drawing.
  const fontSize = Math.max(plan.width, plan.height) / 32;

  const toPlan = useCallback(
    (clientX: number, clientY: number, from: PlanView) => {
      const rect = svgRef.current?.getBoundingClientRect();
      if (!rect) return [0, 0] as const;
      return clientToPlan(from, size, { width: rect.width, height: rect.height }, clientX - rect.left, clientY - rect.top);
    },
    [size],
  );

  // Wheel zoom only with Ctrl/⌘ (which is also what a trackpad pinch sends), so
  // the page still scrolls past the plan. Attached natively to be non-passive.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      setView((current) => {
        const [px, py] = toPlan(event.clientX, event.clientY, current);
        return zoomAt(current, size, Math.exp(-event.deltaY * 0.01), px, py);
      });
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [size, toPlan]);

  const onPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 1) gesture.current = { travelled: 0, pinch: 0 };
  };
  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const previous = pointers.current.get(event.pointerId);
    if (!previous) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;

    if (pointers.current.size === 1) {
      const dx = event.clientX - previous.x;
      const dy = event.clientY - previous.y;
      gesture.current.travelled += Math.hypot(dx, dy);
      if (!zoomed || gesture.current.travelled < CLICK_SLOP_PX) return;
      // Capture only once it is a drag, so a plain click still reaches the unit under it.
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId);
      setView((current) => {
        const scale = Math.min(rect.width / (size.width / current.zoom), rect.height / (size.height / current.zoom)) || 1;
        return panBy(current, size, -dx / scale, -dy / scale);
      });
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const spread = Math.hypot(a.x - b.x, a.y - b.y);
      gesture.current.travelled += CLICK_SLOP_PX;
      if (gesture.current.pinch > 0 && spread > 0) {
        const factor = spread / gesture.current.pinch;
        setView((current) => {
          const [px, py] = toPlan((a.x + b.x) / 2, (a.y + b.y) / 2, current);
          return zoomAt(current, size, factor, px, py);
        });
      }
      gesture.current.pinch = spread;
    }
  };
  const onPointerEnd = (event: ReactPointerEvent<SVGSVGElement>) => {
    pointers.current.delete(event.pointerId);
    gesture.current.pinch = 0;
  };

  const select = (unitId: string) => {
    // The end of a pan or a pinch is not a click on whatever is under the finger.
    if (gesture.current.travelled >= CLICK_SLOP_PX) return;
    onSelect(unitId);
  };

  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    // Keys pressed on a unit belong to the unit.
    if (event.target !== event.currentTarget) return;
    const stepX = (size.width / view.zoom) * KEY_PAN;
    const stepY = (size.height / view.zoom) * KEY_PAN;
    const next =
      event.key === "+" || event.key === "="
        ? zoomCentered(view, size, PLAN_ZOOM.step)
        : event.key === "-" || event.key === "_"
          ? zoomCentered(view, size, 1 / PLAN_ZOOM.step)
          : event.key === "0"
            ? FIT_VIEW
            : event.key === "ArrowLeft"
              ? panBy(view, size, -stepX, 0)
              : event.key === "ArrowRight"
                ? panBy(view, size, stepX, 0)
                : event.key === "ArrowUp"
                  ? panBy(view, size, 0, -stepY)
                  : event.key === "ArrowDown"
                    ? panBy(view, size, 0, stepY)
                    : null;
    if (!next) return;
    event.preventDefault();
    setView(clampView(next, size));
  };

  return (
    <div className="mt-3">
      <div className="relative overflow-hidden rounded-xl border border-border bg-muted">
        <svg
          ref={svgRef}
          viewBox={viewBox(view, size)}
          preserveAspectRatio="xMidYMid meet"
          role="group"
          aria-label={`${plan.label}. ${plan.alt} Use plus and minus to zoom and the arrow keys to move.`}
          tabIndex={0}
          data-plan-id={plan.id}
          data-plan-zoom={view.zoom.toFixed(2)}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onKeyDown={onKeyDown}
          className={cn(
            "block aspect-[4/3] w-full select-none outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            // Fitted, a finger still scrolls the page; zoomed in, it moves the plan.
            zoomed ? "cursor-grab touch-none active:cursor-grabbing" : "touch-pan-y",
          )}
        >
          {plan.imageUrl && !imageFailed && (
            <image href={plan.imageUrl} x={0} y={0} width={plan.width} height={plan.height} preserveAspectRatio="none" onError={() => setImageFailed(true)} />
          )}
          {plan.slots.map((slot) => {
            const unit = unitBySlot.get(slot.id);
            const points = slot.polygon.map(([x, y]) => `${x},${y}`).join(" ");
            const [lx, ly] = labels.get(slot.id) ?? [0, 0];
            const isSelected = unit !== undefined && unit.id === selectedId;
            if (!unit) {
              return <polygon key={slot.id} points={points} className="fill-transparent stroke-border" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeDasharray="4 4" />;
            }
            return (
              <g key={slot.id}>
                <polygon
                  points={points}
                  role="button"
                  tabIndex={0}
                  aria-label={`${unit.label}, ${unit.type.label}`}
                  aria-pressed={isSelected}
                  data-unit-id={unit.id}
                  onClick={() => select(unit.id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onSelect(unit.id);
                    }
                  }}
                  vectorEffect="non-scaling-stroke"
                  strokeWidth={isSelected ? 3 : 1.5}
                  className={cn(
                    "cursor-pointer outline-none transition-[fill-opacity] motion-reduce:transition-none",
                    isSelected
                      ? "fill-accent stroke-accent [fill-opacity:0.45]"
                      : "fill-accent stroke-foreground [fill-opacity:0.08] hover:[fill-opacity:0.25] focus-visible:stroke-ring focus-visible:[fill-opacity:0.3]",
                  )}
                />
                <text
                  x={lx}
                  y={ly}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={fontSize}
                  fontWeight={700}
                  className="pointer-events-none fill-foreground stroke-background [paint-order:stroke]"
                  strokeWidth={fontSize / 5}
                >
                  {unit.label}
                </text>
              </g>
            );
          })}
        </svg>

        <div role="toolbar" aria-label="Plan zoom" className="absolute right-2 top-2 flex gap-1 rounded-full bg-[var(--glass-strong)] p-1 backdrop-blur-md">
          <PlanButton label="Zoom in" disabled={view.zoom >= PLAN_ZOOM.max} onClick={() => setView((v) => zoomCentered(v, size, PLAN_ZOOM.step))}>
            <Plus className="h-4 w-4" aria-hidden />
          </PlanButton>
          <PlanButton label="Zoom out" disabled={!zoomed} onClick={() => setView((v) => zoomCentered(v, size, 1 / PLAN_ZOOM.step))}>
            <Minus className="h-4 w-4" aria-hidden />
          </PlanButton>
          <PlanButton label="Fit the whole plan" disabled={!zoomed} onClick={() => setView(FIT_VIEW)}>
            <Maximize className="h-4 w-4" aria-hidden />
          </PlanButton>
        </div>
      </div>
      <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted-foreground">
        {plan.label}
        {plan.imageUrl && imageFailed ? " · The drawing could not be loaded; unit outlines are shown on their own." : ""}
        {plan.metresPerUnit === null ? " · Not to a stated scale." : ""}
      </p>
    </div>
  );
}

function PlanButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="flex h-9 w-9 items-center justify-center rounded-full text-foreground transition-colors hover:bg-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
    >
      {children}
    </button>
  );
}

/** The same homes as the plan, as plain buttons: the route for keyboards and screen readers. */
function UnitList({ units, selectedId, onSelect }: { units: readonly ExperienceUnit[]; selectedId: string | null; onSelect: (unitId: string) => void }) {
  const labelId = useId();
  return (
    <div className="mt-3">
      <p id={labelId} className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        Homes on this floor
      </p>
      <ul aria-labelledby={labelId} className="mt-1.5 flex flex-wrap gap-1.5">
        {units.map((unit) => (
          <li key={unit.id}>
            <button
              type="button"
              aria-pressed={unit.id === selectedId}
              onClick={() => onSelect(unit.id)}
              data-unit-button={unit.id}
              className={cn(
                "flex min-h-10 flex-col items-start justify-center rounded-xl border px-3 py-1 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
                unit.id === selectedId ? "border-transparent text-[var(--action-ink)] [background:var(--action)]" : "border-border text-foreground hover:border-accent",
              )}
            >
              <span className="text-[13px] font-semibold">{unit.label}</span>
              <span className={cn("text-[11px]", unit.id === selectedId ? "opacity-80" : "text-muted-foreground")}>{unit.type.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function UnitCard({ unit }: { unit: ExperienceUnit }) {
  const { experience, dispatch } = useExplore();
  const { type } = unit;
  const area = type.minSqft === type.maxSqft ? `${type.minSqft.toLocaleString("en-IN")} sq.ft` : `${type.minSqft.toLocaleString("en-IN")}–${type.maxSqft.toLocaleString("en-IN")} sq.ft`;
  const price =
    type.fromPrice === type.toPrice
      ? formatCurrency(type.fromPrice, experience.currency)
      : `${formatCurrency(type.fromPrice, experience.currency)} – ${formatCurrency(type.toPrice, experience.currency)}`;

  return (
    <div className="mt-3 rounded-xl border border-border p-3" data-selected-unit={unit.id}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p className="text-base font-semibold text-foreground">{unit.label}</p>
        <p className="text-[13px] text-muted-foreground">{type.label}</p>
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
        <dt className="text-muted-foreground">Area for this type</dt>
        <dd className="text-right font-medium tabular-nums text-foreground">{area}</dd>
        <dt className="text-muted-foreground">Price for this type</dt>
        <dd className="text-right font-medium tabular-nums text-foreground">{price}</dd>
      </dl>
      <p className="mt-2 text-[11.5px] leading-relaxed text-muted-foreground">
        These are the range for {type.label.toLowerCase()} homes in {experience.projectName}, not this home’s own figures. Confirm its area, price and availability with the developer.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {unit.tour ? (
          <button
            type="button"
            onClick={() => dispatch({ type: "open-view", view: "tour", roomId: unit.tour?.tour.startSceneId })}
            className="inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-[13px] font-semibold text-[var(--action-ink)] [background:var(--action)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Compass className="h-4 w-4" aria-hidden />
            Open 360° tour
          </button>
        ) : (
          <p role="status" className="flex min-h-10 items-center rounded-full border border-dashed border-border px-4 text-[12.5px] text-muted-foreground" data-tour-unavailable>
            {unit.tourUnavailable ?? EXPLORE_UNAVAILABLE.tour}
          </p>
        )}
        {unit.dollhouse && (
          <button
            type="button"
            onClick={() => dispatch({ type: "open-view", view: "dollhouse" })}
            className="inline-flex min-h-10 items-center gap-2 rounded-full border border-border px-4 text-[13px] font-semibold text-foreground hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Box className="h-4 w-4" aria-hidden />
            Dollhouse view
          </button>
        )}
      </div>
      {unit.tour && unit.tour.tour.scenes.length > 1 && (
        <div className="mt-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Rooms in the 360° tour</p>
          <ul className="mt-1.5 flex flex-wrap gap-1.5">
            {unit.tour.tour.scenes.map((scene) => (
              <li key={scene.id}>
                <button
                  type="button"
                  onClick={() => dispatch({ type: "open-view", view: "tour", roomId: scene.id })}
                  data-room-button={scene.id}
                  className="min-h-9 rounded-full border border-border px-3 text-[12px] font-semibold text-foreground hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {scene.title}
                </button>
              </li>
            ))}
          </ul>
          {unit.tour.tour.placeholder && (
            <p className="mt-1.5 text-[11.5px] text-muted-foreground">Generated sample rooms, not photographs of this or any home.</p>
          )}
        </div>
      )}
    </div>
  );
}
