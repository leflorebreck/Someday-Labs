// ─────────────────────────────────────────────────────────────
// CHAIR TIP — an analytical rigid-body topple, honestly scoped.
//
//   uniform rectangular block, height H × depth D, mass m
//   pivot: fixed rear-bottom edge (no sliding)
//   COM: geometric center + stated forward offset (D/2 + com, H/2)
//   inertia: uniform box about its COM + parallel axis to the pivot
//            I = m(H² + D²)/12 + m·(x₀² + y₀²)
//   θ̈ = (mg/I)·(y₀·sinθ − x₀·cosθ), x₀=D/2+com, y₀=H/2
//   balance angle θ* = atan(x₀/y₀) — past it, gravity drives the fall
//
// What is NOT modeled — and the record says so:
//   floor compliance, friction, sliding, leg detail, impacts,
//   rebound, and rocking oscillation. Contact is terminal: past
//   the balance angle the chair ends flat at θ = 90°; short of it
//   the chair falls back to θ = 0 and stops there (no bounce).
// ─────────────────────────────────────────────────────────────

import { EXPERIMENT_MODEL_VERSION } from './experiment';

export interface ChairConfig {
  mass: number;        // kg
  height: number;      // m — full height, top of back to floor
  depth: number;       // m — front-to-back at the base
  width?: number;      // m — presentation only; the model is planar
  push: number;        // rad/s — initial angular velocity of the shove.
                       //   negative = 'auto': resolve to just past the
                       //   tipping threshold ("until it falls")
  tilt?: number;       // deg — initial lean backward, 0 = upright release
  com?: number;        // m — COM offset forward of geometric center (+ front / − rear)
  dt?: number;
  maxT?: number;
}

export interface TipPoint { t: number; deg: number; om: number }
export interface TipEvent { t: number; kind: 'release' | 'balance' | 'impact' | 'recovered' | 'rest'; detail: string }
export interface TipResult {
  ok: boolean;
  issues: string[];
  solver: string;
  modelVersion: number;
  metrics: Record<string, number | string | boolean | null>;
  events: TipEvent[];
  points: TipPoint[];
  warnings: string[];
}

export const CHAIR_WARNINGS = [
  'uniform-block approximation — the chair is treated as one rigid box; its center of mass may be stated off-center',
  'pivot is fixed — no sliding, no floor compliance, no leg geometry in the dynamics',
  'contact is terminal — no rebound, no rocking oscillation, no energy loss model',
];

/** solver call counter — the test hook proving playback/seek/scrub
    never touch the solver: those paths sample the record, period. */
export const TIP_CALLS = { n: 0 };

export function simulateTip(c: ChairConfig): TipResult {
  TIP_CALLS.n++;
  const dt = c.dt ?? 0.002, maxT = c.maxT ?? 6;
  const H = c.height, D = c.depth, m = c.mass;
  const tilt = c.tilt ?? 0;
  const com = c.com ?? 0;
  const issues: string[] = [];
  if (!(H > 0)) issues.push('height must be positive');
  if (!(D > 0)) issues.push('depth must be positive');
  if (!(m > 0)) issues.push('mass must be positive');
  if (!(tilt >= 0 && tilt < 90)) issues.push(`initial tilt must be 0–89° (got ${tilt}°) — the model only leans backward from upright`);
  const x0 = D / 2 + com, y0 = H / 2;
  if (!(x0 > 0)) issues.push(`center of mass ${com} m forward puts it behind the rear edge — the chair falls backward unassisted, outside this model`);
  if (!(x0 <= D + 0.05)) issues.push(`center of mass ${com} m forward is ahead of the front face — the chair would tip forward unassisted, outside this model`);
  const solver = `topple-rk4 — rigid uniform block, fixed pivot edge, terminal contact · model v${EXPERIMENT_MODEL_VERSION}`;
  if (issues.length) return { ok: false, issues, solver, modelVersion: EXPERIMENT_MODEL_VERSION, metrics: {}, events: [], points: [], warnings: CHAIR_WARNINGS };

  const g = 9.80665;
  // uniform box about its own COM + parallel-axis shift to the pivot edge
  const I = (m * (H * H + D * D)) / 12 + m * (x0 * x0 + y0 * y0);
  const thetaStar = Math.atan2(x0, y0);          // balance angle, rad
  const thetaImpact = Math.PI / 2;               // flat on its back
  const th0 = tilt * Math.PI / 180;
  const acc = (th: number) => (m * g / I) * (y0 * Math.sin(th) - x0 * Math.cos(th));

  // the push needed to carry the COM over the pivot — energy check,
  // declared in metrics so "will it fall" is answered before time-stepping.
  // U(θ) ∝ x₀·sinθ + y₀·cosθ; the peak sits at θ* where the COM is at ρ.
  const rho = Math.hypot(x0, y0);
  const dE = m * g * Math.max(0, rho - (x0 * Math.sin(th0) + y0 * Math.cos(th0)));
  const omMin = Math.sqrt(Math.max(0, (2 * dE) / I));   // rad/s — minimum tipping push from this lean
  const auto = c.push < 0;                               // 'until it falls' → just past the threshold
  const om0 = auto ? omMin * 1.15 : c.push;
  const push = +om0.toFixed(4);

  let th = th0, om = om0, t = 0;
  const points: TipPoint[] = [{ t: 0, deg: +tilt.toFixed(3), om: +(om0 * 180 / Math.PI).toFixed(3) }];
  const events: TipEvent[] = [];
  if (tilt > 0) events.push({ t: 0, kind: 'release', detail: `released leaning at ${tilt.toFixed(1)}°` });
  if (th0 >= thetaStar) events.push({ t: 0, kind: 'balance', detail: `starts past the balance point (${(thetaStar * 180 / Math.PI).toFixed(1)}°) — gravity finishes it` });
  let crossed = th0 >= thetaStar;
  const rk = (th: number, om: number, dt: number) => {
    const k1v = acc(th), k1x = om;
    const k2v = acc(th + k1x * dt / 2), k2x = om + k1v * dt / 2;
    const k3v = acc(th + k2x * dt / 2), k3x = om + k2v * dt / 2;
    const k4v = acc(th + k3x * dt), k4x = om + k3v * dt;
    return [th + (dt / 6) * (k1x + 2 * k2x + 2 * k3x + k4x), om + (dt / 6) * (k1v + 2 * k2v + 2 * k3v + k4v)] as const;
  };

  let outcome: 'fell' | 'recovered' | 'timeout' = 'timeout';
  let tipT: number | null = null, omImpact: number | null = null;
  let steps = 0;
  const maxSteps = Math.ceil(maxT / dt);          // hard bound — no unbounded runs
  while (t < maxT && steps < maxSteps) {
    const [nth, nom] = rk(th, om, dt);
    t += dt; steps++;
    if (!crossed && nth > thetaStar) {
      crossed = true;
      events.push({ t: +t.toFixed(4), kind: 'balance', detail: `center of mass passed the pivot at ${(thetaStar * 180 / Math.PI).toFixed(1)}° — past the point of no return` });
    }
    if (nth >= thetaImpact) {
      // interpolate the exact impact time — honest event timing
      const f = (thetaImpact - th) / (nth - th);
      tipT = +(t - dt + f * dt).toFixed(4);
      omImpact = +(om + f * (nom - om)).toFixed(4);
      events.push({ t: tipT, kind: 'impact', detail: 'flat on its back — contact is terminal in this model' });
      points.push({ t: tipT, deg: 90, om: +(omImpact * 180 / Math.PI).toFixed(3) });
      th = thetaImpact; om = 0; outcome = 'fell';
      break;
    }
    if (nth <= 0 && nom < 0 && t > 1e-6) {
      // back on its feet — feet contact the floor, modeled as a
      // hard stop: no rebound, no rocking
      const f = -th / (nth - th);
      const tHit = +(t - dt + f * dt).toFixed(4);
      points.push({ t: tHit, deg: 0, om: 0 });
      events.push({ t: tHit, kind: 'recovered', detail: `${auto ? 'auto push' : `push ${push.toFixed(2)} rad/s`} short of ${omMin.toFixed(2)} needed — rocks back onto its feet (contact is terminal)` });
      outcome = 'recovered';
      break;
    }
    th = nth; om = nom;
    if (steps % 12 === 0)
      points.push({ t: +t.toFixed(4), deg: +(th * 180 / Math.PI).toFixed(3), om: +(om * 180 / Math.PI).toFixed(3) });
  }
  if (outcome === 'fell') events.push({ t: tipT!, kind: 'rest', detail: 'at rest — the model does not continue past first contact' });

  const metrics: TipResult['metrics'] = {
    outcome,
    tipT, omImpact,
    // top-edge impact speed — the top of the backrest travels radius H
    // about the pivot; v = ω·r, m/s. Only real when the fall completed.
    vTopImpact: omImpact != null ? +(omImpact * H).toFixed(3) : null,
    thetaStar: +(thetaStar * 180 / Math.PI).toFixed(2),
    push, pushAuto: auto || undefined,
    pushMin: +omMin.toFixed(3),
    tilt: +tilt.toFixed(2), com: +com.toFixed(3),
    mass: m, height: H, depth: D,
    duration: +t.toFixed(3),
    termination: outcome === 'fell' ? 'impact' : outcome === 'recovered' ? 'returned upright' : 'timeout — still rocking',
  };
  return { ok: true, issues, solver, modelVersion: EXPERIMENT_MODEL_VERSION, metrics, events, points, warnings: CHAIR_WARNINGS };
}
