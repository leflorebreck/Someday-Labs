// ─────────────────────────────────────────────────────────────
// MARBLE STATE → POSE — recorded solver state at time t → the
// ball's world position on the tilted surface. Same contract as
// rocketPose/chairPose: entity IDs not names; pure; never touches
// canonical state. The record is the truth — playback interpolates
// it, the pose just carries it into scene space.
//
//   at    → world position on the surface plane (y derived from the
//           table, never fabricated — the same plane the solver used)
//   roll  → path-length ÷ radius — a presentation spin, labeled as
//           derived (the solver does not model torque)
// ─────────────────────────────────────────────────────────────

import type { WorldState, Simulation } from '../core/types';
import { sampleAt } from './playback';
import { marbleSurface } from '../construct/marbleAssembly';

export interface MarblePose {
  t: number;
  /** discriminator — a rolling-ball pose moves one entity */
  ball: string;             // entity id of the marble
  at: [number, number, number];
  yaw: number;              // heading in the x-z plane
  roll: number;             // accumulated roll angle (derived)
}

export function marblePose(w: WorldState, sim: Simulation, t: number): MarblePose | null {
  const pts = sim.trajectory;
  if (!pts?.length) return null;
  const p = sampleAt(pts, t);
  if (!p || p.x === undefined || p.z === undefined) return null;
  const ball = w.objects.find((o) => o.name === 'ball');
  if (!ball) return null;
  const surf = marbleSurface(w);
  const r = (ball.form?.size[0] ?? 0.076) / 2 * (ball.sizeScale ?? 1);
  // the record is in table frame — the same frame stored transforms
  // live in — so map it out through the table's current yaw
  const [wx, wz] = surf ? surf.toWorld(p.x, p.z) : [p.x, p.z];
  const y = surf ? surf.y(wx, wz) + r : r;
  return {
    t: p.t,
    ball: ball.id,
    at: [wx, y, wz],
    yaw: Math.atan2(p.vx ?? 0, p.vz ?? 0) + (surf?.yaw ?? 0),
    roll: p.roll ?? 0,
  };
}
