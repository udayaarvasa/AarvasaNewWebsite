/**
 * Writes the TEST-TOWER fixture's model frame and floor bands
 * (src/lib/explore/fixtures.ts) to JSON for the Blender build of the tower.
 * The picker, the floor outline in the map and the model all come from these
 * same bands. Usage:
 *   node --experimental-strip-types tools/test-tower/export-tower.mts <out.json>
 */
import { writeFileSync } from "node:fs";
import { FIXTURE_MANIFEST } from "../../src/lib/explore/fixtures.ts";

const out = process.argv[2];
if (!out) throw new Error("usage: export-tower.mts <out.json>");
const tower = {
  id: "test-tower",
  synthetic: true,
  frame: FIXTURE_MANIFEST.frame,
  floors: FIXTURE_MANIFEST.floors.map((f) => ({ id: f.id, kind: f.kind, band: f.band })),
};
writeFileSync(out, JSON.stringify(tower, null, 2));
console.log(`wrote ${out}`);
