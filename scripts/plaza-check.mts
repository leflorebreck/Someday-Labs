// ─────────────────────────────────────────────────────────────
// PLAZA CHECK — the one-world milestone gate.
//   · node section: placement determinism + the routing table
//   · browser: arrival, reveal, enter→return, dock, routing,
//     transitions, reduced-motion, 50-creation perf
//
// Run against `npx vite --port 5199` (dev server). All placements
// are LocalStore-seeded — RemoteStore plugs through storeFor()
// unchanged, and nothing here touches the network.
// Screenshots → docs/screens/plaza/.
// ─────────────────────────────────────────────────────────────

import { chromium, type Browser, type Page } from '@playwright/test';
import { existsSync, mkdirSync } from 'node:fs';
import { encodeShare } from '../src/shell/share';
import { placeSnapshots, anchorFor, premiereQueue, NEW_TODAY_R, RIM_R, PREMIERE_CAP, type PlazaSpot } from '../src/plaza/placement';
import { routeInput, type PlazaContext } from '../src/plaza/intent';
import { SCHEMA_VERSION } from '../src/core/worldmodel';
import type { SnapshotMeta } from '../src/share/store';
import type { WorldState } from '../src/core/types';

const PORT = process.env.PLAZA_PORT ?? '5199';
const BASE = `http://localhost:${PORT}`;
const SHOTS = 'docs/screens/plaza';
mkdirSync(SHOTS, { recursive: true });

const fails: string[] = [];
const errs: string[] = [];
const ok = (name: string, cond: boolean, extra = '') => {
  if (!cond) fails.push(name + (extra ? ' — ' + extra : ''));
  console.log(`  ${cond ? '✓' : '✗'} ${name}${extra ? '  (' + extra + ')' : ''}`);
};

// ── fixtures ──────────────────────────────────────────────────
const NOW = Date.now();
const DAY = 24 * 60 * 60 * 1000;

function fakeWorld(title: string): WorldState {
  return {
    schemaVersion: SCHEMA_VERSION,
    meta: { id: `w_${title}`, title, originalIntent: title, createdAt: NOW, updatedAt: NOW, packs: [] },
    subject: title, subjectKind: 'object', mode: 'edit',
    descriptors: [], style: [], lighting: [], environment: {}, objects: [],
  } as unknown as WorldState;
}

function meta(i: number, over: Partial<SnapshotMeta> = {}): SnapshotMeta {
  const slug = `plaza-${String(i).padStart(2, '0')}`;
  return {
    slug, stateHash: `h${i}`, title: `creation ${i}`, line: 'a made thing', creator: 'tester',
    lineage: [], district: 'objects', payloadUrl: `someday.blob.payload.${slug}`, posterUrl: '',
    createdAt: NOW - 3 * DAY - i * 1000, entryCount: 0, dwellMsTotal: 0, ...over,
  };
}

/** the seeded set — fresh ring members + every rim district */
const SEED: SnapshotMeta[] = [
  meta(1, { title: 'the cabin', district: 'spaces', createdAt: NOW - 1 * 60 * 60 * 1000 }),     // fresh
  meta(2, { title: 'a marble run', district: 'machines', createdAt: NOW - 3 * 60 * 60 * 1000 }), // fresh
  meta(3, { title: 'morning valley', district: 'worlds', createdAt: NOW - 8 * 60 * 60 * 1000 }), // fresh
  meta(4, { title: 'old hall', district: 'spaces', createdAt: NOW - 3 * DAY }),
  meta(5, { title: 'fern world', district: 'worlds', createdAt: NOW - 4 * DAY }),
  meta(6, { title: 'clockwork', district: 'machines', createdAt: NOW - 5 * DAY }),
  meta(7, { title: 'paper boat', district: 'objects', createdAt: NOW - 6 * DAY }),
  meta(8, { title: 'night garden', district: 'worlds', createdAt: NOW - 7 * DAY }),
  meta(9, { title: 'reading room', district: 'spaces', createdAt: NOW - 8 * DAY }),
  meta(10, { title: 'ball machine', district: 'machines', createdAt: NOW - 9 * DAY }),
  meta(11, { title: 'brass key', district: 'objects', createdAt: NOW - 10 * DAY }),
  meta(12, { title: 'dune town', district: 'worlds', createdAt: NOW - 11 * DAY }),
];

// ── NODE — placement is a pure function of the SET ───────────
console.log('═══ PLACEMENT (node, DOM-free) ═══');
{
  const a = placeSnapshots(SEED, NOW);
  const b = placeSnapshots(SEED, NOW);
  ok('placement is deterministic for the same set', JSON.stringify(a) === JSON.stringify(b));
  const shuffled = placeSnapshots([...SEED].reverse(), NOW);
  const key = (l: { spots: PlazaSpot[] }) => l.spots.map((s) => `${s.slug}@${s.x.toFixed(3)},${s.z.toFixed(3)}`).sort().join('|');
  ok('placement ignores feed order', key(a) === key(shuffled));
  ok('all 12 seeded creations are placed', a.spots.length === 12);
  const fresh = a.spots.filter((s) => s.fresh);
  ok('New Today ring holds the recent three', fresh.length === 3, `${fresh.length}`);
  ok('the ring orders newest first', fresh[0]?.slug === 'plaza-01' && fresh[2]?.slug === 'plaza-03');
  ok('the ring sits just off the stage', fresh.every((s) => Math.abs(Math.hypot(s.x, s.z) - NEW_TODAY_R) < 4));
  const rim = a.spots.filter((s) => !s.fresh);
  ok('rim spots stand at district radius', rim.every((s) => Math.hypot(s.x, s.z) > RIM_R - 6 && Math.hypot(s.x, s.z) < RIM_R + 16));
  ok('every district landed on the rim', a.districts.length === 4, a.districts.join(','));
  ok('rim spots carry their district', rim.every((s) => SEED.find((m) => m.slug === s.slug)?.district === s.district));
  let minD = Infinity;
  for (let i = 0; i < a.spots.length; i++) for (let j = i + 1; j < a.spots.length; j++)
    minD = Math.min(minD, Math.hypot(a.spots[i]!.x - a.spots[j]!.x, a.spots[i]!.z - a.spots[j]!.z));
  ok('no two markers collide', minD > 1.9, `min ${minD.toFixed(2)}m`);
  ok('markers face the stage', a.spots.every((s) => {
    const want = Math.atan2(-s.x, -s.z);
    return Math.abs(((s.yaw - want + Math.PI * 3) % (Math.PI * 2)) - Math.PI) < 1e-6;
  }));
  ok('a reload at a later moment keeps the same layout', JSON.stringify(placeSnapshots(SEED, NOW + 60_000)) === JSON.stringify(a));
  const anchors = ['stage', 'new-today', 'district:worlds', 'district:spaces', 'district:machines', 'district:objects']
    .map((t) => anchorFor(t, a));
  ok('every glide anchor resolves', anchors.every((an) => an && Number.isFinite(an.x) && Number.isFinite(an.z)));
  const stage = anchorFor('stage', a)!;
  ok('the stage anchor faces the glow', Math.hypot(stage.x, stage.z - 8.5) < 1 && stage.yaw === 0);

  // the premiere bill — newest unseen fresh first, honestly
  const q0 = premiereQueue(SEED, new Set(), NOW);
  ok('the bill holds the fresh three, newest first', q0.length === 3 && q0[0]!.slug === 'plaza-01');
  ok('stale work never premieres', q0.every((m) => NOW - m.createdAt < 36 * 60 * 60 * 1000));
  const q1 = premiereQueue(SEED, new Set(['plaza-01', 'plaza-02']), NOW);
  ok('seen unveilings do not re-premiere', q1.length === 1 && q1[0]!.slug === 'plaza-03');
  const many = [...SEED];
  for (let i = 20; i < 30; i++) many.push(meta(i, { createdAt: NOW - i * 60_000 }));
  ok('the bill caps at a hour', premiereQueue(many, new Set(), NOW).length === PREMIERE_CAP);
}

// ── NODE — the routing table, four classes ────────────────────
console.log('\n═══ UNIVERSAL INPUT ROUTING (node) ═══');
{
  const ctx: PlazaContext = {
    spaces: [{ id: 'p_1', name: 'my studio', shared: false }],
    spots: SEED.map((m) => ({ slug: m.slug, title: m.title, district: m.district })),
  };
  const r = (s: string) => routeInput(s, ctx);
  let a = r('build a cabin');
  ok('"build a cabin" → build', a.kind === 'build' && (a as { idea: string }).idea === 'build a cabin');
  a = r('make a treehouse with a slide');
  ok('"make a treehouse…" → build', a.kind === 'build');
  a = r('take me to the Main Stage');
  ok('"take me to the Main Stage" → glide stage', a.kind === 'glide' && (a as { target: string }).target === 'stage');
  a = r('go to the worlds district');
  ok('"the worlds district" → district glide', a.kind === 'glide' && (a as { target: string }).target === 'district:worlds');
  a = r("what's spreading");
  ok('"what\'s spreading" → New Today', a.kind === 'glide' && (a as { target: string }).target === 'new-today');
  a = r('new today');
  ok('"new today" → New Today', a.kind === 'glide' && (a as { target: string }).target === 'new-today');
  a = r('my cabin');
  ok('"my cabin" → open its door', a.kind === 'open' && (a as { door: { slug?: string } }).door.slug === 'plaza-01');
  a = r('open the marble run');
  ok('"open the marble run" → open the snapshot', a.kind === 'open' && (a as { door: { slug?: string } }).door.slug === 'plaza-02');
  a = r('my studio');
  ok('"my studio" → open my private space', a.kind === 'open' && (a as { door: { id?: string } }).door.id === 'p_1');
  a = r('take me to a place that does not exist');
  ok('an unknown destination is honest, not a build', a.kind === 'none');
  a = r('');
  ok('empty input routes nowhere', a.kind === 'none');
  a = r('a floating teahouse over the lake');
  ok('a bare description builds', a.kind === 'build');
}

// ── seed material for the browser legs ────────────────────────
const payload = encodeShare('seeded creation', fakeWorld('a seeded creation'));
const seedJS = (ms: SnapshotMeta[]) => `(() => {
  const reg = ${JSON.stringify(ms.map((m) => ({
    slug: m.slug, stateHash: m.stateHash, title: m.title, line: m.line, creator: m.creator,
    lineage: m.lineage, district: m.district, payloadKey: m.payloadUrl, posterKey: m.posterUrl,
    createdAt: m.createdAt, entryCount: 0, dwellMsTotal: 0,
  })))};
  localStorage.setItem('someday.snaps.v1', JSON.stringify(reg));
  for (const m of reg) localStorage.setItem(m.payloadKey, ${JSON.stringify(payload)});
})()`;

const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser: Browser = await chromium.launch({
  headless: true, args: ['--enable-unsafe-swiftshader'],
  ...(existsSync(chromePath) ? { executablePath: chromePath } : {}),
});

const wire = (p: Page) => {
  p.on('pageerror', (e) => errs.push(e.stack ?? e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/503|net::|favicon/.test(m.text())) errs.push('console: ' + m.text()); });
};

// ── BROWSER — the Center itself ───────────────────────────────
console.log('\n═══ THE CENTER (browser) ═══');
{
  const ctx0 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx0.newPage();
  wire(page);
  await page.route(/pollinations\.ai|googleapis\.com|\/api\/imagine\//, (r) => r.fulfill({ status: 503, body: '{}' }));
  await page.addInitScript(seedJS(SEED));
  await page.goto(`${BASE}/center`);
  await page.waitForFunction('!!window.__plaza', undefined, { timeout: 20000 });
  await page.waitForTimeout(1400);

  ok('/center renders the plaza', await page.locator('.plaza-canvas').isVisible());
  ok('the dock stands', await page.locator('[data-testid="plaza-dock"]').isVisible());
  await page.screenshot({ path: `${SHOTS}/center-arrival.png` });

  const spots0 = await page.evaluate('window.__plaza.spots()') as PlazaSpot[];
  ok('every seeded creation stands in the plaza', spots0.length === 12, `${spots0.length}`);

  // determinism across reload — the heart of the milestone
  await page.reload();
  await page.waitForFunction('!!window.__plaza', undefined, { timeout: 20000 });
  await page.waitForTimeout(900);
  const spots1 = await page.evaluate('window.__plaza.spots()') as PlazaSpot[];
  ok('placement is identical across reload', JSON.stringify(spots0) === JSON.stringify(spots1));

  // approach reveal → fade out
  const cabin = spots1.find((s) => s.slug === 'plaza-01')!;
  const stand = { x: cabin.x * 0.82, z: cabin.z * 0.82 };   // inside the reveal ring
  await page.evaluate(`window.__plaza.teleport(${stand.x}, ${stand.z}, ${cabin.yaw + Math.PI})`);
  await page.waitForTimeout(600);
  ok('approach reveals the creation', await page.locator('.plaza-label.on').isVisible());
  ok('the label names it', ((await page.locator('.plaza-label-text strong').textContent()) ?? '').includes('cabin'));
  ok('the label carries creator + line', ((await page.locator('.plaza-label-text span').textContent()) ?? '').includes('tester'));
  await page.screenshot({ path: `${SHOTS}/approach-reveal.png` });
  const r0 = await page.evaluate('window.__plaza.revealed()');
  ok('the view reports the revealed slug', r0 === 'plaza-01', String(r0));
  await page.evaluate(`window.__plaza.teleport(0, 30, 0)`);
  await page.waitForTimeout(700);
  ok('leaving fades it back out', !(await page.locator('.plaza-label.on').count()));
  ok('the view clears the reveal', (await page.evaluate('window.__plaza.revealed()')) === null);

  // walking moves the avatar
  const p0 = await page.evaluate('window.__plaza.pos()') as number[];
  await page.mouse.click(720, 450);
  await page.keyboard.down('w');
  await page.waitForTimeout(700);
  await page.keyboard.up('w');
  const p1 = await page.evaluate('window.__plaza.pos()') as number[];
  ok('walking moves the avatar', Math.hypot(p1[0] - p0[0], p1[2] - p0[2]) > 0.5, `${p0} → ${p1}`);

  // the dock recedes while moving, returns on pointer intent
  await page.keyboard.down('w');
  await page.waitForTimeout(500);
  ok('the dock recedes while moving', (await page.locator('.plaza-dockwrap.receded').count()) === 1);
  await page.keyboard.up('w');
  await page.mouse.move(720, 890);
  await page.waitForTimeout(600);
  ok('pointer intent near the bottom brings it back', (await page.locator('.plaza-dockwrap.receded').count()) === 0);

  // a glide is continuous, not a jump — sample mid-flight
  await page.evaluate('window.__plaza.teleport(0, 30, 0)');
  const glideP = page.evaluate('window.__plaza.glideTo(0, -20, 0)');
  await page.waitForTimeout(500);
  const mid = await page.evaluate('window.__plaza.pos()') as number[];
  await glideP;
  const end = await page.evaluate('window.__plaza.pos()') as number[];
  ok('the glide moved continuously', mid[2] < 29 && mid[2] > -19, `mid z ${mid[2].toFixed(1)}`);
  ok('the glide arrived', Math.hypot(end[0], end[2] + 20) < 0.4, `${end}`);

  // enter → the /c/ visit machinery, untouched
  await page.evaluate(`window.__plaza.teleport(${cabin.x * 0.85}, ${cabin.z * 0.85}, ${cabin.yaw + Math.PI})`);
  await page.waitForTimeout(300);
  await page.evaluate('window.__plaza.enterNearest()');
  await page.waitForURL('**/c/plaza-01', { timeout: 15000 });
  await page.waitForTimeout(900);
  ok('entering walks into the /c/ visit', page.url().includes('/c/plaza-01'));
  ok('the visit chrome shows the creation', (await page.locator('.visit-hud h1').textContent()) === 'the cabin');
  await page.screenshot({ path: `${SHOTS}/inside-visit.png` });

  // and back — to the same spot
  await page.goto(`${BASE}/center`);
  await page.waitForFunction('!!window.__plaza', undefined, { timeout: 20000 });
  await page.waitForTimeout(800);
  const pBack = await page.evaluate('window.__plaza.pos()') as number[];
  ok('returning lands on the same spot', Math.hypot(pBack[0] - cabin.x, pBack[2] - cabin.z) < 4.5,
    `pos ${pBack.map((n) => n.toFixed(1))} vs marker ${cabin.x.toFixed(1)},${cabin.z.toFixed(1)}`);

  // one quiet gesture returns to the Center
  await page.evaluate(`window.__plaza.teleport(${cabin.x}, ${cabin.z}, 0)`);
  await page.waitForTimeout(200);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(4600);
  const pHome = await page.evaluate('window.__plaza.pos()') as number[];
  ok('Esc returns toward the stage', Math.hypot(pHome[0], pHome[2] - 9) < 5, `${pHome.map((n) => n.toFixed(1))}`);

  // routing through the field itself
  const input = page.locator('.plaza-input input');
  await input.fill('take me to the Main Stage');
  await input.press('Enter');
  await page.waitForTimeout(4800);
  const pStage = await page.evaluate('window.__plaza.pos()') as number[];
  ok('"take me to the Main Stage" glides to the dais', Math.hypot(pStage[0], pStage[2] - 8.5) < 5.5, `${pStage.map((n) => n.toFixed(1))}`);
  await page.screenshot({ path: `${SHOTS}/main-stage.png` });

  await input.fill("what's spreading");
  await input.press('Enter');
  await page.waitForTimeout(4800);
  const pFresh = await page.evaluate('window.__plaza.pos()') as number[];
  const nt = await page.evaluate('window.__plaza.anchor("new-today")');
  ok('"what\'s spreading" glides to New Today', nt && Math.hypot(pFresh[0] - nt.x, pFresh[2] - nt.z) < 3, `${pFresh.map((n) => n.toFixed(1))} vs ${JSON.stringify(nt)}`);
  await page.screenshot({ path: `${SHOTS}/new-today.png` });

  await input.fill('my cabin');
  await input.press('Enter');
  await page.waitForURL('**/c/plaza-01', { timeout: 10000 });
  ok('"my cabin" opens its door', page.url().includes('/c/plaza-01'));

  await page.goto(`${BASE}/center`);
  await page.waitForFunction('!!window.__plaza', undefined, { timeout: 20000 });
  await page.locator('.plaza-input input').fill('build a cabin');
  await page.locator('.plaza-input input').press('Enter');
  await page.waitForTimeout(1600);
  ok('"build a cabin" opens a new space in build mode', page.url().startsWith(`${BASE}/play`) && page.url().includes('idea='), page.url());

  // the rest of the shell is untouched
  await page.goto(`${BASE}/library`);
  await page.waitForTimeout(800);
  ok('existing routes are intact', await page.locator('body').isVisible() && !page.url().includes('/center'));
  ok('zero page errors through the journey', errs.length === 0, errs[0] ?? '');
  await ctx0.close();
}

// ── BROWSER — the stage premiere ──────────────────────────────
// the freshest unseen unveiling waits under its cloth on the
// Main Stage; approach lifts it; it flies to its marker.
console.log('\n═══ THE STAGE PREMIERE (browser) ═══');
{
  const ctxP = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctxP.newPage();
  wire(page);
  await page.addInitScript(seedJS(SEED));
  await page.goto(`${BASE}/center`);
  await page.waitForFunction('!!window.__plaza', undefined, { timeout: 20000 });
  await page.waitForTimeout(1200);

  type Premiere = { slug: string | null; phase: string; bill: number };
  const prem = () => page.evaluate('window.__plaza.premiere()') as Promise<Premiere>;
  const p0 = await prem();
  ok('the newest unveiling waits veiled on the stage', p0.slug === 'plaza-01' && p0.phase === 'queued', JSON.stringify(p0));
  ok('the bill holds the fresh three', p0.bill === 3, `${p0.bill}`);
  await page.screenshot({ path: `${SHOTS}/premiere-veiled.png` });

  // walk up — the cloth lifts on its own
  await page.evaluate('window.__plaza.teleport(0, 8.5, 0)');
  await page.waitForFunction('window.__plaza.premiere().phase !== "queued"', undefined, { timeout: 8000 });
  ok('approaching the stage starts the lift', true);
  await page.waitForFunction('window.__plaza.premiere().phase === "revealed" || window.__plaza.premiere().phase === "departing"', undefined, { timeout: 8000 });
  ok('the cloth comes all the way off', true);
  ok('the reveal names the work', await page.locator('.plaza-premiere.on').isVisible());
  await page.screenshot({ path: `${SHOTS}/premiere-revealed.png` });

  // it flies to its marker; the next of the hour takes the stage
  await page.waitForFunction('window.__plaza.premiere().slug !== "plaza-01"', undefined, { timeout: 12000 });
  const p1 = await prem();
  ok('the next unveiling takes the stage', p1.slug === 'plaza-02', JSON.stringify(p1));
  const seen = await page.evaluate('JSON.parse(localStorage.getItem("someday.plaza.premiered") ?? "[]")') as string[];
  ok('a watched premiere is remembered', seen.includes('plaza-01'), JSON.stringify(seen));

  // let the rest of the bill play out, then reload — seen stays seen
  await page.waitForFunction('window.__plaza.premiere().slug === null', undefined, { timeout: 30000 });
  await page.reload();
  await page.waitForFunction('!!window.__plaza', undefined, { timeout: 20000 });
  await page.waitForTimeout(1000);
  const p2 = await prem();
  ok('the stage rests once the hour is over', p2.slug === null && p2.bill === 0, JSON.stringify(p2));
  ok('zero page errors through the premiere', errs.length === 0, errs[0] ?? '');
  await ctxP.close();
}

// ── BROWSER — reduced motion ──────────────────────────────────
console.log('\n═══ REDUCED MOTION ═══');
{
  const ctxR = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  const page = await ctxR.newPage();
  wire(page);
  await page.addInitScript(seedJS(SEED));
  await page.goto(`${BASE}/center`);
  await page.waitForFunction('!!window.__plaza', undefined, { timeout: 20000 });
  await page.waitForTimeout(900);
  ok('the view honors prefers-reduced-motion', await page.evaluate('window.__plaza.reduced()'));
  await page.evaluate('window.__plaza.teleport(0, 30, 0)');
  const g = page.evaluate('window.__plaza.glideTo(0, -20, 0)');
  const posImmediately = await page.evaluate('window.__plaza.pos()') as number[];
  await g;
  ok('a reduced-motion glide is a cut, not a ride', Math.abs(posImmediately[2] + 20) < 0.4, `${posImmediately}`);
  const spot = (await page.evaluate('window.__plaza.spots()') as PlazaSpot[])[0]!;
  await page.evaluate(`window.__plaza.teleport(${spot.x * 0.8}, ${spot.z * 0.8}, 0)`);
  await page.waitForTimeout(700);
  ok('the approach read still works under reduced motion', (await page.evaluate('window.__plaza.revealed()')) === spot.slug);
  ok('zero errors under reduced motion', errs.length === 0, errs[0] ?? '');
  await ctxR.close();
}

// ── BROWSER — perf, 50 placed creations. The GL backend is
//    reported, never assumed: hardware ANGLE and a forced
//    SwiftShader pass are measured and labeled separately. ──────
console.log('\n═══ PERF — 50 creations ═══');
{
  const many: SnapshotMeta[] = [...SEED];
  for (let i = 20; i < 58; i++) {
    const fresh = i % 3 === 0;
    many.push(meta(i, {
      title: `hall ${i}`, district: ['worlds', 'spaces', 'machines', 'objects'][i % 4],
      createdAt: fresh ? NOW - i * 30_000 : NOW - (2 + i) * DAY,
    }));
  }
  const perfRun = async (launchArgs: string[], tag: string) => {
    const b = await chromium.launch({ headless: true, args: launchArgs, ...(existsSync(chromePath) ? { executablePath: chromePath } : {}) });
    const ctxP = await b.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctxP.newPage();
    wire(page);
    await page.addInitScript(seedJS(many));
    await page.goto(`${BASE}/center`);
    await page.waitForFunction('!!window.__plaza', undefined, { timeout: 20000 });
    await page.waitForTimeout(2500);
    const n = (await page.evaluate('window.__plaza.spots()') as unknown[]).length;
    await page.keyboard.down('w');
    await page.waitForTimeout(2400);
    await page.keyboard.up('w');
    await page.waitForTimeout(1400);
    const st = await page.evaluate('window.__plaza.stats()') as { fps: number; calls: number; tris: number; gl: string };
    console.log(`  · ${tag}: ${st.fps.toFixed(0)} fps · ${st.calls} draw calls · ${st.tris} tris — ${st.gl}`);
    if (tag === 'hardware') {
      await page.screenshot({ path: `${SHOTS}/perf-50.png` });
      const an = await page.evaluate('window.__plaza.anchor("district:worlds")');
      if (an) { await page.evaluate(`window.__plaza.teleport(${an.x}, ${an.z}, ${an.yaw})`); await page.waitForTimeout(800); }
      await page.screenshot({ path: `${SHOTS}/district-rim.png` });
    }
    await b.close();
    return { n, st };
  };
  const hw = await perfRun(['--enable-unsafe-swiftshader'], 'hardware');
  ok('50 creations stand in the Center', hw.n === 50, `${hw.n}`);
  ok('the Center renders 50 creations lean', hw.st.calls > 0 && hw.st.calls < 400, `${hw.st.calls} calls`);
  ok('it runs at full rate on hardware GL', hw.st.fps > 30, `${hw.st.fps.toFixed(0)} fps (${hw.st.gl})`);
  const sw = await perfRun(['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], 'SwiftShader');
  ok('SwiftShader labels itself honestly', /swiftshader/i.test(sw.st.gl), sw.st.gl);
  ok('it stays interactive under software GL', sw.st.fps > 5, `${sw.st.fps.toFixed(0)} fps (${sw.st.gl})`);
  ok('zero errors with 50 placed', errs.length === 0, errs[0] ?? '');
}

await browser.close();

console.log('\n──────────────────────────────────────────');
if (fails.length || errs.length) {
  for (const f of fails) console.log('FAIL: ' + f);
  for (const e of errs.slice(0, 6)) console.log('ERR: ' + JSON.stringify(e));
  console.log(`${fails.length} failure(s), ${errs.length} page error(s)`);
  process.exit(1);
}
console.log('plaza-check: all green');
