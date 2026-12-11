// ─────────────────────────────────────────────────────────────
// DRIVE — a wheeled vehicle on the REAL heightfield (Phase 12).
//
// A kinematic point-mass drive model, honestly small like the
// lap solver's: the terrain heightfield is the collider, the
// inputs are the driver's, the tune is canonical params.
//
//   engine     accel = min(P/(m·v), μ_eff·g) — power-limited,
//              traction-capped; top speed where thrust meets drag
//   aero       downforce adds normal load ∝ v² (μ_eff grows with
//              speed); CdA drag caps the straights
//   steering   bicycle-yaw: yaw' = v/L·tan(steer·δmax), clamped
//              so lateral accel never exceeds μ_eff·g — the car
//              understeers wide instead of gripping magically
//   terrain    grade along the heading adds −g·grade; local
//              roughness beats suspension travel → contact patch
//              shrinks and grip derates (soft rides hold rough
//              ground, stiff rides skip)
//   water      ground below sea level is a beach, not a road —
//              traction dies, the car settles, honestly
//
// What it does NOT model (declared): no suspension dynamics or
// wheel travel integration, no weight transfer, no slip angle,
// no gearing, no reverse, no collisions with structures. The
// result is a labeled exploration of a tune on real terrain —
// not a simulation of a real vehicle.
//
// The record contract matches every other solver: fixed-dt,
// input log replayed verbatim (zero-order hold), trajectory
// emitted at 10 Hz, fields map onto the canonical schema —
// x/z planar world meters, h the ground height, sp speed, yaw
// heading (rotateY convention).
// ─────────────────────────────────────────────────────────────

import type { DriveInputFrame, DriveLog } from '../core/worldmodel';
import type { WorldState } from '../core/types';
import { heightAt } from './terrain';

export interface DriveSpec {
  power: number;       // W — engine power at the wheels
  mass: number;        // kg
  grip: number;        // μ — tire friction coefficient
  downforce: number;   // N of aero downforce at 50 m/s (v²-scaled)
  drag: number;        // CdA in m²
  suspension: number;  // m — effective travel; rough-ground tolerance
}

export interface DriveEnv {
  sea: number;         // sea level — below it there is no road
  gravity: number;     // m/s² — world laws
  bounds: number;      // world edge — the heightfield ends
}

export interface DriveState {
  t: number;
  x: number;
  z: number;
  yaw: number;         // heading — three.js rotateY convention
  v: number;           // signed speed along the heading (m/s)
  beached: boolean;    // standing in water — no traction
  contact: number;     // 0..1 — suspension holding the patch on rough ground
}

export interface DriveResult {
  ok: boolean;
  issues: string[];
  points: { t: number; x: number; z: number; h: number; sp: number; yaw: number }[];
  metrics: Record<string, number | string>;
  events: { t: number; kind: string; detail: string }[];
  warnings: string[];
  solver: string;
  modelVersion: number;
}

export const DRIVE_MODEL_VERSION = 1;
export const DRIVE_WARNINGS = [
  'kinematic point-mass — no suspension dynamics, weight transfer, slip angle or gearing',
  'terrain heightfield is the only collider — structures, trees and water edges are not avoided',
  'driver inputs replay verbatim — a rerun measures the tune, not new driving',
];

const RHO = 1.225;                 // kg/m³ air
const AERO_REF_V = 50;             // m/s — downforce rating speed
const CRR = 0.012;                 // rolling resistance coefficient
const WHEELBASE = 2.7;             // m — fixed, declared
const MAX_STEER = 0.55;            // rad at the wheels
const ROUGH_SPAN = 3.5;            // m — roughness probe span
const STEP = 1 / 60;               // s — fixed integration step
const EMIT = 0.1;                  // s — trajectory cadence
const MAX_T = 900;                 // s — a drive can't outlast the record bound

/** world → the heightfield a drive reads. Shared by the live view
    and the rerun path so both drive the SAME collider. */
export function groundFor(w: WorldState): ((x: number, z: number) => number) | null {
  const gen = w.generation;
  if (!gen?.spec) return null;
  const { spec, seed } = gen;
  const strokes = w.deltas?.terrain ?? [];
  const regions = w.deltas?.regions;
  return (x, z) => heightAt(spec, seed, strokes, x, z, regions);
}

/** resolved model params → the car's spec. Units follow the
    vehicle model's variable table (power in kW). */
export function driveSpecFromParams(p: Record<string, number | undefined>): DriveSpec {
  return {
    power: Math.max(1, (p.power ?? 220) * 1000),
    mass: Math.max(50, p.mass ?? 1400),
    grip: Math.max(0.05, p.grip ?? 0.95),
    downforce: Math.max(0, p.downforce ?? 400),
    drag: Math.max(0.05, p.drag ?? 0.72),
    suspension: Math.max(0.02, p.suspension ?? 0.12),
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** effective μ — tires plus aero load as a fraction of static weight. */
function muEff(spec: DriveSpec, v: number, g: number): number {
  const aero = spec.downforce * (v * v) / (AERO_REF_V * AERO_REF_V);
  return spec.grip * (1 + aero / (spec.mass * g));
}

/** grade along the heading + roughness — sampled off the same
    heightfield the avatar walks. Roughness is the worst local
    grade break across a wheelbase-scale probe. */
function terrainFeel(ground: (x: number, z: number) => number, x: number, z: number, yaw: number): { grade: number; rough: number } {
  const fx = Math.cos(yaw), fz = -Math.sin(yaw);           // rotateY convention
  const sx = -fz, sz = fx;                                  // the axle line
  const e = WHEELBASE / 2;
  const ahead = ground(x + fx * e, z + fz * e);
  const behind = ground(x - fx * e, z - fz * e);
  const here = ground(x, z);
  const left = ground(x + sx * e, z + sz * e);
  const right = ground(x - sx * e, z - sz * e);
  const grade = (ahead - behind) / (2 * e);
  // second-difference break — how much the surface bends under the car
  const rough = Math.max(
    Math.abs(ahead + behind - 2 * here) / (2 * e),
    Math.abs(left + right - 2 * here) / (2 * e),
    Math.abs(ground(x + fx * ROUGH_SPAN, z + fz * ROUGH_SPAN) + behind - 2 * here) / (ROUGH_SPAN + e),
  );
  return { grade, rough };
}

/** one fixed step. Pure — the same (state, input, spec, ground)
    always produces the same next state. */
export function stepDrive(s: DriveState, i: DriveInputFrame, spec: DriveSpec, dt: number,
  ground: (x: number, z: number) => number, env: DriveEnv): DriveState {
  const g = env.gravity;
  const next: DriveState = { ...s, t: s.t + dt };
  const groundY = ground(s.x, s.z);

  // water is not a road — the car settles and loses traction
  const wet = groundY < env.sea - 0.05;
  next.beached = wet;

  // terrain feel — grade resists, roughness shakes the contact patch
  const { grade, rough } = terrainFeel(ground, s.x, s.z, s.yaw);
  // suspension travel holds the patch: travel ~ rough-amplitude ratio,
  // capped so perfect roads never punish a stiff setup
  const need = Math.max(0, rough - 0.02);                  // below 2 cm break the road is smooth
  next.contact = clamp(1 - need / Math.max(spec.suspension * 1.6, 0.03), 0.25, 1);

  const mu = muEff(spec, s.v, g) * next.contact * (wet ? 0.15 : 1);
  const throttle = clamp(i.throttle, 0, 1), brake = clamp(i.brake, 0, 1), steer = clamp(i.steer, -1, 1);

  // longitudinal forces → acceleration along the heading
  const aEngine = throttle * Math.min(spec.power / (spec.mass * Math.max(Math.abs(s.v), 0.5)), mu * g);
  const aDrag = (0.5 * RHO * spec.drag * s.v * Math.abs(s.v)) / spec.mass;
  const aRoll = CRR * g * Math.sign(s.v || 1);
  const aSlope = -g * grade / Math.hypot(1, grade);        // gravity along the slope
  const aBrake = brake * mu * g * Math.sign(s.v || 0);

  let a = aEngine - aDrag - aRoll + aSlope - aBrake;
  if (wet) a = aSlope - aBrake - aRoll - aDrag - mu * g * 0.4; // sunk — drag wins, engine is nothing
  let v = s.v + a * dt;
  // brakes hold, never push backward — no reverse in this model.
  // From rest the engine wins or the car sits; a moving car may
  // brake TO zero but never through it.
  if (v < 0 || (s.v === 0 && a <= 0)) v = 0;
  if (Math.abs(v) < 0.02 && throttle === 0) v = 0;

  // lateral — bicycle yaw, capped by the tire budget; the car
  // pushes wide (understeer) rather than gripping magically
  const want = Math.abs(v) < 0.05 ? 0 : (v / WHEELBASE) * Math.tan(steer * MAX_STEER);
  const latCap = (mu * g) / Math.max(Math.abs(v), 0.5);
  const yawRate = Math.abs(want) > latCap ? Math.sign(want) * latCap : want;
  next.yaw = s.yaw + yawRate * dt;
  next.v = v;

  // planar move along the heading — the heightfield owns y
  const fx = Math.cos(next.yaw), fz = -Math.sin(next.yaw);
  next.x = s.x + fx * v * dt;
  next.z = s.z + fz * v * dt;
  // the world ends — the edge is a soft wall, not a teleport
  const lim = env.bounds / 2 - 2;
  next.x = clamp(next.x, -lim, lim);
  next.z = clamp(next.z, -lim, lim);
  return next;
}

/** the input at drive-time t — zero-order hold on change-events. */
export function inputAt(inputs: DriveInputFrame[], t: number): DriveInputFrame {
  let cur = inputs[0] ?? { t: 0, throttle: 0, brake: 0, steer: 0 };
  for (const f of inputs) { if (f.t > t + 1e-9) break; cur = f; }
  return cur;
}

/** replay a recorded input log through the solver — the run a
    `drive-record` op lands, and the rerun a param edit triggers.
    Deterministic: same (spec, inputs, start, world) → same run. */
export function runDrive(spec: DriveSpec, log: DriveLog,
  ground: (x: number, z: number) => number, env: DriveEnv): DriveResult {
  const issues: string[] = [];
  if (!(spec.power > 0)) issues.push('power must be positive');
  if (!(spec.mass > 0)) issues.push('mass must be positive');
  if (!(spec.grip > 0)) issues.push('tire grip must be positive');
  if (!log.inputs.length) issues.push('no recorded driver inputs — drive first');
  if (![log.start.x, log.start.z, log.start.yaw].every(Number.isFinite)) issues.push('drive start must be finite meters');
  if (issues.length)
    return { ok: false, issues, points: [], metrics: {}, events: [], warnings: DRIVE_WARNINGS, solver: 'kinematic heightfield drive', modelVersion: DRIVE_MODEL_VERSION };

  const duration = Math.min(MAX_T, log.inputs.at(-1)!.t + 3);   // short coast-out after the last input
  let s: DriveState = { t: 0, x: log.start.x, z: log.start.z, yaw: log.start.yaw, v: 0, beached: false, contact: 1 };
  const points: DriveResult['points'] = [{ t: 0, x: s.x, z: s.z, h: +ground(s.x, s.z).toFixed(3), sp: 0, yaw: +s.yaw.toFixed(4) }];
  const events: DriveResult['events'] = [{ t: 0, kind: 'start', detail: 'hands on the wheel' }];
  let dist = 0, vmax = 0, beachMark = false, edgeMark = false;
  let nextEmit = EMIT;
  const lim = env.bounds / 2 - 2;

  while (s.t < duration) {
    const px = s.x, pz = s.z;
    s = stepDrive(s, inputAt(log.inputs, s.t), spec, STEP, ground, env);
    dist += Math.hypot(s.x - px, s.z - pz);
    vmax = Math.max(vmax, Math.abs(s.v));
    if (s.beached && !beachMark) { beachMark = true; events.push({ t: +s.t.toFixed(3), kind: 'beached', detail: 'in the water — no traction' }); }
    if (!s.beached) beachMark = false;
    if (!edgeMark && (Math.abs(s.x) >= lim - 0.5 || Math.abs(s.z) >= lim - 0.5)) {
      edgeMark = true; events.push({ t: +s.t.toFixed(3), kind: 'edge', detail: 'the world ends here' });
    }
    if (s.t >= nextEmit) {
      points.push({ t: +s.t.toFixed(3), x: +s.x.toFixed(3), z: +s.z.toFixed(3), h: +ground(s.x, s.z).toFixed(3), sp: +s.v.toFixed(3), yaw: +s.yaw.toFixed(4) });
      nextEmit += EMIT;
    }
  }
  const end = points.at(-1)!;
  events.push({ t: +s.t.toFixed(3), kind: 'end', detail: `parked — ${dist.toFixed(0)} m in ${s.t.toFixed(1)} s` });

  const metrics: Record<string, number | string> = {
    duration: +s.t.toFixed(2),
    distance: +dist.toFixed(1),
    vmax: +(vmax * 3.6).toFixed(1),
    vavg: +(s.t > 0 ? (dist / s.t) * 3.6 : 0).toFixed(1),
    inputs: log.inputs.length,
    beached: s.beached ? 'yes' : 'no',
    end: `${end.x.toFixed(0)}, ${end.z.toFixed(0)}`,
  };
  return { ok: true, issues: [], points, metrics, events, warnings: DRIVE_WARNINGS, solver: 'kinematic heightfield drive — recorded inputs, 60 Hz step', modelVersion: DRIVE_MODEL_VERSION };
}

// the live view's recorder — a change-event log, exactly what the
// reducer replays. Not canonical until a drive-record op lands it.
export class DriveRecorder {
  readonly inputs: DriveInputFrame[] = [];
  private cur: DriveInputFrame = { t: 0, throttle: 0, brake: 0, steer: 0 };
  push(t: number, input: { throttle: number; brake: number; steer: number }) {
    const next = { t: +t.toFixed(3), throttle: +input.throttle.toFixed(3), brake: +input.brake.toFixed(3), steer: +input.steer.toFixed(3) };
    if (next.throttle === this.cur.throttle && next.brake === this.cur.brake && next.steer === this.cur.steer && this.inputs.length) return;
    this.cur = next;
    if (this.inputs.length < 20000) this.inputs.push(next);   // bounded — canonical JSON carries it
  }
  /** extend the log's tail so the replay covers coast-out to `t` */
  finish(t: number) {
    const last = this.inputs.at(-1);
    if (last && t - last.t > 0.5) this.inputs.push({ t: +t.toFixed(3), throttle: 0, brake: 0.3, steer: 0 });
  }
}
