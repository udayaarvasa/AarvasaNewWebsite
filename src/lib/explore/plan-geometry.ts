/**
 * Floor plan maths: which unit is under a point, where its label goes, and the
 * zoom-and-pan view. Pure, so the panel and its tests share one implementation.
 *
 * A plan has its own coordinate space (`width` × `height`); the view is the
 * rectangle of that space currently on screen.
 */

export type PlanPoint = readonly [number, number];
export type PlanSize = { width: number; height: number };

/** The visible rectangle of the plan: top-left corner and zoom (1 = the whole plan fits). */
export type PlanView = { x: number; y: number; zoom: number };

export const PLAN_ZOOM = { min: 1, max: 8, step: 1.4 } as const;

export const FIT_VIEW: PlanView = { x: 0, y: 0, zoom: 1 };

export function planPointInPolygon(x: number, y: number, polygon: readonly PlanPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The slot containing a plan point, or null. Later slots win where two overlap. */
export function slotAtPoint<T extends { id: string; polygon: readonly PlanPoint[] }>(slots: readonly T[], x: number, y: number): T | null {
  for (let i = slots.length - 1; i >= 0; i--) {
    if (planPointInPolygon(x, y, slots[i].polygon)) return slots[i];
  }
  return null;
}

export function polygonArea(polygon: readonly PlanPoint[]): number {
  let sum = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [ax, ay] = polygon[i];
    const [bx, by] = polygon[(i + 1) % polygon.length];
    sum += ax * by - bx * ay;
  }
  return sum / 2;
}

/**
 * Where to put a slot's label: its area centroid, or — for an L-shaped unit
 * whose centroid falls outside it — the middle of its widest horizontal span.
 */
export function labelPoint(polygon: readonly PlanPoint[]): PlanPoint {
  const area = polygonArea(polygon);
  let cx = 0;
  let cy = 0;
  if (Math.abs(area) > 1e-9) {
    for (let i = 0; i < polygon.length; i++) {
      const [ax, ay] = polygon[i];
      const [bx, by] = polygon[(i + 1) % polygon.length];
      const k = ax * by - bx * ay;
      cx += (ax + bx) * k;
      cy += (ay + by) * k;
    }
    cx /= 6 * area;
    cy /= 6 * area;
    if (planPointInPolygon(cx, cy, polygon)) return [cx, cy];
  }
  // Scan a few horizontal lines and keep the widest inside span.
  const ys = polygon.map((p) => p[1]);
  const [minY, maxY] = [Math.min(...ys), Math.max(...ys)];
  let best: { x: number; y: number; width: number } | null = null;
  for (let step = 1; step < 8; step++) {
    const y = minY + ((maxY - minY) * step) / 8;
    const crossings: number[] = [];
    for (let i = 0; i < polygon.length; i++) {
      const [ax, ay] = polygon[i];
      const [bx, by] = polygon[(i + 1) % polygon.length];
      if (ay > y !== by > y) crossings.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
    }
    crossings.sort((a, b) => a - b);
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      const width = crossings[i + 1] - crossings[i];
      if (!best || width > best.width) best = { x: (crossings[i] + crossings[i + 1]) / 2, y, width };
    }
  }
  return best ? [best.x, best.y] : [polygon[0]?.[0] ?? 0, polygon[0]?.[1] ?? 0];
}

/** Keeps the zoom in range and the visible rectangle inside the plan. */
export function clampView(view: PlanView, size: PlanSize): PlanView {
  const zoom = Math.min(PLAN_ZOOM.max, Math.max(PLAN_ZOOM.min, Number.isFinite(view.zoom) ? view.zoom : 1));
  const visibleWidth = size.width / zoom;
  const visibleHeight = size.height / zoom;
  return {
    zoom,
    x: Math.min(size.width - visibleWidth, Math.max(0, Number.isFinite(view.x) ? view.x : 0)),
    y: Math.min(size.height - visibleHeight, Math.max(0, Number.isFinite(view.y) ? view.y : 0)),
  };
}

/** Zooms by `factor` keeping the plan point (px, py) under the same place on screen. */
export function zoomAt(view: PlanView, size: PlanSize, factor: number, px: number, py: number): PlanView {
  const zoom = Math.min(PLAN_ZOOM.max, Math.max(PLAN_ZOOM.min, view.zoom * factor));
  const ratio = view.zoom / zoom;
  return clampView({ zoom, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio }, size);
}

/** Zooms about the centre of what is visible (the toolbar buttons and the keyboard). */
export function zoomCentered(view: PlanView, size: PlanSize, factor: number): PlanView {
  return zoomAt(view, size, factor, view.x + size.width / view.zoom / 2, view.y + size.height / view.zoom / 2);
}

/** Moves the view by a distance given in plan units. */
export function panBy(view: PlanView, size: PlanSize, dx: number, dy: number): PlanView {
  return clampView({ ...view, x: view.x + dx, y: view.y + dy }, size);
}

/** The SVG viewBox for a view. */
export function viewBox(view: PlanView, size: PlanSize): string {
  const round = (n: number) => Math.round(n * 100) / 100;
  return `${round(view.x)} ${round(view.y)} ${round(size.width / view.zoom)} ${round(size.height / view.zoom)}`;
}

/**
 * A point on the rendered SVG (CSS pixels from its top-left corner) as a plan
 * coordinate. The SVG keeps the plan's aspect ratio (xMidYMid meet), so a
 * letterboxed element is accounted for.
 */
export function clientToPlan(view: PlanView, size: PlanSize, element: { width: number; height: number }, cx: number, cy: number): PlanPoint {
  const visibleWidth = size.width / view.zoom;
  const visibleHeight = size.height / view.zoom;
  const scale = Math.min(element.width / visibleWidth, element.height / visibleHeight) || 1;
  const offsetX = (element.width - visibleWidth * scale) / 2;
  const offsetY = (element.height - visibleHeight * scale) / 2;
  return [view.x + (cx - offsetX) / scale, view.y + (cy - offsetY) / scale];
}
