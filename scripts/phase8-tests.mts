// Phase 8 (Fashion and apparel) acceptance — the automated gate.
// Runs in node with the same stubs as acceptance.ts:
//
//   npx tsx scripts/phase8-tests.mts
//
// Proves, without a browser:
//   1. THE SPEC LANDS — "imagine a linen summer dress" writes a
//      typed GarmentSpec on canonical state: fabric/fit/silhouette
//      with 'stated'|'assumed' provenance on every number, a
//      baseline 'garment' drape run, object channel
//   2. TYPED EDITS, NOT DECORATION — five garment journeys × 10
//      edits: color, length, fit regions, fabric swaps, sleeve
//      ops, details, silhouette — all through garment-edit intents
//   3. ZERO DRIFT — garment clauses emit no set-color /
//      modify-entity / use-material / add-component / add-object /
//      describe / sim-assume / set-location intents; stateHash /
//      stateVersion / designSignature stable across recalc+replay
//   4. HONEST REJECTIONS — an edit that can't land pushes a
//      rejection reason and changes nothing (hash unchanged)
//   5. RUNS + STALE — every landed edit records a new 'garment'
//      run and marks the previous stale
//   6. PRESERVATION — commit → edits → rewind restores the spec
//      hash-exact; non-garment worlds never gain a garment

// ── browser stubs (must precede imports) ─────────────────────
(globalThis as any).window = globalThis;
(globalThis as any).__IMAGINE_CONSTRUCT = '1';
(globalThis as any).document = { createElement: () => ({ getContext: () => null, toDataURL: () => 'data:,' }) };

const { interpret } = await import('../src/core/interpreter');
const { applyIntents, emptyWorld } = await import('../src/core/world');
const { runScenario, activeModelId, designSignature, runStale, SIM_CAPABILITIES, effectiveParams } = await import('../src/sim/run');
const { stateHash, canonicalJSON } = await import('../src/core/hash');
const { drapeOf } = await import('../src/core/garmentSpec');
import type { GarmentEdit, GarmentSpec } from '../src/core/garmentSpec';
const { buildScene } = await import('../src/space/scene');
const { representationChannel } = await import('../src/space/strategy');
import type { Intent, Simulation, WorldState } from '../src/core/types';

let failures = 0;
const ok = (label: string, cond: boolean, extra = '') => {
  console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failures++;
};
const head = (t: string) => console.log(`\n═══ ${t} ═══`);
const strip = (s: Simulation) => { const { id: _id, ranAt: _ranAt, ...rest } = s; return JSON.stringify(rest); };

// intents a garment clause must never emit — the spec path owns
// every mutation; anything else is drift
const FORBIDDEN = new Set(['set-color', 'modify-entity', 'use-material', 'add-component', 'add-object', 'describe', 'refine', 'sim-assume', 'set-location', 'set-scale', 'set-lighting', 'restyle']);

interface Seq {
  open: string;
  kind: string; silhouette: string; fiber: string; fabricStated: boolean;
  color?: string; sleeved: boolean;
  edits: { t: string; want: 'landed' | 'rejected'; kinds?: GarmentEdit['kind'][]; check?: (prev: GarmentSpec, next: GarmentSpec) => boolean }[];
}

const SEQS: Seq[] = [
  {
    open: 'imagine a linen summer dress', kind: 'dress', silhouette: 'a-line', fiber: 'linen', fabricStated: true, sleeved: false,
    edits: [
      { t: 'longer sleeves', want: 'rejected' },
      { t: 'make the hem longer', want: 'landed', kinds: ['length'], check: (p, n) => n.fit.length!.cm > p.fit.length!.cm },
      { t: 'make it deep red', want: 'landed', kinds: ['color'], check: (_p, n) => n.color?.name === 'red' && n.color.source === 'stated' },
      { t: 'tighter at the waist', want: 'landed', kinds: ['fit'], check: (p, n) => n.fit.waist!.cm < p.fit.waist!.cm },
      { t: 'switch to silk', want: 'landed', kinds: ['fabric'], check: (_p, n) => n.fabric.fiber === 'silk' && n.fabric.sheen === 'lustrous' },
      { t: 'the waist is 80cm', want: 'landed', kinds: ['fit'], check: (_p, n) => n.fit.waist!.cm === 80 && n.fit.waist!.source === 'stated' },
      { t: 'add sleeves', want: 'landed', kinds: ['sleeve'], check: (_p, n) => !!n.fit.sleeve },
      { t: 'longer sleeves', want: 'landed', kinds: ['sleeve'], check: (p, n) => n.fit.sleeve!.cm > p.fit.sleeve!.cm },
      { t: 'make it floor length', want: 'landed', kinds: ['length'], check: (_p, n) => n.fit.length!.cm === 145 },
      { t: 'more fluid', want: 'landed', kinds: ['fabric'], check: (p, n) => n.fabric.weightGsm.value < p.fabric.weightGsm.value },
    ],
  },
  {
    open: 'a heavyweight wool peacoat', kind: 'peacoat', silhouette: 'tailored', fiber: 'wool', fabricStated: true, sleeved: true,
    edits: [
      { t: 'make the sleeves longer', want: 'landed', kinds: ['sleeve'], check: (p, n) => n.fit.sleeve!.cm > p.fit.sleeve!.cm },
      { t: 'looser through the chest', want: 'landed', kinds: ['fit'], check: (p, n) => n.fit.chest!.cm > p.fit.chest!.cm },
      { t: 'make it navy', want: 'landed', kinds: ['color'], check: (_p, n) => n.color?.name === 'navy' },
      { t: 'switch to cashmere', want: 'landed', kinds: ['fabric'], check: (_p, n) => n.fabric.fiber === 'cashmere' && n.fabric.weave === 'knit' },
      { t: 'the waist is 100cm', want: 'landed', kinds: ['fit'], check: (_p, n) => n.fit.waist!.cm === 100 && n.fit.waist!.source === 'stated' },
      { t: 'crop it', want: 'landed', kinds: ['length'], check: (p, n) => n.fit.length!.cm < p.fit.length!.cm },
      { t: 'a slimmer fit', want: 'landed', kinds: ['fit'], check: (p, n) => n.fit.chest!.cm < p.fit.chest!.cm && n.fit.waist!.cm < p.fit.waist!.cm },
      { t: 'give it a hood', want: 'landed', kinds: ['detail'], check: (_p, n) => !!n.details?.some((d) => d.name === 'hood') },
      { t: 'remove the hood', want: 'landed', kinds: ['detail'], check: (_p, n) => !n.details?.some((d) => d.name === 'hood') },
      { t: 'make the fabric heavier', want: 'landed', kinds: ['fabric'], check: (p, n) => n.fabric.weightGsm.value > p.fabric.weightGsm.value },
    ],
  },
  {
    open: 'tailored wool trousers', kind: 'pants', silhouette: 'tailored', fiber: 'wool', fabricStated: true, sleeved: false,
    edits: [
      { t: 'the inseam is 80cm', want: 'landed', kinds: ['length'], check: (_p, n) => n.fit.length!.cm === 80 && n.fit.length!.source === 'stated' },
      { t: 'tighter at the waist', want: 'landed', kinds: ['fit'], check: (p, n) => n.fit.waist!.cm < p.fit.waist!.cm },
      { t: 'looser through the hips', want: 'landed', kinds: ['fit'], check: (p, n) => n.fit.hip!.cm > p.fit.hip!.cm },
      { t: 'make them charcoal', want: 'landed', kinds: ['color'], check: (_p, n) => n.color?.name === 'charcoal' },
      { t: 'switch to stretch cotton', want: 'landed', kinds: ['fabric'], check: (_p, n) => n.fabric.fiber === 'cotton' && n.fabric.stretchPct.value >= 15 },
      { t: 'slimmer legs', want: 'landed', kinds: ['fit'], check: (p, n) => n.fit.waist!.cm < p.fit.waist!.cm },
      { t: 'make them shorter', want: 'landed', kinds: ['length'], check: (p, n) => n.fit.length!.cm < p.fit.length!.cm },
      { t: 'tighter at the shoulders', want: 'rejected' },
      { t: 'the hip is 104cm', want: 'landed', kinds: ['fit'], check: (_p, n) => n.fit.hip!.cm === 104 && n.fit.hip!.source === 'stated' },
      { t: 'heavier fabric', want: 'landed', kinds: ['fabric'], check: (p, n) => n.fabric.weightGsm.value > p.fabric.weightGsm.value },
    ],
  },
  {
    open: 'a chunky knit sweater', kind: 'sweater', silhouette: 'relaxed', fiber: 'knit', fabricStated: true, sleeved: true,
    edits: [
      { t: 'make it oversized', want: 'landed', kinds: ['silhouette'], check: (_p, n) => n.silhouette === 'oversized' },
      { t: 'longer sleeves', want: 'landed', kinds: ['sleeve'], check: (p, n) => n.fit.sleeve!.cm > p.fit.sleeve!.cm },
      { t: 'in cream', want: 'landed', kinds: ['color'], check: (_p, n) => n.color?.name === 'cream' },
      { t: 'tighter at the waist', want: 'landed', kinds: ['fit'], check: (p, n) => n.fit.waist!.cm < p.fit.waist!.cm },
      { t: 'switch to merino wool', want: 'landed', kinds: ['fabric'], check: (_p, n) => n.fabric.fiber === 'merino wool' && n.fabric.weave === 'knit' },
      { t: 'crop it', want: 'landed', kinds: ['length'], check: (p, n) => n.fit.length!.cm < p.fit.length!.cm },
      { t: 'the chest is 120cm', want: 'landed', kinds: ['fit'], check: (_p, n) => n.fit.chest!.cm === 120 && n.fit.chest!.source === 'stated' },
      { t: 'make the hem tighter', want: 'landed', kinds: ['fit'], check: (p, n) => n.fit.hemSweep!.cm < p.fit.hemSweep!.cm },
      { t: 'lighter knit', want: 'landed', kinds: ['fabric'], check: (p, n) => n.fabric.weightGsm.value < p.fabric.weightGsm.value },
      { t: 'shorter sleeves', want: 'landed', kinds: ['sleeve'], check: (p, n) => n.fit.sleeve!.cm < p.fit.sleeve!.cm },
    ],
  },
  {
    open: 'a silk evening gown', kind: 'gown', silhouette: 'fit-and-flare', fiber: 'silk', fabricStated: true, sleeved: false,
    edits: [
      { t: 'make it navy', want: 'landed', kinds: ['color'], check: (_p, n) => n.color?.name === 'navy' },
      { t: 'make it tea length', want: 'landed', kinds: ['length'], check: (_p, n) => n.fit.length!.cm === 120 },
      { t: 'tighter through the bodice', want: 'landed', kinds: ['fit'], check: (p, n) => n.fit.chest!.cm < p.fit.chest!.cm },
      { t: 'switch to chiffon', want: 'landed', kinds: ['fabric'], check: (_p, n) => n.fabric.fiber === 'chiffon' },
      { t: 'the waist is 70cm', want: 'landed', kinds: ['fit'], check: (_p, n) => n.fit.waist!.cm === 70 && n.fit.waist!.source === 'stated' },
      { t: 'a fuller skirt', want: 'landed', kinds: ['fit'], check: (p, n) => n.fit.hemSweep!.cm > p.fit.hemSweep!.cm },
      { t: 'give it a train', want: 'landed', kinds: ['detail'], check: (_p, n) => !!n.details?.some((d) => d.name === 'train') },
      { t: 'longer sleeves', want: 'rejected' },
      { t: 'more structured', want: 'landed', kinds: ['fabric'], check: (p, n) => n.fabric.weightGsm.value > p.fabric.weightGsm.value },
      { t: 'the hem sweep is 240cm', want: 'landed', kinds: ['fit'], check: (_p, n) => n.fit.hemSweep!.cm === 240 && n.fit.hemSweep!.source === 'stated' },
    ],
  },
];

const FIVE = (s: Simulation): [string, boolean][] => [
  ['inputs', !!s.variables?.length],
  ['assumptions', !!s.assumptions.length],
  ['outputs', !!s.outcomes.length],
  ['uncertainty', !!s.uncertainty],
  ['limitations', !!s.warnings?.length],
  ['label', !!s.fidelity && /illustrative|estimate|ledger|exploratory|first-pass|conceptual/i.test(s.fidelity)],
];

const lastEvent = (w: WorldState) => w.narrative.events.at(-1) ?? '';

let sequence = 0;
for (const seq of SEQS) {
  sequence++;
  head(`SEQUENCE ${sequence} — "${seq.open}"`);
  let w = emptyWorld(7 + sequence);
  const say = (t: string): Intent[] => {
    const { intents, scope } = interpret(t, { mode: w.mode, hasSubject: !!w.subject, world: w });
    w = applyIntents(w, intents, scope);
    return intents;
  };

  // ── the spec lands ──
  const open = say(seq.open);
  ok('garment intent issued', open.some((i) => i.type === 'garment'));
  ok('no drift intents on creation', open.every((i) => !FORBIDDEN.has(i.type)), open.filter((i) => FORBIDDEN.has(i.type)).map((i) => i.type).join(','));
  ok('spec on canonical state', !!w.garment);
  const g = w.garment!;
  ok(`kind is ${seq.kind}`, g.kind === seq.kind, g.kind);
  ok(`silhouette ${seq.silhouette}`, g.silhouette === seq.silhouette, g.silhouette);
  ok(`fiber ${seq.fiber}`, g.fabric.fiber === seq.fiber, g.fabric.name);
  ok('fabric named = stated', g.fabric.source === (seq.fabricStated ? 'stated' : 'assumed'));
  ok('derived gsm honestly assumed', g.fabric.weightGsm.source === 'assumed');
  ok('every measure has provenance', Object.values(g.fit).every((m) => m!.source === 'stated' || m!.source === 'assumed'));
  ok('unstated measures honestly assumed', Object.values(g.fit).every((m) => m!.source === 'assumed'));
  ok(`sleeve presence = ${seq.sleeved}`, !!g.fit.sleeve === seq.sleeved);
  ok('approximation notes carried', g.notes.length >= 2 && g.notes.some((n) => /illustrative/.test(n)));
  ok('object channel — the garment renders spatially', w.subjectKind === 'object' && w.representation === 'object' && representationChannel(w) === 'spatial');
  ok('mode stays idea', w.mode === 'idea', w.mode);
  ok('garment model owns the world', activeModelId(w) === 'garment');
  ok('baseline drape run recorded', (w.simulations ?? []).length === 1 && w.simulations![0].model === 'garment');
  ok('drape read is a number with a class', typeof w.simulations![0].metrics!.drapeIndex === 'number' && !!w.simulations![0].metrics!.drapeClass);
  ok('fidelity says illustrative, not tailoring', /illustrative/.test(w.simulations![0].fidelity));
  for (const [f, yes] of FIVE(w.simulations![0])) ok(`baseline run carries ${f}`, yes);
  ok('honest warnings on record', (w.simulations![0].warnings ?? []).some((x) => /illustrative|never a verified/.test(x)));

  // ── scene: real geometry from the spec ──
  {
    const scene = buildScene(w);
    const node = scene.nodes.find((n) => n.id === w.subjectId);
    ok('subject node renders garment geometry', !!node && node.parts.some((p) => p.shape === 'loft'), `${node?.parts.length ?? 0} parts`);
    ok('fabric texture material', !!node && node.parts.every((p) => p.material.texture === 'fabric' || ['stand-base', 'stand-pole', 'stand-finial', 'belt'].some((x) => p.name === x) || /^button/.test(p.name ?? '')));
    ok('hem off the floor for a worn length', !!node && node.parts.filter((p) => p.shape === 'loft').every((p) => (p.sections ?? []).every((s) => s[0] >= 0.01)));
    if (seq.sleeved) ok('sleeve lofts exist', !!node && node.parts.some((p) => /^sleeve-/.test(p.name ?? '')));
  }

  // ── the gate: recalc + replay drift checks on the fresh spec ──
  {
    const h0 = stateHash(w), v0 = w.stateVersion, sig = designSignature(w);
    const a = runScenario(w, [], 'determinism'), b = runScenario(w, [], 'determinism');
    ok('same input → byte-identical run', strip(a) === strip(b));
    ok('recalc leaves stateHash alone', stateHash(w) === h0);
    ok('recalc leaves stateVersion alone', w.stateVersion === v0);
    ok('recalc leaves design signature alone', designSignature(w) === sig);
    const replay = JSON.parse(JSON.stringify(w)) as WorldState;
    ok('json round-trip is hash-identical', stateHash(replay) === h0);
    ok('canonical serialization is deterministic', canonicalJSON(replay) === canonicalJSON(w));
  }

  // ── the edits ──
  let simCount = w.simulations!.length;
  for (const e of seq.edits) {
    const prev = w.garment!, hPrev = stateHash(w), prevSim = w.simulations!.at(-1)!, runs = w.simulations!.length;
    const ints = say(e.t);
    if (e.want === 'landed') {
      ok(`"${e.t}" — garment-edit emitted`, ints.some((i) => i.type === 'garment-edit'));
      if (e.kinds) ok(`"${e.t}" — kinds ${e.kinds.join('+')}`, ints.filter((i) => i.type === 'garment-edit').every((i) => e.kinds!.includes(i.edit.kind)), JSON.stringify(ints.filter((i) => i.type === 'garment-edit').map((i) => i.edit.kind)));
      ok(`"${e.t}" — no drift intents`, ints.every((i) => !FORBIDDEN.has(i.type)), ints.filter((i) => FORBIDDEN.has(i.type)).map((i) => i.type).join(','));
      ok(`"${e.t}" — state changed`, stateHash(w) !== hPrev);
      ok(`"${e.t}" — reran`, w.simulations!.length === runs + 1 && w.simulations!.at(-1)!.model === 'garment');
      // the spec IS a model input (depExtra) — every landed edit
      // changes it, so the prior run must stale honestly
      ok(`"${e.t}" — previous run staled`, runStale(prevSim, w) && w.simulations!.at(-1)!.depSignature !== prevSim.depSignature);
      if (e.check) ok(`"${e.t}" — spec moved`, e.check(prev, w.garment!));
      simCount++;
    } else {
      ok(`"${e.t}" — rejected with a reason`, /rejected|no .* to|has no|already has|say "add sleeves"/.test(lastEvent(w)), lastEvent(w));
      ok(`"${e.t}" — nothing changed`, stateHash(w) === hPrev);
      ok(`"${e.t}" — no run recorded`, w.simulations!.length === runs);
    }
  }
  ok(`${seq.edits.filter((e) => e.want === 'landed').length} landed edits → ${simCount} runs`, w.simulations!.length === simCount);

  // ── provenance flows into the run record ──
  {
    const p = effectiveParams(w);
    ok('effective params carry spec measures', typeof p.waistCm === 'number' && p.waistCm === w.garment!.fit.waist!.cm);
    ok('effective params carry fabric weight', p.gsm === w.garment!.fabric.weightGsm.value);
  }

  // ── preservation: commit → divergence → rewind restores ──
  {
    const { emptyHistory, commit, rewind } = await import('../src/core/history');
    const h = emptyHistory();
    const committed = commit(h, w, 'the garment as designed');
    const hModel = stateHash(w);
    say('make it black');
    ok('further edits diverge', stateHash(w) !== hModel);
    commit(h, w, 'black version');
    const back = rewind(h, 1);
    ok('rewind returns the committed node', !!back && back.id === committed.id);
    ok('rewind restores the spec hash-exact', !!back && stateHash(back.world) === hModel);
    ok('spec restored', back!.world.garment!.fabric.fiber === w.garment!.fabric.fiber || back!.world.garment!.kind === seq.kind);
  }
}

// ═══ CROSS-CUTTING ═══
head('CROSS-CUTTING — drape honesty + non-garment worlds');
{
  // the drape read responds to stated fabric, not magic
  const g1 = applyIntents(emptyWorld(1), interpret('a silk gown', { mode: 'open', hasSubject: false }).intents).garment!;
  const g2 = applyIntents(emptyWorld(1), interpret('a heavy wool coat', { mode: 'open', hasSubject: false }).intents).garment!;
  ok('silk reads more fluid than heavy wool', drapeOf(g1).index > drapeOf(g2).index, `${drapeOf(g1).index} vs ${drapeOf(g2).index}`);
  ok('structured coat reads structured', drapeOf(g2).cls === 'structured' || drapeOf(g2).cls === 'crisp', drapeOf(g2).cls);

  // a plain café is still a room — the garment claim never reaches
  const rw = applyIntents(emptyWorld(3), interpret('a tiny café on a corner', { mode: 'open', hasSubject: false }).intents);
  ok('a plain café gains no garment', !rw.garment);
  const rocket = applyIntents(emptyWorld(3), interpret('a two-stage rocket to 30km', { mode: 'open', hasSubject: false }).intents);
  ok('a rocket gains no garment', !rocket.garment);
  // a boutique WITH dresses is a shop, not a garment
  const shop = applyIntents(emptyWorld(4), interpret('a boutique with dresses', { mode: 'open', hasSubject: false }).intents);
  ok('"a boutique with dresses" is not a garment', !shop.garment);

  ok('garment capability registered', !!SIM_CAPABILITIES['garment']?.length);
}

console.log(failures ? `\n✗ ${failures} check(s) failed` : '\nPHASE 8 GATE — all checks pass');
process.exit(failures ? 1 : 0);
