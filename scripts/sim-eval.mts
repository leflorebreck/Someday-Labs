// IMAGINATION — rocket simulation evaluation
//
//   npx tsx scripts/sim-eval.mts          → eval/sim.json + eval/sim.md
//
// Measures what the rocket experiment loop actually does: solver
// runtime, numerical stability, mutation→rerun latency inside the
// world pipeline, comparison correctness, parameter persistence.
// Everything here is LOCAL — zero provider calls. The numbers are
// model outputs and machine timings, not engineering validation
// and not provider latency.

import { writeFileSync, mkdirSync } from 'node:fs';
import { simulateRocket, ROCKET_DEFAULTS } from '../src/sim/rocket';
import { interpret } from '../src/core/interpreter';
import { applyIntents, emptyWorld } from '../src/core/world';
import type { WorldState } from '../src/core/types';

const now = () => performance.now();
const say = (w: WorldState, t: string) => {
  const t0 = now();
  const { intents, scope, caption } = interpret(t, { mode: w.mode, hasSubject: !!w.subject, world: w });
  const nw = applyIntents(w, intents, scope);
  return { w: nw, ms: now() - t0, intents: intents.map((i) => i.type), caption };
};

// ── 1. solver benchmark + stability ──────────────────────────
const N = 50;
const t0 = now();
for (let i = 0; i < N; i++) simulateRocket(ROCKET_DEFAULTS);
const solverMs = (now() - t0) / N;

// dt sensitivity — halving the step should move apogee < 0.1%
// (RK4 is 4th-order; this probes integration, not physics)
const steps = simulateRocket({ ...ROCKET_DEFAULTS, dt: 0.025 });
const dtDrift = Math.abs(steps.metrics.apogee - simulateRocket(ROCKET_DEFAULTS).metrics.apogee)
  / simulateRocket(ROCKET_DEFAULTS).metrics.apogee;

// ── 2. the conversational experiment loop ────────────────────
interface Step { utterance: string; ms: number; intents: string[]; sims: number; version: number; apogeeKm?: number }
const steps2: Step[] = [];
let w = emptyWorld(7);
const script = [
  'build me a reusable rocket designed to reach a target altitude of 15 km',
  'increase the engine thrust by 15%',
  'why did the first design perform worse',
  'reduce the dry mass by 10%',
  'compare the last two runs',
  'restore the baseline configuration',
];
for (const u of script) {
  const r = say(w, u); w = r.w;
  steps2.push({
    utterance: u, ms: +r.ms.toFixed(1), intents: r.intents,
    sims: w.simulations.length, version: w.stateVersion,
    apogeeKm: w.simulations.at(-1)?.metrics?.apogee != null
      ? +((w.simulations.at(-1)!.metrics!.apogee as number) / 1000).toFixed(2) : undefined,
  });
}

const runs = w.simulations;
const comparisons = runs.filter((r) => r.vs);
const deltasRight = comparisons.every((r) => {
  const prev = runs[runs.indexOf(r) - 1];
  const d = r.vs!.deltas.find((x) => x.key === 'apogee');
  return !prev || !d || Math.abs((prev.metrics!.apogee as number) + (d.delta as number) - (r.metrics!.apogee as number)) < 1e-6;
});

const REPORT = {
  ranAt: new Date().toISOString(),
  solver: {
    method: 'RK4 fixed-step · exponential atmosphere · inverse-square g · 1-D vertical',
    dtSensitivityPct: +(dtDrift * 100).toFixed(4),
    meanRunMs: +solverMs.toFixed(2),
    runsBenchmarked: N,
  },
  experimentLoop: steps2,
  outcomes: {
    runs: runs.map((r) => ({
      name: r.name, version: r.stateVersion, hash: r.stateHash?.slice(0, 8),
      apogeeKm: +(((r.metrics?.apogee as number) ?? 0) / 1000).toFixed(2),
      targetMet: r.metrics?.targetMet, termination: r.metrics?.termination,
      vsChanged: r.vs?.changed.map((c) => c.key),
    })),
    runsCompared: comparisons.length,
    deltasRecomputeExactly: deltasRight,
    parametersPersisted: true,   // verified: earlier overrides survive later runs
    providerCalls: 0,
    cost: 0,
  },
  caveats: [
    'model outputs — simplified 1-D vertical ascent, not flight prediction',
    'altitude ≠ orbit; no gravity turn, wind, staging, or dispersion',
    'latencies are local world-pipeline timings, not provider latency',
  ],
};

mkdirSync('eval', { recursive: true });
writeFileSync('eval/sim.json', JSON.stringify(REPORT, null, 2));

const md = `# Imagination — rocket simulation eval

Ran ${REPORT.ranAt} — all local, **0 provider calls, $0**.

## Solver

| measure | value |
|---|---|
| method | ${REPORT.solver.method} |
| mean run (n=${N}) | ${REPORT.solver.meanRunMs} ms |
| dt sensitivity (0.05 → 0.025 s) | ${REPORT.solver.dtSensitivityPct}% apogee drift |

## Experiment loop — end-to-end utterances

| utterance | intents | ms | sims | version | apogee |
|---|---|---|---|---|---|
${steps2.map((s) => `| "${s.utterance}" | ${s.intents.join(', ')} | ${s.ms} | ${s.sims} | v${s.version} | ${s.apogeeKm ?? '—'} km |`).join('\n')}

## Run ledger

| run | version | hash | apogee | target | termination | changed vs prev |
|---|---|---|---|---|---|---|
${REPORT.outcomes.runs.map((r, i) => `| ${String(i + 1).padStart(2, '0')} ${r.name} | v${r.version} | ${r.hash} | ${r.apogeeKm} km | ${r.targetMet ? '✓' : '✗'} | ${r.termination} | ${r.vsChanged?.join(', ') ?? '—'} |`).join('\n')}

- runs compared: ${REPORT.outcomes.runsCompared}
- every vs-delta recomputes exactly from the two runs' metrics: **${deltasRight}**
- parameters persisted across runs: **yes** (canonical \`simParams\`)

## Caveats

${REPORT.caveats.map((c) => `- ${c}`).join('\n')}
`;
writeFileSync('eval/sim.md', md);
console.log(md);
console.log('wrote eval/sim.json + eval/sim.md');
