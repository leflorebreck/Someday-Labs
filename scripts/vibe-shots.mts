// VIBE screenshots — same framing, different word. Every shot pins
// seed 1 and the same parametric camera so the ONLY difference on
// screen is the vibe: relief, palette, air, stand density, ruins.
// Aerial + eye-level close-up per phrase → docs/screens/vibe/.
//   npx vite --port 5199   then   npx tsx scripts/vibe-shots.mts
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';

// capture through the GL buffer itself — page.screenshot on headless
// SwiftShader intermittently composites a stale/foreign surface (an
// overlay canvas paints over the world mid-run). An explicit render
// + toDataURL returns the world's real pixels, deterministically.
const grab = async (page: import('@playwright/test').Page, path: string) => {
  const dataUrl = await page.evaluate(`(() => {
    const v = window.__imagine.view();
    v.renderer.render(v.scene, v.camera);
    return v.renderer.domElement.toDataURL('image/png');
  })()`) as string;
  writeFileSync(path, Buffer.from(dataUrl.split(',')[1], 'base64'));
};

const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const errs: string[] = [];

const outDir = new URL('../docs/screens/vibe/', import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });

// same noun where possible — the word carries the world
const asks: [string, string][] = [
  ['00-valley-plain', 'a valley'],
  ['01-valley-serene', 'a serene valley'],
  ['02-valley-desolate', 'a desolate valley'],
  ['03-valley-lush', 'a lush valley'],
  ['04-forest-eerie', 'an eerie forest'],
  ['05-valley-majestic', 'a majestic mountain valley'],
  ['06-forest-ancient-overgrown', 'an ancient overgrown forest'],
  ['07-forest-dead', 'a dead forest'],
  ['08-city-neon', 'a neon city'],
];

const statsRows: Record<string, unknown>[] = [];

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
    im.engine['working'].seed = 1;                    // pin the world — same seed across the whole grid
    im.engine.type(t);
  }, text);
  await page.waitForFunction(
    '!!window.__imagine.engine["working"]?.generation?.spec',
    undefined, { timeout: 20000 },
  );
  await page.waitForFunction(`(() => {
    const v = window.__imagine?.view?.(); if (!v?.stats) return false;
    const s = v.stats(); window.__tiles0 = window.__tiles0 ?? s.tiles;
    if (s.tiles > window.__tiles0) { window.__tiles0 = s.tiles; window.__tilesAt = Date.now(); }
    return Date.now() - (window.__tilesAt ?? 0) > 2500 && s.tiles > 20;
  })()`, undefined, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(2500);

  // ── identical aerial framing for every shot: settlement or origin,
  //    fixed range/altitude/bearing — the word is the only variable ──
  await page.evaluate(`(async () => {
    const im = window.__imagine;
    const w = im.engine['working']; const gen = w.generation;
    const { naturalHeight } = await import('/src/world/terrain.ts');
    const { settlementsFor } = await import('/src/world/settlements.ts');
    const sea = w.laws?.seaLevel ?? 0;
    const ground = (x, z) => naturalHeight(gen.spec, gen.seed, w.deltas?.terrain ?? [], x, z, w.deltas?.regions);
    const st = settlementsFor(gen.spec, gen.seed, ground, sea)[0];
    const tx = st?.x ?? 0, tz = st?.z ?? 0;
    // FIXED per world: same framing for every vibe on the same noun.
    // Settlement worlds tighten on the town — at 850m a city is a
    // smudge; ~0.6 diameters out reads its skyline and lit windows.
    const dist = st ? st.radius * 0.85 + 90 : 640;
    const alt = st ? st.radius * 0.4 + 110 : 250;
    const cx = tx + dist * 0.7, cz = tz + dist * 0.7;
    const v = im.view();
    v.camera.position.set(cx, Math.max(ground(cx, cz) + alt, alt), cz);
    v.look.yaw = Math.atan2(-(tx - cx), -(tz - cz));
    v.look.pitch = -0.42;
  })()`);
  // let the new vantage stream its tiles — a heavy-veg world needs
  // the count to fill in before the frame is honest
  await page.waitForFunction(`(() => {
    const s = window.__imagine?.view?.().stats?.(); if (!s) return false;
    window.__a0 = window.__a0 ?? s.tiles;
    if (s.tiles > window.__a0) { window.__a0 = s.tiles; window.__aAt = Date.now(); }
    return Date.now() - (window.__aAt ?? 0) > 2200 && s.tiles > 20;
  })()`, undefined, { timeout: 40000 }).catch(() => {});
  await page.waitForTimeout(1200);
  await grab(page, `${outDir}${name}-aerial.png`);
  console.log(' ✓', `${name}-aerial`);

  // ── eye-level close-up at the same world point: the nearest veg
  //    spot to the aim if one exists, else the raw ground ──
  await page.evaluate(`(async () => {
    const im = window.__imagine;
    const w = im.engine['working']; const gen = w.generation;
    const { naturalHeight } = await import('/src/world/terrain.ts');
    const { settlementsFor } = await import('/src/world/settlements.ts');
    const { vegSpots } = await import('/src/world/vegetation.ts');
    const { generateTile } = await import('/src/world/generate.ts');
    const sea = w.laws?.seaLevel ?? 0;
    const ground = (x, z) => naturalHeight(gen.spec, gen.seed, w.deltas?.terrain ?? [], x, z, w.deltas?.regions);
    const st = settlementsFor(gen.spec, gen.seed, ground, sea)[0];
    const tx = st?.x ?? 0, tz = st?.z ?? 0;
    // scan L1 tiles near the aim for a showcase spot (tree > stone > any)
    let spot = null;
    const rank = { conifer: 3, broadleaf: 3, palm: 3, dead: 3, ruin: 2, stone: 1, shrub: 1, grass: 0 };
    for (let txx = -1; txx <= 1 && !spot; txx++) for (let tzz = -1; tzz <= 1 && !spot; tzz++) {
      const r = generateTile({ spec: gen.spec, seed: gen.seed, deltas: w.deltas ?? { terrain: [], water: [], regions: [] }, tile: { x: txx, z: tzz, level: 1 } });
      const spots = vegSpots(gen.spec, gen.seed, w.laws, w.deltas?.terrain ?? [], r.tile, r.moisture, r.biome)
        .filter((s) => (rank[s.species] ?? 0) > 0)
        .sort((a, b) => (rank[b.species] - rank[a.species]) || (Math.hypot(a.x - tx, a.z - tz) - Math.hypot(b.x - tx, b.z - tz)));
      if (spots[0]) spot = spots[0];
    }
    // Settlement world → stand off the FIRST building and look at it —
    // rim-to-center sightlines get blocked by the terrain between.
    // Wild world → nearest veg spot.
    const b0 = st?.buildings?.[0];
    const ax = b0 ? b0.x : (spot?.x ?? tx + 60);
    const az = b0 ? b0.z : (spot?.z ?? tz + 60);
    const d = b0 ? 55 : 36;                          // FIXED eye-level framing
    const cx = ax + d, cz = az + d;
    const v = im.view();
    v.camera.position.set(cx, Math.max(ground(cx, cz) + 9, ground(ax, az) + 9), cz);
    v.look.yaw = Math.atan2(-(ax - cx), -(az - cz));
    v.look.pitch = b0 ? -0.05 : -0.22;
  })()`);
  await page.waitForFunction(`(() => {
    const s = window.__imagine?.view?.().stats?.(); if (!s) return false;
    window.__g0 = window.__g0 ?? s.tiles;
    if (s.tiles > window.__g0) { window.__g0 = s.tiles; window.__gAt = Date.now(); }
    return Date.now() - (window.__gAt ?? 0) > 2200 && s.tiles > 20;
  })()`, undefined, { timeout: 40000 }).catch(() => {});
  await page.waitForTimeout(1200);
  await grab(page, `${outDir}${name}-ground.png`);
  console.log(' ✓', `${name}-ground`);

  const fpsSamples: number[] = [];
  for (let i = 0; i < 4; i++) {
    await page.waitForTimeout(1000);
    const f = await page.evaluate('window.__imagine.view?.().stats?.().fps ?? 0');
    if (f > 0) fpsSamples.push(f as number);
  }
  const stats = await page.evaluate('window.__imagine.view?.().stats?.() ?? {}');
  const fps = fpsSamples.length ? Math.round(fpsSamples.reduce((a, b) => a + b, 0) / fpsSamples.length) : 0;
  statsRows.push({ name, prompt: text, fps, ...stats });
  console.log(`   fps ${fps} · tiles ${stats.tiles ?? '?'} · drawMs ${stats.drawMs ?? '?'} · q${stats.quality ?? '?'}`);
  await ctx.close();
}

writeFileSync(new URL('../eval/vibe-shots.json', import.meta.url).pathname, JSON.stringify(statsRows, null, 2));
console.log('errors:', errs.length ? errs.slice(0, 4) : 'none');
console.log('wrote', outDir);
await browser.close();
