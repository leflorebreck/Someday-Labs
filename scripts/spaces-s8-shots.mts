// S8 screenshots — the full verification grid: all 30 benchmark
// results × four directions each, plus the speed-bar measurements
// that only exist in a real browser (first-visible time, live fps).
//
//   · prompts 1–23 (space lane): the real spaceDirections() re-reads
//     — same machinery the 'alternate' control uses — rendered through
//     renderSceneSnapshot, so the grid is exactly what the branches show
//   · prompts 24–30 (world lane): the honest artifact — 'alternate'
//     on a world produces label-only branches (see s8.mts), so the
//     four cells are the same ask re-drawn on seeds 1/7/13/19 through
//     the live engine + streamer, aerial vantage, like s7-shots
//   · contact grids assembled in-page (canvas) per category + one
//     30×4 master grid
//
// Rendered headless against the dev server on :5199.
//   npx vite --port 5199   then   npx tsx scripts/spaces-s8-shots.mts
import { chromium } from '@playwright/test';
import { readFileSync, readdirSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';

const bench = JSON.parse(readFileSync(new URL('../eval/spaces/benchmark.json', import.meta.url), 'utf8')) as {
  prompts: { id: number; category: string; text: string }[];
};

const chrome = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const errs: string[] = [];

const outDir = new URL('../docs/screens/spaces-s8/', import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });

const slug = (id: number, text: string) =>
  `${String(id).padStart(2, '0')}-` + text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 34);

// cells: { id, text, dir, file, dataUrl } — kept for the grid pass
const cells: { id: number; category: string; text: string; dir: string; file: string; dataUrl: string }[] = [];
const perfRows: Record<string, unknown>[] = [];
const SPACE_DIR_NAMES = ['Warm and low', 'Bright and open', 'Dark and dense', 'Pared back'];
const GRID_ONLY = process.argv.includes('--grid-only');
const DIR_NAMES = (id: number) => id <= 23 ? SPACE_DIR_NAMES : WORLD_SEEDS.map((s) => `seed ${s}`);

// ─── spaces: the four real directions, rendered offscreen ───────
if (!GRID_ONLY) {
  const spacePage = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push('space: ' + (e.stack ?? e.message)));
    await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
    await page.goto('http://localhost:5199/play');
    await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
    return { ctx, page };
  };
  let { ctx, page } = await spacePage();

  for (const p of bench.prompts.slice(0, 23)) {
    const snap = () => page.evaluate(async ({ text, seed }) => {
      const { emptyWorld, applyIntents } = await import('/src/core/world.ts');
      const { interpret } = await import('/src/core/interpreter.ts');
      const { renderSceneSnapshot } = await import('/src/space/render.ts');
      const { spaceDirections } = await import('/src/core/spaceSpec.ts');
      const { intents, scope } = interpret(text, { mode: 'open', hasSubject: false });
      const w = applyIntents(emptyWorld(seed), intents, scope ?? []);
      if (!w.space?.draft) return null;
      const out: { name: string; url: string; ms: number }[] = [];
      for (const d of spaceDirections(w.space, w.seed)) {
        const t0 = performance.now();
        const url = await renderSceneSnapshot({ ...w, space: d.spec }, 880, 550);
        out.push({ name: d.name, url: url ?? 'null', ms: Math.round(performance.now() - t0) });
      }
      return out;
    }, { text: p.text, seed: p.id * 977 });
    // SwiftShader tabs can die mid-run on the heavy multi-room scenes —
    // a navigation/crash destroys the context; retry once on a fresh
    // page, then record the miss honestly rather than stopping the run
    let results: Awaited<ReturnType<typeof snap>> | null = null;
    try { results = await snap(); }
    catch (e) {
      errs.push(`#${p.id} evaluate died (${String(e).slice(0, 80)}) — retrying on a fresh page`);
      await ctx.close().catch(() => {});
      ({ ctx, page } = await spacePage());
      try { results = await snap(); } catch (e2) { errs.push(`#${p.id} retry failed: ${String(e2).slice(0, 80)}`); }
    }
    if (!results) { errs.push(`#${p.id}: no space shots captured`); continue; }
    for (const [i, r] of results.entries()) {
      const file = `${slug(p.id, p.text)}-d${i}.jpg`;
      writeFileSync(`${outDir}${file}`, Buffer.from(r.url.split(',')[1], 'base64'));
      cells.push({ id: p.id, category: p.category, text: p.text, dir: r.name, file, dataUrl: r.url });
      perfRows.push({ id: p.id, dir: r.name, renderMs: r.ms });
    }
    console.log(` ✓ #${p.id} ${results.map((r) => `${r.name} ${r.ms}ms`).join(' · ')}`);
  }
  await ctx.close();
}

// ─── worlds: four seed draws through the live engine + view ─────
const WORLD_SEEDS = [1, 7, 13, 19];
if (!GRID_ONLY) for (const p of bench.prompts.slice(23)) {
  for (const [di, seed] of WORLD_SEEDS.entries()) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(`#${p.id}s${seed}: ` + (e.stack ?? e.message)));
    page.on('console', (m) => { if (m.type() === 'error') errs.push(`#${p.id}s${seed} console: ` + m.text()); });
    await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
    await page.goto('http://localhost:5199/play');
    await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
    const t0 = Date.now();
    await page.evaluate(([t, s]) => {
      const im = (window as any).__imagine;
      im.engine['working'].seed = s;
      im.engine.type(t);
    }, [p.text, seed] as const);
    await page.waitForFunction('!!window.__imagine.engine["working"]?.generation?.spec', undefined, { timeout: 20000 });
    const specMs = Date.now() - t0;
    await page.waitForFunction('!window.__imagine.engine["materializing"]', undefined, { timeout: 30000 }).catch(() => {});
    // first-visible: the first tile the streamer lands
    await page.waitForFunction('(window.__imagine.view?.().stats?.().tiles ?? 0) > 0', undefined, { timeout: 45000 }).catch(() => {});
    const firstViewMs = Date.now() - t0;
    await page.waitForFunction(`(() => {
      const v = window.__imagine.view?.(); if (!v?.stats) return false;
      const s = v.stats(); window.__tiles0 = window.__tiles0 ?? s.tiles;
      if (s.tiles > window.__tiles0) { window.__tiles0 = s.tiles; window.__tilesAt = Date.now(); }
      return Date.now() - (window.__tilesAt ?? 0) > 2500 && s.tiles > 0;
    })()`, undefined, { timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(1200);
    // aerial aimed at the first settlement (the s7-shots vantage)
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
    await page.waitForTimeout(3500);
    const file = `${slug(p.id, p.text)}-d${di}-seed${seed}.png`;
    await page.screenshot({ path: `${outDir}${file}` });
    cells.push({ id: p.id, category: p.category, text: p.text, dir: `seed ${seed}`, file, dataUrl: '' });
    // fps after the settle — the speed bar's live number
    const fpsSamples: number[] = [];
    for (let i = 0; i < 4; i++) {
      await page.waitForTimeout(1000);
      const f = await page.evaluate('window.__imagine.view?.().stats?.().fps ?? 0') as number;
      if (f > 0) fpsSamples.push(f);
    }
    const stats = await page.evaluate('window.__imagine.view?.().stats?.() ?? {}') as Record<string, unknown>;
    const fps = fpsSamples.length ? Math.round(fpsSamples.reduce((a, b) => a + b, 0) / fpsSamples.length) : 0;
    perfRows.push({ id: p.id, seed, specMs, firstViewMs, fps, tiles: stats.tiles, drawMs: stats.drawMs, quality: stats.quality });
    console.log(` ✓ #${p.id} seed ${seed} — spec ${specMs}ms · first view ${firstViewMs}ms · ${fps}fps · ${stats.tiles} tiles`);
    await ctx.close();
  }
}

// ─── contact grids — compose in-page from the saved files ───────
{
  if (GRID_ONLY) {
    // rebuild the cell index from the files already on disk
    const files = new Set(readdirSync(outDir));
    for (const p of bench.prompts) {
      DIR_NAMES(p.id).forEach((dir, i) => {
        const file = p.id <= 23 ? `${slug(p.id, p.text)}-d${i}.jpg` : `${slug(p.id, p.text)}-d${i}-seed${WORLD_SEEDS[i]}.png`;
        if (!files.has(file)) { errs.push(`missing shot: ${file}`); return; }
        cells.push({ id: p.id, category: p.category, text: p.text, dir, file, dataUrl: '' });
      });
    }
    console.log(`grid-only: ${cells.length} cells found`);
  }
  const ctx = await browser.newContext({ viewport: { width: 2200, height: 1400 } });
  const page = await ctx.newPage();
  await page.goto('about:blank');
  // esbuild wraps evaluate callbacks in a __name() helper — provide it
  await page.evaluate('window.__name = (f) => f');
  // read shots back as dataURLs for the compositor
  for (const c of cells) {
    if (c.dataUrl) continue;
    const b64 = readFileSync(`${outDir}${c.file}`).toString('base64');
    c.dataUrl = `data:image/${c.file.endsWith('.jpg') ? 'jpeg' : 'png'};base64,${b64}`;
  }
  const makeGrid = async (rows: typeof cells[], cellW: number, cellH: number, label: boolean) => {
    const cw = cellW, ch = cellH + 20, lw = label ? 260 : 0;
    const W = lw + cw * 4, H = ch * rows.length + 8;
    return await page.evaluate(async ({ rows, cw, ch, lw, W, H }) => {
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const g = cv.getContext('2d')!;
      g.fillStyle = '#101014'; g.fillRect(0, 0, W, H);
      const load = (u: string) => new Promise<HTMLImageElement>((res) => { const im = new Image(); im.onload = () => res(im); im.src = u; });
      let y = 4;
      for (const row of rows) {
        g.fillStyle = '#d8d4cc'; g.font = '11px system-ui';
        if (lw) {
          const words = `#${row[0].id} ${row[0].text}`;
          g.fillText(words.slice(0, 40), 6, y + ch / 2);
          if (words.length > 40) g.fillText(words.slice(40, 78), 6, y + ch / 2 + 13);
        }
        for (let i = 0; i < 4; i++) {
          const cell = row[i];
          if (!cell) continue;
          const im = await load(cell.dataUrl);
          g.drawImage(im, lw + i * cw, y, cw, ch - 20);
          g.fillStyle = '#9a968e'; g.font = '10px system-ui';
          g.fillText(cell.dir, lw + i * cw + 4, y + ch - 7);
          g.fillStyle = '#d8d4cc';
        }
        y += ch;
      }
      return cv.toDataURL('image/png');
    }, { rows, cw, ch, lw, W, H });
  };
  const cats = [...new Set(cells.map((c) => c.category))];
  for (const cat of cats) {
    const ids = [...new Set(cells.filter((c) => c.category === cat).map((c) => c.id))];
    const rows = ids.map((id) => cells.filter((c) => c.id === id));
    const url = await makeGrid(rows, 430, 270, true);
    writeFileSync(`${outDir}grid-${cat}.png`, Buffer.from(url.split(',')[1], 'base64'));
    console.log(` ✓ grid-${cat}.png (${rows.length}×4)`);
  }
  const allRows = bench.prompts.map((p) => cells.filter((c) => c.id === p.id));
  const url = await makeGrid(allRows, 300, 190, true);
  writeFileSync(`${outDir}grid-all.png`, Buffer.from(url.split(',')[1], 'base64'));
  console.log(' ✓ grid-all.png (30×4)');
  await ctx.close();
}

writeFileSync(new URL('../eval/spaces/s8-shots.json', import.meta.url).pathname, JSON.stringify({ perf: perfRows, cells: cells.map((c) => ({ ...c, dataUrl: undefined })), errors: errs }, null, 2));
console.log('errors:', errs.length ? errs.slice(0, 6) : 'none');
console.log('wrote', outDir);
await browser.close();
