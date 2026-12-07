# Phase 0 — Gap List and Audit

Script: Object Slice v1 (six appliance templates, three contracts, five tests).
Scope of this phase: lane/keys fix (code allowed) + audit. No product implementation.

---

## 1. Lanes and keys

The seam already exists — `llmConfig(env, tag)` in `src/generation/llm.ts:73`
reads `IMAGINE_{LANE}_{PROVIDER|KEY|MODEL}` and falls back to
`ANTHROPIC_API_KEY` → `GEMINI_API_KEY`. What was missing:

**Changed (this phase):**
- `llm.ts` — added `lane` + `env` to `LlmRequest`, per-lane daily caps
  (`IMAGINE_{LANE}_DAILY_CAP`, 0/unset = uncapped, in-process date-rolled
  counter), and `laneFailureOf()` tagging every failure `quota` |
  `provider_error` | `timeout` | `logic`. Cap hit → `ok:false` + 429 so
  callers fail honestly and eval can treat it as `not_run_quota`.
- `vite.config.ts` — `/api/imagine/resolve` tagged `RESOLVE`,
  `/api/imagine/propose` tagged `PROPOSE`; both pass env so caps apply.
- `src/generation/judge.ts` — judge calls tagged `EVAL` (env flows via
  `llmConfig`'s returned env, now included in its config shape).
- `scripts/refine-check.mts` — PROPOSE lane tagged.
- `vite.config.ts:56` — the image/hero provider moved off the shared key
  first-priority: `IMAGINE_IMAGE_KEY` → falls back to
  `GEMINI_API_KEY`/`GOOGLE_API_KEY`.
- `.env.example` — documented `IMAGINE_*_DAILY_CAP` and `IMAGINE_IMAGE_KEY`.

**Shared-key call sites remaining:** none in the text lanes. The image
provider still *falls back* to the shared key when `IMAGINE_IMAGE_KEY` is
unset — intentional, matches the lane fallback convention.

**Keys status:** `IMAGINE_RESOLVE_KEY` / `IMAGINE_PROPOSE_KEY` /
`IMAGINE_EVAL_KEY` / `IMAGINE_IMAGE_KEY` are not set in `.env` — all lanes
currently share `GEMINI_API_KEY`. Per rule 5, no baseline or gate runs
until dedicated keys land. I cannot create API keys; founder action
required (or explicitly approve running on the shared key with caps).

## 2. Contract audit

### Contract 1 — every change is a structured edit with a revision number → **PARTIAL**

- ✅ Every world mutation goes through one validated reducer:
  `applyIntents(world, intents, protectedFacets)` in `src/core/world.ts`.
  Invalid ops reject without mutation (acceptance: "invalid place-object
  cannot change state", "invalid transform-entity cannot change state").
- ✅ Every applied change commits a history node (`src/core/history.ts`,
  `commit`/`rewind`/`fork` per-branch timelines, persisted to
  localStorage). Undo/redo, branch isolation, and restore are tested.
- ❌ No `IdeaState`/revision semantics: intents are free-form (`Intent`
  union, `src/core/types.ts`), not the §2.2 typed grammar. No readback
  line, no confidence, no `interpreterVersion`, no locks, no
  template-bound validation, no `unsupported`+nearest path.
- ❌ RevisionRecord (stateHash, sourceText, full snapshot) doesn't exist —
  history nodes store label + world snapshot, not edit metadata.

### Contract 2 — every render job carries its revision; stale never shown as current → **PARTIAL (one real hole)**

- ✅ `ImageJob` carries `stateHash` (`src/state/jobs.ts:33`, set at :121)
  and a per-entity deterministic seed; cache key =
  `fnv1a(entityId|stateHash|camera|seed|tier)` (:93).
- ✅ Newer mutation supersedes: `enqueue` aborts the running job and marks
  it `superseded` (:142–148); `clear()` same (:261). Identical enqueues
  resolve from cache instantly (:136).
- ❌ **The hole:** `this.latest.set(job.entityId, result)` (:241) is
  unconditional — if a provider ignores abort, a stale hero lands as
  current. Fix: head-check `result.job.stateHash === appearanceHash(current)`
  before adopting; hold mismatches under their own revision.
- ✅ `driftGate` (IoU hero-vs-silhouette, :227–232) already validates
  hero-to-3D overlap with one tighter retry — exceeds the spec's 0.9 check.

### Contract 3 — rebuilt from state, never from a previous image → **VIOLATED (by design, now must change)**

- ❌ `jobs.ts:195` — `surfaceRef` passes the **prior hero URL** as
  conditioning on multi-reference providers. Prior-output chaining is
  exactly what contract 3 forbids. Remove it.
- ✅ `reference` (:192) conditions on the current state's shaded pass —
  compliant, since it derives from state.
- ✅ Prompt is compiled from state each time (`buildJobPrompt`), not
  chain-prompted.
- ✅ `renderPasses` (`src/space/passes.ts`) emits
  shaded/depth/normal/edges/silhouette/idMask/matMask + entity maps —
  the conditioning set the spec wants already exists.

## 3. Invariant diff (contracts × repo invariants)

| Repo invariant | Conflict? | Resolution |
|---|---|---|
| Canonical state purity — views derived, never source | None — contracts reinforce it. `surfaceRef` is the only tension; removing it *strengthens* the invariant. | Remove `surfaceRef` in Phase 4. |
| Honesty contract — never report approximate as accurate | None — `unsupported`+nearest extends it; `priorFilled`/fidelity labels already exist. | Keep. |
| Device-local persistence (localStorage, no cloud) | **One tension** — spec §8 wants ideas server-side under a device token for cross-device reopen. | Recommend device-local v1 (reopen works in-browser, hash-match provable); server sync deferred. Question 2 below. |
| Intent → state → visualization separation | None — the §2.2 grammar slots into the existing intent layer. | Grammar maps to intents/ops. |
| Version graph history | None — `IdeaState.revision`/`branchId`/`parentRevision` map onto `history.ts` nodes/branches. | Bridge in Phase 2. |
| Fast path ≤100ms p95 (existing perf bar) | Aligned — spec reuses it. | Rebuild-affected-meshes only, per spec. |

## 4. Layer map — where each piece lives, what it needs

| Layer | Today | Needs for the slice |
|---|---|---|
| State | `ImaginationState`/`WorldObject` (`src/core/types.ts`), `applyIntents` (`src/core/world.ts`), `History` (`src/core/history.ts`) | `IdeaState` facet (template, params mm, parts w/ stable ids+roles+parentId, variants, setting/camera, locks, origin) + RevisionRecord on commits |
| Interpreter | `interpreter.ts` (rules), `semantic.ts` (adapter chain: LLM proxy → rules) | §2.2 grammar → intents; typed output `{edits, readback, confidence}`; `interpreterVersion`; validation/clamp/lock/unsupported semantics |
| Router | `src/state/jobs.ts` `ImageJobQueue` (settle 1.5s :148, supersede+cancel, cache, driftGate, engine hero states `engine.ts:86`) | Instant-vs-photoreal split by edit type (instant edits skip the job); 60s timeout→unavailable; 'Slow' state at 30s; head-check before `latest.set`; provider/model in cache key + result meta; telemetry events `edit_applied`/`view_updated`/`render_started`/`render_returned` |
| 3D view | `scene.ts` `buildScene` (pure), `render.ts` `SpatialView`, `passes.ts` `renderPasses` | Parametric meshes per appliance part (catalog component path exists); PBR from 14-material library; per-mesh diffing already works via node identity |
| Image layer | `src/generation/gemini.ts` provider; `VisualProvider.render` interface; `jobs.ts` compiles request | Compiled-prompt determinism (same state → same string — mostly true); fixed seed per ideaId; timeout/cancel/retry; drop `surfaceRef`; record provider+model on result |
| Persistence | `history.ts` `persist()` → localStorage; `projects.ts` saved artifacts | RevisionRecord store; reopen = branch head + hash-match; per-revision 3D snapshot for history strip; branch-from-revision |
| Canvas/UI | `App.tsx`, `SpatialView`, grounding/hero panels | One-canvas hero crossfade (hero exists as overlay today? — verify), readback line + Undo chip, directions thumbnails, collapsed history strip |

## 5. Edit-path trace — "make it narrower", input → pixels

1. `App.tsx` speech/typed input → `engine.onUtterance` (`engine.ts:658`).
2. Ladder (~:697–706): `groundingQuery` (no named entity → null) →
   `catalogQuery` (no subject match → null) → `resolveEntity` skipped →
   `planSpatialCommand` → `semanticInterpret` → `interpreter.ts` rules →
   `Intent[]` (resize/dimension op).
3. `applyIntents` mutates `WorldObject.sizeScale`/params → `engine.commit`
   → `history.commit` (new node, label "narrower").
4. Render seq → `buildScene(world)` (pure) → `SpatialView.setWorld` —
   surviving nodes morph in place.
5. If hybrid: `jobs.enqueue(w, 'final')` (:1427/:1594) → 1.5s settle →
   `renderPasses` → provider → `driftGate` → `latest.set` → hero snapshot
   `ready`.

**Marked spots (contract violations to fix):**
- (2) No typed edit emitted — no revision semantics, no readback, no
  lock check, no unsupported path. Interpreter proposes raw intents.
- (3) History node stores no edit/sourceText/interpreterVersion.
- (5) `surfaceRef` chains the prior hero; `latest.set` has no
  head-check; no timeout/'Slow' state; no telemetry.

## 6. Plan — smallest change set per phase

| Phase | Change set | Size | Risks |
|---|---|---|---|
| 1 Eval harness | `eval/golden/golden-set.v1.json` (verbatim), `npm run eval`/`eval:quick` scripts, judge on EVAL lane, calibration packet, results writers, pre-push hook (no CI exists) | M (~600–900 lines scripts + fixtures) | Baseline runs on shared quota if keys absent → report `not_run_quota`, not failure. Judge uncalibrated until founder labels 20. |
| 2 Edit engine | `IdeaState` facet + RevisionRecord; 8-edit grammar → intents; interpreter `{edits,readback,confidence}`; validation/clamp/lock/unsupported; undo chip + readback UI; instant path | L — core of the slice | Interpreter coverage (rules vs LLM hybrid); template constraints vs `applyIntents` generality; 60 phrase tests |
| 3 Templates | 6 parametric templates as catalog entries (espresso first), 14-material + setting libraries, linked constraints, variants, named groups, required/forbidden parts for the golden set | L | Param→geometry mapping reuse (`catalog.ts` fractions); "no forbidden part" needs optional-part gating |
| 4 Render layer | jobs.ts: head-check, drop `surfaceRef`, 60s timeout→unavailable, 'Slow' state, provider/model in cache key + meta, telemetry; canvas crossfade + Retry; stale-hero/cache/kill tests | M | Provider cancel semantics; mask-overlap 0.9 auto-check exists via driftGate; crossfade UI new |

**Model calls per full eval run (estimate):**
- RESOLVE ~30 (golden prompts; fewer once templates short-circuit the ladder)
- PROPOSE ~25–30 (non-catalog paths; ~0 for template hits)
- EVAL ~80–100: understanding 30 + identity 5×(rev1↔final) ≈5–10 +
  directions 3 + realism 20 + calibration 20 (one-time)
- Caps suggested: RESOLVE 200, PROPOSE 200, EVAL 400/day.

## 7. Questions for the founder

1. **Keys** — do you have billing/quota for `IMAGINE_{RESOLVE,PROPOSE,EVAL,IMAGE}_KEY`?
   Until they land, baselines report `not_run_quota` — or explicitly
   approve running on the shared key with caps (rule 5 forbids it
   without your say-so).
2. **Persistence** — device-local (localStorage, single browser) for
   this slice, server/device-token later? Reopen + hash-match work
   locally; cross-device reopen doesn't exist today.
3. **`surfaceRef`** — confirm removal under contract 3 (it boosts
   Identity anyway). Any product reason it exists — e.g., texture
   richness on providers that ignore depth passes?
4. **Judge model** — `gemini-3.1-flash-lite` (current default) for the
   eval lane, or a stronger vision judge within the existing provider
   abstraction (`gemini-3-flash` / `claude-haiku`)? Judge prompt is
   versioned; changing models is free, changing prompts needs recalibration.
5. **`eval:quick` gating** — no CI in the repo; wire a git pre-push
   hook, or keep it as a manual `npm run` step you run before pushes?

## What ran

`npm test` full suite green (boundaries, smoke, ~1660 acceptance checks),
`tsc -b` clean, `oxlint` clean. Files touched this phase:
`src/generation/llm.ts`, `src/generation/judge.ts`,
`scripts/refine-check.mts`, `vite.config.ts`, `.env.example`.

**STOP — awaiting written approval to begin Phase 1.**
