/**
 * The dollhouse view's projection: room outlines and a ceiling height, turned
 * about the vertical axis and drawn from above at a fixed angle.
 *
 * Deliberately not a renderer. It draws exactly what the shell states — floor
 * outlines and walls of the stated height — and nothing it would have to make
 * up: no furniture, no openings, no finishes. Pure, so the areas and the
 * drawing order are tested.
 */

export type ShellRoom = { id: string; name: string; polygonM: readonly (readonly [number, number])[] };
export type Shell = { ceilingHeightM: number; rooms: readonly ShellRoom[] };

export type DollhouseWall = { points: [number, number][]; depth: number; near: boolean };
export type DollhouseFloor = { id: string; name: string; points: [number, number][]; areaM2: number; label: [number, number] };
export type DollhouseScene = {
  floors: DollhouseFloor[];
  /** Far to near: draw in order. */
  walls: DollhouseWall[];
  bounds: { minX: number; minY: number; width: number; height: number };
};

const DEG = Math.PI / 180;
/** How far above the horizon the view looks down from. */
export const DOLLHOUSE_PITCH_DEG = 38;

export function roomAreaM2(polygon: readonly (readonly [number, number])[]): number {
  let sum = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [ax, az] = polygon[i];
    const [bx, bz] = polygon[(i + 1) % polygon.length];
    sum += ax * bz - bx * az;
  }
  return Math.abs(sum) / 2;
}

/** A building-frame point as screen x, screen y (down is positive) and depth (larger is nearer the viewer). */
export function projectAxonometric(yawDeg: number, x: number, y: number, z: number, pitchDeg = DOLLHOUSE_PITCH_DEG): { sx: number; sy: number; depth: number } {
  const yaw = yawDeg * DEG;
  const pitch = pitchDeg * DEG;
  const rx = x * Math.cos(yaw) - z * Math.sin(yaw);
  const rz = x * Math.sin(yaw) + z * Math.cos(yaw);
  return { sx: rx, sy: rz * Math.sin(pitch) - y * Math.cos(pitch), depth: rz * Math.cos(pitch) + y * Math.sin(pitch) };
}

export function dollhouseScene(shell: Shell, yawDeg: number): DollhouseScene {
  const all = shell.rooms.flatMap((room) => room.polygonM);
  const cx = all.reduce((sum, p) => sum + p[0], 0) / Math.max(all.length, 1);
  const cz = all.reduce((sum, p) => sum + p[1], 0) / Math.max(all.length, 1);
  const project = (x: number, y: number, z: number) => projectAxonometric(yawDeg, x - cx, y, z - cz);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const track = (p: { sx: number; sy: number }): [number, number] => {
    minX = Math.min(minX, p.sx);
    maxX = Math.max(maxX, p.sx);
    minY = Math.min(minY, p.sy);
    maxY = Math.max(maxY, p.sy);
    return [p.sx, p.sy];
  };

  const floors: DollhouseFloor[] = shell.rooms.map((room) => {
    const points = room.polygonM.map(([x, z]) => track(project(x, 0, z)));
    const mx = room.polygonM.reduce((sum, p) => sum + p[0], 0) / room.polygonM.length;
    const mz = room.polygonM.reduce((sum, p) => sum + p[1], 0) / room.polygonM.length;
    const label = project(mx, 0, mz);
    return { id: room.id, name: room.name, points, areaM2: roomAreaM2(room.polygonM), label: [label.sx, label.sy] };
  });

  // One wall per distinct edge: a wall two rooms share is drawn once.
  const seen = new Set<string>();
  const walls: DollhouseWall[] = [];
  const key = (a: readonly [number, number], b: readonly [number, number]) => {
    const [p, q] = [`${a[0].toFixed(3)},${a[1].toFixed(3)}`, `${b[0].toFixed(3)},${b[1].toFixed(3)}`];
    return p < q ? `${p}|${q}` : `${q}|${p}`;
  };
  for (const room of shell.rooms) {
    for (let i = 0; i < room.polygonM.length; i++) {
      const a = room.polygonM[i];
      const b = room.polygonM[(i + 1) % room.polygonM.length];
      const id = key(a, b);
      if (seen.has(id)) continue;
      seen.add(id);
      const corners = [project(a[0], 0, a[1]), project(b[0], 0, b[1]), project(b[0], shell.ceilingHeightM, b[1]), project(a[0], shell.ceilingHeightM, a[1])];
      const depth = (corners[0].depth + corners[1].depth) / 2;
      walls.push({ points: corners.map(track), depth, near: depth > 0 });
    }
  }
  walls.sort((p, q) => p.depth - q.depth);

  if (!Number.isFinite(minX)) return { floors, walls, bounds: { minX: 0, minY: 0, width: 1, height: 1 } };
  return { floors, walls, bounds: { minX, minY, width: Math.max(maxX - minX, 0.01), height: Math.max(maxY - minY, 0.01) } };
}
