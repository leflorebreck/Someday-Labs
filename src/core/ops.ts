// ─────────────────────────────────────────────────────────────
// OPERATIONS — the typed mutation contract for the new shell.
// Every edit (pointer, inspector, command bar, bus) lowers to the
// same Intent[] the interpreter produces, so there is still exactly
// ONE mutation path: op → intents → applyIntents → commit.
// `invert` computes best-effort inverse ops for batch undo; true
// undo remains the history graph / engine undoStack.
// ─────────────────────────────────────────────────────────────

import type { Environment, Intent, WorldObject, WorldState } from './types';
import { applyIntents } from './world';

export type Op =
  | { kind: 'transform-entity'; id: string; delta?: [number, number, number]; rotateY?: number; scale?: number }
  | { kind: 'set-param'; key: string; value: number }
  | { kind: 'duplicate-entity'; id: string; delta?: [number, number, number]; targetId?: string }
  | { kind: 'delete-entity'; id: string }
  | { kind: 'add-entity'; object: Omit<WorldObject, 'id'> & { id?: string } }
  | { kind: 'set-material'; id: string; material: string; color?: string }
  | { kind: 'set-environment'; field: 'location' | 'time' | 'weather' | 'lighting'; value: string }
  | { kind: 'place-on'; id: string; targetId: string }
  | { kind: 'attach'; id: string; targetId: string; offset?: [number, number, number] }
  | { kind: 'detach'; id: string }
  | { kind: 'reset-position'; id: string }
  | { kind: 'batch'; ops: Op[]; label?: string };

export interface DiffEntry {
  entity?: string;
  entityName?: string;
  field: string;
  before: unknown;
  after: unknown;
}

export interface OpResult {
  world: WorldState;
  diff: DiffEntry[];
  changed: boolean;
  inverse: Op[];
}

const nameOf = (w: WorldState, id: string) => w.objects.find((o) => o.id === id)?.name ?? id;

// ── op → intents (needs the world for id→match resolution) ───

export function opIntents(op: Op, world: WorldState): Intent[] {
  switch (op.kind) {
    case 'transform-entity': {
      const out: Intent[] = [];
      // below the pointer's own click-vs-drag guard, a gesture is a
      // click — no intents, no change, honest "no change" report
      if (op.delta && Math.hypot(...op.delta) >= 0.005) out.push({ type: 'move-entity', id: op.id, delta: op.delta });
      if (op.rotateY !== undefined && Math.abs(op.rotateY) >= 0.005) out.push({ type: 'rotate-entity', id: op.id, delta: op.rotateY });
      if (op.scale !== undefined && Math.abs(op.scale - 1) >= 0.005) out.push({ type: 'resize-entity', id: op.id, factor: op.scale });
      return out;
    }
    case 'set-param':
      // `${key} = ${value}` parses through parseAssumption's generic
      // rule — the op stays on the validated interpreter path
      return [{ type: 'sim-assume', text: `${op.key} = ${op.value}`, label: `${op.key} → ${op.value}` }];
    case 'duplicate-entity':
      return [{ type: 'duplicate-entity', id: op.id, delta: op.delta, targetId: op.targetId }];
    case 'delete-entity':
      return [{ type: 'remove-object', match: nameOf(world, op.id) }];
    case 'add-entity': {
      const { id: _id, ...rest } = op.object;
      return [{ type: 'add-object', object: rest }];
    }
    case 'set-material': {
      const out: Intent[] = [];
      if (op.material) out.push({ type: 'use-material', material: op.material, scope: 'all', match: nameOf(world, op.id) });
      if (op.color) out.push({ type: 'set-color', match: nameOf(world, op.id), color: op.color });
      return out;
    }
    case 'set-environment':
      if (op.field === 'location') return [{ type: 'set-location', location: op.value }];
      if (op.field === 'time') return [{ type: 'set-time', timeOfDay: op.value as Environment['timeOfDay'] }];
      if (op.field === 'weather') return [{ type: 'set-weather', weather: op.value as Environment['weather'] }];
      return [{ type: 'set-lighting', lighting: op.value }];
    case 'place-on':
      return [{ type: 'place-on', id: op.id, targetId: op.targetId }];
    case 'attach':
      return [{ type: 'attach-entity', id: op.id, targetId: op.targetId, offset: op.offset }];
    case 'detach':
      return [{ type: 'detach-entity', id: op.id }];
    case 'reset-position': {
      // `offset` is the only field that's a pure user delta over the
      // authored layout — rotateY/sizeScale are absolute authored
      // values, so "reset" can only honestly mean the position delta
      const o = world.objects.find((x) => x.id === op.id);
      if (!o || !o.offset || Math.hypot(...o.offset) < 0.005) return [];
      return [{ type: 'move-entity', id: op.id, delta: [-o.offset[0], -o.offset[1], -o.offset[2]] }];
    }
    case 'batch':
      return op.ops.flatMap((o) => opIntents(o, world));
  }
}

// ── structural diff — what the operation actually changed ────

const TRANSFORM_FIELDS = ['offset', 'rotateY', 'sizeScale', 'parent', 'attachOffset', 'attachYaw'] as const;

export function diffWorlds(a: WorldState, b: WorldState): DiffEntry[] {
  const out: DiffEntry[] = [];
  const byId = new Map(a.objects.map((o) => [o.id, o]));
  const bIds = new Set(b.objects.map((o) => o.id));
  for (const o of b.objects) {
    const prev = byId.get(o.id);
    if (!prev) { out.push({ entity: o.id, entityName: o.name, field: 'objects', before: null, after: 'added' }); continue; }
    for (const f of TRANSFORM_FIELDS) {
      const x = JSON.stringify(prev[f] ?? null), y = JSON.stringify(o[f] ?? null);
      if (x !== y) out.push({ entity: o.id, entityName: o.name, field: f, before: prev[f] ?? null, after: o[f] ?? null });
    }
    if (prev.material !== o.material) out.push({ entity: o.id, entityName: o.name, field: 'material', before: prev.material ?? null, after: o.material ?? null });
    if (JSON.stringify(prev.descriptors) !== JSON.stringify(o.descriptors))
      out.push({ entity: o.id, entityName: o.name, field: 'descriptors', before: prev.descriptors, after: o.descriptors });
  }
  for (const o of a.objects) if (!bIds.has(o.id))
    out.push({ entity: o.id, entityName: o.name, field: 'objects', before: 'present', after: 'removed' });
  for (const k of new Set([...Object.keys(a.simParams ?? {}), ...Object.keys(b.simParams ?? {})])) {
    const x = a.simParams?.[k], y = b.simParams?.[k];
    if (x !== y) out.push({ field: `simParams.${k}`, before: x ?? null, after: y ?? null });
  }
  for (const f of ['location', 'timeOfDay', 'weather'] as const) {
    const x = a.environment?.[f], y = b.environment?.[f];
    if (JSON.stringify(x ?? null) !== JSON.stringify(y ?? null)) out.push({ field: `environment.${f}`, before: x ?? null, after: y ?? null });
  }
  if (JSON.stringify(a.lighting ?? []) !== JSON.stringify(b.lighting ?? []))
    out.push({ field: 'lighting', before: a.lighting, after: b.lighting });
  if ((a.simulations?.length ?? 0) !== (b.simulations?.length ?? 0))
    out.push({ field: 'simulations', before: a.simulations?.length ?? 0, after: b.simulations?.length ?? 0 });
  return out;
}

// ── apply + invert (pure — usable in tests and previews) ─────

export function applyOp(world: WorldState, op: Op): OpResult {
  const next = applyIntents(world, opIntents(op, world));
  const diff = diffWorlds(world, next);
  return { world: next, diff, changed: next.stateVersion !== world.stateVersion || diff.length > 0, inverse: invertOp(world, op) };
}

export function invertOp(world: WorldState, op: Op): Op[] {
  const obj = (id: string) => world.objects.find((o) => o.id === id);
  switch (op.kind) {
    case 'transform-entity': {
      if (!obj(op.id)) return [];
      const inv: Op = { kind: 'transform-entity', id: op.id };
      if (op.delta) inv.delta = [-op.delta[0], -op.delta[1], -op.delta[2]];
      if (op.rotateY !== undefined) inv.rotateY = -op.rotateY;
      if (op.scale !== undefined && op.scale !== 0) inv.scale = 1 / op.scale;
      return [inv];
    }
    case 'set-param': {
      const prev = world.simParams?.[op.key];
      return prev === undefined ? [] : [{ kind: 'set-param', key: op.key, value: prev }];
    }
    case 'duplicate-entity': return []; // new id unknowable pre-apply — undo via history
    case 'delete-entity': {
      const o = obj(op.id); if (!o) return [];
      const { id: _drop, ...rest } = o;
      return [{ kind: 'add-entity', object: { ...rest, id: op.id } }];
    }
    case 'add-entity': {
      const made = world.objects.find((o) => o.id === op.object.id || (o.name === op.object.name && o !== obj(op.object.id ?? '∅')));
      return made ? [{ kind: 'delete-entity', id: made.id }] : [];
    }
    case 'set-material': {
      const o = obj(op.id); if (!o) return [];
      return [{ kind: 'set-material', id: op.id, material: o.material ?? '' }];
    }
    case 'set-environment': {
      if (op.field === 'lighting') {
        const prev = world.lighting?.[0];
        return prev === undefined ? [] : [{ kind: 'set-environment', field: op.field, value: prev }];
      }
      const envKey = op.field === 'time' ? 'timeOfDay' : op.field;
      const prev = world.environment?.[envKey];
      return prev === undefined ? [] : [{ kind: 'set-environment', field: op.field, value: String(prev) }];
    }
    case 'place-on': case 'attach': {
      const o = obj(op.id);
      return o?.parent ? [{ kind: 'attach', id: op.id, targetId: o.parent, offset: o.attachOffset }] : [{ kind: 'detach', id: op.id }];
    }
    case 'detach': {
      const o = obj(op.id);
      return o?.parent ? [{ kind: 'attach', id: op.id, targetId: o.parent, offset: o.attachOffset }] : [];
    }
    case 'reset-position': {
      const o = obj(op.id);
      if (!o || !o.offset) return [];
      return [{ kind: 'transform-entity', id: op.id, delta: [...o.offset] }];
    }
    case 'batch':
      return [...op.ops].reverse().flatMap((o) => invertOp(world, o));
  }
}

/** one-line human caption for a diff — the command chip's truth. */
export function diffCaption(diff: DiffEntry[]): string {
  if (!diff.length) return 'no change';
  const bits = diff.slice(0, 3).map((d) => {
    const who = d.entityName ?? d.entity ?? d.field.split('.')[0];
    if (d.field === 'objects') return d.after === 'added' ? `+${who}` : `−${who}`;
    const fmt = (v: unknown) => Array.isArray(v) ? v.map((n) => (+n).toFixed(2)).join(',') : v == null ? '—' : String(v);
    return `${who} ${d.field} ${fmt(d.before)} → ${fmt(d.after)}`;
  });
  return bits.join(' · ') + (diff.length > 3 ? ` · +${diff.length - 3} more` : '');
}
