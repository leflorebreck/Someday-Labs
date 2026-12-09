// I1 LOOKDEV PROBE — drives /lookdev, mocks getBattery (headless
// Chrome reports 15 %/discharging → the battLow tripwire), captures
// the frame + writes a perf JSON. Env: LOOKDEV_URL, SHOT, TIER,
// OUT, SETTLE_MS, MEASURE_MS, WIDTH/HEIGHT.
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = process.env.LOOKDEV_URL ?? 'http://127.0.0.1:5199';
const SHOT = process.env.SHOT ?? 'land';
const TIER = process.env.TIER ?? 'high';
const OUT = process.env.OUT ?? '/tmp/i1-lookdev';
const W = parseInt(process.env.WIDTH ?? '2560', 10);
const H = parseInt(process.env.HEIGHT ?? '1440', 10);
const SETTLE = parseInt(process.env.SETTLE_MS ?? '9000', 10);
const MEASURE = parseInt(process.env.MEASURE_MS ?? '4000', 10);
const EXTRA = process.env.EXTRA ?? '';

const browser = await chromium.launch({
  headless: true, args: ['--enable-unsafe-swiftshader'],
  ...(existsSync(chrome) ? { executablePath: chrome } : {}),
});
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('PAGEERR', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('CON', m.text().slice(0, 400)); });

// headless host battery emulation reports 15 %/discharging — mock a
// healthy battery so the tier path is real, not the fallback
await page.addInitScript(`
  Object.defineProperty(navigator, 'webdriver', { get: () => false });
  navigator.getBattery = async () => ({ level: 0.92, charging: true,
    chargingTime: 0, dischargingTime: Infinity,
    addEventListener(){}, removeEventListener(){}, onlevelchange: null, onchargingchange: null });
`);

const url = `${BASE}/lookdev?tier=${TIER}&shot=${SHOT}${EXTRA}`;
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForFunction('!!window.__LOOKDEV', null, { timeout: 30000 });
await page.waitForTimeout(SETTLE);
const stats = await page.evaluate('window.__LOOKDEV()');
await page.screenshot({ path: `${OUT}.png` });
await page.waitForTimeout(MEASURE);
const stats2 = await page.evaluate('window.__LOOKDEV()');
const result = { url, viewport: [W, H], settle: stats, measured: stats2 };
mkdirSync(dirname(OUT) === '.' ? '.' : dirname(OUT), { recursive: true });
writeFileSync(`${OUT}.json`, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 1));
await browser.close();
