// S7 screenshots — realism + speed: the seven benchmark worlds 24–30
// rendered through the S7 pass (baked AO + shade patches + bounce
// light, per-kind PBR params, GTAO/bloom/grain post) — aerial and
// "Be" ground shots — plus a per-tier fps sweep on a representative
// world (pinned tier → measured rAF fps → restore auto).
// Rendered headless against the dev server on :5199.
//   npx vite --port 5199   then   npx tsx scripts/spaces-s7-shots.mts
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';

const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const errs: string[] = [];

const outDir = new URL('../docs/screens/spaces-s7/', import.meta.url).pathname;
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
const tierRows: Record<string, unknown>[] = [];

const sampleFps = async (page: { waitForTimeout: (ms: number) => Promise<unknown>; evaluate: (q: string) => Promise<unknown> }, windows = 4) => {
  const f: number[] = [];
  for (let i = 0; i < windows; i++) {
    await page.waitForTimeout(1000);
    const v = await page.evaluate('window.__imagine.view?.().stats?.().fps ?? 0') as number;
    if (v > 0) f.push(v);
  }
  return f.length ? Math.round(f.reduce((a, b) => a + b, 0) / f.length) : 0;
};

let tierProbeDone = false;

for (const [name, text] of asks) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(e.stack ?? e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
  await page.goto('http://localhost:5199/play');
  await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
  await page.evaluate((t) => {
    const im = (window as any).__imagine;
    im.engine['working'].seed = 1;
    im.engine.type(t);
  }, text);
  await page.waitForFunction('!!window.__imagine.engine["working"]?.generation?.spec', undefined, { timeout: 20000 });
  // the materializing pass can re-issue a world update — wait it out
  // or the shot can catch the scene mid-rebuild (empty/black)
  await page.waitForFunction('!window.__imagine.engine["materializing"]', undefined, { timeout: 30000 }).catch(() => {});
  await page.waitForFunction(`(() => {
    const v = window.__imagine.view?.(); if (!v?.stats) return false;
    const s = v.stats(); window.__tiles0 = window.__tiles0 ?? s.tiles;
    if (s.tiles > window.__tiles0) { window.__tiles0 = s.tiles; window.__tilesAt = Date.now(); }
    return Date.now() - (window.__tilesAt ?? 0) > 2500 && s.tiles > 0;
  })()`, undefined, { timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(1500);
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
  // re-wait for stability around the NEW vantage — the camera move
  // streams fresh tiles, and a still-materializing update can swap
  // the scene under the shot
  await page.waitForFunction('!window.__imagine.engine["materializing"]', undefined, { timeout: 30000 }).catch(() => {});
  await page.waitForFunction(`(() => {
    const v = window.__imagine.view?.(); if (!v?.stats) return false;
    const s = v.stats();
    if (s.tiles !== window.__tiles1) { window.__tiles1 = s.tiles; window.__tilesAt1 = Date.now(); }
    return Date.now() - (window.__tilesAt1 ?? 0) > 2500 && s.tiles > 0;
  })()`, undefined, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${outDir}${name}-aerial.png` });
  console.log(' ✓', `${name}-aerial`);

  await page.waitForFunction(`[...document.querySelectorAll('button[role="tab"]')].some(b => b.textContent?.trim() === 'Be')`, undefined, { timeout: 30000 }).catch(() => {});
  await page.evaluate(() => {
    const tab = [...document.querySelectorAll('button[role="tab"]')].find((b) => b.textContent?.trim() === 'Be') as HTMLButtonElement | undefined;
    tab?.click();
  });
  await page.waitForFunction('window.__imagine.view?.()?.arriving?.() === false', undefined, { timeout: 15000 }).catch(() => {});
  await page.waitForFunction('!window.__imagine.engine["materializing"]', undefined, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `${outDir}${name}-ground.png` });
  console.log(' ✓', `${name}-ground`);

  // per-tier fps sweep — pin each preset, sample real rAF fps,
  // restore auto. One representative world (the first) so the
  // sweep costs ~12 s rather than 7×.
  if (!tierProbeDone) {
    tierProbeDone = true;
    for (const tier of [2, 1, 0] as const) {
      await page.evaluate(`window.__imagine.view?.().setQuality?.(${tier})`);
      await page.waitForTimeout(1500); // preset applies; a window of frames lands
      const fps = await sampleFps(page);
      const s = await page.evaluate('window.__imagine.view?.().stats?.() ?? {}') as Record<string, unknown>;
      tierRows.push({ world: name, tier, preset: s.preset, post: s.post, fps, drawMs: s.drawMs, tiles: s.tiles });
      console.log(`   tier ${tier} (${s.preset ?? '?'}${s.post ? ' +post' : ''}): ${fps} fps · drawMs ${s.drawMs ?? '?'}`);
      if (tier === 2) await page.screenshot({ path: `${outDir}${name}-tier2-post.png` });
    }
    await page.evaluate('window.__imagine.view?.().setQuality?.("auto")');
  }

  const fps = await sampleFps(page, 3);
  const stats = await page.evaluate('window.__imagine.view?.().stats?.() ?? {}') as Record<string, unknown>;
  statsRows.push({ name, fps, ...stats });
  console.log(`   fps ${fps} · tiles ${stats.tiles ?? '?'} · drawMs ${stats.drawMs ?? '?'} · q${stats.quality ?? '?'} ${stats.preset ?? ''}${stats.post ? ' +post' : ''}`);
  await ctx.close();
}

writeFileSync(new URL('../eval/spaces/s7-shots.json', import.meta.url).pathname, JSON.stringify({ worlds: statsRows, tiers: tierRows }, null, 2));
console.log('errors:', errs.length ? errs.slice(0, 4) : 'none');
console.log('wrote', outDir);
await browser.close();
