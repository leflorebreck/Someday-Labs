// ─────────────────────────────────────────────────────────────
// BALL LAUNCHER — a point projectile, honestly scoped.
//
//   release at the muzzle tip with speed v at elevation θ — closed-
//   form ballistics sampled on a fixed grid: x(t) = v·cosθ·t,
//   h(t) = h₀ + v·sinθ·t − ½g·t². The basket is a ring resolved in
//   the launch frame: score requires crossing rim height descending
//   inside the opening AND aligned laterally — a shot that passes
//   beside the ring is a miss, not a maybe.
//
// What is NOT modeled — and the record says so:
//   air resistance (indoor lob shots only), spin, backboard play,
//   rim-and-out bounces (a rim graze drops the ball at the rim),
//   the launcher's own motion, and anything off the vertical plane —
//   the shot cannot hook or slice in this model.
// ─────────────────────────────────────────────────────────────

import { EXPERIMENT_MODEL_VERSION } from './experiment';

export interface LaunchConfig {
  speed: number;      // m/s release speed
  angle: number;      // rad elevation above horizontal
  h0: number;         // m release height (the ball's world y)
  ballR: number;      // m
  dist: number;       // m basket center, downrange in launch frame
  lat: number;        // m basket lateral offset in launch frame
  rimH: number;       // m basket rim height
  rimR: number;       // m basket opening radius
  dt?: number;
  maxT?: number;
}

export interface LaunchPoint { t: number; x: number; h: number; v: number; vx: number; vy: number }
export interface LaunchEvent { t: number; kind: 'launch' | 'apex' | 'score' | 'rim' | 'miss' | 'land' | 'horizon'; detail: string }
export interface LaunchResult {
  ok: boolean;
  issues: string[];
  solver: string;
  modelVersion: number;
  metrics: Record<string, number | string | boolean | null>;
  events: LaunchEvent[];
  points: LaunchPoint[];
  warnings: string[];
}

export const LAUNCHER_WARNINGS = [
  'no air resistance — the flight is a vacuum parabola; real lob shots float less far and drop shorter',
  'a rim graze drops the ball at the ring — no rim-and-out bounces, no backboard, no soft roll-in',
  'the shot stays on the vertical launch plane — no hook, no slice, no wind',
];

const finite = (...vs: number[]) => vs.every((v) => Number.isFinite(v));

export function simulateLaunch(c: LaunchConfig): LaunchResult {
  const solver = `projectile-ballistic — point mass, closed-form parabola · model v${EXPERIMENT_MODEL_VERSION}`;
  const issues: string[] = [];
  const dt = c.dt ?? 0.004, maxT = c.maxT ?? 12;
  if (!(c.speed > 0 && c.speed <= 30)) issues.push(`launch speed must be within (0, 30] m/s — got ${c.speed.toFixed(2)}`);
  if (!(c.angle > 0 && c.angle <= Math.PI / 2)) issues.push(`launch angle must be within (0, 90°] — got ${(c.angle * 180 / Math.PI).toFixed(1)}°`);
  if (!(c.h0 > 0 && c.h0 <= 20)) issues.push(`release height must be within (0, 20] m — got ${c.h0.toFixed(2)}`);
  if (!(c.ballR > 0)) issues.push('ball radius must be positive');
  if (!(c.dist > 0)) issues.push('the basket is behind or inside the muzzle — move it downrange');
  if (!(c.rimH > 0 && c.rimH < 20)) issues.push(`basket height must be within (0, 20) m — got ${c.rimH.toFixed(2)}`);
  if (!(c.rimR > 0)) issues.push('basket opening must be positive');
  if (!finite(c.speed, c.angle, c.h0, c.ballR, c.dist, c.lat, c.rimH, c.rimR)) issues.push('non-finite configuration — nothing to solve');
  if (issues.length) return { ok: false, issues, solver, modelVersion: EXPERIMENT_MODEL_VERSION, metrics: {}, events: [], points: [], warnings: LAUNCHER_WARNINGS };

  const g = 9.80665;
  const vx = c.speed * Math.cos(c.angle), vy0 = c.speed * Math.sin(c.angle);
  const apexT = vy0 / g, apexH = c.h0 + vy0 * vy0 / (2 * g), apexX = vx * apexT;
  const events: LaunchEvent[] = [{ t: 0, kind: 'launch', detail: `released at ${c.speed.toFixed(1)} m/s · ${(c.angle * 180 / Math.PI).toFixed(0)}°` }];
  const points: LaunchPoint[] = [];
  const rec = (t: number, x: number, h: number, vy: number) =>
    points.push({ t: +t.toFixed(4), x: +x.toFixed(5), h: +h.toFixed(5), v: +Math.hypot(vx, vy).toFixed(4), vx: +vx.toFixed(4), vy: +vy.toFixed(4) });
  rec(0, 0, c.h0, vy0);

  // rim-plane crossings of the parabola: h(t)=rimH — the descending
  // root is the shot's chance; inside ±(rimR−ballR) is a make,
  // inside ±(rimR+ballR) is a graze, anything else sails past
  const disc = vy0 * vy0 - 2 * g * (c.rimH - c.h0);
  const root = (sign: 1 | -1) => (vy0 + sign * Math.sqrt(Math.max(0, disc))) / g;
  const canReach = disc >= 0 && apexH >= c.rimH;
  const tDesc = canReach ? root(1) : Infinity;
  const xRim = vx * tDesc;
  const aligned = Math.abs(c.lat) <= c.rimR + c.ballR;
  const inner = Math.abs(c.lat) <= c.rimR - c.ballR * 0.4;
  let end: 'score' | 'rim' | 'miss' = 'miss';
  if (canReach && aligned && xRim <= c.dist + c.rimR + c.ballR && xRim >= c.dist - c.rimR - c.ballR) {
    const off = Math.abs(xRim - c.dist);
    if (inner && off <= c.rimR - c.ballR * 0.4) end = 'score';
    else end = 'rim';
  }
  // ground landing — second root of h(t)=0
  const dLand = vy0 * vy0 + 2 * g * c.h0;
  const tLand = (vy0 + Math.sqrt(Math.max(0, dLand))) / g;
  // the rim graze drops the ball from the ring straight down —
  // the model's declared contact, no bounce physics
  const rimDrop = tDesc + Math.sqrt(2 * c.rimH / g);
  const endT = end === 'score' ? tDesc : end === 'rim' ? Math.min(rimDrop, tLand) : tLand;
  const endX = end === 'miss' ? vx * tLand : xRim;

  const tEnd = Math.min(endT, maxT);
  let apexDone = false, rimDone = false;
  const steps = Math.ceil(tEnd / dt);
  for (let k = 1; k <= steps; k++) {
    const t = Math.min(k * dt, tEnd);
    let x = vx * t, h = c.h0 + vy0 * t - 0.5 * g * t * t, vy = vy0 - g * t;
    if (!apexDone && t >= apexT) {
      apexDone = true;
      events.push({ t: +apexT.toFixed(4), kind: 'apex', detail: `apex ${apexH.toFixed(2)} m` });
      rec(apexT, apexX, apexH, 0);
    }
    if (!rimDone && (end === 'score' || end === 'rim') && t >= tDesc) {
      rimDone = true;
      events.push({ t: +tDesc.toFixed(4), kind: end, detail: end === 'score' ? `through the ring — ${Math.abs(xRim - c.dist).toFixed(2)} m off-center` : 'clipped the ring — drops at the rim' });
      rec(tDesc, xRim, c.rimH, vy0 - g * tDesc);
    }
    if (end === 'rim' && t > tDesc) {
      // post-graze: straight down from the ring
      x = xRim; h = Math.max(0, c.rimH - 0.5 * g * (t - tDesc) * (t - tDesc)); vy = -g * (t - tDesc);
      if (h <= 0) { events.push({ t: +t.toFixed(4), kind: 'land', detail: 'off the rim and down' }); rec(t, xRim, 0, vy); break; }
    } else if (end === 'score' && t >= tDesc) {
      rec(tDesc, xRim, c.rimH, 0);
      // the record ends nestled in the ring — the last honest state
      rec(Math.min(tDesc + 0.12, tEnd), c.dist, c.rimH - c.ballR, 0);
      break;
    } else if (h <= 0 && end === 'miss') {
      const xL = vx * tLand;
      events.push({ t: +tLand.toFixed(4), kind: 'miss', detail: xL < c.dist ? `fell ${(c.dist - xL).toFixed(2)} m short` : `sailed ${(xL - c.dist).toFixed(2)} m long` });
      rec(tLand, xL, 0, vy0 - g * tLand);
      break;
    }
    rec(t, Math.max(0, x), Math.max(0, h), vy);
  }
  if (end === 'miss' && tEnd >= maxT) {
    events.push({ t: +maxT.toFixed(4), kind: 'horizon', detail: `still in flight at ${maxT}s` });
  }

  // cap the record at 640 points, stride-sampled
  let pts = points;
  if (pts.length > 640) {
    const stride = (pts.length - 1) / 639;
    pts = Array.from({ length: 640 }, (_, i) => points[Math.min(points.length - 1, Math.round(i * stride))]);
  }
  const missBy = end === 'score' ? 0 : Math.hypot(endX - c.dist, c.lat);
  const metrics = {
    outcome: end === 'score' ? 'scored' : end === 'rim' ? 'rimmed out' : 'missed',
    scored: end === 'score',
    flightT: +endT.toFixed(3),
    apexH: +apexH.toFixed(3),
    apexT: +apexT.toFixed(3),
    releaseSpeed: +c.speed.toFixed(3),
    releaseAngle: +(c.angle * 180 / Math.PI).toFixed(1),
    range: +endX.toFixed(3),
    missBy: +missBy.toFixed(3),
    offCenter: +Math.abs(xRim - c.dist).toFixed(3),
    progress: end === 'score' ? 1 : +(1 - Math.min(1, missBy / Math.max(c.dist, 0.5))).toFixed(4),
  };
  return { ok: true, issues: [], solver, modelVersion: EXPERIMENT_MODEL_VERSION, metrics, events, points: pts, warnings: LAUNCHER_WARNINGS };
}
