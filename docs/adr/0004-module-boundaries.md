# ADR 0004 — module boundaries enforced by a lint script, not dependency-cruiser

Status: accepted

## Context

§3.1 requires enforced layer boundaries (core → world → construct →
reality → sim → avatar → packs → sdk → collab → studio → server).
Violations must fail the gate.

## Decision

`scripts/boundaries.mts` — a ~150-line check that scans `src/**` imports
and rejects any edge that crosses a layer upward (e.g. `world` importing
`studio`, `core` importing anything outside `core`). Runs standalone
(`npm run boundaries`) and in `npm test` so it gates like lint.

## Rejected

- dependency-cruiser — correct tool, but ~40+ transitive deps for a rule
  we can express in 150 lines; supply-chain surface for zero gain.
- oxlint import plugins — doesn't implement arbitrary layer rules.

## Consequences

+ Boundary violations fail `npm test` alongside everything else.
+ Zero deps.
− We maintain the rule table ourselves — it's a small literal map.


## Amendment — core → packs (Phase B)

`core/interpreter.ts` imports `packs/` so an owning pack's declared
affordance verbs ("lap it" on a vehicle, "drop it" on a banana) can emit
`sim-run` without the interpreter hardcoding per-domain regexes. The
direction stays honest: packs declare, interpreter consumes; packs never
import sim/state, so no cycle. Recorded as a grandfathered edge — the
long-term direction is pack verbs lowering to typed ops, which would let
the rule live in ops (core) instead.


## Amendment — accuracy layer (reference-driven construction, Phase 0)

`src/accuracy/` — the measurement harness (orthographic silhouette masks,
IoU, dimension error, offline fixtures). It consumes `core` types and the
`space` mesh factory so masks measure the real rendering pipeline rather
than a parallel truth. Pure and deterministic — no DOM, no network —
so nothing in `accuracy` may import `state`, `generation`, or UI layers;
fixtures stay offline by construction.


## Amendment — shell → accuracy (Phase 5 QA surface)

`shell/` gains `accuracy` in its allowed layers for the `/accuracy`
route: the report page drives the harness on the checked-in offline
fixtures and displays reports/overlays/overrides. The direction stays
downward — UI consumes measurement output; `accuracy` itself still
imports no UI/state/generation and remains DOM-free. The QA surface is
read-only: it never writes canonical state.

## Amendment — Phase 3b (photo→twin reach)

- `accuracy` gains `idea` in its allowed layers: `idea-silhouette.ts`
  (the photo→twin verification gate) compiles an `IdeaState` through
  `ideaToWorld` + `buildScene` and measures it with the same mask
  machinery every other accuracy check uses. The direction stays
  downward — measurement consumes idea output; `idea` never imports
  the harness.
- `state` gains `accuracy`: `ImagineEngine.twinFromPhoto` runs the
  silhouette gate inline — verification is part of orchestration, not
  a UI concern.
- `data` layer added for static curated content (`starting-points.ts`,
  the 100-prompt grid). Allowed imports: `core`, `idea` (types only —
  the file currently imports nothing). `shell` gains `data` for the
  home grid.
