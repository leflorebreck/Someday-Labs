// ─────────────────────────────────────────────────────────────
// LANDMARKS — deterministic placement for the spec's stated
// anchors: volcano, waterfall, lighthouse, natural-arch. Pure
// functions of (spec, seed, ground): the same sampler terrain.ts
// hands settlements, so a landmark's reported position always
// agrees with the heightfield and the relief it adds.
// ─────────────────────────────────────────────────────────────

import type { WorldSpec } from '../core/worldmodel';
import { SCALE_METERS } from '../core/worldmodel';
import { prng } from '../core/prng';
import { settlementSites } from './settlements';

export interface Landmark {
  kind: string;
  name?: string;
  x: number; z: number;
  y: number;                    // natural ground at the base
  yaw: number;                  // waterfall faces downhill, lighthouse to sea
  scale: number;
  drop?: number;                // waterfall: measured fall height (m)
  /** terrain relief this landmark asks the heightfield to bake —
      volcano: cone + crater. Undefined = visual-only placement. */
  relief?: { radius: number; height: number; crater: number };
}

const KIND_RADIUS: Record<string, number> = {
  volcano: 320, waterfall: 120, lighthouse: 90, 'natural-arch': 120,
};

/** score one seeded candidate for a kind; −Infinity = unbuildable. */
function score(kind: string, ground: (x: number, z: number) => number, x: number, z: number, h: number, sea: number): { score: number; yaw: number; drop: number } {
  if (kind === 'volcano') {
    // the highest dry ground — the cone stacks its relief on top
    if (h < sea + 40) return { score: -Infinity, yaw: 0, drop: 0 };
    return { score: h, yaw: 0, drop: 0 };
  }
  if (kind === 'waterfall') {
    // a real scarp: the biggest drop within a stone's throw, and the
    // uphill side should feed it (not a cliff base falling away)
    let best = 0, yaw = 0;
    for (let a = 0; a < 8; a++) {
      const th = (a / 8) * Math.PI * 2;
      const drop = h - ground(x + Math.cos(th) * 34, z + Math.sin(th) * 34);
      if (drop > best) { best = drop; yaw = th; }
    }
    if (best < 10) return { score: -Infinity, yaw, drop: best };
    const up = ground(x - Math.cos(yaw) * 30, z - Math.sin(yaw) * 30);
    if (up < h - 4) return { score: -Infinity, yaw, drop: best }; // sits at the toe, not the lip
    return { score: best, yaw, drop: best };
  }
  if (kind === 'lighthouse') {
    // dry footing near the waterline with open water alongside —
    // probe far: on cliff coasts the wet neighbor is a headland away
    if (h < sea + 1.5 || h > sea + 45) return { score: -Infinity, yaw: 0, drop: 0 };
    let wet = 0, yaw = 0, lowest = Infinity;
    for (let a = 0; a < 8; a++) {
      const th = (a / 8) * Math.PI * 2;
      const n = ground(x + Math.cos(th) * 150, z + Math.sin(th) * 150);
      if (n < sea + 0.6) { wet++; if (n < lowest) { lowest = n; yaw = th; } }
    }
    if (!wet) return { score: -Infinity, yaw, drop: 0 };
    return { score: wet * 10 - Math.abs(h - (sea + 6)), yaw, drop: 0 };
  }
  // natural-arch — high dry ground, gentle enough to stand against
  if (h < sea + 18) return { score: -Infinity, yaw: 0, drop: 0 };
  const e = 10;
  const slope = Math.max(Math.abs(ground(x + e, z) - ground(x - e, z)), Math.abs(ground(x, z + e) - ground(x, z - e))) / (2 * e);
  if (slope > 0.5) return { score: -Infinity, yaw: 0, drop: 0 };
  return { score: h * 0.5 - slope * 40, yaw: 0, drop: 0 };
}

/** every landmark the spec declares, placed. Avoids settlement
    footprints and earlier landmarks; a kind whose site search fails
    honestly drops out rather than landing somewhere wrong. */
export function landmarksFor(spec: WorldSpec, seed: number, ground: (x: number, z: number) => number, sea: number): Landmark[] {
  if (!spec.landmarks.length) return [];
  const size = SCALE_METERS[spec.scale];
  const sites = settlementSites(spec, seed, ground, sea);
  const taken = sites.map((s) => ({ x: s.x, z: s.z, r: { hamlet: 60, village: 120, town: 240, city: 420 }[s.size] + 160 }));
  const out: Landmark[] = [];
  for (const [li, l] of spec.landmarks.entries()) {
    const rng = prng(seed ^ 0x1a9d ^ (li * 7919) ^ (l.kind.length * 131));
    let best: { x: number; z: number; h: number; score: number; yaw: number; drop: number } | null = null;
    for (let i = 0; i < 300; i++) {
      const x = (rng() - 0.5) * size * 0.8, z = (rng() - 0.5) * size * 0.8;
      const h = ground(x, z);
      const s = score(l.kind, ground, x, z, h, sea);
      if (s.score === -Infinity) continue;
      const crowd = taken.some((t) => Math.hypot(t.x - x, t.z - z) < t.r);
      const sc = s.score - (crowd ? 1000 : 0);
      if (!best || sc > best.score) best = { x, z, h, score: sc, yaw: s.yaw, drop: s.drop };
    }
    if (!best || best.score < -900) continue;   // every candidate was crowded out
    const lm: Landmark = { kind: l.kind, name: l.name, x: best.x, z: best.z, y: best.h, yaw: best.yaw, scale: 1 + rng() * 0.5 };
    if (l.kind === 'waterfall') lm.drop = Math.min(60, best.drop);
    if (l.kind === 'volcano')
      lm.relief = { radius: 300 + rng() * 160, height: Math.max(180, (best.h - sea) * 0.9) + rng() * 140, crater: 0.16 };
    out.push(lm);
    taken.push({ x: lm.x, z: lm.z, r: KIND_RADIUS[l.kind] ?? 120 });
  }
  return out;
}
