// ─────────────────────────────────────────────────────────────
// MECHANISM — Scotch-yoke kinematics. Closed-form, deterministic:
// no ODE, no integration error, nothing invented. The crank turns
// at constant speed; the slider is the pin's x-coordinate.
//
//   θ(t) = ω t                      crank angle, rad
//   x(t) = r cos θ                  slider position (m) — pin's x
//   v(t) = −r ω sin θ               slider velocity (m/s)
//   a(t) = −r ω² cos θ              slider acceleration (m/s²)
//
//   r = stroke / 2                  the geometry is the constraint
//
// What this model deliberately does NOT do: friction, clearance,
// inertia, torque, stress, vibration. It is a *motion* model —
// the honest label says so.
// ─────────────────────────────────────────────────────────────

import type { Simulation } from '../core/types';

// same shape as Simulation.events / playback's SimEvent — kept local
// so sim never reaches into the motion layer (ADR 0004)
type SimEvent = { t: number; kind: string; detail: string };

export interface MechInput {
  stroke: number;      // slider travel, m  (crank radius = stroke/2)
  rpm: number;         // input speed, revolutions per minute
}

export interface MechResult {
  ok: boolean;
  issues: string[];
  points: NonNullable<Simulation['trajectory']>;
  metrics: Record<string, number | string>;
  events: SimEvent[];
  warnings: string[];
  solver: string;
  modelVersion: number;
}

export const MECH_WARNINGS = [
  'ideal kinematics — constant input speed, rigid members, no clearance, friction, or backlash',
  'no forces — torque at the crank and the slider’s working load are outside this model',
  'the slot fits the pin exactly; a worn yoke would rattle and lose stroke',
];

export function simulateMechanism(input: MechInput): MechResult {
  const res: MechResult = {
    ok: false, issues: [], points: [], metrics: {}, events: [],
    warnings: MECH_WARNINGS,
    solver: 'closed-form Scotch yoke — θ=ωt, x=r·cosθ (constant input speed)',
    modelVersion: 1,
  };
  const stroke = input.stroke;
  const rpm = input.rpm;
  if (!Number.isFinite(stroke) || stroke <= 0) res.issues.push('stroke must be positive — the slider needs travel');
  if (!Number.isFinite(rpm) || rpm <= 0) res.issues.push('crank speed must be positive — nothing moves at 0 rpm');
  if (rpm > 600) res.issues.push('crank speed above 600 rpm is outside this model’s honest range');
  if (res.issues.length) return res;

  const r = stroke / 2;
  const omega = rpm * Math.PI / 30;          // rad/s
  const period = 2 * Math.PI / omega;        // one revolution, s
  const duration = Math.min(2 * period, 10); // two revolutions, capped
  const n = Math.max(60, Math.round(duration * 60));
  const dt = duration / n;

  const vMax = r * omega;
  const aMax = r * omega * omega;

  for (let k = 0; k <= n; k++) {
    const t = k * dt;
    const th = omega * t;
    res.points.push({
      t,
      deg: th * 180 / Math.PI,               // unwrapped — the clock advances monotonically
      om: omega * 180 / Math.PI,
      sx: r * Math.cos(th),                  // slider position from the axle axis
      sv: -r * omega * Math.sin(th),
      sa: -r * omega * omega * Math.cos(th),
    });
  }
  // located events — dead centers (ends of travel) and mid-strokes
  // (peak speed); the record places them, playback seeks them
  const revs = Math.floor(duration / (Math.PI / omega));
  for (let k = 0; k <= revs; k++) {
    const t = k * Math.PI / omega;
    if (t > duration + 1e-9) break;
    res.events.push({ t, kind: 'dead-center', detail: k % 2 ? 'return dead center — slider at minimum extension' : 'forward dead center — slider at maximum extension' });
  }
  for (let k = 0; k <= revs; k++) {
    const t = (k + 0.5) * Math.PI / omega;
    if (t > duration + 1e-9) break;
    res.events.push({ t, kind: 'mid-stroke', detail: 'mid-stroke — peak slider speed' });
  }
  res.events.sort((a, b) => a.t - b.t);

  res.metrics = {
    stroke,
    crankRadius: r,
    rpm,
    omega,
    period,
    vMax,
    aMax,
    cycles: duration / period,
    outcome: 'running',
  };
  res.ok = true;
  return res;
}
