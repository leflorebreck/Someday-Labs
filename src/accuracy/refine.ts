// Closed-loop refinement (design doc §3, Phase 4):
//   render → critique → propose bounded spec edits → apply as canonical
//   ops → re-render → score · max 4 iterations · accept only on strict
//   improvement · else revert.
//
// The loop is dependency-injected — render/critique/propose/apply are
// supplied by the caller (browser engine, harness, test doubles) so this
// module stays DOM-free and every decision is unit-testable. The loop
// can never emit raw geometry: proposals are Op lists validated against
// an allowlist and the stated-constraints ledger before they touch the
// world.

import type { Op } from '../core/ops';
import type { WorldState } from '../core/types';
import { groundingProblem } from '../core/grounding';

// ─── scores ─────────────────────────────────────────────────

/** One critique of the current world — overall is the mean of gradable
 *  axes; null when the judge/provider couldn't score (honest stop). */
export interface RefineScore {
  overall: number | null;
  axes: Record<string, number>;
  note?: string;
}

/** A bounded edit proposal — canonical ops only, plus the human/model
 *  rationale recorded in the refine log. */
export interface RefineEdit {
  ops: Op[];
  rationale: string;
}

// ─── edit validation ────────────────────────────────────────

/** Ops the loop may emit. Component add/remove flows through
 *  set-grounding + build-grounded (the component path), never raw
 *  geometry. Destructive ops (delete) are never auto-applied. */
const ALLOWED_OPS = new Set([
  'transform-entity', 'set-material', 'dimension-metric', 'position-metric',
  'set-grounding', 'build-grounded', 'batch',
]);

function opAllowed(op: Op): boolean {
  if (op.kind === 'batch') return op.ops.every(opAllowed);
  return ALLOWED_OPS.has(op.kind);
}

/** Every entity id an op references must exist — a typo'd id would
 *  silently no-op or, worse, create filler. */
function opRefsExist(op: Op, ids: Set<string>): boolean {
  const refs: (string | undefined)[] = [];
  switch (op.kind) {
    case 'transform-entity': case 'set-material': case 'dimension-metric':
    case 'position-metric': case 'delete-entity': refs.push(op.id); break;
    case 'place-on': case 'attach': refs.push(op.id, op.targetId); break;
    case 'detach': refs.push(op.id); break;
    case 'batch': return op.ops.every((o) => opRefsExist(o, ids));
    default: return true;
  }
  return refs.every((r) => r === undefined || ids.has(r));
}

/** A set-grounding proposal may not contradict the stated-constraints
 *  ledger: any property the user overrode keeps its value. Everything
 *  else about the spec is fair game — provenance labels survive. */
function groundingRespectsStated(before: WorldState, op: Op): boolean {
  const g = op.kind === 'set-grounding' ? op.grounding
    : op.kind === 'batch' ? op.ops.find((o): o is Extract<Op, { kind: 'set-grounding' }> => o.kind === 'set-grounding')?.grounding
    : undefined;
  if (!g || !before.grounding) return true;
  const stated = new Map(before.grounding.properties.filter((p) => p.overridden).map((p) => [p.key, p.value]));
  if (!stated.size) return true;
  return [...stated].every(([key, value]) => {
    const p = g.properties.find((p) => p.key === key);
    return p && JSON.stringify(p.value) === JSON.stringify(value);
  });
}

export interface EditValidation {
  kept: RefineEdit[];
  dropped: { rationale: string; reason: string }[];
}

/** Validate proposals before they touch the world. */
export function validateEdits(edits: RefineEdit[], world: WorldState): EditValidation {
  const ids = new Set(world.objects.map((o) => o.id));
  const kept: RefineEdit[] = [];
  const dropped: EditValidation['dropped'] = [];
  for (const e of edits) {
    const flat: Op[] = [];
    const walk = (o: Op) => { if (o.kind === 'batch') o.ops.forEach(walk); else flat.push(o); };
    e.ops.forEach(walk);
    if (!e.ops.length || !e.ops.every(opAllowed)) { dropped.push({ rationale: e.rationale, reason: 'op outside the refinement allowlist' }); continue; }
    if (!flat.every((o) => opRefsExist(o, ids))) { dropped.push({ rationale: e.rationale, reason: 'references a missing entity id' }); continue; }
    if (!flat.every((o) => groundingRespectsStated(world, o))) { dropped.push({ rationale: e.rationale, reason: 'would contradict a user-stated dimension' }); continue; }
    let specError: string | null = null;
    for (const o of flat) {
      if (o.kind === 'set-grounding') {
        specError = groundingProblem(o.grounding);
        if (specError) break;
      }
    }
    if (specError) { dropped.push({ rationale: e.rationale, reason: `invalid spec: ${specError}` }); continue; }
    kept.push(e);
  }
  return { kept, dropped };
}

// ─── the loop ───────────────────────────────────────────────

export interface RefineDeps {
  /** render the current world to a critiquable frame */
  render(world: WorldState): Promise<unknown>;
  /** score the frame against the prompt — null = judge unavailable */
  critique(frame: unknown, prompt: string, iteration: number): Promise<RefineScore | null>;
  /** propose bounded edits from the latest score — may return [] */
  propose(score: RefineScore | null, world: WorldState, iteration: number): Promise<RefineEdit[]>;
  /** apply validated edits through the canonical op path → new world */
  apply(world: WorldState, edits: RefineEdit[]): Promise<WorldState>;
  /** deep snapshot for revert */
  snapshot(world: WorldState): unknown;
  /** restore a snapshot → world */
  restore(snapshot: unknown): WorldState;
}

export interface RefineLogEntry {
  iteration: number;
  scoreBefore: number | null;
  scoreAfter: number | null;
  accepted: boolean;
  edits: { rationale: string; ops: number; applied: boolean; dropped?: string }[];
}

export interface RefineResult {
  world: WorldState;
  bestScore: number | null;
  iterations: number;
  log: RefineLogEntry[];
  stopped: 'budget' | 'no-proposals' | 'no-valid-proposals' | 'critique-unavailable' | 'apply-failed';
}

const EPSILON = 0.05; // strict improvement — below judge noise

/** runRefineLoop — scores the baseline, then iterates propose→apply→
 *  score→accept-or-revert up to maxIter candidate attempts. Every
 *  iteration is logged; the returned world is always the best-scoring
 *  verified state seen. */
export async function runRefineLoop(
  deps: RefineDeps, world: WorldState, prompt: string,
  opts: { maxIter?: number } = {},
): Promise<RefineResult> {
  const maxIter = opts.maxIter ?? 4;
  const log: RefineLogEntry[] = [];

  const baselineFrame = await deps.render(world);
  const baseline = await deps.critique(baselineFrame, prompt, 0);
  if (!baseline || baseline.overall === null)
    return { world, bestScore: null, iterations: 0, log, stopped: 'critique-unavailable' };

  let best = baseline;
  let bestSnap = deps.snapshot(world);
  let current = world;

  for (let i = 1; i <= maxIter; i++) {
    const proposed = await deps.propose(best, current, i);
    if (!proposed.length) {
      log.push({ iteration: i, scoreBefore: best.overall, scoreAfter: null, accepted: false, edits: [] });
      return { world: current, bestScore: best.overall, iterations: i - 1, log, stopped: 'no-proposals' };
    }
    const { kept, dropped } = validateEdits(proposed, current);
    if (!kept.length) {
      log.push({ iteration: i, scoreBefore: best.overall, scoreAfter: null, accepted: false,
        edits: proposed.map((e) => ({ rationale: e.rationale, ops: e.ops.length, applied: false, dropped: 'invalid' })) });
      return { world: current, bestScore: best.overall, iterations: i - 1, log, stopped: 'no-valid-proposals' };
    }

    let candidate: WorldState;
    try { candidate = await deps.apply(current, kept); }
    catch { return { world: deps.restore(bestSnap), bestScore: best.overall, iterations: i - 1, log, stopped: 'apply-failed' }; }

    const frame = await deps.render(candidate);
    const score = await deps.critique(frame, prompt, i);
    const accepted = !!score && score.overall !== null && best.overall !== null && score.overall > best.overall + EPSILON;

    log.push({ iteration: i, scoreBefore: best.overall, scoreAfter: score?.overall ?? null, accepted,
      edits: [
        ...kept.map((e) => ({ rationale: e.rationale, ops: e.ops.length, applied: accepted })),
        ...dropped.map((d) => ({ rationale: d.rationale, ops: 0, applied: false, dropped: d.reason })),
      ] });

    if (accepted) {
      best = score!;
      bestSnap = deps.snapshot(candidate);
      current = candidate;
    } else {
      current = deps.restore(bestSnap); // strict-improvement-only: revert
    }
    if (!score) return { world: current, bestScore: best.overall, iterations: i, log, stopped: 'critique-unavailable' };
  }

  return { world: current, bestScore: best.overall, iterations: maxIter, log, stopped: 'budget' };
}
