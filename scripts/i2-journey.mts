// I2 JOURNEY PROBE — drives /intro, mocks getBattery, screenshots
// each act at ?seek=<u>, samples window.__INTRO2(). Modes:
//   npx tsx scripts/i2-journey.mts frames   — 16:9 + 9:16 shots of all five acts
//   npx tsx scripts/i2-journey.mts perf     — bench runs per act (gl.finish GPU ms)
//   npx tsx scripts/i2-journey.mts play     — auto timeline, per-act samples → eval JSON
// Env: INTRO2_URL, TIER, OUT, SETTLE_MS.
import { chromium } from '@playwright/test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = process.env.INTRO2_URL ?? 'http://127.0.0.1:5199';
const TIER = process.env.TIER ?? 'high';
const OUT = process.env.OUT ?? 'docs/screens/intro/i2';
const SETTLE = parseInt(process.env.SETTLE_MS ?? '9000', 10);
const MODE = process.argv[2] ?? 'frames';
const EXTRA = process.env.EXTRA ?? '';

// one seek point per act — the frame the report shows
const SEEKS: [string, number][] = [
  ['act1', 0.07],
  ['act2', 0.29],
  ['act3', 0.37],
  ['act4', 0.66],
  ['act5', 0.96],
];

const browser = await chromium.launch({
  headless: true, args: ['--enable-unsafe-swiftshader'],
  ...(existsSync(chrome) ? { executablePath: chrome } : {}),
});

const init = `
  Object.defineProperty(navigator, 'webdriver', { get: () => false });
  navigator.getBattery = async () => ({ level: 0.92, charging: true,
    chargingTime: 0, dischargingTime: Infinity,
    addEventListener(){}, removeEventListener(){}, onlevelchange: null, onchargingchange: null });
`;

const ctxLand = await browser.newContext({ viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1, reducedMotion: 'no-preference' });
const ctxPort = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, reducedMotion: 'no-preference' });

async function shot(ctx: Awaited<ReturnType<typeof browser.newContext>>, tag: string, seek: number, extra = '') {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('PAGEERR', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.log('CON', m.text().slice(0, 300)); });
  await page.addInitScript(init);
  const url = `${BASE}/intro?tier=${TIER}&seek=${seek}${extra}${EXTRA}`;
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction('!!window.__INTRO2', null, { timeout: 40000 });
  await page.waitForTimeout(SETTLE);
  const stats = await page.evaluate('window.__INTRO2()');
  await page.screenshot({ path: `${OUT}/${tag}.png` });
  writeFileSync(`${OUT}/${tag}.json`, JSON.stringify({ url, stats }, null, 2));
  console.log(`${tag}  act=${stats.act} draws=${stats.drawCalls} tris=${stats.triangles} fps=${stats.fps} p95=${stats.p95ms}ms${stats.renderMs ? ` gpu=${stats.renderMs.p95}ms` : ''}`);
  await page.close();
  return stats;
}

mkdirSync(OUT, { recursive: true });

if (MODE === 'frames') {
  for (const [act, u] of SEEKS) await shot(ctxLand, `${act}-land`, u, '&freeze=1');
  for (const [act, u] of SEEKS) await shot(ctxPort, `${act}-port`, u, '&freeze=1');
} else if (MODE === 'perf') {
  for (const [act, u] of SEEKS) await shot(ctxLand, `perf-${act}`, u, '&bench=1');
  await shot(ctxPort, 'perf-act4-port', 0.66, '&bench=1');
} else if (MODE === 'play') {
  const page = await ctxLand.newPage();
  await page.addInitScript(init);
  await page.goto(`${BASE}/intro?tier=${TIER}&auto=1&bench=1${EXTRA}`, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction('!!window.__INTRO2', null, { timeout: 40000 });
  const samples: unknown[] = [];
  for (let i = 0; i < 80; i++) {
    await page.waitForTimeout(1000);
    samples.push(await page.evaluate('window.__INTRO2()'));
  }
  writeFileSync(`${OUT}/play.json`, JSON.stringify(samples, null, 2));
  await page.close();
}

await browser.close();
console.log('done →', OUT);
