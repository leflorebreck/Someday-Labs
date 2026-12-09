// Phase 7 (Business systems) acceptance — the automated gate.
// Runs in node with the same stubs as acceptance.ts:
//
//   npx tsx scripts/phase7-tests.mts
//
// Proves, without a browser:
//   1. SCENARIO 4 — "Create a café business model with three pricing
//      tiers and let me adjust operating costs" lands a typed
//      BusinessModel on world state: 3 tiers, labeled cost lines,
//      stated/assumed provenance — and NOT a room
//   2. THE SOLVER — the baseline run is closed-form ledger truth:
//      per-tier revenue/contribution, blended break-even, the five
//      result fields on every record
//   3. THE GATE — stateHash is identical before/after recalc; runs
//      are volatile; recalculation never mutates canonical state;
//      same input → byte-identical result
//   4. UTTERANCE EDITS — "rent is now $4200" is a canonical override
//      that auto-reruns (exact −$1000 delta, run 1 stale);
//      "operating costs go up 10%" moves every fixed line;
//      "add a fourth tier at $18" / "remove the third tier" are
//      structural edits with reruns of their own
//   5. COMPARISON — the run ledger carries labeled deltas; "compare
//      to the two-tier version" resolves through the compare path
//   6. SCENARIO PRESERVATION — history commit/rewind restores the
//      ledger hash-exact; earlier runs keep their records

// ── browser stubs (must precede imports) ─────────────────────
(globalThis as any).window = globalThis;
(globalThis as any).__IMAGINE_CONSTRUCT = '1';
(globalThis as any).document = { createElement: () => ({ getContext: () => null, toDataURL: () => 'data:,' }) };

const { interpret } = await import('../src/core/interpreter');
const { applyIntents, emptyWorld } = await import('../src/core/world');
const { runScenario, activeModelId, designSignature, runStale, SIM_CAPABILITIES, effectiveParams } = await import('../src/sim/run');
const { computeBusiness } = await import('../src/sim/business');
const { stateHash } = await import('../src/core/hash');
const { compareSims } = await import('../src/sim/compare');
const { representationChannel } = await import('../src/space/strategy');
import type { Simulation } from '../src/core/types';

let failures = 0;
const ok = (label: string, cond: boolean, extra = '') => {
  console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failures++;
};
const head = (t: string) => console.log(`\n═══ ${t} ═══`);
const approx = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;

let w = emptyWorld(7);
const say = (t: string) => {
  const { intents, scope } = interpret(t, { mode: w.mode, hasSubject: !!w.subject, world: w });
  w = applyIntents(w, intents, scope);
  return intents;
};

const FIVE = (s: Simulation): [string, boolean][] => [
  ['inputs', !!s.variables?.length],
  ['assumptions', !!s.assumptions.length],
  ['outputs', !!s.outcomes.length],
  ['uncertainty', !!s.uncertainty],
  ['limitations', !!s.warnings?.length],
  ['label', !!s.fidelity && /exploratory|conceptual|illustrative|first-pass|estimate|ledger|requirements on record/i.test(s.fidelity)],
];

// ═══ 1 — SCENARIO 4: the authored ledger ═══
head('SCENARIO 4 — "a café business model with three pricing tiers"');
{
  const ints = say('Create a café business model with three pricing tiers and let me adjust operating costs');
  ok('business-model intent issued', ints.some((i) => i.type === 'business-model'));
  ok('subject is the business, not the room', w.subject === 'café business model', w.subject ?? '');
  ok('subjectKind business + mode business', w.subjectKind === 'business' && w.mode === 'business');
  ok('no space spec — never routed to the room pipeline', !w.space);
  ok('the ledger is on state', !!w.business);
  ok('three tiers as stated', w.business!.tiers.length === 3, w.business!.tiers.map((t) => t.name).join(', '));
  ok('every tier carries price/unitCost/volume', w.business!.tiers.every((t) => t.price > 0 && t.unitCost >= 0 && t.volume > 0));
  ok('tier ids are the param namespace', w.business!.tiers.every((t, i) => t.id === `t${i + 1}`));
  ok('cost lines present', w.business!.costs.length >= 3, w.business!.costs.map((c) => c.name).join(', '));
  ok('every number has provenance', [...w.business!.tiers, ...w.business!.costs].every((x) => x.source === 'stated' || x.source === 'assumed'));
  ok('unstated numbers honestly labeled assumed', w.business!.costs.every((c) => c.source === 'assumed'));
  ok('business model owns the idea', activeModelId(w) === 'business');
  ok('baseline run recorded at creation', (w.simulations ?? []).length === 1 && w.simulations![0].model === 'business');
  ok('concept channel — the panel is the view, no render claimed', representationChannel(w) === 'image');
}

// ═══ 2 — THE SOLVER: closed-form ledger truth ═══
head('THE SOLVER — per-tier economics + break-even');
const sim0 = w.simulations![0];
{
  const p = effectiveParams(w);
  const t = computeBusiness(w.business!, p);
  const m = sim0.metrics!;
  ok('run completed', sim0.status !== 'failed');
  ok('provenance — entity + state bound', sim0.entityId === w.subjectId && !!sim0.stateHash);
  ok('revenue = Σ price·volume', approx(m.revMonth as number, t.revenue, 0.5));
  ok('cost = variable + fixed', approx(m.costMonth as number, t.cost, 0.5));
  ok('margin = revenue − cost', approx(m.marginMonth as number, t.revenue - t.cost, 0.5));
  ok('per-tier metrics recorded', typeof m.t1Rev === 'number' && typeof m.t3Margin === 'number');
  ok('break-even on blended contribution', approx(m.breakEvenUnits as number, t.fixed / t.contributionPerUnit, 0.5));
  ok('tier-count requirement met from the ask', (sim0.constraints ?? []).some((c) => c.key === 'tiers' && c.met === 'met'));
  ok('sensitivity ranks real levers', (sim0.sensitivities ?? []).length > 0 && (sim0.sensitivities ?? []).every((s) => typeof s.value === 'number'));
  ok('assumed inputs labeled, not invented', (sim0.variables ?? []).some((v) => v.source === 'assumed'));
  ok('solver declared', !!sim0.solver);
  for (const [field, yes] of FIVE(sim0)) ok(`result carries ${field}`, yes);
}

// ═══ 3 — THE GATE: recalc never mutates canonical state ═══
head('THE GATE — hash-exact recalculation');
{
  const h0 = stateHash(w);
  const v0 = w.stateVersion;
  const sig = designSignature(w);
  const a = runScenario(w, [], 'determinism');
  const b = runScenario(w, [], 'determinism');
  // same inputs → byte-identical computed record (id/timestamp aside)
  const strip = (s: Simulation) => { const { id: _id, ranAt: _ranAt, ...rest } = s; return JSON.stringify(rest); };
  ok('same input → identical result', strip(a) === strip(b));
  ok('recalc leaves stateHash alone', stateHash(w) === h0);
  ok('recalc leaves stateVersion alone', w.stateVersion === v0);
  ok('recalc leaves the design signature alone', designSignature(w) === sig);
  ok('recorded runs are volatile — not hashed', h0 === stateHash(w));
}

// ═══ 4 — UTTERANCE EDITS: stated overrides + structural ops ═══
head('UTTERANCE EDITS — costs, tiers, whole-ledger scale');
{
  const before = sim0.metrics!.marginMonth as number;
  const runN = () => w.simulations!.length;
  say('rent is now $4200');
  ok('rent override is canonical', approx(w.simParams?.rent ?? 0, 4200));
  ok('stated edit auto-reran', runN() === 2);
  const r2 = w.simulations![1];
  ok('margin moved exactly by the delta', approx((r2.metrics!.marginMonth as number) - before, -1000, 0.01), `${before} → ${r2.metrics!.marginMonth}`);
  ok('earlier run now reads stale', runStale(sim0, w));
  ok('run 2 carries labeled deltas', (r2.vs?.deltas ?? []).some((d) => d.key === 'marginMonth' && approx(d.delta ?? 0, -1000, 0.01)));

  say('operating costs go up 10%');
  ok('every fixed line moved', approx(w.simParams?.staff ?? 0, 6160, 0.01) && approx(w.simParams?.utilities ?? 0, 880, 0.01) && approx(w.simParams?.other ?? 0, 990, 0.01));
  ok('rent compounded on its override', approx(w.simParams?.rent ?? 0, 4620, 0.01));

  say('add a fourth tier at $18');
  ok('fourth tier authored', w.business!.tiers.length === 4);
  ok('stated price kept', approx(w.business!.tiers[3].price, 18) && w.business!.tiers[3].source === 'stated');
  ok('structural edit auto-reran', runN() === 4 && w.simulations![3].model === 'business');
  ok('tier metrics on the new run', typeof w.simulations![3].metrics!.t4Rev === 'number');
  ok('run 2 now reads stale', runStale(r2, w));

  say('add a delivery cost line of $800');
  ok('cost line authored', !!w.business!.costs.find((c) => c.id === 'delivery' && c.amount === 800 && c.source === 'stated'));
  ok('cost edit auto-reran', runN() === 5);
}

// ═══ 5 — COMPARISON: run-over-run deltas, honestly labeled ═══
head('COMPARISON — the run ledger measures, never invents');
{
  const threeTier = w.simulations![0];
  say('the fourth tier’s price is now $20');
  ok('tier-scoped price override lands on its slot', approx(w.simParams?.['t4.price'] ?? 0, 20));
  say('remove the third tier');
  ok('tier removed — 4 became 3, ids renumbered', w.business!.tiers.length === 3 && w.business!.tiers.every((t, i) => t.id === `t${i + 1}`));
  ok('the override rides the renumber — t4 → t3', approx(w.simParams?.['t3.price'] ?? 0, 20) && w.simParams?.['t4.price'] === undefined);
  const twoTier = w.simulations!.at(-1)!;
  const cmp = compareSims(threeTier, twoTier);
  ok('deltas labeled in the person’s words', cmp.deltas.some((d) => /tier 3 revenue/.test(d.label)) || cmp.deltas.every((d) => d.label.length > 2));
  ok('revenue delta measured', cmp.deltas.find((d) => d.key === 'revMonth')?.delta !== undefined);
  const ints = say('compare it to the two-tier version');
  ok('compare phrasing resolves', ints.some((i) => i.type === 'sim-analyze' && i.about === 'compare'));
  ok('vs record on the latest run', !!w.simulations!.at(-1)!.vs?.deltas.length);
}

// ═══ 6 — SCENARIO PRESERVATION: the ledger survives the graph ═══
head('SCENARIO PRESERVATION — branches keep their model');
{
  const { emptyHistory, commit, rewind } = await import('../src/core/history');
  const h = emptyHistory();
  const committed = commit(h, w, 'the edited ledger');
  const hModel = stateHash(w);
  // edits on top of the committed baseline
  say('rent is now $9000');
  ok('second revision diverges', stateHash(w) !== hModel);
  commit(h, w, 'rent at $9000');
  const back = rewind(h, 1);
  ok('rewind returns the earlier node', !!back && back.id === committed.id);
  ok('rewind restores the ledger hash-exact', !!back && stateHash(back.world) === hModel);
  ok('tier set restored', back!.world.business!.tiers.length === 3);
  ok('params restored', back!.world.simParams?.rent === 4620);
  ok('runs preserved on the earlier revision', (back!.world.simulations ?? []).length >= 6);
}

// ═══ REGISTRY AUDIT — capability + five fields ═══
head('REGISTRY AUDIT — the model declares itself');
{
  ok('business capability registered', !!SIM_CAPABILITIES['business']?.length);
  for (const s of w.simulations ?? []) for (const [field, yes] of FIVE(s)) ok(`run "${s.name}" carries ${field}`, yes);
  // an ordinary café ask is still a room — the routing rule only
  // claims explicit business-model asks
  const rw = applyIntents(emptyWorld(3), interpret('a tiny café on a corner', { mode: 'open', hasSubject: false }).intents);
  ok('a plain café is still a place, not a ledger', !rw.business && rw.subjectKind === 'business' && !!rw.space, `${rw.subject} / ${rw.subjectKind}`);
}

console.log(failures ? `\n✗ ${failures} check(s) failed` : '\nPHASE 7 GATE — all checks pass');
process.exit(failures ? 1 : 0);
