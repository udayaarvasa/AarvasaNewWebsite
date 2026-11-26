import { existsSync, openAsBlob } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";

/**
 * Where the Blender build of the sample flat (tools/sample-flat/build_scene.py)
 * left its outputs, for the development lab's routes. Server-only and
 * development-only: the files live in a gitignored staging directory and are
 * never part of a build.
 *
 * Looked up in AARVASA_SAMPLE_FLAT_DIR, then media-pilot/.staging/sample-flat/final
 * under the server's working directory. Without a build, the lab falls back to
 * the generated preview versions of the same flat.
 */
export function sampleFlatRenderDir(): string | null {
  const candidates = [process.env.AARVASA_SAMPLE_FLAT_DIR, join(process.cwd(), "media-pilot", ".staging", "sample-flat", "final")];
  return candidates.find((dir): dir is string => typeof dir === "string" && dir.length > 0 && existsSync(join(dir, "build-final.json"))) ?? null;
}

/** Only names owned by the lab may resolve inside its ignored staging directory. */
export async function readSampleFlatRender(file: `pano-${string}-4096.jpg`): Promise<Buffer | null> {
  if (process.env.NODE_ENV === "production") return null;
  const dir = sampleFlatRenderDir();
  if (!dir || !/^pano-[a-z]+-4096\.jpg$/.test(file)) return null;
  const path = join(dir, file);
  return existsSync(path) ? readFile(path) : null;
}

/**
 * Where the Blender build of the TEST-TOWER (tools/test-tower/build_tower.py) left its model:
 * AARVASA_TEST_TOWER_DIR, then a `test-tower` folder beside the sample flat's staging folder,
 * then media-pilot/.staging/test-tower under the server's working directory.
 */
export function testTowerRenderDir(): string | null {
  const flat = process.env.AARVASA_SAMPLE_FLAT_DIR;
  const candidates = [
    process.env.AARVASA_TEST_TOWER_DIR,
    flat ? join(dirname(dirname(flat)), "test-tower") : undefined,
    join(process.cwd(), "media-pilot", ".staging", "test-tower"),
  ];
  return candidates.find((dir): dir is string => typeof dir === "string" && dir.length > 0 && existsSync(join(dir, "build.json")) && existsSync(join(dir, "tower.glb"))) ?? null;
}

/** A disk-backed response body. The server streams it without buffering the GLB. */
export async function openModelRender(file: "tower.glb" | "flat-t101.glb"): Promise<Blob | null> {
  if (process.env.NODE_ENV === "production") return null;
  const tower = file === "tower.glb";
  const dir = tower ? testTowerRenderDir() : sampleFlatRenderDir();
  if (!dir) return null;
  const path = join(dir, tower ? "tower.glb" : "dollhouse.glb");
  return existsSync(path) ? openAsBlob(path) : null;
}
