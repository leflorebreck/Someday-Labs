# Imagine ("Someday") — product spec & engineering map

**Purpose of this document:** a complete, honest snapshot of what the product
is, how it works, what is verified, and what is broken or missing — written so
a collaborator (human or AI) can map remaining work without re-deriving the
architecture. Pair with `docs/IMAGINE_PROGRESS.md` (chronology),
`docs/KNOWN_LIMITATIONS.md` (accepted limits), `docs/ACCURACY_PLAN.md`
(reference-driven construction program), `docs/api.md`, and `AGENTS.md`
(layer table + invariants).

---

## 1. What the product is

**Speak an idea, watch it materialize.** A voice/text-driven world builder.
The core loop:

```
SPEAK → UNDERSTAND → MATERIALIZE → MODIFY → EXPLORE → SAVE → BRANCH
```

The user says things like *"a Viking longship"*, *"put the chair on the
workbench"*, *"tilt it back 18 degrees"*, *"a golden retriever"*. The system
interprets the utterance into intents, mutates a canonical world state,
renders it in 3D (or as an image frame for non-spatial ideas), records runs,
and supports branching/undo/share.

**Brand:** Someday. Repo: `/Users/breckleflore/imagine`.

## 2. Surfaces

| Route/entry | What it is |
|---|---|
| `/` | Cinematic intro (sky-city world, doorways) — gated off under `navigator.webdriver`, `sessionStorage someday.intro=seen`, or existing projects |
| `/play` | Main workspace — speech input, spatial canvas, grounding panel, sim dock |
| `/legacy` | Legacy app surface |
| `/e/<payload>` | Read-only embed of a shared world (view, not editor) |
| `/library` | Saved projects list (device-local) |
| `/world` | World workspace presets |
| `?relay=ws://…` | LAN collab relay (plain ws, no TLS/auth) |

Dev: `npm run dev` → :5173. Build: `npm run build` (tsc + vite). Offline gate:
`npm run verify` = boundaries → smoke → acceptance → build → lint.

## 3. Architecture (canonical map)

Hard separation: **intent → world state → visualization → interaction**.

| Layer | File(s) | Role |
|---|---|---|
| Types | `src/core/types.ts` | `ImaginationState` (canonical); `WorldState` alias; `Intent` (~40 kinds); `WorldObject.form` component forms: box/cylinder/sphere/**loft**/tube/lathe/ring/fin/extrusion/silhouette |
| Interpreter | `src/core/interpreter.ts` | utterance → `Intent[]` + scope; rule-based, world-aware referent resolution |
| Semantic | `src/core/semantic.ts` | `SemanticAdapter` chain: LLM proxy (if `VITE_IMAGINE_LLM_ENDPOINT`) → rules; schema-validated |
| World | `src/core/world.ts` | `applyIntents` pure reducer; structural joins via `attach-entity`/`parent`/`attachOffset`/`attachYaw`; `descendantsOf` for motion |
| Ops | `src/core/ops.ts` | `applyOp(world, op) → {world, diff, changed, inverse}` — the mutation vocabulary the engine/UI/refine loop share |
| History | `src/core/history.ts` | version graph: commit/rewind/fork, per-branch timelines, localStorage persistence |
| Engine | `src/state/engine.ts` | `ImagineEngine` orchestrator: undo/redo, commit flush, render seq/abort/dedupe/retry, sim clock (`playSim`/`seekSim`/`viewSim`), `pushWorld`, `executeOps`, `gesture` |
| Manipulate | `src/core/manipulate.ts` | pointer→intent bridge (`beginDrag`/`dragTo`/`endDrag` → `move-entity`/`resize-entity`) |
| Scene | `src/space/scene.ts` | `buildScene(world) → SceneSpec` PURE; entity ids → nodes; semantic primitive catalog + **inferred** content (fill-ins that yield to named entities); `applyAttachments`, `applyStacking`, `applyLabels` |
| Render | `src/space/render.ts` | lazy three.js adapter; continuity morphing (never flashes); `setPose` playback; contact shadows; drag previews carry whole assemblies |
| Motion | `src/motion/*` | deterministic playback clock; `poseFor` per `sim.model` (rocket/chair/marble); never persisted, never hashed |
| Sim | `src/sim/*` | run records with `depSignature`/`designSignature`; stale detection; `compareRuns`/`restoreRun`; honest `warnings[]` per model |
| Construct domains | `src/construct/*` | parametric assemblies with physics/playback: rocket, chair, marble table, tower, launcher. `domains.ts` `domainFor(t)` claims utterances FIRST — these are designed experiences that take precedence over grounding |
| Generation | `src/generation/*` | `VisualProvider.render()` (sketch→final frames); `gemini.ts`, `pollinations.ts`, `procedural.ts`, `prompt.ts`; `judge.ts` (shared VLM rubric); `llm.ts` (provider abstraction); `grounding-server.ts` (Wikidata/Wikimedia retrieval); `assembly.ts` (component-graph schema) |
| Grounding | `src/core/grounding.ts` | `Grounding` spec type, `extractSpec`, `readiness`, `verifyGrounding`, `compileComponents`, `proposeComponents`, `resolveEntity`, `groundingQuery`, `catalogQuery` |
| Catalog | `src/core/catalog.ts` | 17 built-in ordinary-object specs (table, desk lamp, wine bottle, mug, bookshelf, sofa, door, laptop, kettle, bicycle, acoustic guitar, floor lamp, potted plant, toolbox, suitcase, helmet, camera) — same Grounding spec as retrieval, honestly `origin:'assumed'` |
| Class dims | `src/core/classDims.ts` | class-typical dimension data (the fallback ladder's bottom rung) |
| Accuracy | `src/accuracy/*` | measurement harness: `mask.ts` (deterministic rasterizer + IoU), `references.ts` (licensed image acquisition), `extract.ts`/`imgops.ts` (silhouette extraction), `classify.ts`, `store.ts` (content-addressed), `fit.ts`/`build.ts`/`decompose.ts`/`gen.ts`/`details.ts`/`priors.ts` (reference-driven loft fitting), `report.ts`, **`refine.ts` (Phase 4 closed-loop refinement core)** |
| Development | `src/develop/*` | `analyzeMaterialization` → goals/requirements/actions/blockers; `ProviderRegistry` — only real provider is `imagine-drafts` (internal spec drafting); everything external honestly `not_connected` |
| Collab | `src/collab/*` | BroadcastChannel / LAN relay op replication; presence; shared spaces are device-local remembered lists |
| World/avatar | `src/world/*`, `src/avatar/*` | kinematic capsule avatar on heightfield; Rapier rigid-body drops; path tracing R1/R2 near-field |
| Embed/SDK/API | `src/embed.ts`, `src/sdk/`, `scripts/api-server.mts` | `/e/` read-only view; unauthenticated local REST bridge on :8799 (dev only) |

## 4. The generation ladder (how a prompt becomes geometry)

Order of precedence in the utterance path:

1. **Construct domains** (`domainFor`) — rocket/chair/marble/tower/launcher
   get their designed parametric assemblies + physics + playback. Guard added
   after the resolver hijacked "rocket lab" into a dead-end company spec.
2. **Catalog** (`catalogQuery`) — 17 ordinary objects → grounded spec →
   `catalogObjects` component hierarchy. Strict matching: whole-subject only,
   no edits/commands, empty world only, never in free mode. Aliases +
   residue-yield ("a bicycle helmet" → helmet).
3. **Entity resolver** (`resolveEntity` → `/api/imagine/resolve`) — LLM call
   (RESOLVE lane) identifies the entity; skips existing subjects and mutation
   utterances; model-down → null → free path.
4. **Grounded retrieval** (`groundingQuery` → `/api/imagine/ground`) —
   Wikidata/Wikipedia dims + wikitext; span-ladder variants; `identity` /
   `resolved` / `not_found` statuses.
5. **Dims fallback ladder** — exact entity → parent/sibling (labeled "from
   parent model", 5% tol) → class-typical assumed (15% tol, `classDims.ts`).
   `needs_input` fires ONLY for identity ambiguity; value conflicts keep
   alternates without blocking.
6. **Spec-to-geometry compiler** — `/api/imagine/propose` (PROPOSE lane) →
   model-emitted component graph → `parseAssembly` validation →
   `compileComponents` normalizes to the grounded envelope (iterative for
   rotated parts) → `verifyGrounding` gates. Verification miss on real
   geometry commits as labeled `approximation` + reason; zero-geometry or
   compiler failure rolls back honestly.
7. **Free path** — `assemble` product-style component proposals or generic
   primitives when nothing above claims the utterance.

**Honesty contract:** every build records `buildResult`
(`built | approximation | failed` + reason + part count); the panel badge
shows it; `verifyGrounding` measures the built envelope against the spec;
nothing claims measured accuracy it doesn't have.

## 5. LLM/provider lanes

`src/generation/llm.ts` — `llmConfig(lane)` reads env:

| Lane | Env | Used by |
|---|---|---|
| RESOLVE | `IMAGINE_RESOLVE_{PROVIDER,KEY,MODEL}` | `/api/imagine/resolve` entity ID |
| PROPOSE | `IMAGINE_PROPOSE_*` | `/api/imagine/propose`, `/api/imagine/assemble` |
| EVAL | `IMAGINE_EVAL_*` | `judgeFrame3` VLM scoring (benchmark + refine loop) |

Providers: `gemini` (default) | `anthropic`. Current `.env` points all lanes
at `gemini-3.5-flash-lite` (separate quota bucket from the shared key's
exhausted 500/day). **Known fragility:** the shared Gemini key hits
429/503/timeouts under load; refine-check runs degrade to honest
`critique-unavailable`/`propose-unavailable` stops. Dedicated per-lane keys
are the fix; mesh/reference lane still on hold pending billing.

## 6. Accuracy program status (`docs/ACCURACY_PLAN.md`)

- **Phase 0–3: DONE.** Rasterizer+IoU, licensed reference acquisition,
  silhouette extraction, parametric loft fitting with adaptive knots,
  decomposition, tier system (T0–T3, FIT vs held-out ACCURACY, honest
  downgrades), wheel detection, debug renders. All offline-tested with
  fixtures; synthetic multi-view held-out ACCURACY 0.998.
- **Phase 4: BUILT, thin coverage.** `src/accuracy/refine.ts` —
  dependency-injected `runRefineLoop`: render→critique→propose bounded
  edits→apply→re-score; max 4 iters; strict improvement (+0.05) else revert
  via snapshot/restore; `validateEdits` allowlist (transform/set-material/
  dimension-metric/position-metric/set-grounding/build-grounded/batch —
  never delete; refs must exist; set-grounding can't contradict user-stated
  dims). `scripts/refine-check.mts` drives it live through Playwright.
  Live evidence: bookshelf 1.57→1.85, kettle 2.32→2.42 (material edits
  accepted). **Critique is VLM-rubric only — silhouette-IoU leg awaits the
  reference lane.** Loop runs via script, not wired into the app UI.
- **Phases 5+: not started.**

## 7. Verification status

`npm run verify` fully green: boundaries, smoke, **~1650 acceptance checks**,
build, lint. Coverage includes: interpreter intents, world reducer, history,
construct domains, grounding ladder (dims sources, conflicts, identity),
catalog (all 17 entries verify envelopes, alias/residue matching, stated-dim
rescales), compiler (loft normalization convergence, verify-gate honesty),
accuracy phases 0–4 (masks, extraction, fitting, tiers, refine validation +
loop accept/revert/stop), collab, persistence, a11y-adjacent checks.

**Fragile/flaky (observed, not hypothetical):**
- LLM lanes under shared-key quota → benchmark/refine cells degrade to `—`
  or honest-unavailable stops; coverage is quota-limited, not code-limited.
- `scripts/refine-check.mts` had a `.slice`-on-undefined page-evaluate bug
  (guarded; watch for recurrence).
- Benchmark named-prompt rows can go stale when re-run subsets are filtered
  (cayenne-coupe id vs cayenne).

## 8. Known gaps & work backlog (the honest list)

Ordered roughly by user impact:

1. **Edits/modifications are the weakest surface.** User reports broken
   edits. Untested systematically: which edit utterances fail, whether
   `set-material`/transform/dimension intents resolve referents correctly on
   grounded/catalog/component-graph objects, whether follow-up edits hit the
   right named component. Needs a dedicated diagnostic pass + acceptance
   coverage.
2. **Coverage outside the catalog is quota-dependent.** 17 objects build
   deterministically; everything else needs RESOLVE+PROPOSE quota or falls
   to the free path (generic). Either grow the catalog (data, cheap) or get
   dedicated lane keys.
3. **Free-path quality.** When nothing claims an utterance, output is
   product-assembler-style components or primitives — recognizable-envelope
   at best, no per-class knowledge. This is where "isn't conducting new
   models off real world implications" bites hardest.
4. **Functional reasoning for ordinary objects.** Construct domains reason
   about physics/playback; catalog/grounded objects are static geometry.
   No affordance model (a kettle should pour, a bicycle should roll).
5. **Refine loop not in-app.** Phase 4 core works via script; no UI surface,
   no silhouette-IoU leg, no per-object (vs per-world) targeting.
6. **Honest approximation debt.** Cayenne Coupe (height −14% vs SUV parent),
   golden retriever (width asymptote on rotated tail — normalizer doesn't
   converge on rotated parts in 6 rounds), Moai resolves to a video-game
   Q-id (label/class right, entity wrong).
7. **Provider abstraction is new.** Anthropic lane untested live; per-lane
   keys unset; judge retry/backoff handles 429s but not sustained quota.
8. **Reference lane on hold.** Phase 5 (real-image silhouette fitting in the
   live pipeline) awaits billing confirmation for image/mesh providers.
9. **Known-limitation doc is current** — avatar kinematics, near-field
   tracing, device-local persistence, unauthenticated relay/API, embed is
   read-only. Don't re-litigate; extend it when things change.

## 9. Invariants (do not break)

- Canonical state is `ImaginationState`/`WorldState`; renders, poses,
  playback are derived — never persisted, never hashed into state.
- Ops/intents are the ONLY mutation path (speech, drag, API, refine loop all
  converge on `applyIntents`/`applyOp` → same undo/commit/render).
- Honesty: `not_connected` not faked; `approximation`/`failed` labeled with
  reasons; tiers downgrade loudly; no accuracy number without measurement.
- Determinism: solvers seeded; playback interpolates recordings, never
  re-solves; `fitLoft` byte-identical.
- Licensing: only PD/CC0/CC BY/CC BY-SA or user-supplied imagery; provenance
  recorded per image.
- Module boundaries enforced by `scripts/boundaries.mts` — check before
  adding cross-layer imports.
- `npm run verify` must stay green; acceptance stubs network, no paid calls.

## 10. Suggested work-map for a collaborator

- **P0 — edits pass:** enumerate edit utterance classes against each build
  type (catalog/grounded/free/construct), reproduce failures, fix referent
  resolution and component targeting. Highest user-visible brokenness.
- **P1 — catalog growth + proposer reliability:** expand `catalog.ts` data
  for common objects; land dedicated `IMAGINE_*_KEY`s so PROPOSE/RESOLVE/EVAL
  stop sharing one quota.
- **P2 — free-path upgrade:** route more utterances through grounding
  (lowercase/common-noun queries, not just capitalized pairs); improve the
  assembler's per-class priors.
- **P3 — refine loop in-app:** surface Phase 4 in the workspace UI; add the
  silhouette-IoU leg once the reference lane is funded.
- **P4 — functional layer:** affordance/behavior specs for catalog objects;
  extend construct-domain pattern selectively.
- **P5 — reference-driven fitting live:** Phase 5 of ACCURACY_PLAN once
  billing lands.
