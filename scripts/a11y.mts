// A11Y — axe audit on the shell's primary surfaces.
// Serious + critical findings fail the gate; minor ones are reported.
// Run against `npx vite --port 5199` (dev server).

import { chromium } from '@playwright/test';
import { injectAxe, getViolations } from 'axe-playwright';
import { existsSync } from 'node:fs';

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.addInitScript(() => { (globalThis as any).__IMAGINE_CONSTRUCT = true; });
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"configured":false}' }));

let bad = 0;
const audit = async (name: string) => {
  await injectAxe(page);
  const violations = await getViolations(page);
  const serious = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  const minor = violations.filter((v) => v.impact !== 'serious' && v.impact !== 'critical');
  console.log(`── ${name}: ${serious.length} serious/critical, ${minor.length} minor`);
  for (const v of serious) {
    bad++;
    console.log(`  ✗ [${v.impact}] ${v.id} — ${v.help}`);
    for (const n of v.nodes.slice(0, 3)) console.log(`      ${n.target.join(' ')}`);
  }
  for (const v of minor) console.log(`  · [${v.impact ?? 'minor'}] ${v.id} (${v.nodes.length} nodes)`);
};

await page.goto('http://localhost:5199/');
await page.waitForTimeout(1600);
await audit('home');

// the entry journey — Act 5b carries every interactive control
await page.goto('http://localhost:5199/intro?seek=0.96&freeze=1');
await page.waitForFunction('!!window.__INTRO2', null, { timeout: 40000 });
await page.waitForTimeout(4000);
await audit('intro journey act5');

await page.goto('http://localhost:5199/play?idea=' + encodeURIComponent('a marble run'));
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 20000 });
await page.waitForTimeout(2500);
await page.locator('button.find-tools').click();
await page.locator('.studio-row', { hasText: 'Objects' }).click();
await page.waitForSelector('.outline-row', { timeout: 20000 });
await page.waitForTimeout(2200);
await audit('workspace');

await page.goto('http://localhost:5199/library');
await page.waitForTimeout(800);
await audit('library');

await page.goto('http://localhost:5199/play?world=desert-mesa');
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await page.waitForTimeout(4500);
await audit('world workspace');

const payload = await page.evaluate(async () => {
  const { encodeShare } = await import('/src/shell/share.ts');
  return encodeShare('a11y embed', (window as any).__imagine.engine['working']);
});
await page.goto(`http://localhost:5199/e/${payload}`);
await page.waitForSelector('canvas.spatial-canvas', { timeout: 15000 });
await page.waitForTimeout(2000);
await audit('embed');

await browser.close();
if (bad) { console.log(`\n${bad} serious/critical violations`); process.exit(1); }
console.log('\na11y: no serious or critical violations');
