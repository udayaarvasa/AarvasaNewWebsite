// Four-mode navigation journey in headless Chrome: apartment room list → tour, room-to-room hotspot,
// tour → apartment by the mode bar, browser Back, and a direct room link. Phone (390 px, touch) and
// desktop (1280 px), each with and without reduced motion.
// Usage: PLAYWRIGHT_DIR=<folder with node_modules/playwright-core> [JOURNEY_HOST=localhost] node tools/visual-qa/journey.mjs <port> [<port> ...]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const playwright = await import(pathToFileURL(path.join(process.env.PLAYWRIGHT_DIR || '.', 'node_modules', 'playwright-core', 'index.js')).href);
const { chromium } = playwright.default ?? playwright;

const VIEWS = [
  { name: 'phone-390', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  { name: 'desktop-1280', viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false },
];
const MOTIONS = ['no-preference', 'reduce'];

async function run(browser, port, view, motion) {
  const base = `http://${process.env.JOURNEY_HOST || "127.0.0.1"}:${port}/labs/floors?bench=board&floor=level-1&unit=t-101`;
  const page = await browser.newPage({ viewport: view.viewport, isMobile: view.isMobile, hasTouch: view.hasTouch, reducedMotion: motion });
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const out = { port, view: view.name, motion, checks: {} };
  const record = (name, pass, detail) => { out.checks[name] = { pass, ...detail }; };
  const pano = () => page.locator('section[data-viewer-kind="panorama"]');
  const waitReady = async (loc, ms = 20000) => {
    const t = Date.now();
    try { await loc.locator('xpath=self::*[@data-viewer-status="ready"]').waitFor({ timeout: ms }); return Date.now() - t; } catch { return null; }
  };
  /** Resolves once the page has stopped scrolling for 300 ms (a smooth scroll takes ~0.5 s in headless Chrome). */
  const settled = () => page.evaluate(() => new Promise((resolve) => { let last = scrollY, still = 0; const tick = () => { still = scrollY === last ? still + 1 : 0; last = scrollY; if (still >= 6) resolve(); else setTimeout(tick, 50); }; tick(); }));
  const rect = (loc) => loc.evaluate((e) => { const r = e.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), vh: innerHeight, y: Math.round(scrollY) }; });
  try {
    // 1. Apartment room list → tour.
    await page.goto(`${base}&view=dollhouse`, { waitUntil: 'networkidle' });
    const room = page.locator('[data-dollhouse-room=kitchen]');
    await room.scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    const yBefore = await page.evaluate(() => Math.round(scrollY));
    if (view.hasTouch) await room.tap(); else await room.click();
    await page.locator('[data-unit-tour]').waitFor();
    const at150 = await page.evaluate(() => Math.round(scrollY));
    const readyMs = await waitReady(pano());
    await settled();
    const r1 = await rect(pano());
    const onScreen = r1.top >= 0 && r1.top < r1.vh * 0.6;
    record('roomListToTour', onScreen && readyMs !== null, { yBefore, yAt150ms: at150, panoTop: r1.top, vh: r1.vh, readyMs, url: new URL(page.url()).search });

    // 2. Room-to-room hotspot: replaces the history entry, keeps the scroll position.
    const len = await page.evaluate(() => history.length);
    // Baseline once the previous step's smooth scroll has finished (~0.5 s in headless Chrome).
    await settled();
    const y2 = await page.evaluate(() => Math.round(scrollY));
    await page.locator('[aria-label="Back to the sample living room"]').first().dispatchEvent('click');
    await page.waitForFunction(() => new URL(location.href).searchParams.get('room') === 'living');
    const hopReady = await waitReady(pano());
    const y3 = await page.evaluate(() => Math.round(scrollY));
    const len2 = await page.evaluate(() => history.length);
    record('hotspotHop', hopReady !== null && Math.abs(y3 - y2) < 2 && len2 === len, { scrollBefore: y2, scrollAfter: y3, historyBefore: len, historyAfter: len2, readyMs: hopReady });

    // 3. Tour → apartment through the mode bar.
    const apt = page.locator('[data-mode=apartment]:visible').first();
    if (view.hasTouch) await apt.tap(); else await apt.click();
    await page.locator('[data-unit-dollhouse]').waitFor();
    await page.waitForTimeout(motion === 'reduce' ? 300 : 1200);
    const stage = await page.locator('[data-explore-stage]').first().evaluate((e) => { const r = e.getBoundingClientRect(); return { top: Math.round(r.top), vh: innerHeight }; });
    const modelReady = await waitReady(page.locator('section[data-viewer-kind="model"]'));
    record('tourToApartment', stage.top > -150 && stage.top < stage.vh * 0.5 && modelReady !== null, { explorerTop: stage.top, modelReadyMs: modelReady, url: new URL(page.url()).search });

    // 4. Browser Back returns to the tour (same room), on screen and loaded.
    await page.goBack();
    await page.locator('[data-unit-tour]').waitFor();
    const backReady = await waitReady(pano());
    await settled();
    const r4 = await rect(pano());
    record('browserBackToTour', backReady !== null && new URL(page.url()).searchParams.get('room') === 'living' && r4.bottom > 0 && r4.top < r4.vh, { panoTop: r4.top, readyMs: backReady, url: new URL(page.url()).search });

    // 5. Direct room link: no jump on load; the panorama loads when it is on screen.
    const fresh = await browser.newPage({ viewport: view.viewport, isMobile: view.isMobile, hasTouch: view.hasTouch, reducedMotion: motion });
    await fresh.goto(`${base}&view=tour&room=bathroom`, { waitUntil: 'networkidle' });
    await fresh.waitForTimeout(800);
    const loadY = await fresh.evaluate(() => Math.round(scrollY));
    const p5 = fresh.locator('section[data-viewer-kind="panorama"]');
    const before = await p5.evaluate((e) => ({ status: e.dataset.viewerStatus, top: Math.round(e.getBoundingClientRect().top), vh: innerHeight }));
    await p5.scrollIntoViewIfNeeded();
    const deepReady = await (async () => { const t = Date.now(); try { await fresh.locator('section[data-viewer-kind="panorama"][data-viewer-status="ready"]').waitFor({ timeout: 20000 }); return Date.now() - t; } catch { return null; } })();
    const scene = await fresh.locator('[data-minimap-scene=bathroom][aria-current=location]').count();
    const wide = await fresh.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    // Since 26da04b a direct room link brings the tour into view on load; it must be on screen and loaded.
    const onScreen5 = before.top >= 0 && before.top < before.vh * 0.6;
    record('directRoomLink', onScreen5 && deepReady !== null && scene === 1 && wide, { scrollOnLoad: loadY, statusOnLoad: before.status, panoTopOnLoad: before.top, readyMs: deepReady, minimapMarksBathroom: scene === 1, noHorizontalOverflow: wide });
    await fresh.close();
  } catch (e) {
    out.error = e.message.split('\n')[0];
  }
  out.pageErrors = errors.slice(0, 3);
  await page.close();
  return out;
}

const main = async () => {
  const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const results = [];
  try {
    for (const port of process.argv.slice(2)) for (const view of VIEWS) for (const motion of MOTIONS) {
      const r = await run(browser, port, view, motion);
      results.push(r);
      const flat = Object.entries(r.checks).map(([k, v]) => `${k}:${v.pass ? 'PASS' : 'FAIL'}`).join(' ');
      console.log(`${port} ${view.name} ${motion} ${flat}${r.error ? ' ERROR ' + r.error : ''}`);
    }
  } finally {
    await browser.close();
  }
  const out = process.env.JOURNEY_OUT || '.';
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, `journey-${process.argv.slice(2).join('-')}.json`), JSON.stringify(results, null, 2));
  if (results.some((r) => r.error || Object.values(r.checks).some((c) => !c.pass))) process.exitCode = 1;
};

await main();
