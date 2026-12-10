# Master Phase 10 — Together, live

Gate (directive §14): two clients making **100 concurrent edits**
converge to **one canonical state hash** with **zero lost edits** —
over the existing BroadcastChannel collab transport, with presence,
authorship, and honest conflict behavior.

Proven by `scripts/phase10-tests.mts` — two real `ImagineEngine`s
in one node process over a mock `BroadcastChannel` with a manual
delivery pump, so "concurrent" means ops minted with zero in-flight
delivery and released in a single burst. The mock JSON-clones every
message, so anything the real channel couldn't carry fails there.
38 checks, green.

## 0. The model

Every canonical edit a participant makes is a **SharedOp** — the
intents the utterance/gesture resolved to, stamped with
`(client, seq)`. Both peers fold the **same op set** in the **same
total order** — seq first, then clientId — over the same base world
through the same pure `applyIntents` reducer.

Deterministic input + deterministic order + deterministic fold
**⇒ one state hash, no lost edits.** That is the entire convergence
argument; nothing else is needed and nothing else is claimed.

Ordering is a **Lamport clock**: my next seq is one past the
highest seq in the whole log, so an op always sorts after
everything its author had seen. Concurrent ops (stamped before
seeing each other) tie on seq and order by clientId — total order
either way, decided identically on both peers.

- `src/collab/replication.ts` — `SharedOp`, `OpStamp`, `cmpStamp`,
  `stampNs`, `OpLog` (sorted insert + dedupe + folded-prefix
  bookkeeping + persistence), `touchedTargets` (lock matching).
- `src/collab/session.ts` — `op` and `lock` messages, sync payload
  extended with `ops` + `worldHash` + `locks`, `sendOp/sendLock`.
- `src/state/engine.ts` — `publishOp` (local ops enter the log at
  their sorted position), `receiveOp`/`acceptOp` (remote ops:
  tail-apply or mid-log rebase), `foldStep`/`rebaseFrom` (the
  canonical fold), `lockTargets`/`unlockTargets`, `adoptSync`
  (prefix → tail replay → hash verify → snapshot fallback),
  `adoptSnapshot` (seeds the log folded), `collabStats`.

## 1. What the test proves

1. **Join** — a second client lands inside the sharer's idea:
   identical `stateHash` after sync, presence flowing both ways,
   distinct per-tab identities.
2. **Convergence** — 100 ops (55 stamped by A, 45 by B: 80 entity
   adds, env writes on the same fields, a dependent remove of a
   just-minted entity) with zero delivery until all exist → one
   burst → `stateHash` equal, `canonicalJSON` byte-identical,
   both logs at 100, all 79 expected entities on both sides.
   The remove's target — an entity minted *by the same client
   mid-storm* under a namespaced id — is gone on both.
3. **Dedupe** — 20 messages redelivered: log stays at 100,
   hash unchanged. Dedupe happens before side effects, so a
   replay can't re-fire a control intent.
4. **Authorship** — `SharedOp.author` lands in the canonical
   `participants` roster via `ensureAuthor` inside `foldStep` —
   the same fold step on every peer, so the roster is identical.
   Both worlds name both people.
5. **Locks** — `lockTargets(['lighting'])` broadcasts; B's
   `set-lighting` gesture is refused *before it lands* with
   "Ada is editing that" in `lastRejected` and a hint. No op is
   published; the fold stays identical. A different-facet edit
   still lands; releasing the lock lets the edit through.
   Selection locks use the entity id (`lockSelection`), facet
   locks use the `FACET` map — `touchedTargets` computes the
   union an intent batch touches.
6. **Catch-up** — five ops dropped on the wire: B sits at
   102 while A reaches 107. `B.requestSync()` → A's sync arrives
   with `ops` + `worldHash` → B's log is a strict prefix → the
   missing tail replays *through the reducer* → hash verifies
   → converged. `collabStats().folded` stays 0: a replay, not a
   snapshot adoption. (The snapshot path still exists as the
   honest fallback when the replayed hash doesn't verify.)
7. **Utterance lane** — spoken edits travel as resolved intents
   in stamped ops (`add a lamp` / `make it evening` from both
   clients concurrently) — never re-interpreted on the far side.
8. **Rejoin** — a disposed+reconstructed engine keeps its peer
   id (sessionStorage-persisted) and its Lamport lineage: its
   post-rejoin op lands as a clean tail on both sides,
   `late === 0`, hash equal.

## 2. Design decisions worth knowing

**Why stamped ops, not utterances.** Previously the `utterance`
message asked every peer to re-interpret the text against its own
world — fine while worlds were identical, silently divergent once
they weren't (referents resolve differently on different states).
Now the resolved intents are the payload; the utterance text
rides along only for the talk line, DNA seeding, reference
extraction, and the requirements miner — all of which are
deterministic functions of `(world, text)`.

**Namespaced entity ids.** Concurrent `add-object`s on diverged
bases would collide through the `entitySequence` allocator.
Every stamped op mints under `stampNs` — `object_<client>~<seq>_<n>`
— globally unique regardless of fold order or fold position.

**Rebase anchors.** Each live entry keeps `before` — the world it
was applied onto. A mid-log arrival refolds the tail from the
displaced entry's anchor (`rebaseFrom`). Entries seeded from a
sync have no anchor — their effects are inside the adopted base —
and `folded` marks that sealed region. An op landing inside it is
applied at the end and flagged `late` (counted in `collabStats`,
traced) — kept honest, never silently reordered.

**Lamport over per-client seqs.** With per-client seqs, a
rejoined client's fresh op could stamp a seq that sorts inside
its own sealed region — the one case where `late` apply diverges.
The Lamport rule (seq = logMax+1) makes every new op happen-after
everything seen — the late case becomes unreachable for
well-formed senders, and `late===0` in the gate.

**Honest refusal instead of silent divergence.** `undo`, `redo`,
`rewind`, `clear`, `load`, `restoreVersion`, `resumeProject`,
`reinterpret`, `world-variant`, `choose`, `combine`,
`delete-branch` rebuild the working world from this device's own
timeline/storage — they cannot be expressed as a shared op.
While a space is live they refuse with a hint; refusing
identically on every peer IS the consensus. `restoreRun` routes
through `gesture` — the sim-restore intent is canonical and
shares like any other edit.

**Idea-doc lane.** `landIdea` publishes an `ideaRef` op — the doc
is the canonical store on the device, so peers adopt the exact
revision rather than replaying doc internals.

## 3. Honest limits

- **Same-origin, two tabs** — `BroadcastChannel` reaches windows
  on this device; the `?relay=` WebSocket extends it across a LAN
  through `scripts/relay.mts`. No server persistence: a space
  lives while a peer keeps it open.
- **Last-writer-wins on a field** — simultaneous edits to the
  same scalar (e.g. `timeOfDay`) resolve by stamp order:
  deterministic, identical on both peers, and not "merged".
  Locks exist to prevent the semantic collision in the first
  place, not to fix it after.
- **No byzantine anything** — peers are trusted; a malformed op
  can still wedge a client (no schema validation of ops beyond
  the transport types).
- **Undo isn't shared** — refused while live, by design above.
- **Bounded log** — persisted op logs keep the last 400 entries;
  a client away longer than that catches up via snapshot, not
  tail replay.
- **Latency** — same-tab BroadcastChannel delivery is sub-frame;
  the fold itself is one `applyIntents` pass per op plus a tail
  re-fold on mid-log arrivals (O(tail) per straggler, bounded by
  the 400-entry window — trivial at demo scale).
- **Presence is last-seen** — avatar positions are ephemeral
  beats with a 12s staleness window; physics playback is
  deliberately not replicated (canonical ops are).

## 4. Files

- `src/collab/replication.ts` — new: op/stamp/log/locks/persist
- `src/collab/session.ts` — op + lock messages, sync payload
  extension, sessionStorage-stable peer id
- `src/core/world.ts` — `applyIntents` gains optional `idNs`;
  `FACET` exported
- `src/core/operations.ts` — `applyWithReport` idNs passthrough
- `src/core/history.ts` — `RecordedOperation.author`
- `src/state/engine.ts` — stamped-op pipeline, fold/rebase,
  locks, adoptSync tail-replay, op-log persistence,
  local-only control guards, `collabStats`, `requestSync`
- `src/shell/Workspace.tsx` — lock claims in the Together popover
- `scripts/phase10-tests.mts` — the gate (registered in
  `scripts/verify.mts`)
