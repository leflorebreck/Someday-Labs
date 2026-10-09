// ─────────────────────────────────────────────────────────────
// CHAIR TIP — an analytical rigid-body topple, honestly scoped.
//
//   uniform rectangular block, height H × depth D, mass m
//   pivot: fixed rear-bottom edge (no sliding)
//   COM at geometric center → (D/2, H/2) above/forward of pivot
//   inertia about the pivot edge: I = m(H² + D²)/3
//   θ̈ = (mg/I)·(y₀·sinθ − x₀·cosθ), x₀=D/2, y₀=H/2
//   balance angle θ* = atan(D/H) — past it, gravity drives the fall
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
  push: number;        // rad/s — initial angular velocity of the shove
  dt?: number;
  maxT?: number;
}

export interface TipPoint { t: number; deg: number; om: number }
export interface TipEvent { t: number; kind: 'balance' | 'impact' | 'recovered' | 'rest'; detail: string }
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
  'uniform-block approximation — the chair is treated as one rigid box with its mass centered',
  'pivot is fixed — no sliding, no floor compliance, no leg geometry in the dynamics',
  'contact is terminal — no rebound, no rocking oscillation, no energy loss model',
];

export function simulateTip(c: ChairConfig): TipResult {
  const dt = c.dt ?? 0.002, maxT = c.maxT ?? 6;
  const H = c.height, D = c.depth, m = c.mass;
  const issues: string[] = [];
  if (!(H > 0)) issues.push('height must be positive');
  if (!(D > 0)) issues.push('depth must be positive');
  if (!(m > 0)) issues.push('mass must be positive');
  const solver = `topple-rk4 — rigid uniform block, fixed pivot edge, terminal contact · model v${EXPERIMENT_MODEL_VERSION}`;
  if (issues.length) return { ok: false, issues, solver, modelVersion: EXPERIMENT_MODEL_VERSION, metrics: {}, events: [], points: [], warnings: CHAIR_WARNINGS };

  const g = 9.80665;
  const x0 = D / 2, y0 = H / 2;
  const I = (m * (H * H + D * D)) / 3;
  const thetaStar = Math.atan2(x0, y0);          // balance angle, rad
  const thetaImpact = Math.PI / 2;               // flat on its back
  const acc = (th: number) => (m * g / I) * (y0 * Math.sin(th) - x0 * Math.cos(th));

  // the push needed to carry the COM over the pivot — energy check,
  // declared in metrics so "will it fall" is answered before time-stepping
  const rho = Math.hypot(x0, y0);
  const dH = rho - y0;                            // COM rise to the balance point
  const pushMin = Math.sqrt((2 * m * g * dH) / I);  // rad/s — minimum tipping push

  let th = 0, om = c.push, t = 0;
  const points: TipPoint[] = [{ t: 0, deg: 0, om: om * 180 / Math.PI }];
  const events: TipEvent[] = [];
  let crossed = false;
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
  while (t < maxT) {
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
      events.push({ t: tHit, kind: 'recovered', detail: `push ${c.push.toFixed(2)} rad/s < ${pushMin.toFixed(2)} needed — rocks back onto its feet (contact is terminal)` });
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
    thetaStar: +(thetaStar * 180 / Math.PI).toFixed(2),
    push: c.push, pushMin: +pushMin.toFixed(3),
    mass: m, height: H, depth: D,
    duration: +t.toFixed(3),
    termination: outcome === 'fell' ? 'impact' : outcome === 'recovered' ? 'returned upright' : 'timeout — still rocking',
  };
  return { ok: true, issues, solver, modelVersion: EXPERIMENT_MODEL_VERSION, metrics, events, points, warnings: CHAIR_WARNINGS };
}
