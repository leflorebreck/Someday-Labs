// ─────────────────────────────────────────────────────────────
// MARBLE TABLE — the canonical playable assembly. Same contract
// as chair/rocket: entities are real WorldObjects with stable
// names; params own the structure, transforms own the layout.
//
//   table        — the tilted slab; rotation.x IS the physics incline
//   leg-N        — four legs sized to their corner's height
//   rim-left|right|top — low rails on the three walled edges
//   ramp-N       — rails lying on the surface (drag to place, turn to aim)
//   peg-N        — posts the ball bounces off
//   ball         — the marble; its position is the spawn point
//   goal         — a brass gate on the downhill (+z) edge
//
// World x/z ARE the solver's planar coordinates — a pointer drag is
// literally the coordinate the solver reads. Each part snaps its y
// onto the surface plane marbleSurface() defines, so the render and
// the physics can never disagree.
// ─────────────────────────────────────────────────────────────

import type { WorldObject, WorldState } from '../core/types';
import type { Params } from '../sim/run';
import type { MarbleLayout } from '../sim/marble';

const box = (size: [number, number, number], position: [number, number, number], rotation?: [number, number, number]) =>
  ({ shape: 'box' as const, size, position, rotation });
const cyl = (r: number, h: number, position: [number, number, number]) =>
  ({ shape: 'cylinder' as const, size: [r * 2, h, r * 2] as [number, number, number], position });

export const MARBLE = {
  W: 1.5, D: 1.9, T: 0.05,          // table slab
  railH: 0.028, railW: 0.04,         // rail cross-section
  rimH: 0.055, rimW: 0.03,
  pegR: 0.024, pegH: 0.05,
  ballR: 0.038,
  goalH: 0.05, goalW: 0.34,
  edgeY: 0.14,                       // surface height at the downhill edge
};
export const MARBLE_NAMES = /^table$|^leg-\d+$|^rim-(?:left|right|top)$|^ramp-\d+$|^peg-\d+$|^ball$|^goal$/;
const SNAP = /^ramp-\d+$|^peg-\d+$|^ball$|^goal$|^rim-/;

export interface MarbleSurface {
  /** rendered rig center (design center + the table's own offset) */
  cx: number; cz: number;
  /** design center — the solver frame's origin for bounds */
  bx: number; bz: number;
  W: number; D: number; tilt: number; yaw: number;
  y: (x: number, z: number) => number;  // surface-top world y at world x,z
  /** world → solver frame */
  toLocal: (x: number, z: number) => [number, number];
  /** solver frame → world (what the snap renders) */
  toWorld: (x: number, z: number) => [number, number];
  /** table bounds in the solver frame */
  xL: number; xR: number; zT: number; zB: number;
}

/** the tilted surface plane from the table entity — single source
    for solver AND scene snap.
      design center b   — the table's form position (stored frame)
      rendered center c — b + the table's offset (dragging the table
                          carries the whole rig)
      rotation yaw      — the table's rotateY
    A part renders at  c + R(yaw)·(formPos − b) + its own offset  —
    equivalently toWorld(formPos) + offset — so a world-axis drag
    still lands under the pointer, while the solver sees
    toLocal(rendered) = formPos + R(−yaw)·offset in its own frame. */
export function marbleSurface(w: WorldState): MarbleSurface | null {
  const t = w.objects.find((o) => o.name === 'table' && o.form);
  if (!t?.form) return null;
  const ss = t.sizeScale ?? 1;
  const W = t.form.size[0] * ss, D = t.form.size[2] * ss, T = t.form.size[1] * ss;
  const tilt = t.form.rotation?.[0] ?? 0;
  const yaw = t.rotateY ?? 0;
  const bx = t.form.position[0], bz = t.form.position[2];
  const tx = t.offset?.[0] ?? 0, tz = t.offset?.[2] ?? 0;
  const cx = bx + tx, cz = bz + tz;
  const topC = t.form.position[1] + (t.offset?.[1] ?? 0) + (T / 2) * Math.cos(tilt);
  const cyw = Math.cos(yaw), syw = Math.sin(yaw), tan = Math.tan(tilt);
  const toLocal = (x: number, z: number): [number, number] =>
    [bx + (x - cx) * cyw - (z - cz) * syw, bz + (x - cx) * syw + (z - cz) * cyw];
  const toWorld = (x: number, z: number): [number, number] =>
    [cx + (x - bx) * cyw + (z - bz) * syw, cz - (x - bx) * syw + (z - bz) * cyw];
  return {
    cx, cz, bx, bz, W, D, tilt, yaw, toLocal, toWorld,
    y: (x, z) => topC - (toLocal(x, z)[1] - bz) * tan,
    xL: bx - W / 2, xR: bx + W / 2, zT: bz - D / 2, zB: bz + D / 2,
  };
}

/** per-name lift above the surface — what the scene snap adds */
export function marbleLift(name: string): number {
  if (name === 'ball') return MARBLE.ballR;
  if (name === 'goal') return MARBLE.goalH / 2;
  if (/^rim-/.test(name)) return MARBLE.rimH / 2;
  if (/^peg-/.test(name)) return MARBLE.pegH / 2;
  return MARBLE.railH / 2;
}
export const MARBLE_SNAP = SNAP;

const DEG = Math.PI / 180;

/** build the component list (ids assigned by the world). Positions
    are the at-rest layout on a surface whose tilt comes from params. */
export function marbleObjects(p: Params): Omit<WorldObject, 'id'>[] {
  const { W, D, T, railH, railW, rimH, rimW, pegR, pegH, ballR, goalH, goalW, edgeY } = MARBLE;
  const tilt = (p.tilt ?? 10) * DEG;
  const tan = Math.tan(tilt);
  const cy = edgeY + (D / 2) * tan - (T / 2) * Math.cos(tilt);      // table center height
  const y = (z: number) => cy + (T / 2) * Math.cos(tilt) - z * tan; // surface top at z
  const ramp = (n: number, x: number, z: number, yaw: number): Omit<WorldObject, 'id'> =>
    ({ kind: 'component', name: `ramp-${n}`, role: 'structure', v: 1,
      descriptors: ['rail', 'guide'], material: 'brushed steel', parent: 'subject',
      rotateY: yaw,
      form: box([0.46, railH, railW], [x, y(z) + railH / 2, z], [tilt, 0, 0]) });
  const peg = (n: number, x: number, z: number): Omit<WorldObject, 'id'> =>
    ({ kind: 'component', name: `peg-${n}`, role: 'detail', v: 1,
      descriptors: ['peg', 'post'], material: 'dark steel', parent: 'subject',
      form: cyl(pegR, pegH, [x, y(z) + pegH / 2, z]) });
  const leg = (n: number, x: number, z: number): Omit<WorldObject, 'id'> => {
    const h = Math.max(0.04, y(z) - T / 2);
    return { kind: 'component', name: `leg-${n}`, role: 'structure', v: 1,
      descriptors: ['table leg'], material: 'walnut', parent: 'subject',
      form: box([0.05, h, 0.05], [x, h / 2, z]) };
  };
  const rim = (name: string, size: [number, number, number], position: [number, number, number]): Omit<WorldObject, 'id'> =>
    ({ kind: 'component', name, role: 'structure', v: 1,
      descriptors: ['rim', 'edge rail'], material: 'walnut', parent: 'subject',
      form: box(size, position, [tilt, 0, 0]) });
  const zRim = D / 2 - rimW / 2, xRim = W / 2 - rimW / 2;
  return [
    { kind: 'component', name: 'table', role: 'surface', v: 1,
      descriptors: ['tilted play surface', 'walnut table'], material: 'walnut', parent: 'subject',
      form: box([W, T, D], [0, cy, 0], [tilt, 0, 0]) },
    leg(1, -xRim, -zRim), leg(2, xRim, -zRim), leg(3, -xRim, zRim), leg(4, xRim, zRim),
    rim('rim-left', [rimW, rimH, D - 2 * rimW], [-xRim, y(0) + rimH / 2, 0]),
    rim('rim-right', [rimW, rimH, D - 2 * rimW], [xRim, y(0) + rimH / 2, 0]),
    rim('rim-top', [W - 2 * rimW, rimH, rimW], [0, y(-zRim) + rimH / 2, -zRim]),
    ramp(1, -0.3, -0.52, -0.42),       // guides the drop toward the right
    ramp(2, 0.28, -0.02, 0.42),        // sends it back across
    ramp(3, -0.18, 0.44, -0.5),        // final feed toward the gate
    peg(1, 0.05, -0.62), peg(2, -0.22, -0.28), peg(3, 0.38, -0.36), peg(4, 0.1, 0.2), peg(5, -0.42, 0.08),
    { kind: 'component', name: 'ball', role: 'detail', v: 1,
      descriptors: ['steel marble'], material: 'polished steel', parent: 'subject',
      form: { shape: 'sphere', size: [ballR * 2, ballR * 2, ballR * 2], position: [-0.48, y(-0.72) + ballR, -0.72] } },
    { kind: 'component', name: 'goal', role: 'detail', v: 1,
      descriptors: ['goal gate', 'brass'], material: 'brass', parent: 'subject',
      form: box([goalW, goalH, 0.03], [0.28, y(zRim) + goalH / 2, zRim]) },
  ];
}

/** world → solver layout. Falls back to the generated layout when
    the assembly doesn't exist yet (a first 'run' before sync). */
export function marbleLayout(w: WorldState | null, p: Params): MarbleLayout {
  const tilt = (p.tilt ?? 10) * DEG;
  const objs = w?.objects.length ? w.objects : (marbleObjects(p).map((o, i) => ({ ...o, id: `m${i}` })) as WorldObject[]);
  const surf = w && w.objects.some((o) => o.name === 'table') ? marbleSurface(w) : null;
  const table = objs.find((o) => o.name === 'table' && o.form)!;
  const ss = (o: WorldObject) => o.sizeScale ?? 1;
  // stored transforms live in the table frame; a pointer drag writes
  // world-frame offset deltas, so pull offsets back through the yaw
  const yaw = table.rotateY ?? 0;
  const cyw = Math.cos(yaw), syw = Math.sin(yaw);
  const pos = (o: WorldObject): [number, number] =>
    [o.form!.position[0] + (o.offset?.[0] ?? 0) * cyw - (o.offset?.[2] ?? 0) * syw,
     o.form!.position[2] + (o.offset?.[0] ?? 0) * syw + (o.offset?.[2] ?? 0) * cyw];
  const W = table.form!.size[0] * ss(table), D = table.form!.size[2] * ss(table);
  const cx = table.form!.position[0] + (table.offset?.[0] ?? 0);
  const cz = table.form!.position[2] + (table.offset?.[2] ?? 0);
  const xL = surf?.xL ?? cx - W / 2, xR = surf?.xR ?? cx + W / 2;
  const zT = surf?.zT ?? cz - D / 2, zB = surf?.zB ?? cz + D / 2;

  const segs: MarbleLayout['segs'] = [];
  const pegs: MarbleLayout['pegs'] = [];
  const rest = 0.55;
  for (const o of objs) {
    if (!o.form || !MARBLE_NAMES.test(o.name ?? '')) continue;
    if (o.name === 'table' || /^leg-/.test(o.name)) continue;
    const [x, z] = pos(o);
    const k = ss(o);
    if (/^ramp-\d+$/.test(o.name)) {
      const a = (o.rotateY ?? 0) + (o.form.rotation?.[1] ?? 0);
      const half = (o.form.size[0] / 2) * k;
      const dx = Math.cos(a) * half, dz = -Math.sin(a) * half;
      segs.push({ name: o.name, ax: x - dx, az: z - dz, bx: x + dx, bz: z + dz, rad: (o.form.size[2] / 2) * k, rest });
    } else if (/^peg-\d+$/.test(o.name)) {
      pegs.push({ name: o.name, x, z, r: (o.form.size[0] / 2) * k, rest: 0.5 });
    } else if (/^rim-/.test(o.name)) {
      // a moved rim honestly moves its wall — the run follows the table.
      // rims run along their LONG horizontal axis (side rims run in z)
      const a = o.rotateY ?? 0;
      const longZ = o.form.size[2] > o.form.size[0];
      const half = (Math.max(o.form.size[0], o.form.size[2]) / 2) * k;
      const dx = (longZ ? Math.sin(a) : Math.cos(a)) * half, dz = (longZ ? Math.cos(a) : -Math.sin(a)) * half;
      segs.push({ name: o.name, ax: x - dx, az: z - dz, bx: x + dx, bz: z + dz, rad: (Math.min(o.form.size[0], o.form.size[2]) / 2) * k + 0.005, rest: 0.5 });
    }
  }
  // anything else with a form inside the table bounds is an obstacle —
  // drop a mug on the table and the run honestly changes
  for (const o of objs) {
    if (!o.form || MARBLE_NAMES.test(o.name ?? '')) continue;
    const [x, z] = pos(o);
    if (x < xL || x > xR || z < zT || z > zB) continue;
    const k = ss(o);
    const hw = (o.form.size[0] / 2) * k, hd = (o.form.size[2] / 2) * k;
    const a = o.rotateY ?? 0;
    if (o.form.shape === 'cylinder' || o.form.shape === 'sphere') { pegs.push({ name: o.name, x, z, r: Math.max(hw, hd), rest: 0.5 }); continue; }
    // box footprint → four edges, rotated
    const cs = Math.cos(a), sn = Math.sin(a);
    const corner = (lx: number, lz: number): [number, number] => [x + lx * cs + lz * sn, z - lx * sn + lz * cs];
    const c = [corner(-hw, -hd), corner(hw, -hd), corner(hw, hd), corner(-hw, hd)];
    for (let i = 0; i < 4; i++) {
      const [ax, az] = c[i], [bx, bz] = c[(i + 1) % 4];
      segs.push({ name: o.name, ax, az, bx, bz, rad: 0.004, rest: 0.45 });
    }
  }
  const ball = objs.find((o) => o.name === 'ball' && o.form);
  const goal = objs.find((o) => o.name === 'goal' && o.form);
  const [bx, bz] = ball ? pos(ball) : [-0.48, zT + 0.2];
  const [gx] = goal ? pos(goal) : [0.28, 0];
  return {
    tilt, xL, xR, zT, zB,
    spawn: { x: bx, z: bz, r: ball ? (ball.form!.size[0] / 2) * ss(ball) : MARBLE.ballR },
    goal: { x: gx, halfW: goal ? (goal.form!.size[0] / 2) * ss(goal) : MARBLE.goalW / 2 },
    segs, pegs,
  };
}

/** keep the assembly's geometry honest — params own the table tilt
    and slab; transforms (offset/rotateY/sizeScale) are preserved.
    `create` inserts the at-rest kit once; afterwards a missing part
    stays missing — a user deletion is a design decision, and a run
    without the part is a different, honest run. */
export function syncMarbleAssembly(w: WorldState, p: Params, create = false): boolean {
  const wanted = new Map<string, Omit<WorldObject, 'id'>>();
  for (const o of marbleObjects(p)) wanted.set(o.name, o);
  let changed = false;
  const before = w.objects.length;
  w.objects = w.objects.filter((o) => !MARBLE_NAMES.test(o.name ?? '') || wanted.has(o.name));
  if (w.objects.length !== before) changed = true;
  const byName = (n: string) => w.objects.find((o) => o.name === n);
  for (const [name, spec] of wanted) {
    const ex = byName(name);
    if (!ex) {
      if (create) { w.objects.push({ ...spec, id: `marble-${name}` } as WorldObject); changed = true; }
      continue;
    }
    // geometry follows params; transforms are the user's — keep them
    if (JSON.stringify(ex.form) !== JSON.stringify(spec.form)) { ex.form = spec.form; changed = true; }
    if (spec.rotateY !== undefined && ex.rotateY === undefined) { ex.rotateY = spec.rotateY; changed = true; }
    if (ex.material !== spec.material) { ex.material = spec.material; changed = true; }
  }
  return changed;
}
