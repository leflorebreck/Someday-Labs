// ─────────────────────────────────────────────────────────────
// COMMAND BUS — the single mutation entry point for the new
// shell. Ops lower to intents, intents go through the engine's
// gesture path (undo stack, commit coalescing, history). The bus
// reports the real diff — a command chip only ever shows what
// actually changed.
// ─────────────────────────────────────────────────────────────

import type { ImagineEngine, Snapshot } from '../state/engine';
import { applyOp, diffCaption, diffWorlds, opIntents, type DiffEntry, type Op, type OpResult } from '../core/ops';
import type { WorldState } from '../core/types';
import { applyIntents } from '../core/world';

export interface BusResult {
  changed: boolean;
  diff: DiffEntry[];
  caption: string;
}

export class CommandBus {
  private latest: WorldState | null = null;
  private engine: ImagineEngine;

  constructor(engine: ImagineEngine) { this.engine = engine; }

  track(s: Snapshot) { this.latest = s.world; }

  /** apply ops through the canonical path — returns the real diff. */
  apply(ops: Op | Op[], label?: string): BusResult {
    const list = Array.isArray(ops) ? ops : [ops];
    if (!this.latest || !list.length) return { changed: false, diff: [], caption: 'no change' };
    const before = this.latest;
    // preview through the pure reducer for the diff — the intents
    // then commit through the engine exactly once
    const next = applyIntents(before, list.flatMap((o) => opIntents(o, before)));
    const diff = diffWorlds(before, next);
    if (!diff.length) return { changed: false, diff, caption: 'no change' };
    this.engine.gesture(list.flatMap((o) => opIntents(o, before)), label ?? diffCaption(diff));
    this.engine.broadcastOps(list, label ?? diffCaption(diff)); // peers apply the same op
    return { changed: true, diff, caption: label ?? diffCaption(diff) };
  }

  /** pure preview — for validation and the "what would this do" check. */
  preview(op: Op): OpResult | null {
    return this.latest ? applyOp(this.latest, op) : null;
  }

  undo() { this.engine.undo(); }
  redo() { this.engine.redo(); }
}
