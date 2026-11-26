// Phone checks for the four-mode board, in headless Chrome with touch emulation (not a real device):
// viewing height per mode, overlapping on-stage controls, the floor sheet folding away, touch floor
// selection, one-finger orbit and two-finger pinch on the building, fullscreen, mode bar fit, and
// repeatable apartment framing (the canvas's data-camera-home across reloads).
// Usage: PLAYWRIGHT_DIR=<dir with node_modules/playwright-core> [QA_HOST=127.0.0.1] [QA_OUT=dir] node tools/visual-qa/mobile.mjs <port>
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const playwright = await import(pathToFileURL(path.join(process.env.PLAYWRIGHT_DIR || '.', 'node_modules', 'playwright-core', 'index.js')).href);
const { chromium } = playwright.default ?? playwright;
const port = process.argv[2] || '3220';
const origin = `http://${process.env.QA_HOST || '127.0.0.1'}:${port}`;
const outDir = process.env.QA_OUT || '.';
fs.mkdirSync(outDir, { recursive: true });

const PHONES = [
  { name: 'phone-390', viewport: { width: 390, height: 844 } },
  { name: 'phone-360', viewport: { width: 360, height: 740 } },
];

/** Every visible, clickable control drawn over a viewer; any two that overlap are reported. */
const OVERLAPS = (sel) => {
  const stage = document.querySelector(sel);
  if (!stage) return { error: `no ${sel}` };
  const s = stage.getBoundingClientRect();
  const controls = [...stage.querySelectorAll('button, a[href], input, [role=toolbar], [role=note]')]
    .filter((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.position === 'absolute'; })
    .map((e) => ({ e, r: e.getBoundingClientRect(), name: (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 40) }));
  const overlaps = [];
  for (let i = 0; i < controls.length; i++) for (let j = i + 1; j < controls.length; j++) {
    const a = controls[i], b = controls[j];
    if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
    const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
    const y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (x > 1 && y > 1) overlaps.push(`${a.name} × ${b.name}`);
  }
  const outside = controls.filter((c) => c.r.left < s.left - 1 || c.r.right > s.right + 1).map((c) => c.name);
  return { stageHeight: Math.round(s.height), controls: controls.length, overlaps, outside, overflowX: document.documentElement.scrollWidth > innerWidth };
};

async function touchDrag(cdp, from, to, steps = 8) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y, id: 1 }] });
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t, id: 1 }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
async function pinch(cdp, c, from, to, steps = 8) {
  const pts = (d) => [{ x: c.x - d, y: c.y, id: 1 }, { x: c.x + d, y: c.y, id: 2 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(from) });
  for (let i = 1; i <= steps; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(from + ((to - from) * i) / steps) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
const canvasShot = async (page, sel) => (await page.locator(`${sel} canvas`).first().screenshot()).toString('base64');

async function run(browser, phone) {
  const ctx = await browser.newContext({ viewport: phone.viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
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
  let page = await ctx.newPage();
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const cdp = await ctx.newCDPSession(page);
  const out = { phone: phone.name, checks: {} };
  const record = (name, pass, detail = {}) => { out.checks[name] = { pass, ...detail }; };
  const heightOf = (sel) => page.locator(sel).first().evaluate((e) => Math.round(e.getBoundingClientRect().height)).catch(() => null);
  const ready = (sel, ms = 45000) => page.locator(`${sel}[data-viewer-status=ready]`).first().waitFor({ timeout: ms }).then(() => true, () => false);
  try {
    // Surroundings (Mode 1): the lab board opens its map once it is on screen (needs a Maps key that allows this origin).
    await page.goto(`${origin}/labs/floors?bench=board`, { waitUntil: 'domcontentloaded' });
    // On a phone the board starts below the fold; the lab's map only opens once it is on screen.
    await page.locator('[data-explore-area]').first().scrollIntoViewIfNeeded();
    const mapReady = await page.locator('[data-explore-area=ready]').first().waitFor({ timeout: 40000 }).then(() => true, () => false);
    await page.waitForTimeout(1500);
    const surroundings = await page.evaluate(OVERLAPS, '[data-explore-area-stage]');
    const mapHeight = await heightOf('[data-explore-area-stage]');
    await page.screenshot({ path: path.join(outDir, `${phone.name}-surroundings.png`) });
    record('surroundingsControls', mapReady && surroundings.overlaps.length === 0 && surroundings.outside.length === 0 && !surroundings.overflowX, { ready: mapReady, ...surroundings, scrollY: await page.evaluate(() => Math.round(scrollY)) });

    // Building (Mode 2), opened through the mode bar.
    const bar = await page.locator('[data-mode]').first().evaluate((e) => { const bar = e.parentElement; const r = bar.getBoundingClientRect(); const btns = [...bar.querySelectorAll('[data-mode]')].map((b) => b.getBoundingClientRect()); return { width: Math.round(r.width), vw: innerWidth, minButtonHeight: Math.round(Math.min(...btns.map((b) => b.height))), buttons: btns.length, wraps: new Set(btns.map((b) => Math.round(b.top))).size > 1 }; });
    record('modeBarFits', bar.width <= bar.vw && bar.minButtonHeight >= 40 && !bar.wraps, bar);
    // Centre the mode bar first: under the sticky site header a tap would land on the header.
    const buildingTab = page.locator('[data-mode=building]:visible').first();
    await buildingTab.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await buildingTab.tap();
    const model = 'section[data-viewer-kind="model"]';
    // The building loads on a tap (loadOn "interaction"): the viewer's own load button.
    const loadBtn = page.locator(`${model}:visible`).getByRole("button", { name: /^(Load|Open)/ }).first();
    await loadBtn.waitFor({ timeout: 15000 }).catch(() => {});
    if (await page.locator(`${model}[data-viewer-status=ready]`).count() === 0 && await loadBtn.count()) {
      await loadBtn.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await loadBtn.tap().catch(() => {});
    }
    const buildingReady = await ready(model);
    await page.waitForTimeout(1200);
    const building = await page.evaluate(OVERLAPS, '[data-explore-panel]');
    const buildingHeight = await heightOf(model);
    record('buildingControls', buildingReady && building.overlaps.length === 0 && building.outside.length === 0 && !building.overflowX, { ready: buildingReady, ...building });
    await page.screenshot({ path: path.join(outDir, `${phone.name}-building.png`) });

    // Touch: one-finger orbit and two-finger pinch change the picture.
    const box = await page.locator(`${model} canvas`).first().boundingBox();
    const c = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const s0 = await canvasShot(page, model);
    await touchDrag(cdp, { x: c.x - 60, y: c.y }, { x: c.x + 60, y: c.y });
    await page.waitForTimeout(900);
    const s1 = await canvasShot(page, model);
    await pinch(cdp, c, 40, 120);
    await page.waitForTimeout(900);
    const s2 = await canvasShot(page, model);
    record('touchOrbitAndPinch', s0 !== s1 && s1 !== s2, { orbitChanged: s0 !== s1, pinchChanged: s1 !== s2, pageScrollAfter: await page.evaluate(() => Math.round(scrollY)) });

    // Touch floor selection: the floor rail, then the sheet folds away and back.
    const floorBtn = page.locator('[data-floor-id]:visible').nth(1);
    const floorId = await floorBtn.getAttribute('data-floor-id');
    await floorBtn.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await floorBtn.tap();
    await page.waitForFunction((id) => new URL(location.href).searchParams.get('floor') === id, floorId).catch(() => {});
    const picked = new URL(page.url()).searchParams.get('floor');
    record('touchFloorSelection', picked === floorId, { floorId, url: new URL(page.url()).search });
    const fold = page.locator('[data-explore-panel] aside button[aria-expanded]').last();
    await fold.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const sheetBefore = await page.locator('[data-explore-panel] aside').evaluate((e) => Math.round(e.getBoundingClientRect().height));
    await fold.tap();
    const sheetAfter = await page.locator('[data-explore-panel] aside').evaluate((e) => Math.round(e.getBoundingClientRect().height));
    const folded = (await fold.getAttribute('aria-expanded')) === 'false';
    await fold.tap();
    const reopened = (await fold.getAttribute('aria-expanded')) === 'true';
    record('sheetFolds', folded && reopened && sheetAfter < sheetBefore, { sheetBefore, sheetAfter, folded, reopened });

    // Fullscreen (the stage's own button), then out again.
    const fs1 = page.getByRole('button', { name: /full ?screen/i }).first();
    if (await fs1.count()) {
      await fs1.evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await fs1.tap();
      await page.waitForTimeout(600);
      const inFs = await page.evaluate(() => Boolean(document.fullscreenElement));
      const fsLayout = inFs ? await page.evaluate(OVERLAPS, '[data-explore-panel]') : null;
      await page.evaluate(() => document.fullscreenElement && document.exitFullscreen());
      await page.waitForTimeout(400);
      record('fullscreen', inFs && fsLayout.overlaps.length === 0, { inFullscreen: inFs, overlaps: fsLayout?.overlaps });
    } else record('fullscreen', false, { note: 'no fullscreen button found' });

    // Apartment (Mode 3): viewing height and controls, and the same opening camera on every load.
    // Camera reload checks are independent of the preceding SPA floor/history journey.
    // A fresh page avoids racing its pending navigation when starting a direct link.
    await page.close();
    page = await ctx.newPage();
    page.setDefaultTimeout(30000);
    page.on("pageerror", (e) => errors.push(e.message));
    const homes = [];
    for (let i = 0; i < 3; i++) {
      await page.goto(`${origin}/labs/floors?bench=board&floor=level-1&unit=t-101&view=dollhouse`, { waitUntil: 'networkidle' });
      // The apartment loads once it is on screen.
      await page.locator(`${model}:visible`).first().evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
      const ok = await ready(model);
      await page.waitForTimeout(800);
      homes.push(ok ? await page.locator(`${model} canvas`).first().getAttribute('data-camera-home') : null);
    }
    const apartment = await page.evaluate(OVERLAPS, `${model}`);
    const apartmentHeight = await heightOf(model);
    await page.screenshot({ path: path.join(outDir, `${phone.name}-apartment.png`) });
    record('apartmentFramingRepeatable', homes.every((h) => h && h === homes[0]), { homes });
    record('apartmentControls', apartment.overlaps.length === 0 && apartment.outside.length === 0 && !apartment.overflowX, apartment);

    // 360° tour (Mode 4).
    await page.goto(`${origin}/labs/floors?bench=board&floor=level-1&unit=t-101&view=tour&room=living`, { waitUntil: 'networkidle' });
    const pano = 'section[data-viewer-kind="panorama"]';
    await page.locator(`${pano}:visible`).first().evaluate((e) => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const tourReady = await ready(pano);
    await page.waitForTimeout(800);
    const tour = await page.evaluate(OVERLAPS, '[data-unit-tour]');
    const tourHeight = await heightOf(pano);
    await page.screenshot({ path: path.join(outDir, `${phone.name}-tour.png`) });
    record('tourControls', tourReady && tour.overlaps.length === 0 && tour.outside.length === 0 && !tour.overflowX, { ready: tourReady, ...tour });

    // Consistent viewing height: all four stages within 5% of each other.
    const heights = { surroundings: mapHeight, building: buildingHeight, apartment: apartmentHeight, tour: tourHeight };
    const hs = Object.values(heights).filter(Boolean);
    record('viewingHeightConsistent', hs.length === 4 && Math.max(...hs) / Math.min(...hs) <= 1.05, heights);
  } catch (e) {
    out.error = e.message.split('\n')[0];
  }
  out.pageErrors = errors.slice(0, 3);
  await ctx.close();
  return out;
}

const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const results = [];
try {
  for (const phone of PHONES) {
    const r = await run(browser, phone);
    results.push(r);
    console.log(`${phone.name} ${Object.entries(r.checks).map(([k, v]) => `${k}:${v.pass ? 'PASS' : 'FAIL'}`).join(' ')}${r.error ? ' ERROR ' + r.error : ''}`);
  }
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(outDir, `mobile-${port}.json`), JSON.stringify(results, null, 2));
if (results.some((r) => r.error || Object.values(r.checks).some((c) => !c.pass))) process.exitCode = 1;
