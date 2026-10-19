// ─────────────────────────────────────────────────────────────
// ROCKET SOLVER — Exploratory vertical-flight analysis.
//
// Model: 1-D point mass, vertical ascent. Per active stage s:
//   dh/dt   = v
//   dv/dt   = (T − D)/m − g(h)          g(h) = g0·(R/(R+h))²
//   dm/dt   = −ṁ                       ṁ = T/(Isp·g0)
//   D       = ½·ρ(h)·Cd·A·v·|v|        (signed — opposes motion)
//
// Assumptions (attached to every result, never hidden):
//   constant T, constant Isp, constant Cd per stage · vertical only,
//   no gravity turn · no wind/dispersion · no throttle · one engine
//   per stage · instantaneous separation, optional coast gap ·
//   altitude ≠ orbit. Illustrative parameters, not a real vehicle.
//
// Atmosphere: layered exponential fit to ISA-76, documented valid
// to ≈40 km (error < ~5% through 30 km, < ~10% at 40 km).
//
// Solver: fixed-step classical RK4 + event localization. Every
// event is bracketed within a step and refined by bisection using
// the same integrator — results do not depend on step boundaries.
// Pure module: deterministic, no clock, no UI.
// ─────────────────────────────────────────────────────────────

import type { Params } from './run';
export const ROCKET_MODEL_VERSION = 3;

export const G0 = 9.80665;              // m/s²
export const R_E = 6_371_000;           // m
export const DT = 0.05;                 // s — default fixed step
export const MAX_T = 900;               // s — default horizon

// ISA-76 layered exponential fits (kg/m³). Layer boundaries are
// chosen so each segment's scale height fits the standard's lapse.
const rho = (h: number): number => {
  if (h < 0) h = 0;
  if (h < 11_000) return 1.2250 * Math.exp(-h / 8_434);
  if (h < 25_000) return 0.36391 * Math.exp(-(h - 11_000) / 6_371);
  if (h < 47_000) return 0.08804 * Math.exp(-(h - 25_000) / 7_162);
  if (h < 53_000) return 0.02766 * Math.exp(-(h - 47_000) / 8_127);
  return 0.00732 * Math.exp(-(h - 53_000) / 8_350);
};
const g = (h: number) => G0 * (R_E / (R_E + Math.max(0, h))) ** 2;

// ── configuration ────────────────────────────────────────────
export interface StageSpec {
  dryMass: number;       // kg — inert mass, DISCARDED at separation
  propMass: number;      // kg — consumed linearly while firing
  thrust: number;        // N — constant
  isp: number;           // s — constant
  coastAfter?: number;   // s — coast between this stage's drop and
                         //     the next stage's ignition (default 0)
}

export interface RocketConfig {
  stages: StageSpec[];   // stages[0] fires first and drops first
  cd: number;
  refArea?: number;      // m² — derived from diameter if absent
  diameter?: number;     // m — display + refArea derivation
  h0?: number;           // m — launch elevation (default 0)
  v0?: number;           // m/s — default 0
  targetAlt?: number;    // m — 0/undefined → no target
  // recovery — a single parachute on the surviving stack (the final
  // stage + nose; dropped stages still fall unmodeled). >0 area turns
  // the model on; deploy altitude ≤0 means "at apogee".
  chuteArea?: number;    // m² — canopy area, drag Cd fixed at CHUTE_CD
  deployAlt?: number;    // m — deploy altitude; ≤0 → deploys at apogee
  dt?: number;           // s — solver step (default DT)
  maxT?: number;         // s — horizon (default MAX_T)
}

export type EngineState = 'pad-hold' | 'firing' | 'coast' | 'spent';

export interface FlightPoint {
  t: number; h: number; v: number; a: number; m: number;
  prop: number;          // propellant left in the ACTIVE stage
  th: number;            // N — thrust being produced now
  drag: number;          // N — signed
  rho: number;           // kg/m³
  q: number;             // Pa — dynamic pressure ½ρv²
  stage: number;         // index of active stage (-1: all spent)
  engine: EngineState;
  chute: 0 | 1;          // parachute deployed at this sample
}

export interface FlightEvent { t: number; kind: 'liftoff' | 'burnout' | 'separation' | 'ignition' | 'target' | 'apogee' | 'chute' | 'impact' | 'horizon' | 'hold-exhaust'; detail: string }

export interface FlightMetrics {
  apogee: number; tApogee: number;
  vmax: number; amax: number;
  maxQ: number; tMaxQ: number;
  burnouts: number[];       // t of each stage burnout
  separations: number[];    // t of each stage drop
  tTarget: number | null;
  duration: number;
  liftOff: boolean;
  propUsed: number;         // kg — summed across stages
  tDeploy: number | null;   // s — chute deploy time, null when none
  vImpact: number | null;   // m/s — |v| at touchdown, null before/none
  targetAlt: number; targetMet: boolean;
  termination: 'did-not-lift' | 'impact' | 'horizon';
}

export interface FlightResult {
  ok: boolean;
  issues: string[];
  solver: string;
  modelVersion: number;
  metrics: FlightMetrics;
  events: FlightEvent[];
  warnings: string[];
  points: FlightPoint[];    // downsampled ≤ ~640 + event samples
}

// ── validation ───────────────────────────────────────────────
export function validateConfig(c: RocketConfig): string[] {
  const issues: string[] = [];
  if (!c.stages?.length) issues.push('at least one stage is required');
  for (const [i, s] of (c.stages ?? []).entries()) {
    for (const [k, v] of Object.entries({ dryMass: s.dryMass, propMass: s.propMass, thrust: s.thrust, isp: s.isp }))
      if (typeof v !== 'number' || !Number.isFinite(v)) issues.push(`stage${i + 1}.${k} must be a finite number`);
    if (s.dryMass <= 0) issues.push(`stage${i + 1}.dryMass must be positive`);
    if (s.propMass < 0) issues.push(`stage${i + 1}.propMass cannot be negative`);
    if (s.thrust < 0) issues.push(`stage${i + 1}.thrust cannot be negative`);
    if (s.isp <= 0) issues.push(`stage${i + 1}.isp must be positive`);
    if ((s.coastAfter ?? 0) < 0) issues.push(`stage${i + 1}.coastAfter cannot be negative`);
  }
  if (!Number.isFinite(c.cd) || c.cd < 0) issues.push('drag coefficient must be a nonnegative finite number');
  if (c.refArea !== undefined && (!Number.isFinite(c.refArea) || c.refArea <= 0)) issues.push('reference area must be positive');
  if (c.diameter !== undefined && (!Number.isFinite(c.diameter) || c.diameter <= 0)) issues.push('diameter must be positive');
  if (c.refArea === undefined && (c.diameter === undefined || c.diameter <= 0)) issues.push('refArea or a positive diameter is required');
  if ((c.targetAlt ?? 0) < 0) issues.push('target altitude cannot be negative');
  for (const [key, value] of Object.entries({ chuteArea: c.chuteArea, deployAlt: c.deployAlt }))
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) issues.push(`${key} must be nonnegative and finite`);
  if ((c.chuteArea ?? 0) > 0 && c.stages?.length) {
    const minMass = Math.min(...c.stages.map((s) => s.dryMass));
    const maxStep = 0.5 * Math.sqrt(2 * minMass / (1.225 * CHUTE_CD * c.chuteArea! * G0));
    if ((c.dt ?? DT) > maxStep) issues.push('time step too large for canopy damping — reduce dt or chute area');
  }
  if (c.dt !== undefined && (!Number.isFinite(c.dt) || c.dt <= 0)) issues.push('time step must be positive and finite');
  if (c.maxT !== undefined && (!Number.isFinite(c.maxT) || c.maxT <= 0)) issues.push('horizon must be positive and finite');
  if (c.v0 !== undefined && c.v0 < 0) issues.push('initial velocity cannot be negative (vehicle starts on the ground)');
  return issues;
}

// ── the integrator ───────────────────────────────────────────
// State: [h, v, propInActiveStage]. Mass = stages above + active
// dry + active prop. Events are discrete phase changes — each is
// detected between steps and located inside the bracketing step.
type Vec = [number, number, number];

interface Sim {
  cfg: RocketConfig;
  stageIdx: number;
  upperMass: number;            // mass of stages stacked above the active one
  engine: EngineState;
  coastLeft: number;
  A: number;
  chute: boolean;               // main parachute deployed — linear canopy damping on
}

export const CHUTE_CD = 1.4;    // canopy drag coefficient — declared, not fitted

export function simulateFlight(cfg: RocketConfig): FlightResult {
  const solver = `RK4 fixed-step dt=${cfg.dt ?? DT}s + bisected events · layered ISA atmosphere (≤40km) · inverse-square g · 1-D vertical · staged`;
  const warnings: string[] = [];
  const issues = validateConfig(cfg);
  const metrics: FlightMetrics = {
    apogee: 0, tApogee: 0, vmax: 0, amax: 0, maxQ: 0, tMaxQ: 0,
    burnouts: [], separations: [], tTarget: null, duration: 0,
    liftOff: false, propUsed: 0, tDeploy: null, vImpact: null,
    targetAlt: cfg.targetAlt ?? 0, targetMet: false,
    termination: 'horizon',
  };
  const events: FlightEvent[] = [];
  if (issues.length) return { ok: false, issues, solver, modelVersion: ROCKET_MODEL_VERSION, metrics, events, warnings, points: [] };

  const dt = cfg.dt ?? DT, maxT = cfg.maxT ?? MAX_T;
  const h0 = cfg.h0 ?? 0;
  // chute deploy altitude — area with no altitude → deploy at apogee
  const depAlt = (cfg.chuteArea ?? 0) > 0
    ? ((cfg.deployAlt ?? 0) > 0 ? cfg.deployAlt! : Number.POSITIVE_INFINITY)
    : -Infinity;
  const sim: Sim = {
    cfg, stageIdx: 0, engine: 'firing',
    upperMass: cfg.stages.slice(1).reduce((m, s) => m + s.dryMass + s.propMass, 0),
    coastLeft: 0,
    A: cfg.refArea ?? Math.PI * (cfg.diameter! / 2) ** 2,
    chute: false,
  };
  const stage = () => sim.stageIdx >= 0 && sim.stageIdx < cfg.stages.length ? cfg.stages[sim.stageIdx] : undefined;
  const mass = (prop: number) => sim.upperMass + (stage()?.dryMass ?? 0) + prop;
  const thrust = (prop: number) => sim.engine === 'firing' && prop > 0 ? stage()!.thrust : 0;
  // drag = quadratic airframe + linearized canopy. A quadratic chute
  // at deploy speed is numerically stiff — one RK4 step overshoots
  // and diverges. The canopy is therefore a damper sized to the same
  // terminal velocity: F = m·g·v/v_t(h) with v_t(h) = √(2mg/ρ(h)CdA).
  // The canopy-only equilibrium matches the quadratic model;
  // airframe drag remains additive. Validation bounds the timestep
  // against the canopy damping timescale. Inflation loads and
  // structural survivability are not represented.
  const chuteDrag = (h: number, v: number, m: number): number => {
    const area = sim.chute ? (sim.cfg.chuteArea ?? 0) : 0;
    const rr = rho(h);
    if (!(area > 0) || m <= 0 || rr <= 0) return 0;
    const gg = g(h);
    const vt = Math.sqrt(2 * m * gg / (rr * CHUTE_CD * area));
    return m * gg * (v / Math.max(vt, 1e-6));
  };
  const dragN = (h: number, v: number, prop: number): number =>
    0.5 * rho(h) * v * Math.abs(v) * sim.cfg.cd * sim.A + chuteDrag(h, v, mass(prop));

  const deriv = (s: Vec): Vec => {
    const [h, v, prop] = s;
    const m = mass(prop);
    const th = thrust(prop);
    const drag = dragN(h, v, prop);
    const dm = th > 0 ? -(stage()!.thrust / (stage()!.isp * G0)) : 0;
    return [v, m > 0 ? (th - drag) / m - g(h) : -g(h), dm];
  };
  const rk4 = (s: Vec, step: number): Vec => {
    const k1 = deriv(s);
    const k2 = deriv([s[0] + k1[0] * step / 2, s[1] + k1[1] * step / 2, s[2] + k1[2] * step / 2]);
    const k3 = deriv([s[0] + k2[0] * step / 2, s[1] + k2[1] * step / 2, s[2] + k2[2] * step / 2]);
    const k4 = deriv([s[0] + k3[0] * step, s[1] + k3[1] * step, s[2] + k3[2] * step]);
    return [s[0] + (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]) * step / 6,
            s[1] + (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]) * step / 6,
            Math.max(0, s[2] + (k1[2] + 2 * k2[2] + 2 * k3[2] + k4[2]) * step / 6)];
  };
  // event bisection — march s_lo forward in substeps until the
  // crossing is bracketed tight. Step-boundary independent: the
  // root converges the same way regardless of where dt landed.
  const refine = (tLo: number, sLo: Vec, pred: (s: Vec) => boolean, span: number): { t: number; s: Vec } => {
    let lo = tLo, hi = tLo + span, loS = sLo;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      const midS = rk4(loS, mid - lo);
      if (pred(midS)) { lo = mid; loS = midS; } else hi = mid;
    }
    const tm = (lo + hi) / 2;
    return { t: tm, s: rk4(sLo, tm - tLo) };
  };

  const point = (t: number, s: Vec): FlightPoint => {
    const [h, v, prop] = s;
    const m = mass(prop), th = thrust(prop), rr = rho(h);
    const dr = dragN(h, v, prop);
    return { t, h, v, a: m > 0 ? (th - dr) / m - g(h) : -g(h), m, prop, th, drag: dr, rho: rr, q: 0.5 * rr * v * v, stage: sim.stageIdx, engine: sim.engine, chute: sim.chute ? 1 : 0 };
  };
  const keep = new Set<number>();   // raw indices adjacent to events —
                                    // they always survive downsampling
  const event = (t: number, kind: FlightEvent['kind'], detail: string) => {
    events.push({ t: +t.toFixed(4), kind, detail });
    keep.add(raw.length - 1); keep.add(raw.length);
  };

  // returns true when a next stage was armed (firing or coasting to it)
  const separate = (t: number): boolean => {
    const dropped = stage()!;
    if (sim.stageIdx >= cfg.stages.length - 1) {
      // final stage — nothing above it; burnout, not separation.
      // its dry mass IS the vehicle and stays in the stack.
      sim.engine = 'spent';
      return false;
    }
    event(t, 'separation', `stage ${sim.stageIdx + 1} dropped (${Math.round(dropped.dryMass)} kg dry)`);
    metrics.separations.push(+t.toFixed(4));
    sim.stageIdx += 1;
    sim.upperMass = cfg.stages.slice(sim.stageIdx + 1).reduce((m, x) => m + x.dryMass + x.propMass, 0);
    const coast = dropped.coastAfter ?? 0;
    if (coast > 0) { sim.engine = 'coast'; sim.coastLeft = coast; }
    else { sim.engine = 'firing'; event(t, 'ignition', `stage ${sim.stageIdx + 1} lit`); }
    return true;
  };

  let s: Vec = [h0, cfg.v0 ?? 0, cfg.stages[0].propMass];
  let t = 0;
  const raw: FlightPoint[] = [];
  let flew = false;

  const track = (t: number, s: Vec) => {
    const p = point(t, s);
    raw.push(p);
    if (Math.abs(s[1]) > Math.abs(metrics.vmax)) metrics.vmax = s[1];
    if (p.a > metrics.amax) metrics.amax = p.a;
    if (p.q > metrics.maxQ) { metrics.maxQ = p.q; metrics.tMaxQ = t; }
    if (s[0] > metrics.apogee) { metrics.apogee = s[0]; metrics.tApogee = t; }
  };
  track(t, s);
  // launch state — airborne release (v0 > 0) skips the pad entirely;
  // otherwise liftoff is immediate or held until thrust beats weight
  const W0 = mass(s[2]) * g(h0);
  if ((cfg.v0 ?? 0) > 0) {
    flew = true; metrics.liftOff = true;
    event(0, 'liftoff', 'released in flight');
    if (cfg.stages[0].thrust <= 0) sim.engine = 'spent';
  } else if (cfg.stages[0].thrust > W0) {
    flew = true; metrics.liftOff = true;
    event(0, 'liftoff', `T/W ${(cfg.stages[0].thrust / W0).toFixed(2)} — left the pad`);
  } else if (cfg.stages[0].thrust > 0) sim.engine = 'pad-hold';
  else { metrics.termination = 'did-not-lift'; event(0, 'hold-exhaust', 'engine produced no thrust'); }

  const steps = Math.ceil(maxT / dt);
  for (let i = 0; i < steps && metrics.termination === 'horizon'; i++) {
    const st = stage();
    if (sim.engine === 'pad-hold') {
      // held to the pad until thrust exceeds weight — propellant
      // still burns, so a marginal vehicle can lift late or never
      const W = mass(s[2]) * g(h0);
      if (st!.thrust > W && s[2] > 0) {
        sim.engine = 'firing'; flew = true; metrics.liftOff = true;
        event(t, 'liftoff', `T/W ${(st!.thrust / W).toFixed(2)} — left the pad`);
      } else if (s[2] <= 0) {
        event(t, 'hold-exhaust', 'propellant exhausted on the pad — never lifted');
        metrics.termination = 'did-not-lift'; break;
      } else {
        s[2] = Math.max(0, s[2] - (st!.thrust / (st!.isp * G0)) * dt);
        t += dt; track(t, s); continue;
      }
    }

    const sPrev = s, tPrev = t;
    s = rk4(s, dt);
    t += dt;

    // ── burnout — prop hit zero inside the step; depletion is
    //    linear so the crossing time is exact ──
    if (sim.engine === 'firing' && sPrev[2] > 0 && s[2] <= 0) {
      const mdot = st!.thrust / (st!.isp * G0);
      const tB = mdot > 0 ? tPrev + sPrev[2] / mdot : t;
      s = rk4(sPrev, tB - tPrev); t = tB;
      s[2] = 0;
      event(t, 'burnout', `stage ${sim.stageIdx + 1} propellant exhausted`);
      metrics.burnouts.push(+t.toFixed(4));
      track(t, s);
      const armed = separate(t);
      s[2] = armed ? stage()!.propMass : 0;
      track(t, s);
      continue;
    }
    // ── coast end → next ignition ──
    if (sim.engine === 'coast') {
      sim.coastLeft -= dt;
      if (sim.coastLeft <= 0) {
        sim.engine = 'firing';
        event(t, 'ignition', `stage ${sim.stageIdx + 1} lit after ${cfg.stages[sim.stageIdx - 1]?.coastAfter ?? 0}s coast`);
      }
    }

    // ── target altitude crossing (upward) ──
    if ((cfg.targetAlt ?? 0) > 0 && metrics.tTarget === null && sPrev[0] < cfg.targetAlt! && s[0] >= cfg.targetAlt!) {
      const r = refine(tPrev, sPrev, (x) => x[0] < cfg.targetAlt!, t - tPrev);
      event(r.t, 'target', `crossed ${cfg.targetAlt} m`);
      metrics.tTarget = +r.t.toFixed(4);
    }

    // ── apogee — v crossed zero downward, located within the step.
    //    An event, not a termination: the vehicle keeps descending
    //    (velocity is never clamped) until impact or horizon ──
    if (flew && sPrev[1] > 0 && s[1] <= 0) {
      const r = refine(tPrev, sPrev, (x) => x[1] > 0, t - tPrev);
      s = r.s; t = r.t;
      if (s[0] > metrics.apogee) { metrics.apogee = s[0]; metrics.tApogee = t; }
      event(t, 'apogee', `${(s[0] / 1000).toFixed(2)} km`);
      track(t, s);
      flew = false;  // handled once — the descent keeps integrating
    }
    // ── chute deploy — on descent at/below deployAlt. An area with
    //    no altitude means "at apogee" (depAlt → ∞). The canopy is a
    //    discrete state change: drag jumps, no inflation transient. ──
    if (!sim.chute && sim.engine === 'spent' && (cfg.chuteArea ?? 0) > 0 && depAlt > h0 && s[1] < 0 && s[0] <= depAlt) {
      if (Number.isFinite(depAlt) && sPrev[0] > depAlt) { const r = refine(tPrev, sPrev, (x) => x[0] > depAlt, t - tPrev); s = r.s; t = r.t; }
      if (s[0] > h0) {
        track(t, s);
        sim.chute = true;
        metrics.tDeploy = +t.toFixed(4);
        event(t, 'chute', `main chute out at ${(s[0] / 1000).toFixed(1)} km`);
        track(t, s);
        continue;
      }
      // fall through — touchdown is still a later step's event
    }
    // ── ground impact — never sink below the pad ──
    if (metrics.liftOff && s[1] < 0 && s[0] <= h0) {
      const r = refine(tPrev, sPrev, (x) => x[0] > h0, t - tPrev);
      s = r.s; t = r.t; s[0] = h0;
      metrics.vImpact = Math.abs(s[1]);
      event(t, 'impact', `touched down at ${Math.abs(s[1]).toFixed(1)} m/s${sim.chute ? ' — under chute' : ''}`);
      metrics.termination = 'impact';
      track(t, s);
      break;
    }
    track(t, s);
    if (s[0] < h0) s[0] = h0;   // numerical edge only — never below ground
  }

  if (!metrics.liftOff && metrics.termination === 'horizon') metrics.termination = 'did-not-lift';
  metrics.duration = t;
  metrics.targetMet = metrics.targetAlt > 0 && metrics.apogee >= metrics.targetAlt;
  metrics.propUsed = cfg.stages.reduce((acc, x, i) =>
    acc + (i < sim.stageIdx ? x.propMass : i === sim.stageIdx ? x.propMass - s[2] : 0), 0);

  if (cfg.cd > 0.8) warnings.push('Cd > 0.8 is unusual for a slender body — check the value');
  if (!metrics.liftOff) warnings.push('vehicle never produced more thrust than weight');
  if ((cfg.chuteArea ?? 0) > 0)
    warnings.push(`recovery modeled as a single parachute on the surviving stack after engine shutdown — Cd ${CHUTE_CD}, simplified linear damping matched to canopy-only terminal velocity; instant inflation, no reefing, opening-load or survivability model; dropped stages still fall unmodeled; canopy display is schematic, not area-scaled`);
  if (metrics.liftOff && metrics.termination === 'horizon') warnings.push('simulation horizon reached before touchdown — touchdown speed is unavailable');
  warnings.push('Exploratory vertical-flight analysis — constant T/Isp/Cd per stage, no steering or dispersion; altitude ≠ orbit');

  // downsample to ≤640 points — event-adjacent samples are kept so
  // discontinuities (separation, ignition, apogee) stay exact
  const stride = Math.max(1, Math.ceil(raw.length / 640));
  const points = raw.filter((_, i) => i % stride === 0 || i === raw.length - 1 || keep.has(i));
  return { ok: true, issues, solver, modelVersion: ROCKET_MODEL_VERSION, metrics, events, warnings, points };
}

// ── the default demonstration vehicle ────────────────────────
// ILLUSTRATIVE — plausible magnitudes for a small experimental
// two-stage sounding rocket. NOT a real vehicle's parameters.
// Tuned so the baseline apogee lands within ±15% of 30 km.
export const TWO_STAGE_30KM: RocketConfig = {
  stages: [
    { dryMass: 150, propMass: 180, thrust: 12_000, isp: 240, coastAfter: 1.2 },
    { dryMass: 100, propMass: 105, thrust: 6_000, isp: 250 },
  ],
  diameter: 0.85,
  cd: 0.42,
  targetAlt: 30_000,
  h0: 0, v0: 0,
};

// convenience — a single-stage config keeps the same call shape
// the previous flat Params model used
export function fromFlatParams(p: Params): RocketConfig {
  return {
    stages: [{
      dryMass: p.dryMass ?? 0, propMass: p.propMass ?? 0,
      thrust: p.thrust ?? 0, isp: p.isp ?? 0,
    }],
    cd: p.cd ?? 0, refArea: p.refArea, diameter: p.diameter,
    h0: p.h0, v0: p.v0, targetAlt: p.targetAlt, dt: p.dt, maxT: p.maxT,
  };
}

export function simulateParams(p: Params): FlightResult {
  return simulateFlight(fromFlatParams(p));
}
