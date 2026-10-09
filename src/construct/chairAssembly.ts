// ─────────────────────────────────────────────────────────────
// CHAIR ASSEMBLY — the canonical constructed chair. Same contract
// as the rocket assembly: entities are real WorldObjects with
// stable names, forms follow resolved params, identity persists.
//
//   seat, back, leg-1…leg-4 — all parented to the subject so the
//   whole thing tips as one rigid body around the rear-bottom edge.
// ─────────────────────────────────────────────────────────────

import type { WorldObject, WorldState } from '../core/types';
import type { Params } from '../sim/run';

const box = (size: [number, number, number], position: [number, number, number]) => ({ shape: 'box' as const, size, position });

/** resolved geometry from params — the only place chair dims live */
export function chairDims(p: Params) {
  const W = p.width ?? 0.46;                    // across
  const D = p.depth ?? 0.46;                    // front-to-back
  const seatH = 0.45;                            // leg length — fixed
  const thick = 0.045;
  const H = Math.max(seatH + 0.2, p.height ?? 0.95);
  const backH = H - seatH - thick;               // backrest above the seat
  const legT = Math.min(0.05, W * 0.11);
  const inset = legT / 2 + 0.012;                // legs just inside the edges
  return { W, D, seatH, thick, backH, legT, inset, H };
}

/** build the component list (ids assigned by the world) */
export function chairObjects(p: Params): Omit<WorldObject, 'id'>[] {
  const { W, D, seatH, thick, backH, legT, inset } = chairDims(p);
  const legAt = (x: number, z: number) => ({
    kind: 'component' as const, role: 'structure' as const, v: 1,
    descriptors: ['leg'], material: 'beech wood', parent: 'subject',
    form: box([legT, seatH, legT], [x, seatH / 2, z]),
  });
  return [
    { kind: 'component', name: 'seat', role: 'structure', v: 1,
      descriptors: ['seat'], material: 'oak wood', parent: 'subject',
      form: box([W, thick, D], [0, seatH + thick / 2, 0]) },
    { kind: 'component', name: 'back', role: 'structure', v: 1,
      descriptors: ['backrest'], material: 'oak wood', parent: 'subject',
      form: box([W, backH, thick], [0, seatH + thick + backH / 2, -D / 2 + thick / 2]) },
    { ...legAt(-W / 2 + inset, -D / 2 + inset), name: 'leg-1' },   // rear-left
    { ...legAt(W / 2 - inset, -D / 2 + inset), name: 'leg-2' },    // rear-right
    { ...legAt(-W / 2 + inset, D / 2 - inset), name: 'leg-3' },    // front-left
    { ...legAt(W / 2 - inset, D / 2 - inset), name: 'leg-4' },     // front-right
  ];
}

/** chair entity names — the rigid body the tip pose rotates */
export const CHAIR_NAMES = /^seat$|^back$|^leg-\d+$/;

/** ensure the canonical chair exists and its geometry matches the
    resolved params — same sync contract as syncRocketAssembly */
export function syncChairAssembly(w: WorldState, p: Params): boolean {
  const wanted = new Map<string, Omit<WorldObject, 'id'>>();
  for (const o of chairObjects(p)) wanted.set(o.name, o);
  let changed = false;
  const before = w.objects.length;
  w.objects = w.objects.filter((o) => !CHAIR_NAMES.test(o.name) || wanted.has(o.name));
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
      && JSON.stringify(ef.position) === JSON.stringify(f.position);
    if (!same) { existing.form = f; existing.v = (existing.v ?? 0) + 1; changed = true; }
    if (existing.parent !== w.subjectId && w.subjectId) { existing.parent = w.subjectId; existing.v = (existing.v ?? 0) + 1; changed = true; }
  }
  return changed;
}
