// ─────────────────────────────────────────────────────────────
// VEHICLE LAP → POSE — the recorded lap sample (x, z on the oval,
// sp speed) → the car's scene position and heading.
//
// Same contract as launcherPose: entity IDs, pure mapping, the
// record is the truth. The solver's oval is metric (~580×160 m);
// the pose maps it onto a display-scale circuit so the lap reads
// in the object stage — a schematic replay of the recorded run,
// exactly like rocketPose normalizing climb to the run's apogee.
// ─────────────────────────────────────────────────────────────

import type { WorldState, Simulation } from '../core/types';
import { sampleAt } from './playback';

export interface VehiclePose {
  t: number;
  /** discriminator — a lapping pose moves the car entity */
  vehicle: string;
  at: [number, number, number];
  yaw: number;
  /** instantaneous speed (m/s) — for UI readouts */
  speed: number;
  seg: 'straight' | 'corner';
  /** Display bounds of the recorded circuit, for playback framing. */
  radius: number;
  /** Schematic path sampled from this run, in the same display frame. */
  path: [number, number, number][];
}

// the display oval the recorded lap replays over — scaled to the
// record's own extent (the trajectory is the truth; no solver
// import — motion stays out of sim)
const DISPLAY_R = 4.0;                       // scene meters — cap radius

export function vehiclePose(w: WorldState, sim: Simulation, t: number): VehiclePose | null {
  const pts = sim.trajectory;
  if (!pts?.length) return null;
  const p = sampleAt(pts, t);
  if (!p || p.x === undefined || p.z === undefined) return null;
  const car = w.objects.find((o) => /car|coupe|sedan|roadster|vehicle|automobile|racer|kart/i.test(o.name ?? ''));
  if (!car) return null;
  // bounding frame of the recorded lap → a display-scale oval
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const q of pts) {
    if (q.x === undefined || q.z === undefined) continue;
    if (q.x < minX) minX = q.x; if (q.x > maxX) maxX = q.x;
    if (q.z < minZ) minZ = q.z; if (q.z > maxZ) maxZ = q.z;
  }
  const halfZ = (maxZ - minZ) / 2 || 1;
  const scale = DISPLAY_R / halfZ;
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
  // heading from the next recorded sample's direction — the
  // record's truth, not a recomputed tangent
  const nxt = pts.find((q) => q.t > p.t) ?? p;
  const dx = (nxt.x ?? p.x) - p.x, dz = (nxt.z ?? p.z) - p.z;
  // the car primitive's forward axis is +x; rotateY(θ) maps +x →
  // (cos θ, −sin θ) in the xz plane, so θ = atan2(−dz, dx)
  const yaw = Math.abs(dx) + Math.abs(dz) > 1e-6 ? Math.atan2(-dz, dx) : 0;
  const seg = (p as { seg?: number }).seg === 1 ? 'corner' : 'straight';
  const radius = Math.hypot((maxX - minX) * scale / 2, DISPLAY_R) + 1.5;
  const stride = Math.max(1, Math.floor(pts.length / 160));
  const path = pts.filter((q, i) => i % stride === 0 && q.x !== undefined && q.z !== undefined)
    .map((q): [number, number, number] => [(q.x! - cx) * scale, 0.012, (q.z! - cz) * scale]);
  return { t: p.t, vehicle: car.id, at: [(p.x - cx) * scale, 0, (p.z - cz) * scale], yaw, speed: p.sp ?? 0, seg, radius, path };
}
