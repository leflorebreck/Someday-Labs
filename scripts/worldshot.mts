import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs: string[] = [];
page.on('pageerror', (e) => errs.push(e.stack ?? e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
for (const w of ['coastal-valley', 'desert-mesa', 'floating-isles', 'alpine-lake']) {
  await page.goto(`http://localhost:5199/play?world=${w}`);
  await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
  await page.waitForTimeout(9000); // stream tiles
  await page.screenshot({ path: `docs/screens/after/world-${w}-1440.png` });
  const stats = await page.evaluate('window.__imagine.engine["working"].generation?.spec?.setting');
  const tiles = await page.evaluate('document.querySelector(".world-stats")?.textContent');
  console.log(w, '|', stats, '|', tiles);
}
console.log('errors:', errs.length ? errs.slice(0, 4) : 'none');
await browser.close();
