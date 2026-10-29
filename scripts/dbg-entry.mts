// ENTRY PROBE — samples the headset-entry lens state + captures a
// frame at each timeline mark, then measures fps during the entry and
// after arrival. `INTRO_URL` overrides the target (default :5173 dev).
// Screenshots land in /tmp/entry-*.png.
import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const URL = process.env.INTRO_URL ?? 'http://localhost:5173/';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
const page = await ctx.newPage();
await page.addInitScript(`Object.defineProperty(navigator, 'webdriver', { get: () => false });`);
await page.route(/pollinations\.ai|googleapis\.com|\/api\/imagine\//, (r) => r.fulfill({ status: 503, body: '{}' }));

const fps = (ms: number) => page.evaluate(`new Promise((res) => {
  let n = 0; const t0 = performance.now();
  const tick = () => { n++; if (performance.now() - t0 < ${ms}) requestAnimationFrame(tick); else res(n / (${ms} / 1000)); };
  requestAnimationFrame(tick);
})`) as Promise<number>;

await page.goto(URL);
await page.waitForSelector('.intro-enter');
await page.locator('.intro-enter').click();
const t0 = Date.now();
const during = fps(3600); // spans most of the entry timeline
const marks = [400, 1000, 1800, 2600, 3600, 4600, 5600];
for (const m of marks) {
  const wait = m - (Date.now() - t0);
  if (wait > 0) await page.waitForTimeout(wait);
  const st = await page.evaluate('window.__INTRO_SCENE?.() ?? null');
  console.log(`t+${Date.now() - t0}ms (mark ${m}):`, JSON.stringify(st));
  await page.screenshot({ path: `/tmp/entry-${m}.png` });
}
await page.waitForSelector('.intro.world .intro-doors', { timeout: 15000 });
console.log(`fps during entry (lens pass active): ${(await during).toFixed(0)}`);
console.log(`fps after arrival: ${(await fps(2000)).toFixed(0)} · ${(await fps(2000)).toFixed(0)}`);
await browser.close();
