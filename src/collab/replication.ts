// ─────────────────────────────────────────────────────────────
// CONVERGENCE — the deterministic order for a shared idea.
//
// Every canonical edit a participant makes is a SharedOp: the
// intents it resolved to, stamped with (client, seq). Both peers
// fold the SAME op set in the SAME total order — seq first, then
// clientId — over the SAME base world through the same pure
// reducer. Deterministic input, deterministic order, deterministic
// fold: one state hash, no lost edits. Nothing here decides which
// edit "wins" — ordering only decides which applies first;
// simultaneous edits to the same field are last-writer-wins in
// stamp order, stated honestly.
//
// Ordering is logical only — no timestamps, no wall clock. A late
// arrival doesn't reorder the past on the wire; it inserts at its
// sorted position locally and the tail re-folds (the rebase).
// ─────────────────────────────────────────────────────────────

import type { Intent, WorldState } from '../core/types';
import { FACET } from '../core/world';
import { stateHash } from '../core/hash';

// ── the stamped op ──────────────────────────────────────────

export interface OpStamp { client: string; seq: number }

export interface SharedOp {
  stamp: OpStamp;
  /** who made it — id is the session identity, name is display */
  author: { id: string; name: string };
  /** human label — lands on commits and the talk line */
  label: string;
  /** the utterance that produced it, when there was one — remote
      peers replay the same post-intent pipeline (DNA, references,
      requirements) from this text, never re-interpreting it */
  utterance?: string;
  /** the resolved world intents — the replay payload. Already
      lowered against the author's world; peers apply them verbatim
      under the stamp's id namespace. */
  intents: Intent[];
  /** protected facets the utterance carried ("don't change the
      furniture") — part of the apply, replicated with it */
  scope?: string[];
  /** control intents the utterance also produced (decide,
      alternate, choose) — replayed through the same control path */
  controls?: Intent[];
  /** true when the utterance was flagged a correction */
  correction?: boolean;
  /** true when the author's apply seeded design DNA (first edit on
      a DNA-less world) — a fold-time decision the record carries
      so a rebase reproduces it exactly */
  seeded?: boolean;
  /** idea-doc lane: the edit landed on a shared IdeaDoc — peers
      adopt this revision of that doc rather than replaying
      intents (the doc is the canonical store on this device) */
  ideaRef?: { ideaId: string; branchId: string; revision: number };
}

export const opKey = (s: OpStamp): string => `${s.client}#${s.seq}`;

/** the total order: seq first, clientId breaks ties. Logical only. */
export function cmpStamp(a: OpStamp, b: OpStamp): number {
  if (a.seq !== b.seq) return a.seq - b.seq;
  return a.client < b.client ? -1 : a.client > b.client ? 1 : 0;
}

/** the id namespace a stamp gives its created entities —
    `object_p3f2_7_2` is globally unique across peers regardless of
    when (or whether) the op is re-folded. */
export const stampNs = (s: OpStamp): string => `${s.client.replace(/[^a-z0-9]/gi, '')}~${s.seq}`;

// ── the ordered log ─────────────────────────────────────────

export interface LogEntry {
  op: SharedOp;
  /** rollback anchor — the world BEFORE this op applied. Memory
      only, never broadcast; absent on entries seeded from a sync
      (their effects are already inside the adopted base). */
  before?: WorldState;
  /** arrived after its sorted position was sealed by a sync —
      applied at the end honestly, flagged: it did NOT fold in
      order and the hash may diverge for it */
  late?: boolean;
}

export class OpLog {
  readonly entries: LogEntry[] = [];   // sorted by stamp
  /** entries[0..folded-1] came in with an adopted snapshot — their
      effects are inside the base world; they have no anchors. */
  folded = 0;
  private seen = new Set<string>();

  has(stamp: OpStamp): boolean { return this.seen.has(opKey(stamp)); }
  get size(): number { return this.entries.length; }
  keys(): string[] { return this.entries.map((e) => opKey(e.op.stamp)); }

  /** sorted position a stamp occupies (or would occupy) */
  position(stamp: OpStamp): number {
    let lo = 0, hi = this.entries.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cmpStamp(this.entries[mid].op.stamp, stamp) < 0) lo = mid + 1; else hi = mid;
    }
    return lo;
  }

  /** insert at the sorted position; returns the index or -1 when
      the stamp was already applied (dedupe — replays never
      double-land). */
  insert(op: SharedOp): number {
    const k = opKey(op.stamp);
    if (this.seen.has(k)) return -1;
    const idx = this.position(op.stamp);
    this.entries.splice(idx, 0, { op });
    this.seen.add(k);
    return idx;
  }

  /** seed from a sync/reload: the ops are already inside `world`,
      so they seed folded — anchors none, folded = count. */
  seed(ops: SharedOp[]) {
    this.entries.length = 0;
    this.seen.clear();
    for (const op of ops) {
      this.seen.add(opKey(op.stamp));
      this.entries.push({ op });
    }
    this.entries.sort((a, b) => cmpStamp(a.op.stamp, b.op.stamp));
    this.folded = this.entries.length;
  }

  /** my next seq — a Lamport clock: one past the highest seq in the
      WHOLE log, so an op I stamp always orders after everything I
      have already seen. Per-client monotonicity falls out of it, and
      a rejoined peer's fresh ops land as a clean tail instead of
      punching back into sealed history. Same-log-contents → same
      order, so the fold stays deterministic. */
  nextSeq(_clientId: string): number {
    let max = 0;
    for (const e of this.entries) if (e.op.stamp.seq > max) max = e.op.stamp.seq;
    return max + 1;
  }

  /** is `mine` a proper prefix of `incoming` (same ops, same order)? */
  static isPrefix(mine: SharedOp[], incoming: SharedOp[]): boolean {
    if (mine.length > incoming.length) return false;
    return mine.every((op, i) => opKey(op.stamp) === opKey(incoming[i].stamp));
  }
}

// ── locks — a claim on a selection or a facet ───────────────

/** which lock targets an intent touches: the entities it names
    (by id or match) plus the facet its type writes. A lock on any
    of these rejects the edit — honestly, before it lands. */
export function touchedTargets(intents: Intent[]): Set<string> {
  const t = new Set<string>();
  for (const i of intents) {
    const rec = i as Record<string, unknown>;
    for (const k of ['id', 'targetId', 'match', 'targetMatch', 'name'] as const) {
      const v = rec[k];
      if (typeof v === 'string' && v) t.add(v);
    }
    const obj = rec.object as { id?: string; name?: string } | undefined;
    if (obj?.id) t.add(obj.id);
    if (obj?.name) t.add(obj.name);
    const f = FACET[i.type];
    if (f) t.add(f);
    // a scoped sim edit owns the scope's entities too
    const scope = rec.scope;
    if (typeof scope === 'string' && scope) t.add(scope);
  }
  return t;
}

// ── persistence — the log survives a reload ─────────────────

const LOG_KEY = (space: string) => `imagine.oplog.${space}`;

export interface PersistedLog { v: 1; ops: SharedOp[]; world: WorldState; savedAt: number }

/** persist the applied log + the world it folded to — bounded, so a
    reload catches up from the tail, not from nothing. */
export function persistOpLog(space: string, log: OpLog, world: WorldState): boolean {
  try {
    const ops = log.entries.slice(-400).map((e) => e.op);
    localStorage.setItem(LOG_KEY(space), JSON.stringify({ v: 1, ops, world, savedAt: Date.now() } satisfies PersistedLog));
    return true;
  } catch { return false; }
}

export function loadOpLog(space: string): PersistedLog | null {
  try {
    const raw = localStorage.getItem(LOG_KEY(space));
    if (!raw) return null;
    const p = JSON.parse(raw) as PersistedLog;
    return p.v === 1 && Array.isArray(p.ops) && p.world ? p : null;
  } catch { return null; }
}

export function clearOpLog(space: string) {
  try { localStorage.removeItem(LOG_KEY(space)); } catch { /* fine */ }
}

/** the hash both sides compare — the canonical identity of the
    folded world. */
export const worldHash = (w: WorldState): string => stateHash(w);
