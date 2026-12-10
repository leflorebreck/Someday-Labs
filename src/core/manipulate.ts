// ─────────────────────────────────────────────────────────────
// DIRECT MANIPULATION — the shared contract between the pointer
// and the canonical world. A drag is a gesture, not a shortcut:
// it resolves to a typed intent here, and only that intent may
// mutate the world — the same path an utterance takes.
//
//   move    → free objects only (rooms, loose components).
//             Assembly parts are param-derived — dragging their
//             position would be a lie the next sync erases.
//   resize  → scale handle: free objects scale via sizeScale;
//             assembly parts resolve to the domain param that
//             honestly owns their size (stage/tank→propMass,
//             engine→thrust, aerosurfaces→diameter, chair→dims).
// ─────────────────────────────────────────────────────────────

import type { Intent, WorldObject, WorldState } from './types';
import { effectiveParams } from '../sim/run';

// parts whose transforms a domain sync owns — moving them is not
// a design decision, it's a temporary lie
const SYNCED = /^stage-\d+$|^engine-\d+$|^tank-\d+$|^interstage-\d+$|^nose$|^fins$|^seat$|^back$|^leg-\d+$/;

// what a scale handle honestly changes on a synced part — the
// param that produces its dimension in the solver and the scene
const PARAM_OF: Record<string, string> = {
  nose: 'diameter', 'interstage-1': 'diameter', fins: 'diameter',
  seat: 'depth', back: 'height',
};
const paramOf = (name: string): string | null => {
  const m = name.match(/^(stage|engine|tank)-(\d+)$/);
  // stage length shares body length by propellant share — a bigger
  // stage is a bigger tank. diameter is vehicle-level (the whole
  // body widens), so it belongs to nose/interstage/fins, not stages.
  if (m) return `s${m[2]}.${m[1] === 'engine' ? 'thrust' : 'propMass'}`;
  if (/^leg-\d+$/.test(name)) return 'height';
  return PARAM_OF[name] ?? null;
};

const objectOf = (w: WorldState, id?: string, match?: string): WorldObject | null =>
  (id ? w.objects.find((o) => o.id === id) : null)
  ?? (match ? w.objects.find((o) => o.name === match || o.name.includes(match) || match.includes(o.name)) : null)
  ?? null;

/** can the pointer pick this thing up and put it down? */
export function canMove(w: WorldState, id?: string, match?: string): boolean {
  const o = objectOf(w, id, match);
  if (!o) {
    // space furnishings are spec placements, not objects — a drag on
    // one commits a `space-edit` (move-item/turn-item/scale-item) so
    // the hand writes the same spec field an utterance does. The
    // stair refuses: it owns the upper level's reachability.
    const p = id ? w.space?.furnishing.find((x) => x.id === id) : undefined;
    return !!p && p.zone !== 'stair';
  }
  if (o.id.startsWith('idea-')) {
    // idea parts are param-derived — a move is honest only where a param
    // owns the position (stamped `moveParam` at compile: a wheel sliding
    // along the ground is a wheelbase edit). Everything else refuses:
    // the slide would be a lie the next compile erases.
    return !!o.moveParam;
  }
  return !SYNCED.test(o.name);
}

/** can these two form a structural attach? The CHILD must be free
    (synced parts' membership is the plan's); the parent may be
    synced — a cushion under a seat honestly follows the params.
    Self and cycles refuse; the reducer walks the chain too. */
export function canAttach(w: WorldState, id?: string, targetId?: string): 'ok' | 'self' | 'child' | 'target' | 'cycle' | null {
  const o = objectOf(w, id);
  const t = targetId ? w.objects.find((x) => x.id === targetId) : null;
  if (!o || !t) return null;
  if (o.id === t.id) return 'self';
  if (!canMove(w, o.id)) return 'child';
  for (let cur: WorldObject | undefined = t; cur?.parent; cur = w.objects.find((x) => x.id === cur!.parent))
    if (cur.parent === o.id) return 'cycle';
  return 'ok';
}

export interface ResizeTarget {
  kind: 'param' | 'scale';
  /** param kind: the live param key + what to call it in the readout */
  key?: string; label?: string;
}

/** what does a scale handle on this entity honestly resize? */
export function resizeTargetFor(w: WorldState, id?: string, match?: string): ResizeTarget | null {
  const o = objectOf(w, id, match);
  if (!o) return null;
  if (SYNCED.test(o.name)) {
    const key = paramOf(o.name);
    const p = effectiveParams(w);
    return key && key in p ? { kind: 'param', key, label: key.replace(/^s\d+\./, '') } : null;
  }
  return { kind: 'scale' };
}

/** a finished gesture → a typed intent, or null when there's no
    honest interpretation. factor is the handle's raw pull. */
export function resizeIntentFor(w: WorldState, id: string, factor: number): Intent | null {
  const t = resizeTargetFor(w, id);
  if (!t) return null;
  if (t.kind === 'scale') return { type: 'resize-entity', id, factor };
  const cur = effectiveParams(w)[t.key!];
  if (cur === undefined) return null;
  return { type: 'resize-entity', id, param: t.key, value: +(cur * factor).toFixed(4) };
}

/** live readout for the drag — what the gesture will commit */
export function resizeReadout(w: WorldState, id: string, factor: number): string {
  const o = objectOf(w, id);
  const t = resizeTargetFor(w, id);
  if (!o || !t) return '';
  if (t.kind === 'scale') return `${o.name} ×${factor.toFixed(2)}`;
  const cur = effectiveParams(w)[t.key!];
  const unit = /diameter|width|height|depth/.test(t.key!) ? ' m' : /thrust/.test(t.key!) ? ' N' : ' kg';
  return `${o.name}: ${t.label} ${cur?.toPrecision(3)} → ${(cur * factor).toPrecision(3)}${unit}`;
}
