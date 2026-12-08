import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', (e) => console.log('ERR:', e.message));
await page.route(/pollinations\.ai|googleapis\.com|generativelanguage/, (r) => r.fulfill({ status: 503, body: '{}' }));
await page.goto('http://localhost:5199/play?idea=' + encodeURIComponent('create a motorcycle'));
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 30000 });
await page.waitForTimeout(2500);
const box = (await page.locator('canvas').first().boundingBox())!;
const chip = page.locator('.command-result');
let grabbed = false, gx0 = 0, gy0 = 0;
for (let fy = 0.45; fy <= 0.75 && !grabbed; fy += 0.04) {
  for (let fx = 0.55; fx <= 0.8 && !grabbed; fx += 0.04) {
    const x = box.x + box.width * fx, y = box.y + box.height * fy;
    await page.mouse.move(x, y); await page.mouse.down();
    await page.mouse.move(x + 14, y + 4, { steps: 3 });
    await page.waitForTimeout(80);
    if (await chip.count()) {
      grabbed = true; gx0 = x; gy0 = y;
      console.log('grabbed at', fx.toFixed(2), fy.toFixed(2), '→ chip:', await chip.textContent());
    } else await page.mouse.up();
    await page.waitForTimeout(60);
  }
}
if (grabbed) {
  await page.mouse.move(gx0 + 110, gy0, { steps: 10 });
  console.log('mid-drag chip:', await chip.textContent().catch(() => 'gone'));
  await page.screenshot({ path: '/tmp/p3a-08-mid-drag.png' });
  await page.mouse.up();
  await page.waitForTimeout(2200);
  const after = await page.evaluate(`window.__imagine.engine["working"].objects.find(o => o.id === 'idea-front_wheel')?.form?.position`);
  const rear = await page.evaluate(`window.__imagine.engine["working"].objects.find(o => o.id === 'idea-rear_wheel')?.form?.position`);
  const offset = await page.evaluate(`window.__imagine.engine["working"].objects.find(o => o.id === 'idea-front_wheel')?.offset ?? null`);
  console.log('front wheel after:', JSON.stringify(after), 'rear:', JSON.stringify(rear), 'offset:', JSON.stringify(offset));
  const rb = await page.locator('.command-result').textContent().catch(() => 'none');
  console.log('readback chip:', rb);
  await page.screenshot({ path: '/tmp/p3a-09-after-drag.png' });
} else console.log('NEVER GRABBED');
await browser.close();
