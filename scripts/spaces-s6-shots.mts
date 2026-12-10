// S6 screenshots — worlds: the seven benchmark prompts 24–30, each
// read two ways — the build/orbit aerial and the first-person "Be"
// shot from the entry vantage the world picked. Also samples real
// rAF fps at 1280×800 for the phase report.
// Rendered headless against the dev server on :5199.
//   npx vite --port 5199   then   npx tsx scripts/spaces-s6-shots.mts
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';

const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const errs: string[] = [];

const outDir = new URL('../docs/screens/spaces-s6/', import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });

const asks: [string, string][] = [
  ['24-mountain-village-night', 'A mountain village at night in the snow.'],
  ['25-desert-oasis-town', 'A desert oasis town.'],
  ['26-floating-archipelago', 'A floating archipelago at sunrise.'],
  ['27-coastal-town-cliffs', 'A coastal town on cliffs.'],
  ['28-forest-tea-house', 'A forest with a hidden tea house.'],
  ['29-future-city-roof-gardens', 'A future city with gardens on every roof.'],
  ['30-box-canyon-ridge-hotel', "Telluride's box canyon with a new hotel on the ridge."],
];

const statsRows: Record<string, unknown>[] = [];

for (const [name, text] of asks) {
  // fresh context per prompt — the app restores the last session from
  // localStorage, which would re-show the previous prompt's world (and
  // scene label) when an utterance only partially regenerates
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(e.stack ?? e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  // worlds are procedural — the image provider must never be asked
  await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
  await page.goto('http://localhost:5199/play');
  await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
  // pin the world seed — a fresh session seeds randomly, which makes
  // shots irreproducible; seed 1 is the same world the gate asserts
  await page.evaluate((t) => {
    const im = (window as any).__imagine;
    im.engine['working'].seed = 1;
    im.engine.type(t);
  }, text);
  // wait until the typed idea lands as a generated world on the working state
  await page.waitForFunction(
    '!!window.__imagine.engine["working"]?.generation?.spec',
    undefined, { timeout: 20000 },
  );
  // let the streamer fill in: poll until loaded-tile count is stable
  await page.waitForFunction(`(() => {
    const v = window.__imagine.view?.(); if (!v?.stats) return false;
    const s = v.stats(); window.__tiles0 = window.__tiles0 ?? s.tiles;
    if (s.tiles > window.__tiles0) { window.__tiles0 = s.tiles; window.__tilesAt = Date.now(); }
    return Date.now() - (window.__tilesAt ?? 0) > 2500 && s.tiles > 0;
  })()`, undefined, { timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(1500);
  // aim the aerial at the settlement (or world middle) — world content
  // is origin-centered while the default build camera frames a far
  // quadrant; a hero shot should look at the place
  // string form — esbuild's keepNames helper doesn't exist in the page
  await page.evaluate(`(async () => {
    const im = window.__imagine;
    const w = im.engine['working']; const gen = w.generation;
    const { naturalHeight } = await import('/src/world/terrain.ts');
    const { settlementsFor } = await import('/src/world/settlements.ts');
    const sea = w.laws?.seaLevel ?? 0;
    const ground = (x, z) => naturalHeight(gen.spec, gen.seed, w.deltas?.terrain ?? [], x, z, w.deltas?.regions);
    const st = settlementsFor(gen.spec, gen.seed, ground, sea)[0];
    const tx = st?.x ?? 0, tz = st?.z ?? 0, r = st?.radius ?? 260;
    const dist = r * 1.5 + 220, alt = r * 0.6 + 160;
    const cx = tx + dist * 0.7, cz = tz + dist * 0.7;
    const v = im.view();
    v.camera.position.set(cx, Math.max(ground(cx, cz) + alt, alt), cz);
    v.look.yaw = Math.atan2(-(tx - cx), -(tz - cz));
    v.look.pitch = -0.5;
  })()`);
  await page.waitForTimeout(4000); // stream tiles around the aerial vantage
  await page.screenshot({ path: `${outDir}${name}-aerial.png` });
  console.log(' ✓', `${name}-aerial`);

  // Be — the real tab path so the UI state stays honest; dispatch
  // through the DOM because a materializing overlay can intercept
  // pointer events while a mocked render is still failing over
  await page.waitForFunction(`[...document.querySelectorAll('button[role="tab"]')].some(b => b.textContent?.trim() === 'Be')`, undefined, { timeout: 30000 }).catch(() => {});
  await page.evaluate(() => {
    const tab = [...document.querySelectorAll('button[role="tab"]')].find((b) => b.textContent?.trim() === 'Be') as HTMLButtonElement | undefined;
    tab?.click();
  });
  await page.waitForFunction('window.__imagine.view?.()?.arriving?.() === false', undefined, { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(3000); // tile stream around the entry
  await page.screenshot({ path: `${outDir}${name}-ground.png` });
  console.log(' ✓', `${name}-ground`);

  // fps — rAF stamps the view already collects; sample a few windows
  const fpsSamples: number[] = [];
  for (let i = 0; i < 5; i++) {
    await page.waitForTimeout(1000);
    const f = await page.evaluate('window.__imagine.view?.().stats?.().fps ?? 0');
    if (f > 0) fpsSamples.push(f as number);
  }
  const stats = await page.evaluate('window.__imagine.view?.().stats?.() ?? {}');
  const fps = fpsSamples.length ? Math.round(fpsSamples.reduce((a, b) => a + b, 0) / fpsSamples.length) : 0;
  statsRows.push({ name, fps, ...stats });
  console.log(`   fps ${fps} · tiles ${stats.tiles ?? '?'} · drawMs ${stats.drawMs ?? '?'} · q${stats.quality ?? '?'}`);
  await ctx.close();
}

writeFileSync(new URL('../eval/spaces/s6-shots.json', import.meta.url).pathname, JSON.stringify(statsRows, null, 2));
console.log('errors:', errs.length ? errs.slice(0, 4) : 'none');
console.log('wrote', outDir);
await browser.close();
