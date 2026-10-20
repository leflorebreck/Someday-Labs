// ─────────────────────────────────────────────────────────────
// TOWER STATE → POSE — the recorded topple angle → the rigid
// rotation the viewport shows. Same contract as chairPose: entity
// IDs, not names; pure; never touches canonical state.
//
//   deg  → rotation about the stack's bottom edge; the renderer
//          resolves that edge from the spinning groups' geometry
//   spin → the blocks rotate as one rigid column — the plinth is
//          the ground, not part of the body, and stays put
// ─────────────────────────────────────────────────────────────

import type { WorldState, Simulation } from '../core/types';
import { sampleAt } from './playback';
import { descendantsOf } from '../core/world';
import { TOWER_NAMES } from '../construct/towerAssembly';

export interface TowerPose {
  t: number;
  /** radians from upright about the pivot edge */
  rad: number;
  /** tip angle + angular rate in degrees — for readouts */
  deg: number;
  om: number;
  /** entity ids rotating as one rigid body — the blocks, not the plinth */
  spin: string[];
  /** which bottom edge is the pivot — 'front' = the stack falls toward +z */
  edge: 'rear' | 'front';
}

export function towerPose(w: WorldState, sim: Simulation, t: number): TowerPose | null {
  const pts = sim.trajectory;
  if (!pts?.length) return null;
  const p = sampleAt(pts, t)!;
  const parts = w.objects.filter((o) => TOWER_NAMES.test(o.name ?? '') && o.name !== 'plinth').map((o) => o.id);
  const spin = [...parts, ...descendantsOf(w, parts)];
  return { t: p.t, rad: (p.deg ?? 0) * Math.PI / 180, deg: p.deg ?? 0, om: p.om ?? 0, spin, edge: 'front' };
}
