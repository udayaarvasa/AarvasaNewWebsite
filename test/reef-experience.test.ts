/**
 * The REEF 3D experience: its pure parts (collision, room captions, level
 * picking), the staged collection's facts, the honesty labels, and the gate that
 * keeps it off production.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import { createWalkmap, type WalkmapData } from "../src/lib/experience/walkmap.ts";
import { areaAt, pointInPolygon } from "../src/lib/experience/rooms.ts";
import { levelAt, levelSpan, rayBox, residentialBase } from "../src/lib/experience/levels.ts";
import {
  COLLECTION_NOTICE,
  EXTERIOR_PROVENANCE,
  RESIDENCE_LABEL,
  RESIDENCE_NOTICE,
  collectionStats,
  reefTowers,
} from "../src/lib/experience/reef-scene.ts";
import { reefExperienceEnabled, residenceBase } from "../src/lib/experience/flag.ts";
import { REEF_REFERENCES } from "../src/lib/reef-reference-data.ts";

/** Pack a grid of 0/1 rows into a walkmap (MSB first, like the exporter). */
function grid(rows: string[], cellM = 1, originX = 0, originZ = 0): WalkmapData {
  const cols = rows[0].length;
  const bits = rows.join("");
  const bytes = new Uint8Array(Math.ceil(bits.length / 8));
  for (let k = 0; k < bits.length; k++) if (bits[k] === "1") bytes[k >> 3] |= 1 << (7 - (k & 7));
  return { originX, originZ, cellM, cols, rows: rows.length, data: Buffer.from(bytes).toString("base64") };
}

// Row i is z ∈ [i, i+1); column j is x ∈ [j, j+1).
const ROOM = grid([
  "00000",
  "01110",
  "01010",
  "01110",
  "00000",
]);

test("walkmap: decodes cells MSB first, row-major", () => {
  const w = createWalkmap(ROOM);
  assert.equal(w.isFree(1.5, 1.5), true);
  assert.equal(w.isFree(2.5, 2.5), false, "the pillar in the middle");
  assert.equal(w.isFree(0.5, 0.5), false);
  assert.equal(w.isFree(-3, 1.5), false, "outside the grid is blocked");
  assert.equal(w.isFree(1.5, 99), false);
});

test("walkmap: a move stops at a wall without tunnelling, even in one long step", () => {
  const w = createWalkmap(ROOM);
  const r = w.move(1.5, 1.5, -10, 0);
  assert.equal(r.blocked, true);
  assert.ok(r.x >= 1 && r.x < 1.5, `stopped inside the room, at x=${r.x}`);
  // Into the pillar: it may slip round it, but never stands inside it.
  let p = { x: 1.5, z: 2.2 };
  for (let k = 0; k < 30; k++) {
    p = w.move(p.x, p.z, 0.1, 0);
    assert.equal(w.isFree(p.x, p.z), true, `inside a blocked cell at ${p.x.toFixed(2)},${p.z.toFixed(2)}`);
  }
});

test("walkmap: a diagonal move into a wall slides along it", () => {
  const w = createWalkmap(ROOM);
  const r = w.move(1.5, 1.5, 1, -1);
  assert.equal(r.blocked, true);
  assert.ok(r.x > 2.4, `slid east along the north wall to x=${r.x}`);
  assert.ok(r.z >= 1 && r.z < 1.5);
});

test("walkmap: nearestFree finds the closest open cell, or null beyond the search radius", () => {
  const w = createWalkmap(ROOM);
  assert.deepEqual(w.nearestFree(1.5, 1.5), { x: 1.5, z: 1.5 });
  const p = w.nearestFree(2.5, 2.5, 2);
  assert.ok(p && w.isFree(p.x, p.z));
  assert.ok(p && Math.hypot(p.x - 2.5, p.z - 2.5) <= 1.01);
  const empty = createWalkmap(grid(["000", "000", "000"]));
  assert.equal(empty.nearestFree(1.5, 1.5, 3), null);
});

test("walkmap: rejects data shorter than its grid", () => {
  assert.throws(() => createWalkmap({ ...ROOM, rows: 40 }));
  assert.throws(() => createWalkmap({ ...ROOM, cellM: 0 }));
});

test("rooms: zones win over the room they sit in; a point in no room is null", () => {
  const living = { id: "living", name: "Living & dining", polygon: [[0, 0], [4, 0], [4, 4], [0, 4]] as const };
  const entrance = { id: "entrance", name: "Entrance", polygon: [[0, 0], [1, 0], [1, 1], [0, 1]] as const };
  assert.equal(pointInPolygon(2, 2, living.polygon), true);
  assert.equal(areaAt(0.5, 0.5, [living], [entrance])?.id, "entrance");
  assert.equal(areaAt(2, 2, [living], [entrance])?.id, "living");
  assert.equal(areaAt(9, 9, [living], [entrance]), null);
});

const L = { groundY: -4.397, residentialBaseY: -2.66, levelStep: 0.32, levels: 20 };

test("levels: heights map to the reconstruction's residential levels, and back", () => {
  const base = residentialBase(L);
  assert.ok(Math.abs(base - 17.37) < 1e-6);
  assert.equal(levelAt(L, base - 0.1), null, "podium");
  assert.equal(levelAt(L, base + 0.1), 1);
  assert.equal(levelAt(L, base + 3.2 * 13.5), 14);
  assert.equal(levelAt(L, base + 3.2 * 20 + 0.1), null, "roof");
  assert.equal(levelAt(L, Number.NaN), null);
  for (const n of [1, 7, 20]) {
    const s = levelSpan(L, n);
    assert.equal(levelAt(L, s.middle), n);
    assert.ok(Math.abs(s.top - s.bottom - 3.2) < 1e-9);
  }
  assert.throws(() => levelSpan(L, 0));
  assert.throws(() => levelSpan(L, 21));
});

test("levels: rayBox returns the entry distance and the face hit", () => {
  const hit = rayBox([0, 1, -10], [0, 0, 1], [-1, 0, -1], [1, 2, 1]);
  assert.ok(hit);
  assert.equal(hit.t, 9);
  assert.deepEqual(hit.normal, [0, 0, -1]);
  assert.equal(rayBox([0, 5, -10], [0, 0, 1], [-1, 0, -1], [1, 2, 1]), null, "passes above");
  assert.equal(rayBox([0, 1, 10], [0, 0, 1], [-1, 0, -1], [1, 2, 1]), null, "box behind the ray");
  assert.equal(rayBox([0, 1, 0], [1, 0, 0], [-1, 0, -1], [1, 2, 1])?.t, 0, "starts inside");
});

test("collection: every tower's facts come from the developer references, unchanged", () => {
  const towers = reefTowers("https://models.example");
  assert.deepEqual(towers.map((t) => t.label).sort(), ["REEF 1000", "REEF 996", "REEF 997", "REEF 998", "REEF 999"]);
  for (const t of towers) {
    const ref = REEF_REFERENCES.find((r) => r.slug === t.id);
    assert.ok(ref, t.id);
    assert.equal(t.district, ref.location);
    assert.equal(t.completion, ref.completion);
    assert.equal(t.residences, ref.residences);
    assert.equal(t.provenance, EXTERIOR_PROVENANCE);
    assert.ok(t.modelUrl.startsWith("https://models.example/") && t.modelUrl.endsWith(".glb"));
    assert.ok(t.levels.levels >= 1 && t.levels.residentialBaseY > t.levels.groundY);
  }
  const stats = collectionStats(towers);
  assert.equal(stats.towers, 5);
  assert.equal(stats.residences, REEF_REFERENCES.reduce((n, r) => n + r.residences, 0));
  assert.equal(stats.districts, new Set(REEF_REFERENCES.map((r) => r.location)).size);
  assert.equal(stats.completion, "2026–2028");
});

test("collection: staged towers stand apart on the podium arc", () => {
  const towers = reefTowers("https://models.example");
  for (let i = 0; i < towers.length; i++) {
    for (let j = i + 1; j < towers.length; j++) {
      const a = towers[i].placement;
      const b = towers[j].placement;
      assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 100, `${towers[i].label} and ${towers[j].label} overlap`);
    }
  }
});

test("honesty: the labels say what is staged, reconstructed and illustrative", () => {
  assert.equal(RESIDENCE_LABEL, "Illustrative show residence — not a real REEF unit");
  assert.match(COLLECTION_NOTICE, /not in their real locations/);
  assert.match(EXTERIOR_PROVENANCE, /not official developer models/);
  assert.match(RESIDENCE_NOTICE, /no real unit, layout, size or price/);
  // No unit number or price may appear in the residence copy.
  assert.doesNotMatch(RESIDENCE_LABEL + RESIDENCE_NOTICE, /AED|\d{3,}/);
});

test("gate: production serves the experience only when explicitly built with it", () => {
  assert.equal(reefExperienceEnabled({ NODE_ENV: "development" }), true);
  assert.equal(reefExperienceEnabled({ NODE_ENV: "production" }), false);
  assert.equal(reefExperienceEnabled({ NODE_ENV: "production", AARVASA_REEF_EXPERIENCE: "true" }), false);
  assert.equal(reefExperienceEnabled({ NODE_ENV: "production", AARVASA_REEF_EXPERIENCE: "1" }), true);
  assert.equal(residenceBase({ NODE_ENV: "production" }), null, "no residence host until the owner approves one");
  assert.equal(residenceBase({ NODE_ENV: "development" }), "/media/experience/residence");
  assert.equal(residenceBase({ NODE_ENV: "production", AARVASA_REEF_RESIDENCE_ORIGIN: "https://x.example/r/" }), "https://x.example/r");
});

const META = "public/media/experience/residence/residence.json";

test("residence build: labelled synthetic, spawn on a free cell, every room walkable", { skip: !existsSync(META) && "residence not staged" }, () => {
  const m = JSON.parse(readFileSync(META, "utf8"));
  assert.equal(m.synthetic, true);
  assert.equal(m.label, RESIDENCE_LABEL);
  const w = createWalkmap(m.walkmap);
  assert.equal(w.isFree(m.spawn.x, m.spawn.z), true, "spawn is walkable");
  for (const room of m.rooms) {
    let free = 0;
    const xs = room.polygon.map((p: number[]) => p[0]);
    const zs = room.polygon.map((p: number[]) => p[1]);
    for (let x = Math.min(...xs); x < Math.max(...xs); x += 0.1) {
      for (let z = Math.min(...zs); z < Math.max(...zs); z += 0.1) {
        if (pointInPolygon(x, z, room.polygon) && w.isFree(x, z)) free++;
      }
    }
    assert.ok(free * 0.01 >= 1, `${room.name} has ${(free * 0.01).toFixed(2)} m² to walk`);
  }
  // A walker cannot leave the flat: from the spawn, a long walk in any direction ends on a free cell inside it.
  for (let a = 0; a < 360; a += 30) {
    const r = w.move(m.spawn.x, m.spawn.z, Math.cos((a * Math.PI) / 180) * 30, Math.sin((a * Math.PI) / 180) * 30);
    assert.equal(w.isFree(r.x, r.z), true, `left the walkable area at ${a}°`);
    assert.ok(Math.hypot(r.x - m.spawn.x, r.z - m.spawn.z) < 15, `escaped the flat at ${a}°`);
  }
});

test("walkmap: a walker steering straight at an edge slips round it into the gap beside it", () => {
  // A wall across the room with a one-cell gap just to the right of the walker.
  const w = createWalkmap(grid([
    "0000000",
    "0111110",
    "0001000",
    "0111110",
    "0000000",
  ]));
  const start = { x: 3.5, z: 1.5 };
  let p = start;
  for (let k = 0; k < 40; k++) p = w.move(p.x, p.z, 0, 0.1);
  assert.ok(p.z > 3, `got through the gap to z=${p.z.toFixed(2)}`);
});

test("walkmap: findPath routes round obstacles, every leg in clear sight", () => {
  const w = createWalkmap(grid([
    "0000000",
    "0111110",
    "0000010",
    "0111110",
    "0100000",
    "0111110",
    "0000000",
  ]));
  assert.deepEqual(w.findPath(1.5, 1.5, 2.5, 1.5), [{ x: 2.5, z: 1.5 }], "straight when in sight");
  const route = w.findPath(1.5, 1.5, 1.5, 5.5);
  assert.ok(route && route.length >= 2, "goes round the wall");
  let from = { x: 1.5, z: 1.5 };
  for (const p of route!) {
    assert.ok(w.clear(from.x, from.z, p.x, p.z), `leg to ${p.x},${p.z} is clear`);
    from = p;
  }
  assert.deepEqual(route!.at(-1), { x: 1.5, z: 5.5 });
  assert.equal(w.findPath(1.5, 1.5, 0.5, 0.5), null, "goal is blocked");
});

test("gate: the REEF page reads its flag per request, so a task-definition change enables or withdraws it", () => {
  const page = readFileSync("src/app/experience/[collection]/page.tsx", "utf8");
  assert.match(page, /const COLLECTIONS = \["reef"\];/, "the route exists in every build");
  assert.match(page, /export const dynamicParams = false;/, "other collections stay a real 404");
  const body = page.slice(page.indexOf("export default async function"));
  const gate = body.indexOf("if (!reefExperienceEnabled()) notFound();");
  assert.ok(gate > 0, "the page 404s while the flag is off");
  const slug = body.indexOf("if (!COLLECTIONS.includes(collection)) notFound();");
  assert.ok(slug > 0 && slug < gate, "an unknown collection is a 404 even with the flag on");
  assert.ok(body.indexOf("await connection();") < gate, "rendered per request before the flag is read");
  assert.ok(gate < body.indexOf("await auth()"), "a disabled experience is a 404, not a sign-in prompt");
});

test("gate: every REEF entry link reads the runtime flag, so a prerendered page cannot freeze it", () => {
  const link = readFileSync("src/components/experience/reef-entry-link.tsx", "utf8");
  const body = link.slice(link.indexOf("export async function ReefEntryLink"));
  const conn = body.indexOf("await connection();");
  const gate = body.indexOf("if (!reefExperienceEnabled()) return null;");
  assert.ok(conn > 0 && gate > conn, "the link opts out of prerendering before it reads the flag");
  assert.match(body, /href="\/experience\/reef"/);
  // Entry points must not read the flag themselves: a static page would bake in the build's value.
  for (const file of ["src/app/reef/page.tsx", "src/app/projects/[slug]/page.tsx"]) {
    const src = readFileSync(file, "utf8");
    assert.doesNotMatch(src, /reefExperienceEnabled/, `${file} reads the flag through ReefEntryLink only`);
    assert.match(src, /<ReefEntryLink variant=/, `${file} renders the shared entry link`);
  }
  const project = readFileSync("src/app/projects/[slug]/page.tsx", "utf8");
  assert.match(project, /project\.slug\.startsWith\("reef-"\) && <ReefEntryLink variant="project" \/>/, "only REEF projects link to the REEF experience");
});
