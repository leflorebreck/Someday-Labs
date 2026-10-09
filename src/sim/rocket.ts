// ─────────────────────────────────────────────────────────────
// ROCKET — a simplified 1-D vertical-ascent model.
//
//   dh/dt = v
//   dv/dt = (T − ½ρ(h)·v·|v|·Cd·A) / m − g(h)
//   d(prop)/dt = −T / (Isp·g0)      while prop > 0
//
//   m      = dryMass + prop          (mass falls as prop burns)
//   ρ(h)   = ρ0 · e^(−h/H)           exponential atmosphere
//   g(h)   = g0 · (R/(R+h))²         inverse-square gravity
//
// Fixed-step RK4. Deterministic: same params → same numbers.
//
// HONEST LIMITS — this is an exploratory first-pass model:
//   no gravity turn, no staging, no throttle profile, no wind,
//   constant thrust & Isp, 1-D flight only. Reaching an altitude
//   is not reaching orbit. Nothing here is engineering validation.
// ─────────────────────────────────────────────────────────────

import type { Params } from './run';

export const G0 = 9.80665;            // m/s²
const R_E = 6_371_000;                // m
const RHO0 = 1.225;                   // kg/m³ sea level
const SCALE_H = 8_500;                // m — scale height
export const MAX_T = 600;             // s — simulation horizon
export const DT = 0.05;               // s — fixed step

export interface TrajectoryPoint { t: number; h: number; v: number; a: number; m: number; th: number }
export interface RocketMetrics {
  apogee: number;          // m — max altitude reached
  tApogee: number;         // s
  vmax: number;            // m/s
  amax: number;            // m/s²
  tBurnout: number | null; // s — when propellant ran out (null: never burned)
  propUsed: number;        // kg
  duration: number;        // s — simulated flight time
  liftOff: boolean;
  targetAlt: number;       // m — the asked target (0 if none)
  targetMet: boolean;
  termination: 'apogee' | 'impact' | 'did-not-lift' | 'horizon';
}
export interface RocketResult {
  ok: boolean;
  issues: string[];
  solver: string;
  metrics: RocketMetrics;
  points: TrajectoryPoint[];   // downsampled ≤ ~640
}

/** Sensible defaults for a small reusable experimental rocket — SI units. */
export const ROCKET_DEFAULTS: Required<Pick<Params,
  'thrust' | 'isp' | 'dryMass' | 'propMass' | 'diameter' | 'cd' | 'targetAlt' | 'h0' | 'v0' | 'length' | 'stageCount'>> = {
  thrust: 23_000,         // N — T/W ≈ 1.2: the baseline *misses* a 15 km
                          // target so the first experiment has stakes
  isp: 282,               // s — kerolox-ish vacuum figure, honestly labeled
  dryMass: 1_200,         // kg
  propMass: 700,          // kg
  diameter: 1.2,          // m
  cd: 0.45,
  targetAlt: 15_000,      // m
  h0: 0,
  v0: 0,
  length: 18,             // m — display/param record; 1-D sim does not use it
  stageCount: 1,
};

export function validateRocket(p: Params): string[] {
  const issues: string[] = [];
  const need = (k: string) => p[k] === undefined || Number.isNaN(p[k]);
  for (const k of ['thrust', 'isp', 'dryMass', 'propMass', 'diameter', 'cd'])
    if (need(k)) issues.push(`${k} is required`);
  if (issues.length) return issues;
  if (p.thrust < 0) issues.push('thrust cannot be negative');
  if (p.isp <= 0) issues.push('specific impulse must be positive');
  if (p.dryMass <= 0) issues.push('dry mass must be positive');
  if (p.propMass < 0) issues.push('propellant mass cannot be negative');
  if (p.diameter <= 0) issues.push('diameter must be positive');
  if (p.cd < 0) issues.push('drag coefficient cannot be negative');
  if ((p.stageCount ?? 1) !== Math.round(p.stageCount ?? 1) || (p.stageCount ?? 1) < 1)
    issues.push('stage count must be a positive integer');
  if ((p.targetAlt ?? 0) < 0) issues.push('target altitude cannot be negative');
  return issues;
}

const g = (h: number) => G0 * (R_E / (R_E + Math.max(0, h))) ** 2;
const rho = (h: number) => RHO0 * Math.exp(-Math.max(0, h) / SCALE_H);

export function simulateRocket(p: Params): RocketResult {
  const dt = p.dt ?? DT;
  const maxT = p.maxT ?? MAX_T;
  const solver = `RK4 fixed-step dt=${dt}s · exponential atmosphere (H=${SCALE_H / 1000}km) · inverse-square g · 1-D vertical`;
  const issues = validateRocket(p);
  if (dt <= 0 || !Number.isFinite(dt)) issues.push('time step must be positive and finite');
  if (maxT <= 0 || !Number.isFinite(maxT)) issues.push('simulation horizon must be positive and finite');
  const m0 = (p.dryMass ?? 0) + (p.propMass ?? 0);
  const A = p.refArea ?? Math.PI * (p.diameter! / 2) ** 2;
  const metrics: RocketMetrics = {
    apogee: 0, tApogee: 0, vmax: 0, amax: 0, tBurnout: null,
    propUsed: 0, duration: 0, liftOff: false,
    targetAlt: p.targetAlt ?? 0, targetMet: false, termination: 'horizon',
  };
  if (issues.length || m0 <= 0) {
    if (m0 <= 0 && !issues.length) issues.push('total mass must be positive');
    return { ok: false, issues, solver, metrics, points: [] };
  }

  const mdotFull = p.thrust! / (p.isp! * G0);   // kg/s at full thrust
  // state vector: [h, v, prop]
  const deriv = (s: [number, number, number]): [number, number, number] => {
    const [h, v, prop] = s;
    const m = p.dryMass! + prop;
    const th = prop > 0 ? p.thrust! : 0;
    const drag = 0.5 * rho(h) * v * Math.abs(v) * p.cd! * A;
    const a = (th - drag) / m - g(h);
    // linear depletion + clamp: the last step can overshoot by ≤ mdot·dt
    // (2 kg at these settings) — bounded, and prop can never go negative
    const dm = prop > 0 ? -mdotFull : 0;
    return [v, a, dm];
  };

  let s: [number, number, number] = [p.h0 ?? 0, p.v0 ?? 0, p.propMass!];
  const raw: TrajectoryPoint[] = [];
  let t = 0;
  let flew = false;          // ever left the pad
  let burned = false;

  const steps = Math.ceil(maxT / dt);
  for (let i = 0; i < steps; i++) {
    const m = p.dryMass! + s[2];
    const th = s[2] > 0 ? p.thrust! : 0;
    const a0 = (th - 0.5 * rho(s[0]) * s[1] * Math.abs(s[1]) * p.cd! * A) / m - g(s[0]);
    raw.push({ t, h: s[0], v: s[1], a: a0, m, th });
    if (s[0] > 1) flew = true;
    if (s[2] <= 0 && !burned && p.propMass! > 0) { burned = true; metrics.tBurnout = t; }
    metrics.vmax = Math.max(metrics.vmax, s[1]);
    metrics.amax = Math.max(metrics.amax, a0);
    if (s[0] > metrics.apogee) { metrics.apogee = s[0]; metrics.tApogee = t; }

    // termination
    if (flew && s[1] < 0 && s[0] <= (p.h0 ?? 0) + 0.001) { metrics.termination = 'impact'; break; }
    if (flew && s[1] < 0) { metrics.termination = 'apogee'; break; }  // past the top — cut at first negative v
    if (!flew && t > 3 && s[1] <= 0 && s[0] <= (p.h0 ?? 0) + 0.001) { metrics.termination = 'did-not-lift'; break; }

    // classical RK4
    const k1 = deriv(s);
    const k2 = deriv([s[0] + k1[0] * dt / 2, s[1] + k1[1] * dt / 2, s[2] + k1[2] * dt / 2]);
    const k3 = deriv([s[0] + k2[0] * dt / 2, s[1] + k2[1] * dt / 2, s[2] + k2[2] * dt / 2]);
    const k4 = deriv([s[0] + k3[0] * dt, s[1] + k3[1] * dt, s[2] + k3[2] * dt]);
    s = [
      Math.max(0, s[0] + (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]) * dt / 6),
      s[1] + (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]) * dt / 6,
      Math.max(0, s[2] + (k1[2] + 2 * k2[2] + 2 * k3[2] + k4[2]) * dt / 6),
    ];
    t += dt;
  }
  if (!flew && metrics.termination === 'horizon' && metrics.apogee <= 1) metrics.termination = 'did-not-lift';
  if (metrics.termination === 'horizon' && metrics.apogee > metrics.apogee - 0 && t >= MAX_T) metrics.termination = 'horizon';

  metrics.duration = t;
  metrics.liftOff = flew;
  metrics.propUsed = p.propMass! - s[2];
  metrics.targetMet = metrics.targetAlt > 0 && metrics.apogee >= metrics.targetAlt;
  // linear refine of apogee between last two points is overkill — record as is.

  // downsample to ≤640 points for storage + charting
  const stride = Math.max(1, Math.ceil(raw.length / 640));
  const points = raw.filter((_, i) => i % stride === 0 || i === raw.length - 1);
  return { ok: true, issues, solver, metrics, points };
}
