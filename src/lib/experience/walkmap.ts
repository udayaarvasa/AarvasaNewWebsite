/**
 * Collision for the walkable show residence: a grid of cells, each saying whether
 * the walker's eye may stand there. Written by tools/sample-flat/export_walkable.py
 * from horizontal slices of the walls and furniture, already grown by the walker's
 * radius, so the walker itself is a point here.
 *
 * Pure and framework-free: shared verbatim by the website and the mobile app
 * (see docs/reef-3d-experience.md, "Shared engine").
 */

export type WalkmapData = {
  originX: number;
  originZ: number;
  cellM: number;
  cols: number;
  rows: number;
  radiusM?: number;
  /** Row-major bits, most significant bit first, 1 = walkable; base64. */
  data: string;
};

export type Walkmap = {
  readonly cols: number;
  readonly rows: number;
  isFree(x: number, z: number): boolean;
  /**
   * Move from (x, z) by (dx, dz) without entering a blocked cell. Slides along
   * walls: if the full step is blocked, each axis is tried on its own. Long steps
   * are split so a fast frame cannot tunnel through a thin wall.
   */
  move(x: number, z: number, dx: number, dz: number): { x: number; z: number; blocked: boolean };
  /** The nearest free point to (x, z), searching outwards up to `maxM`; null if none. */
  nearestFree(x: number, z: number, maxM?: number): { x: number; z: number } | null;
  /** True when the straight segment between two points crosses no blocked cell. */
  clear(ax: number, az: number, bx: number, bz: number): boolean;
  /**
   * A walkable route from (ax, az) to (bx, bz) round the furniture, as waypoints
   * ending at the goal (the start is not included); null when there is none.
   */
  findPath(ax: number, az: number, bx: number, bz: number): { x: number; z: number }[] | null;
};

function decodeBase64(text: string): Uint8Array {
  if (typeof atob === "function") {
    const bin = atob(text);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  // Node (tests): Buffer is a Uint8Array.
  const B = (globalThis as unknown as { Buffer?: { from(s: string, e: string): Uint8Array } }).Buffer;
  if (!B) throw new Error("No base64 decoder available");
  return new Uint8Array(B.from(text, "base64"));
}

export function createWalkmap(map: WalkmapData): Walkmap {
  const { originX, originZ, cellM, cols, rows } = map;
  if (!(cellM > 0) || !Number.isInteger(cols) || !Number.isInteger(rows) || cols <= 0 || rows <= 0) {
    throw new Error("Invalid walkmap dimensions");
  }
  const bytes = decodeBase64(map.data);
  if (bytes.length < Math.ceil((cols * rows) / 8)) throw new Error("Walkmap data is shorter than its grid");

  const cellFree = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= rows || j >= cols) return false;
    const k = i * cols + j;
    return ((bytes[k >> 3] >> (7 - (k & 7))) & 1) === 1;
  };
  const isFree = (x: number, z: number) =>
    cellFree(Math.floor((z - originZ) / cellM), Math.floor((x - originX) / cellM));

  const step = cellM * 0.5;
  const move = (x: number, z: number, dx: number, dz: number) => {
    const len = Math.hypot(dx, dz);
    const n = Math.max(1, Math.ceil(len / step));
    const sx = dx / n;
    const sz = dz / n;
    let blocked = false;
    for (let k = 0; k < n; k++) {
      if (isFree(x + sx, z + sz)) {
        x += sx;
        z += sz;
      } else if (sx !== 0 && isFree(x + sx, z)) {
        x += sx;
        blocked = true;
      } else if (sz !== 0 && isFree(x, z + sz)) {
        z += sz;
        blocked = true;
      } else {
        // Head-on into an edge: if there is a gap just to one side, slip towards it, so a
        // walker steering by keys finds the way past a sofa corner instead of sticking.
        blocked = true;
        const l = Math.hypot(sx, sz);
        const px = -sz / l;
        const pz = sx / l;
        let slipped = false;
        for (let k = 1; k <= 5 && !slipped; k++) {
          for (const side of [1, -1]) {
            const ox = px * side * cellM * k;
            const oz = pz * side * cellM * k;
            if (isFree(x + ox + sx, z + oz + sz) && isFree(x + px * side * step, z + pz * side * step)) {
              x += px * side * step;
              z += pz * side * step;
              slipped = true;
              break;
            }
          }
        }
        if (!slipped) break;
      }
    }
    return { x, z, blocked };
  };

  const nearestFree = (x: number, z: number, maxM = 2) => {
    if (isFree(x, z)) return { x, z };
    const ci = Math.floor((z - originZ) / cellM);
    const cj = Math.floor((x - originX) / cellM);
    const maxR = Math.ceil(maxM / cellM);
    for (let r = 1; r <= maxR; r++) {
      let best: { x: number; z: number; d: number } | null = null;
      for (let di = -r; di <= r; di++) {
        for (let dj = -r; dj <= r; dj++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r || !cellFree(ci + di, cj + dj)) continue;
          const px = originX + (cj + dj + 0.5) * cellM;
          const pz = originZ + (ci + di + 0.5) * cellM;
          const d = Math.hypot(px - x, pz - z);
          if (!best || d < best.d) best = { x: px, z: pz, d };
        }
      }
      if (best) return { x: best.x, z: best.z };
    }
    return null;
  };

  const clear = (ax: number, az: number, bx: number, bz: number) => {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (cellM * 0.5)));
    for (let k = 0; k <= n; k++) {
      if (!isFree(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n)) return false;
    }
    return true;
  };

  const findPath = (ax: number, az: number, bx: number, bz: number) => {
    if (!isFree(ax, az) || !isFree(bx, bz)) return null;
    if (clear(ax, az, bx, bz)) return [{ x: bx, z: bz }];
    const ai = Math.floor((az - originZ) / cellM);
    const aj = Math.floor((ax - originX) / cellM);
    const bi = Math.floor((bz - originZ) / cellM);
    const bj = Math.floor((bx - originX) / cellM);
    // Breadth-first over the cells (8 neighbours, no cutting a blocked corner).
    const prev = new Int32Array(rows * cols).fill(-1);
    const start = ai * cols + aj;
    const goal = bi * cols + bj;
    prev[start] = start;
    const queue = new Int32Array(rows * cols);
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    while (head < tail && prev[goal] < 0) {
      const c = queue[head++];
      const i = (c / cols) | 0;
      const j = c - i * cols;
      for (let di = -1; di <= 1; di++) {
        for (let dj = -1; dj <= 1; dj++) {
          if ((!di && !dj) || !cellFree(i + di, j + dj)) continue;
          if (di && dj && (!cellFree(i + di, j) || !cellFree(i, j + dj))) continue;
          const n = (i + di) * cols + (j + dj);
          if (prev[n] >= 0) continue;
          prev[n] = c;
          queue[tail++] = n;
        }
      }
    }
    if (prev[goal] < 0) return null;
    const cells: { x: number; z: number }[] = [];
    for (let c = goal; c !== start; c = prev[c]) {
      const i = (c / cols) | 0;
      cells.push({ x: originX + (c - i * cols + 0.5) * cellM, z: originZ + (i + 0.5) * cellM });
    }
    cells.reverse();
    cells[cells.length - 1] = { x: bx, z: bz };
    // Pull the string: from each waypoint, go straight to the farthest one in sight.
    const out: { x: number; z: number }[] = [];
    let cx = ax;
    let cz = az;
    let k = 0;
    while (k < cells.length) {
      let far = k;
      for (let t = cells.length - 1; t > k; t--) {
        if (clear(cx, cz, cells[t].x, cells[t].z)) {
          far = t;
          break;
        }
      }
      out.push(cells[far]);
      cx = cells[far].x;
      cz = cells[far].z;
      k = far + 1;
    }
    return out;
  };

  return { cols, rows, isFree, move, nearestFree, clear, findPath };
}
