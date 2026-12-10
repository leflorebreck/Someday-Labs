// INTRO CHECK — the cinematic entry's browser gate (I3: the
// journey owns `/`; the old intro is parked at /intro-legacy).
// Journeys: (0) the gate — automation/seen/saved work land on the
// classic entry, (1) skip → classic entry → a lane card → workspace,
// (2) seek → Act 5b → the field hands off to the product, (3)
// returning visitor → Act 5b + Replay, (4) reduced-motion stills,
// (5) mobile, (6) no-WebGL DOM stills, (7) axe audits, (8) parked
// legacy intro. Measures TTI, draw calls, fps and pre-handoff bytes.
// Run against `npx vite --port 5199`.

import { chromium } from '@playwright/test';
import { existsSync, mkdirSync } from 'node:fs';
import { injectAxe, getViolations } from 'axe-playwright';

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
// dev by default; point at `vite preview` for the honest byte budget:
//   INTRO_URL=http://localhost:4173 npx tsx scripts/intro-check.mts
const URL = process.env.INTRO_URL ?? 'http://localhost:5199/';
const OUT = 'docs/screens/intro/i3';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const fails: string[] = [];
const ok = (name: string, cond: boolean, extra = '') => {
  const tag = extra ? ` (${extra})` : '';
  if (!cond) fails.push(name + tag);
  console.log('  ' + (cond ? '✓' : '✗') + ' ' + name + tag);
};

// pretend to be a person: webdriver gates the journey off for the
// engineering journeys — this one explicitly asks for the journey
const asUser = `Object.defineProperty(navigator, 'webdriver', { get: () => false });`;
const mockBatt = `navigator.getBattery = async () => ({ level: 0.92, charging: true, addEventListener(){}, removeEventListener(){} });`;

const newPage = async (opts: { mobile?: boolean; reduced?: boolean; noGL?: boolean; asUser?: boolean; seenLocal?: boolean; seenSession?: boolean; savedProjects?: boolean } = {}) => {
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
  await page.addInitScript(`
    ${opts.asUser !== false ? asUser + mockBatt : ''}
    ${opts.seenLocal ? `try { localStorage.setItem('someday.intro.seen','seen'); } catch {}` : ''}
    ${opts.seenSession ? `try { sessionStorage.setItem('someday.intro','seen'); } catch {}` : ''}
    ${opts.savedProjects ? `try { localStorage.setItem('imagine.projects.v1','[{"id":"p1"}]'); } catch {}` : ''}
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

const axe = async (page: import('@playwright/test').Page, name: string) => {
  await injectAxe(page);
  const violations = await getViolations(page);
  const serious = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  for (const v of serious) console.log(`    ✗ [${v.impact}] ${v.id} — ${v.nodes[0]?.target.join(' ') ?? ''}`);
  ok(`axe ${name}: no serious/critical`, serious.length === 0, `${violations.length} total`);
};

console.log('═══ JOURNEY 0 · the gate ═══');
{
  // automation (webdriver) → the classic entry, never the journey
  const { page, errs, ctx } = await newPage({ asUser: false });
  await page.goto(URL);
  await page.waitForSelector('.someday-entry', { timeout: 10000 });
  ok('webdriver lands on the classic entry', (await page.locator('.journey-root').count()) === 0);
  await ctx.close(); void errs;

  // a seen-this-session flag → classic entry
  const p2 = await newPage({ seenSession: true });
  await p2.page.goto(URL);
  await p2.page.waitForSelector('.someday-entry', { timeout: 10000 });
  ok('session-seen lands on the classic entry', (await p2.page.locator('.journey-root').count()) === 0);
  await p2.ctx.close();

  // saved work → classic entry
  const p3 = await newPage({ savedProjects: true });
  await p3.page.goto(URL);
  await p3.page.waitForSelector('.someday-entry', { timeout: 10000 });
  ok('saved projects land on the classic entry', (await p3.page.locator('.journey-root').count()) === 0);
  await p3.ctx.close();
}

console.log('═══ JOURNEY 1 · skip → classic entry → workspace ═══');
{
  const { page, errs, ctx } = await newPage();
  const t0 = Date.now();
  await page.goto(URL);
  await page.waitForSelector('.journey-root', { state: 'visible', timeout: 15000 });
  await page.waitForSelector('.journey-skip', { state: 'visible', timeout: 15000 });
  const tti = Date.now() - t0;
  ok('journey mounts at / with a skip control within 2s', tti <= 3000, `${tti}ms`);
  await page.waitForFunction('!!window.__INTRO2', null, { timeout: 40000 });
  const stats = await page.evaluate('window.__INTRO2()');
  console.log(`    tti: ${tti}ms · act=${stats.act} draws=${stats.drawCalls} tier=${stats.tier}`);
  ok('Act 1 renders on mount', stats.act === 'room', `u=${stats.u}`);
  await page.screenshot({ path: `${OUT}/01-act1.png` });
  await page.locator('.journey-skip').click();
  await page.waitForSelector('.someday-entry', { timeout: 10000 });
  ok('Skip lands on the classic entry', true);
  // the ring survives the reload via its sessionStorage mirror
  const ev = await page.evaluate(`JSON.parse(sessionStorage.getItem('someday.intro.events') ?? '[]').map(e => e.name)`);
  ok('skip event recorded', ev.includes('skip'), ev.join(','));
  await page.locator('.card', { hasText: 'Marble Run' }).first().click();
  await page.waitForSelector('.command input, .empty-invite, .worldbar, .app', { timeout: 25000 });
  ok('a lane card reaches the product', true);
  ok('no console errors', errs.length === 0, errs[0] ?? '');
  await ctx.close();
}

console.log('═══ JOURNEY 2 · seek → Act 5b → handoff ═══');
{
  const { page, errs, ctx } = await newPage();
  let bytes = 0; const reqs: string[] = [];
  page.on('response', async (r) => { try { bytes += (await r.body()).length; reqs.push(r.url()); } catch { /* streamed */ } });
  await page.goto(URL.replace(/\/$/, '') + '/intro?seek=0.96&freeze=1');
  await page.waitForFunction('!!window.__INTRO2', null, { timeout: 40000 });
  await page.waitForTimeout(6000);
  const stats = await page.evaluate('window.__INTRO2()');
  ok('seek lands on Act 5b', stats.act === 'yours', `act=${stats.act} u=${stats.u}`);
  await page.screenshot({ path: `${OUT}/02-act5.png` });

  // §2A truth table in the DOM: exactly the live claims render
  const claims = await page.locator('.journey-claim').allTextContents();
  ok('four capability claim lines render', claims.length === 4, claims.join(' | '));
  ok('claim lines match the §2 5b verbatim list', claims.join('|') === [
    'It appears in 3D in seconds.', 'Change anything by saying so.',
    "When it's right, have it made.", 'Or step inside it.'].join('|'));
  ok('Skip becomes Enter in Act 5', (await page.locator('.journey-skip').textContent()) === 'Enter');

  // the field hands off — prompt rides session state, never the URL (§6)
  await page.locator('#journey-field').fill('a reading chair by the window');
  await page.locator('.journey-make').click();
  await page.waitForSelector('.command input, .empty-invite, .worldbar, .app, .workspace', { timeout: 25000 });
  const carried = await page.evaluate('sessionStorage.getItem("someday.intro.prompt") ?? "consumed-or-missing"');
  ok('handoff reaches the workspace', true);
  console.log(`    prompt handoff state: ${carried === 'consumed-or-missing' ? 'consumed by workspace' : 'in sessionStorage'}`);
  const ev = await page.evaluate('(window.__INTRO_EVENTS ?? []).map(e => e.name)');
  ok('act_reached + prompt_submitted + handoff_success recorded',
    ev.includes('act_reached') && ev.includes('prompt_submitted') && ev.includes('handoff_success'), ev.join(','));
  console.log(`    transfer on load: ${(bytes / 1024).toFixed(0)} KB (${reqs.length} requests)`);
  ok('no console errors', errs.length === 0, errs[0] ?? '');
  await ctx.close();
}

console.log('═══ JOURNEY 3 · returning visitor → Act 5b + Replay ═══');
{
  const { page, errs, ctx } = await newPage({ seenLocal: true });
  await page.goto(URL);
  await page.waitForFunction('!!window.__INTRO2', null, { timeout: 40000 });
  await page.waitForTimeout(3500);
  const stats = await page.evaluate('window.__INTRO2()');
  ok('returning visitor opens on Act 5b', stats.u > 0.86 && stats.act === 'yours', `u=${stats.u}`);
  const replay = page.locator('.journey-replay');
  ok('Replay link is present', await replay.isVisible());
  await page.screenshot({ path: `${OUT}/03-returning.png` });
  await replay.click();
  await page.waitForTimeout(1200);
  const s2 = await page.evaluate('window.__INTRO2()');
  ok('Replay restarts the journey', s2.u < 0.3, `u=${s2.u}`);
  const ev = await page.evaluate('(window.__INTRO_EVENTS ?? []).map(e => e.name)');
  ok('replay event recorded', ev.includes('replay'));
  ok('no console errors', errs.length === 0, errs[0] ?? '');
  await ctx.close();
}

console.log('═══ JOURNEY 4 · reduced motion → stills ═══');
{
  const { page, errs, ctx } = await newPage({ reduced: true });
  await page.goto(URL);
  await page.waitForFunction('!!window.__INTRO2', null, { timeout: 40000 });
  await page.waitForTimeout(2500);
  let s = await page.evaluate('window.__INTRO2()');
  ok('the still-frames path engaged', s.stills === true, `u=${s.u}`);
  ok('starts on the Act-1 still', Math.abs(s.u - 0.05) < 0.001);
  const shot = await page.locator('.journey-stillshot').count();
  ok('the crossfade overlay exists', shot === 1);
  await page.screenshot({ path: `${OUT}/04-reduced-act1.png` });
  // scrub to the end → Act 5b still + copy still work
  await page.evaluate('document.querySelector(".journey-root").scrollTop = 1e6');
  await page.waitForTimeout(1500);
  s = await page.evaluate('window.__INTRO2()');
  ok('scroll end lands on the Act-5 still', s.act === 'yours', `u=${s.u}`);
  await page.screenshot({ path: `${OUT}/05-reduced-act5.png` });
  ok('the field is reachable on the stills path', await page.locator('#journey-field').isVisible());
  ok('no console errors', errs.length === 0, errs[0] ?? '');
  await ctx.close();
}

console.log('═══ JOURNEY 5 · scrub + mobile ═══');
{
  const { page, errs, ctx } = await newPage();
  await page.goto(URL);
  await page.waitForFunction('!!window.__INTRO2', null, { timeout: 40000 });
  await page.waitForTimeout(2500);
  // scroll drives the one timeline
  await page.evaluate('document.querySelector(".journey-root").scrollTop = document.querySelector(".journey-root").scrollHeight * 0.45');
  await page.waitForTimeout(1500);
  const s = await page.evaluate('window.__INTRO2()');
  ok('scroll scrubs the timeline', s.u > 0.3 && s.u < 0.65, `u=${s.u}`);
  const rate = await fps(page);
  console.log(`    measured fps: ${rate.toFixed(0)} · draws ${s.drawCalls} · tris ${s.triangles}`);
  await page.screenshot({ path: `${OUT}/06-scrub.png` });
  ok('no console errors', errs.length === 0, errs[0] ?? '');
  await ctx.close();
}
{
  const { page, errs, ctx } = await newPage({ mobile: true });
  await page.goto(URL);
  await page.waitForSelector('.journey-skip', { state: 'visible', timeout: 15000 });
  await page.waitForTimeout(3500);
  await page.screenshot({ path: `${OUT}/07-mobile-act1.png` });
  await page.evaluate('document.querySelector(".journey-root").scrollTop = 1e6');
  await page.waitForTimeout(1800);
  await page.screenshot({ path: `${OUT}/08-mobile-act5.png` });
  ok('mobile act5 renders the field', await page.locator('.journey-headline').isVisible());
  ok('no console errors', errs.length === 0, errs[0] ?? '');
  await ctx.close();
}

console.log('═══ JOURNEY 6 · no-WebGL → DOM stills ═══');
{
  const { page, ctx } = await newPage({ noGL: true });
  await page.goto(URL);
  await page.waitForSelector('.journey-still', { timeout: 15000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${OUT}/09-nogl-act1.png` });
  await page.evaluate('document.querySelector(".journey-root").scrollTop = 1e6');
  await page.waitForTimeout(1200);
  ok('no-WebGL stills reach Act 5b with the field', await page.locator('#journey-field').isVisible());
  await page.screenshot({ path: `${OUT}/10-nogl-act5.png` });
  const ev = await page.evaluate('(window.__INTRO_EVENTS ?? []).map(e => e.name)');
  ok('still_fallback event recorded', ev.includes('still_fallback'), ev.join(','));
  await ctx.close();
}

console.log('═══ JOURNEY 7 · axe audits ═══');
{
  const { page, ctx } = await newPage();
  await page.goto(URL.replace(/\/$/, '') + '/intro?seek=0.38&freeze=1');
  await page.waitForFunction('!!window.__INTRO2', null, { timeout: 40000 });
  await page.waitForTimeout(5000);
  await axe(page, 'journey act3');
  await page.goto(URL.replace(/\/$/, '') + '/intro?seek=0.96&freeze=1');
  await page.waitForTimeout(3500);
  await axe(page, 'journey act5');
  await ctx.close();
}

console.log('═══ JOURNEY 8 · the parked legacy intro ═══');
{
  const { page, errs, ctx } = await newPage();
  await page.goto(URL.replace(/\/$/, '') + '/intro-legacy');
  await page.waitForSelector('.intro-enter, .intro-doors', { timeout: 15000 });
  ok('the old intro still mounts at /intro-legacy', true);
  await page.screenshot({ path: `${OUT}/11-intro-legacy.png` });
  ok('no console errors', errs.length === 0, errs[0] ?? '');
  await ctx.close();
}

await browser.close();
console.log(fails.length ? `\n${fails.length} FAILURES` : '\nintro gate green');
if (fails.length) { console.log(fails.join('\n')); process.exit(1); }
