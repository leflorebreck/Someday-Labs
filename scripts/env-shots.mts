import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
await page.route(/pollinations\.ai/, (r) => r.fulfill({ status: 403, body: '{}' }));
await page.goto('http://localhost:5199');
const input = page.getByRole('textbox', { name: 'Your thought' });
const say = async (t: string) => { await input.fill(t); await input.press('Enter'); await page.waitForTimeout(1700); };
const scrub = async (v: number) => {
  await page.getByLabel('Simulation time').evaluate((el: HTMLInputElement, val: number) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, String(val));
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, v);
  await page.waitForTimeout(400);
};
await say('build me a two-stage rocket to reach 30 km');
await say('run the simulation');
await page.locator('.spatial-canvas').waitFor({ timeout: 20000 });
await page.screenshot({ path: '/tmp/env-pad.png' });
await scrub(4);                                       // liftoff burn, flame on the pad
await page.screenshot({ path: '/tmp/env-liftoff.png' });
await say('put it in space');
await scrub(60);                                      // post-separation, void backdrop
await page.screenshot({ path: '/tmp/env-space.png' });
await say('put it in the desert');
await scrub(10);
await page.screenshot({ path: '/tmp/env-desert.png' });
console.log('done');
await browser.close();
