// ─────────────────────────────────────────────────────────────
// SCOTCH-YOKE ASSEMBLY — the canonical mechanism: a crank turns
// pure rotation into pure translation. Same contract as the
// chair/rocket assemblies: entities are real WorldObjects with
// stable names, forms follow resolved params, identity persists.
//
//   static:   base, pedestal, post-l, post-r, rail-t, rail-b
//   spin:     wheel, shaft, crank-web — rotate about z at the axle
//   orbit:    crank-pin               — rides the wheel at radius r
//   slide:    yoke-l/r/t/b, rod, output — translate along x
//
// The kinematics are the geometry: crank radius r = stroke/2, the
// pin's x drives the yoke frame, its y slides inside the slot.
// Wheel plane is x-y (facing +z); the guide housing stands in
// front of it on the base.
// ─────────────────────────────────────────────────────────────

import type { WorldObject, WorldState } from '../core/types';

// same shape as sim/run's Params — kept local so construct never
// reaches into the sim layer (ADR 0004)
type Params = { [k: string]: number };

const box = (size: [number, number, number], position: [number, number, number]) => ({ shape: 'box' as const, size, position });
const cylZ = (r: number, len: number, position: [number, number, number]) =>
  ({ shape: 'cylinder' as const, size: [r * 2, len, r * 2] as [number, number, number], position, rotation: [Math.PI / 2, 0, 0] as [number, number, number] });

/** mechanism entity names — the run's dependency signature covers
    exactly this set; the pose mapper reads it too */
export const MECH_NAMES = /^(base|pedestal|post-[lr]|rail-[tb]|wheel|shaft|crank-web|crank-pin|yoke-[lrtb]|rod|output)$/;
/** names the pose SPINS about their local z (the crank's motion) */
export const MECH_SPIN = /^wheel$|^shaft$|^crank-web$/;
/** the pin — orbits the axle */
export const MECH_ORBIT = /^crank-pin$/;
/** the translating set — the linear output */
export const MECH_SLIDE = /^yoke-[lrtb]$|^rod$|^output$/;

/** resolved geometry from params — the only place mech dims live */
export function mechanismDims(p: Params) {
  const stroke = Math.max(0.02, p.stroke || 0.14);   // slider travel (m)
  const r = stroke / 2;                               // crank radius
  const A = 0.34;                                     // axle height above ground
  const pinR = 0.008, clr = 0.004;                    // pin radius + slot clearance
  const plateT = 0.012, plateZD = 0.022, yokeZ = 0.02;
  const rodL = 0.16;
  const slotHalfW = pinR + clr;                       // slot interior half-width (x)
  const slotHalfH = r + pinR + clr;                   // slot interior half-height (y)
  const yokeOutH = 2 * (slotHalfH + plateT);          // yoke frame outer height
  const yokeOutW = 2 * (slotHalfW + plateT);          // yoke frame outer width
  const x0 = r;                                       // slot/pin center at rest (θ=0)
  const rodX0 = x0 + yokeOutW / 2;                    // rod start (yoke's right face)
  const outX = rodX0 + rodL + 0.025;                  // output block center — flush with the rod tip
  const postL = -(r + 0.05);                          // left guide post — past the wheel's edge
  const postR = outX + 0.05 + 0.03;                   // right post — past the output's travel
  const railGap = 0.004, railT = 0.014;
  const railY = yokeOutH / 2 + railGap + railT / 2;   // rail center offset from axle
  const railL = postR - postL;
  return { stroke, r, A, pinR, clr, plateT, plateZD, yokeZ, rodL, slotHalfH, yokeOutH, yokeOutW, x0, rodX0, outX, postL, postR, railY, railL };
}

/** build the component list (ids assigned by the world) */
export function mechanismObjects(p: Params): Omit<WorldObject, 'id'>[] {
  const d = mechanismDims(p);
  const { r, A } = d;
  const part = (name: string, role: WorldObject['role'], material: string, form: WorldObject['form'], descriptors: string[]): Omit<WorldObject, 'id'> =>
    ({ kind: 'component', name, role, v: 1, descriptors, material, parent: 'subject', form });
  return [
    // ── the static frame — the guide housing the yoke slides in ──
    part('base', 'structure', 'cast iron', box([0.62, 0.04, 0.16], [d.postL + d.railL / 2, 0.02, 0.005]), ['base', 'bed plate']),
    part('pedestal', 'structure', 'cast iron', box([0.04, A - 0.04, 0.03], [0, (A + 0.04) / 2, -0.05]), ['axle pedestal', 'bearing mount']),
    part('post-l', 'structure', 'cast iron', box([0.02, A + d.railY + 0.007 - 0.04, 0.024], [d.postL, 0.04 + (A + d.railY + 0.007 - 0.04) / 2, d.yokeZ]), ['guide post']),
    part('post-r', 'structure', 'cast iron', box([0.02, A + d.railY + 0.007 - 0.04, 0.024], [d.postR, 0.04 + (A + d.railY + 0.007 - 0.04) / 2, d.yokeZ]), ['guide post']),
    part('rail-t', 'structure', 'brushed steel', box([d.railL, 0.014, d.plateZD], [d.postL + d.railL / 2, A + d.railY, d.yokeZ]), ['guide rail', 'upper rail']),
    part('rail-b', 'structure', 'brushed steel', box([d.railL, 0.014, d.plateZD], [d.postL + d.railL / 2, A - d.railY, d.yokeZ]), ['guide rail', 'lower rail']),
    // ── the rotating set — spins about the axle (local z) ──
    part('wheel', 'structure', 'polished steel', cylZ(r * 0.95, 0.018, [0, A, -0.02]), ['crank wheel', 'flywheel', 'crank']),
    part('shaft', 'structure', 'steel', cylZ(0.006, 0.07, [0, A, -0.02]), ['crankshaft', 'axle', 'drive shaft']),
    part('crank-web', 'detail', 'brass', box([r * 1.9, 0.014, 0.006], [0, A, -0.008]), ['crank web', 'crank arm']),
    // ── the pin — orbits at radius r, rides the yoke slot ──
    part('crank-pin', 'detail', 'brass', cylZ(d.pinR, 0.05, [d.x0, A, 0.012]), ['crank pin', 'crankpin', 'pin']),
    // ── the translating set — the linear output ──
    part('yoke-l', 'structure', 'steel', box([d.plateT, d.yokeOutH, d.plateZD], [d.x0 - d.yokeOutW / 2 + d.plateT / 2, A, d.yokeZ]), ['yoke', 'slider', 'slot cheek']),
    part('yoke-r', 'structure', 'steel', box([d.plateT, d.yokeOutH, d.plateZD], [d.x0 + d.yokeOutW / 2 - d.plateT / 2, A, d.yokeZ]), ['yoke', 'slider', 'slot cheek']),
    part('yoke-t', 'structure', 'steel', box([d.yokeOutW, d.plateT, d.plateZD], [d.x0, A + d.slotHalfH + d.plateT / 2, d.yokeZ]), ['yoke', 'slider']),
    part('yoke-b', 'structure', 'steel', box([d.yokeOutW, d.plateT, d.plateZD], [d.x0, A - d.slotHalfH - d.plateT / 2, d.yokeZ]), ['yoke', 'slider']),
    part('rod', 'structure', 'polished steel', box([d.rodL, 0.016, 0.016], [d.rodX0 + d.rodL / 2, A, d.yokeZ]), ['connecting rod', 'output rod', 'piston rod']),
    part('output', 'detail', 'dark steel', box([0.05, 0.05, 0.036], [d.outX, A, d.yokeZ]), ['output block', 'piston', 'slider block']),
  ];
}

/** ensure the canonical mechanism exists and its geometry matches
    the resolved params — same sync contract as syncChairAssembly */
export function syncMechanismAssembly(w: WorldState, p: Params): boolean {
  const wanted = new Map<string, Omit<WorldObject, 'id'>>();
  for (const o of mechanismObjects(p)) wanted.set(o.name, o);
  let changed = false;
  const before = w.objects.length;
  w.objects = w.objects.filter((o) => !MECH_NAMES.test(o.name) || wanted.has(o.name));
  if (w.objects.length !== before) changed = true;
  const byName = (n: string) => w.objects.find((o) => o.name === n);
  for (const [name, spec] of wanted) {
    const existing = byName(name);
    if (!existing) {
      w.objects.push({ ...spec, id: `component_${w.seed}_${(w.entitySequence = (w.entitySequence ?? 0) + 1)}`, parent: w.subjectId } as WorldObject);
      changed = true;
      continue;
    }
    const f = spec.form!;
    const ef = existing.form;
    const same = ef && ef.shape === f.shape
      && JSON.stringify(ef.size) === JSON.stringify(f.size)
      && JSON.stringify(ef.position) === JSON.stringify(f.position)
      && JSON.stringify(ef.rotation) === JSON.stringify(f.rotation);
    if (!same) { existing.form = f; existing.v = (existing.v ?? 0) + 1; changed = true; }
    if (existing.parent !== w.subjectId && w.subjectId) { existing.parent = w.subjectId; existing.v = (existing.v ?? 0) + 1; changed = true; }
  }
  return changed;
}
