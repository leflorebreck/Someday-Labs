import { chromium, expect } from '@playwright/test';
const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
import { existsSync } from 'node:fs';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
const errs: string[] = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.addInitScript(() => { (globalThis as any).__IMAGINE_CONSTRUCT = true; });
await page.route(/pollinations\.ai/, (r) => r.fulfill({ status: 403, body: '{}' }));
await page.goto('http://localhost:5199');
const input = page.getByRole('textbox', { name: 'Your thought' });
const say = async (t: string) => { await input.fill(t); await input.press('Enter'); await page.waitForTimeout(1600); };
await say('build me a two-stage rocket to reach 30 km');
await say('run the simulation');
await expect(page.locator('.flight')).toBeVisible({ timeout: 15000 });
const tRead = page.locator('.track-read em');
const t0 = await tRead.textContent();
// play → time advances
await page.getByRole('button', { name: 'Play trajectory' }).click();
await page.waitForTimeout(1500);
const t1 = await tRead.textContent();
console.log('play:', t0, '→', t1);
expect(t1).not.toBe(t0);
// pause holds
await page.getByRole('button', { name: 'Pause' }).click();
const tp = await tRead.textContent();
await page.waitForTimeout(700);
expect(await tRead.textContent()).toBe(tp);
console.log('pause holds:', tp);
// scrub slider to mid-flight
const slider = page.getByLabel('Simulation time');
await slider.evaluate((el, v) => {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  set.call(el, String(v));
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, 40);
await page.waitForTimeout(200);
const tS = await tRead.textContent();
console.log('scrub →', tS);
expect(parseFloat(tS.replace(/[^0-9.]/g, ''))).toBeGreaterThan(30);
// event seek
const ev = page.locator('.ev-seek').first();
const evName = await ev.textContent();
await ev.click();
const tE = await tRead.textContent();
console.log('event seek', evName, '→', tE);
// speed control
await page.getByLabel('Playback speed').selectOption('4');
await page.screenshot({ path: '/tmp/imagine-flight-mid.png' });
// second run → chip switching
await say('increase stage 1 thrust by 10%');
await expect(page.locator('.run-chip')).toHaveCount(2, { timeout: 15000 });
await page.locator('.run-chip').first().click();
await page.waitForTimeout(300);
const apo = await page.locator('.flight-metrics strong').first().textContent();
console.log('run-1 apogee in panel:', apo);
await page.screenshot({ path: '/tmp/imagine-playback.png' });
console.log('pageerrors:', errs.length ? errs : 'none');
await browser.close();
console.log('PLAYBACK UI OK');
