// ─────────────────────────────────────────────────────────────
// IMAGINE SDK — the programmatic handle over the canonical path.
// One object, five verbs: say (natural language), command
// (deterministic world ops), apply (typed ops), subscribe (state),
// export/import (portable project files). Everything lands in the
// same engine the shell drives — no parallel mutation path.
// Headless-safe: in node, stub localStorage/document/fetch first.
// ─────────────────────────────────────────────────────────────

import { ImagineEngine, type Snapshot } from '../state/engine';
import { applyIntents, cloneWorld } from '../core/world';
import { interpretWorldCommand } from '../core/commands';
import { applyOp, diffWorlds, diffCaption, opIntents, type Op, type DiffEntry } from '../core/ops';
import { decodeProjectFile } from '../state/projects';
import { adapter } from '../state/storage';
import type { WorldState } from '../core/types';

export interface CommandResult { caption: string; changed: boolean; diff: DiffEntry[] }
export interface ApplyResult { changed: boolean; diff: DiffEntry[]; caption: string }

export interface ImagineHandle {
  /** latest canonical state — read-only. Mutate via say/command/apply. */
  world(): WorldState;
  snapshot(): Snapshot;
  subscribe(cb: (s: Snapshot) => void): () => void;

  /** natural language — the full interpreter path (async inside). */
  say(text: string): void;

  /** deterministic world command — returns the real diff, null if unrecognized. */
  command(text: string): CommandResult | null;

  /** typed canonical ops — undoable, diffed, broadcast to a space if joined. */
  apply(ops: Op | Op[], label?: string): ApplyResult;

  /** dry-run an op without touching state. */
  preview(op: Op): ApplyResult | null;

  undo(): void;
  redo(): void;

  /** v2 .imagine.json — world + full version graph. */
  exportProject(name?: string): string;

  /** import a file — saves it locally and resumes it in this engine. */
  importProject(text: string): string | null; // project id or null

  joinSpace(id: string): void;
  shareSpace(): string | null;
  leaveSpace(): void;

  trace(): unknown[];
}

export function createImagine(): ImagineHandle {
  const engine = new ImagineEngine();
  let last: Snapshot | null = null;
  engine.subscribe((s) => { last = s; });
  const latest = () => last!.world;

  const apply = (ops: Op | Op[], label?: string): ApplyResult => {
    const list = Array.isArray(ops) ? ops : [ops];
    const before = latest();
    if (!before || !list.length) return { changed: false, diff: [], caption: 'no change' };
    const next = applyIntents(before, list.flatMap((o) => opIntents(o, before)));
    const diff = diffWorlds(before, next);
    if (!diff.length) return { changed: false, diff, caption: 'no change' };
    engine.gesture(list.flatMap((o) => opIntents(o, before)), label ?? diffCaption(diff));
    engine.broadcastOps(list, label ?? diffCaption(diff));
    return { changed: true, diff, caption: label ?? diffCaption(diff) };
  };

  return {
    world: () => cloneWorld(latest()),
    snapshot: () => last!,
    subscribe: (cb) => engine.subscribe(cb),

    say: (text) => engine.type(text),

    command(text) {
      const before = latest();
      if (!before) return null;
      const wc = interpretWorldCommand(text, before);
      if (!wc) return null;
      if (!wc.ops.length) return { caption: wc.caption, changed: false, diff: [] };
      const r = apply(wc.ops, wc.caption);
      return { caption: r.caption, changed: r.changed, diff: r.diff };
    },

    apply,

    preview(op) {
      const before = latest();
      if (!before) return null;
      const r = applyOp(before, op);
      return { changed: r.changed, diff: r.diff, caption: diffCaption(r.diff) };
    },

    undo: () => engine.undo(),
    redo: () => engine.redo(),

    exportProject: (name) => engine.exportProjectFile(name ?? 'untitled'),

    importProject(text) {
      const imported = decodeProjectFile(text);
      if (!imported) return null;
      const p = adapter().save(imported.name, imported.history, imported.world);
      if (!p) return null;
      engine.resumeProject(p.id);
      return p.id;
    },

    joinSpace: (id) => engine.joinSpace(id),
    shareSpace: () => engine.shareSpace(),
    leaveSpace: () => engine.leaveSpace(),

    trace: () => engine.getTrace(),
  };
}
