import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, body: '{}' }));
await page.goto('http://localhost:5199/play');
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await page.evaluate((t) => { const im = (window as any).__imagine; im.engine['working'].seed = 1; im.engine.type(t); }, 'a lush valley');
await page.waitForFunction('!!window.__imagine.engine["working"]?.generation?.spec', undefined, { timeout: 20000 });
await page.waitForTimeout(6000);
const info = await page.evaluate(`(() => {
  const all = [...document.querySelectorAll('*')].filter(e => {
    const r = e.getBoundingClientRect();
    return r.width > 600 && r.height > 400 && e.offsetParent !== null;
  }).map(e => ({
    tag: e.tagName, cls: (e.className?.toString() ?? '').slice(0, 60), id: e.id,
    z: getComputedStyle(e).zIndex, pos: getComputedStyle(e).position, op: getComputedStyle(e).opacity,
  }));
  return all;
})()`);
console.log(JSON.stringify(info, null, 1));
await browser.close();
