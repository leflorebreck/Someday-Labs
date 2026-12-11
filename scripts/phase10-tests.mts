// Phase 10 (Together, live) — the automated gate.
//   npx tsx scripts/phase10-tests.mts
//
// Two REAL ImagineEngines in one node process, talking over a mock
// BroadcastChannel with a manual delivery pump — delivery order and
// timing are the test's to control, so "concurrent" means ops made
// with zero in-flight delivery, then released in one burst.
//
// Proves, without a browser:
//   1. JOIN — a second client lands inside the sharer's idea:
//      same canonical world hash after sync
//   2. CONVERGENCE — 100 concurrent edits (50 per client, zero
//      delivery until all are made) fold to ONE state hash, one
//      canonical JSON, a 100-op log on both sides, zero lost edits
//   3. ORDER IS LOGICAL — out-of-order arrivals rebase mid-log and
//      still converge; the same-field conflict resolves last-
//      writer-wins deterministically on both sides
//   4. DEDUPE — re-delivered ops never double-land
//   5. AUTHORSHIP — every op carries its author; the canonical
//      participant roster on both peers names both people
//   6. LOCKS — a peer's claim rejects a touching edit honestly,
//      before it lands; the refusal keeps the fold identical
//   7. CATCH-UP — dropped ops are healed by a sync tail replay:
//      prefix match → fold the missing tail → verify the hash —
//      NOT a snapshot adoption
//
// The mock channel also JSON-round-trips every message — anything
// the real BroadcastChannel couldn't carry fails here.

// ── browser stubs (must precede imports) ─────────────────────
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
// per-tab storage — the peer id lives here so a reload keeps it.
// Swapped out per "tab" in this single process.
let sess = new Map<string, string>();
(globalThis as any).sessionStorage = {
  getItem: (k: string) => sess.get(k) ?? null,
  setItem: (k: string, v: string) => void sess.set(k, v),
  removeItem: (k: string) => void sess.delete(k),
};
const fakeCtx = new Proxy({}, {
  get: (_t, prop) => {
    if (prop === 'createLinearGradient' || prop === 'createRadialGradient')
      return () => ({ addColorStop: () => {} });
    if (prop === 'getImageData') return () => ({ data: new Uint8ClampedArray(16) });
    return () => {};
  },
});
(globalThis as any).document = {
  createElement: () => ({
    width: 0, height: 0,
    getContext: () => fakeCtx,
    toDataURL: () => 'data:image/jpeg;base64,stub',
  }),
};
(globalThis as any).window = globalThis;
globalThis.fetch = async () => new Response('{}', { status: 403, headers: { 'content-type': 'application/json' } });
// Phase 12 — this suite exercises an APPROVED shared world (the
// founder flag); the gate blocked-by-default is asserted in
// scripts/phase12-tests.mts.
(globalThis as any).__IMAGINE_SHARED_WORLD = true;

// ── the mock wire: BroadcastChannel with a manual pump ───────
interface WireMsg { to: MockBC; data: unknown }
const wires = new Map<string, Set<MockBC>>();
const allChans: MockBC[] = [];
const queue: WireMsg[] = [];
const delivered: WireMsg[] = [];
const held = new Set<MockBC>();
const clone = (d: unknown) => JSON.parse(JSON.stringify(d));

class MockBC {
  name: string;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  closed = false;
  constructor(name: string) {
    this.name = name;
    if (!wires.has(name)) wires.set(name, new Set());
    wires.get(name)!.add(this);
    allChans.push(this);
  }
  postMessage(d: unknown) {
    // the real channel structured-clones — do the same so a
    // non-serializable payload fails here, not in a browser
    const c = clone(d);
    for (const t of wires.get(this.name) ?? [])
      if (t !== this && !t.closed) queue.push({ to: t, data: c });
  }
  close() { this.closed = true; wires.get(this.name)?.delete(this); }
}
(globalThis as any).BroadcastChannel = MockBC;

const pump = () => {
  for (let guard = 0; guard < 20000; guard++) {
    const i = queue.findIndex((m) => !held.has(m.to));
    if (i < 0) return;
    const m = queue.splice(i, 1)[0];
    delivered.push(m);
    m.to.onmessage?.({ data: m.data });
  }
  throw new Error('pump: delivery did not quiesce');
};
const dropHeld = () => {
  for (let i = queue.length - 1; i >= 0; i--) if (held.has(queue[i].to)) queue.splice(i, 1);
};
const redeliver = (n: number) => { for (const m of delivered.slice(-n)) queue.push(m); };

const { ImagineEngine } = await import('../src/state/engine');
const { stateHash, canonicalJSON } = await import('../src/core/hash');
import type { Intent } from '../src/core/types';
import type { Snapshot } from '../src/state/engine';

let failures = 0;
const ok = (label: string, cond: boolean, extra = '') => {
  console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failures++;
};
const head = (t: string) => console.log(`\n═══ ${t} ═══`);
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => boolean, ms = 4000) => {
  const t0 = Date.now();
  while (!f() && Date.now() - t0 < ms) await tick(20);
  return f();
};

type Eng = InstanceType<typeof ImagineEngine>;
const watch = (e: Eng) => {
  let s!: Snapshot;
  e.subscribe((x) => { s = x; });
  return () => s;
};

const addObj = (name: string, descriptors: string[] = []): Intent =>
  ({ type: 'add-object', object: { name, kind: 'object', descriptors } } as Intent);

// ═══════════════════════════════════════════════════════════
head('1 · JOIN — the second client lands inside the idea');
// ═══════════════════════════════════════════════════════════

sess = new Map();                                 // tab A
store.set('imagine.identity', JSON.stringify({ name: 'Ada' }));
const A = new ImagineEngine();
const getA = watch(A);
A.gesture([{ type: 'imagine', subject: 'a small café', kind: 'place' } as Intent], 'a small café');
A.shareSpace();
const space = getA().spaceId!;
ok('space created', !!space, space);

sess = new Map();                                 // tab B — a different window
store.set('imagine.identity', JSON.stringify({ name: 'Bex' }));
const B = new ImagineEngine();
const getB = watch(B);
B.joinSpace(space);
pump();
await tick();

ok('B adopted A\'s world', stateHash(getA().world) === stateHash(getB().world));
ok('B sees the café', getB().world.subject === 'a small café');
ok('presence flows', getA().presence.some((p) => p.peer.name === 'Bex'), getA().presence.map((p) => p.peer.name).join(','));
ok('distinct identities', getA().me.id !== getB().me.id, `${getA().me.id} vs ${getB().me.id}`);

// ═══════════════════════════════════════════════════════════
head('2 · CONVERGENCE — 100 concurrent edits, one hash');
// ═══════════════════════════════════════════════════════════

// every op is made with ZERO in-flight delivery — the burst
// arrives after all 100 exist, in each sender's own order.
// A stamps 55, B stamps 45 — Lamport seqs keep A's later missed
// ops a strict tail for the catch-up test below.
const TIMES = ['dawn', 'morning', 'midday', 'afternoon', 'golden-hour', 'dusk', 'evening', 'night'] as const;
for (let i = 0; i < 50; i++)
  A.gesture([addObj(`stool-${i}`, ['oak'])], `add stool ${i}`);
for (let i = 0; i < 5; i++)
  A.gesture([{ type: 'set-time', timeOfDay: TIMES[i] } as Intent], `set time ${TIMES[i]}`);   // same-field conflict vs B's time ops
for (let i = 0; i < 30; i++)
  B.gesture([addObj(`plant-${i}`, ['fern'])], `add plant ${i}`);
for (let i = 0; i < 10; i++)
  B.gesture([{ type: 'set-time', timeOfDay: TIMES[(i + 3) % 8] } as Intent], `set time ${TIMES[(i + 3) % 8]}`);
for (let i = 0; i < 3; i++)
  B.gesture([{ type: 'set-lighting', lighting: `glow-${i}` } as Intent], `light ${i}`);
B.gesture([{ type: 'remove-object', match: 'plant-3' } as Intent], 'remove plant-3');       // dependent op: removes a plant this same client minted mid-storm
B.gesture([{ type: 'set-location', location: 'rooftop' } as Intent], 'move to rooftop');

ok('nothing delivered yet', delivered.filter((m) => (m.data as { type?: string }).type === 'op').length === 0);
pump();
await tick(50);

const stA = A.collabStats(), stB = B.collabStats();
ok('A folded all 100 ops', stA.ops === 100, `ops=${stA.ops}`);
ok('B folded all 100 ops', stB.ops === 100, `ops=${stB.ops}`);
ok('ONE canonical hash', stateHash(getA().world) === stateHash(getB().world), `${stateHash(getA().world)} vs ${stateHash(getB().world)}`);
ok('canonical JSON identical', canonicalJSON(getA().world) === canonicalJSON(getB().world));

// zero lost edits — every effect is present on BOTH sides
const an = new Set(getA().world.objects.map((o) => o.name));
const bn = new Set(getB().world.objects.map((o) => o.name));
const missingA = [...Array(50)].map((_, i) => `stool-${i}`).filter((n) => !an.has(n))
  .concat([...Array(30)].map((_, i) => `plant-${i}`).filter((n) => n !== 'plant-3' && !an.has(n)));
const missingB = [...Array(50)].map((_, i) => `stool-${i}`).filter((n) => !bn.has(n))
  .concat([...Array(30)].map((_, i) => `plant-${i}`).filter((n) => n !== 'plant-3' && !bn.has(n)));
ok('A lost no edits (79 entities + subject)', missingA.length === 0, missingA.slice(0, 5).join(','));
ok('B lost no edits', missingB.length === 0, missingB.slice(0, 5).join(','));
ok('the dependent remove landed on both', !an.has('plant-3') && !bn.has('plant-3'));
ok('last-writer-wins resolved identically',
  getA().world.environment.timeOfDay === getB().world.environment.timeOfDay,
  `timeOfDay=${getA().world.environment.timeOfDay}`);

// ═══════════════════════════════════════════════════════════
head('3 · DEDUPE — replays never double-land');
// ═══════════════════════════════════════════════════════════

redeliver(20);
pump();
await tick(30);
ok('replays ignored — still 100 ops each', A.collabStats().ops === 100 && B.collabStats().ops === 100);
ok('hash still one', stateHash(getA().world) === stateHash(getB().world));
ok('no phantom entities', an.size === getA().world.objects.length && an.size === getB().world.objects.length);

// ═══════════════════════════════════════════════════════════
head('4 · AUTHORSHIP — every edit carries who made it');
// ═══════════════════════════════════════════════════════════

const partA = getA().world.participants, partB = getB().world.participants;
ok('A\'s world names both authors', partA.some((p) => p.id === getA().me.id) && partA.some((p) => p.id === getB().me.id && p.name === 'Bex'),
  partA.map((p) => `${p.name}:${p.role}`).join(' | '));
ok('B\'s world names both authors identically',
  JSON.stringify(partA.map((p) => p.id).sort()) === JSON.stringify(partB.map((p) => p.id).sort()));

// ═══════════════════════════════════════════════════════════
head('5 · LOCKS — a claim refuses a touching edit honestly');
// ═══════════════════════════════════════════════════════════

A.lockTargets(['lighting']);
pump();
await tick();
ok('B sees A\'s lock', getB().locks.some((l) => l.target === 'lighting' && l.owner === 'Ada' && !l.mine),
  getB().locks.map((l) => `${l.target}@${l.owner}`).join(','));

B.gesture([{ type: 'set-lighting', lighting: 'cold neon' } as Intent], 'neon');
pump();
await tick();
ok('locked edit rejected before landing', getB().rejected.some((r) => /editing that/.test(r.reason)),
  getB().rejected.map((r) => r.reason).join('|') || getB().hint || '(none)');
ok('no op published for the refused edit', A.collabStats().ops === 100 && B.collabStats().ops === 100);
ok('fold stayed identical', stateHash(getA().world) === stateHash(getB().world));

B.gesture([addObj('lamp-post', ['iron'])], 'add a lamp');   // a different facet still lands
pump(); await tick();
ok('unlocked edit still lands', A.collabStats().ops === 101 && B.collabStats().ops === 101
  && stateHash(getA().world) === stateHash(getB().world));

A.unlockTargets(['lighting']);
pump(); await tick();
B.gesture([{ type: 'set-lighting', lighting: 'warm evening' } as Intent], 'warm it');
pump(); await tick();
ok('released lock lets the edit through', A.collabStats().ops === 102 && getB().world.lighting?.includes('warm evening')
  && stateHash(getA().world) === stateHash(getB().world));

// ═══════════════════════════════════════════════════════════
head('6 · CATCH-UP — dropped ops heal by tail replay, not snapshot');
// ═══════════════════════════════════════════════════════════

const bChan = allChans.filter((c) => c.name === `imagine.space.${space}`)[1];
ok('found B\'s channel', !!bChan);
held.add(bChan);
for (let i = 0; i < 5; i++)
  A.gesture([addObj(`vase-${i}`, ['ceramic'])], `add vase ${i}`);
dropHeld();                        // the wire loses B's copies
held.delete(bChan);
pump(); await tick();
ok('B is behind (102 vs 107)', B.collabStats().ops === 102 && A.collabStats().ops === 107,
  `A=${A.collabStats().ops} B=${B.collabStats().ops}`);

const foldedBefore = B.collabStats().folded;
B.requestSync();
pump(); await tick(50);
ok('tail replay caught B up', B.collabStats().ops === 107, `ops=${B.collabStats().ops}`);
ok('replay, not snapshot — folded region unchanged', B.collabStats().folded === foldedBefore,
  `folded=${B.collabStats().folded} (was ${foldedBefore})`);
ok('verified hash matches A', stateHash(getA().world) === stateHash(getB().world));
ok('vases landed on B', getB().world.objects.some((o) => o.name === 'vase-4'));

// ═══════════════════════════════════════════════════════════
head('7 · UTTERANCE LANE — spoken edits ship resolved intents');
// ═══════════════════════════════════════════════════════════

A.type('add a lamp');
B.type('make it evening');
await until(() => queue.filter((m) => (m.data as { type?: string }).type === 'op').length >= 2, 5000);
pump(); await tick(80); pump();
ok('both utterances became ops', A.collabStats().ops === B.collabStats().ops && A.collabStats().ops === 109,
  `ops=${A.collabStats().ops}`);
ok('utterance fold converged', stateHash(getA().world) === stateHash(getB().world));
ok('B sees the lamp', getB().world.objects.some((o) => /lamp/.test(o.name)));

// ═══════════════════════════════════════════════════════════
head('8 · REJOIN — a reloaded client keeps its identity and tail');
// ═══════════════════════════════════════════════════════════

const bSess = sess;                 // B's tab storage — survives "reload"
const bPeerId = getB().me.id;
B.dispose();
await until(() => true, 20);

sess = bSess;                       // same tab → same peer id
store.set('imagine.identity', JSON.stringify({ name: 'Bex' }));
const B2 = new ImagineEngine();
const getB2 = watch(B2);
B2.joinSpace(space);
pump(); await tick(80); pump();

ok('same peer id after reload', getB2().me.id === bPeerId, `${getB2().me.id}`);
ok('rejoin converged on the same hash', stateHash(getA().world) === stateHash(getB2().world));
ok('B2 keeps editing under its own stamp lineage', (() => {
  B2.gesture([addObj('welcome-mat')], 'add the mat');
  pump();
  return A.collabStats().ops === B2.collabStats().ops
    && stateHash(getA().world) === stateHash(getB2().world)
    && getA().world.objects.some((o) => o.name === 'welcome-mat');
})());
ok('no out-of-order landings', A.collabStats().late === 0 && B2.collabStats().late === 0,
  `late A=${A.collabStats().late} B2=${B2.collabStats().late}`);

A.dispose(); B2.dispose();
console.log(`\n${failures === 0 ? 'PHASE 10 — ALL CHECKS PASSED' : `✗ ${failures} check(s) failed`}`);
process.exit(failures ? 1 : 0);
