// ─────────────────────────────────────────────────────────────
// BANANA DROP → POSE — the recorded fall (h height, v speed, deg
// tip angle) → the banana's scene position and pitch.
//
// Height is metric and honest — the banana falls its recorded
// release height in the scene's own meters. The drop h0 is the
// run's release height, so the design transform stays the rest
// pose: at t=0 the banana sits where the world put it, raised to
// the recorded release; after impact it lies on its side (deg→90).
// ─────────────────────────────────────────────────────────────

import type { WorldState, Simulation } from '../core/types';
import { sampleAt } from './playback';

export interface BananaPose {
  t: number;
  /** discriminator — a drop pose carries the falling fruit */
  banana: string;
  at: [number, number, number];
  /** pitch in radians — 0 upright, π/2 lying on its side */
  tilt: number;
}

export function bananaPose(w: WorldState, sim: Simulation, t: number): BananaPose | null {
  const pts = sim.trajectory;
  if (!pts?.length) return null;
  const p = sampleAt(pts, t);
  if (!p || p.h === undefined) return null;
  const b = w.objects.find((o) => /banana|plantain/i.test(o.name ?? ''));
  if (!b) return null;
  const base = b.offset ?? [0, 0, 0];
  const tip = (p.deg ?? 0) * Math.PI / 180;
  return { t: p.t, banana: b.id, at: [base[0], (base[1] ?? 0) + p.h, base[2]], tilt: tip };
}
