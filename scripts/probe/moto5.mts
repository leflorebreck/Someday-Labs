import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.route(/pollinations\.ai|googleapis\.com|generativelanguage/, (r) => r.fulfill({ status: 503, body: '{}' }));
await page.goto('http://localhost:5199/play?idea=' + encodeURIComponent('create a motorcycle'));
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 30000 });
await page.waitForTimeout(2500);
await page.locator('.command input').fill('use a trellis frame');
await page.locator('.command input').press('Enter');
await page.waitForTimeout(2000);
for (const fy of [0.34, 0.36, 0.38, 0.4, 0.42, 0.44]) {
  const row = [];
  for (const fx of [0.3, 0.34, 0.38, 0.42, 0.46, 0.5]) {
    const p = await page.evaluate(`window.__imagine.view().pick(${fx}, ${fy})`);
    row.push(p ? String(p).replace('idea-', '') : '·');
  }
  console.log(`y=${fy}`, row.join(' | '));
}
await browser.close();
