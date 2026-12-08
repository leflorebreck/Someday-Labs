import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('console', (m) => { const t = m.text(); if (!/vite|DevTools|ShadowMap/.test(t)) console.log('PAGE:', t); });
page.on('pageerror', (e) => console.log('ERR:', e.message));
await page.route(/pollinations\.ai|googleapis\.com|generativelanguage/, (r) => r.fulfill({ status: 503, body: '{}' }));
await page.goto('http://localhost:5199/play?idea=' + encodeURIComponent('create a motorcycle'));
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 30000 });
await page.waitForTimeout(2500);
console.log('gestureIdeaDrag is', await page.evaluate(`typeof window.__imagine.engine.gestureIdeaDrag`));
const histLen = () => page.evaluate(`window.__imagine.engine["working"].history?.timeline?.length ?? 'n/a'`);
console.log('hist before:', await histLen());
const canvas = page.locator('canvas');
console.log('canvases:', await canvas.count());
const box = await canvas.first().boundingBox();
console.log('canvas box:', JSON.stringify(box));
// scan for a real-grab on the front wheel — chip should appear
const chip = page.locator('.select-chip');
let grabbed = false, gx0 = 0, gy0 = 0;
for (let fy = 0.45; fy <= 0.75 && !grabbed; fy += 0.05) {
  for (let fx = 0.55; fx <= 0.8 && !grabbed; fx += 0.05) {
    const x = box!.x + box!.width * fx, y = box!.y + box!.height * fy;
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x + 12, y + 4, { steps: 2 });
    const n = await page.locator('.select-chip, [class*=chip]').count();
    if (n) { grabbed = true; gx0 = x; gy0 = y; console.log('grabbed at', fx, fy, '→ chip:', await page.locator('.select-chip, [class*=chip]').first().textContent().catch(()=>'?')); }
    else await page.mouse.up();
    await page.waitForTimeout(80);
  }
}
if (grabbed) {
  await page.mouse.move(gx0 + 100, gy0, { steps: 8 });
  await page.screenshot({ path: '/tmp/p3a-08-mid-drag.png' });
  await page.mouse.up();
  await page.waitForTimeout(1800);
  const after = await page.evaluate(`window.__imagine.engine["working"].objects.find(o => o.id === 'idea-front_wheel')?.form?.position`);
  console.log('front wheel after:', JSON.stringify(after));
  console.log('hist after:', await histLen());
  await page.screenshot({ path: '/tmp/p3a-09-after-drag.png' });
}
await browser.close();
