// ─────────────────────────────────────────────────────────────
// MECHANISM STATE → POSE — recorded crank angle at time t → the
// per-entity transform deltas. Same contract as chairPose: entity
// IDs not names; pure; never touches canonical state.
//
//   spin set  (wheel, shaft, crank-web) → rotation about the
//             assembly's local z — their group origins ARE the axle
//   crank-pin → orbit: [r(cosθ−1), r sinθ]
//   slide set (yoke, rod, output)      → [r(cosθ−1), 0]
//
// Deltas ride on the assembled transforms, so at t=0 the pose IS
// the design — the recorded run and the assembly agree by
// construction, and dragging the whole assembly drags the motion.
// ─────────────────────────────────────────────────────────────

import type { WorldState, Simulation } from '../core/types';
import { sampleAt } from './playback';
import { MECH_SPIN, MECH_ORBIT, MECH_SLIDE } from '../construct/mechanismAssembly';

export interface MechanismPose {
  t: number;
  /** kinematic pose — entity id → transform delta from its
      assembled rest position: position offset + added z-rotation */
  kin: Record<string, { d: [number, number, number]; rz: number }>;
}

export function mechanismPose(w: WorldState, sim: Simulation, t: number): MechanismPose | null {
  const pts = sim.trajectory;
  if (!pts?.length) return null;
  const p = sampleAt(pts, t);
  if (!p || p.deg === undefined) return null;
  const r = Number(sim.metrics?.crankRadius ?? 0);
  if (!r) return null;
  const th = p.deg * Math.PI / 180;            // deg is unwrapped — θ = ωt
  const dx = r * (Math.cos(th) - 1);
  const dy = r * Math.sin(th);
  const kin: MechanismPose['kin'] = {};
  for (const o of w.objects) {
    const n = o.name ?? '';
    if (MECH_SPIN.test(n)) kin[o.id] = { d: [0, 0, 0], rz: th };
    else if (MECH_ORBIT.test(n)) kin[o.id] = { d: [dx, dy, 0], rz: 0 };
    else if (MECH_SLIDE.test(n)) kin[o.id] = { d: [dx, 0, 0], rz: 0 };
  }
  return { t: p.t, kin };
}
