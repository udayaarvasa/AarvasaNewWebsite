"use client";

import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { ArrowLeft, RotateCcw, RotateCw } from "lucide-react";
import { dollhouseScene } from "@/lib/explore/dollhouse-geometry";
import type { ExperienceDollhouse, ExperienceUnit } from "@/lib/explore/resolve";

const TURN_DEG = 30;
const OPENING_YAW = 35;

/**
 * Dollhouse view: a home's measured shell, turned by hand.
 *
 * It draws what the shell states and nothing else — each room's outline at its
 * true size, walls at the stated ceiling height, and each room's floor area
 * computed from that outline. No furniture, openings or finishes: none of them
 * are in the data, so none of them are drawn.
 *
 * This is the boundary a richer 3D shell would sit behind. A project gets a
 * dollhouse by adding an `ExploreDollhouse` with established evidence to its
 * manifest; without one this component is never mounted.
 */
export function UnitDollhouse({ unit, dollhouse, onBack }: { unit: ExperienceUnit; dollhouse: ExperienceDollhouse; onBack: () => void }) {
  const [yaw, setYaw] = useState(OPENING_YAW);
  const drag = useRef<{ id: number; x: number } | null>(null);
  const scene = useMemo(() => dollhouseScene(dollhouse, yaw), [dollhouse, yaw]);
  const total = scene.floors.reduce((sum, room) => sum + room.areaM2, 0);

  const { bounds } = scene;
  const margin = Math.max(bounds.width, bounds.height) * 0.08;
  const box = `${bounds.minX - margin} ${bounds.minY - margin} ${bounds.width + margin * 2} ${bounds.height + margin * 2}`;
  const fontSize = Math.max(bounds.width, bounds.height) / 34;
  const path = (points: [number, number][]) => points.map(([x, y]) => `${x},${y}`).join(" ");

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    drag.current = { id: event.pointerId, x: event.clientX };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    const dx = event.clientX - drag.current.x;
    drag.current.x = event.clientX;
    setYaw((value) => value + dx * 0.4);
  };
  const onPointerEnd = () => {
    drag.current = null;
  };
  const onKeyDown = (event: KeyboardEvent<SVGSVGElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    setYaw((value) => value + (event.key === "ArrowLeft" ? -TURN_DEG / 2 : TURN_DEG / 2));
  };

  return (
    <div data-unit-dollhouse={unit.id}>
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
          {unit.label} · {scene.floors.length} rooms · {total.toFixed(1)} m² of floor · {dollhouse.ceilingHeightM.toFixed(2)} m ceiling
        </p>
      </div>

      <div className="relative overflow-hidden rounded-2xl border border-border bg-muted">
        <svg
          viewBox={box}
          role="img"
          tabIndex={0}
          aria-label={`Dollhouse view of ${unit.label}: ${scene.floors.map((room) => `${room.name}, ${room.areaM2.toFixed(1)} square metres`).join("; ")}. Drag or use the left and right arrow keys to turn it.`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onKeyDown={onKeyDown}
          className="block aspect-[4/3] w-full cursor-grab touch-pan-y select-none outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:cursor-grabbing sm:aspect-video"
        >
          {scene.floors.map((room) => (
            <polygon key={room.id} points={path(room.points)} className="fill-background stroke-foreground" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
          ))}
          {/* Far walls solid, near walls see-through, so the rooms stay readable from any side. */}
          {scene.walls.map((wall, index) => (
            <polygon
              key={index}
              points={path(wall.points)}
              className={wall.near ? "fill-accent stroke-foreground [fill-opacity:0.06] [stroke-opacity:0.45]" : "fill-accent stroke-foreground [fill-opacity:0.3]"}
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {scene.floors.map((room) => (
            <text key={room.id} x={room.label[0]} y={room.label[1]} textAnchor="middle" fontSize={fontSize} className="pointer-events-none fill-foreground stroke-background [paint-order:stroke]" strokeWidth={fontSize / 5}>
              <tspan x={room.label[0]} fontWeight={700}>
                {room.name}
              </tspan>
              <tspan x={room.label[0]} dy={fontSize * 1.25}>
                {room.areaM2.toFixed(1)} m²
              </tspan>
            </text>
          ))}
        </svg>
        <div role="toolbar" aria-label="Turn the dollhouse" className="absolute right-2 top-2 flex gap-1 rounded-full bg-[var(--glass-strong)] p-1 backdrop-blur-md">
          <button type="button" aria-label="Turn left" title="Turn left" onClick={() => setYaw((v) => v - TURN_DEG)} className="flex h-9 w-9 items-center justify-center rounded-full text-foreground hover:bg-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <RotateCcw className="h-4 w-4" aria-hidden />
          </button>
          <button type="button" aria-label="Turn right" title="Turn right" onClick={() => setYaw((v) => v + TURN_DEG)} className="flex h-9 w-9 items-center justify-center rounded-full text-foreground hover:bg-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <RotateCw className="h-4 w-4" aria-hidden />
          </button>
        </div>
      </div>
      <p role="note" className="mt-2 text-[12px] leading-relaxed text-muted-foreground">
        Room outlines and ceiling height only: no furniture, doors, windows or finishes are shown.
        {dollhouse.synthetic ? " This shell is a synthetic test fixture, not a real home." : ` Source: ${dollhouse.source}`}
      </p>
    </div>
  );
}
