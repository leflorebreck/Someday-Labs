// ─────────────────────────────────────────────────────────────
// TERRAIN — the base heightfield. One pure function of
// (spec, seed, worldX, worldZ); tiles sample it, deltas sculpt it.
// Procedural — every value derives from seed + spec, nothing else.
// ─────────────────────────────────────────────────────────────

import { fbm, ridged, warp } from './noise';
import type { WorldSpec, SculptStroke, Region } from '../core/worldmodel';
import { SCALE_METERS } from '../core/worldmodel';
import { hashString } from '../core/prng';

export interface TerrainParams {
  base: number;        // meters — continental floor offset
  amp: number;         // meters — feature amplitude
  feature: number;     // meters — dominant feature wavelength
  sharp: number;       // 0 smooth … 1 ridged mix
  warp: number;        // meters of domain warp
}

export const TERRAIN_PARAMS: Record<WorldSpec['terrain'], TerrainParams> = {
  plains:             { base: 12,   amp: 24,   feature: 1800, sharp: 0.10, warp: 0.10 },
  hills:              { base: 20,   amp: 90,   feature: 1200, sharp: 0.20, warp: 0.18 },
  mountains:          { base: 30,   amp: 480,  feature: 1600, sharp: 0.72, warp: 0.30 },
  alpine:             { base: 40,   amp: 620,  feature: 1400, sharp: 0.82, warp: 0.34 },
  canyon:             { base: 60,   amp: 140,  feature: 900,  sharp: 0.35, warp: 0.22 },
  mesa:               { base: 80,   amp: 160,  feature: 1100, sharp: 0.30, warp: 0.12 },
  islands:            { base: -30,  amp: 130,  feature: 900,  sharp: 0.45, warp: 0.28 },
  'floating-islands': { base: 260,  amp: 110,  feature: 700,  sharp: 0.40, warp: 0.22 },
  mixed:              { base: 18,   amp: 160,  feature: 1500, sharp: 0.45, warp: 0.25 },
};

/** raw generated height — the untouched procedural base. */
export function baseHeight(spec: WorldSpec, seed: number, x: number, z: number): number {
  const p = TERRAIN_PARAMS[spec.terrain];
  const size = SCALE_METERS[spec.scale];
  const fx = x / p.feature, fz = z / p.feature;
  const [wx, wz] = warp(fx, fz, seed, p.warp);
  const broad = fbm(wx, wz, seed, 4);                          // continental
  const ridge = ridged(wx * 1.7, wz * 1.7, seed ^ 0xabc983, 5); // crests
  const h = broad * (1 - p.sharp) + (ridge * 2 - 0.6) * p.sharp;

  if (spec.terrain === 'mesa' || spec.terrain === 'canyon') {
    // terrace: quantize the high half of the field into shelves
    const t = h > 0 ? h : h * 0.35;
    const levels = 4;
    const q = Math.round(t * levels) / levels;
    return p.base + (t * 0.35 + q * 0.65) * p.amp;
  }
  if (spec.terrain === 'islands' || spec.terrain === 'floating-islands') {
    // separated masses; where the field is below threshold there is
    // a real gap — ocean for 'islands', the void for 'floating'.
    const d = fbm(wx * 1.3, wz * 1.3, seed ^ 0x5bd1e995, 3);
    if (spec.terrain === 'floating-islands') {
      const mass = Math.max(0, d - 0.02);
      return mass <= 0 ? -80 : p.base + Math.pow(mass * 3, 1.3) * p.amp; // void −80; the cloud deck covers it
    }
    const island = Math.max(0, d + 0.18);
    return p.base + island * p.amp;
  }
  // fall to ocean floor beyond the world's edge so coasts close
  const edge = Math.max(Math.abs(x), Math.abs(z)) / (size * 0.5);
  const coast = spec.water.ocean ? Math.max(0, edge - 0.55) * -160 : 0;
  return p.base + h * p.amp + coast;
}

const FALLOFF = { smooth: 2, linear: 1, sharp: 4 } as const;

/** sculpt strokes applied over the generated base — the delta log.
    `base` is the untouched height at (x,z) so flatten can pull
    toward its target honestly. Smooth/terrace/roughen/slope-limit
    are neighborhood tools — they apply in the tile pass (erode.ts). */
export function applyStrokes(strokes: SculptStroke[], x: number, z: number, base: number): number {
  let h = base;
  for (const s of strokes) {
    const dx = x - s.center[0], dz = z - s.center[1];
    const d = Math.hypot(dx, dz);
    if (d >= s.radius) continue;
    const t = 1 - d / s.radius;
    const w = Math.pow(t, FALLOFF[s.falloff]);
    switch (s.tool) {
      case 'raise': h += s.strength * w; break;
      case 'lower': h -= s.strength * w; break;
      case 'flatten': h += ((s.height ?? base) - h) * w; break;
      case 'smooth': break;
      default: break;
    }
  }
  return h;
}

/** the sample a renderer or solver should use. Regions carrying a
    `meta.regenSeed` re-roll their patch: inside the bounds the field
    is resampled with the regen seed, blended out over the margin. */
export function heightAt(spec: WorldSpec, seed: number, strokes: SculptStroke[], x: number, z: number, regions?: Region[]): number {
  let h = baseHeight(spec, seed, x, z);
  if (regions) {
    for (const r of regions) {
      const rs = r.meta?.regenSeed;
      if (!rs) continue;
      const { x: rx, z: rz, w: rw, h: rh } = r.bounds;
      // inside the bounds the regen field fully replaces the base;
      // beyond them it fades over a margin so the seam isn't a cliff
      const dx = Math.max(Math.abs(x - rx) - rw / 2, 0);
      const dz = Math.max(Math.abs(z - rz) - rh / 2, 0);
      const m = Math.min(rw, rh) * 0.4 + 1;
      const w = Math.max(0, 1 - Math.hypot(dx, dz) / m);
      if (w <= 0) continue;
      const alt = baseHeight(spec, hashString(rs) >>> 0, x, z);
      h += (alt - h) * w * w * (3 - 2 * w); // smoothstep edge
    }
  }
  return applyStrokes(strokes, x, z, h);
}
