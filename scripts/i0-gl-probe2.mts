// I0 audit probe — reproduce loadWorld() on the production preview
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const URL = process.env.INTRO_URL ?? 'http://127.0.0.1:4173/';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('PAGEERR', e.message));
await page.addInitScript(`Object.defineProperty(navigator, 'webdriver', { get: () => false });`);
await page.goto(URL);
await page.waitForSelector('.intro-enter');
const out = await page.evaluate(`(async () => {
  const log = [];
  try {
    const T = await import('/assets/three.module-4gI5Z-_B.js');
    log.push('three rev ' + T.REVISION);
    const iw = await import('/assets/intro-world-Cllt0gjD.js');
    const canvas = document.createElement('canvas');
    canvas.width = 800; canvas.height = 600;
    document.body.appendChild(canvas);
    try {
      const s = await iw.createIntroWorld(T, canvas, { mobile: false, reduced: false });
      await new Promise(r2 => setTimeout(r2, 500));
      log.push('world stats ' + JSON.stringify(s.stats()));
      s.dispose();
    } catch (e) { log.push('createIntroWorld FAIL: ' + (e && (e.stack || e.message || String(e))).slice(0,800)); }
  } catch (e) { log.push('three import FAIL: ' + (e && (e.stack || e.message)).slice(0,400)); }
  return log;
})()`);
console.log(JSON.stringify(out, null, 1));
await browser.close();
