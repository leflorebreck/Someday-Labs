// ─────────────────────────────────────────────────────────────
// BLOCK TOWER — the canonical topple assembly. Same contract as
// chair/marble: entities are real WorldObjects with stable names;
// params own the structure, transforms own the layout.
//
//   block-N  — alternating-orientation slabs (Jenga rhythm); their
//              count IS the tower height the solver reads
//   plinth   — the base the tower stands on
//
// The dynamics treat the stack as one rigid column (the solver is
// the shared topple model) — but each block is a real entity you
// can drag, delete, or resize, and doing so stales the recorded run
// through the dependency signature like everything else.
// ─────────────────────────────────────────────────────────────

import type { WorldObject, WorldState } from '../core/types';
import type { Params } from '../sim/run';

export const TOWER = {
  blockW: 0.24,     // block face width (m)
  blockH: 0.075,    // block thickness — the stacking pitch (m)
  blockD: 0.24,
  plinthH: 0.04,
  plinthW: 0.5,
  maxBlocks: 14,
  minBlocks: 2,
};
export const TOWER_NAMES = /^block-\d+$|^plinth$/;

export function towerObjects(p: Params): Omit<WorldObject, 'id'>[] {
  const n = Math.max(TOWER.minBlocks, Math.min(TOWER.maxBlocks, Math.round(p.blocks ?? 7)));
  const { blockW, blockH, blockD, plinthH, plinthW } = TOWER;
  const out: Omit<WorldObject, 'id'>[] = [
    { kind: 'component', name: 'plinth', role: 'structure', v: 1,
      descriptors: ['plinth', 'base'], material: 'concrete', parent: 'subject',
      form: { shape: 'box', size: [plinthW, plinthH, plinthW], position: [0, plinthH / 2, 0] } },
  ];
  for (let i = 0; i < n; i++) {
    const yaw = i % 2 === 0 ? 0 : Math.PI / 2;   // Jenga rhythm
    out.push({ kind: 'component', name: `block-${i + 1}`, role: 'structure', v: 1,
      descriptors: ['block'], material: 'walnut', parent: 'subject',
      rotateY: yaw,
      form: { shape: 'box', size: [blockW, blockH, blockD], position: [0, plinthH + blockH * (i + 0.5), 0] } });
  }
  return out;
}

/** keep geometry honest — the block count follows the `blocks`
    param; transforms and deletions are the user's and stay theirs.
    `grow` (the batch actually changed the count) may top the stack
    up — but only ABOVE the previous top: a block the user deleted
    below stays deleted, and a rerun never resurrects anything. */
export function syncTowerAssembly(w: WorldState, p: Params, create = false, grow = false): boolean {
  const wanted = new Map<string, Omit<WorldObject, 'id'>>();
  for (const o of towerObjects(p)) wanted.set(o.name, o);
  let changed = false;
  // the stack's current top — growth lands above it, deletions below it hold
  const topIdx = w.objects.reduce((m, o) => {
    const n = o.name?.match(/^block-(\d+)$/);
    return n ? Math.max(m, +n[1]) : m;
  }, 0);
  const before = w.objects.length;
  w.objects = w.objects.filter((o) => !TOWER_NAMES.test(o.name ?? '') || wanted.has(o.name));
  if (w.objects.length !== before) changed = true;
  const byName = (n: string) => w.objects.find((o) => o.name === n);
  for (const [name, spec] of wanted) {
    const ex = byName(name);
    if (!ex) {
      const idx = +(name.match(/^block-(\d+)$/)?.[1] ?? 0);
      if (create || (grow && idx > topIdx)) { w.objects.push({ ...spec, id: `tower-${name}` } as WorldObject); changed = true; }
      continue;
    }
    if (JSON.stringify(ex.form) !== JSON.stringify(spec.form)) { ex.form = spec.form; changed = true; }
    if (spec.rotateY !== undefined && ex.rotateY === undefined) { ex.rotateY = spec.rotateY; changed = true; }
    if (ex.material !== spec.material) { ex.material = spec.material; changed = true; }
  }
  return changed;
}
