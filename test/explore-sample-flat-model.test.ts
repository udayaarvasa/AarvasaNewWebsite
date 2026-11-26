/**
 * The sample flat's 3D dollhouse: a valid glTF binary, in the same building
 * metres as the shell's room outlines (so rooms can be picked on it), with
 * openings where the sample rooms state their doors and windows.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { buildSampleFlatGlb } from "../src/lib/explore/sample-flat-model.ts";
import { FIXTURE_MANIFEST } from "../src/lib/explore/fixtures.ts";
import { addBox, writeGlb } from "../src/lib/explore/glb.ts";

function parse(buffer: ArrayBuffer) {
  const view = new DataView(buffer);
  assert.equal(view.getUint32(0, true), 0x46546c67, "glTF magic");
  assert.equal(view.getUint32(4, true), 2, "version 2");
  assert.equal(view.getUint32(8, true), buffer.byteLength, "declared length");
  const jsonLength = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, jsonLength)));
  const binStart = 20 + jsonLength;
  const bin = new Uint8Array(buffer, binStart + 8, view.getUint32(binStart, true));
  return { json, bin };
}

/** Every triangle of the model, in building metres. */
function triangles(buffer: ArrayBuffer): { material: string; tri: number[][] }[] {
  const { json, bin } = parse(buffer);
  const out: { material: string; tri: number[][] }[] = [];
  for (const primitive of json.meshes[0].primitives) {
    const pos = json.accessors[primitive.attributes.POSITION];
    const idx = json.accessors[primitive.indices];
    const pv = json.bufferViews[pos.bufferView];
    const iv = json.bufferViews[idx.bufferView];
    const positions = new Float32Array(bin.buffer, bin.byteOffset + pv.byteOffset, pos.count * 3);
    const indices = idx.componentType === 5125 ? new Uint32Array(bin.buffer, bin.byteOffset + iv.byteOffset, idx.count) : new Uint16Array(bin.buffer, bin.byteOffset + iv.byteOffset, idx.count);
    for (let i = 0; i < indices.length; i += 3) {
      out.push({
        material: json.materials[primitive.material].name,
        tri: [0, 1, 2].map((k) => [positions[indices[i + k] * 3], positions[indices[i + k] * 3 + 1], positions[indices[i + k] * 3 + 2]]),
      });
    }
  }
  return out;
}

test("the writer produces a valid glTF binary", () => {
  const part = { material: 0, positions: [] as number[], normals: [] as number[], indices: [] as number[] };
  addBox(part, [0, 0, 0], [1, 2, 3]);
  const { json } = parse(writeGlb([part], [{ name: "m", color: [1, 1, 1, 1] }], "test", "box"));
  assert.equal(json.asset.version, "2.0");
  assert.equal(json.accessors[0].count, 24);
  assert.deepEqual(json.accessors[0].min, [0, 0, 0]);
  assert.deepEqual(json.accessors[0].max, [1, 2, 3]);
});

test("the dollhouse stands in the shell's building metres, open to the sky", () => {
  const model = buildSampleFlatGlb();
  const { json } = parse(model);
  assert.match(json.asset.generator, /not a real home/);
  const shell = FIXTURE_MANIFEST.dollhouses[0];
  const xs = shell.rooms.flatMap((r) => r.polygonM.map((p) => p[0]));
  const all = triangles(model).flatMap((t) => t.tri);
  const maxY = Math.max(...all.map((p) => p[1]));
  assert.ok(Math.abs(maxY - shell.ceilingHeightM) < 1e-4, `walls stop at the ceiling height: ${maxY}`);
  assert.ok(Math.min(...all.map((p) => p[0])) >= Math.min(...xs) - 0.31 && Math.max(...all.map((p) => p[0])) <= Math.max(...xs) + 0.31);
  // No ceiling: nothing horizontal covers the rooms at the top.
  const lid = triangles(model).filter((t) => t.material === "plaster" && t.tri.every((p) => Math.abs(p[1] - shell.ceilingHeightM) < 1e-4));
  const lidArea = lid.reduce((sum, { tri: [a, b, c] }) => sum + Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])) / 2, 0);
  // Wall tops (about 45 m of 0.12 m wall) are there; a ceiling over the 60 m² flat is not.
  assert.ok(lidArea < 15, `only wall tops at ceiling height, not a ceiling: ${lidArea.toFixed(2)} m²`);
  assert.ok(json.materials.some((m: { name: string; alphaMode?: string }) => m.name === "glass" && m.alphaMode === "BLEND"));
});

test("the bedroom door is a real opening in the wall, at the height the sample room states", () => {
  const walls = triangles(buildSampleFlatGlb()).filter((t) => t.material === "plaster");
  // The living/bedroom wall runs along x = −8; the door is centred at z = −4.8, 0.9 m wide, 2.1 m tall.
  const covers = (x: number, y: number, z: number) =>
    walls.some(({ tri }) => {
      const xs = tri.map((p) => p[0]);
      const ys = tri.map((p) => p[1]);
      const zs = tri.map((p) => p[2]);
      const e = 1e-4; // float32 vertices
      return Math.min(...xs) - e <= x && x <= Math.max(...xs) + e && Math.min(...ys) - e <= y && y <= Math.max(...ys) + e && Math.min(...zs) - e <= z && z <= Math.max(...zs) + e && Math.max(...xs) - Math.min(...xs) < 0.2;
    });
  assert.equal(covers(-8.06, 1.0, -4.8), false, "open at the door");
  assert.equal(covers(-8.06, 2.5, -4.8), true, "lintel above it");
  assert.equal(covers(-8.06, 1.0, -7.0), true, "solid wall beside it");
});
