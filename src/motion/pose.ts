// ─────────────────────────────────────────────────────────────
// POSE DISPATCH — one entry point for "what does the recorded run
// look like at time t". The playback clock is shared; the mapping
// from solver state to scene is per-domain.
//
//   rocket → RocketPose (lift/hide/burn — linear ascent)
//   chair  → ChairPose  (spin — rigid rotation about a pivot edge)
//
// Adding a domain = adding a mapper + one line here. No generic
// physics abstraction exists on purpose — each pose names what its
// solver actually recorded.
// ─────────────────────────────────────────────────────────────

import type { WorldState, Simulation } from '../core/types';
import { rocketPose, type RocketPose } from './rocketPose';
import { chairPose, type ChairPose } from './chairPose';
import { marblePose, type MarblePose } from './marblePose';

export type Pose = RocketPose | ChairPose | MarblePose;

export function poseFor(w: WorldState, sim: Simulation | null, t: number, apogeeRef?: number): Pose | null {
  if (!sim?.trajectory?.length) return null;
  if (sim.model === 'chair') return chairPose(w, sim, t);
  if (sim.model === 'marble') return marblePose(w, sim, t);
  if (sim.model === 'rocket') return rocketPose(w, sim, t, apogeeRef);
  return null;
}
