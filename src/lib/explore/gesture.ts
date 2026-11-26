/**
 * Telling a tap from a drag.
 *
 * The model viewer already uses the pointer to orbit and pinch. Selecting a
 * floor must not fight that: a floor is selected only by a press and release in
 * nearly the same place, with one finger, soon enough to be deliberate. Hover
 * is a mouse-only refinement; touch and pen select by tap alone.
 *
 * Pure (no DOM types), so the rules are tested without a browser.
 */

export type PointerKind = "mouse" | "touch" | "pen";

export const TAP_LIMITS = {
  /** A finger wobbles more than a mouse, so it gets more slop. */
  maxMovePx: { mouse: 5, pen: 8, touch: 12 },
  maxDurationMs: 700,
} as const;

type Press = { id: number; kind: PointerKind; x: number; y: number; time: number; moved: boolean };

export class TapTracker {
  private readonly presses = new Map<number, Press>();
  /** Set when a second pointer joins: the whole gesture is a pinch, not a tap. */
  private multi = false;

  down(id: number, kind: PointerKind, x: number, y: number, time: number): void {
    if (this.presses.size > 0) this.multi = true;
    this.presses.set(id, { id, kind, x, y, time, moved: false });
  }

  move(id: number, x: number, y: number): void {
    const press = this.presses.get(id);
    if (!press) return;
    if (Math.hypot(x - press.x, y - press.y) > TAP_LIMITS.maxMovePx[press.kind]) press.moved = true;
  }

  /** The tap this release completes, or null if the gesture was a drag, a pinch or too slow. */
  up(id: number, x: number, y: number, time: number): { x: number; y: number; kind: PointerKind } | null {
    const press = this.presses.get(id);
    if (!press) return null;
    this.presses.delete(id);
    const wasMulti = this.multi;
    if (this.presses.size === 0) this.multi = false;
    if (wasMulti || press.moved) return null;
    if (Math.hypot(x - press.x, y - press.y) > TAP_LIMITS.maxMovePx[press.kind]) return null;
    if (time - press.time > TAP_LIMITS.maxDurationMs) return null;
    return { x, y, kind: press.kind };
  }

  cancel(id: number): void {
    this.presses.delete(id);
    if (this.presses.size === 0) this.multi = false;
  }

  /** True while any pointer is down: hover is suspended during a drag. */
  get pressed(): boolean {
    return this.presses.size > 0;
  }
}

/** Whether a pointer can hover at all. Touch cannot; it selects by tap. */
export function canHover(kind: string): boolean {
  return kind === "mouse";
}

export function pointerKind(type: string): PointerKind {
  return type === "touch" ? "touch" : type === "pen" ? "pen" : "mouse";
}

/** Modified presses and secondary buttons belong to the orbit camera's pan gesture. */
export function isSelectionPress(event: Pick<PointerEvent, "button" | "shiftKey" | "ctrlKey" | "metaKey">): boolean {
  return event.button === 0 && !event.shiftKey && !event.ctrlKey && !event.metaKey;
}
