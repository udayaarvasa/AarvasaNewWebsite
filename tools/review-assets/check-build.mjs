// Inspect a finished `next build` for the staging review route and its assets.
// Usage: node tools/review-assets/check-build.mjs <project dir> <absent|present>
//   absent  — what every production build must show: no /review route, no review chunk, no staged asset
//   present — a review build: the route is compiled and all pinned assets are in public/review-assets
import fs from 'node:fs';
import path from 'node:path';

const [dir = '.', expect = 'absent'] = process.argv.slice(2);
const read = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : '');
const routes = read(path.join(dir, '.next', 'app-path-routes-manifest.json'));
const facts = {
  routeInManifest: /"\/review\//.test(routes),
  serverPage: fs.existsSync(path.join(dir, '.next', 'server', 'app', 'review')),
  stagedAssets: fs.existsSync(path.join(dir, 'public', 'review-assets')),
  reviewCopyInServerBundle: false,
};
// The page's banner text must not be in any emitted file of a build without the route.
const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : []);
for (const f of walk(path.join(dir, '.next', 'server')).concat(walk(path.join(dir, '.next', 'static')))) {
  if (/\.(js|html|json|rsc)$/.test(f) && fs.readFileSync(f, 'utf8').includes('Four-mode review')) { facts.reviewCopyInServerBundle = true; break; }
}
const ok = expect === 'absent'
  ? !facts.routeInManifest && !facts.serverPage && !facts.stagedAssets && !facts.reviewCopyInServerBundle
  : facts.routeInManifest && facts.serverPage && facts.stagedAssets;
console.log(JSON.stringify({ expect, ...facts, ok }));
process.exitCode = ok ? 0 : 1;
