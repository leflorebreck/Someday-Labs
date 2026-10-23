// H-M7 — night moonlight, rain-darkened ground, snow accumulation.
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=metal'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1100, height: 700 } });
const errs: string[] = [];
page.on('pageerror', (e) => errs.push(e.stack ?? e.message));
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, body: '{}' }));
await page.goto('http://localhost:5199/play?world=coastal-valley');
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await page.waitForTimeout(7000);
const cmd = page.getByRole('textbox', { name: 'Command' });
// night — moonlight from the moon's side, not the sunken sun
await cmd.fill('make it night'); await cmd.press('Enter');
await page.waitForTimeout(2500);
await page.screenshot({ path: '/tmp/h7-night.png' });
// rain — ground darkens + sheens
await cmd.fill('at noon'); await cmd.press('Enter');
await page.waitForTimeout(1500);
await cmd.fill('make it rain'); await cmd.press('Enter');
await page.waitForTimeout(6000);   // wetness lerps in on the atmo clock
await page.screenshot({ path: '/tmp/h7-rain.png' });
// snow — flat ground whitens while it falls
await cmd.fill('make it snow'); await cmd.press('Enter');
await page.waitForTimeout(8000);
await page.screenshot({ path: '/tmp/h7-snow.png' });
const uni = await page.evaluate(`(() => { const v = window.__imagine.view(); return { rain: v['rainT'].toFixed(2), snow: v['snowT'].toFixed(2), uRain: v['terrainUniforms']?.uRain?.value?.toFixed(2), uSnow: v['terrainUniforms']?.uSnowAccum?.value?.toFixed(2) }; })()`);
console.log('uniforms:', JSON.stringify(uni));
console.log('errors:', errs.length ? errs : 'none');
await browser.close();
console.log('H-M7 shot OK');
