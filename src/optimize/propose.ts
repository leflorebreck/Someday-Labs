// ─────────────────────────────────────────────────────────────
// OPTIMIZATION REQUEST — a typed, bounded search contract.
//
// The interpreter produces an OptGoal; this module resolves it
// against the live model into a concrete OptRequest — objective,
// hard constraint, adjustable params, per-param bounds, budget —
// or returns a clarification instead of guessing.
//
//   "best" here means best feasible candidate FOUND inside the
//   declared bounds — never a global optimum.
// ─────────────────────────────────────────────────────────────

import type { WorldState, OptGoal, Simulation } from '../core/types';
import { effectiveParams, aliasKeys } from '../sim/run';

type Params = Record<string, number>;

export interface OptRequest {
  objective: { metric: string; direction: 'max' | 'min'; label: string };
  constraint?: { metric: string; op: 'at_least' | 'at_most'; value: number; label: string };
  adjust: string[];                        // canonical param keys allowed to move
  bounds: Record<string, [number, number]>;
  budget: number;                          // max candidate evaluations
}

/** conservative — this runs synchronously inside applyIntents */
export const OPT_BUDGET = 12;
export const STEP0 = 0.15;                 // initial relative step per coordinate
export const STEP_MIN = 0.03;              // sweep without gain → halve; below → converged

// objectives that are honestly computable from solver outputs or
// the immutable config snapshot — nothing else may be optimized
export const OBJECTIVES: Record<string, string> = {
  apogee: 'max altitude',
  vmax: 'max velocity',
  amax: 'max acceleration',
  propUsed: 'propellant used',
  totalMass: 'total mass',
  dryMassTotal: 'total dry mass',
  propMassTotal: 'total propellant',
};

// solver settings and the requirement itself are never levers
const NEVER_ADJUST = new Set(['targetAlt', 'stageCount', 'h0', 'v0', 'dt', 'maxT', 'push']);

// per-param sanity floors/ceilings inside the relative bounds —
// search bounds, not physical truth; disclosed on the run record
const HARD_LIMIT: Record<string, [number, number]> = {
  isp: [150, 500],
  cd: [0.05, 1.5],
  diameter: [0.2, 3],
};

/** the objective's value for a recorded run — metrics first,
    then rollups over the immutable config snapshot */
export function objectiveValue(sim: Simulation, metric: string): number | null {
  const snap = sim.configSnapshot ?? {};
  const total = (suffix: string) => {
    let sum = 0, found = false;
    for (const [k, v] of Object.entries(snap)) if (k === suffix || k.endsWith(`.${suffix}`)) { sum += v; found = true; }
    return found ? sum : null;
  };
  if (metric === 'totalMass') {
    const dry = total('dryMass'), prop = total('propMass');
    return dry === null && prop === null ? null : (dry ?? 0) + (prop ?? 0);
  }
  if (metric === 'dryMassTotal') return total('dryMass');
  if (metric === 'propMassTotal') return total('propMass');
  const m = sim.metrics?.[metric];
  if (typeof m === 'number') return m;
  if (metric in snap) return snap[metric];
  return null;
}

/** constraint check against a recorded run — never relaxed by a
    better objective score */
export function constraintVerdict(sim: Simulation, c: NonNullable<OptRequest['constraint']>): { ok: boolean; reason: string } {
  const v = objectiveValue(sim, c.metric);
  if (v === null) return { ok: false, reason: `${c.label} — no value recorded` };
  const ok = c.op === 'at_least' ? v >= c.value : v <= c.value;
  const fmt = (n: number) => Math.abs(n) >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${+n.toFixed(2)}`;
  return ok ? { ok, reason: `${c.label} — holds (${fmt(v)})` }
    : { ok: false, reason: `${c.label} — ${fmt(v)} ${c.op === 'at_least' ? 'below' : 'above'} ${fmt(c.value)}` };
}

/** a candidate may not score its way out of these */
export function feasibilityOf(sim: Simulation, req: OptRequest): { ok: boolean; reason: string } {
  if (sim.status === 'failed') return { ok: false, reason: 'the simulation did not complete' };
  if (sim.metrics?.liftOff === false || sim.metrics?.liftOff === 0)
    return { ok: false, reason: 'never lifted off — thrust below weight' };
  if (req.constraint) {
    const c = constraintVerdict(sim, req.constraint);
    if (!c.ok) return c;
  }
  const snap = sim.configSnapshot ?? {};
  for (const k of req.adjust) {
    const [lo, hi] = req.bounds[k] ?? [-Infinity, Infinity];
    const v = snap[k];
    if (v !== undefined && (v < lo - 1e-9 || v > hi + 1e-9))
      return { ok: false, reason: `${k} ${v} outside declared bounds [${lo}, ${hi}]` };
  }
  return { ok: true, reason: 'constraints hold' };
}

function boundsFor(base: Params, keys: string[]): Record<string, [number, number]> {
  const b: Record<string, [number, number]> = {};
  for (const k of keys) {
    const v = base[k];
    if (v === undefined) continue;
    const stem = k.replace(/^s\d+\./, '');
    const [hLo, hHi] = HARD_LIMIT[stem] ?? [0, Infinity];
    // ±100%/−50% relative band, clamped to the family sanity range
    b[k] = [Math.max(hLo, v * 0.5), Math.min(hHi, v * 2)];
    if (b[k][0] >= b[k][1]) delete b[k];   // no room to move
  }
  return b;
}

/** which params the search may move — the goal's explicit list if
    given, else the honest default set for the objective, else a
    bounded subset of the model's numeric params */
function adjustablesFor(goal: OptGoal, base: Params, objective: string): string[] {
  const live = (k: string) => k in base && !NEVER_ADJUST.has(k.replace(/^s\d+\./, ''));
  if (goal.adjust?.length) {
    const keys = goal.adjust.filter(live);
    if (keys.length) return keys;
  }
  const stages = [1, 2, 3].filter((i) => `s${i}.thrust` in base);
  const per = (stem: string) => stages.map((i) => `s${i}.${stem}`).filter(live);
  if (/apogee|vmax|amax/.test(objective)) return [...per('thrust'), ...per('propMass')];
  if (/Mass|propUsed/.test(objective)) return [...per('dryMass'), ...per('propMass')];
  // generic: a bounded slice of the live numeric params
  return Object.keys(base).filter(live).slice(0, 8);
}

/** OptGoal → OptRequest. Missing pieces ask, never guess. */
export function resolveOptRequest(w: WorldState, goal: OptGoal): { request?: OptRequest; clarify?: string } {
  const base = effectiveParams(w);
  if (!Object.keys(base).length) return { clarify: 'there is no model here to optimize yet' };

  let objective = goal.objective;
  const constraint = goal.constraint
    ? { ...goal.constraint, label: goal.constraint.metric === 'apogee' ? `reach ${goal.constraint.value >= 1000 ? `${goal.constraint.value / 1000} km` : `${goal.constraint.value} m`}` : goal.constraint.metric }
    : undefined;

  // "optimize to reach 40 km" — the altitude is a hard constraint;
  // the honest default objective is least propellant to get there.
  // A bare "optimize" with neither → ask, don't guess.
  if (!objective && constraint?.metric === 'apogee')
    objective = { metric: 'propUsed', direction: 'min' };
  if (!objective)
    return { clarify: 'optimize for what — altitude, mass, propellant? Say "optimize for altitude" or "find the lightest design that reaches 30 km".' };
  if (!OBJECTIVES[objective.metric] && !(objective.metric in base))
    return { clarify: `"${objective.metric}" isn't a quantity this model computes — supported: ${Object.keys(OBJECTIVES).join(', ')}` };

  const adjust = adjustablesFor(goal, base, objective.metric);
  if (!adjust.length) return { clarify: 'no adjustable parameters in this configuration' };

  const bounds = boundsFor(base, adjust);
  const movable = adjust.filter((k) => k in bounds);
  if (!movable.length) return { clarify: 'no adjustable parameters inside their bounds' };

  const label = objective.metric === 'apogee' ? 'highest altitude'
    : objective.metric === 'propUsed' ? 'least propellant'
    : objective.metric === 'totalMass' ? 'lightest vehicle'
    : objective.metric === 'vmax' ? 'highest velocity'
    : objective.metric === 'amax' ? 'lowest/highest acceleration'
    : `${objective.direction === 'min' ? 'least' : 'most'} ${objective.metric}`;

  return {
    request: {
      objective: { ...objective, label },
      constraint,
      adjust: movable,
      bounds,
      budget: OPT_BUDGET,
    },
  };
}

// aliasKeys is used here for 'adjust' parsing upstream — re-export
// so the intent layer has one import site
export { aliasKeys };
