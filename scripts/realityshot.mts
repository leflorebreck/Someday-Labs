import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=metal'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs: string[] = [];
page.on('pageerror', (e) => errs.push(e.stack ?? e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
await page.goto('http://localhost:5199/play?world=desert-mesa');
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await page.waitForTimeout(7000);
// come down to the surface — the near field must contain real geometry
await page.evaluate(`(() => {
  const v = window.__imagine.view();
  const g = v.groundAt(4096, 4096);
  v.flyTo(4096, 4096, g + 30);
  v['look'] = { yaw: 0.6, pitch: -0.12 };
})()`);
await page.waitForTimeout(3000);
const cmd = page.locator('.cmdbar input, input[placeholder*="Imagine"], input[placeholder*="change"]').first();
await cmd.click(); await cmd.fill('studio quality'); await cmd.press('Enter');
// wait for the tracer to engage + accumulate
await page.waitForTimeout(16000);
const st = await page.evaluate(`window.__imagine.view().realityStatus?.()`);
console.log('reality:', JSON.stringify(st));
await page.screenshot({ path: 'docs/screens/after/world-r1-1440.png' });
// photo mode — converged capture with provenance metadata
const ph = await page.evaluate(`window.__imagine.view().capturePhoto()`);
console.log('photo:', ph ? `${ph.tier} · ${Math.round(ph.samples)} samples · ${ph.url.slice(0, 26)}` : 'null');
// drop back to draft — honest R0 return
await cmd.click(); await cmd.fill('draft mode'); await cmd.press('Enter');
await page.waitForTimeout(2500);
const st2 = await page.evaluate(`window.__imagine.view().realityStatus?.()`);
console.log('after draft:', JSON.stringify(st2));
await page.screenshot({ path: 'docs/screens/after/world-r0-back-1440.png' });
console.log('errors:', errs.length ? errs.slice(0, 6) : 'none');
await browser.close();
