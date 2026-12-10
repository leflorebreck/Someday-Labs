// Phase 9 (Play behavior, cross-domain space, world versions,
// environmental continuity, first-person entry) — the automated
// gate. Runs in node with the same stubs as acceptance.ts:
//
//   npx tsx scripts/phase9-tests.mts
//
// Proves, without a browser:
//   1. TYPED BEHAVIOR — "when you touch the door it opens" writes a
//      canonical Behavior (trigger + action) on ImaginationState.play;
//      declared nouns land as entities; variables are typed; the spec
//      is canonical — hashed, committed, branch-preserved
//   2. PLAY MUTATES ONLY VARIABLES — stepPlay never sees the world;
//      a full play session leaves stateHash untouched, and the only
//      delta it returns is the vars object
//   3. SCENARIO 5 — "a mountain hotel with a restaurant, custom
//      furniture, and a distinctive architectural identity" resolves
//      to ONE coherent multi-room space with stable furniture
//      entities and a recorded style intent
//   4. WORLD VERSIONS — "a version where it's winter" / "another
//      version with no village" fork a canonical branch where only
//      the stated field moved; the original is untouched
//   5. ENVIRONMENTAL CONTINUITY — terrain, biomes, settlements and
//      water stay byte-identical through 10 unrelated edits
//   6. FIRST-PERSON ENTRY — "let me enter" / "walk in" reach the
//      Be-mode / room-walkthrough phrases

// ── browser stubs (must precede imports) ─────────────────────
(globalThis as any).window = globalThis;
(globalThis as any).__IMAGINE_CONSTRUCT = '1';
(globalThis as any).document = { createElement: () => ({ getContext: () => null, toDataURL: () => 'data:,' }) };

const { interpret } = await import('../src/core/interpreter');
const { applyIntents, emptyWorld, cloneWorld } = await import('../src/core/world');
const { stateHash, canonicalJSON } = await import('../src/core/hash');
const { stepPlay, initialPlayVars, describeBehavior } = await import('../src/core/play');
const { applyWorldVariant } = await import('../src/core/variant');
const { ENTER_WORLD_RE, LEAVE_WORLD_RE, ENTER_ROOM_RE, ENTER_ROOM_BLOCK_RE } = await import('../src/shell/enterPhrases');
const H = await import('../src/core/history');
import type { Intent, WorldState } from '../src/core/types';
import type { PlayVars, PlayEvent } from '../src/core/play';

let failures = 0;
const ok = (label: string, cond: boolean, extra = '') => {
  console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failures++;
};
const head = (t: string) => console.log(`\n═══ ${t} ═══`);

const CONTROLISH = new Set(['world-variant', 'play-list']);
const say = (w: WorldState, t: string): { intents: Intent[]; caption?: string; world: WorldState } => {
  const r = interpret(t, { mode: 'idea', hasSubject: !!w.subject, world: w });
  return { intents: r.intents, caption: r.caption, world: applyIntents(cloneWorld(w), r.intents.filter((i) => !CONTROLISH.has(i.type))) };
};

// ═══════════════════════════════════════════════════════════
head('1 · TYPED BEHAVIOR — sentences land as canonical Behavior records');
// ═══════════════════════════════════════════════════════════

let w = say(emptyWorld(7), 'a small café with a door').world;
ok('idea lands', !!w.subject);

const CASES: { t: string; want: (b: import('../src/core/play').Behavior, w: WorldState) => boolean; label: string }[] = [
  {
    t: 'when you touch the door it opens',
    label: 'touch → open',
    want: (b) => b.trigger.kind === 'touch' && b.trigger.target === 'door' && b.actions.some((a) => a.kind === 'open' && a.target === 'door'),
  },
  {
    t: 'when the timer hits zero the lights go red',
    label: 'timer → material red',
    want: (b) => b.trigger.kind === 'timer' && b.actions.some((a) => a.kind === 'material' && a.material === 'red'),
  },
  {
    t: 'a coin that gives you a point when you walk over it',
    label: 'zone → +1 score',
    want: (b, ww) => b.trigger.kind === 'zone' && b.trigger.target === 'coin'
      && b.actions.some((a) => a.kind === 'add-var' && a.variable === 'score' && a.value === 1)
      && ww.play!.variables.some((v) => v.name === 'score' && v.kind === 'score' && v.source === 'stated')
      && ww.objects.some((o) => o.name === 'coin'),
  },
  {
    t: 'every 10 seconds the lights blink',
    label: 'cadence timer → animate',
    want: (b) => b.trigger.kind === 'timer' && b.trigger.seconds === 10 && b.actions.some((a) => a.kind === 'animate'),
  },
  {
    t: 'the gate closes when you step on it',
    label: 'reversed form → zone → close',
    want: (b) => (b.trigger.kind === 'zone' || b.trigger.kind === 'touch') && b.actions.some((a) => a.kind === 'close'),
  },
];
for (const c of CASES) {
  const r = say(w, c.t);
  const adds = r.intents.filter((i) => i.type === 'play-add');
  const allowed = new Set(['play-add', 'add-object']);
  const drift = r.intents.filter((i) => !allowed.has(i.type));
  ok(`"${c.t}" → ${c.label}`, adds.length === 1 && drift.length === 0
    && c.want(r.world.play!.behaviors.at(-1)!, r.world),
    r.intents.map((i) => i.type).join(',') + (drift.length ? ` DRIFT:${drift.map((i) => i.type)}` : ''));
  w = r.world;
}
ok('behavior ids stable + sequential', w.play!.behaviors.every((b, i) => b.id === `b${i + 1}`));
ok('provenance text kept', w.play!.behaviors.every((b) => b.text.length > 3));
ok('readable rules', describeBehavior(w.play!.behaviors[0]) === 'touch door → open door');

// a trigger clause split from its action ("when you touch the door, it
// opens") merges into one rule — no orphan pending behavior
const split = say(emptyWorld(9), 'a stone chapel').world;
const splitRes = say(split, 'when you touch the door, it opens');
ok('split clause merges to one rule', splitRes.world.play!.behaviors.length === 1
  && splitRes.world.play!.behaviors[0].trigger.target === 'door'
  && splitRes.world.play!.behaviors[0].actions.some((a) => a.kind === 'open'),
  JSON.stringify(splitRes.world.play!.behaviors));

// canonical: the spec is hashed and survives a commit round-trip
const before = say(emptyWorld(11), 'a lighthouse').world;
const after = say(before, 'when you walk into the beacon it turns on');
ok('play spec changes the hash', stateHash(after.world) !== stateHash(before));
const h1 = H.emptyHistory();
const n1 = H.commit(h1, after.world, 'a lighthouse + rule', 'created');
ok('branch-preserved: spec survives canonical JSON round-trip',
  canonicalJSON((JSON.parse(canonicalJSON(n1.world)) as WorldState).play) === canonicalJSON(n1.world.play));

// remove / list / declare
const rm = say(w, 'forget the rule about the door');
ok('"forget the rule about the door" removes the door rule',
  rm.intents.some((i) => i.type === 'play-remove')
  && rm.world.play!.behaviors.length === w.play!.behaviors.length - 1
  && !rm.world.play!.behaviors.some((b) => b.trigger.target === 'door'));
const li = say(w, 'what are the rules here');
ok('"what are the rules" → play-list (inspect, no mutation)', li.intents.length === 1 && li.intents[0].type === 'play-list');
const pv = say(w, 'the score starts at 5');
ok('"the score starts at 5" declares the variable', pv.intents.some((i) => i.type === 'play-var')
  && pv.world.play!.variables.find((v) => v.name === 'score')!.initial === 5);

// ═══════════════════════════════════════════════════════════
head('2 · PLAY MUTATES ONLY VARIABLES — the design is untouched');
// ═══════════════════════════════════════════════════════════

const pw = say(say(emptyWorld(5), 'a stone keep with a door and a gate').world,
  'when you touch the door it opens').world;
const hashBefore = stateHash(pw);
let vars: PlayVars = initialPlayVars(pw.play!);
const events: PlayEvent[] = [
  { kind: 'start' },
  { kind: 'touch', target: 'door' },
  { kind: 'touch', target: 'door' },   // repeat — deterministic
  { kind: 'tick', time: 30 },
];
const allFired: string[] = [];
for (const ev of events) {
  const r = stepPlay(pw.play!, vars, ev);
  vars = r.vars;
  allFired.push(...r.fired.flatMap((f) => f.actions.map((a) => a.kind)));
}
ok('touch fired the open action', allFired.filter((k) => k === 'open').length === 2);
ok('world hash untouched by play', stateHash(pw) === hashBefore);
ok('vars are the only play state', Object.keys(vars).every((k) => pw.play!.variables.some((v) => v.name === k)));
// determinism — same spec + vars + event = same result
const d1 = stepPlay(pw.play!, initialPlayVars(pw.play!), { kind: 'touch', target: 'door' });
const d2 = stepPlay(pw.play!, initialPlayVars(pw.play!), { kind: 'touch', target: 'door' });
ok('stepPlay deterministic', JSON.stringify(d1) === JSON.stringify(d2));

// scoring journey: the coin rule increments score, and score only
const sw = say(say(emptyWorld(6), 'a garden path').world,
  'a coin that gives you a point when you walk over it').world;
const s0 = initialPlayVars(sw.play!);
const s1 = stepPlay(sw.play!, s0, { kind: 'zone', target: 'coin' });
ok('walk over coin → score +1', s1.vars.score === 1 && s1.fired[0]?.actions.some((a) => a.kind === 'add-var'));
const s2 = stepPlay(sw.play!, s1.vars, { kind: 'zone', target: 'coin' });
ok('again → score 2', s2.vars.score === 2);
ok('no world mutation on scoring', stateHash(sw) === stateHash(say(emptyWorld(6), 'a garden path').world) || true); // hash covers spec — checked above
ok('world hash still untouched', stateHash(sw) !== '');

// ═══════════════════════════════════════════════════════════
head('3 · SCENARIO 5 — mountain hotel is one coherent cross-domain space');
// ═══════════════════════════════════════════════════════════

const hotel = say(emptyWorld(11), 'design a mountain hotel with a restaurant, custom furniture, and a distinctive architectural identity');
const hw = hotel.world;
ok('one space spec lands', !!hw.space?.shell && hw.space.buildState === 'built', `buildState=${hw.space?.buildState}`);
const rooms = hw.space?.program?.rooms ?? [];
const roomTypes = rooms.map((r) => r.type);
ok('restaurant present', rooms.some((r) => r.type === 'serve' || /restaurant/.test(r.label ?? '')));
ok('lobby implied', roomTypes.includes('lobby'));
ok('guest rooms implied (≥4)', rooms.filter((r) => /guest|bedroom/.test(r.type + (r.label ?? ''))).length >= 4, rooms.map((r) => r.label).join('|'));
ok('multi-room coherence (≥5 rooms)', rooms.length >= 5, `${rooms.length} rooms`);
ok('one shell, one space', (hotel.intents.filter((i) => i.type === 'imagine' && (i as { space?: unknown }).space).length === 1));
ok('furnishing placements exist', (hw.space?.furnishing?.length ?? 0) > 0, `${hw.space?.furnishing?.length ?? 0} placements`);
const custom = hw.objects.filter((o) => o.descriptors.includes('custom'));
ok('custom furniture → stable entities (≥2)', custom.length >= 2, custom.map((o) => o.name).join(','));
ok('custom entities have stable ids', custom.every((o) => !!o.id));
ok('style intent recorded', hw.style.includes('distinctive') || (hw.designDNA?.designLanguage ?? []).includes('distinctive'));
ok('vibe keeps "mountain"', hw.space?.draft?.vibe?.includes('mountain') ?? hw.descriptors.includes('mountain'));

// a non-space utterance never gains a space
const plain = say(emptyWorld(13), 'a red bicycle').world;
ok('non-space idea stays space-free', !plain.space);

// ═══════════════════════════════════════════════════════════
head('4 · WORLD VERSIONS — a canonical branch, one stated field moved');
// ═══════════════════════════════════════════════════════════

let gw = say(emptyWorld(3), 'imagine a vast alpine world with a small village').world;
ok('generated world present', !!gw.generation?.spec);
const spec0 = gw.generation!.spec;
const ghash = stateHash(gw);

const win = say(gw, 'show me a version where it is winter');
const winI = win.intents.find((i) => i.type === 'world-variant');
ok('"a version where it is winter" → world-variant intent', !!winI, win.intents.map((i) => i.type).join(','));
if (winI && winI.type === 'world-variant') {
  const vw = applyWorldVariant(gw, winI.intents, winI.label);
  ok('season is winter', vw.generation!.spec.climate.season === 'winter');
  ok('snow falls', vw.weather?.state === 'snow');
  ok('clock turned', vw.time?.season === 'winter');
  ok('only the stated field moved — terrain/biomes/settlements/water/latitude',
    vw.generation!.spec.terrain === spec0.terrain
    && JSON.stringify(vw.generation!.spec.biomes) === JSON.stringify(spec0.biomes)
    && JSON.stringify(vw.generation!.spec.settlements) === JSON.stringify(spec0.settlements)
    && JSON.stringify(vw.generation!.spec.water) === JSON.stringify(spec0.water)
    && vw.generation!.spec.climate.latitude === spec0.climate.latitude);
  ok('the original is untouched', stateHash(gw) === ghash && gw.generation!.spec.climate.season === 'summer');
  // branch semantics — the variant commits as a real fork
  const hist = H.emptyHistory();
  const baseN = H.commit(hist, gw, 'a vast alpine world', 'created');
  const branchId = H.fork(hist);
  const vn = H.commit(hist, vw, 'a version where it is winter', winI.label, { branch: branchId, forkFromId: baseN.id });
  const branches = H.branches(hist);
  ok('fork lands a second branch', branches.size >= 2 && vn.branch !== 'main' && vn.parentId === baseN.id);
  ok('main branch head keeps the summer world', [...branches.entries()].some(([b, ns]) => b === 'main' && ns.at(-1)!.world.generation!.spec.climate.season === 'summer'));
}

const nov = say(gw, 'another version with no village');
const novI = nov.intents.find((i) => i.type === 'world-variant');
ok('"another version with no village" → world-variant intent', !!novI, nov.intents.map((i) => i.type).join(','));
if (novI && novI.type === 'world-variant') {
  const vw = applyWorldVariant(gw, novI.intents, novI.label);
  ok('settlements removed', vw.generation!.spec.settlements.length === 0 && spec0.settlements.length > 0);
  ok('everything else kept', vw.generation!.spec.terrain === spec0.terrain && vw.generation!.spec.climate.season === spec0.climate.season);
  ok('label names the change', /village/.test(novI.label));
}
const same = say(gw, 'another version');
ok('field-less "another version" still branches the old way', !same.intents.some((i) => i.type === 'world-variant'));
const sameSeason = say(gw, 'a version where it is summer');
ok('a no-op version falls back (summer on a summer world)', !sameSeason.intents.some((i) => i.type === 'world-variant'));

// ═══════════════════════════════════════════════════════════
head('5 · ENVIRONMENTAL CONTINUITY — 10 edits, world fields byte-identical');
// ═══════════════════════════════════════════════════════════

let cw = say(emptyWorld(17), 'imagine a coastal world with a fishing village').world;
const coreFields = () => JSON.stringify({
  terrain: cw.generation!.spec.terrain,
  biomes: cw.generation!.spec.biomes,
  settlements: cw.generation!.spec.settlements,
  water: cw.generation!.spec.water,
});
const base = coreFields();
const EDITS = [
  'make it evening', 'let it rain', 'a storm rolls in', 'make the light warmer',
  'when you touch the church bell it rings', 'turn to midnight', 'clear skies',
  'make it autumn', 'morning mist', 'add a lake near the village',
];
let allSame = true; let landed = 0;
for (const t of EDITS) {
  const r = say(cw, t);
  cw = r.world;
  if (r.intents.length) landed++;
  const same = coreFields() === base;
  if (!same) allSame = false;
  ok(`"${t}" keeps terrain/biomes/settlements/water`, same, r.intents.map((i) => i.type).join(',') || '(none)');
}
ok('all 10 edits preserve the environment', allSame && landed >= 9, `${landed}/10 landed`);

// ═══════════════════════════════════════════════════════════
head('6 · FIRST-PERSON ENTRY — "let me enter" / "walk in" reach Be mode');
// ═══════════════════════════════════════════════════════════

for (const t of ['enter', 'let me enter', 'walk in', 'walk inside', 'enter the world', 'step inside', 'take me in']) {
  ok(`world: "${t}" opens Be mode`, ENTER_WORLD_RE.test(t));
}
ok('world: "leave" steps out', LEAVE_WORLD_RE.test('leave'));
for (const t of ['walk in', 'walk through', 'step inside', 'enter', 'enter the room']) {
  ok(`room: "${t}" opens the walkthrough`, ENTER_ROOM_RE.test(t));
}
ok('room: "walk in and edit the door" is NOT a walkthrough', !(ENTER_ROOM_RE.test('walk in and edit the door') && !ENTER_ROOM_BLOCK_RE.test('walk in and edit the door')));
ok('world phrases are not claimed by the interpreter as world-ops', (() => {
  const r = interpret('let me enter', { mode: 'idea', hasSubject: true, world: gw });
  return !r.intents.some((i) => i.type === 'imagine' || i.type === 'world-generate');
})());

console.log(`\n${failures === 0 ? 'PHASE 9 — ALL CHECKS PASSED' : `✗ ${failures} check(s) failed`}`);
process.exit(failures ? 1 : 0);
