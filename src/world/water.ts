// ─────────────────────────────────────────────────────────────
// WATER BODIES — the spec's `water.lakes` count made real. Lakes
// are derived, not stored: same (spec, seed, regions) → same
// shores. A spec with settlements parks its first lakes at the
// towns' edges — the oasis spring the ask implies; the rest seek
// the lowest seeded ground. Deterministic, memoized like pads.
// ─────────────────────────────────────────────────────────────

import type { WorldSpec, Region } from '../core/worldmodel';
import { SCALE_METERS } from '../core/worldmodel';
import { prng } from '../core/prng';
import { naturalHeight } from './terrain';
import { settlementSites } from './settlements';

export interface LakeSpec { x: number; z: number; radius: number; level: number }

const lakeCache = new Map<string, LakeSpec[]>();

/** the spec's standing water, as placed discs. `level` is the water
    surface — terrain below it inside the disc is lakebed. */
export function lakesFor(spec: WorldSpec, seed: number, regions?: Region[]): LakeSpec[] {
  if (!spec.water.lakes) return [];
  const key = `${seed}|${spec.water.lakes}|${JSON.stringify(spec.settlements)}|${spec.scale}|${spec.terrain}|${spec.water.seaLevel}|${JSON.stringify(regions ?? [])}|${JSON.stringify(spec.vibe ?? null)}`;
  const hit = lakeCache.get(key);
  if (hit) return hit;
  if (lakeCache.size > 6) lakeCache.clear();
  const size = SCALE_METERS[spec.scale];
  const sea = spec.water.seaLevel;
  const ground = (x: number, z: number) => naturalHeight(spec, seed, [], x, z, regions);
  const rng = prng(seed ^ 0x7a1e5);
  const out: LakeSpec[] = [];
  const sites = settlementSites(spec, seed, ground, sea);

  const place = (cx: number, cz: number, near: { x: number; z: number; r: number } | null): LakeSpec | null => {
    // lowest dry-adjacent ground wins — a lake is where water sits
    let bx = cx, bz = cz, bh = Infinity;
    for (let i = 0; i < 28; i++) {
      // a town's lake sits at its edge, never inside the building
      // ring — 0.55r put the oasis spring under the streets
      const a = rng() * Math.PI * 2, d = near ? near.r * (1.05 + rng() * 0.9) : rng() * 200;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      const h = ground(x, z);
      if (h < bh) { bh = h; bx = x; bz = z; }
    }
    const radius = 24 + rng() * 42;
    // the pond surface sits a touch above the basin floor; ground
    // above the level inside the disc stays shore
    return { x: bx, z: bz, radius, level: Math.max(sea, bh + 0.9) };
  };

  for (let i = 0; i < spec.water.lakes; i++) {
    const site = sites[i];
    if (site) {
      const l = place(site.x, site.z, { x: site.x, z: site.z, r: site.size === 'city' ? 420 : site.size === 'town' ? 240 : site.size === 'village' ? 120 : 60 });
      if (l) { out.push(l); continue; }
    }
    const l = place((rng() - 0.5) * size * 0.7, (rng() - 0.5) * size * 0.7, null);
    if (l) out.push(l);
  }
  lakeCache.set(key, out);
  return out;
}
