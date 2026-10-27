// ─────────────────────────────────────────────────────────────
// COMMAND BUS — the single mutation entry point for the new
// shell. Ops lower to intents, intents go through the engine's
// gesture path (undo stack, commit coalescing, history). The bus
// reports the real diff — a command chip only ever shows what
// actually changed.
// ─────────────────────────────────────────────────────────────

import type { ImagineEngine, Snapshot } from '../state/engine';
import { applyOp, type Op, type OpResult } from '../core/ops';
import type { WorldState } from '../core/types';
import type { ExecutionResult } from '../core/execution';

export type BusResult = ExecutionResult;

export class CommandBus {
  private latest: WorldState | null = null;
  private engine: ImagineEngine;

  constructor(engine: ImagineEngine) { this.engine = engine; }

  track(s: Snapshot) { this.latest = s.world; }

  /** apply ops through the canonical path — returns the real diff. */
  apply(ops: Op | Op[], label?: string): BusResult {
    return this.engine.executeOps(ops, label);
  }

  /** pure preview — for validation and the "what would this do" check. */
  preview(op: Op): OpResult | null {
    return this.latest ? applyOp(this.latest, op) : null;
  }

  undo() { this.engine.undo(); }
  redo() { this.engine.redo(); }
}
