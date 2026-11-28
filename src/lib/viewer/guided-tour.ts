/**
 * The guided camera tour of a 3D model: the named views, one after another,
 * each held long enough to read, then back to the opening view.
 *
 * It only moves the camera between views the viewer already offers, and its
 * captions are those views' names. It never says anything about the building
 * that the model itself does not show, so an approximate massing model stays
 * exactly as qualified as it is everywhere else on the page.
 */

/** The named views offered for a model. Yaw 0 looks at the face each reconstruction is authored with at the front. */
export const MODEL_VIEWS = [
  { label: "Front", yaw: 0, pitch: 10 },
  { label: "Side", yaw: 90, pitch: 10 },
  { label: "Rear", yaw: 180, pitch: 10 },
  { label: "Above", yaw: 35, pitch: 60 },
] as const;

export type TourView = { readonly label: string; readonly yaw: number; readonly pitch: number };

/** How long each view is held: the camera eases for about a second, then the view stays. */
export const GUIDED_TOUR_DWELL_MS = 3500;

/** The step after `index`, or null when the tour has shown every view. */
export function nextTourStep(index: number, length: number): number | null {
  return index + 1 < length ? index + 1 : null;
}

/** "Side · 2 of 4": the view's own name and where the tour is. */
export function tourCaption(views: readonly TourView[], index: number): string {
  return `${views[index].label} · ${index + 1} of ${views.length}`;
}
