// Before/after captures of the four-mode demo in headless Chrome (software WebGL 2).
// Usage: node tools/visual-qa/capture.mjs <origin> <out-dir> [modes...]
//   modes: building dollhouse tour mobile surroundings (default: all but surroundings)
// Playwright is not a project dependency: it is loaded from PLAYWRIGHT_DIR (a folder containing
// node_modules/playwright-core), so the QA tooling never changes the site's install.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const playwright = await import(pathToFileURL(path.join(process.env.PLAYWRIGHT_DIR || '.', 'node_modules', 'playwright-core', 'index.js')).href);
const { chromium } = playwright.default ?? playwright;

const origin = process.argv[2];
const out = process.argv[3];
const modes = process.argv.slice(4).length ? process.argv.slice(4) : ['building', 'dollhouse', 'tour', 'mobile'];
const ROOMS = ['living', 'kitchen', 'bedroom', 'guest', 'bathroom'];
fs.mkdirSync(out, { recursive: true });
const timings = {};

async function viewerReady(page, kind, timeout = 90000) {
  const t = Date.now();
  await page.locator(`section[data-viewer-kind="${kind}"][data-viewer-status="ready"]`).first().waitFor({ timeout });
  return Date.now() - t;
}
async function settle(page, ms = 2500) {
  await page.waitForTimeout(ms);
}
async function shotViewer(page, kind, file) {
  const el = page.locator(`section[data-viewer-kind="${kind}"]`).first();
  await el.scrollIntoViewIfNeeded();
  await settle(page, 1200);
  await el.screenshot({ path: path.join(out, file) });
}

(async () => {
  const browser = await chromium.launch({
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  try {
    if (modes.includes('building')) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
      await page.goto(`${origin}/labs/floors?bench=board&floor=level-2`, { waitUntil: 'networkidle' });
      const load = page.getByRole('button', { name: 'Load the building' });
      if (await load.count()) { await load.scrollIntoViewIfNeeded(); await load.click(); }
      timings.building = await viewerReady(page, 'model');
      await settle(page);
      await shotViewer(page, 'model', 'building.png');
      const canvas = page.locator('section[data-viewer-kind="model"] canvas').first();
      const box = await canvas.boundingBox();
      await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.42);
      for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, -240); await page.waitForTimeout(120); }
      await settle(page, 2500);
      await shotViewer(page, 'model', 'building-closeup.png');
      await page.close();
    }
    if (modes.includes('dollhouse')) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
      await page.goto(`${origin}/labs/floors?bench=board&floor=level-1&unit=t-101&view=dollhouse`, { waitUntil: 'networkidle' });
      await page.locator('section[data-viewer-kind="model"]').first().scrollIntoViewIfNeeded();
      timings.dollhouse = await viewerReady(page, 'model');
      await settle(page, 3500);
      await shotViewer(page, 'model', 'dollhouse.png');
      await page.close();
    }
    if (modes.includes('tour')) {
      for (const room of ROOMS) {
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
        await page.goto(`${origin}/labs/floors?bench=board&floor=level-1&unit=t-101&view=tour&room=${room}`, { waitUntil: 'networkidle' });
        await page.locator('section[data-viewer-kind="panorama"]').first().scrollIntoViewIfNeeded();
        timings[`tour-${room}`] = await viewerReady(page, 'panorama');
        await settle(page, 2000);
        await shotViewer(page, 'panorama', `tour-${room}.png`);
        await page.close();
      }
    }
    if (modes.includes('mobile')) {
      const opts = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
      let page = await browser.newPage(opts);
      await page.goto(`${origin}/labs/floors?bench=board&floor=level-1&unit=t-101&view=dollhouse`, { waitUntil: 'networkidle' });
      await page.locator('section[data-viewer-kind="model"]').first().scrollIntoViewIfNeeded();
      timings['mobile-dollhouse'] = await viewerReady(page, 'model');
      await settle(page, 3000);
      await page.screenshot({ path: path.join(out, 'mobile-dollhouse.png') });
      await page.close();
      page = await browser.newPage(opts);
      await page.goto(`${origin}/labs/floors?bench=board&floor=level-1&unit=t-101&view=tour&room=living`, { waitUntil: 'networkidle' });
      await page.locator('section[data-viewer-kind="panorama"]').first().scrollIntoViewIfNeeded();
      timings['mobile-tour'] = await viewerReady(page, 'panorama');
      await settle(page, 2000);
      await page.screenshot({ path: path.join(out, 'mobile-tour-living.png') });
      await page.close();
      page = await browser.newPage(opts);
      await page.goto(`${origin}/labs/floors?bench=board&floor=level-2`, { waitUntil: 'networkidle' });
      const load = page.getByRole('button', { name: 'Load the building' });
      if (await load.count()) { await load.scrollIntoViewIfNeeded(); await load.tap(); }
      timings['mobile-building'] = await viewerReady(page, 'model');
      await settle(page, 2500);
      await page.screenshot({ path: path.join(out, 'mobile-building.png') });
      await page.close();
    }
    if (modes.includes('surroundings')) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
      await page.goto(`${origin}/labs/floors?bench=board&floor=level-2`, { waitUntil: 'domcontentloaded' });
      const surround = page.locator('[data-mode=surroundings]').first();
      if (await surround.count()) await surround.click();
      const open = page.getByRole('button', { name: 'Open the 3D view' });
      if (await open.count()) await open.click().catch(() => {});
      const map = page.locator('gmp-map-3d').first();
      await map.waitFor({ timeout: 60000 });
      await map.scrollIntoViewIfNeeded();
      await page.evaluate(() => { const m = document.querySelector('gmp-map-3d'); m.range = 90; m.tilt = 68; m.heading = 210; });
      await page.waitForTimeout(20000);
      await map.screenshot({ path: path.join(out, 'surroundings.png') });
      await page.close();
    }
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(out, 'timings.json'), JSON.stringify(timings, null, 2));
    console.log(JSON.stringify(timings));
  }
})().catch((e) => { console.error(e.message.split('\n')[0]); process.exitCode = 1; });
