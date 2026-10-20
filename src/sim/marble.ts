// ─────────────────────────────────────────────────────────────
// MARBLE TABLE — a planar rigid-body run, honestly scoped.
//
//   table tilted θ about x — gravity projects g·sinθ into the
//   surface plane; world x/z ARE the solver coordinates (the drag
//   a user makes on the floor plane is the coordinate the solver
//   reads — no mapping layer, no lie).
//   ball: point-circle, semi-implicit Euler, impulse contacts.
//   rails: capsule segments; pegs: circles; walls: the rim segs.
//   rolling resistance: constant μ opposing velocity; restitution
//   ε on the normal; tangential damp on contact.
//
// What is NOT modeled — and the record says so:
//   spin/rolling torque (the shown roll is path-length ÷ radius —
//   presentation), material-specific friction pairs, third-dimension
//   hops, rail flex, and anything above the surface plane. A real
//   marble can jump a low rail; this one can't.
// ─────────────────────────────────────────────────────────────

import { EXPERIMENT_MODEL_VERSION } from './experiment';

export interface MarbleSeg { name: string; ax: number; az: number; bx: number; bz: number; rad: number; rest: number }
export interface MarblePeg { name: string; x: number; z: number; r: number; rest: number }
export interface MarbleLayout {
  /** table tilt, radians — the physics incline AND the rendered one */
  tilt: number;
  /** table bounds in world x/z */
  xL: number; xR: number; zT: number; zB: number;
  /** ball spawn + radius */
  spawn: { x: number; z: number; r: number };
  /** goal gate on the +z (downhill) edge */
  goal: { x: number; halfW: number };
  segs: MarbleSeg[];
  pegs: MarblePeg[];
}

export interface MarbleConfig {
  tilt: number;        // rad — param truth; layout.table tilt is only a fallback
  push: number;        // m/s initial speed, downhill (+z)
  mu: number;          // rolling-resistance coefficient
  restitution: number; // shared normal restitution 0..1
  dt?: number;
  maxT?: number;
}

export interface MarblePoint { t: number; x: number; z: number; vx: number; vz: number; sp: number; roll: number }
export interface MarbleEvent { t: number; kind: 'release' | 'hit' | 'goal' | 'miss' | 'settle' | 'horizon'; detail: string }
export interface MarbleResult {
  ok: boolean;
  issues: string[];
  solver: string;
  modelVersion: number;
  metrics: Record<string, number | string | boolean | null>;
  events: MarbleEvent[];
  points: MarblePoint[];
  warnings: string[];
}

export const MARBLE_WARNINGS = [
  'planar rigid-body approximation — the ball is a point-circle; rails and pegs are footprints, their height ignored',
  'one rolling-resistance coefficient and one restitution for every contact — no material pairs',
  'spin shown in playback is derived from path length — presentation, not simulated torque',
  'the ball cannot leave the surface plane — no hops, no jumps over low rails',
];

const clampN = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const finite = (...vs: number[]) => vs.every((v) => Number.isFinite(v));

/** closest point on segment ab to c → distance + unit normal toward c */
function segContact(s: MarbleSeg, cx: number, cz: number): { d: number; nx: number; nz: number } {
  const ex = s.bx - s.ax, ez = s.bz - s.az;
  const len2 = ex * ex + ez * ez || 1e-12;
  const u = clampN(((cx - s.ax) * ex + (cz - s.az) * ez) / len2, 0, 1);
  const px = s.ax + u * ex, pz = s.az + u * ez;
  const dx = cx - px, dz = cz - pz;
  const d = Math.hypot(dx, dz);
  return d > 1e-9 ? { d, nx: dx / d, nz: dz / d } : { d: 0, nx: -ez / Math.sqrt(len2), nz: ex / Math.sqrt(len2) };
}

export function simulateMarble(L: MarbleLayout, c: MarbleConfig): MarbleResult {
  const solver = `marble-semi-implicit — point-circle vs capsule segs/circles, planar table · model v${EXPERIMENT_MODEL_VERSION}`;
  const issues: string[] = [];
  const dt = c.dt ?? 0.0005, maxT = c.maxT ?? 25;
  if (!(c.tilt > 0 && c.tilt <= Math.PI / 4)) issues.push(`table tilt must be within (0, 45°] — got ${(c.tilt * 180 / Math.PI).toFixed(1)}°`);
  if (!(L.spawn.r > 0)) issues.push('ball radius must be positive');
  if (!(L.goal.halfW > 0)) issues.push('goal width must be positive');
  if (!(L.spawn.x > L.xL && L.spawn.x < L.xR && L.spawn.z > L.zT && L.spawn.z < L.zB))
    issues.push('the ball spawns off the table — move it back onto the surface');
  if (!(c.mu >= 0 && c.mu <= 1)) issues.push('rolling resistance must be within [0, 1]');
  if (!(c.restitution >= 0 && c.restitution <= 1)) issues.push('restitution must be within [0, 1]');
  if (!(dt > 0 && dt <= 0.01)) issues.push('solver step must be within (0, 0.01]s');
  if (!finite(L.spawn.x, L.spawn.z, L.spawn.r, L.goal.x, L.goal.halfW, c.tilt, c.push, c.mu, c.restitution))
    issues.push('non-finite layout or configuration — nothing to solve');
  if (issues.length) return { ok: false, issues, solver, modelVersion: EXPERIMENT_MODEL_VERSION, metrics: {}, events: [], points: [], warnings: MARBLE_WARNINGS };

  const g = 9.80665;
  const aG = g * Math.sin(c.tilt);          // downhill, +z
  const aRoll = c.mu * g * Math.cos(c.tilt); // constant opposing speed
  const r = L.spawn.r;
  let x = L.spawn.x, z = L.spawn.z, vx = 0, vz = c.push, s = 0, t = 0;
  const events: MarbleEvent[] = [{ t: 0, kind: 'release', detail: 'released' }];
  const hit = new Set<string>();
  const points: MarblePoint[] = [];
  const rec = () => points.push({ t: +t.toFixed(4), x: +x.toFixed(5), z: +z.toFixed(5), vx: +vx.toFixed(4), vz: +vz.toFixed(4), sp: +Math.hypot(vx, vz).toFixed(4), roll: +(s / r).toFixed(3) });
  rec();

  const touch = (name: string) => {
    if (hit.has(name)) return;
    hit.add(name);
    events.push({ t: +t.toFixed(4), kind: 'hit', detail: `struck ${name}` });
  };
  const bounce = (nx: number, nz: number, rest: number, pen: number) => {
    x += nx * pen; z += nz * pen;
    const vn = vx * nx + vz * nz;
    if (vn < 0) {
      vx -= (1 + rest) * vn * nx;
      vz -= (1 + rest) * vn * nz;
      // tangential damp — a contact always costs a little slide
      vx *= 0.985; vz *= 0.985;
    }
  };

  let end: 'goal' | 'miss' | 'settle' | 'horizon' | null = null;
  let still = 0;
  let maxSp = 0;
  const steps = Math.ceil(maxT / dt);
  const recEvery = Math.max(1, Math.round(0.008 / dt));
  for (let k = 1; k <= steps && !end; k++) {
    const sp0 = Math.hypot(vx, vz);
    vx += 0;                       // no lateral gravity — table is level across
    vz += aG * dt;
    if (sp0 > 1e-9) {              // rolling resistance, never reversing
      const f = Math.min(sp0, aRoll * dt);
      vx -= (vx / sp0) * f; vz -= (vz / sp0) * f;
    }
    x += vx * dt; z += vz * dt;
    s += Math.hypot(vx, vz) * dt;
    t = k * dt;

    for (const seg of L.segs) {
      const c0 = segContact(seg, x, z);
      if (c0.d < r + seg.rad) { touch(seg.name); bounce(c0.nx, c0.nz, seg.rest, r + seg.rad - c0.d); }
    }
    for (const peg of L.pegs) {
      const dx = x - peg.x, dz = z - peg.z, d = Math.hypot(dx, dz);
      if (d < r + peg.r) { touch(peg.name); bounce(d > 1e-9 ? dx / d : 1, d > 1e-9 ? dz / d : 0, peg.rest, r + peg.r - d); }
    }
    // side + top walls from the table bounds (the rim entities are
    // their visual; the bottom edge is open — goal or miss)
    if (x - r < L.xL) { touch('rim-left'); bounce(1, 0, 0.5, L.xL - (x - r)); }
    if (x + r > L.xR) { touch('rim-right'); bounce(-1, 0, 0.5, (x + r) - L.xR); }
    if (z - r < L.zT) { touch('rim-top'); bounce(0, 1, 0.5, L.zT - (z - r)); }

    const sp = Math.hypot(vx, vz);
    if (sp > maxSp) maxSp = sp;
    if (z - r > L.zB) {
      end = Math.abs(x - L.goal.x) <= L.goal.halfW ? 'goal' : 'miss';
      events.push({ t: +t.toFixed(4), kind: end, detail: end === 'goal' ? 'through the gate' : `off the edge, ${(Math.abs(x - L.goal.x) - L.goal.halfW).toFixed(2)} m wide of the gate` });
      rec();
      break;
    }
    if (sp < 0.008) { still += dt; if (still >= 0.3) { end = 'settle'; events.push({ t: +t.toFixed(4), kind: 'settle', detail: `came to rest${Math.abs(x - L.goal.x) <= L.goal.halfW && z > L.zB - 0.15 ? ' by the gate' : ''}` }); } }
    else still = 0;
    if (k % recEvery === 0) rec();
  }
  if (!end) { end = 'horizon'; events.push({ t: +t.toFixed(4), kind: 'horizon', detail: `still rolling at ${maxT}s` }); }
  if (points.at(-1)!.t < t - 1e-9) rec();

  // cap the record at 640 points, stride-sampled (the record is the
  // truth; playback interpolates it — never the solver)
  let pts = points;
  if (pts.length > 640) {
    const stride = (pts.length - 1) / 639;
    pts = Array.from({ length: 640 }, (_, i) => points[Math.min(points.length - 1, Math.round(i * stride))]);
  }
  const distGoal = Math.hypot(x - L.goal.x, Math.max(0, L.zB - z));
  const metrics = {
    outcome: end === 'goal' ? 'goal' : end === 'miss' ? 'missed' : end === 'settle' ? 'settled' : 'rolling',
    goal: end === 'goal',
    flightT: +t.toFixed(3),
    pathL: +s.toFixed(3),
    maxSpeed: +maxSp.toFixed(3),
    hits: hit.size,
    endX: +x.toFixed(3),
    endZ: +z.toFixed(3),
    missBy: end === 'miss' || end === 'settle' ? +distGoal.toFixed(3) : 0,
    progress: end === 'goal' ? 1 : +(1 - Math.min(1, distGoal / (L.zB - L.zT))).toFixed(4),
  };
  return { ok: true, issues: [], solver, modelVersion: EXPERIMENT_MODEL_VERSION, metrics, events, points: pts, warnings: MARBLE_WARNINGS };
}
