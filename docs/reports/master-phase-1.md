# Master Directive — Phase 1: Foundation

## 1. What changed
One commit (below). No PR — still no git remote.

- **Viewport rule + contracts 2 and 3.** `src/App.tsx`: the generated-image overlay and its peek/badges are gone from the live view; the viewport is only the three.js canvas. Generated images are **captures** now: `engine.capture()` runs one job per request, results collect in a collapsed tray ("Captures · N", "revision N" / "earlier version", failures listed honestly, click opens in a new tab). `src/state/jobs.ts`: `currentHash(entityId)` — a result becomes an entity's latest only if its `stateHash` still matches current state; older-revision results stay cached under their own revision. `surfaceRef` prior-image conditioning deleted — conditioning uses only passes from current state.
- **Design DNA.** `src/core/dna.ts` (pure). `ImaginationState.designDNA`. Intent fields (identity, purpose, domains, designLanguage, functional, geometry, performance, principles) set at creation and change only through ops that target them; structural fields (materials, colors, proportions, relationships, environment, constraints, visual) recomputed by `refreshDNA` on every applied change; `modifications` append-only. `SCHEMA_VERSION` 2→3, `migrateWorld` fills DNA on old worlds idempotently, history nodes included.
- **DomainRegistry.** `src/domains/registry.ts` — nine `DomainAdapter`s with weighted lexicons, `selectDomains` (ranked, multi-domain), `validate`. Precision assets mapped: six appliance templates + catalog + construct domains. Domain issues surface on the Snapshot; `designDNA.domains` seeds at creation.
- **14 operations.** `src/core/operations.ts`: exhaustive `operationOf` over all 62 intent kinds + idea edits; every history commit records `{kind, revision, source}` — a new kind fails tsc unmapped. New `replace-object` intent ("replace the knob with a square knob") keeps id/position/relationships. New `reinterpret` ("try an entirely different interpretation") forks a branch and changes only the new branch's DNA intent fields. Rejections surface a typed reason; nothing half-applies.
- **Schema validation.** Resolver (`resolveEntity`), proposer (`proposeComponents`) and refine output now pass validators shaped like `validateInterpretation`; malformed output degrades to honest provider-unavailable, never partial state.
- **Tests.** `scripts/domain-tests.mts`: 20 prompts (5 multi-domain) — **20/20**. `scripts/eval.mts` identity suite gains a DNA intent-field drift check on every golden edit. Acceptance +42 checks: propagation (4 new resize-propagation), DNA seeding/drift/tracking, hash-exact save/restore incl. migration, old fixtures open, per-operation engine coverage, malformed-model fixtures.

## 2. Bars this phase touches
| Bar | Result | Status |
|---|---|---|
| Identity | 0 untargeted drift incl. DNA intent fields; hash-exact save/restore; locks held | PASS (automated) |
| Domain selection | 20/20 on my mixed set (18/20 bar, on fresh prompts) | PASS (author-written prompts; founder may replace) |
| Contracts 2/3 | stale capture never shown as current; no prior-image conditioning | PASS |
| Old creations open | v1/v2 fixtures migrate, gain DNA, everything else identical | PASS |

## 3. Verification
- boundaries: ok — 22 layers · tsc clean · lint 0 warnings
- idea-tests 60/60 · domain-tests 20/20
- eval --quick: **145 pass · 0 fail · 2 not_measurable · 20 not_run**
- npm test / npm run verify: green · test:browser (legacy): passed · shell-smoke: passed
- Live: walnut espresso machine → Capture → honest "unavailable" entry (shared key 429'd), canvas unobstructed; "make it narrower"; "replace the knob with a square knob" (visibly square); "try an entirely different interpretation" → new branch, operation recorded. Screenshots `/tmp/master1-{1..4}.png`.

## 4. Top failures / limits
1. A failed capture lands in the tray as unavailable — good — but image calls still die on the shared key.
2. `replace` on idea worlds only routes to declared variant swaps; free-form part replacement is unsupported+nearest.
3. Multi-intent utterances apply all-or-nothing through the existing atomic path only; validation that can't type an intent still reports "didn't understand that" rather than a structured reason (edge case, noted).
4. DNA `purpose`/`functional` seeding is shallow for non-template creations (free path has less to seed from).

## 5. Model calls
Zero — the whole phase is deterministic code. Live Capture attempt: 1 (IMAGINE_IMAGE_KEY unset → shared key → 429).

## 6. Decisions
- Captures tray, not a viewer: opening in a new tab keeps the viewport rule literally unviolated.
- `Snapshot.captures` bounded at 24, memory-only (not persisted) — persistence of captures is a Phase 3 decision.
- Intent-field DNA changes require an op that targets them; a reinterpret is the only one so far.
- AGENTS.md updated (62 intents, dna/operations files).

## 7. Questions
1. Previous questions still open: dedicated lane keys; a git remote; the 20-label judge calibration; CC0 texture decision.
2. The domain lexicons are mine — do you want to review the 20 domain test prompts in `scripts/domain-tests.mts`?

## 8. Next step
Phase 2: Creation intelligence — the full interpreter with visible assumptions, Design DNA generation and evolution, reference intelligence, four directions, next-operation chips, the first minute (intro fixes: 282 KB→200 KB, tokens, skip/reduced-motion/sound), accuracy labels. Gates: Understanding, Domain selection, Speed, 10 reference tests.

**STOP — awaiting approval.**
