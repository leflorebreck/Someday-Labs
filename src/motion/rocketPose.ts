// ─────────────────────────────────────────────────────────────
// ROCKET STATE → POSE — the deterministic mapping from recorded
// solver state at time t to what the viewport shows.
//
//   altitude  → vertical lift of the whole assembly, normalized
//               against the run's own apogee (meters→scene-units
//               is a presentation mapping, documented and fixed —
//               never feeds back into state or hashes)
//   stage     → separated stages are hidden: when the solver's
//               active stage is k, stages < k are gone
//   thrust    → the active engine burns iff th > 0 in the sample
//
// Output is entity IDs, not names — the same identity the raycast
// picker and ID-mask use. Pure and DOM-free so tests run in node.
// ─────────────────────────────────────────────────────────────

import type { WorldState, Simulation } from '../core/types';
import { sampleAt } from './playback';
import { descendantsOf } from '../core/world';

// how far the vehicle rises at apogee, in normalized scene units.
// Bounded on purpose — the 3D stage is for inspecting the object,
// not a kilometer-scale flight volume.
export const POSE_LIFT = 1.7;

export interface RocketPose {
  t: number;
  /** fraction of the run's own apogee the vehicle is at (0..~1) */
  climb: number;
  /** entity ids that move with the vehicle */
  lift: string[];
  /** entity ids invisible at t — separated stages and their parts */
  hide: string[];
  /** engine entity ids producing thrust at t */
  burn: string[];
  /** thrust fraction 0..1 of the active engine — flame scale reads
      this, so the plume is sized by the recorded solver output */
  power: number;
  /** velocity at t — readouts use the same sample the pose does */
  v: number;
  /** raw altitude in meters — the number, not the pose */
  h: number;
  /** parachute deployed at t — the record's discrete state */
  chute: boolean;
}

const ALL_PARTS = /^stage-\d+$|^engine-\d+$|^tank-\d+$|^interstage-\d+$|^nose$|^fins$/;

export function rocketPose(w: WorldState, sim: Simulation, t: number, apogeeRef?: number): RocketPose | null {
  const pts = sim.trajectory;
  if (!pts?.length) return null;
  const p = sampleAt(pts, t)!;
  // solo playback normalizes to this run's own apogee; during a
  // comparison the caller passes the shared max so a lower flight
  // actually flies lower — the pose stays honest about the records
  const own = typeof sim.metrics?.apogee === 'number' && sim.metrics.apogee > 0 ? sim.metrics.apogee : Math.max(...pts.map((x) => x.h ?? 0), 1);
  const apogee = apogeeRef && apogeeRef > 0 ? apogeeRef : own;
  const active = p.stage ?? 0;                       // 0-based solver stage index

  const lift: string[] = [], hide: string[] = [], burn: string[] = [];
  for (const o of w.objects) {
    if (!ALL_PARTS.test(o.name)) continue;
    lift.push(o.id);
    // separated means strictly below the active stage: stage-1 and
    // everything it carried (engine-1, tank-1, interstage-1, fins)
    const m = o.name.match(/^(?:stage|engine|tank|interstage)-(\d+)$/);
    const n = m ? +m[1] : o.name === 'fins' ? 1 : Infinity; // nose/fins ride stage 1 / last stage
    const sepStage = o.name === 'nose' ? Infinity : n;      // nose never separates in this model
    if (sepStage <= active) hide.push(o.id);
    else if (o.name === `engine-${active + 1}` && (p.th ?? 0) > 0) burn.push(o.id);
  }
  // attached members ride with the vehicle — and vanish with a
  // separated parent, never left floating over a hidden stage
  lift.push(...descendantsOf(w, lift));
  const hidSet = new Set(hide);
  hide.push(...descendantsOf(w, hide).filter((id) => !hidSet.has(id)));
  // thrust fraction vs the run's own rated stage thrust — snapshot
  // is the immutable record, never the live config
  const rated = sim.configSnapshot?.[`s${active + 1}.thrust`];
  const power = rated && rated > 0 ? Math.min(1, Math.max(0, (p.th ?? 0) / rated)) : (p.th ?? 0) > 0 ? 1 : 0;
  return { t: p.t, climb: Math.max(0, p.h ?? 0) / apogee, lift, hide, burn, power, v: p.v ?? 0, h: p.h ?? 0, chute: (p.chute ?? 0) >= 0.5 };
}
