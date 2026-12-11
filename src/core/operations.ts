// ─────────────────────────────────────────────────────────────
// OPERATIONS — the fourteen named verbs (Master Directive §4.F).
// Every Intent maps to exactly one OperationKind; the idea Edit
// mapping lives in src/idea/apply.ts (core can't import idea —
// boundaries). History nodes record `operation` so the gate can
// assert coverage. Pure, deterministic.
// ─────────────────────────────────────────────────────────────

import type { Intent, WorldState } from './types';
import { applyIntents } from './world';

export type OperationKind =
  | 'create' | 'modify' | 'inspect' | 'explain' | 'compare' | 'duplicate'
  | 'delete' | 'move' | 'resize' | 'replace' | 'reinterpret' | 'branch'
  | 'simulate' | 'export';

export interface RecordedOperation {
  kind: OperationKind;
  revision: number;                            // stateVersion at commit
  source: 'sentence' | 'gesture' | 'system';
  /** who authored the edit — a peer's display name on replicated
      ops; absent means the local user */
  author?: string;
}

/** exhaustive — adding an Intent kind without a mapping fails tsc. */
export function operationOf(i: Intent): OperationKind {
  switch (i.type) {
    // create — new matter enters the world
    case 'imagine': case 'materialize': case 'add-object': case 'add-character':
    case 'add-people': case 'add-component': case 'add-spline': case 'place-object':
    case 'build-grounded': case 'world-generate': case 'paint-biome':
    case 'sculpt-terrain': case 'scatter-brush': case 'regen-region':
    case 'water-edit': case 'name-region': case 'set-spawn':
    case 'business-model': case 'biz-tier-add': case 'biz-cost-add':
    case 'garment': case 'play-add':
      return 'create';
    // modify — attributes of existing matter
    case 'modify-entity': case 'set-atmosphere': case 'set-avatar':
    case 'set-backdrop': case 'set-challenge': case 'set-color': case 'set-era':
    case 'set-grounding': case 'set-interior': case 'set-label': case 'set-laws':
    case 'set-lighting': case 'set-location': case 'set-perspective':
    case 'set-reality': case 'set-representation': case 'set-shot': case 'set-time':
    case 'set-weather': case 'world-time': case 'world-weather': case 'use-material':
    case 'restyle': case 'narrate': case 'describe': case 'decide': case 'clarify':
    case 'refine': case 'spec-update': case 'run-action': case 'dimension-metric':
    case 'position-metric': case 'remove-delta': case 'space-edit':
    case 'garment-edit': case 'play-var':
      return 'modify';
    // inspect — looking, never changing
    case 'focus': case 'zoom': case 'develop-query': case 'play-list':
      return 'inspect';
    case 'explain': return 'explain';
    case 'compare': return 'compare';
    case 'duplicate-entity': return 'duplicate';
    // delete
    case 'remove-object': case 'delete-branch': case 'clear': case 'biz-tier-remove':
    case 'play-remove':
      return 'delete';
    // move — position / attachment, size untouched
    case 'move-entity': case 'move-object': case 'rotate-entity': case 'set-motion':
    case 'attach-entity': case 'detach-entity': case 'place-on': case 'unplace-object':
      return 'move';
    // resize
    case 'resize-entity': case 'set-scale':
      return 'resize';
    // replace — same slot, new occupant
    case 'replace': case 'replace-object':
      return 'replace';
    // reinterpret — same creation text, a different reading
    case 'reinterpret':
      return 'reinterpret';
    // branch — timeline forks and navigation
    case 'alternate': case 'choose': case 'combine': case 'scenario':
    case 'rename-branch': case 'undo': case 'redo': case 'rewind': case 'world-restore':
    case 'world-variant':
      return 'branch';
    // simulate — every sim op + rehearsal + the recorded drive
    case 'sim-run': case 'sim-solve': case 'sim-analyze': case 'sim-optimize':
    case 'sim-restore': case 'sim-reset': case 'sim-assume': case 'rehearse':
    case 'drive-record':
      return 'simulate';
    // export — the artifact leaves the session (save/share/invite/load-in)
    case 'save': case 'invite': case 'load':
      return 'export';
    default: {
      const _exhaustive: never = i;
      throw new Error(`unmapped intent ${(_exhaustive as Intent).type}`);
    }
  }
}

/** dominant kind for a batch — first non-modify wins, else 'modify'
    (or the single kind when the batch is uniform). */
export function operationOfBatch(intents: Intent[]): OperationKind | null {
  if (!intents.length) return null;
  const kinds = intents.map(operationOf);
  return kinds.find((k) => k !== 'modify') ?? kinds[0];
}

export interface ApplyReport {
  world: WorldState;
  applied: Intent[];
  rejected: { intent: Intent; reason: string }[];
}

/** apply a batch as ONE step (atomic — the world swaps wholesale or
    not at all) and report per-intent outcomes: each intent is re-run
    alone on a clone to detect the ones the reducer silently dropped.
    A rejected intent never half-applies — it either landed in the
    batch or is reported with a reason. */
export function applyWithReport(
  world: WorldState, intents: Intent[],
  protectedFacets: string[], same: (a: WorldState, b: WorldState) => boolean,
  idNs?: string,
): ApplyReport {
  const next = applyIntents(world, intents, protectedFacets, idNs);
  const applied: Intent[] = [];
  const rejected: { intent: Intent; reason: string }[] = [];
  for (const i of intents) {
    const solo = applyIntents(world, [i], protectedFacets, idNs);
    if (same(solo, world)) rejected.push({ intent: i, reason: `no effect — ${i.type} could not resolve in this world` });
    else applied.push(i);
  }
  return { world: next, applied, rejected };
}
