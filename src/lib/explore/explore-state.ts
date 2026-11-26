/**
 * Where a visitor is in Building → Floor → Unit → Tour, and how that is kept in
 * the address bar so a selection can be linked to, reloaded and stepped back
 * through.
 *
 * Pure. Every transition is validated against what the gate released, so a
 * hand-edited link can never open a floor, unit or tour that is not there: it
 * falls back to the deepest level that is.
 */

export type ExploreView = "plan" | "tour" | "dollhouse";

export type ExploreSelection = {
  floorId: string | null;
  unitId: string | null;
  view: ExploreView;
  /** The room of the home's tour being looked at. Present only inside a tour, and only for a room the tour has. */
  roomId?: string;
};

export type ExploreStage = "building" | "floor" | "unit" | "tour" | "dollhouse";

/** The parts of an experience the state rules need. */
export type SelectableExperience = {
  floors: readonly { id: string; selectable: boolean }[];
  units: readonly { id: string; floorId: string; tour: unknown | null; dollhouse: unknown | null }[];
};

export const EMPTY_SELECTION: ExploreSelection = { floorId: null, unitId: null, view: "plan" };

export const EXPLORE_PARAMS = { floor: "floor", unit: "unit", view: "view", room: "room" } as const;

/** The rooms of a unit's tour, read structurally so this module needs no tour types. */
function tourRooms(tour: unknown): string[] {
  const scenes = (tour as { tour?: { scenes?: unknown } } | null)?.tour?.scenes;
  return Array.isArray(scenes) ? scenes.flatMap((scene) => (typeof (scene as { id?: unknown })?.id === "string" ? [(scene as { id: string }).id] : [])) : [];
}

export function stageOf(selection: ExploreSelection): ExploreStage {
  if (!selection.floorId) return "building";
  if (!selection.unitId) return "floor";
  return selection.view === "tour" ? "tour" : selection.view === "dollhouse" ? "dollhouse" : "unit";
}

/** Drops anything the experience does not contain. */
export function validateSelection(selection: ExploreSelection, experience: SelectableExperience): ExploreSelection {
  const floor = experience.floors.find((f) => f.id === selection.floorId && f.selectable);
  if (!floor) return EMPTY_SELECTION;
  const unit = experience.units.find((u) => u.id === selection.unitId && u.floorId === floor.id);
  if (!unit) return { floorId: floor.id, unitId: null, view: "plan" };
  const view: ExploreView = selection.view === "tour" && unit.tour ? "tour" : selection.view === "dollhouse" && unit.dollhouse ? "dollhouse" : "plan";
  if (view === "tour" && selection.roomId && tourRooms(unit.tour).includes(selection.roomId)) {
    return { floorId: floor.id, unitId: unit.id, view, roomId: selection.roomId };
  }
  return { floorId: floor.id, unitId: unit.id, view };
}

export function parseSelection(search: string | URLSearchParams, experience: SelectableExperience): ExploreSelection {
  const params = typeof search === "string" ? new URLSearchParams(search) : search;
  const view = params.get(EXPLORE_PARAMS.view);
  return validateSelection(
    {
      floorId: params.get(EXPLORE_PARAMS.floor),
      unitId: params.get(EXPLORE_PARAMS.unit),
      view: view === "tour" || view === "dollhouse" ? view : "plan",
      roomId: params.get(EXPLORE_PARAMS.room) ?? undefined,
    },
    experience,
  );
}

/** The query string for a selection, keeping every parameter that is not the explorer's. */
export function serializeSelection(selection: ExploreSelection, existing: string | URLSearchParams = ""): string {
  const params = new URLSearchParams(typeof existing === "string" ? existing : existing.toString());
  for (const key of Object.values(EXPLORE_PARAMS)) params.delete(key);
  if (selection.floorId) params.set(EXPLORE_PARAMS.floor, selection.floorId);
  if (selection.floorId && selection.unitId) params.set(EXPLORE_PARAMS.unit, selection.unitId);
  if (selection.floorId && selection.unitId && selection.view !== "plan") params.set(EXPLORE_PARAMS.view, selection.view);
  if (selection.floorId && selection.unitId && selection.view === "tour" && selection.roomId) params.set(EXPLORE_PARAMS.room, selection.roomId);
  const query = params.toString();
  return query ? `?${query}` : "";
}

export type ExploreAction =
  | { type: "select-floor"; floorId: string }
  | { type: "select-unit"; unitId: string }
  /** Open a view of the selected home; a tour may open on a given room. */
  | { type: "open-view"; view: ExploreView; roomId?: string }
  /** Inside a tour: the visitor moved to another room. */
  | { type: "set-room"; roomId: string }
  /** Back to the floor's plan with no home selected. */
  | { type: "close-unit" }
  /** One level up: tour → unit → floor → building. */
  | { type: "back" }
  | { type: "clear" };

export function reduceSelection(selection: ExploreSelection, action: ExploreAction, experience: SelectableExperience): ExploreSelection {
  switch (action.type) {
    case "select-floor":
      // Choosing the floor already selected keeps the unit; another floor starts over.
      if (action.floorId === selection.floorId) return selection;
      return validateSelection({ floorId: action.floorId, unitId: null, view: "plan" }, experience).floorId ? { floorId: action.floorId, unitId: null, view: "plan" } : selection;
    case "select-unit": {
      const unit = experience.units.find((u) => u.id === action.unitId);
      if (!unit) return selection;
      const next = validateSelection({ floorId: unit.floorId, unitId: unit.id, view: "plan" }, experience);
      return next.unitId ? next : selection;
    }
    case "open-view":
      return validateSelection({ floorId: selection.floorId, unitId: selection.unitId, view: action.view, roomId: action.view === "tour" ? action.roomId : undefined }, experience);
    case "set-room":
      return selection.view === "tour" ? validateSelection({ ...selection, roomId: action.roomId }, experience) : selection;
    case "close-unit":
      return selection.floorId ? { floorId: selection.floorId, unitId: null, view: "plan" } : selection;
    case "back":
      if (!selection.floorId) return selection;
      if (!selection.unitId) return EMPTY_SELECTION;
      if (selection.view !== "plan") return { floorId: selection.floorId, unitId: selection.unitId, view: "plan" };
      return { floorId: selection.floorId, unitId: null, view: "plan" };
    case "clear":
      return EMPTY_SELECTION;
  }
}

/**
 * The next selectable floor above (+1) or below (−1) the current one, for the
 * keyboard. From no selection, up starts at the lowest floor and down at the
 * highest. Stops at the ends rather than wrapping, as a lift does.
 */
export function stepFloor(experience: SelectableExperience, currentId: string | null, direction: 1 | -1): string | null {
  const selectable = experience.floors.filter((f) => f.selectable);
  if (selectable.length === 0) return null;
  const index = selectable.findIndex((f) => f.id === currentId);
  if (index === -1) return direction === 1 ? selectable[0].id : selectable[selectable.length - 1].id;
  return selectable[Math.min(selectable.length - 1, Math.max(0, index + direction))].id;
}
