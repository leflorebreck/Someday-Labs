// VISUAL QA — the four canonical sizes on the primary surfaces.
// Captures to docs/screens/after/ for human/agent review.
// Run against `npx vite --port 5199` (dev server).

import { chromium } from '@playwright/test';
import { existsSync, mkdirSync } from 'node:fs';

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });

const SIZES: [number, number][] = [[1440, 900], [1920, 1080], [1024, 768], [390, 844]];
mkdirSync('docs/screens/after', { recursive: true });

for (const [w, h] of SIZES) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await page.addInitScript(() => { (globalThis as any).__IMAGINE_CONSTRUCT = true; });
  await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"configured":false}' }));
  const tag = `${w}x${h}`;

  await page.goto('http://localhost:5199/');
  await page.waitForTimeout(1800);
  await page.screenshot({ path: `docs/screens/after/home-${tag}.png` });

  await page.goto('http://localhost:5199/play?idea=' + encodeURIComponent('build me a block tower I can knock down'));
  await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
  await page.waitForFunction('(window.__imagine.engine["working"].objects?.length ?? 0) > 0', undefined, { timeout: 20000 });
  await page.waitForTimeout(2400);
  await page.screenshot({ path: `docs/screens/after/workspace-${tag}.png` });
  await page.close();
  console.log(`captured ${tag}`);
}
await browser.close();
console.log('visual QA captures done');
