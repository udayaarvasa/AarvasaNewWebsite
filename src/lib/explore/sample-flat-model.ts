import { FIXTURE_MANIFEST } from "./fixtures.ts";
import { extrudePrism } from "./floor-geometry.ts";
import { addBox, writeGlb, type GlbMaterial, type GlbPart } from "./glb.ts";
import type { RGB, RoomOpening, SampleRoom } from "./sample-room.ts";
import { SAMPLE_ROOMS } from "./sample-rooms.ts";

/**
 * The 3D dollhouse of the TEST-TOWER sample flat T 101: a roofless,
 * furnished apartment model in building metres, generated from the same data
 * as everything else about that flat — the dollhouse shell's room outlines
 * (fixtures.ts), the sample rooms' doors, windows and furniture
 * (sample-rooms.ts) — so the dollhouse, the floor plan and the 360° panoramas
 * cannot disagree.
 *
 * Synthetic and lab-only, like the flat itself. A real apartment's dollhouse
 * is a reviewed, published model built from its dimensioned plan
 * (docs/apartment-tour-pipeline.md); the viewer takes either.
 */

export const SAMPLE_FLAT_DOLLHOUSE_ID = "shell-a";
const WALL = 0.12;

const linear = (c: number) => Math.pow(c / 255, 2.2);
const toColor = ([r, g, b]: RGB, alpha = 1): [number, number, number, number] => [linear(r), linear(g), linear(b), alpha];

type Wall = { a: [number, number]; b: [number, number]; openings: { from: number; to: number; kind: "door" | "window"; bottom: number; top: number }[] };

/** The room's north-west corner in building metres, from the shell's outline. */
function roomOrigin(polygon: readonly (readonly [number, number])[]): [number, number] {
  return [Math.min(...polygon.map((p) => p[0])), Math.min(...polygon.map((p) => p[1]))];
}

/** An opening as an interval along a wall edge, in building metres along that edge's axis. */
function openingSpan(room: SampleRoom, origin: [number, number], o: RoomOpening) {
  const start = (o.wall === "north" || o.wall === "south" ? origin[0] : origin[1]) + o.center - o.width / 2;
  return { from: start, to: start + o.width, kind: o.kind, bottom: o.bottom, top: o.top };
}

export function buildSampleFlatGlb(): ArrayBuffer {
  const shell = FIXTURE_MANIFEST.dollhouses.find((d) => d.id === SAMPLE_FLAT_DOLLHOUSE_ID);
  if (!shell) throw new Error("sample flat shell missing");

  const materials: GlbMaterial[] = [
    { name: "plaster", color: toColor([238, 234, 226]), roughness: 0.9 },
    { name: "plinth", color: toColor([44, 40, 38]), roughness: 0.8 },
    { name: "glass", color: [0.55, 0.7, 0.8, 0.28], roughness: 0.05, metallic: 0.1 },
    { name: "frame", color: toColor([70, 72, 74]), roughness: 0.5, metallic: 0.4 },
    { name: "door", color: toColor([150, 112, 80]), roughness: 0.6 },
  ];
  const parts: GlbPart[] = materials.map((_, material) => ({ material, positions: [], normals: [], indices: [] }));
  const materialFor = (name: string, color: RGB, roughness = 0.8, metallic = 0) => {
    const key = `${name}:${color.join(",")}`;
    let index = materials.findIndex((m) => m.name === key);
    if (index === -1) {
      index = materials.push({ name: key, color: toColor(color), roughness, metallic }) - 1;
      parts.push({ material: index, positions: [], normals: [], indices: [] });
    }
    return parts[index];
  };

  const height = shell.ceilingHeightM;
  const walls = new Map<string, Wall>();
  const key = (a: readonly number[], b: readonly number[]) => {
    const p = `${a[0].toFixed(3)},${a[1].toFixed(3)}`;
    const q = `${b[0].toFixed(3)},${b[1].toFixed(3)}`;
    return p < q ? `${p}|${q}` : `${q}|${p}`;
  };

  for (const shellRoom of shell.rooms) {
    const room = SAMPLE_ROOMS[shellRoom.id as keyof typeof SAMPLE_ROOMS] as SampleRoom | undefined;
    const origin = roomOrigin(shellRoom.polygonM);
    // Floor: the room's finish, a slab just under y = 0.
    const floor = materialFor(room?.floorFinish === "tile" ? "tile" : "oak", room?.floor ?? [186, 146, 104], room?.floorFinish === "tile" ? 0.4 : 0.55);
    extrudePrism(shellRoom.polygonM, -0.04, 0, floor);

    // Walls along every edge, shared edges once, with this room's openings recorded on them.
    const ring = shellRoom.polygonM;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i] as [number, number];
      const b = ring[(i + 1) % ring.length] as [number, number];
      const id = key(a, b);
      const wall = walls.get(id) ?? { a, b, openings: [] };
      walls.set(id, wall);
      if (!room) continue;
      const horizontal = Math.abs(a[1] - b[1]) < 1e-6;
      const side = horizontal ? (Math.abs(a[1] - origin[1]) < 1e-6 ? "north" : "south") : Math.abs(a[0] - origin[0]) < 1e-6 ? "west" : "east";
      for (const opening of room.openings) {
        if (opening.wall !== side) continue;
        const span = openingSpan(room, origin, opening);
        // Recorded once even when both rooms state the same door.
        if (!wall.openings.some((o) => Math.abs(o.from - span.from) < 0.05 && Math.abs(o.to - span.to) < 0.05)) wall.openings.push(span);
      }
    }

    // Furniture, moved from room metres to building metres.
    for (const item of room?.furniture ?? []) {
      const part = materialFor(item.finish, item.colour, item.finish === "metal" || item.finish === "mirror" ? 0.3 : item.finish === "stone" ? 0.35 : 0.8, item.finish === "metal" ? 0.6 : item.finish === "mirror" ? 0.9 : 0);
      addBox(part, [origin[0] + item.min[0], item.min[1], origin[1] + item.min[2]], [origin[0] + item.max[0], Math.max(item.max[1], item.min[1] + 0.008), origin[1] + item.max[2]]);
    }
  }

  // Walls: solid pieces around each opening; glass and a frame in windows, a lintel over doors.
  for (const wall of walls.values()) {
    const horizontal = Math.abs(wall.a[1] - wall.b[1]) < 1e-6;
    const fixed = horizontal ? wall.a[1] : wall.a[0];
    const start = Math.min(horizontal ? wall.a[0] : wall.a[1], horizontal ? wall.b[0] : wall.b[1]);
    const end = Math.max(horizontal ? wall.a[0] : wall.a[1], horizontal ? wall.b[0] : wall.b[1]);
    const box = (part: GlbPart, from: number, to: number, y0: number, y1: number, thickness = WALL) => {
      if (to - from < 1e-3 || y1 - y0 < 1e-3) return;
      const half = thickness / 2;
      if (horizontal) addBox(part, [from, y0, fixed - half], [to, y1, fixed + half]);
      else addBox(part, [fixed - half, y0, from], [fixed + half, y1, to]);
    };
    const openings = [...wall.openings].sort((p, q) => p.from - q.from);
    let cursor = start - WALL / 2;
    for (const o of openings) {
      box(parts[0], cursor, o.from, 0, height);
      if (o.kind === "door") {
        box(parts[0], o.from, o.to, o.top, height);
      } else {
        box(parts[0], o.from, o.to, 0, o.bottom);
        box(parts[0], o.from, o.to, o.top, height);
        box(parts[2], o.from, o.to, o.bottom, o.top, 0.02);
        box(parts[3], o.from, o.to, o.bottom, o.bottom + 0.04, WALL + 0.01);
      }
      cursor = o.to;
    }
    box(parts[0], cursor, end + WALL / 2, 0, height);
  }

  // A dark plinth under the whole flat, as a dollhouse stands on.
  const xs = shell.rooms.flatMap((r) => r.polygonM.map((p) => p[0]));
  const zs = shell.rooms.flatMap((r) => r.polygonM.map((p) => p[1]));
  addBox(parts[1], [Math.min(...xs) - 0.3, -0.35, Math.min(...zs) - 0.3], [Math.max(...xs) + 0.3, -0.04, Math.max(...zs) + 0.3]);

  return writeGlb(parts, materials, "Aarvasa sample flat T 101 — synthetic, not a real home", "SAMPLE-FLAT-T101");
}
