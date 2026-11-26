/**
 * Writes the canonical sample-flat scene (src/lib/explore/sample-flat-scene.ts)
 * to JSON for the Blender build. Usage:
 *   node --experimental-strip-types tools/sample-flat/export-scene.mts <out.json>
 */
import { writeFileSync } from "node:fs";
import { sampleFlatScene } from "../../src/lib/explore/sample-flat-scene.ts";

const out = process.argv[2];
if (!out) throw new Error("usage: export-scene.mts <out.json>");
writeFileSync(out, JSON.stringify(sampleFlatScene(), null, 2));
console.log(`wrote ${out}`);
