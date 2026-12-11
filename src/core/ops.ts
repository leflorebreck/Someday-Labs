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
  | { kind: 'set-grounding'; grounding: import('./grounding').Grounding }
  | { kind: 'build-grounded' }
  | { kind: 'begin-design'; subject: string }
  | { kind: 'position-metric'; id: string; at?: [number, number, number]; relation?: NonNullable<WorldObject['spatial']>['relation'] }
  | { kind: 'dimension-metric'; id: string; size: [number, number, number] }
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
  | { kind: 'place-object'; id?: string; match?: string; at: [number, number]; yaw?: number }
  | { kind: 'unplace-object'; id?: string; match?: string }
  | { kind: 'reset-position'; id: string }
  | { kind: 'batch'; ops: Op[]; label?: string }
  // ── world-engine ops — same canonical path, world sections ──
  | { kind: 'world-generate'; spec: import('./worldmodel').WorldSpec; seed?: number }
  | { kind: 'spec-update'; patch: Partial<import('./worldmodel').WorldSpec> }
  | { kind: 'set-laws'; laws: Partial<import('./worldmodel').WorldLaws> }
  | { kind: 'world-time'; time: Partial<import('./worldmodel').WorldTime> }
  | { kind: 'world-weather'; weather: Partial<import('./worldmodel').WorldWeather> }
  | { kind: 'sculpt-terrain'; stroke: import('./worldmodel').SculptStroke }
  | { kind: 'paint-biome'; stroke: import('./worldmodel').PaintStroke }
  | { kind: 'scatter-brush'; stroke: import('./worldmodel').ScatterStroke }
  | { kind: 'add-spline'; spline: import('./worldmodel').SplineDelta }
  | { kind: 'water-edit'; edit: import('./worldmodel').WaterEdit }
  | { kind: 'name-region'; region: import('./worldmodel').Region }
  | { kind: 'regen-region'; regionId: string; subSpec?: Partial<import('./worldmodel').WorldSpec> }
  | { kind: 'remove-delta'; section: keyof import('./worldmodel').WorldDeltas; id: string }
  | { kind: 'set-spawn'; point: import('./worldmodel').SpawnPoint }
  | { kind: 'set-avatar'; avatar: Partial<import('./worldmodel').AvatarState> }
  | { kind: 'set-reality'; settings: Partial<import('./worldmodel').RealitySettings> }
  | { kind: 'set-challenge'; challenge: import('./worldmodel').WorldChallenge | null }
  | { kind: 'world-restore'; sections: Partial<Pick<WorldState, 'generation' | 'deltas' | 'laws' | 'time' | 'weather' | 'spawn' | 'avatar' | 'reality'>> }
  | { kind: 'drive-record'; drive: import('./worldmodel').DriveLog };  // a drive's recorded inputs — Phase 12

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
    case 'set-grounding': return [{ type: 'set-grounding', grounding: op.grounding }];
    case 'build-grounded': return [{ type: 'build-grounded' }];
    case 'begin-design': return world.subject ? [] : [{ type: 'imagine', subject: op.subject, kind: 'object' }];
    case 'position-metric': return [{ type: 'position-metric', id: op.id, at: op.at, relation: op.relation }];
    case 'dimension-metric': return [{ type: 'dimension-metric', id: op.id, size: op.size }];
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
      return [{ type: 'remove-object', id: op.id, match: nameOf(world, op.id) }];
    case 'add-entity': {
      return [{ type: 'add-object', object: op.object }];
    }
    case 'set-material': {
      const out: Intent[] = [];
      if (op.material) out.push({ type: 'use-material', id: op.id, material: op.material, scope: 'all', match: nameOf(world, op.id) });
      if (op.color) out.push({ type: 'set-color', id: op.id, match: nameOf(world, op.id), color: op.color });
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
    case 'place-object':
      return [{ type: 'place-object', id: op.id, match: op.match, at: op.at, yaw: op.yaw }];
    case 'unplace-object':
      return [{ type: 'unplace-object', id: op.id, match: op.match }];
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
    // ── world ops lower 1:1 — the intent carries the full payload ──
    case 'world-generate':
      return [{ type: 'world-generate', spec: op.spec, seed: op.seed ?? world.generation?.seed ?? world.seed }];
    case 'spec-update': return [{ type: 'spec-update', patch: op.patch }];
    case 'set-laws': return [{ type: 'set-laws', laws: op.laws }];
    case 'world-time': return [{ type: 'world-time', time: op.time }];
    case 'world-weather': return [{ type: 'world-weather', weather: op.weather }];
    case 'sculpt-terrain': return [{ type: 'sculpt-terrain', stroke: op.stroke }];
    case 'paint-biome': return [{ type: 'paint-biome', stroke: op.stroke }];
    case 'scatter-brush': return [{ type: 'scatter-brush', stroke: op.stroke }];
    case 'add-spline': return [{ type: 'add-spline', spline: op.spline }];
    case 'water-edit': return [{ type: 'water-edit', edit: op.edit }];
    case 'name-region': return [{ type: 'name-region', region: op.region }];
    case 'regen-region': return [{ type: 'regen-region', regionId: op.regionId, subSpec: op.subSpec }];
    case 'remove-delta': return [{ type: 'remove-delta', section: op.section, id: op.id }];
    case 'set-spawn': return [{ type: 'set-spawn', point: op.point }];
    case 'set-avatar': return [{ type: 'set-avatar', avatar: op.avatar }];
    case 'set-reality': return [{ type: 'set-reality', settings: op.settings }];
    case 'set-challenge': return [{ type: 'set-challenge', challenge: op.challenge }];
    case 'world-restore': return [{ type: 'world-restore', sections: op.sections }];
    case 'drive-record': return [{ type: 'drive-record', drive: op.drive }];
  }
}

// ── structural diff — what the operation actually changed ────

const TRANSFORM_FIELDS = ['offset', 'rotateY', 'sizeScale', 'parent', 'placedOn', 'attachOffset', 'attachYaw', 'spatial', 'form'] as const;

export function diffWorlds(a: WorldState, b: WorldState): DiffEntry[] {
  const out: DiffEntry[] = [];
  if (a.subject !== b.subject) out.push({ field: 'subject', before: a.subject, after: b.subject });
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
  // ── world sections — deltas are logs (count + last id); laws,
  //    time, weather, spec compare whole. ──
  for (const sec of ['terrain', 'surface', 'water', 'splines', 'regions', 'scatters'] as const) {
    const x = a.deltas?.[sec]?.length ?? 0, y = b.deltas?.[sec]?.length ?? 0;
    const xLast = a.deltas?.[sec]?.[x - 1]?.id, yLast = b.deltas?.[sec]?.[y - 1]?.id;
    // regions are edited in place (rename, regen seed) — compare content
    const inPlace = sec === 'regions' && JSON.stringify(a.deltas?.regions ?? []) !== JSON.stringify(b.deltas?.regions ?? []);
    if (x !== y || xLast !== yLast || inPlace)
      out.push({ field: `deltas.${sec}`, before: `${x}${xLast ? ` …${xLast}` : ''}`, after: `${y}${yLast ? ` …${yLast}` : ''}${inPlace && x === y ? ' (edited)' : ''}` });
  }
  // the whole generation record — a same-spec reseed ("another like
  // it") changes only the seed and must still read as a real change
  if (JSON.stringify(a.generation ?? null) !== JSON.stringify(b.generation ?? null))
    out.push({ field: 'world.spec', before: a.generation?.spec ? 'set' : null, after: b.generation?.spec ? 'set' : null });
  if (JSON.stringify(a.laws ?? null) !== JSON.stringify(b.laws ?? null))
    out.push({ field: 'world.laws', before: a.laws, after: b.laws });
  if (JSON.stringify(a.time ?? null) !== JSON.stringify(b.time ?? null))
    out.push({ field: 'world.time', before: a.time, after: b.time });
  if (JSON.stringify(a.weather ?? null) !== JSON.stringify(b.weather ?? null))
    out.push({ field: 'world.weather', before: a.weather, after: b.weather });
  // avatar/spawn/reality are canonical state too — the bus drops ops
  // whose diff is empty, so these must be visible
  for (const f of ['avatar', 'spawn', 'reality', 'placements', 'challenge', 'grounding', 'space', 'drive'] as const) {
    if (JSON.stringify(a[f] ?? null) !== JSON.stringify(b[f] ?? null))
      out.push({ field: `world.${f}`, before: a[f] ? 'set' : null, after: b[f] ? 'set' : null });
  }
  // the space build state is the honest headline, not just 'set'
  if (a.space?.buildState !== b.space?.buildState)
    out.push({ field: 'space.buildState', before: a.space?.buildState ?? null, after: b.space?.buildState ?? null });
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
    case 'set-grounding': case 'build-grounded': return []; // exact undo uses history
    case 'begin-design': return [];
    case 'position-metric': case 'dimension-metric': return []; // exact undo uses existing history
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
    case 'place-object': case 'unplace-object':
      return []; // placement lives on the world — undo via history
    case 'reset-position': {
      const o = obj(op.id);
      if (!o || !o.offset) return [];
      return [{ kind: 'transform-entity', id: op.id, delta: [...o.offset] }];
    }
    case 'batch':
      return [...op.ops].reverse().flatMap((o) => invertOp(world, o));
    // ── world op inverses — brushes/deltas invert by removing the
    //    delta they wrote; a whole generate inverts by restoring the
    //    sections it replaced. ──
    case 'sculpt-terrain': return [{ kind: 'remove-delta', section: 'terrain', id: op.stroke.id }];
    case 'paint-biome': return [{ kind: 'remove-delta', section: 'surface', id: op.stroke.id }];
    case 'scatter-brush': return [{ kind: 'remove-delta', section: 'scatters', id: op.stroke.id }];
    case 'add-spline': return [{ kind: 'remove-delta', section: 'splines', id: op.spline.id }];
    case 'water-edit': return [{ kind: 'remove-delta', section: 'water', id: op.edit.id }];
    case 'name-region': return [{ kind: 'remove-delta', section: 'regions', id: op.region.id }];
    case 'world-generate':
      return [{ kind: 'world-restore', sections: {
        generation: world.generation, deltas: world.deltas, laws: world.laws,
        time: world.time, weather: world.weather, spawn: world.spawn,
        avatar: world.avatar, reality: world.reality,
      } }];
    case 'set-laws': {
      if (!world.laws) return [];
      const prev: Record<string, number> = {};
      for (const k of Object.keys(op.laws)) prev[k] = world.laws[k as keyof typeof world.laws];
      return [{ kind: 'set-laws', laws: prev }];
    }
    case 'world-time':
      return world.time ? [{ kind: 'world-time', time: {
        dateTime: world.time.dateTime, speed: world.time.speed, season: world.time.season } }] : [];
    case 'world-weather':
      return world.weather ? [{ kind: 'world-weather', weather: { state: world.weather.state, intensity: world.weather.intensity } }] : [];
    case 'set-spawn': {
      const prev = world.spawn?.points.find((p) => p.id === op.point.id);
      return prev ? [{ kind: 'set-spawn', point: prev }] : [];
    }
    case 'set-challenge':
      return [{ kind: 'set-challenge', challenge: world.challenge ?? null }];
    case 'remove-delta': case 'regen-region': case 'set-avatar': case 'set-reality':
    case 'spec-update': case 'world-restore': case 'drive-record':
      return []; // undo via history — these don't have cheap inverses
  }
}

/** one-line human caption for a diff — the command chip's truth. */
export function diffCaption(diff: DiffEntry[]): string {
  if (!diff.length) return 'no change';
  const bits = diff.slice(0, 3).map((d) => {
    const who = d.entityName ?? d.entity ?? d.field.split('.')[0];
    if (d.field === 'objects') return d.after === 'added' ? `+${who}` : `−${who}`;
    if (d.field === 'placedOn') return d.after ? `${who} placed on a surface` : `${who} lifted off its surface`;
    if (d.field === 'form') return `${who} geometry updated`;
    if (d.field === 'spatial') return `${who} placement updated`;
    const fmt = (v: unknown) => Array.isArray(v) ? v.map((n) => (+n).toFixed(2)).join(',') : v == null ? '—' : String(v);
    return `${who} ${d.field} ${fmt(d.before)} → ${fmt(d.after)}`;
  });
  return bits.join(' · ') + (diff.length > 3 ? ` · +${diff.length - 3} more` : '');
}
