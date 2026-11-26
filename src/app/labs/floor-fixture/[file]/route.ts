import { FIXTURE_MANIFEST, FIXTURE_PLAN_DRAWING } from "@/lib/explore/fixtures";
import { extrudePrism, floorVolumes } from "@/lib/explore/floor-geometry";
import { buildSampleFlatGlb } from "@/lib/explore/sample-flat-model";
import { writeGlb } from "@/lib/explore/glb";
import { openModelRender } from "@/lib/explore/sample-flat-render";

/**
 * Development-only assets for the TEST-TOWER fixture (src/lib/explore/fixtures.ts):
 *
 * - tower.glb: the synthetic building, from the same floor bands the picker
 *   uses, so a pick that lands on the wrong floor is a geometry bug and not a
 *   data mismatch — the detailed Blender model (tools/test-tower) when it has
 *   been built, otherwise a generated massing model;
 * - flat-t101.glb: the furnished 3D dollhouse of sample flat T 101
 *   (src/lib/explore/sample-flat-model.ts);
 * - plan-typical.svg: the synthetic floor plan drawing.
 *
 * Both take no input beyond a fixed name, fetch nothing, and say on their face
 * that they are not a real building. 404 in production builds.
 */

const MATERIALS = [
  { name: "lobby", color: [0.36, 0.3, 0.26, 1] },
  { name: "floor-a", color: [0.82, 0.76, 0.66, 1] },
  { name: "floor-b", color: [0.68, 0.62, 0.53, 1] },
  { name: "plant", color: [0.45, 0.47, 0.5, 1] },
] as const;

function buildTowerGlb(): ArrayBuffer {
  const volumes = floorVolumes(FIXTURE_MANIFEST.frame, FIXTURE_MANIFEST.floors);
  const parts: { positions: Float32Array; normals: Float32Array; indices: Uint16Array; material: number }[] = [];
  let residential = 0;
  for (const volume of volumes) {
    const floor = FIXTURE_MANIFEST.floors.find((f) => f.id === volume.id);
    const material = floor?.kind === "ground" ? 0 : floor?.kind === "mechanical" ? 3 : 1 + (residential++ % 2);
    const mesh = { positions: [] as number[], normals: [] as number[], indices: [] as number[] };
    for (const footprint of volume.footprints) extrudePrism(footprint, volume.y0, volume.y1, mesh);
    parts.push({ positions: new Float32Array(mesh.positions), normals: new Float32Array(mesh.normals), indices: new Uint16Array(mesh.indices), material });
  }

  return writeGlb(
    parts.map((p) => ({ material: p.material, positions: [...p.positions], normals: [...p.normals], indices: [...p.indices] })),
    MATERIALS.map((m) => ({ name: m.name, color: m.color, roughness: 0.85 })),
    "Aarvasa floor explorer fixture — synthetic, not a real building",
    "TEST-TOWER",
  );
}

function planSvg(): string {
  const { width, height, outline, corridor, slots } = FIXTURE_PLAN_DRAWING;
  const points = (polygon: readonly (readonly [number, number])[]) => polygon.map(([x, y]) => `${x},${y}`).join(" ");
  const grid: string[] = [];
  for (let x = 50; x < width; x += 50) grid.push(`<line x1="${x}" y1="0" x2="${x}" y2="${height}" stroke="#d9d2c4" stroke-width="1"/>`);
  for (let y = 50; y < height; y += 50) grid.push(`<line x1="0" y1="${y}" x2="${width}" y2="${y}" stroke="#d9d2c4" stroke-width="1"/>`);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" fill="#f3eee4"/>`,
    ...grid,
    `<polygon points="${points(outline)}" fill="#fbf8f1" stroke="#3a2f2a" stroke-width="6"/>`,
    `<polygon points="${points(corridor)}" fill="#e4dccb"/>`,
    ...slots.map((slot) => `<polygon points="${points(slot.polygon)}" fill="none" stroke="#3a2f2a" stroke-width="3"/>`),
    `<text x="${width / 2}" y="${height / 2 - 14}" font-family="sans-serif" font-size="15" fill="#7a6f66" text-anchor="middle">CORRIDOR</text>`,
    `<text x="${width / 2}" y="46" font-family="sans-serif" font-size="26" font-weight="700" fill="#7a1f24" text-anchor="middle">SYNTHETIC TEST PLAN — NOT A REAL BUILDING</text>`,
    `<text x="${width / 2}" y="${height - 28}" font-family="sans-serif" font-size="18" fill="#7a6f66" text-anchor="middle">Generated fixture · 30 units to the metre · grid 50 units</text>`,
    `</svg>`,
  ].join("");
}

let glb: ArrayBuffer | null = null;
let flat: ArrayBuffer | null = null;

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  if (process.env.NODE_ENV === "production") return new Response("Not found", { status: 404 });
  const { file } = await params;
  if (file === "tower.glb" || file === "flat-t101.glb") {
    const rendered = await openModelRender(file);
    const body = rendered ?? (file === "tower.glb" ? (glb ??= buildTowerGlb()) : (flat ??= buildSampleFlatGlb()));
    return new Response(body, {
      headers: {
        "Content-Type": "model/gltf-binary",
        "Content-Length": String(body instanceof Blob ? body.size : body.byteLength),
        "Cache-Control": "private, max-age=600",
        "X-Content-Type-Options": "nosniff",
        "X-Sample-Source": rendered ? "blender" : "generated",
      },
    });
  }
  if (file === "plan-typical.svg") {
    return new Response(planSvg(), {
      headers: {
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
      },
    });
  }
  return new Response("Not found", { status: 404 });
}
