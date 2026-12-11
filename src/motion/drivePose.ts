// ─────────────────────────────────────────────────────────────
// DRIVE RUN → POSE — the recorded drive sample (x, z, h, yaw on
// the heightfield, sp speed) → the driven placement's position.
//
// Same contract as vehiclePose: entity ids, pure mapping, the
// record is the truth. The trajectory already carries real world
// meters — the pose just replays it: the placed group reads where
// the drive actually went, never a recomputed path.
// ─────────────────────────────────────────────────────────────

import type { WorldState, Simulation } from '../core/types';
import { sampleAt } from './playback';

export interface DrivePose {
  t: number;
  /** discriminator — a drive pose moves the placed group whose
      rootId matches, in real world meters (not display scale) */
  drive: string;
  at: [number, number, number];
  yaw: number;
  /** instantaneous speed (m/s) — for UI readouts */
  speed: number;
}

export function drivePose(_w: WorldState, sim: Simulation, t: number): DrivePose | null {
  const d = sim.drive;
  const pts = sim.trajectory;
  if (!d || !pts?.length) return null;
  const p = sampleAt(pts, t);
  if (!p || p.x === undefined || p.z === undefined) return null;
  return {
    t: p.t,
    drive: d.rootId,
    at: [p.x, p.h ?? 0, p.z],
    yaw: p.yaw ?? d.start.yaw,
    speed: p.sp ?? 0,
  };
}
