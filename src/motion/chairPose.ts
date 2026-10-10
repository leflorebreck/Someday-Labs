// ─────────────────────────────────────────────────────────────
// CHAIR STATE → POSE — recorded solver state at time t → the
// rigid rotation the viewport shows. Same contract as rocketPose:
// entity IDs, not names; pure; never touches canonical state.
//
//   deg  → rotation about the chair's rear-bottom edge (the pivot
//          the solver used); the renderer resolves that edge from
//          the spinning groups' own geometry — the pose declares
//          the semantic edge, not scene coordinates
//   spin → the whole assembly rotates as one rigid body
// ─────────────────────────────────────────────────────────────

import type { WorldState, Simulation } from '../core/types';
import { sampleAt } from './playback';
import { descendantsOf } from '../core/world';
import { CHAIR_NAMES } from '../construct/chairAssembly';

export interface ChairPose {
  t: number;
  /** radians from upright about the pivot edge — positive = tipping
      backward (the top moves toward the rear) */
  rad: number;
  /** tip angle + angular rate in degrees — for readouts */
  deg: number;
  om: number;
  /** entity ids rotating as one rigid body */
  spin: string[];
  /** which bottom edge is the pivot — 'rear' = back face side */
  edge: 'rear' | 'front';
}

export function chairPose(w: WorldState, sim: Simulation, t: number): ChairPose | null {
  const pts = sim.trajectory;
  if (!pts?.length) return null;
  const p = sampleAt(pts, t)!;
  const parts = w.objects.filter((o) => CHAIR_NAMES.test(o.name)).map((o) => o.id);
  // attached members — a cushion joined to the seat tips with it
  const spin = [...parts, ...descendantsOf(w, parts)];
  return { t: p.t, rad: (p.deg ?? 0) * Math.PI / 180, deg: p.deg ?? 0, om: p.om ?? 0, spin, edge: 'rear' };
}
