"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Compass, DoorOpen } from "lucide-react";
import { Aarvasa3DViewer } from "@/components/viewer/aarvasa-3d-viewer";
import { cn } from "@/lib/utils";
import { roomAreaM2 } from "@/lib/explore/dollhouse-geometry";
import { canHover, isSelectionPress, pointerKind, TapTracker } from "@/lib/explore/gesture";
import type { ExperienceDollhouse, ExperienceUnit } from "@/lib/explore/resolve";
import type { ViewerEngine, ViewerFloorLayer, ViewerLighting, ViewerMaterialLook, ViewerSource, ViewerStatus } from "@/lib/viewer/types";
import { useExplore } from "./explore-context";

/**
 * Daylight with shadows on the open rooms, as a dollhouse is lit from above. The
 * environment is the warm "interior" one: a blue exterior sky tinted every white
 * surface of the rooms. The model carries baked ambient occlusion for corners and
 * contact shadows, so the flat ambient term stays low.
 */
const DOLLHOUSE_LIGHTING: ViewerLighting = {
  keyPitchDeg: 62,
  keyYawDeg: 35,
  intensity: 1.5,
  ambient: 0.38,
  shadows: true,
  toneMapping: "aces",
  ground: true,
  environment: "interior",
  environmentIntensity: 1.1,
};

const DOLLHOUSE_MATERIAL_LOOKS: readonly ViewerMaterialLook[] = [
  { material: "glass-export", opacity: 0.25, roughness: 0.04, metalness: 0 },
  { material: "mirror-export", roughness: 0.02, metalness: 0.95 },
  { material: "metal-bronze", roughness: 0.25, metalness: 0.85 },
  { material: "steel", roughness: 0.18, metalness: 0.9 },
  { material: "marble", roughness: 0.14, metalness: 0 },
  { material: "stone-white", roughness: 0.16, metalness: 0 },
  { material: "floor-oak-0", roughness: 0.35, metalness: 0 },
  { material: "floor-oak-1", roughness: 0.35, metalness: 0 },
  { material: "floor-tile-2", roughness: 0.22, metalness: 0 },
  { material: "hob-glass", opacity: 0.85, roughness: 0.05, metalness: 0.6 },
  { material: "tv-black", roughness: 0.08, metalness: 0.2 },
  { material: "frame-dark-metal", roughness: 0.25, metalness: 0.75 },
];

/**
 * Explore apartment: the home as a furnished, roofless 3D model to orbit and
 * zoom, its rooms selectable — hover one to highlight it, tap or click it to
 * step into that room's 360° view.
 *
 * Rooms are picked with the same volume picking as floors (the engine's floor
 * layer), from the dollhouse's own room outlines, so what lights up is exactly
 * the room that opens. The room list beside it is the keyboard and
 * screen-reader route, and the fallback before the model has loaded.
 */
export function UnitDollhouse3D({ unit, dollhouse, onBack }: { unit: ExperienceUnit; dollhouse: ExperienceDollhouse; onBack: () => void }) {
  const { dispatch } = useExplore();
  const [hoverId, setHoverId] = useState<string | null>(null);
  const tourRooms = useMemo(() => new Set(unit.tour?.tour.scenes.map((s) => s.id) ?? []), [unit.tour]);
  const source = useMemo<ViewerSource>(
    () => ({ kind: "model", url: dollhouse.modelUrl ?? "", initialView: { yawDeg: 30, pitchDeg: 56, distanceFactor: 2.15 }, mobileInitialView: { yawDeg: 30, pitchDeg: 60, distanceFactor: 2.6 } }),
    [dollhouse.modelUrl],
  );
  // Thin floor-level volumes: picked through furniture and walls from above, and lit as a glow on the floor.
  const layer = useMemo<ViewerFloorLayer>(
    () => ({ volumes: dollhouse.rooms.map((room) => ({ id: room.id, selectable: true, footprints: [room.polygonM], y0: 0, y1: 0.06 })) }),
    [dollhouse.rooms],
  );
  const openRoom = (roomId: string) => {
    if (tourRooms.has(roomId)) dispatch({ type: "open-view", view: "tour", roomId });
  };
  const total = dollhouse.rooms.reduce((sum, room) => sum + roomAreaM2(room.polygonM), 0);

  return (
    <div data-unit-dollhouse={unit.id} data-dollhouse-kind="3d">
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
          {unit.label} · {dollhouse.rooms.length} rooms · {total.toFixed(1)} m² of floor · {dollhouse.ceilingHeightM.toFixed(2)} m ceiling
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Aarvasa3DViewer
          className="aspect-auto max-sm:h-[62svh] max-sm:min-h-[380px] sm:aspect-auto sm:h-[min(64svh,560px)] sm:min-h-[360px] lg:h-[min(80vh,820px)]"
          label={`${unit.label}, 3D dollhouse`}
          source={source}
          loadOn="visible"
          lighting={DOLLHOUSE_LIGHTING}
          overlay={(engine, status) => (
            <RoomPickOverlay engine={engine} status={status} layer={layer} rooms={dollhouse.rooms} hoverId={hoverId} onHover={setHoverId} onPick={openRoom} canOpen={(id) => tourRooms.has(id)} />
          )}
        />
        <aside aria-label="Rooms" className="rounded-2xl border border-border bg-background/60 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Rooms</p>
          <ul className="mt-2 space-y-1.5">
            {dollhouse.rooms.map((room) => {
              const canOpen = tourRooms.has(room.id);
              return (
                <li key={room.id}>
                  <button
                    type="button"
                    onClick={() => openRoom(room.id)}
                    onPointerEnter={() => setHoverId(room.id)}
                    onPointerLeave={() => setHoverId(null)}
                    onFocus={() => setHoverId(room.id)}
                    onBlur={() => setHoverId(null)}
                    disabled={!canOpen}
                    data-dollhouse-room={room.id}
                    className={cn(
                      "flex min-h-11 w-full items-center gap-2 rounded-xl border px-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default",
                      room.id === hoverId ? "border-accent bg-muted" : "border-border",
                    )}
                  >
                    <DoorOpen className="h-4 w-4 shrink-0 text-accent" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-foreground">{room.name}</span>
                      <span className="block text-[11.5px] text-muted-foreground">{roomAreaM2(room.polygonM).toFixed(1)} m²</span>
                    </span>
                    {canOpen ? (
                      <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-accent">
                        <Compass className="h-3.5 w-3.5" aria-hidden />
                        360°
                      </span>
                    ) : (
                      <span className="text-[11px] text-muted-foreground">No 360° view</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          <p role="note" className="mt-3 text-[11.5px] leading-relaxed text-muted-foreground">
            {dollhouse.synthetic
              ? "Synthetic sample flat: invented room sizes and generic furniture, not a real home."
              : `Room outlines and ceiling height from: ${dollhouse.source} Furniture is illustrative.`}
          </p>
        </aside>
      </div>
    </div>
  );
}

function RoomPickOverlay({
  engine,
  status,
  layer,
  rooms,
  hoverId,
  onHover,
  onPick,
  canOpen,
}: {
  engine: ViewerEngine;
  status: ViewerStatus;
  layer: ViewerFloorLayer;
  rooms: ExperienceDollhouse["rooms"];
  hoverId: string | null;
  onHover: (id: string | null) => void;
  onPick: (id: string) => void;
  canOpen: (id: string) => boolean;
}) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const tipRef = useRef<HTMLParagraphElement>(null);
  const ready = status === "ready";
  const live = useRef({ onHover, onPick, canOpen, rooms });
  useEffect(() => {
    live.current = { onHover, onPick, canOpen, rooms };
  });

  useEffect(() => {
    engine.setFloorLayer(layer);
    return () => engine.setFloorLayer(null);
  }, [engine, layer]);
  useEffect(() => {
    engine.setMaterialLooks(DOLLHOUSE_MATERIAL_LOOKS);
    return () => engine.setMaterialLooks(null);
  }, [engine]);
  useEffect(() => {
    engine.setFloorHighlight({ hoverId, selectedId: null });
  }, [engine, hoverId]);

  useEffect(() => {
    const section = anchorRef.current?.closest("section");
    const canvas = section?.querySelector("canvas");
    if (!section || !canvas || !ready) return;
    const taps = new TapTracker();
    let frame = 0;
    const local = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    const tip = (text: string | null, at?: { x: number; y: number }) => {
      const el = tipRef.current;
      if (!el) return;
      el.hidden = text === null;
      if (text !== null && at) {
        el.textContent = text;
        el.style.transform = `translate(${Math.round(at.x + 14)}px, ${Math.round(at.y + 14)}px)`;
      }
    };
    const hoverAt = (at: { x: number; y: number }) => {
      const hit = engine.pickFloor(at.x, at.y);
      live.current.onHover(hit?.id ?? null);
      canvas.style.cursor = hit && live.current.canOpen(hit.id) ? "pointer" : "";
      const room = hit ? live.current.rooms.find((r) => r.id === hit.id) : undefined;
      tip(room ? (live.current.canOpen(room.id) ? `${room.name} · open 360°` : room.name) : null, at);
    };
    const leave = () => {
      cancelAnimationFrame(frame);
      live.current.onHover(null);
      canvas.style.cursor = "";
      tip(null);
    };
    const onDown = (e: PointerEvent) => {
      if (e.target !== canvas || !isSelectionPress(e)) return;
      const at = local(e);
      taps.down(e.pointerId, pointerKind(e.pointerType), at.x, at.y, e.timeStamp);
    };
    const onMove = (e: PointerEvent) => {
      const at = local(e);
      taps.move(e.pointerId, at.x, at.y);
      if (e.target !== canvas || !canHover(e.pointerType) || taps.pressed) {
        if (taps.pressed) tip(null);
        return;
      }
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => hoverAt(at));
    };
    const onUp = (e: PointerEvent) => {
      const at = local(e);
      const tap = taps.up(e.pointerId, at.x, at.y, e.timeStamp);
      if (!tap) return;
      const hit = engine.pickFloor(tap.x, tap.y);
      if (hit) live.current.onPick(hit.id);
    };
    const onCancel = (e: PointerEvent) => taps.cancel(e.pointerId);
    section.addEventListener("pointerdown", onDown);
    section.addEventListener("pointermove", onMove);
    section.addEventListener("pointerup", onUp);
    section.addEventListener("pointercancel", onCancel);
    canvas.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(frame);
      section.removeEventListener("pointerdown", onDown);
      section.removeEventListener("pointermove", onMove);
      section.removeEventListener("pointerup", onUp);
      section.removeEventListener("pointercancel", onCancel);
      canvas.removeEventListener("pointerleave", leave);
      canvas.style.cursor = "";
    };
  }, [engine, ready]);

  return (
    <div ref={anchorRef} className="pointer-events-none absolute inset-0 overflow-hidden" data-room-layer={ready ? "ready" : "waiting"}>
      <p ref={tipRef} hidden aria-hidden className="absolute left-0 top-0 z-10 whitespace-nowrap rounded-full bg-black/75 px-2.5 py-1 text-[11px] font-semibold text-white shadow-lg" />
      {ready && (
        <p className="absolute bottom-16 left-3 z-[2] rounded-full bg-[var(--glass-strong)] px-3 py-1.5 text-[12px] font-semibold text-foreground backdrop-blur-md sm:bottom-auto sm:top-3 lg:top-12">
          Tap a room to step inside
        </p>
      )}
    </div>
  );
}
