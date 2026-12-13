// ─────────────────────────────────────────────────────────────
// PLAZA PLACEMENT — where every published creation stands in the
// Center. Pure and DOM-free: hash(slug) → district + position, so
// a reload, a re-feed, or a second visit finds the same marker in
// the same place. Nothing here invents popularity — "New Today"
// is recency from the record's own createdAt, nothing more.
//
//   New Today ring  — publishedAt desc, an arc just off the stage
//   Rim districts   — one sector per district; the snapshot's own
//                     hash picks its angle + row inside the sector
//
// ─────────────────────────────────────────────────────────────

import { hashString } from '../core/prng';
import type { SnapshotMeta } from '../share/store';

export interface PlazaSpot {
  slug: string;
  x: number;
  z: number;
  /** marker yaw — the slab faces the Main Stage */
  yaw: number;
  district: string;
  /** true when the spot sits on the New Today ring */
  fresh: boolean;
  meta: SnapshotMeta;
}

export interface PlazaLayout {
  spots: PlazaSpot[];
  /** districts that hold at least one snapshot, in ring order */
  districts: string[];
}

// ── geometry of the place ────────────────────────────────────
export const STAGE = { x: 0, z: 0 };                 // the Main Stage
export const SPAWN = { x: 0, z: 30, yaw: 0 };        // arrival — south walk, facing the stage
export const NEW_TODAY_R = 15;                       // ring radius, just off the stage
export const COLONNADE_R = 24;                       // the arcade around the stage
export const RIM_R = 50;                             // district markers
export const GATE_R = 60;                            // district gates
export const PLAZA_EDGE_R = 78;                      // soft outer bound for walkers

export const REVEAL_DIST = 5.2;                      // poster/name fades in inside this
export const ENTER_DIST = 3.4;                       // close enough to step inside
export const FRESH_WINDOW_MS = 36 * 60 * 60 * 1000;  // "New Today" is honest recency

// ── the stage premiere — an unveiling waits on the dais ───────
export const STAGE_PED = { x: 0, z: 2.4 };           // the premiere pedestal, dais south edge
export const PREMIERE_DIST = 8;                      // this near the stage, the veil lifts
export const PREMIERE_CAP = 5;                       // at most an hour's bill per visit

/** the unveiling hour, honestly: the newest fresh creations this
    device hasn't seen unveiled, newest first, capped at a bill.
    Recency comes from the record's own createdAt — a premiere is
    never claimed for a stale work. */
export function premiereQueue(metas: SnapshotMeta[], seen: ReadonlySet<string>, now = Date.now(), cap = PREMIERE_CAP): SnapshotMeta[] {
  return metas
    .filter((m) => now - m.createdAt < FRESH_WINDOW_MS && !seen.has(m.slug))
    .sort((a, b) => b.createdAt - a.createdAt || a.slug.localeCompare(b.slug))
    .slice(0, cap);
}

/** the fixed rim order — sectors never move, so a spot can't drift
    when a sibling district fills up. Extra districts (a remote
    store could add one) slot in after, alphabetically. */
export const DISTRICT_ORDER = ['worlds', 'spaces', 'machines', 'objects'];

const SECTOR_SPAN = (54 * Math.PI) / 180;
// sector centers: NE, NW, SW, SE — the south corridor stays open
// for the arrival walk, the north sightline stays open on the stage
const SECTOR_CENTERS = [60, 120, 240, 300].map((d) => (d * Math.PI) / 180);

// the New Today arc faces the arrival walk (south side), ordered
// newest → oldest left to right as you face the stage
const ARC_CENTER = Math.PI;                    // due south
const ARC_SPAN = (84 * Math.PI) / 180;
const ARC_STEP = (8.4 * Math.PI) / 180;

/** angle a → plan position. a = 0 is due north (−z), so the spawn
    at +z facing −z reads a = π as dead ahead. */
const plan = (a: number, r: number): [number, number] => [r * Math.sin(a), -r * Math.cos(a)];

/** the yaw that turns a marker's face toward the stage */
const faceStage = (x: number, z: number) => Math.atan2(-x, -z);

/** 0..1 fractions from the slug — two taps so angle and row are
    independent draws from the same name */
const h1 = (slug: string) => (hashString(slug) % 10000) / 10000;
const h2 = (slug: string) => (hashString(slug + ':row') % 10000) / 10000;

/** districts present in a feed, in canonical ring order */
export function districtsIn(metas: SnapshotMeta[]): string[] {
  const present = new Set(metas.map((m) => m.district || 'objects'));
  const known = DISTRICT_ORDER.filter((d) => present.has(d));
  const extra = [...present].filter((d) => !DISTRICT_ORDER.includes(d)).sort();
  return [...known, ...extra];
}

/** the sector-center angle for a district — used for gates and
    pathway ends. Unknown districts share the last slot honestly. */
export function districtAngle(district: string, districts: string[]): number {
  const i = Math.max(0, districts.indexOf(district));
  return SECTOR_CENTERS[i % SECTOR_CENTERS.length]! + Math.floor(i / SECTOR_CENTERS.length) * 0.2;
}

/** every snapshot in the feed → its one spot. Deterministic over
    the SET (feed order is normalized away): rim spots come from
    hash(slug) with a deterministic de-collision pass; the ring is
    publishedAt order, which the record carries itself. */
export function placeSnapshots(metas: SnapshotMeta[], now = Date.now()): PlazaLayout {
  const sorted = [...metas].sort((a, b) => a.slug.localeCompare(b.slug));
  const districts = districtsIn(sorted);
  const fresh = sorted
    .filter((m) => now - m.createdAt < FRESH_WINDOW_MS)
    .sort((a, b) => b.createdAt - a.createdAt || a.slug.localeCompare(b.slug));
  const rest = sorted.filter((m) => now - m.createdAt >= FRESH_WINDOW_MS);

  const spots: PlazaSpot[] = [];

  // ── New Today ring — recency order, facing the stage ──
  const perRow = Math.max(1, Math.floor(ARC_SPAN / ARC_STEP) + 1);
  const rows: SnapshotMeta[][] = [];
  fresh.forEach((m, i) => {
    const row = Math.floor(i / perRow);
    (rows[row] ??= []).push(m);
  });
  rows.forEach((members, row) => {
    const occupied = members.length * ARC_STEP;
    members.forEach((m, col) => {
      const a = ARC_CENTER - occupied / 2 + (col + 0.5) * ARC_STEP;
      const r = NEW_TODAY_R + row * 3.4;
      const [x, z] = plan(a, r);
      spots.push({ slug: m.slug, x, z, yaw: faceStage(x, z), district: m.district || 'objects', fresh: true, meta: m });
    });
  });

  // ── rim districts — hash(slug) → angle inside the sector + row ──
  const byDistrict = new Map<string, SnapshotMeta[]>();
  for (const m of rest) {
    const d = m.district && districts.includes(m.district) ? m.district : districts[0] ?? 'objects';
    byDistrict.set(d, [...(byDistrict.get(d) ?? []), m]);
  }
  for (const d of districts) {
    const members = byDistrict.get(d);
    if (!members?.length) continue;
    const center = districtAngle(d, districts);
    const placed: { x: number; z: number; m: SnapshotMeta }[] = [];
    for (const m of members) {
      const a = center - SECTOR_SPAN / 2 + h1(m.slug) * SECTOR_SPAN;
      const r = RIM_R + h2(m.slug) * 9;
      let [x, z] = plan(a, r);
      // de-collide deterministically: walk the radius out until the
      // spot clears its already-placed neighbours (order is the
      // slug sort — stable for a stable set)
      let rr = r, guard = 0;
      while (placed.some((p) => Math.hypot(p.x - x, p.z - z) < 2.6) && guard++ < 8) {
        rr += 2.4;
        [x, z] = plan(a, rr);
      }
      placed.push({ x, z, m });
    }
    for (const p of placed)
      spots.push({ slug: p.m.slug, x: p.x, z: p.z, yaw: faceStage(p.x, p.z), district: d, fresh: false, meta: p.m });
  }

  return { spots, districts };
}

// ── glide anchors — where a "take me to …" lands ────────────
export interface GlideAnchor { x: number; z: number; yaw: number }

/** stand points, never inside a marker: the stage stops you on the
    dais edge facing its glow; a district stops you on its pathway
    looking into the sector. */
export function anchorFor(target: string, layout: PlazaLayout): GlideAnchor | null {
  if (target === 'stage') return { x: STAGE.x, z: STAGE.z + 8.5, yaw: 0 };
  if (target === 'new-today') {
    const ring = layout.spots.filter((s) => s.fresh);
    if (!ring.length) return { x: STAGE.x, z: STAGE.z + 8.5, yaw: 0 };
    // stand off the arc's middle, looking along it at the newest
    const newest = ring[0]!;
    const sx = newest.x * 1.45, sz = newest.z * 1.45;
    return { x: sx, z: sz, yaw: Math.atan2(-(newest.x - sx), -(newest.z - sz)) };
  }
  const d = target.startsWith('district:') ? target.slice(9) : target;
  const a = districtAngle(d, layout.districts);
  const [gx, gz] = plan(a, GATE_R);
  const [x, z] = plan(a, RIM_R - 12);          // on the pathway, facing the gate
  return { x, z, yaw: Math.atan2(-(gx - x), -(gz - z)) };
}
