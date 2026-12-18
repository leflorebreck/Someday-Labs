// ─────────────────────────────────────────────────────────────
// ROOM WALK — the first-person read of a built SpaceShell.
// Pure derivation, no three.js, no DOM: collider segments and the
// doorway spawn come from the same SceneSpec.room the renderer
// draws, so the walls you can't cross are the walls you can see.
// The live view (render.ts) steps the shared avatar capsule
// (src/core/avatar) against these — walking is presentation only;
// it never writes world state.
// ─────────────────────────────────────────────────────────────

import { stepAvatar, type AvatarBody, type AvatarInput, type ColliderSeg } from '../core/avatar';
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

// ══ S4 — buildings: partitions, slabs, stairs, patios ══════════

/** partition walls as collider segments — same door-gap convention
    as the shell: leaf openings are walkable, everything else blocks.
    A partition's `y0`/`y1` give its storey span so the capsule at one
    level never collides with another level's walls. */
export function partitionSegs(room: RoomSpec): ColliderSeg[] {
  const segs: ColliderSeg[] = [];
  for (const p of room.partitions ?? []) {
    const y0 = p.y0 ?? 0, h = (p.y1 ?? room.height) - y0;
    if (h < 0.5) continue;
    const ops = [...p.openings].sort((a, b) => a.center - b.center);
    const seg = (u0: number, u1: number) => {
      if (u1 - u0 < 0.05) return;
      if (p.axis === 'x') segs.push({ x0: p.at, z0: u0, x1: p.at, z1: u1, y: y0, h });
      else segs.push({ x0: u0, z0: p.at, x1: u1, z1: p.at, y: y0, h });
    };
    let u = p.from;
    for (const o of ops) {
      seg(u, o.center - o.width / 2);
      u = Math.max(u, o.center + o.width / 2);
    }
    seg(u, p.to);
  }
  return segs;
}

/** slab edges that need a rail — sampled, because one edge can be
    part-continuation (a sibling slab carries on), part-hole (the
    stairwell), part-partition (a wall stands there). A point on the
    edge is OPEN when a walker standing on it would drop: nothing
    floors the far side at this height, no partition stands on the
    line, and the point isn't the stair's landing gap — the spot
    where stepping off the top is the intended exit, not a fall. */
export function openSlabEdges(room: RoomSpec): { axis: 'x' | 'z'; at: number; f: number; t: number; y: number }[] {
  const W = room.width, D = room.depth;
  const parts = room.partitions ?? [];
  const floors = room.floors ?? [];
  const stairs = room.stairs ?? [];
  const out: { axis: 'x' | 'z'; at: number; f: number; t: number; y: number }[] = [];
  const flooredAt = (x: number, z: number, y: number) =>
    floors.some((o) => Math.abs(o.y - y) < 0.05 && x >= o.x0 - 0.01 && x <= o.x1 + 0.01 && z >= o.z0 - 0.01 && z <= o.z1 + 0.01);
  // the landing gap: points just past the stair's top end — the
  // walker exits the run here, so the edge must stay open
  const landingAt = (x: number, z: number) => stairs.some((s) =>
    x >= s.x0 - 0.05 && x <= s.x1 + 0.05 && z >= s.z0 - 0.05 && z <= s.z1 + 0.05
    && ((s.top[0] - x) * s.dir[0] + (s.top[1] - z) * s.dir[1]) < 0.45);
  for (const f of floors) {
    const edges: { axis: 'x' | 'z'; at: number; lo: number; hi: number }[] = [
      { axis: 'z', at: f.z0, lo: f.x0, hi: f.x1 },
      { axis: 'z', at: f.z1, lo: f.x0, hi: f.x1 },
      { axis: 'x', at: f.x0, lo: f.z0, hi: f.z1 },
      { axis: 'x', at: f.x1, lo: f.z0, hi: f.z1 },
    ];
    for (const e of edges) {
      // shell-boundary edges never drop — the wall is the guard
      if (e.axis === 'z' ? Math.abs(e.at) > D / 2 - 0.2 : Math.abs(e.at) > W / 2 - 0.2) continue;
      const n = Math.max(1, Math.round((e.hi - e.lo) / 0.25));
      let start: number | null = null;
      const flush = (end: number) => { if (start !== null && end - start > 0.15) out.push({ axis: e.axis, at: e.at, f: start, t: end, y: f.y }); start = null; };
      for (let i = 0; i <= n; i++) {
        const u = e.lo + (i / n) * (e.hi - e.lo);
        // probe just past the edge — is there floor at this height?
        const nx = e.axis === 'x' ? e.at + (e.at === f.x0 ? -0.06 : 0.06) : u;
        const nz = e.axis === 'z' ? e.at + (e.at === f.z0 ? -0.06 : 0.06) : u;
        const walled = parts.some((p) => p.axis === e.axis && Math.abs(p.at - e.at) < 0.2
          && u >= p.from - 0.05 && u <= p.to + 0.05 && (p.y0 ?? 0) <= f.y + 0.05 && (p.y1 ?? 9) >= f.y + 0.5);
        const open = i < n && !flooredAt(nx, nz, f.y) && !landingAt(nx, nz) && !walled;
        if (open && start === null) start = u;
        if (!open) flush(u);
      }
    }
  }
  return out;
}

/** railings at open slab edges — the drawn rail and the collider are
    derived from the same edges so the walker stops where the rail is */
export function slabEdgeSegs(room: RoomSpec): ColliderSeg[] {
  return openSlabEdges(room).map((e) => e.axis === 'z'
    ? { x0: e.f, z0: e.at, x1: e.t, z1: e.at, y: e.y, h: 1.0 }
    : { x0: e.at, z0: e.f, x1: e.at, z1: e.t, y: e.y, h: 1.0 });
}

/** the ground a walker stands on at (x, z) given their current
    height: the highest floor at or below a step-up limit — ground
    level, a slab, or the stair's ramp. Walking off an unrailed slab
    edge drops the walker to the ground honestly. */
export function floorAt(room: RoomSpec, x: number, z: number, py: number): number {
  let best = 0;
  for (const s of room.stairs ?? []) {
    if (x < s.x0 - 0.05 || x > s.x1 + 0.05 || z < s.z0 - 0.05 || z > s.z1 + 0.05) continue;
    const span = (s.dir[0] !== 0 ? s.x1 - s.x0 : s.z1 - s.z0) - 0.4;   // footprint minus end margins
    const dist = (s.top[0] - x) * s.dir[0] + (s.top[1] - z) * s.dir[1];
    const y = s.slabY * Math.min(1, Math.max(0, 1 - dist / Math.max(0.4, span)));
    if (y <= py + 0.55 && y > best) best = y;
  }
  for (const f of room.floors ?? [])
    if (x >= f.x0 - 0.02 && x <= f.x1 + 0.02 && z >= f.z0 - 0.02 && z <= f.z1 + 0.02 && f.y <= py + 0.55 && f.y > best) best = f.y;
  return best;
}

export function stepRoom(room: RoomSpec, body: AvatarBody, input: AvatarInput, dt: number, walls: ColliderSeg[]): AvatarBody {
  const floor = (x: number, z: number) => floorAt(room, x, z, body.position[1]);
  // A sprint on a steep run can cross the entire step-up limit in one frame.
  if (dt > 1 / 40 && room.stairs?.length) {
    const half = stepRoom(room, body, input, dt / 2, walls);
    return stepRoom(room, half, input, dt / 2, walls);
  }
  const next = stepAvatar(body, input, dt, floor, { gravity: 9.81 }, -Infinity, walls);
  if (body.grounded && next.velocity[1] < 0 && room.stairs?.length) {
    const y = floor(next.position[0], next.position[2]);
    if (body.position[1] - y <= .55) {
      next.position[1] = y;
      next.velocity[1] = 0;
      next.grounded = true;
    }
  }
  return next;
}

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
    if (p.zone === 'stair' && spec.shell?.stairs?.some(s => s.room === p.roomId)) continue;
    const fc = FURNISH[p.concept];
    if (!fc || fc.surface || fc.hanging || fc.onWall) continue;
    const [l, h, w] = fc.size;
    const scl = (p.params?.scale as number) ?? 1;
    const span = ((p.params?.span as number) ?? l) * scl;
    const [x, y, z] = p.transform.position;
    const bs = boxSegs(x, z, Math.max(span, 0.1) / 2, Math.max(w * scl, 0.05) / 2, p.transform.yaw, y, h * scl);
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
  // face the heart of the room the door opens into — a door on a
  // corridor or a shallow lobby reads down the plan, not into the
  // near wall straight ahead
  const rr = room.rooms?.find((r) => r.level === 0 && !r.outdoor
    && x >= r.rect.x0 - 0.45 && x <= r.rect.x1 + 0.45
    && z >= r.rect.z0 - 0.45 && z <= r.rect.z1 + 0.45);
  const tx = rr ? (rr.rect.x0 + rr.rect.x1) / 2 - x : inward[0];
  const tz = rr ? (rr.rect.z0 + rr.rect.z1) / 2 - z : inward[1];
  return { position: [x, 0, z], heading: Math.atan2(-tx, -tz) };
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
  // an annex keeps its own walker — the envelope clamp would eject
  // them through the graft wall
  const a = room.annexes?.find((r) => x >= r.rect.x0 - 0.1 && x <= r.rect.x1 + 0.1 && z >= r.rect.z0 - 0.1 && z <= r.rect.z1 + 0.1);
  if (a) return [
    Math.min(Math.max(x, a.rect.x0 + th), a.rect.x1 - th),
    Math.min(Math.max(z, a.rect.z0 + th), a.rect.z1 - th),
  ];
  return [
    Math.min(Math.max(x, -room.width / 2 + th), room.width / 2 - th),
    Math.min(Math.max(z, -room.depth / 2 + th), room.depth / 2 - th),
  ];
}

/** annex walls as collider segments — the shared wall is the
    shell's own (its door gap already lives in roomWalls); the
    annex's other three sides bound the walker, windows solid */
export function annexSegs(room: RoomSpec): ColliderSeg[] {
  const th = room.thickness ?? 0.15;
  const facing: Record<string, string> = { north: 'south', south: 'north', east: 'west', west: 'east' };
  const segs: ColliderSeg[] = [];
  for (const a of room.annexes ?? []) {
    const skip = facing[a.side] ?? 'south';
    const walls: { side: string; x0: number; z0: number; x1: number; z1: number }[] = [
      { side: 'north', x0: a.rect.x0, z0: a.rect.z0 - th / 2, x1: a.rect.x1, z1: a.rect.z0 - th / 2 },
      { side: 'south', x0: a.rect.x0, z0: a.rect.z1 + th / 2, x1: a.rect.x1, z1: a.rect.z1 + th / 2 },
      { side: 'west', x0: a.rect.x0 - th / 2, z0: a.rect.z0, x1: a.rect.x0 - th / 2, z1: a.rect.z1 },
      { side: 'east', x0: a.rect.x1 + th / 2, z0: a.rect.z0, x1: a.rect.x1 + th / 2, z1: a.rect.z1 },
    ];
    for (const wl of walls) {
      if (wl.side === skip) continue;
      segs.push({ x0: wl.x0, z0: wl.z0, x1: wl.x1, z1: wl.z1, y: 0, h: a.height || room.height });
    }
  }
  return segs;
}
