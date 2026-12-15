// SHELL SMOKE — the Obsidian shell's browser gate.
// Covers: route renders, world boot, selection, canonical drag,
// toolbar ops (duplicate/delete), undo, reset view, persistence.
// Run against `npx vite --port 5199` (dev server).

import { chromium } from '@playwright/test';
import { existsSync } from 'node:fs';
import { decodeShare } from '../src/shell/share';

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
const openObjects = async () => {
  await page.locator('.find-tools').click();
  await page.getByRole('button', { name: 'Objects', exact: true }).click();
  await page.waitForSelector('.outline-row', { timeout: 20000 });
};

console.log('═══ ROUTES ═══');
await page.goto('http://localhost:5199/');
await page.waitForTimeout(2200);
await page.screenshot({ path: 'docs/screens/after/home-1440.png' });
ok('home renders the prompt', (await page.locator('input[aria-label]').count()) > 0);

// bare /play invites a command instead of staring at empty stage
// (fresh browser profile → no restored history → empty world)
await page.goto('http://localhost:5199/play');
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await page.waitForTimeout(1200);
ok('empty workspace invites a description', await page.locator('.empty-invite').isVisible());
await page.locator('.empty-invite').click();
await page.locator('.command input').fill('a marble run');
await page.locator('.command input').press('Enter');
await openObjects();
await page.waitForTimeout(1600);
ok('the command bar created a world from blank', (await page.locator('.outline-row').count()) >= 18);
// unrecognized input gets an honest hint, not silence
await page.locator('.command input').fill('zzzqqq nonsense gibberish');
await page.locator('.command input').press('Enter');
await page.waitForTimeout(1200);
ok('unrecognized input surfaces a hint', await page.locator('.toast').count() > 0);

// surprise me lands on a generated world — not the alternates no-op
// (one action away everywhere: a chip on the empty stage, the same
// words in the bar once a canvas stands)
await page.goto('http://localhost:5199/');
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await page.waitForTimeout(800);
await page.locator('.command input').fill('surprise me');
await page.locator('.command input').press('Enter');
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await page.waitForFunction(`(window.__imagine.engine["working"].generation?.seed ?? null) !== null`, undefined, { timeout: 20000 });
const wSeed = await page.evaluate('window.__imagine.engine["working"].generation?.spec?.setting');
ok('surprise me generated a world', !!wSeed, wSeed ?? 'no generation');
ok('the world bar is visible', await page.locator('.worldbar').isVisible());

console.log('\n═══ WORLD BAR — real world ops ═══');
// every control writes canonical state through the ops bus
const weather0 = (await world()).weather?.state;
await page.locator('.worldbar [role="tablist"][aria-label="Weather"] [role="tab"]', { hasText: 'storm' }).click();
await page.waitForTimeout(1400);
ok('weather op lands in canonical state', (await world()).weather?.state === 'storm', `was ${weather0}`);

await page.locator('.worldbar [role="tablist"][aria-label="Season"] [role="tab"]').nth(3).click();
await page.waitForTimeout(1400);
ok('season op lands', (await world()).time?.season === 'winter');

const hour0 = new Date((await world()).time?.dateTime ?? '').getHours();
await page.locator('.worldbar-time').fill('6');
await page.waitForTimeout(1400);
const hour1 = new Date((await world()).time?.dateTime ?? '').getHours();
ok('time-of-day slider writes the world clock', hour1 !== hour0 || hour1 === 6, `${hour0} → ${hour1}`);

await page.locator('.worldbar [role="tablist"][aria-label="World laws"] [role="tab"]', { hasText: 'mars' }).click();
await page.waitForTimeout(1400);
ok('law preset op lands — gravity is martian', Math.abs((await world()).laws?.gravity - 3.71) < 1e-9);

// every world op undoes through history
await page.locator('.chrome-tr [aria-label="Undo"]').click();
await page.waitForTimeout(1200);
ok('world ops undo through history', Math.abs((await world()).laws?.gravity - 9.80665) < 1e-9);

// ── M5: brushes paint canonical strokes, regions name+regen ──
const strokes0 = (await world()).deltas?.terrain?.length ?? 0;
await page.locator('.tool-rail [aria-label="Raise terrain brush"]').click();
const wb = await page.locator('canvas.spatial-canvas').boundingBox()!;
await page.mouse.move(wb.x + wb.width * 0.5, wb.y + wb.height * 0.55);
await page.mouse.down();
await page.mouse.move(wb.x + wb.width * 0.56, wb.y + wb.height * 0.55, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(1400);
const strokes1 = (await world()).deltas?.terrain?.length ?? 0;
ok('a brush drag writes terrain strokes', strokes1 > strokes0, `${strokes0} → ${strokes1}`);

await page.locator('.tool-rail [aria-label="Region tool"]').click();
await page.mouse.move(wb.x + wb.width * 0.5, wb.y + wb.height * 0.5);
await page.mouse.down(); await page.mouse.up();
await page.waitForTimeout(1200);
ok('region tool marks a named region', ((await world()).deltas?.regions?.length ?? 0) > 0);
ok('the regions strip renders', await page.locator('.regionbar').isVisible());
await page.locator('.regionbar button[aria-label^="Regenerate"]').first().click();
await page.waitForTimeout(1200);
ok('region regen stamps a seed', !!(await world()).deltas?.regions?.[0]?.meta?.regenSeed);

// the command bar speaks world — "make it snow" is an op, not a guess
await page.locator('.command input').fill('make it snow');
await page.keyboard.press('Enter');
await page.waitForTimeout(1400);
ok('"make it snow" lands as world-weather', (await world()).weather?.state === 'snow');
await page.screenshot({ path: 'docs/screens/after/worldbar-1440.png' });

// ── M6: Be mode — enter at human scale, walk on the terrain, leave ──
console.log('\n═══ BE MODE — enter, walk, leave ═══');
await page.locator('.modeswitch [role="tab"]', { hasText: 'Be' }).click();
await page.waitForTimeout(1500); // fall to the ground + tiles at ground LOD
ok('the Be HUD shows up', await page.locator('.behud').isVisible());
ok('build chrome hides inside the world', !(await page.locator('.tool-rail').isVisible()) && !(await page.locator('.inspector').isVisible()));
const hud0 = await page.locator('.behud-pos').textContent();
await page.mouse.click(wb.x + wb.width * 0.5, wb.y + wb.height * 0.5); // focus the viewport
await page.keyboard.down('w');
await page.waitForTimeout(1200);
await page.keyboard.up('w');
await page.waitForTimeout(400);
const hud1 = await page.locator('.behud-pos').textContent();
ok('walking moves the avatar', hud0 !== hud1, `${hud0} → ${hud1}`);
await page.screenshot({ path: 'docs/screens/after/be-1440.png' });
ok('the canonical state is untouched while walking', !(await world()).avatar);
await page.locator('.behud').getByRole('button', { name: 'Leave the world' }).click();
await page.waitForTimeout(1400);
const av = (await world()).avatar;
ok('leaving persists the avatar through the bus', !!av && av.mode === 'walk', JSON.stringify(av));
ok('build chrome returns', await page.locator('.tool-rail').isVisible());

console.log('\n═══ WORKSPACE ═══');
await page.goto('http://localhost:5199/play?idea=' + encodeURIComponent('a marble run'));
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await openObjects();
await page.waitForTimeout(3200); // three.js chunk + first frames + commit coalesce
await page.screenshot({ path: 'docs/screens/after/workspace-1440.png' });

const rows = await page.locator('.outline-row').count();
ok('assembly landed — 18 objects', rows === 18, `got ${rows}`);

// selection via the object list
await page.locator('.outline-row').filter({ hasText: 'peg-1' }).first().click();
await page.waitForTimeout(600);
ok('list select opens the contextual bar', await page.locator('.selbar').isVisible());
ok('selbar names the entity', (await page.locator('.selbar-who').textContent()) === 'peg-1');
ok('inspector shows the entity', (await page.locator('.inspector-head strong').textContent()) === 'peg-1');

// a real canvas drag moves canonical state
const w0 = await world();
const cv = page.locator('canvas.spatial-canvas');
const bb = await cv.boundingBox()!;
await page.mouse.move(bb.x + bb.width * 0.5, bb.y + bb.height * 0.45);
await page.mouse.down();
await page.mouse.move(bb.x + bb.width * 0.62, bb.y + bb.height * 0.45, { steps: 12 });
await page.mouse.up();
await page.waitForTimeout(1400); // coalesced commit
const w1 = await world();
const movedObj = w1.objects.find((o: any) => o.offset && Math.hypot(...o.offset) > 0.01);
ok('a pointer drag wrote a canonical offset', JSON.stringify(w0) !== JSON.stringify(w1), movedObj ? `${movedObj.name} +${movedObj.offset?.[0]?.toFixed(2)}` : 'world unchanged');

// toolbar duplicate → object count grows, and it's canonical
await page.locator('.outline-row').filter({ hasText: 'peg-1' }).first().click();
await page.waitForTimeout(400);
await page.locator('.selbar').getByRole('button', { name: 'Duplicate' }).click();
await page.waitForTimeout(1400);
const w2 = await world();
ok('duplicate adds an entity', w2.objects.length === w1.objects.length + 1, `${w1.objects.length} → ${w2.objects.length}`);

// delete via keyboard → objects drop; undo restores
await page.locator('.outline-row').filter({ hasText: 'peg-2' }).first().click();
await page.waitForTimeout(400);
await page.keyboard.press('Delete');
await page.waitForTimeout(1400);
const w3 = await world();
ok('delete removes an entity', w3.objects.length === w2.objects.length - 1);
await page.keyboard.press('Meta+z');
await page.waitForTimeout(1400);
const w4 = await world();
ok('undo restores it', w4.objects.length === w2.objects.length);

// reset transform returns the peg to its authored pose
await page.locator('.outline-row').filter({ hasText: 'peg-1' }).first().click();
await page.waitForTimeout(400);
await page.locator('.selbar').getByRole('button', { name: 'Reset position' }).click();
await page.waitForTimeout(1400);
const w5 = await world();
const peg1 = w5.objects.find((o: any) => o.name === 'peg-1');
ok('reset returns peg-1 to its designed pose', !peg1?.offset || Math.hypot(...peg1.offset) < 0.001,
  peg1?.offset ? `offset ${JSON.stringify(peg1.offset)}` : 'offset cleared');

// camera controls don't throw
await page.keyboard.press('f');   // frame selected
await page.waitForTimeout(400);
await page.keyboard.press('0');   // reset view
await page.waitForTimeout(400);
ok('focus + reset-view ran without errors', errs.length === 0);

console.log('\n═══ PHYSICS DOCK ═══');
// the marble run is a motion model — the dock should offer Release
ok('physics dock mounts', await page.locator('.dockwrap').isVisible());
await page.locator('.dock').getByRole('button', { name: /Release/ }).click();
await page.waitForTimeout(2600); // solver + gesture commit + autoplay
const wS = await world();
const run = (wS.simulations ?? []).filter((s: any) => (s.trajectory?.length ?? 0) > 0).at(-1);
ok('release recorded a trajectory run', !!run, `${wS.simulations?.length ?? 0} sims`);
ok('autoplay began', await page.locator('.dock').getByRole('button', { name: 'Pause' }).isVisible());
await page.locator('.dock').getByRole('button', { name: 'Pause' }).click();
await page.waitForTimeout(300);
// scrub the record — presentation only, canonical state untouched
const scrub = page.locator('.dock-scrub input[type=range]');
await scrub.fill((Math.round((run?.trajectory?.at(-1)?.t ?? 1) * 50) / 100).toFixed(2));
await page.waitForTimeout(500);
const wS2 = await world();
ok('scrubbing left canonical state untouched', JSON.stringify(wS2) === JSON.stringify(wS));
ok('dock reports a run id', (await page.locator('.dock-runid').textContent())?.includes('run 1') ?? false);
// event chips seek within the record
const evChips = await page.locator('.dock-evchips .chip').count();
ok('event chips rendered', evChips > 0, `${evChips} chips`);
if (evChips > 0) await page.locator('.dock-evchips .chip').first().click();
await page.waitForTimeout(400);
// measurements + run history panels open over the same record
await page.locator('.dock').getByRole('button', { name: 'Measurements' }).click();
await page.waitForTimeout(300);
ok('measurements panel lists outcomes', (await page.locator('.dock-panel .mrow').count()) > 0);
await page.locator('.dock').getByRole('button', { name: /Run history/ }).click();
await page.waitForTimeout(300);
ok('run history lists the record', (await page.locator('.run-row').count()) >= 1);
await page.locator('.dock').getByRole('button', { name: /Run history/ }).click();
// replay from t=0 and return to design
await page.locator('.dock').getByRole('button', { name: 'Replay' }).click();
await page.waitForTimeout(600);
await page.locator('.dock').getByRole('button', { name: 'Reset' }).click();
await page.waitForTimeout(400);
ok('playback controls ran without errors', errs.length === 0, errs[0] ?? '');

// command bar is the same canonical path — and a param change must
// mark the recorded run stale (dependency signature, not guesses)
const wA = await world();
await page.locator('.command input').fill('tilt it back 18 degrees');
await page.locator('.command input').press('Enter');
await page.waitForTimeout(1600);
const wB = await world();
ok('command bar edits canonical state', JSON.stringify(wA.simParams) !== JSON.stringify(wB.simParams) || JSON.stringify(wA) !== JSON.stringify(wB));
// a dep-signature change must surface honestly — open run history and
// look for a stale marker on the superseded record
await page.locator('.dock').getByRole('button', { name: /Run history/ }).click();
await page.waitForTimeout(400);
const staleCount = await page.locator('.run-row .chip', { hasText: 'stale' }).count()
  + (await page.locator('.dock-runid').textContent())?.includes('stale');
ok('the design change marked a run stale', staleCount > 0, `stale markers: ${staleCount}`);

console.log('\n═══ TOWER + LAUNCHER EXPERIENCES ═══');
// tower — the stated push auto-runs on creation, so the dock opens
// on a recorded topple, labeled for what it is
await page.goto('http://localhost:5199/play?idea=' + encodeURIComponent('build me a block tower I can knock down'));
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await openObjects();
await page.waitForTimeout(1600);
ok('tower dock mounts', await page.locator('.dockwrap').isVisible());
ok('tower badge is honest', (await page.locator('.mode-badge').textContent())?.includes('rigid column') ?? false);
ok('tower run recorded on entry', (await page.locator('.dock-runid').textContent())?.includes('run 1') ?? false);
await page.locator('.dock').getByRole('button', { name: 'Replay' }).click();
await page.waitForTimeout(700);
ok('tower playback drives the pose', errs.length === 0, errs[0] ?? '');
await page.locator('.dock').getByRole('button', { name: 'Measurements' }).click();
await page.waitForTimeout(300);
ok('tower measurements name the outcome', (await page.locator('.dock-panel .mrow').count()) > 0);
await page.locator('.dock').getByRole('button', { name: 'Reset' }).click();
await page.waitForTimeout(300);

// launcher — no auto-run: the Fire trigger is the shot's release
await page.goto('http://localhost:5199/play?idea=' + encodeURIComponent('a machine that launches a ball into a basket'));
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await openObjects();
await page.waitForTimeout(1600);
ok('launcher dock mounts', await page.locator('.dockwrap').isVisible());
ok('launcher badge is honest', (await page.locator('.mode-badge').textContent())?.includes('projectile') ?? false);
await page.locator('.dock').getByRole('button', { name: /Fire/ }).click();
await page.waitForFunction('!!window.__imagine.engine["working"].simulations?.length', undefined, { timeout: 10000 });
await page.waitForTimeout(900);
const shot = await page.evaluate('window.__imagine.engine["working"].simulations.at(-1)');
ok('the shot recorded a run', shot?.model === 'launcher' && (shot?.trajectory?.length ?? 0) > 20, `${shot?.model}:${shot?.status}`);
ok('the stock shot is scored honestly', shot?.metrics?.outcome === 'scored', String(shot?.metrics?.outcome));
ok('launcher playback drives the pose', errs.length === 0, errs[0] ?? '');

console.log('\n═══ PERSISTENCE — versions, share, save/open ═══');
// save → the project lands in the on-device library (Unveil saves
// the draft first, then opens the ceremony — dismiss it to continue)
await page.locator('button[aria-label="Share and export"]').click();
await page.locator('button[aria-label="Unveil"]').click();
await page.waitForTimeout(800);
if (await page.locator('.unveil').isVisible()) {
  await page.keyboard.press('Escape'); // arc → card
  await page.waitForTimeout(300);
  if (await page.locator('.unveil').isVisible()) {
    await page.keyboard.press('Escape'); // card → close
    await page.waitForTimeout(300);
  }
}
ok('save reports a local write', await page.locator('.save-status').textContent().then((t) => t?.includes('Saved') ?? false));

// versions — the details drawer lists the version graph; restoring
// an earlier version rewinds the canonical world, not a copy
await page.locator('.find-tools').click();
await page.getByRole('button', { name: 'Details and versions' }).click();
await page.waitForTimeout(400);
const verRows = await page.locator('.ver-list .ver-row').count();
ok('versions listed in details', verRows >= 2, `${verRows} rows`);
await page.locator('.ver-list .ver-row').last().click(); // oldest first version
await page.waitForTimeout(700);
const wBack = await world();
ok('restoring the first version rewinds the world', (wBack.simulations ?? []).length === 0, `sims: ${wBack.simulations?.length}`);
await page.locator('.ver-list .ver-row').first().click(); // back to newest
await page.waitForTimeout(700);
const wFwd = await world();
ok('re-restoring returns the run', (wFwd.simulations ?? []).length >= 1);
await page.locator('button[aria-label="Close panel"]').click(); // the drawer closes itself — it overlays the toggle
await page.waitForTimeout(300);

// share — the idea travels inside the link itself, no backend
await page.locator('button[aria-label="Share and export"]').click();
await page.waitForTimeout(300);
ok('share popover opens', await page.locator('.sharepop').isVisible());
const shareLink = await page.locator('.sharepop-link input').inputValue();
ok('share link carries a payload', shareLink.includes('/s/') && shareLink.length > 80);
const payload = decodeShare(shareLink.split('/s/')[1]!);
ok('share payload decodes to this world', payload?.w.subject === wFwd.subject && (payload?.w.objects?.length ?? 0) === wFwd.objects.length,
  `${payload?.w.subject} vs ${wFwd.subject}`);
// the shared view opens read-only and offers a copy
await page.goto(shareLink);
await page.waitForTimeout(1200);
ok('share view renders the copy', await page.locator('text=/open a copy|read-only|copy/i').count() > 0);
await page.goto('http://localhost:5199/play?idea=' + encodeURIComponent('a machine that launches a ball into a basket'));
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await openObjects();
await page.waitForTimeout(1200);

// directions — 'another version' forks alternates; the tray offers them
await page.locator('.command input').fill('another version');
await page.locator('.command input').press('Enter');
await page.waitForTimeout(1800);
const altCards = await page.locator('.altcard').count();
ok('alternates tray offers directions', altCards >= 1, `${altCards} cards`);
if (altCards > 0) {
  await page.locator('.altcard').first().click();
  await page.waitForTimeout(800);
  ok('choosing a direction keeps a world', (await world()).subject != null);
}

console.log('\n═══ LIBRARY + LEGACY ═══');
await page.goto('http://localhost:5199/library');
await page.waitForTimeout(800);
await page.screenshot({ path: 'docs/screens/after/library-1440.png' });
ok('library renders', await page.locator('text=Your work').count() > 0);
ok('the saved project is listed', (await page.locator('section[aria-label="Your work"] .card').count()) >= 1);
await page.locator('section[aria-label="Your work"] .card').first().click();
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
await openObjects();
await page.waitForTimeout(1000);
const wResumed = await world();
ok('opening resumes the saved world', wResumed.subject != null && (wResumed.objects?.length ?? 0) > 0, wResumed.subject ?? 'no subject');

console.log('\n═══ PLACEMENT EXECUTION — state, scene, restoration ═══');
await page.goto('http://localhost:5199/play?idea=' + encodeURIComponent('a small café with a marble bar and a round table'));
await page.waitForFunction('window.__imagine?.engine["working"].objects.some(o => o.name === "table")', undefined, { timeout: 20000 });
await page.waitForTimeout(1800);
const placementBefore = await world();
const tableId = placementBefore.objects.find((o: { name: string }) => o.name === 'table')!.id;
const barId = placementBefore.objects.find((o: { name: string }) => o.name === 'bar')!.id;
await page.screenshot({ path: 'docs/screens/after/execution-surface-before.png' });
await page.locator('.command input').fill('put the table on the bar');
await page.locator('.command input').press('Enter');
await page.waitForFunction(({ id, target }) => {
  const app = (window as any).__imagine;
  return app.engine.working.objects.find((o: any) => o.id === id)?.placedOn === target;
}, { id: tableId, target: barId });
await page.waitForTimeout(1300);
ok('spoken surface placement persists the relationship', (await world()).objects.find((o: any) => o.id === tableId)?.placedOn === barId);
const contact = await page.evaluate(async ({ id, target }) => {
  const { buildScene } = await import('/src/space/scene.ts');
  const { three, nodeGroup } = await import('/src/space/render.ts');
  const T = await three();
  const spec = buildScene((window as any).__imagine.engine.working);
  const child = await nodeGroup(T, spec.nodes.find((n: any) => n.id === id)!, spec);
  const support = await nodeGroup(T, spec.nodes.find((n: any) => n.id === target)!, spec);
  const a = new T.Box3().setFromObject(child), b = new T.Box3().setFromObject(support);
  return a.min.y - b.max.y;
}, { id: tableId, target: barId });
ok('rendered meshes contact within 1 mm', Math.abs(contact) < 0.001, `gap ${contact}`);
await page.screenshot({ path: 'docs/screens/after/execution-surface-after.png' });
await page.locator('.command input').fill('place the engine inside the fuselage');
await page.locator('.command input').press('Enter');
await page.waitForTimeout(600);
ok('missing containment target gives visible feedback', (await page.locator('.toast').allTextContents()).some((t) => t.includes('No object named') || t.includes('not supported')));
ok('unsupported containment preserves the environment', JSON.stringify((await world()).environment) === JSON.stringify(placementBefore.environment));
// ?idea= intentionally starts a new project on mount. Reload the ordinary
// workspace URL to exercise persisted state instead of rerunning creation.
await page.evaluate(() => history.replaceState(null, '', '/play'));
await page.reload();
await page.waitForFunction('!!window.__imagine?.engine', undefined, { timeout: 15000 });
ok('surface relationship survives browser reload', (await world()).objects.find((o: any) => o.id === tableId)?.placedOn === barId);

await page.goto('http://localhost:5199/legacy');
await page.waitForTimeout(4500);
await page.screenshot({ path: 'docs/screens/after/legacy-1440.png' });
ok('legacy app intact', await page.locator('main.app').count() > 0);

console.log(`\nerrors: ${errs.length ? errs.join(' | ') : 'none'}`);
if (fails.length || errs.length) { console.log(`\n${fails.length} failed, ${errs.length} page errors`); process.exit(1); }
console.log('\nshell smoke: all checks passed');
await browser.close();
