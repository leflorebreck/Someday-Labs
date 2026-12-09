// Phase 6 (Engineering — motion & simulation) acceptance — the
// automated gate. Runs in node with the same stubs as acceptance.ts:
//
//   npx tsx scripts/phase6-tests.mts
//
// Proves, without a browser:
//   1. SCENARIO 3 — "Create a mechanical system that converts
//      rotational motion into linear movement" lands the canonical
//      Scotch-yoke assembly through plan → validate → assemble, on
//      the spatial channel, with the mechanism model active
//   2. KINEMATICS — the recorded run is closed-form Scotch-yoke
//      truth: stroke = 2r, v = rω, a = rω², dead centers located
//   3. THE GATE — stateHash is byte-identical before and after
//      pose sampling and shared-clock playback; playback never
//      mutates the world
//   4. MOTION MODES — computed (run), authored (MotionSpec on an
//      entity), cleared honestly; every result carries the five
//      fields + the exploration label
//   5. THE EXPERIMENT LOOP — stated param edits land as canonical
//      overrides and auto-rerun, run-over-run deltas recorded
//   6. THE REGISTRY AUDIT — every recorded result, including the
//      no-model path, carries inputs/assumptions/outputs/
//      uncertainty/limitations + a conceptual label

// ── browser stubs (must precede imports) ─────────────────────
(globalThis as any).window = globalThis;
(globalThis as any).__IMAGINE_CONSTRUCT = '1';
(globalThis as any).document = { createElement: () => ({ getContext: () => null, toDataURL: () => 'data:,' }) };

const { interpret } = await import('../src/core/interpreter');
const { applyIntents, emptyWorld } = await import('../src/core/world');
const { runScenario, activeModelId, designSignature, runStale, SIM_CAPABILITIES } = await import('../src/sim/run');
const { stateHash } = await import('../src/core/hash');
const { poseFor } = await import('../src/motion/pose');
const { createPlayback, sampleAt, isRecorded } = await import('../src/motion/playback');
const { domainFor } = await import('../src/construct/domains');
const { validatePlan } = await import('../src/construct/validate');
const { representationChannel } = await import('../src/space/strategy');
import type { Simulation } from '../src/core/types';

let failures = 0;
const ok = (label: string, cond: boolean, extra = '') => {
  console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failures++;
};
const head = (t: string) => console.log(`\n═══ ${t} ═══`);
const approx = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;

let w = emptyWorld(6);
const say = (t: string) => {
  const { intents, scope } = interpret(t, { mode: w.mode, hasSubject: !!w.subject, world: w });
  w = applyIntents(w, intents, scope);
  return intents;
};

// the five result fields + the exploration label — the registry's
// contract on EVERY recorded result
const FIVE = (s: Simulation): [string, boolean][] => [
  ['inputs', !!s.variables?.length],
  ['assumptions', !!s.assumptions.length],
  ['outputs', !!s.outcomes.length],
  ['uncertainty', !!s.uncertainty],
  ['limitations', !!s.warnings?.length],
  ['label', !!s.fidelity && /exploratory|conceptual|illustrative|first-pass|estimate|requirements on record/i.test(s.fidelity)],
];

head('SCENARIO 3 — a mechanical system that converts rotation into linear movement');
{
  say('Create a mechanical system that converts rotational motion into linear movement');
  ok('subject recorded', /mechanical system/.test(w.subject ?? ''), w.subject ?? '');
  ok('object channel — spatial, not an image', w.representation === 'object' && representationChannel(w) === 'spatial');
  ok('mechanism model owns the idea', activeModelId(w) === 'mechanism');
  const names = new Set(w.objects.map((o) => o.name));
  for (const n of ['wheel', 'shaft', 'crank-web', 'crank-pin', 'yoke-l', 'yoke-r', 'yoke-t', 'yoke-b', 'rod', 'output', 'base', 'pedestal', 'rail-t', 'rail-b', 'post-l', 'post-r'])
    ok(`assembly entity "${n}"`, names.has(n));
  ok('every part has form geometry', w.objects.every((o) => !!o.form));
  ok('plan→validate→assemble ran', w.narrative.events.some((e) => /constructed 17-entity assembly — plan validated/.test(e)));
  ok('no construction rejection', !w.narrative.events.some((e) => /rejected/.test(e)));
  const domain = domainFor(w.subject ?? '');
  ok('mechanism domain claims the subject', domain?.id === 'mechanism');
  const plan = domain?.templates['scotch-yoke']?.(w.subject ?? '');
  ok('scotch-yoke plan validates clean', !!plan && validatePlan(plan, domain).length === 0,
    plan ? validatePlan(plan, domain).join('; ') : 'no plan');
}

head('KINEMATICS — closed-form Scotch yoke');
const sim = runScenario(w, [], 'baseline');
{
  ok('run completed', sim.status === 'completed');
  ok('provenance — entity + state bound', sim.entityId === w.subjectId && !!sim.stateHash && sim.stateVersion === w.stateVersion);
  ok('motion labeled computed', sim.motion?.mode === 'computed');
  const m = sim.metrics!;
  const r = m.crankRadius as number, om = m.omega as number;
  ok('stroke = 2 × crank radius', approx(m.stroke as number, 2 * r));
  ok('vMax = r·ω', approx(m.vMax as number, r * om));
  ok('aMax = r·ω²', approx(m.aMax as number, r * om * om));
  ok('period = 2π/ω', approx(m.period as number, 2 * Math.PI / om));
  const pts = sim.trajectory!;
  ok('two revolutions recorded', approx(pts.at(-1)!.t, 2 * (m.period as number), 1e-6));
  const t0 = sampleAt(pts, 0)!, half = sampleAt(pts, (m.period as number) / 2)!;
  ok('t=0 slider at +r (max extension)', approx(t0.sx!, r, 1e-9));
  ok('half-rev slider at −r', approx(half.sx!, -r, 1e-9));
  ok('dead centers located', (sim.events ?? []).filter((e) => e.kind === 'dead-center').length >= 4);
  ok('mid-strokes located', (sim.events ?? []).filter((e) => e.kind === 'mid-stroke').length >= 4);
  ok('deg advances monotonically (unwrapped)', pts.every((p, i) => !i || (p.deg ?? 0) >= (pts[i - 1].deg ?? 0)));
  for (const [field, yes] of FIVE(sim)) ok(`result carries ${field}`, yes);
}

head('THE GATE — playback + pose never touch canonical state');
{
  const h0 = stateHash(w);
  const v0 = w.stateVersion;
  const sig = designSignature(w);
  // pose at recorded and interpolated times — pure reads
  for (const t of [0, 0.137, 0.25, 0.5, 0.999, 1.5, 2.0]) {
    const p = poseFor(w, sim, t);
    ok(`pose at t=${t}`, !!p && 'kin' in p);
    if (p && 'kin' in p) {
      const wheel = w.objects.find((o) => o.name === 'wheel')!;
      const pin = w.objects.find((o) => o.name === 'crank-pin')!;
      const out = w.objects.find((o) => o.name === 'output')!;
      const th = (sim.trajectory!.find((x) => Math.abs(x.t - t) < 1e-9)?.deg ?? sampleAt(sim.trajectory!, t)!.deg!) * Math.PI / 180;
      const r = sim.metrics!.crankRadius as number;
      ok('  wheel spins by θ', approx(p.kin[wheel.id].rz, th, 1e-6));
      ok('  pin orbits', approx(p.kin[pin.id].d[0], r * (Math.cos(th) - 1), 1e-6) && approx(p.kin[pin.id].d[1], r * Math.sin(th), 1e-6));
      ok('  output translates by pin x', approx(p.kin[out.id].d[0], r * (Math.cos(th) - 1), 1e-6));
      ok('  frame stays put', !w.objects.some((o) => /^(base|pedestal|rail-[tb]|post-[lr])$/.test(o.name) && o.id in p.kin));
    }
  }
  // the shared clock — play, tick, seek, event-seek, speed
  const pb = createPlayback(sim.trajectory!, sim.events ?? []);
  pb.play(); pb.tick(640); pb.pause(); pb.seek(1.37);
  ok('clock seeks', approx(pb.time, 1.37));
  ok('event seek lands on a dead center', pb.seekEvent('dead-center', 1) && approx(pb.time, (sim.events!.filter((e) => e.kind === 'dead-center')[1].t)));
  ok('recorded vs interpolated honesty', isRecorded(sim.trajectory!, 0) && !isRecorded(sim.trajectory!, 0.137));
  ok('stateHash unchanged', stateHash(w) === h0);
  ok('stateVersion unchanged', w.stateVersion === v0);
  ok('design signature unchanged', designSignature(w) === sig);
}

head('THE EXPERIMENT LOOP — stated params → canonical override → rerun');
{
  // a recorded baseline — "watch it run" files the run the design
  // produced before any override
  const runInts = say('watch it run');
  ok('"watch it run" fires the recorded run', runInts.some((i) => i.type === 'sim-run') && (w.simulations?.length ?? 0) === 1);
  const base = w.simulations![0];
  ok('baseline run recorded', base.status === 'completed' && base.id !== sim.id);
  const runs0 = w.simulations!.length;
  say('increase the stroke by 50%');
  ok('stroke override is canonical + hashed', approx(w.simParams?.stroke ?? 0, 0.21, 1e-9));
  ok('param edit auto-reran', (w.simulations?.length ?? 0) === runs0 + 1);
  const last = w.simulations!.at(-1)!;
  ok('rerun geometry followed', approx(last.metrics!.stroke as number, 0.21, 1e-9) && approx(last.metrics!.crankRadius as number, 0.105, 1e-9));
  ok('first run now reads stale', runStale(base, w));
  ok('run-over-run deltas recorded', !!last.vs && last.vs.deltas.some((d) => /stroke|radius/i.test(d.key + d.label)));
  say('set the rpm to 30');
  ok('rpm override landed', approx(w.simParams?.rpm ?? 0, 30));
  ok('period doubled in the rerun', approx((w.simulations!.at(-1)!.metrics!.period as number), 2, 1e-9));
  // assembly re-synced to the new params — forms follow the design
  const wheel = w.objects.find((o) => o.name === 'wheel')!;
  ok('wheel radius re-synced to stroke', approx(wheel.form!.size[0] / 2, 0.105 * 0.95, 1e-9));
}

head('MOTION MODES — computed, authored, cleared');
{
  say('spin the wheel slowly');
  const wheel = w.objects.find((o) => o.name === 'wheel')!;
  ok('authored motion lands on the entity', wheel.motion?.kind === 'spin' && wheel.motion.rate === 0.6);
  ok('authored motion is canonical (hash input)', stateHash(w) !== (sim.stateHash ?? ''));
  say('stop the wheel spinning');
  ok('cleared honestly', !w.objects.find((o) => o.id === wheel.id)!.motion);
  // computed mode — the run itself
  ok('computed motion on the record', sim.motion?.mode === 'computed');
}

head('REGISTRY AUDIT — five fields + label on every result class');
{
  // mechanism run — already asserted above; here, the other classes
  const cw = emptyWorld(9);
  const cints = interpret('imagine a wooden chair', { mode: 'open', hasSubject: false, world: cw });
  const cw2 = applyIntents(cw, cints.intents);
  const csim = runScenario(cw2, [], 'chair baseline');
  ok('chair run is a model result', csim.model === 'chair' && csim.status === 'completed');
  for (const [field, yes] of FIVE(csim)) ok(`chair result carries ${field}`, yes);

  const nw = emptyWorld(11);
  const nsim = runScenario(nw, [], 'blank baseline');
  ok('no-model result is honest', !nsim.model && nsim.status === undefined);
  for (const [field, yes] of FIVE(nsim)) ok(`no-model result carries ${field}`, yes);

  // every model declares its capability — providers register by it
  for (const id of ['mechanism', 'chair', 'rocket', 'marble', 'tower', 'launcher', 'vehicle', 'banana'])
    ok(`capability registry covers "${id}"`, !!SIM_CAPABILITIES[id]?.length);
}

console.log(failures ? `\n✗ ${failures} check(s) failed` : '\nPHASE 6 GATE — all checks pass');
process.exit(failures ? 1 : 0);
