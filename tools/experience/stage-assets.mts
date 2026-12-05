/**
 * Stage the REEF 3D experience's assets for local development (all gitignored):
 *
 *   public/media/m/<storageKey>/scene.glb        the five release reconstructions,
 *                                                downloaded from the production model
 *                                                CDN and checked against their sha256
 *   public/media/experience/residence/           residence.json + residence-{full,lite}.glb
 *                                                from tools/sample-flat/export_walkable.py
 *
 *   node --experimental-strip-types tools/experience/stage-assets.mts [residence-build-dir] [destination]
 *
 * The residence build dir defaults to media-pilot/.staging/residence.
 */
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { REEF_RELEASE_MODELS } from "../../src/lib/reef-release-models.ts";
import { PROD_PUBLIC_MODEL_ORIGIN } from "../../src/lib/viewer/media-origin.ts";

const root = process.cwd();
const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

for (const [slug, m] of Object.entries(REEF_RELEASE_MODELS)) {
  const dir = join(root, "public/media", m.storageKey);
  const file = join(dir, m.entryFile);
  try {
    if (sha256(await readFile(file)) === m.contentHash) {
      console.log(`ok      ${slug}`);
      continue;
    }
  } catch {
    // not staged yet
  }
  const res = await fetch(`${PROD_PUBLIC_MODEL_ORIGIN}/${m.storageKey}/${m.entryFile}`);
  if (!res.ok) throw new Error(`${slug}: HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (sha256(bytes) !== m.contentHash) throw new Error(`${slug}: checksum mismatch`);
  await mkdir(dir, { recursive: true });
  await writeFile(file, bytes);
  console.log(`fetched ${slug} (${(bytes.length / 1e6).toFixed(2)} MB)`);
}

const build = process.argv[2] ?? join(root, "media-pilot/.staging/residence");
const destination = process.argv[3] ?? "residence";
const meta = JSON.parse(await readFile(join(build, "residence.json"), "utf8"));
if (meta.synthetic !== true || !String(meta.label).includes("Illustrative")) {
  throw new Error("residence.json must be the labelled synthetic residence");
}
if (!/^[a-z0-9][a-z0-9-]*$/.test(destination)) throw new Error("destination must be a versioned lowercase path segment");
const out = join(root, "public/media/experience", destination);
await mkdir(out, { recursive: true });
for (const [variant, v] of Object.entries(meta.variants as Record<string, { file: string; sha256: string }>)) {
  const src = join(build, v.file);
  if (sha256(await readFile(src)) !== v.sha256) throw new Error(`${variant}: checksum does not match residence.json`);
  await copyFile(src, join(out, v.file));
  console.log(`copied  residence ${variant} (${((await stat(src)).size / 1e6).toFixed(2)} MB)`);
}
await copyFile(join(build, "residence.json"), join(out, "residence.json"));
console.log(`staged  ${out}`);
