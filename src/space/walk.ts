// ─────────────────────────────────────────────────────────────
// ROOM WALK — the first-person read of a built SpaceShell.
// Pure derivation, no three.js, no DOM: collider segments and the
// doorway spawn come from the same SceneSpec.room the renderer
// draws, so the walls you can't cross are the walls you can see.
// The live view (render.ts) steps the shared avatar capsule
// (src/core/avatar) against these — walking is presentation only;
// it never writes world state.
// ─────────────────────────────────────────────────────────────

import type { ColliderSeg } from '../core/avatar';
import { FURNISH, type SpaceSpec } from '../core/spaceSpec';
import type { SceneSpec } from './scene';

export type RoomSpec = NonNullable<SceneSpec['room']>;

export const WALK_EYE = 1.6;          // meters — the walkthrough camera height
export const WALK_RADIUS = 0.32;      // capsule radius for collision — tighter than the world's 0.4
export const WALK_SPEED = 3.4;        // m/s — an indoor stroll
export const WALK_STEP_OVER = 0.28;   // obstacles lower than this are rugs/thresholds — walkable
export const WALK_OVERHEAD = 1.45;    // obstacles starting above this clear a walking head

// the four walls in scene space — same frame buildGeneratedRoom
// draws (centered on origin, north = −z). out = exterior normal.
const WALLS: { side: 'north' | 'south' | 'east' | 'west'; len: (r: RoomSpec) => number; origin: (r: RoomSpec) => [number, number]; dir: [number, number]; out: [number, number] }[] = [
  { side: 'north', len: (r) => r.width, origin: (r) => [-r.width / 2, -r.depth / 2], dir: [1, 0], out: [0, -1] },
  { side: 'south', len: (r) => r.width, origin: (r) => [-r.width / 2, r.depth / 2], dir: [1, 0], out: [0, 1] },
  { side: 'west', len: (r) => r.depth, origin: (r) => [-r.width / 2, -r.depth / 2], dir: [0, 1], out: [-1, 0] },
  { side: 'east', len: (r) => r.depth, origin: (r) => [r.width / 2, -r.depth / 2], dir: [0, 1], out: [1, 0] },
];

/** a generated room is walkable — a real shell with openings (the
    legacy sample room has none and stays orbit-only) */
export const roomWalkable = (room: SceneSpec['room'] | undefined): room is RoomSpec =>
  !!room?.openings?.length;

/** the shell as collider segments. Doors are walkable gaps (the
    leaf stands ajar — the opening itself is the way through);
    windows stay solid — glazed or not, you don't walk through one.
    Each segment sits at the wall's center thickness so the capsule
    stops just short of the drawn face. */
export function roomWalls(room: RoomSpec): ColliderSeg[] {
  const th = room.thickness ?? 0.15;
  const segs: ColliderSeg[] = [];
  for (const wl of WALLS) {
    const [ox, oz] = wl.origin(room);
    const len = wl.len(room);
    const pt = (u: number): [number, number] => [ox + wl.dir[0] * u + wl.out[0] * th / 2, oz + wl.dir[1] * u + wl.out[1] * th / 2];
    const doors = (room.openings ?? [])
      .filter((o) => o.wall === wl.side && o.kind === 'door' && o.sill <= 0.05)
      .sort((a, b) => a.center - b.center);
    let u = 0;
    for (const o of doors) {
      const o0 = o.center - o.width / 2, o1 = o.center + o.width / 2;
      if (o0 - u > 0.05) { const [x0, z0] = pt(u); const [x1, z1] = pt(o0); segs.push({ x0, z0, x1, z1, y: 0, h: room.height }); }
      u = Math.max(u, o1);
    }
    if (len - u > 0.05) { const [x0, z0] = pt(u); const [x1, z1] = pt(len); segs.push({ x0, z0, x1, z1, y: 0, h: room.height }); }
  }
  return segs;
}

/** an axis-aligned box → its four edges as segments; null when the
    box is steppable (rugs, thresholds) or overhead (pendants) */
export function aabbSegs(minX: number, minZ: number, maxX: number, maxZ: number, y0: number, h: number): ColliderSeg[] | null {
  if (h < WALK_STEP_OVER || y0 > WALK_OVERHEAD) return null;
  if (maxX - minX < 0.05 || maxZ - minZ < 0.05) return null;
  return [
    { x0: minX, z0: minZ, x1: maxX, z1: minZ, y: y0, h },
    { x0: maxX, z0: minZ, x1: maxX, z1: maxZ, y: y0, h },
    { x0: maxX, z0: maxZ, x1: minX, z1: maxZ, y: y0, h },
    { x0: minX, z0: maxZ, x1: minX, z1: minZ, y: y0, h },
  ];
}

/** a yaw-rotated footprint (x, z, half-extents, yaw) → its four
    edges — furnished pieces turn, so their collider must too */
export function boxSegs(x: number, z: number, hx: number, hz: number, yaw: number, y0: number, h: number): ColliderSeg[] | null {
  if (h < WALK_STEP_OVER || y0 > WALK_OVERHEAD) return null;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const corner = (dx: number, dz: number): [number, number] => [x + dx * c - dz * s, z + dx * s + dz * c];
  const corners = [corner(-hx, -hz), corner(hx, -hz), corner(hx, hz), corner(-hx, hz)];
  const segs: ColliderSeg[] = [];
  for (let i = 0; i < 4; i++) {
    const [x0, z0] = corners[i]; const [x1, z1] = corners[(i + 1) % 4];
    segs.push({ x0, z0, x1, z1, y: y0, h });
  }
  return segs;
}

/** the canonical read of furnishing colliders — floor-standing
    placements only (the same solids rule spaceProblems uses:
    surfaces never block, hanging/onWall never block, elevated items
    ride on furniture that blocks on its own). The live view prefers
    measured boxes off the built meshes; this is the DOM-free path
    the scorers drive. */
export function furnitureSegs(spec: SpaceSpec): ColliderSeg[] {
  const segs: ColliderSeg[] = [];
  for (const p of spec.furnishing) {
    const fc = FURNISH[p.concept];
    if (!fc || fc.surface || fc.hanging || fc.onWall) continue;
    const [l, h, w] = fc.size;
    const span = (p.params?.span as number) ?? l;
    const [x, y, z] = p.transform.position;
    const bs = boxSegs(x, z, Math.max(span, 0.1) / 2, Math.max(w, 0.05) / 2, p.transform.yaw, y, h);
    if (bs) segs.push(...bs);
  }
  return segs;
}

export interface WalkSpawn { position: [number, number, number]; heading: number }

/** enter through the door — just inside the leaf, facing the room's
    heart. Null when the shell has no door (the caller decides
    whether a center spawn is honest for that room). */
export function doorSpawn(room: RoomSpec): WalkSpawn | null {
  const door = room.openings?.find((o) => o.kind === 'door' && o.sill <= 0.05);
  if (!door) return null;
  const th = room.thickness ?? 0.15;
  const wl = WALLS.find((s) => s.side === door.wall)!;
  const [ox, oz] = wl.origin(room);
  const inward: [number, number] = [-wl.out[0], -wl.out[1]];
  const stand = th + WALK_RADIUS + 0.35;   // past the wall line and the ajar leaf's swing edge
  const x = ox + wl.dir[0] * door.center + inward[0] * stand;
  const z = oz + wl.dir[1] * door.center + inward[1] * stand;
  return { position: [x, 0, z], heading: Math.atan2(-inward[0], -inward[1]) };
}

/** a room with no door still opens — the entrance stands at the
    room's heart facing the longest wall run, stated honestly by the
    caller's chip rather than inventing an entrance */
export function centerSpawn(room: RoomSpec): WalkSpawn {
  return { position: [0, 0, 0], heading: room.width >= room.depth ? 0 : Math.PI / 2 };
}

/** clamp an outside wanderer back inside — a moved wall can leave
    the walker past the new line; the mid-session revalidate calls
    this so a resize never drops the camera into a wall */
export function clampInside(room: RoomSpec, x: number, z: number): [number, number] {
  const th = (room.thickness ?? 0.15) + WALK_RADIUS;
  return [
    Math.min(Math.max(x, -room.width / 2 + th), room.width / 2 - th),
    Math.min(Math.max(z, -room.depth / 2 + th), room.depth / 2 - th),
  ];
}
