# ADR 0005 — collaboration sync: op-log replication, not CRDT mirror

Status: deferred to M13 (decision recorded now so sync design doesn't
leak into earlier milestones)

## Context

§12 wants live convergence of one world across clients. The spec
suggests CRDT docs (Yjs) mirrored to canonical state.

## Decision

Replicate the **operation log**, not a mirrored document:

- Every mutation is already a typed, validated operation with
  `apply`/`invert` and a parent reference in the version graph.
- Convergence rule: ops carry `(opId, actorId, parentOpId, ts)`;
  concurrent ops on disjoint state commute directly; conflicting field/
  tile edits resolve by deterministic order `(ts, actorId)` — last-writer
  per affected key, tile-level for sculpt deltas (documented at M13).
- Transport: BroadcastChannel today (same-device, same-origin — the
  current session already proves it), WebSocket transport behind the same
  interface when the server lands (M12/M13).

## Rejected

- Yjs — a second state tree mirrored to ours duplicates the canonical
  model and costs ~60 kB + a mapping layer for semantics our op log
  already has.
- Operational transform — unnecessary; op fields are disjoint-scoped and
  tile edits resolve at delta granularity.

## Consequences

+ No new state model; undo stays per-actor by op ownership.
+ Solo use never depends on sync (transport is a seam, not a dependency).
− Deterministic conflict resolution must be specified carefully at M13 —
  this ADR commits the shape, not the details.
