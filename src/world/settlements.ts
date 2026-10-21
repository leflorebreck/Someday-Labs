// ─────────────────────────────────────────────────────────────
// SETTLEMENTS — deterministic town layout. Pure functions of
// (spec, seed, ground sampler): pick sites on buildable land,
// lay streets, place buildings along them, cut door gaps.
// Everything a renderer or the avatar needs is data — walls as
// segments so interiors are enterable through real openings.
// ─────────────────────────────────────────────────────────────

import type { WorldSpec, SettlementSize } from '../core/worldmodel';
import { SCALE_METERS } from '../core/worldmodel';
import { prng } from '../core/prng';

export interface Building {
  id: string;
  x: number; z: number;       // center, world coords
  w: number; d: number;       // footprint meters
  h: number;                  // wall height meters
  yaw: number;                // radians — door faces the street
  floors: number;
  style: string;              // settlement style → palette
  kind: 'dwelling' | 'hall' | 'tower';
  name?: string;
}

export interface Road {
  points: [number, number][];
  width: number;
}

export interface Settlement {
  id: string;
  x: number; z: number;
  radius: number;
  size: SettlementSize;
  style: string;
  buildings: Building[];
  roads: Road[];
  /** wall segments for collision + instancing — door/window gaps
      are the missing stretches, not decorations */
  walls: WallSeg[];
}

/** a straight wall piece in world space — collision + instance */
export interface WallSeg { x0: number; z0: number; x1: number; z1: number; h: number; y: number }

const SIZE_BUILDINGS: Record<SettlementSize, [number, number]> = {
  hamlet: [4, 8], village: [10, 18], town: [20, 40], city: [40, 80],
};
const SIZE_RADIUS: Record<SettlementSize, number> = {
  hamlet: 60, village: 120, town: 240, city: 420,
};

/** slope of the heightfield at a point (over ±6 m). */
const slopeAt = (ground: (x: number, z: number) => number, x: number, z: number) => {
  const e = 6;
  return Math.max(Math.abs(ground(x + e, z) - ground(x - e, z)), Math.abs(ground(x, z + e) - ground(x, z - e))) / (2 * e);
};

/** pick settlement centers — seeded candidates, scored by slope with
    a bias toward low (but dry) ground; best-fit wins so mountains
    still get a town on the flattest bench available. Deterministic. */
export function settlementSites(spec: WorldSpec, seed: number, ground: (x: number, z: number) => number, sea: number): { x: number; z: number; size: SettlementSize; style: string; count: number; id: string }[] {
  const size = SCALE_METERS[spec.scale];
  const rng = prng(seed ^ 0x5e771e);
  const sites: { x: number; z: number; size: SettlementSize; style: string; count: number; id: string }[] = [];
  for (const s of spec.settlements) {
    // 320 seeded candidates, ranked — kept ranked per-site so a second
    // settlement takes the next-best spot outside the first's exclusion
    const cands: { x: number; z: number; score: number }[] = [];
    for (let i = 0; i < 320; i++) {
      const x = (rng() - 0.5) * size * 0.7, z = (rng() - 0.5) * size * 0.7;
      const h = ground(x, z);
      if (h < sea + 3) continue;               // underwater — never
      // the whole footprint must be dry — four ring probes at the
      // town's edge so a bench at the waterline doesn't drown its
      // streets; penalize any submerged neighbor rather than reject
      const r = SIZE_RADIUS[s.size] * 0.6;
      const ring = Math.min(
        ground(x + r, z), ground(x - r, z), ground(x, z + r), ground(x, z - r));
      const flood = ring < sea + 1.5 ? 4 + (sea + 1.5 - ring) * 0.05 : 0;
      cands.push({ x, z, score: slopeAt(ground, x, z) + Math.abs(h - (sea + 10)) * 0.002 + flood });
    }
    cands.sort((a, b) => a.score - b.score);
    for (const c of cands) {
      const r = SIZE_RADIUS[s.size];
      if (sites.some((o) => Math.hypot(o.x - c.x, o.z - c.z) < r + SIZE_RADIUS[o.size] + 60)) continue;
      sites.push({ x: c.x, z: c.z, size: s.size, style: s.style, count: s.count, id: `set${sites.length}` });
      break;
    }
  }
  return sites;
}

/** lay out one settlement: a main street through the site, buildings
    on both sides, a center hall, a cross lane. Deterministic. */
export function layoutSettlement(
  site: { x: number; z: number; size: SettlementSize; style: string; count: number; id: string },
  _spec: WorldSpec, seed: number, ground: (x: number, z: number) => number, sea: number,
): Settlement {
  const rng = prng((seed ^ 0x9e3779b9) + site.id.charCodeAt(3));
  const radius = SIZE_RADIUS[site.size];
  const [minB, maxB] = SIZE_BUILDINGS[site.size];
  const want = Math.max(minB, Math.min(site.count, maxB));
  const streetYaw = rng() * Math.PI;
  const sx = Math.cos(streetYaw), sz = Math.sin(streetYaw);
  const px = -sz, pz = sx;                       // street normal
  const streetLen = radius * 1.5;

  // the street hugs the terrain — 10 samples along its run
  const roadPts: [number, number][] = [];
  for (let i = 0; i <= 10; i++) {
    const t = (i / 10 - 0.5) * streetLen;
    roadPts.push([site.x + sx * t, site.z + sz * t]);
  }
  const roads: Road[] = [{ points: roadPts, width: site.size === 'hamlet' ? 3 : 5 }];

  // side lane on bigger settlements — a right angle off the middle
  const lanes: { ox: number; oz: number; ux: number; uz: number; len: number }[] =
    [{ ox: site.x, oz: site.z, ux: sx, uz: sz, len: streetLen }];
  if (site.size !== 'hamlet') {
    const mid = (rng() - 0.5) * streetLen * 0.3;
    const lx = site.x + sx * mid, lz = site.z + sz * mid;
    const laneLen = radius * 0.9;
    roads.push({ points: [[lx - px * laneLen / 2, lz - pz * laneLen / 2], [lx + px * laneLen / 2, lz + pz * laneLen / 2]], width: 3 });
    lanes.push({ ox: lx, oz: lz, ux: px, uz: pz, len: laneLen });
  }

  const buildings: Building[] = [];
  const walls: WallSeg[] = [];
  const lot = site.size === 'city' ? 16 : site.size === 'town' ? 14 : 12;
  let id = 0;
  for (const lane of lanes) {
    const ux = -lane.uz, uz = lane.ux;            // lane normal → building face
    for (const side of [-1, 1]) {
      const setback = (roads[0].width / 2) + (4 + rng() * 4);
      for (let t = -lane.len / 2 + lot / 2; t < lane.len / 2 && buildings.length < want; t += lot + rng() * 6) {
        const bx = lane.ox + lane.ux * t + ux * side * setback;
        const bz = lane.oz + lane.uz * t + uz * side * setback;
        if (ground(bx, bz) < sea + 0.5) continue;   // no underwater lots
        const w = 6 + rng() * (site.size === 'city' ? 10 : 6);
        const d = 6 + rng() * 8;
        const floors = site.size === 'city' ? 1 + Math.floor(rng() * 4) : 1 + Math.floor(rng() * 2);
        const b: Building = {
          id: `${site.id}.b${id++}`, x: bx, z: bz, w, d,
          h: 3 + floors * 2.8, yaw: Math.atan2(-side * ux, -side * uz) + Math.PI / 2, // door faces the lane
          floors, style: site.style, kind: 'dwelling',
        };
        buildings.push(b);
        walls.push(...wallSegments(b, ground(bx, bz)));
      }
    }
  }

  // a taller hall on the main street — the visible center
  if (site.size !== 'hamlet' && buildings.length) {
    const hx = site.x + px * (roads[0].width / 2 + 10), hz = site.z + pz * (roads[0].width / 2 + 10);
    const hall: Building = { id: `${site.id}.hall`, x: hx, z: hz, w: 14, d: 10, h: 9, yaw: Math.atan2(-px, -pz) + Math.PI / 2, floors: 2, style: site.style, kind: 'hall', name: 'hall' };
    buildings.push(hall);
    walls.push(...wallSegments(hall, ground(hx, hz)));
  }

  return { id: site.id, x: site.x, z: site.z, radius, size: site.size, style: site.style, buildings, roads, walls };
}

/** the shell of a building as wall segments: four walls, a 1.4 m
    door gap centered on the street side (yaw +z local), sunk a
    half meter as a foundation. `y` is the ground height at center. */
export function wallSegments(b: Building, y: number): WallSeg[] {
  const c = Math.cos(b.yaw), s = Math.sin(b.yaw);
  const local = (lx: number, lz: number): [number, number] => [b.x + lx * c - lz * s, b.z + lx * s + lz * c];
  const hw = b.w / 2, hd = b.d / 2;
  const doorW = 1.4;
  const segs: WallSeg[] = [];
  const add = (a: [number, number], b2: [number, number]) => segs.push({ x0: a[0], z0: a[1], x1: b2[0], z1: b2[1], h: b.h, y });
  // front (+d/2): two pieces with the door gap between them
  add(local(-hw, hd), local(-doorW / 2, hd));
  add(local(doorW / 2, hd), local(hw, hd));
  // door lintel above the gap (a short low piece at door height —
  // the renderer draws the header; collision uses full h anyway)
  segs.push({ x0: local(-doorW / 2, hd)[0], z0: local(-doorW / 2, hd)[1], x1: local(doorW / 2, hd)[0], z1: local(doorW / 2, hd)[1], h: b.h, y: y + 2.2 });
  // back and sides — solid
  add(local(hw, hd), local(hw, -hd));
  add(local(hw, -hd), local(-hw, -hd));
  add(local(-hw, -hd), local(-hw, hd));
  return segs;
}

/** all settlements in a spec — what the view builds. */
export function settlementsFor(spec: WorldSpec, seed: number, ground: (x: number, z: number) => number, sea: number): Settlement[] {
  return settlementSites(spec, seed, ground, sea).map((s) => layoutSettlement(s, spec, seed, ground, sea));
}
