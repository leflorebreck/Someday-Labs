import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs: string[] = [];
page.on('pageerror', (e) => errs.push(e.stack ?? e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
await page.addInitScript(() => { (globalThis as any).__IMAGINE_CONSTRUCT = true; });
await page.goto('http://localhost:5199/play?world=desert-mesa');
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await page.waitForTimeout(6000);
// noon + clear so the shot reads
const c0 = page.locator('.cmdbar input, input[placeholder*="Imagine"], input[placeholder*="change"]').first();
await c0.click(); await c0.fill('clear skies'); await c0.press('Enter');
await page.waitForTimeout(800);
await c0.click(); await c0.fill('noon'); await c0.press('Enter');
await page.waitForTimeout(1500);
const cmd = page.locator('.cmdbar input, input[placeholder*="Imagine"], input[placeholder*="change"]').first();
// build a rocket — falls through to the object interpreter
await cmd.click(); await cmd.fill('a rocket'); await cmd.press('Enter');
await page.waitForTimeout(6000);
const objs = await page.evaluate(`window.__imagine.engine['working'].objects.length`);
console.log('objects:', objs);
// hover the middle of the viewport to set "here", then place it
await page.mouse.move(720, 500);
await page.waitForTimeout(400);
await cmd.click(); await cmd.fill('put it here'); await cmd.press('Enter');
await page.waitForTimeout(3000);
const placed = await page.evaluate(`Object.entries(window.__imagine.engine['working'].placements ?? {}).map(([k, v]) => k + '@' + v.x.toFixed(0) + ',' + v.z.toFixed(0))`);
console.log('placed:', JSON.stringify(placed));
// fly over the spot to see it
const p = await page.evaluate(`Object.values(window.__imagine.engine['working'].placements ?? {})[0]`);
const g = await page.evaluate(`window.__imagine.view()['placedRoot'].children.length`);
console.log('placed groups in scene:', g);
if (p) {
  // altitude is absolute — a placed thing is scene-scale (~2m), so
  // frame it close: camera 6m north of the spot, 2.5m above ground
  const alt = await page.evaluate(`window.__imagine.view().groundAt(${p.x}, ${p.z})`);
  console.log('ground at spot:', alt.toFixed(1));
  await page.evaluate(`window.__imagine.view().flyTo(${p.x}, ${p.z}, ${alt} + 2.5)`);
  await page.evaluate(`window.__imagine.view().camera.position.z = ${p.z} + 6`);
  await page.evaluate(`window.__imagine.view()['look'] = { yaw: 0, pitch: -0.15 }`);
  await page.waitForTimeout(5000);
}
await page.screenshot({ path: 'docs/screens/after/worldobj-1440.png' });
// unplace removes the world copy
await cmd.click(); await cmd.fill('take the rocket back out'); await cmd.press('Enter');
await page.waitForTimeout(2000);
const after = await page.evaluate(`Object.keys(window.__imagine.engine['working'].placements ?? {}).length + '/' + window.__imagine.view()['placedRoot'].children.length`);
console.log('placements/groups after unplace:', after);
console.log('errors:', errs.length ? errs.slice(0, 4) : 'none');
await browser.close();
