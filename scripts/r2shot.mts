// H-M6 — R2 extended studio tier engages, accumulates real samples,
// and reports its own tier through status + photo provenance.
import { chromium, expect } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=metal'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs: string[] = [];
page.on('pageerror', (e) => errs.push(e.stack ?? e.message));
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, body: '{}' }));
await page.goto('http://localhost:5199/play?world=desert-mesa');
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await page.waitForTimeout(7000);
// ground level — the near field must contain real geometry
await page.evaluate(`(() => {
  const v = window.__imagine.view();
  const g = v.groundAt(4096, 4096);
  v.flyTo(4096, 4096, g + 30);
  v['look'] = { yaw: 0.6, pitch: -0.12 };
})()`);
await page.waitForTimeout(3000);
await page.getByRole('tab', { name: 'clear', exact: true }).click();
await page.waitForTimeout(1500);
await page.evaluate(`window.__tiers = []; window.__imagine.engine.subscribe((s) => { const t = s.world?.reality?.tier; if (window.__tiers[window.__tiers.length-1] !== t) window.__tiers.push(t); })`);
await page.getByRole('tab', { name: 'studio+' }).click();
await page.waitForTimeout(2000);
const tier = await page.evaluate(`new Promise((r) => window.__imagine.engine.subscribe((s) => r(s.world?.reality?.tier)))`);
console.log('world tier after click:', tier);
await page.waitForTimeout(14000);
console.log('tier transitions:', await page.evaluate(`window.__tiers`));
console.log('view internals:', await page.evaluate(`JSON.stringify({ worldTier: window.__imagine.view()['world'].reality?.tier, tracer: window.__imagine.view()['tracer']?.state, err: window.__imagine.view()['tracer']?.lastError })`));
const st = await page.evaluate(`window.__imagine.view().realityStatus?.()`);
console.log('r2 status:', JSON.stringify(st));
expect(st.tier).toBe('R2');
expect(st.tracing).toBe(true);
expect(st.samples).toBeGreaterThan(3);
const chip = await page.locator('.world-stats.fidelity').innerText();
console.log('chip:', chip);
await page.screenshot({ path: 'docs/screens/after/world-r2-1440.png' });
// photo mode — provenance must report R2, not R1
const ph = await page.evaluate(`window.__imagine.view().capturePhoto()`);
console.log('photo:', ph ? `${ph.tier} · ${Math.round(ph.samples)} samples · ${ph.url.slice(0, 26)}` : 'null');
expect(ph?.tier).toBe('R2');
// drop back to draft — honest R0 return
await page.getByRole('tab', { name: 'draft', exact: true }).click();
await page.waitForTimeout(2500);
const st2 = await page.evaluate(`window.__imagine.view().realityStatus?.()`);
console.log('after draft:', JSON.stringify(st2));
expect(st2.tracing).toBe(false);
console.log('errors:', errs.length ? errs.slice(0, 6) : 'none');
await browser.close();
console.log('H-M6 OK');
