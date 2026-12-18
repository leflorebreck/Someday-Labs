import { rooms } from '../shell/route';
import { COLONNADE_R } from './placement';

// Each doorway occupies one existing bay. The steps face the stage.
export const venues = rooms.map((room, i) => {
  const yaw = [2, 9, -9, -2][i] * Math.PI / 14;
  const x = -Math.sin(yaw) * COLONNADE_R, z = -Math.cos(yaw) * COLONNADE_R;
  return { room, yaw, x, z, color: ['#994327', '#2e445f', '#54674c', '#68334a'][i] };
});

export const steps = Array.from({ length: 4 }, (_, i) => ({ depth: 2.4 - .45 * i, height: .16 * (i + 1) }));

export function plazaFloor(x: number, z: number) {
  const r = Math.hypot(x, z);
  if (r < 6.9) return Math.min(.35, (6.9 - r) * .7);
  for (const v of venues) {
    const dx = x - v.x, dz = z - v.z;
    const depth = dx * Math.sin(v.yaw) + dz * Math.cos(v.yaw);
    if (depth < 0 || Math.abs(dx * Math.cos(v.yaw) - dz * Math.sin(v.yaw)) > 2) continue;
    return steps.findLast(s => depth <= s.depth)?.height ?? 0;
  }
  return 0;
}
