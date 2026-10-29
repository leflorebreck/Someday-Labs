import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const b = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await b.newPage({ viewport: { width: 1100, height: 750 } });
await page.route(/pollinations\.ai|googleapis\.com|\/api\/imagine\//, (r) => r.fulfill({ status: 503, body: '{}' }));
const ideas = process.argv[2] ? [process.argv[2]] : ['a wooden table', 'a sofa', 'a desk lamp', 'a wine bottle'];
for (const idea of ideas) {
  const name = idea.replace(/\W+/g, '-');
  await page.goto('http://localhost:5173/play?idea=' + encodeURIComponent(idea));
  await page.waitForSelector('canvas', { timeout: 25000 }).catch(() => {});
  await page.waitForTimeout(4500);
  await page.screenshot({ path: `/tmp/cat-${name}.png` });
  const n = await page.evaluate(() => (window as any).__imagine?.engine?.['working']?.objects?.length ?? -1);
  console.log(idea, '→ objects:', n, `/tmp/cat-${name}.png`);
}
await b.close();
