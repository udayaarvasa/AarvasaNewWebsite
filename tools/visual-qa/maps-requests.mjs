// Google Maps request behaviour on project pages and the lab, in headless Chrome.
// Distinguishes billable map loads (each gmp-map-3d element Google instantiates is one Maps
// JavaScript 3D map load) from plain network requests (script, 3D tiles, Places).
// Usage: PLAYWRIGHT_DIR=<dir with node_modules/playwright-core> node tools/visual-qa/maps-requests.mjs <origin> [out.json]
// Optional QA_UPSTREAM=http://localhost:<port> routes local responses through another server.
// <origin> must be an origin the development Maps key's website restrictions allow.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const playwright = await import(pathToFileURL(path.join(process.env.PLAYWRIGHT_DIR || '.', 'node_modules', 'playwright-core', 'index.js')).href);
const { chromium } = playwright.default ?? playwright;
const origin = process.argv[2] || 'http://localhost:3000';
const outFile = process.argv[3];
const QUIET_MS = Number(process.env.MAPS_QUIET_MS || 15000);

function counters(page) {
  const c = { scriptLoads: 0, tiles: 0, places: 0, otherGoogle: 0 };
  page.on('request', (r) => {
    const u = r.url();
    if (u.includes('maps.googleapis.com/maps/api/js')) c.scriptLoads++;
    else if (u.includes('tile.googleapis.com') || u.includes('keyhole-pa.googleapis.com')) c.tiles++;
    else if (u.includes('places.googleapis.com') || u.includes('/maps/api/place')) c.places++;
    else if (/maps\.googleapis\.com|maps\.gstatic\.com/.test(u)) c.otherGoogle++;
  });
  return c;
}

// Counts map elements created over the page's life, so a re-created map is caught even if the old one was removed.
const COUNT_MAPS = () => {
  window.__mapsCreated = 0;
  new MutationObserver((records) => {
    for (const r of records) for (const n of r.addedNodes) {
      if (n.nodeType === 1 && (n.tagName === 'GMP-MAP-3D' || n.querySelector?.('gmp-map-3d'))) window.__mapsCreated++;
    }
  }).observe(document, { subtree: true, childList: true });
};

async function snapshot(page, c) {
  const s = await page.evaluate(() => ({ scrollY: Math.round(scrollY), mapsCreated: window.__mapsCreated || 0, mapsInDom: document.querySelectorAll('gmp-map-3d').length }));
  return { ...s, ...c };
}

async function fresh(browser, view) {
  const ctx = await browser.newContext({ viewport: view.viewport, isMobile: view.mobile, hasTouch: view.mobile });
  await ctx.addInitScript(COUNT_MAPS);
  // Keep the allowed browser origin while testing another local server without stopping it.
  // Routing disables browser cache: do not use this option for transfer/cache measurements.
  if (process.env.QA_UPSTREAM) {
    const upstream = new URL(process.env.QA_UPSTREAM);
    const visible = new URL(origin);
    if (![upstream.hostname, visible.hostname].every((h) => ["localhost", "127.0.0.1"].includes(h))) {
      throw new Error("QA_UPSTREAM is restricted to local servers");
    }
    // Never connect HMR to the unrelated server occupying the visible origin.
    await ctx.routeWebSocket("**", (socket) => socket.close());
    await ctx.route((url) => url.origin === visible.origin, async (route) => {
      const url = new URL(route.request().url());
      url.host = upstream.host;
      const response = await route.fetch({ url: url.href });
      await route.fulfill({ response });
    });
  }
  const page = await ctx.newPage();
  page.setDefaultTimeout(90000);
  return { ctx, page, c: counters(page) };
}

const VIEWS = [
  { name: 'desktop', viewport: { width: 1440, height: 900 }, mobile: false },
  { name: 'phone', viewport: { width: 390, height: 844 }, mobile: true },
];
const PAGES = ['holm-central-jumeirah-garden-city', 'reef-999-al-furjan', 'aaradhyam-prime-jatkhedi-bhopal'];
const results = [];
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  for (const view of VIEWS) {
    for (const slug of PAGES) {
      // 1. Ordinary visit: no clicks, no scrolling.
      let { ctx, page, c } = await fresh(browser, view);
      await page.goto(`${origin}/projects/${slug}`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(QUIET_MS);
      results.push({ view: view.name, page: slug, scenario: 'visit', ...(await snapshot(page, c)) });

      // 2. Intentional activation: scroll to the surroundings and open the 3D view.
      const open = page.getByRole('button', { name: /Open the 3D view|Explore area/ }).first();
      if (await open.count()) {
        await open.scrollIntoViewIfNeeded();
        const y = await page.evaluate(() => scrollY);
        if (view.mobile) await open.tap(); else await open.click();
        await page.waitForTimeout(QUIET_MS);
        const s = await snapshot(page, c);
        results.push({ view: view.name, page: slug, scenario: 'open', scrollBeforeOpen: Math.round(y), ...s });

        // 3. Tab switching inside the board (where there is one): Building, then back to Surroundings.
        const building = page.locator('[data-mode=building]:visible, [role=tab]:has-text("Floors"):visible, [role=tab]:has-text("Model"):visible').first();
        if (await building.count()) {
          if (view.mobile) await building.tap(); else await building.click();
          await page.waitForTimeout(2000);
          const surroundings = page.locator('[data-mode=surroundings]:visible, [role=tab]:has-text("surroundings"):visible').first();
          if (await surroundings.count()) { if (view.mobile) await surroundings.tap(); else await surroundings.click(); }
          await page.waitForTimeout(4000);
          results.push({ view: view.name, page: slug, scenario: 'tabs', ...(await snapshot(page, c)) });
        }

        // 4. History: a floor selection then Back (HOLM's draft has no released floors on the project page, so this may be a no-op).
        await page.goBack().catch(() => {});
        await page.waitForTimeout(3000);
        results.push({ view: view.name, page: slug, scenario: 'back', url: page.url().replace(origin, ''), ...(await snapshot(page, c)) });
      }
      await ctx.close();

      // 5. Refresh after having opened it: a new page load must not auto-load.
      ({ ctx, page, c } = await fresh(browser, view));
      await page.goto(`${origin}/projects/${slug}`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(3000);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(QUIET_MS);
      results.push({ view: view.name, page: slug, scenario: 'refresh', ...(await snapshot(page, c)) });
      await ctx.close();
    }
    // 6. The development lab's board: the demonstration auto-loads when its map is on screen.
    const { ctx, page, c } = await fresh(browser, view);
    await page.goto(`${origin}/labs/floors?bench=board`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(QUIET_MS);
    results.push({ view: view.name, page: 'labs-board', scenario: 'visit', ...(await snapshot(page, c)) });
    await page.goto(`${origin}/labs/floors?bench=board&floor=level-2`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(8000);
    results.push({ view: view.name, page: 'labs-board?floor=level-2 (opens on Building)', scenario: 'deep-link', ...(await snapshot(page, c)) });
    await ctx.close();
  }
} finally {
  await browser.close();
}
for (const r of results) console.log(JSON.stringify(r));
if (outFile) fs.writeFileSync(outFile, JSON.stringify(results, null, 2));

// These are lifecycle regressions, independent of normal Google tile-count variance.
const failures = results.filter((r) => {
  const quiet = r.scenario === 'refresh' || (r.scenario === 'visit' && !r.page.startsWith('labs-')) || r.scenario === 'deep-link';
  return quiet && (r.mapsCreated !== 0 || r.scriptLoads !== 0 || r.tiles !== 0 || r.places !== 0 || r.otherGoogle !== 0);
});
if (failures.length) {
  console.error('Unexpected automatic Google requests:', JSON.stringify(failures));
  process.exitCode = 1;
}
