"use client";

import { createContext, useCallback, useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  parseSelection,
  reduceSelection,
  serializeSelection,
  stageOf,
  type ExploreAction,
  type ExploreSelection,
  type ExploreStage,
} from "@/lib/explore/explore-state";
import { floorRingsGeo, type GeoPoint } from "@/lib/explore/floor-geometry";
import type { ExploreExperience } from "@/lib/explore/resolve";
import { trackViewerEvent } from "@/lib/viewer/analytics";

/**
 * The explorer's selection, shared by everything on the page that shows it:
 * the model with its floor layer, the floor plan, and the map scene.
 *
 * The address bar is the store. A selection is read from the query string and
 * written back with pushState, so it survives a reload, can be linked to, and
 * the browser's Back button steps out of a tour to the plan and out of the
 * plan to the building.
 */

export type SelectVia = "model" | "list" | "plan" | "map";

/** Where the model stands in the map scene: the same anchor and heading its overlay uses. */
export type MapPlacement = { anchor: { lat: number; lng: number }; headingDeg: number };

/** The selected floor's outline in the map scene: one ring per footprint at its base and its top. */
export type FloorMapOverlay = { floorId: string; label: string; rings: GeoPoint[][] };

type ExploreApi = {
  experience: ExploreExperience;
  selection: ExploreSelection;
  stage: ExploreStage;
  /**
   * Changes the selection. Each change is a history entry, so Back steps out
   * of it; `replace` is for moves within one view (room to room inside a tour)
   * that Back should not walk through one by one.
   */
  dispatch: (action: ExploreAction, via?: SelectVia, options?: { replace?: boolean }) => void;
  /** The floor the pointer is over, on the model or in the list. Not part of the URL. */
  hoverId: string | null;
  setHoverId: (id: string | null) => void;
  mapOverlay: FloorMapOverlay | null;
  /** Where the model stands in the map scene, or null without one. */
  placement: MapPlacement | null;
};

const ExploreContext = createContext<ExploreApi | null>(null);

const URL_EVENT = "aarvasa:explore-url";

function subscribeToUrl(onChange: () => void): () => void {
  window.addEventListener("popstate", onChange);
  window.addEventListener(URL_EVENT, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(URL_EVENT, onChange);
  };
}
const readSearch = () => window.location.search;
const serverSearch = () => "";

export function ExploreProvider({
  experience,
  analyticsId,
  placement = null,
  children,
}: {
  experience: ExploreExperience;
  /** Project slug, for analytics only. */
  analyticsId: string;
  placement?: MapPlacement | null;
  children: ReactNode;
}) {
  const search = useSyncExternalStore(subscribeToUrl, readSearch, serverSearch);
  const selection = useMemo(() => parseSelection(search, experience), [search, experience]);
  const [hoverId, setHoverId] = useState<string | null>(null);

  const dispatch = useCallback(
    (action: ExploreAction, via?: SelectVia, options?: { replace?: boolean }) => {
      // Read at the moment of the action, so two quick actions never work from a stale render.
      const current = parseSelection(window.location.search, experience);
      const next = reduceSelection(current, action, experience);
      if (next.floorId === current.floorId && next.unitId === current.unitId && next.view === current.view && next.roomId === current.roomId) return;
      const url = `${window.location.pathname}${serializeSelection(next, window.location.search)}${window.location.hash}`;
      if (options?.replace) window.history.replaceState(null, "", url);
      else window.history.pushState(null, "", url);
      window.dispatchEvent(new Event(URL_EVENT));

      if (action.type === "select-floor" && next.floorId) trackViewerEvent("floor_selected", { project: analyticsId, floorId: next.floorId, via });
      if (action.type === "select-unit" && next.unitId) trackViewerEvent("unit_selected", { project: analyticsId, floorId: next.floorId ?? undefined, unitId: next.unitId, via });
      if (action.type === "open-view" && next.unitId && next.view !== "plan") {
        trackViewerEvent("unit_view_opened", { project: analyticsId, unitId: next.unitId, unitView: next.view });
      }
    },
    [experience, analyticsId],
  );

  const mapOverlay = useMemo<FloorMapOverlay | null>(() => {
    if (!placement || !selection.floorId) return null;
    const floor = experience.floors.find((f) => f.id === selection.floorId);
    if (!floor?.band) return null;
    return {
      floorId: floor.id,
      label: floor.label,
      rings: [...floorRingsGeo(placement, experience.frame, floor.band, floor.band.baseM), ...floorRingsGeo(placement, experience.frame, floor.band, floor.band.topM)],
    };
  }, [placement, selection.floorId, experience]);

  const value = useMemo<ExploreApi>(
    () => ({ experience, selection, stage: stageOf(selection), dispatch, hoverId, setHoverId, mapOverlay, placement }),
    [experience, selection, dispatch, hoverId, mapOverlay, placement],
  );
  return <ExploreContext.Provider value={value}>{children}</ExploreContext.Provider>;
}

export function useExplore(): ExploreApi {
  const api = useContext(ExploreContext);
  if (!api) throw new Error("useExplore must be used inside an ExploreProvider");
  return api;
}

/** The explorer, or null on a page that has none. For components that work either way. */
export function useOptionalExplore(): ExploreApi | null {
  return useContext(ExploreContext);
}

/** The selected floor's outline for the map scene, or null — including on every page without an explorer. */
export function useFloorMapOverlay(): FloorMapOverlay | null {
  return useContext(ExploreContext)?.mapOverlay ?? null;
}
