// Staging review builds only: download the synthetic review assets from their private bucket
// into public/review-assets/<sha256[:16]>/<file>, and verify every byte against the SHA-256 and
// size pinned in src/lib/explore/review-assets.json. Any mismatch, missing file or unexpected
// setting fails the build; nothing is served unverified.
// Usage (amplify.yml preBuild, guarded by AARVASA_REVIEW_DEMO=staging):
//   AARVASA_REVIEW_DEMO=staging AARVASA_REVIEW_ASSETS_BUCKET=<bucket> node tools/review-assets/fetch.mjs
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHA256 = /^[a-f0-9]{64}$/;
const FILE = /^[a-z0-9][a-z0-9-]*\.(?:glb|jpg|svg)$/;
const BUCKET = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;

export function loadManifest(root = ROOT) {
  const { assets } = JSON.parse(fs.readFileSync(path.join(root, 'src/lib/explore/review-assets.json'), 'utf8'));
  if (!Array.isArray(assets) || assets.length === 0) throw new Error('review asset manifest is empty');
  for (const a of assets) if (!SHA256.test(a.sha256) || !FILE.test(a.file) || !(a.bytes > 0)) throw new Error(`invalid manifest entry: ${JSON.stringify(a)}`);
  return assets;
}

/** True when the file at `file` is exactly the pinned asset. */
export function verifyAsset(file, asset) {
  if (!fs.existsSync(file)) return false;
  const data = fs.readFileSync(file);
  return data.length === asset.bytes && createHash('sha256').update(data).digest('hex') === asset.sha256;
}

export function keyFor(asset) {
  return `${asset.sha256.slice(0, 16)}/${asset.file}`;
}

function main() {
  if (process.env.AARVASA_REVIEW_DEMO !== 'staging') throw new Error('refusing: AARVASA_REVIEW_DEMO is not "staging" (review assets belong to staging review builds only)');
  const bucket = process.env.AARVASA_REVIEW_ASSETS_BUCKET ?? '';
  if (!BUCKET.test(bucket)) throw new Error('refusing: AARVASA_REVIEW_ASSETS_BUCKET is missing or not a bucket name');
  const assets = loadManifest();
  let bytes = 0;
  for (const asset of assets) {
    const dest = path.join(ROOT, 'public', 'review-assets', keyFor(asset));
    if (!verifyAsset(dest, asset)) {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      execFileSync('aws', ['s3', 'cp', `s3://${bucket}/${keyFor(asset)}`, dest, '--only-show-errors'], { stdio: ['ignore', 'inherit', 'inherit'] });
      if (!verifyAsset(dest, asset)) {
        fs.rmSync(dest, { force: true });
        throw new Error(`hash or size mismatch: ${keyFor(asset)}`);
      }
    }
    bytes += asset.bytes;
  }
  console.log(`review assets: ${assets.length} files, ${bytes} bytes, all SHA-256 verified`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main();
  } catch (error) {
    console.error(`review assets: ${error.message}`);
    process.exit(1);
  }
}
