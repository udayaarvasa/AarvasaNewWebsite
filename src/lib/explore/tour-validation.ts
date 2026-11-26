import { planPointInPolygon } from "./plan-geometry.ts";
import type { ExplorePlan, ExploreTour } from "./manifest.ts";

/**
 * Checks a home's 360° tour against its floor plan before it is published.
 *
 * The tour and the plan are authored separately (panoramas from a capture or
 * a render, positions from a drawing), and the mistakes this catches are the
 * ones a visitor notices: a camera that stands outside the home, a room that
 * cannot be reached, a door that leads one way only, and a hotspot that points
 * at the wrong wall because a panorama was stitched rotated.
 *
 * Pure; run by tests for every manifest and shown in the development lab.
 */

export type TourIssue = { level: "error" | "warning"; sceneId?: string; message: string };

/** How far a door may sit off the straight line between two cameras before it suggests a rotated panorama. */
export const HOTSPOT_BEARING_TOLERANCE_DEG = 60;

const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;

/** Bearing on the plan from one point to another: 0 is plan-up, clockwise. Plan y runs down. */
export function planBearing(from: { x: number; y: number }, to: { x: number; y: number }): number {
  return (Math.atan2(to.x - from.x, -(to.y - from.y)) * 180) / Math.PI;
}

export function validateTourAgainstPlan(tour: ExploreTour, plan: Pick<ExplorePlan, "slots"> | null, slotId: string | null): TourIssue[] {
  const issues: TourIssue[] = [];
  const scenes = new Map(tour.scenes.map((scene) => [scene.id, scene]));
  const slot = plan && slotId ? plan.slots.find((s) => s.id === slotId) : undefined;

  if (!scenes.has(tour.startSceneId)) issues.push({ level: "error", message: `start room "${tour.startSceneId}" is not in the tour` });

  for (const scene of tour.scenes) {
    if (!scene.planPosition) {
      issues.push({ level: "warning", sceneId: scene.id, message: "no camera position on the plan, so the minimap cannot show it" });
    } else if (slot && !planPointInPolygon(scene.planPosition.x, scene.planPosition.y, slot.polygon)) {
      issues.push({ level: "error", sceneId: scene.id, message: "camera position is outside the home on the plan" });
    }

    for (const hotspot of scene.hotspots) {
      if ((hotspot.type ?? "navigation") !== "navigation") continue;
      const target = hotspot.targetSceneId ? scenes.get(hotspot.targetSceneId) : undefined;
      if (!target) {
        issues.push({ level: "error", sceneId: scene.id, message: `hotspot "${hotspot.id}" leads to a room that is not in the tour` });
        continue;
      }
      if (!target.hotspots.some((h) => h.targetSceneId === scene.id)) {
        issues.push({ level: "warning", sceneId: scene.id, message: `"${target.id}" has no way back to "${scene.id}"` });
      }
      if (hotspot.arrivalYawDeg === undefined) {
        issues.push({ level: "warning", sceneId: scene.id, message: `hotspot "${hotspot.id}" has no arrival direction, so "${target.id}" opens on its default view` });
      }
      // Direction check: needs both cameras on the plan and the panorama's plan-up yaw.
      if (scene.planPosition && target.planPosition && scene.planYawDeg !== undefined) {
        const expected = planBearing(scene.planPosition, target.planPosition) + scene.planYawDeg;
        const off = Math.abs(wrap(hotspot.yawDeg - expected));
        if (off > HOTSPOT_BEARING_TOLERANCE_DEG) {
          issues.push({
            level: "error",
            sceneId: scene.id,
            message: `hotspot "${hotspot.id}" points ${Math.round(off)}° away from "${target.id}" on the plan; the panorama may be rotated`,
          });
        }
      }
    }
  }

  // Every room reachable from the start.
  const seen = new Set<string>();
  const queue = scenes.has(tour.startSceneId) ? [tour.startSceneId] : [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const h of scenes.get(id)?.hotspots ?? []) if (h.targetSceneId && !seen.has(h.targetSceneId)) queue.push(h.targetSceneId);
  }
  for (const scene of tour.scenes) {
    if (!seen.has(scene.id)) issues.push({ level: "error", sceneId: scene.id, message: "cannot be reached from the start room" });
  }
  return issues;
}
