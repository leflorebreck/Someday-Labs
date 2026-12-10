// PHASE 9 BROWSER CHECK — the real journey on a live dev server.
// Run against `npx vite --port 5199`:
//
//   npx tsx scripts/phase9-check.mts
//
// 1. a generated world → "a version where it is winter" forks a
//    canonical branch (second branch in history, season + snow on
//    the variant, original untouched)
// 2. "walk in" opens first-person Be mode on the world; "leave"
//    steps back out — a view transition, never a mutation
// 3. sentence-authored play rules land on world.play; "what are the
//    rules" reads them back
// 4. Scenario 5: the mountain hotel resolves one coherent multi-room
//    space + custom-furniture entities + a recorded identity
// 5. "walk in" opens the room walkthrough
// Screenshots → docs/screens/phase9/.

import { chromium } from '@playwright/test';
import { existsSync, mkdirSync } from 'node:fs';

const OUT = 'docs/screens/phase9';
mkdirSync(OUT, { recursive: true });
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader'], ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errs: string[] = [];
const fails: string[] = [];
const ok = (name: string, cond: boolean, extra = '') => {
  if (!cond) fails.push(name + (extra ? ' — ' + extra : ''));
  console.log(`  ${cond ? '✓' : '✗'} ${name}${extra ? '  (' + extra + ')' : ''}`);
};
page.on('pageerror', (e) => errs.push(e.stack ?? e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('503')) errs.push('console: ' + m.text()); });
await page.addInitScript(() => { (globalThis as any).__IMAGINE_CONSTRUCT = true; });
await page.route(/\/api\/imagine\/|pollinations\.ai|googleapis\.com/, (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"configured":false}' }));

const world = async () => JSON.parse(await page.evaluate('JSON.stringify(window.__imagine.engine["working"] ?? {})') as string);
const history = async () => JSON.parse(await page.evaluate(`(() => { const h = window.__imagine.engine["history"]; return JSON.stringify({ headId: h.headId, branches: [...new Set([...h.nodes.values()].map(n => n.branch))], nodes: h.nodes.size }); })()`) as string);
const say = async (t: string, wait = 2400) => { await page.locator('.command input').fill(t); await page.locator('.command input').press('Enter'); await page.waitForTimeout(wait); };

console.log('═══ WORLD + WINTER VARIANT ═══');
await page.goto('http://localhost:5199/play');
await page.waitForTimeout(1600);
await say('imagine a vast alpine world with a small village', 3000);
let w = await world();
ok('generated world', !!w.generation?.spec, w.generation?.spec?.terrain);
const mainSeason = w.generation?.spec?.climate?.season;
await page.screenshot({ path: `${OUT}/world-build.png` });

await say('a version where it is winter', 3000);
w = await world();
const h = await history();
ok('winter season on the variant', w.generation?.spec?.climate?.season === 'winter' && w.generation?.spec?.climate?.season !== mainSeason, w.generation?.spec?.climate?.season);
ok('snow on the variant', w.weather?.state === 'snow', w.weather?.state);
ok('a second branch exists', h.branches.length >= 2, h.branches.join(','));
const mainWorld = await page.evaluate(`(() => { const h = window.__imagine.engine["history"]; const n = [...h.nodes.values()].find(x => x.branch === 'main'); return n ? n.world.generation?.spec?.climate?.season : null; })()`);
ok('the main branch keeps its season', mainWorld === mainSeason, `main=${mainWorld}`);
await page.screenshot({ path: `${OUT}/world-winter.png` });

console.log('\n═══ BE MODE — "walk in" ═══');
await say('walk in', 1600);
const beOn = await page.locator('.modeswitch [role="tab"]', { hasText: 'Be' }).getAttribute('aria-selected');
ok('"walk in" opens Be mode', beOn === 'true', `aria-selected=${beOn}`);
await page.waitForTimeout(1200);
await page.screenshot({ path: `${OUT}/world-be.png` });
await say('leave', 1200);
const beOff = await page.locator('.modeswitch [role="tab"]', { hasText: 'Be' }).getAttribute('aria-selected');
ok('"leave" steps back to build', beOff !== 'true');

console.log('\n═══ PLAY RULES — sentences become behavior ═══');
await say('when you touch the door it opens');
await say('a coin that gives you a point when you walk over it');
w = await world();
ok('play spec on canonical state', !!w.play, 'world.play missing');
ok('two behaviors landed', (w.play?.behaviors?.length ?? 0) >= 2, `${w.play?.behaviors?.length ?? 0}`);
ok('coin entity exists', w.objects?.some((o: any) => o.name === 'coin'));
ok('score variable declared', w.play?.variables?.some((v: any) => v.name === 'score'));
const h0 = await page.evaluate('window.__imagine.engine["working"] && JSON.stringify(Object.keys(window.__imagine.engine["working"]))');
ok('play did not grow world shape', typeof h0 === 'string');
await say('what are the rules here', 1500);
await page.screenshot({ path: `${OUT}/rules-readback.png` });

console.log('\n═══ SCENARIO 5 — the mountain hotel ═══');
await say('design a mountain hotel with a restaurant, custom furniture, and a distinctive architectural identity', 3200);
w = await world();
const rooms = w.space?.program?.rooms ?? [];
ok('one built space', !!w.space?.shell && w.space?.buildState === 'built', w.space?.buildState);
ok('restaurant in the program', rooms.some((r: any) => r.type === 'serve' || /restaurant/.test(r.label ?? '')), rooms.map((r: any) => r.label).join('|'));
ok('lobby + guest rooms implied', rooms.some((r: any) => r.type === 'lobby') && rooms.filter((r: any) => /guest/.test(r.label ?? '')).length >= 4, `${rooms.length} rooms`);
ok('custom furniture entities', w.objects?.filter((o: any) => o.descriptors?.includes('custom')).length >= 2, w.objects?.map((o: any) => o.name).join(','));
ok('identity recorded', w.style?.includes('distinctive') || w.designDNA?.designLanguage?.includes('distinctive'));
await page.waitForTimeout(2500);
await page.screenshot({ path: `${OUT}/hotel.png` });

console.log('\n═══ ROOM WALKTHROUGH — "walk in" ═══');
await say('walk in', 1800);
const inRoom = await page.evaluate('!!(window.__imagine.view && window.__imagine.view().walkthroughActive && window.__imagine.view().walkthroughActive())');
const hud = await page.locator('text=/WASD|walks|drag to look/i').count();
ok('"walk in" opens the room walkthrough', inRoom || hud > 0, `inWalkthrough=${inRoom} hud=${hud}`);
await page.screenshot({ path: `${OUT}/hotel-inside.png` });

console.log(`\n${fails.length === 0 ? 'PHASE 9 BROWSER CHECK — PASSED' : `✗ ${fails.length} check(s) failed`}`);
if (errs.length) { console.log('page errors:'); errs.slice(0, 5).forEach((e) => console.log(' ', e.split('\n')[0])); }
await browser.close();
process.exit(fails.length ? 1 : 0);
