/**
 * Which opening camera a model gets, decided from the viewer's own width.
 *
 * Pure and free of PlayCanvas so it can be tested under Node
 * (test/viewer-framing.test.ts). The engine re-frames once when the viewer is
 * laid out at a different width class than it was framed for, as long as the
 * visitor has not moved the camera — so the opening view depends only on the
 * final size of the viewer, never on how far layout had got when the model
 * finished downloading (a hidden board panel, a panel still animating open,
 * CSS still arriving).
 */

/**
 * Below this viewer width, in CSS pixels, a model opens on its mobile view.
 *
 * Chosen so a phone takes it and a tablet does not: at 375 px the viewer is
 * about 343 px wide, and at the 768 px breakpoint it is about 720 px. The
 * threshold sits between them with room on both sides.
 */
export const NARROW_VIEWER_PX = 560;

export type ViewerWidthClass = "narrow" | "wide";

/** The width class of a laid-out viewer; null while it has no width (hidden, or not laid out yet). */
export function viewerWidthClass(widthPx: number): ViewerWidthClass | null {
  if (!Number.isFinite(widthPx) || widthPx <= 0) return null;
  return widthPx < NARROW_VIEWER_PX ? "narrow" : "wide";
}

/**
 * The viewer's width class, measured on the element and then its parent. When
 * neither has a width yet, a provisional class from the window is returned with
 * `settled: false`, and the engine frames again once the viewer has a size.
 */
export function measureViewerWidth(element: { clientWidth: number; parentElement?: { clientWidth: number } | null }, windowWidth: number): { widthClass: ViewerWidthClass; settled: boolean } {
  const own = viewerWidthClass(element.clientWidth) ?? viewerWidthClass(element.parentElement?.clientWidth ?? 0);
  if (own) return { widthClass: own, settled: true };
  return { widthClass: viewerWidthClass(windowWidth) ?? "wide", settled: false };
}

/** The asset's opening view for this width class: its mobile view on a narrow viewer, where it has one. */
export function openingView<V>(widthClass: ViewerWidthClass, view: V | undefined, mobileView: V | undefined): V | undefined {
  return (widthClass === "narrow" && mobileView) || view;
}

/** Whether a resize should re-frame: only before the visitor has moved the camera, and only across the width threshold. */
export function shouldReframe(input: { framedFor: ViewerWidthClass; settled: boolean; nowWidthPx: number; interacted: boolean }): boolean {
  if (input.interacted) return false;
  const now = viewerWidthClass(input.nowWidthPx);
  if (!now) return false;
  return !input.settled || now !== input.framedFor;
}
