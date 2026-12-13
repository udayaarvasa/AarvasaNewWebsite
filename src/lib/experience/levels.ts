/**
 * Level picking on the REEF reconstructions: which modelled residential level a
 * height falls in, and where a level sits. Pure; shared with the mobile app.
 *
 * Heights are scene metres above the tower's ground (model units × MODEL_SCALE).
 * Levels are the reconstruction's, counted from the first residential level above
 * the podium — approximate, not the developer's level schedule.
 */
import { MODEL_SCALE, type TowerLevels } from "./types.ts";

export function residentialBase(levels: TowerLevels): number {
  return (levels.residentialBaseY - levels.groundY) * MODEL_SCALE;
}

export function levelHeight(levels: TowerLevels): number {
  return levels.levelStep * MODEL_SCALE;
}

/** The residential level (1…levels) at `heightM` above ground, or null (podium, roof, outside). */
export function levelAt(levels: TowerLevels, heightM: number): number | null {
  if (!Number.isFinite(heightM)) return null;
  const n = Math.floor((heightM - residentialBase(levels)) / levelHeight(levels)) + 1;
  return n >= 1 && n <= levels.levels ? n : null;
}

/** Floor (bottom) and middle heights of residential level `n`, scene metres above ground. */
export function levelSpan(levels: TowerLevels, n: number): { bottom: number; middle: number; top: number } {
  if (!Number.isInteger(n) || n < 1 || n > levels.levels) throw new RangeError(`No residential level ${n}`);
  const h = levelHeight(levels);
  const bottom = residentialBase(levels) + (n - 1) * h;
  return { bottom, middle: bottom + h / 2, top: bottom + h };
}

/**
 * Ray against an axis-aligned box (slab method). Returns the entry distance and
 * the face normal hit, or null. A ray starting inside the box returns t = 0.
 */
export function rayBox(
  origin: readonly [number, number, number],
  dir: readonly [number, number, number],
  min: readonly [number, number, number],
  max: readonly [number, number, number],
): { t: number; normal: [number, number, number] } | null {
  let tNear = -Infinity;
  let tFar = Infinity;
  let axis = -1;
  let sign = 0;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dir[i]) < 1e-12) {
      if (origin[i] < min[i] || origin[i] > max[i]) return null;
      continue;
    }
    const t1 = (min[i] - origin[i]) / dir[i];
    const t2 = (max[i] - origin[i]) / dir[i];
    const lo = Math.min(t1, t2);
    const hi = Math.max(t1, t2);
    if (lo > tNear) {
      tNear = lo;
      axis = i;
      sign = t1 < t2 ? -1 : 1;
    }
    tFar = Math.min(tFar, hi);
    if (tNear > tFar || tFar < 0) return null;
  }
  const normal: [number, number, number] = [0, 0, 0];
  if (axis >= 0) normal[axis] = sign;
  return { t: Math.max(0, tNear), normal };
}
