// CAMERA — one continuous camera, authored twice (§11 I2): a 16:9
// path and a 9:16 path. Piecewise non-uniform Catmull–Rom on
// [pos, tgt] keyframes; fov lerps. The caller smooths position and
// aims with capped angular velocity — no jerk (§5 Motion).
//
// Two coordinate spaces: the room (Act 1–2a, u ≤ 0.25) and the
// world (Act 3–5, u ≥ 0.25). The swap happens inside the 400 ms of
// visor black — continuous for the viewer, clean for engineering.

import type { THREE } from '../../space/render';

export interface CamKey { u: number; pos: [number, number, number]; tgt: [number, number, number]; fov?: number }

export interface JourneyPaths { room: CamKey[]; world: CamKey[] }

// ── 16:9 ──────────────────────────────────────────────────────
const LAND: JourneyPaths = {
  room: [
    { u: 0.00, pos: [-1.15, 1.58, 1.38], tgt: [1.35, 0.80, -0.05], fov: 50 },
    { u: 0.05, pos: [-0.72, 1.47, 1.18], tgt: [1.18, 0.81, -0.10], fov: 48 },
    { u: 0.10, pos: [-0.12, 1.30, 0.82], tgt: [1.02, 0.82, -0.16], fov: 45 },
    { u: 0.135, pos: [0.42, 1.12, 0.36], tgt: [1.0, 0.86, -0.14], fov: 42 },
    { u: 0.16, pos: [0.70, 0.99, 0.04], tgt: [1.03, 0.86, -0.12], fov: 39 },
    { u: 0.20, pos: [0.88, 0.92, -0.09], tgt: [1.8, 0.92, -0.12], fov: 41 },
    { u: 0.25, pos: [0.92, 0.90, -0.10], tgt: [2.4, 0.95, -0.12], fov: 44 },
  ],
  world: [
    { u: 0.25, pos: [7.5, 1.9, 2.6], tgt: [300, -40, -40], fov: 52 },
    { u: 0.34, pos: [8.0, 2.0, 2.8], tgt: [500, -50, -60], fov: 52 },
    { u: 0.44, pos: [14, 2.6, 5], tgt: [620, -30, -140], fov: 52 },
    { u: 0.50, pos: [140, 40, 90], tgt: [620, -20, -140], fov: 52 },
    { u: 0.55, pos: [380, 80, 160], tgt: [620, -10, -140], fov: 50 },
    { u: 0.60, pos: [640, 110, 90], tgt: [720, -20, -160], fov: 48 },
    { u: 0.645, pos: [950, 170, -260], tgt: [1350, 185, -800], fov: 48 },
    { u: 0.685, pos: [1380, 240, -480], tgt: [1350, 185, -820], fov: 46 },
    { u: 0.72, pos: [1850, 300, -100], tgt: [2450, 275, 250], fov: 46 },
    { u: 0.75, pos: [2350, 300, 350], tgt: [2450, 280, 250], fov: 46 },
    { u: 0.775, pos: [2750, 290, 380], tgt: [3200, 180, 60], fov: 46 },
    { u: 0.80, pos: [3150, 260, 200], tgt: [3230, 170, 0], fov: 46 },
    { u: 0.825, pos: [3600, 310, -180], tgt: [4200, 320, -700], fov: 46 },
    { u: 0.85, pos: [4620, 340, -560], tgt: [4200, 330, -700], fov: 45 },
    { u: 0.885, pos: [3900, 460, 100], tgt: [2800, 200, 500], fov: 48 },
    { u: 0.92, pos: [2600, 560, 800], tgt: [0, 60, 0], fov: 50 },
    { u: 0.95, pos: [1300, 380, 500], tgt: [0, 30, 0], fov: 52 },
    { u: 0.975, pos: [400, 80, 140], tgt: [0, 10, 0], fov: 52 },
    { u: 1.00, pos: [7, 2.3, 2.5], tgt: [300, -30, -30], fov: 52 },
  ],
};

// ── 9:16 — narrower arc, heroes held in the taller frame ──────
const PORT: JourneyPaths = {
  room: [
    { u: 0.00, pos: [-1.3, 1.6, 1.45], tgt: [1.4, 0.82, -0.05], fov: 62 },
    { u: 0.05, pos: [-0.85, 1.5, 1.28], tgt: [1.2, 0.82, -0.10], fov: 60 },
    { u: 0.10, pos: [-0.25, 1.34, 0.9], tgt: [1.04, 0.83, -0.16], fov: 57 },
    { u: 0.135, pos: [0.35, 1.15, 0.42], tgt: [1.0, 0.86, -0.14], fov: 54 },
    { u: 0.16, pos: [0.68, 1.0, 0.06], tgt: [1.03, 0.86, -0.12], fov: 50 },
    { u: 0.20, pos: [0.86, 0.93, -0.09], tgt: [1.8, 0.92, -0.12], fov: 52 },
    { u: 0.25, pos: [0.9, 0.91, -0.10], tgt: [2.4, 0.95, -0.12], fov: 56 },
  ],
  world: [
    { u: 0.25, pos: [6.5, 2.0, 2.2], tgt: [300, -40, -30], fov: 70 },
    { u: 0.34, pos: [7, 2.1, 2.4], tgt: [500, -45, -50], fov: 70 },
    { u: 0.44, pos: [12, 2.5, 4], tgt: [620, -30, -140], fov: 70 },
    { u: 0.50, pos: [150, 30, 60], tgt: [620, -20, -140], fov: 70 },
    { u: 0.55, pos: [400, 70, 80], tgt: [620, -10, -140], fov: 68 },
    { u: 0.60, pos: [660, 100, 20], tgt: [720, -20, -160], fov: 66 },
    { u: 0.645, pos: [1000, 160, -180], tgt: [1350, 190, -800], fov: 66 },
    { u: 0.685, pos: [1430, 230, -380], tgt: [1350, 190, -820], fov: 64 },
    { u: 0.72, pos: [1900, 280, -40], tgt: [2450, 280, 250], fov: 64 },
    { u: 0.75, pos: [2380, 280, 300], tgt: [2450, 285, 250], fov: 64 },
    { u: 0.775, pos: [2800, 270, 300], tgt: [3200, 190, 60], fov: 64 },
    { u: 0.80, pos: [3180, 240, 120], tgt: [3230, 180, 0], fov: 64 },
    { u: 0.825, pos: [3650, 290, -100], tgt: [4200, 330, -700], fov: 64 },
    { u: 0.85, pos: [4600, 320, -520], tgt: [4200, 330, -700], fov: 64 },
    { u: 0.885, pos: [3850, 430, 150], tgt: [2600, 220, 500], fov: 66 },
    { u: 0.92, pos: [2500, 500, 600], tgt: [0, 60, 0], fov: 68 },
    { u: 0.95, pos: [1250, 340, 380], tgt: [0, 30, 0], fov: 70 },
    { u: 0.975, pos: [380, 70, 110], tgt: [0, 10, 0], fov: 70 },
    { u: 1.00, pos: [6, 2.2, 2.0], tgt: [300, -30, -30], fov: 70 },
  ],
};

// non-uniform Catmull-Rom on scalar triples — C1 through keys,
// tangents scaled to each segment's span
function sampleKeys(keys: CamKey[], u: number, outPos: number[], outTgt: number[]): number {
  const n = keys.length;
  if (u <= keys[0]!.u) { outPos.push(...keys[0]!.pos); outTgt.push(...keys[0]!.tgt); return keys[0]!.fov ?? 50; }
  if (u >= keys[n - 1]!.u) { outPos.push(...keys[n - 1]!.pos); outTgt.push(...keys[n - 1]!.tgt); return keys[n - 1]!.fov ?? 50; }
  let i = 0;
  while (i < n - 2 && keys[i + 1]!.u <= u) i++;
  const k0 = keys[Math.max(0, i - 1)]!, k1 = keys[i]!, k2 = keys[i + 1]!, k3 = keys[Math.min(n - 1, i + 2)]!;
  const du = k2.u - k1.u || 1e-6;
  const s = (u - k1.u) / du;
  const s2 = s * s, s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
  const tan = (a: number, _b: number, c: number, _d: number, span: number) => (c - a) / span * du;
  for (let c = 0; c < 3; c++) {
    const m1 = tan(k0.pos[c]!, k1.pos[c]!, k2.pos[c]!, 0, (k2.u - k0.u) || 1e-6);
    const m2 = tan(0, k1.pos[c]!, k3.pos[c]!, 0, (k3.u - k1.u) || 1e-6);
    let px = h00 * k1.pos[c]! + h10 * m1 + h01 * k2.pos[c]! + h11 * m2;
    // non-uniform CR overshoots when segment gaps differ wildly
    // (slow dolly → long leap) — clamp position inside the key span
    // plus a small margin; the aim stays free to sweep
    const lo = Math.min(k1.pos[c]!, k2.pos[c]!), hi = Math.max(k1.pos[c]!, k2.pos[c]!);
    const margin = 0.15 * (hi - lo) + 0.5;
    px = Math.min(hi + margin, Math.max(lo - margin, px));
    outPos.push(px);
    const t1 = tan(k0.tgt[c]!, k1.tgt[c]!, k2.tgt[c]!, 0, (k2.u - k0.u) || 1e-6);
    const t2 = tan(0, k1.tgt[c]!, k3.tgt[c]!, 0, (k3.u - k1.u) || 1e-6);
    outTgt.push(h00 * k1.tgt[c]! + h10 * t1 + h01 * k2.tgt[c]! + h11 * t2);
  }
  const f0 = k1.fov ?? 50, f1 = k2.fov ?? f0;
  return f0 + (f1 - f0) * (s * s * (3 - 2 * s));
}

export class PathCam {
  private paths: { room: CamKey[]; world: CamKey[] };
  /** the progress point where the world scene takes over (the seal's black) */
  readonly swapU = 0.25;
  constructor(aspect: 'land' | 'port') {
    this.paths = aspect === 'land' ? LAND : PORT;
  }
  /** sample position/target/fov at progress u (before smoothing) */
  sample(u: number, pos: InstanceType<THREE['Vector3']>, tgt: InstanceType<THREE['Vector3']>): number {
    const keys = u < this.swapU ? this.paths.room : this.paths.world;
    const p: number[] = [], t: number[] = [];
    const fov = sampleKeys(keys, Math.max(keys[0]!.u, Math.min(keys[keys.length - 1]!.u, u)), p, t);
    pos.set(p[0]!, p[1]!, p[2]!);
    tgt.set(t[0]!, t[1]!, t[2]!);
    return fov;
  }
}
