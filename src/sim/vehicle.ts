// ─────────────────────────────────────────────────────────────
// VEHICLE LAP SOLVER — a point mass around a fixed test circuit.
//
// One lap of a simple oval: two straights and two constant-radius
// semicircles. The model is honestly small:
//
//   straights  accelerate at min(P/(m·v), μ·g) toward the power-
//              limited top speed v = (P / (½·ρ·CdA))^⅓
//   corners  grip-limited: v_c = sqrt( μ·g·r / (1 − μ·k/m) )
//            where k is aero downforce per v² — more wing, more
//            corner speed; power does nothing mid-corner
//   braking  at μ·g when the stopping distance to the corner's
//            limit exceeds the distance remaining
//
// What it does NOT model (declared, not hidden): no slip angle,
// no tire load sensitivity, no gearing or shift losses, no driver
// error, no elevation, no wind. The lap time is a clean comparative
// number for tuning — not a simulation of a real vehicle.
//
// Trajectory fields map onto the canonical schema: x/z are the
// planar position on the oval (track meters), sp is speed (m/s).
// ─────────────────────────────────────────────────────────────

export interface VehicleSpec {
  power: number;       // W — engine power at the wheels
  mass: number;        // kg
  grip: number;        // μ — tire friction coefficient
  downforce: number;   // N of aero downforce at 50 m/s (v²-scaled)
  drag: number;        // CdA in m²
}

export interface LapPoint { t: number; x: number; z: number; sp: number; seg: number }

export interface LapResult {
  ok: boolean;
  issues: string[];
  points: LapPoint[];
  metrics: Record<string, number | string>;
  events: { t: number; kind: string; detail: string }[];
  warnings: string[];
  solver: string;
  modelVersion: number;
}

export const VEHICLE_MODEL_VERSION = 1;
export const VEHICLE_WARNINGS = [
  'point-mass model — no slip angle, tire load sensitivity, gearing or driver',
  'fixed oval test circuit — the lap number compares tunes, not real tracks',
  'aero downforce scales v² from its 50 m/s rating — no drag/lift balance',
];

// the test circuit — a fixed, honest oval laid on the x/z plane.
// Two straights along x, semicircle caps at each end.
export const TRACK = {
  straight: 500,                    // m each, two of them
  radius: 80,                       // m — semicircle radius
  get cornerLen() { return Math.PI * this.radius; },
  get length() { return 2 * this.straight + 2 * this.cornerLen; },
} as const;

const RHO = 1.225;                  // kg/m³ air
const G = 9.81;
const AERO_REF_V = 50;              // m/s — downforce rating speed

/** x/z on the oval for arc-distance s. Start at the line on the
    home straight (z=0), heading +x; corners are semicircles. */
export function trackPoint(s: number): { x: number; z: number; yaw: number } {
  const { straight: L, radius: r, cornerLen: C } = TRACK;
  s = ((s % TRACK.length) + TRACK.length) % TRACK.length;
  if (s < L) return { x: s, z: 0, yaw: 0 };
  s -= L;
  if (s < C) { const a = s / r; return { x: L + Math.sin(a) * r, z: r - Math.cos(a) * r, yaw: a }; }
  s -= C;
  if (s < L) return { x: L - s, z: 2 * r, yaw: Math.PI };
  s -= L;
  const a = s / r;
  return { x: -Math.sin(a) * r, z: r + Math.cos(a) * r, yaw: Math.PI + a };
}

/** grip-limited corner speed — fixed point of v² = μ_eff(v)·g·r */
export function cornerSpeed(spec: VehicleSpec): number {
  const k = spec.downforce / (AERO_REF_V * AERO_REF_V); // N per (m/s)²
  const denom = 1 - (spec.grip * k) / spec.mass;
  if (denom <= 0.05) return Math.sqrt(spec.grip * G * TRACK.radius * 4); // aero-dominant clamp
  return Math.sqrt((spec.grip * G * TRACK.radius) / denom);
}

export function simulateLap(spec: VehicleSpec, dt = 0.02): LapResult {
  const issues: string[] = [];
  if (!(spec.power > 0)) issues.push('power must be positive');
  if (!(spec.mass > 0)) issues.push('mass must be positive');
  if (!(spec.grip > 0)) issues.push('tire grip must be positive');
  if (spec.downforce < 0) issues.push('downforce cannot be negative');
  if (!(spec.drag > 0)) issues.push('drag area must be positive');
  if (issues.length)
    return { ok: false, issues, points: [], metrics: {}, events: [], warnings: VEHICLE_WARNINGS, solver: 'analytic point-mass lap', modelVersion: VEHICLE_MODEL_VERSION };

  const vTop = Math.cbrt(spec.power / (0.5 * RHO * spec.drag));
  const vCorner = cornerSpeed(spec);
  const muBrake = spec.grip * G;
  const { straight: L, cornerLen: C, length: LAP } = TRACK;
  const segOf = (x: number) => ((x % (L + C)) < L ? 0 : 1); // 0 straight, 1 corner

  let t = 0, s = 0, v = 0;
  const points: LapPoint[] = [{ t: 0, x: 0, z: 0, sp: 0, seg: 0 }];
  const events: { t: number; kind: string; detail: string }[] = [{ t: 0, kind: 'start', detail: 'standing start on the line' }];
  let lastSeg = 0, cornerN = 0;
  const emitAt = 0.1;
  let nextEmit = emitAt;

  const steps = Math.ceil(600 / dt);
  for (let i = 0; i < steps && s < LAP; i++) {
    const seg = segOf(s);
    const distToCorner = seg === 0 ? L - (s % (L + C)) : Infinity;
    const stopDist = v > vCorner ? (v * v - vCorner * vCorner) / (2 * muBrake) : 0;
    const braking = seg === 0 && distToCorner < stopDist + v * 0.25;

    let a: number;
    if (braking || (seg === 1 && v > vCorner)) a = -muBrake;
    else a = Math.min(spec.power / (spec.mass * Math.max(v, 0.5)), spec.grip * G);
    if (seg === 0 && v >= vTop) a = Math.min(a, 0);

    v = Math.max(0, v + a * dt);
    s += v * dt;
    t += dt;
    const now = segOf(s);
    if (now !== lastSeg) {
      if (now === 1) events.push({ t: +t.toFixed(3), kind: 'corner', detail: `corner ${++cornerN} entry — ${(v * 3.6).toFixed(0)} km/h` });
      lastSeg = now;
    }
    if (t >= nextEmit) {
      const p = trackPoint(s);
      points.push({ t: +t.toFixed(3), x: p.x, z: p.z, sp: +v.toFixed(2), seg: now });
      nextEmit += emitAt;
    }
  }
  if (s < LAP)
    return { ok: false, issues: ['lap did not finish inside the step bound'], points, metrics: {}, events, warnings: VEHICLE_WARNINGS, solver: 'analytic point-mass lap', modelVersion: VEHICLE_MODEL_VERSION };

  const end = trackPoint(LAP);
  points.push({ t: +t.toFixed(3), x: end.x, z: end.z, sp: +v.toFixed(2), seg: 1 });
  events.push({ t: +t.toFixed(3), kind: 'lap', detail: `lap complete — ${t.toFixed(2)} s` });
  const vmax = Math.max(...points.map((p) => p.sp));
  const metrics: Record<string, number | string> = {
    lapTime: +t.toFixed(2),
    vmax: +(vmax * 3.6).toFixed(1),
    vavg: +(LAP / t * 3.6).toFixed(1),
    cornerSpeed: +(vCorner * 3.6).toFixed(1),
    circuitLength: Math.round(LAP),
  };
  return { ok: true, issues: [], points, metrics, events, warnings: VEHICLE_WARNINGS, solver: 'analytic point-mass lap', modelVersion: VEHICLE_MODEL_VERSION };
}
