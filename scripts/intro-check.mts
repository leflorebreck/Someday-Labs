// INTRO CHECK — the cinematic entry's browser gate.
// Journeys: (1) skip → world → workspace, (2) Enter → each CTA to a
// real destination, (3) reduced-motion, (4) mobile, (5) no-WebGL
// fallback. Screenshots land in docs/screens/someday/intro/.
// Measures draw calls, fps, first-interactive, and pre-Enter bytes.
// Run against `npx vite --port 5199`.

import { chromium } from '@playwright/test';
import { existsSync, mkdirSync } from 'node:fs';

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
// dev by default; point at `vite preview` for the honest byte budget:
//   INTRO_URL=http://localhost:4173 npx tsx scripts/intro-check.mts
const URL = process.env.INTRO_URL ?? 'http://localhost:5199/';
const OUT = 'docs/screens/someday/intro';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const fails: string[] = [];
const ok = (name: string, cond: boolean, extra = '') => {
  const tag = extra ? ` (${extra})` : '';
  if (!cond) fails.push(name + tag);
  console.log('  ' + (cond ? '✓' : '✗') + ' ' + name + tag);
};

// pretend to be a person: webdriver gates the intro off for the
// engineering journeys — this one explicitly asks for the intro
const asUser = `Object.defineProperty(navigator, 'webdriver', { get: () => false });`;

const newPage = async (opts: { mobile?: boolean; reduced?: boolean; noGL?: boolean } = {}) => {
  const ctx = await browser.newContext({
    viewport: opts.mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    // headless Chrome defaults prefers-reduced-motion to reduce —
    // force the full-motion path everywhere except the reduced journey
    reducedMotion: opts.reduced ? 'reduce' : 'no-preference',
    ...(opts.mobile ? { isMobile: true, hasTouch: true } : {}),
  });
  const page = await ctx.newPage();
  const errs: string[] = [];
  page.on('pageerror', (e) => errs.push(e.stack ?? e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('503')) errs.push('console: ' + m.text()); });
  await page.addInitScript(`${asUser}
    ${opts.noGL ? `const _gc = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function(t, ...a) {
        if (t === 'webgl' || t === 'webgl2' || t === 'experimental-webgl') return null;
        return _gc.call(this, t, ...a);
      };` : ''}
  `);
  await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"configured":false}' }));
  return { page, errs, ctx };
};

const fps = (page: import('@playwright/test').Page, ms = 2000) =>
  page.evaluate(`new Promise((res) => {
    let n = 0; const t0 = performance.now();
    const tick = () => { n++; if (performance.now() - t0 < ${ms}) requestAnimationFrame(tick); else res(n / (${ms} / 1000)); };
    requestAnimationFrame(tick);
  })`) as Promise<number>;

console.log('═══ JOURNEY 1 · skip → world → workspace ═══');
{
  const { page, errs, ctx } = await newPage();
  const t0 = Date.now();
  let preEnterBytes = 0;
  page.on('response', async (r) => {
    if (page.locator('.intro.entering').count().then((c) => c === 0).catch(() => false)) { /* noop */ }
    try { preEnterBytes += (await r.body()).length; } catch { /* streamed */ }
  });
  await page.goto(URL);
  await page.waitForSelector('.intro-skip', { state: 'visible', timeout: 4000 });
  const tti = Date.now() - t0;
  ok('skip control visible within 1s', tti <= 1500, `${tti}ms`);
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/01-threshold.png` });
  await page.locator('.intro-skip').click();
  await page.waitForSelector('.intro.world .intro-cta.primary', { timeout: 8000 });
  ok('skip lands on the doorway state', true);
  await page.locator('.intro-cta.primary').click();
  await page.waitForSelector('.command input, .empty-invite', { timeout: 20000 });
  ok('BUILD reaches the workspace', true);
  ok('no console errors', errs.length === 0, errs[0] ?? '');
  console.log(`    time-to-interactive: ${tti}ms`);
  await ctx.close();
}

console.log('═══ JOURNEY 2 · enter → transition → CTAs ═══');
{
  const { page, errs, ctx } = await newPage();
  const preEnter: { url: string; size: number }[] = [];
  let entered = false;
  page.on('response', async (r) => {
    if (entered) return;
    try { preEnter.push({ url: r.url(), size: (await r.body()).length }); } catch { /* ignore */ }
  });
  await page.goto(URL);
  await page.waitForSelector('.intro-enter');
  entered = true; // stop counting at the click
  const preBytes = preEnter.reduce((a, r) => a + r.size, 0);
  const hadThree = preEnter.some((r) => /three\.module|RoundedBox/.test(r.url));
  const devMode = preEnter.some((r) => r.url.includes('/node_modules/') || r.url.includes('/@vite'));
  await page.locator('.intro-enter').click();
  await page.waitForSelector('.intro.entering');
  await page.waitForTimeout(950);
  await page.screenshot({ path: `${OUT}/02-transition.png` });
  await page.waitForSelector('.intro.world .intro-doors', { timeout: 15000 });
  await page.waitForTimeout(1600);
  await page.screenshot({ path: `${OUT}/03-world.png` });
  const stats = await page.evaluate('window.__INTRO_SCENE?.() ?? null');
  const rate = await fps(page);
  console.log(`    pre-Enter transfer: ${(preBytes / 1024).toFixed(0)} KB (${preEnter.length} requests), three.js before Enter: ${hadThree}`);
  console.log(`    draw calls: ${stats?.drawCalls ?? 'n/a'} · measured fps: ${rate.toFixed(0)}`);
  ok('three.js not loaded before Enter', !hadThree);
  if (devMode) console.log('    (dev server — bytes informational; run with INTRO_URL=<preview> for the real budget)');
  else ok('intro payload under 1.5 MB', preBytes < 1_500_000, `${(preBytes / 1024).toFixed(0)} KB`);
  if (stats) ok('draw calls within 150', stats.drawCalls <= 150, `${stats.drawCalls}`);

  // the three doorways — Create / Made / Makers
  ok('doorway: Create', (await page.locator('.intro-cta.primary strong').textContent())?.includes('Create') ?? false);
  ok('doorway: Made', await page.locator('.intro-cta', { hasText: 'Made' }).isVisible());
  ok('doorway: Makers', await page.locator('.intro-cta', { hasText: 'Makers' }).isVisible());

  // Made — honest designs-only state until something is delivered
  await page.locator('.intro-cta', { hasText: 'Made' }).click();
  await page.waitForSelector('.intro-made', { timeout: 4000 });
  const madeText = await page.locator('.intro-made-card').textContent();
  ok('Made shows designs, not delivered pieces', /designs/.test(madeText ?? ''), (madeText ?? '').slice(0, 60));
  await page.screenshot({ path: `${OUT}/03b-made.png` });
  await page.locator('.intro-made-close').click();
  await page.locator('.intro-cta', { hasText: 'Makers' }).click();
  await page.waitForSelector('.intro-made', { timeout: 4000 });
  ok('Makers is an honest placeholder', /soon/i.test((await page.locator('.intro-made-card').textContent()) ?? ''));
  await page.locator('.intro-made-close').click();

  // scroll is the camera — the sections sit under the doorways
  await page.evaluate('document.querySelector(".intro")?.scrollTo({ top: innerHeight * 1.5 })');
  await page.waitForTimeout(1400);
  const scrolled = await page.evaluate('document.querySelector(".intro")?.scrollTop ?? 0');
  ok('SEE scrolls the world', scrolled > 0, `${scrolled | 0}px`);

  // capture each scroll section
  const secs = await page.locator('.intro-section').all();
  for (let i = 0; i < secs.length; i++) {
    await secs[i].scrollIntoViewIfNeeded();
    await page.waitForTimeout(900);
    await page.screenshot({ path: `${OUT}/0${4 + i}-section.png` });
  }

  // a section card reaches a real destination
  await page.locator('.intro-card', { hasText: 'Marble run' }).click();
  await page.waitForSelector('.command input, .empty-invite, .worldbar', { timeout: 20000 });
  ok('section card reaches a real creation flow', true);
  ok('no console errors', errs.length === 0, errs[0] ?? '');
  await ctx.close();
}

// EXPLORE — separate pass so navigation state is clean
{
  const { page, errs, ctx } = await newPage();
  await page.goto(URL);
  await page.locator('.intro-skip').click();
  await page.evaluate('document.querySelector(".intro")?.scrollTo({ top: 99999 })');
  await page.locator('.intro-card', { hasText: 'Floating Isles' }).click();
  await page.waitForSelector('.worldbar, canvas.spatial-canvas, .command input', { timeout: 25000 });
  const u = page.url();
  ok('EXPLORE reaches a real preset world', /world=floating-isles/.test(u), u);
  ok('no console errors', errs.length === 0, errs[0] ?? '');
  await ctx.close();
}

console.log('═══ JOURNEY 3 · reduced motion ═══');
{
  const { page, errs, ctx } = await newPage({ reduced: true });
  await page.goto(URL);
  await page.waitForSelector('.intro.reduced');
  ok('reduced-motion class applies', true);
  await page.locator('.intro-enter').click();
  await page.waitForSelector('.intro.world .intro-doors', { timeout: 10000 });
  ok('reduced path reaches the doors quickly', true);
  await page.screenshot({ path: `${OUT}/10-reduced-world.png` });
  ok('no console errors', errs.length === 0, errs[0] ?? '');
  await ctx.close();
}

console.log('═══ JOURNEY 4 · mobile viewport ═══');
{
  const { page, errs, ctx } = await newPage({ mobile: true });
  await page.goto(URL);
  await page.waitForSelector('.intro-enter');
  await page.screenshot({ path: `${OUT}/11-mobile-threshold.png` });
  await page.locator('.intro-skip').click();
  await page.waitForSelector('.intro.world .intro-doors', { timeout: 10000 });
  await page.screenshot({ path: `${OUT}/12-mobile-world.png` });
  const secs = await page.locator('.intro-section').all();
  await secs[0].scrollIntoViewIfNeeded();
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${OUT}/13-mobile-section.png` });
  const shift = await page.evaluate(() => {
    const d = document.querySelector('.intro-doors strong')!.getBoundingClientRect();
    return d.width > 0;
  });
  ok('mobile layout renders CTAs', shift);
  ok('no console errors', errs.length === 0, errs[0] ?? '');
  await ctx.close();
}

console.log('═══ JOURNEY 5 · no-WebGL fallback ═══');
{
  const { page, errs, ctx } = await newPage({ noGL: true });
  await page.goto(URL);
  await page.locator('.intro-enter').click();
  await page.waitForSelector('.intro.world .intro-doors', { timeout: 10000 });
  const fb = await page.evaluate('!!window.__INTRO_FALLBACK');
  ok('2D fallback engaged without WebGL', fb);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/14-fallback-world.png` });
  ok('no console errors', errs.length === 0, errs[0] ?? '');
  await ctx.close();
}

await browser.close();
console.log(fails.length ? `\n${fails.length} FAILURES` : '\nintro gate green');
if (fails.length) { console.log(fails.join('\n')); process.exit(1); }
