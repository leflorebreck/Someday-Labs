import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await b.newPage();
await page.addInitScript(() => { (globalThis as any).__IMAGINE_CONSTRUCT = true; });
await page.route(/pollinations\.ai|googleapis\.com|\/api\/imagine\//, (r) => r.fulfill({ status: 503, body: '{}' }));
for (const idea of ['a mechanical wristwatch', 'a ceramic coffee mug', 'a brass desk lamp', 'a leather wallet']) {
  await page.goto('http://localhost:5199/play?idea=' + encodeURIComponent(idea));
  await page.waitForSelector('canvas.spatial-canvas', { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(3000);
  const n = await page.evaluate(() => (window as any).__imagine?.engine?.['working']?.objects?.length ?? -1);
  console.log(idea, '→ objects:', n);
}
await b.close();
