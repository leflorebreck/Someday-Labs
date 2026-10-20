// ─────────────────────────────────────────────────────────────
// LAUNCHER STATE → POSE — the recorded launch frame sample
// (x downrange, h height) → the ball's world position. Same
// contract as marblePose: entity IDs, not names; pure; the record
// is the truth — playback interpolates it, the pose just carries
// it into scene space through the layout the solver used.
//
//   at   → launch-frame (x, h) rotated by the launcher's yaw and
//          translated to the release point — the same frame the
//          solver scored against
//   roll → distance ÷ radius — presentation spin, derived
// ─────────────────────────────────────────────────────────────

import type { WorldState, Simulation } from '../core/types';
import { sampleAt } from './playback';
import { launcherLayout } from '../construct/launcherAssembly';

export interface LauncherPose {
  t: number;
  /** discriminator — a flying-ball pose moves one entity */
  ball: string;
  at: [number, number, number];
  yaw: number;
  roll: number;
}

export function launcherPose(w: WorldState, sim: Simulation, t: number): LauncherPose | null {
  const pts = sim.trajectory;
  if (!pts?.length) return null;
  const p = sampleAt(pts, t);
  if (!p || p.x === undefined || p.h === undefined) return null;
  const ball = w.objects.find((o) => o.name === 'ball');
  if (!ball) return null;
  const L = launcherLayout(w, {});
  const cy = Math.cos(L.yaw), sy = Math.sin(L.yaw);
  const r = L.ballR;
  // launch frame → world: downrange along yaw, up is up
  const wx = L.release.x + p.x * sy;
  const wz = L.release.z + p.x * cy;
  const wy = p.h;
  return {
    t: p.t,
    ball: ball.id,
    at: [wx, wy, wz],
    yaw: L.yaw,
    roll: -(p.x / Math.max(r, 1e-3)),
  };
}
