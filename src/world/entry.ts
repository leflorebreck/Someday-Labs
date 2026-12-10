// ─────────────────────────────────────────────────────────────
// ENTRY — the point of first contact. A dry, walkable vantage
// looking at the world, never the [0,0,0] sentinel: settlement-edge
// ring first (you arrive at the town), then seeded flat ground
// facing the middle. Pure — the view calls this, the gate asserts it.
// ─────────────────────────────────────────────────────────────

import { prng } from '../core/prng';

export interface EntrySpot { position: [number, number, number]; heading: number }

/** heading convention — the view's forward is (−sin yaw, −cos yaw). */
const aimAt = (x: number, z: number, tx: number, tz: number) => Math.atan2(-(tx - x), -(tz - z));

export function entrySpotFor(
  ground: (x: number, z: number) => number,
  sea: number,
  settlements: { x: number; z: number; radius: number }[],
  bounds: number,
  seed: number,
  voidFloor = -Infinity,   // floating-island worlds: the deck below this is void, not ground
): EntrySpot {
  const walkable = (x: number, z: number) => {
    const y = ground(x, z);
    if (y < sea + 0.5 || y < voidFloor) return null;
    const e = 3;
    const slope = Math.max(
      Math.abs(ground(x + e, z) - ground(x - e, z)),
      Math.abs(ground(x, z + e) - ground(x, z - e))) / (2 * e);
    return slope <= 0.6 ? { y, slope } : null;
  };
  const st = settlements[0];
  if (st) {
    // score every ring candidate, don't take the first walkable one —
    // a vantage across a bay is dry and flat but frames water, not the
    // town. The sight-line to (and a little past) the center should
    // stay dry; water on the approach weighs more than water beyond.
    let best: { spot: EntrySpot; score: number } | null = null;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2 + (seed % 97) / 97;
      const x = st.x + Math.cos(a) * st.radius * 0.75, z = st.z + Math.sin(a) * st.radius * 0.75;
      const w = walkable(x, z);
      if (!w) continue;
      let wet = 0, blocked = 0;
      const y0 = w.y + 1.7, y1 = ground(st.x, st.z) + 2;
      const dx = st.x - x, dz = st.z - z, dist = Math.hypot(dx, dz) || 1;
      for (let s = 1; s <= 8; s++) {
        const t = (s / 8) * 1.5;
        const gy = ground(x + dx * t, z + dz * t);
        if (gy < sea + 0.2) wet += t < 1 ? 1 : 0.4;
        // a dune or shoulder between the vantage and the town hides it
        if (t < 1 && gy > y0 + (y1 - y0) * t + 6) blocked++;
      }
      // a rock face or wall right in front never reaches the mid-ray
      // samples (which start ~1/5 of the way out) — probe the near
      // field explicitly at arm's-length distances
      for (const dd of [5, 12, 25, 45])
        if (dist > dd && ground(x + (dx / dist) * dd, z + (dz / dist) * dd) > w.y + 5) blocked += 2;
      const score = w.slope + wet * 0.8 + blocked * 1.2;
      if (!best || score < best.score) best = { spot: { position: [x, w.y, z], heading: aimAt(x, z, st.x, st.z) }, score };
    }
    if (best) return best.spot;
  }
  // no settlement — seeded search for flat dry ground facing the
  // world middle. Content is origin-centered (terrain edge falloff
  // and settlement sites both are), so the vantage aim is (0,0) —
  // and the same sight-line rule applies: don't arrive staring at
  // open water or into the back of a hill
  const rng = prng(seed ^ 0xe1e7);
  let best: EntrySpot & { score: number } | null = null;
  for (let i = 0; i < 200; i++) {
    const x = (rng() - 0.5) * bounds * 0.7, z = (rng() - 0.5) * bounds * 0.7;
    const w = walkable(x, z);
    if (!w) continue;
    let wet = 0, blocked = 0;
    const y0 = w.y + 1.7, y1 = ground(0, 0) + 2;
    const dist = Math.hypot(x, z) || 1;
    for (let s = 1; s <= 8; s++) {
      const t = (s / 8) * 1.5;
      const gy = ground(x * (1 - t), z * (1 - t));
      if (gy < sea + 0.2) wet += t < 1 ? 1 : 0.4;
      if (t < 1 && gy > y0 + (y1 - y0) * t + 6) blocked++;
    }
    for (const dd of [5, 12, 25, 45])
      if (dist > dd && ground(x - (x / dist) * dd, z - (z / dist) * dd) > w.y + 5) blocked += 2;
    const score = w.slope + wet * 0.8 + blocked * 1.2 + Math.hypot(x, z) / bounds;
    if (!best || score < best.score) best = { position: [x, w.y, z], heading: aimAt(x, z, 0, 0), score };
  }
  if (best) return { position: best.position, heading: best.heading };
  return { position: [0, ground(0, 0), 0], heading: 0 };
}
