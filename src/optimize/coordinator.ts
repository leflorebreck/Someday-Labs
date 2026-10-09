// ─────────────────────────────────────────────────────────────
// OPTIMIZATION COORDINATOR — bounded coordinate descent over the
// live model's parameters. Every evaluation becomes a recorded
// Simulation (immutable snapshot + hash + solver provenance);
// the session itself lands on w.optRuns — volatile, never hashed.
//
//   deterministic: same params + same request → same sequence
//   bounded:       ≤ budget candidate evaluations, always
//   honest:        feasibility gates the objective; "best" means
//                  best feasible found inside declared bounds
// ─────────────────────────────────────────────────────────────

import type { WorldState, Simulation, OptRun } from '../core/types';
import { runScenario, persistedParamSpecs, effectiveParams, type AssumptionSpec } from '../sim/run';
import { configHashOf } from '../sim/experiment';
import { feasibilityOf, objectiveValue, STEP0, STEP_MIN, type OptRequest } from './propose';

const setSpec = (key: string, value: number): AssumptionSpec => ({
  candidates: [key],
  label: `${key} → ${value}`,
  op: 'set',
  value,
  description: `${key} → ${value}`,
  apply: (p) => { p[key] = value; },
});

const better = (a: number, b: number, dir: 'max' | 'min') => (dir === 'max' ? a > b : a < b);

/** metric on a recorded run, formatted for the verdict strings */
const fmtMetric = (sim: Simulation, req: OptRequest): string => {
  const v = objectiveValue(sim, req.objective.metric);
  if (v === null) return 'n/a';
  const isAlt = /apogee/.test(req.objective.metric);
  const shown = isAlt && Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(2)} km` : `${Math.round(v * 100) / 100}`;
  return `${shown}${isAlt && Math.abs(v) < 1000 ? ' m' : ''}`;
};

export function coordinate(w: WorldState, req: OptRequest, sessionId: string): { session: OptRun; sims: Simulation[] } {
  const dir = req.objective.direction;
  const sims: Simulation[] = [];
  const seen = new Set<string>();
  let evaluated = 0, feasibleCount = 0;

  // every candidate is a real recorded run — replayable,
  // comparable, immutable. The session only references them.
  const evaluate = (name: string, iteration: number): Simulation => {
    evaluated++;
    const sim = runScenario(w, persistedParamSpecs(w).concat(), name);
    const feas = feasibilityOf(sim, req);
    const obj = objectiveValue(sim, req.objective.metric);
    sim.opt = { run: sessionId, iteration, feasible: feas.ok, objective: obj, accepted: false, reason: feas.reason };
    sims.push(sim);
    return sim;
  };

  // the full resolved param map the runs actually consume —
  // dedup hashes on the same axes the solver snapshot does
  const baseP = effectiveParams(w);

  const evaluateCandidate = (overrides: Record<string, number>, name: string, iteration: number): Simulation | null => {
    const hash = configHashOf({ ...baseP, ...overrides });
    if (seen.has(hash)) return null;   // already evaluated — never charged twice
    seen.add(hash);
    evaluated++;
    const specs = persistedParamSpecs(w).concat(Object.entries(overrides).map(([k, v]) => setSpec(k, v)));
    const sim = runScenario(w, specs, name);
    const feas = feasibilityOf(sim, req);
    const obj = objectiveValue(sim, req.objective.metric);
    sim.opt = { run: sessionId, iteration, feasible: feas.ok, objective: obj, accepted: false, reason: feas.reason };
    sims.push(sim);
    return sim;
  };

  // ── baseline ──
  const baseline = evaluate('opt — baseline', 0);
  if (baseline.configHash) seen.add(baseline.configHash);
  // the current design point the search walks from
  const current: Record<string, number> = { ...(baseline.configSnapshot ?? {}) };
  const bOpt = baseline.opt!;
  let best: Simulation | null = bOpt.feasible ? baseline : null;
  let bestObj = best ? objectiveValue(best, req.objective.metric) : null;
  if (bOpt.feasible) {
    feasibleCount++;
    bOpt.accepted = true;
    bOpt.reason = `baseline — ${req.objective.label} ${fmtMetric(baseline, req)}`;
  }

  // ── bounded coordinate descent ──
  let step = STEP0;
  let stopReason = 'converged — step below tolerance';
  let iteration = 0;
  outer: while (evaluated < req.budget) {
    iteration++;
    let adopted = false;
    for (const key of req.adjust) {
      for (const sign of [1, -1] as const) {
        if (evaluated >= req.budget) { stopReason = `budget — ${req.budget} evaluations`; break outer; }
        const [lo, hi] = req.bounds[key];
        const v = current[key];
        if (v === undefined) continue;
        const nv = Math.min(hi, Math.max(lo, v * (1 + sign * step)));
        if (Math.abs(nv - v) < 1e-12) continue;
        const cand = evaluateCandidate({ [key]: nv }, `opt ${evaluated} — ${key} ${sign > 0 ? '+' : '−'}${Math.round(step * 100)}%`, iteration);
        if (!cand) continue;   // duplicate — skipped, not charged twice
        if (!cand.opt!.feasible) continue;
        feasibleCount++;
        const obj = cand.opt!.objective;
        const improves = obj !== null && (best === null || bestObj === null || better(obj, bestObj, dir));
        if (improves) {
          cand.opt!.accepted = true;
          cand.opt!.reason = `${cand.opt!.reason} — improves ${req.objective.label} to ${fmtMetric(cand, req)}`;
          current[key] = nv;
          best = cand; bestObj = obj; adopted = true;
        } else {
          cand.opt!.reason = `${cand.opt!.reason} — ${req.objective.label} ${fmtMetric(cand, req)} does not improve on the incumbent`;
        }
      }
    }
    if (!adopted) {
      step /= 2;
      if (step < STEP_MIN) break;
    }
  }
  if (evaluated >= req.budget && stopReason.startsWith('converged')) stopReason = `budget — ${req.budget} evaluations`;
  if (!best) stopReason = 'no feasible candidate in the searched space';

  const session: OptRun = {
    id: sessionId,
    objective: req.objective,
    constraint: req.constraint,
    adjust: req.adjust,
    bounds: req.bounds,
    budget: req.budget,
    baselineId: baseline.id,
    bestId: best?.id,
    evaluated,
    feasible: feasibleCount,
    stopReason,
    ranAt: Date.now(),
  };
  return { session, sims };
}
