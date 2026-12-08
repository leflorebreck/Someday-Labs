// I0 audit probe — why does the WebGL intro not mount under headless Chrome?
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const URL = process.env.INTRO_URL ?? 'http://127.0.0.1:5199/';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('PAGEERR', e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('CON', m.type(), m.text().slice(0, 300)); });
await page.addInitScript(`Object.defineProperty(navigator, 'webdriver', { get: () => false });`);
await page.goto(URL);
await page.waitForSelector('.intro-enter');
const out = await page.evaluate(`(async () => {
  const log = [];
  try {
    const [{ createIntroWorld }, { three }] = await Promise.all([import('/src/shell/intro-world.ts'), import('/src/space/render.ts')]);
    log.push('imports ok');
    const T = await three();
    log.push('three ok ' + T.REVISION);
    const canvas = document.createElement('canvas');
    canvas.width = 800; canvas.height = 600;
    try {
      const s = await createIntroWorld(T, canvas, { mobile: false, reduced: false });
      log.push('world ok ' + JSON.stringify(s.stats()));
    } catch (e) { log.push('world FAIL ' + (e && (e.stack || e.message || String(e))).slice(0, 500)); }
  } catch (e) { log.push('top FAIL ' + (e && (e.stack || e.message || String(e))).slice(0, 500)); }
  return log;
})()`);
console.log(JSON.stringify(out, null, 1));
await browser.close();
