# Spaces Phase S0 — Diagnosis and Architecture

Phase S0 of the spaces/worlds directive (`docs/product/spaces.md`).
Diagnosis only — no fix code shipped, nothing deleted. Every number
below was measured; methods are stated inline.

## 1. What shipped, in three sentences

The "designated room" was traced end to end and the cause is structural,
not a bug: no space specification exists anywhere in the system, so
`buildScene` emits one literal 6×6×3.2 m box for every spatial subject,
and natural-language space/world prompts never reach the world pipeline
at all. The 30-prompt benchmark was committed and run on the current
build (24/30 legacy-room results, 18 distinct signatures), SpaceSpec and
extended WorldSpec schemas are drafted at `src/space/spec.draft.ts`, and
the solver, asset, and cost plans are below. The root cause is that
spaces were never built — there is nothing to repair, only a system to
add.

## 2. Root causes, with evidence

### RC-1 — No space spec exists; the box room is the success path

`src/space/scene.ts:1008` — for **any** spatial subject, `buildScene`
returns literally:

```ts
room: { width: 6 * roomScale, depth: 6 * roomScale, height: 3.2 * roomScale, wallMaterial, floorMaterial }
```

The only parameters a prompt can influence are `roomScale` (0.8 iff a
descriptor matches `/tiny|small|little|intimate/`, scene.ts:982) and two
materials selected by descriptor regexes (scene.ts:983–984). No area,
aspect, openings, levels, program, or Design DNA exists to vary. This is
not a fallback behind a failed build — it is the entire implementation
of "a place the objects live inside" (comment at scene.ts:981). The
"designated room" is the success output.

Furnishing is one hard-coded vocabulary: `furnishRoom`
(scene.ts:747–781) has four branches — restaurant/café/bar (counter +
3 table sets + 3 pendants + a window), shop (2 shelves + counter),
office (2 table sets), and generic (counter + 1 table set) — six object
types total (`FURNISH`, scene.ts:785–791), all `inferred`.

### RC-2 — Space/world prompts never reach the world pipeline

`src/shell/Workspace.tsx:431` — the world-command lane
(`interpretWorldCommand`) is consulted **only** when
`before?.generation` is already set. A fresh space or world prompt falls
through to `engine.type(text)` → the rules interpreter → `imagine`
intent → `buildScene`'s fixed room.

`w.generation` is set only by the `world-generate` op
(`src/core/world.ts:1039–1057`), reachable from: the preset gallery
(Workspace.tsx:118, 124 — four presets in `src/world/presets.ts`:
Coastal Valley, Alpine Lake, Desert Mesa, Floating Isles), the "new
world"/"sibling" world commands (`src/core/commands.ts:124, 146` —
again gated on an existing world), `src/embed.ts:22`, and
`scripts/api-server.mts:90`. **No natural-language utterance creates
`w.generation`.** There is no utterance → WorldSpec path; the four
presets are hand-authored specs behind buttons.

Measured consequence (baseline, per prompt): `interpretWorldCommand`
was replayed against every prompt on a fresh world — 9 of 30 prompts
would have matched world commands had a world existed, including
spurious hits: prompt 4 "a chef's kitchen with an island" →
`terrain → islands`; prompt 30 "Telluride's box canyon" →
`terrain → canyon`; prompt 14 "ski lodge at midnight" → `21:00`.
These are currently unreachable *and* would be wrong if reached.

### RC-3 — The interpreter collapses all space nouns into generic kinds

`src/core/interpreter.ts:51–57` (`KIND_PATTERNS`): five regex rows map
every utterance to `business | place | character | object | scene`.
There is no room/building/world level below "place" — "a two-bedroom
apartment with an open kitchen" and "a Kyoto tea room" are both just
`scene`. Ordering leaks: `character` precedes `scene`, so prompt 4
"a chef's kitchen with an island" classified as **character** (the
chef) and emitted a `kitchen` object.

`OBJECT_WORDS` (interpreter.ts:58–59) harvests space vocabulary as
objects: `kitchen, records, patio, fireplace, box, stairs…`. Measured:
prompt 30 produced a `box` object (from "box canyon"), prompt 26 an
`archipelago` object, prompt 7 a `pit` object, prompt 18 a `patio`
object.

Vibe-only prompts have no route at all: 11–14 classified `object` with
the mood word as the object name — "Moody, warm, expensive" → an
object named `expensive`; "Brutalist but soft" → `soft`.

### RC-4 — Channel strategy sends scene-kind subjects to the image lane

`src/space/strategy.ts:34–38`: `representationChannel` returns
`'spatial'` only for `object | business | place` kinds; `scene` and
null kinds fall to `'image'`. Measured: 13/30 prompts route to the
image channel — including "a cozy reading room with a fireplace" (id
1) and five of seven world prompts. Those users get a flat provider
frame (or nothing when providers are down), never a walkable space;
the 17 spatial-channel prompts get the box room.

### RC-5 — No architecture domain and no space builders

`src/construct/domains.ts:300`: `DOMAINS = [rocket, chair, marble,
tower, launcher]` — no architecture, interior, or landscape domain.
`src/domains/registry.ts` `architecture_interiors` /
`landscape_environment` are identify-only regex scorers with no
builders. `domainFor(prompt)` returned undefined for all 30 benchmark
prompts. The world engine composes terrain/settlements from
`WorldSpec` deltas (`src/core/worldmodel.ts:23–38`) but has no interior
concept — buildings are massing, not spaces.

### RC-6 — `imagine` wipes generated worlds on a subject change

`src/core/world.ts:295–297`: when `w.subject` exists and the new
subject differs, `Object.assign(w, emptyWorld(seed), …)` preserves only
`entitySequence` and `participants` — `generation`, `deltas`, `spawn`,
`laws`, and all objects are destroyed. Inside a generated world, any
utterance that `interpretWorldCommand` returns null for falls through
to `engine.type` (Workspace.tsx:476) and can erase the entire world
with no confirmation and no honest build state. This is the
identity/drift problem the directive's §7 targets.

### Verdicts on the six §2 candidate causes

| # | Candidate | Verdict |
|---|---|---|
| 1 | Interpreter maps every space intent to one template ID | **Partially true** — no template ID exists. The interpreter collapses all space utterances to generic kinds (RC-3); `buildScene` then emits the one fixed room. Same effect, different mechanism. |
| 2 | Architecture module implements only one preset | **True in effect, worse in fact** — there is no architecture module at all (RC-5). `furnishRoom` is one furnishing vocabulary; `buildScene` is one shell. |
| 3 | Scene or asset cache key ignores the prompt/spec | **Not found** — no cache in the space path. `assemblyCache` (vite.config.ts:112–155) is keyed by idea text and serves only the construct lane. Baseline used fresh `emptyWorld(seed=1)` per prompt; identical outputs are literal, not cached. |
| 4 | A route or world loader loads a fixed scene file | **Partially true** — the routing defect is real (RC-2), but no scene file is loaded; the room is emitted procedurally. |
| 5 | A failure/timeout path falls back to the default room silently | **False** — the box room is the primary output, not a failure path. No error is being masked (which is also why nothing looks "broken" in logs). |
| 6 | Spec is generated correctly but the builder ignores its parameters | **False (vacuous)** — no spec is ever generated, so there is nothing to ignore (RC-1). |

## 3. Baseline benchmark

Prompts committed verbatim from §9 to `eval/spaces/benchmark.json`;
runner `scripts/spaces-baseline.mts`; results `eval/spaces/baseline.json`
(re-run every phase).

**Method:** DOM-free, zero provider calls. Each prompt replays the
`engine.type` routing gates in order (`templateFor` → `groundingQuery` →
`catalogQuery` → `domainFor` → `planSpatialCommand` → `interpret` →
`applyIntents` → `buildScene` → `representationChannel`) on a fresh
`emptyWorld(seed=1)`, plus `interpretWorldCommand` recorded for
reference. The entity-resolver HTTP call is recorded as eligible, not
executed. Signature = room dims + sorted node names + material set +
mood + ground (directive §10.1 proxy). Legacy-room test =
`width==depth==6s, height==3.2s`.

**Results:**

| Metric | Value |
|---|---|
| Prompts | 30 |
| Route taken | `interpreter` for **all 30** (zero template/catalog/grounding/domain hits) |
| Distinct scene signatures | **18** |
| Legacy single-box room | **24/30** (all except 7, 11–14, 26) |
| No room at all | 6/30 — misclassified `object` worlds (a lone `pit`, `expensive`, `coastal`, `soft`, `lodge`, `archipelago` on studio ground) |
| Largest identical group | 11 prompts — ids 3, 5, 8, 9, 19, 20, 22, 25, 27, 28, 29 produce the byte-same scene (generic box + counter + table set) |
| Channel split | 13 image / 17 spatial (every `scene`/null kind → image; only `business`/`place`/`object` → spatial) |
| Timing (interpret+apply+build) | min 0.4 ms · mean 4.6 ms · max 49.1 ms |

Misclassifications recorded: prompt 4 → `character` ("chef"); prompts 7,
11–14, 26 → `object`; prompt 30 → stray `box` object. Nine prompts had
(unreachable, wrong) world-command matches — listed in
`baseline.json` under `worldCommandWouldHandle`.

**Screenshots:** `scripts/spaces-shots.mts` captured 8 renders against
the dev server into `eval/spaces/screens/` — `01.png` (reading room),
`02.png` (speakeasy), `07.png` (conversation pit → lone object),
`11.png` (vibe → lone `expensive` object), `16.png` (two-bed apartment),
`24.png` (mountain village), `25.png` (oasis town), `30.png`
(Telluride). Spatial-channel shots are visually identical box rooms
with the same bar counter and table set across unrelated prompts — the
signatures quantify what the eye already sees.

## 4. Schemas — `src/space/spec.draft.ts`

Marked DRAFT, self-contained, not wired into the pipeline (typechecks
standalone). Two types per §3:

- **SpaceSpec** — program (rooms: stable id, type, target area, ceiling
  height, level, typed adjacencies, function zones), shell (footprint
  polygon, walls/floors/ceilings with thickness + material, openings
  with size/sill/orientation, stairs, levels), furnishing zones
  (catalog objects, stable ids, transforms, params), light (site
  orientation, time, sun/sky, fixtures with K/intensity/IES), and
  **SpaceDNA** — every §5 field numeric and ranged (palette,
  materialSet, density, proportion, ceilingCharacter, lightMood
  incl. colorTempK/contrast/keyToFill, texture, ornament, era,
  formality, warmth, signatureObjects, plus a `vibeBlend` weight list
  so "Japandi with a little speakeasy" is data, not a branch).
- **WorldSpec (extension)** — the existing
  `src/core/worldmodel.ts:23–38` spec already covers scale, setting,
  terrain, biomes, climate, water, landmarks, settlements, laws, time,
  weather and is validated by `validateSpec`; the draft adds what §3
  requires: site (procedural vs real-elevation source), regions
  (vegetation density/species), settlement buildings referencing a
  `SpaceSpec` + exterior massing, landmark stable ids, and a spawn
  point.

Design rules carried in the file header: plain JSON on
ImaginationState (Contract 1/3), same spec + same seed → same place,
interpreter returns a spec or a needs-input question (never a template
ID), stable IDs everywhere, all numerics ranged.

## 5. Solver recommendation

**Adopt the directive's choice: the Lopes et al. 2010 constrained-growth
floor-plan solver** — grid-seeded room growth under target-area and
adjacency constraints, then a corridor/connectivity pass.

Alternatives considered:

| Approach | Verdict |
|---|---|
| **Lopes et al. 2010 (constrained growth)** | **Recommended.** Deterministic and trivially seedable on the existing `src/core/prng.ts`; operates on exactly the SpaceSpec program graph (areas + adjacencies); ~O(rooms × grid) — fast enough for the 20 s multi-room bar; corridor pass gives reachable-room guarantees §10.5 wants. |
| Stochastic constraint optimization (Merrell et al. 2010) / MIQP (Wu et al. 2018) | Rejected for now: far more machinery (annealing schedules / external solver), determinism is achievable but fragile across platforms; revisit if growth proves too rigid for organic plans. |
| Learned generative layouts (HouseGAN, Graph2Plan) | Rejected: violates the determinism rule and "LLM proposes, code builds" — a model emitting geometry is exactly what §12.3 forbids. |
| Treemap / squarified partition | Rejected: partitions area but cannot express the adjacency graph, corridors, or non-rectangular footprints. |

Phasing: S1–S3 need only the **single-room solver** — footprint from
target area × DNA-implied aspect ratio, openings by orientation and
function, then deterministic zone layout (wall-affinity + focal-point
packing). Constrained growth lands in S4 with multi-room programs; the
interface (`SpaceSpec program → solved plan`) is the same, so the S1
shell consumes a one-room "plan" with no later contract change.

## 6. Asset plan

| Asset | Source | License | Cost |
|---|---|---|---|
| Parametric catalog → 60 concepts | Extend `src/core/catalog.ts` + `chairAssembly` (current count: **17** — 16 entries + chair); §6 minimum list mapped in spec draft | Code, ours | $0 — engineering time only |
| 80 PBR materials | Poly Haven, ambientCG | **CC0** | $0; tag each with warmth/roughness/formality/era/cost-tier for DNA selection |
| Vegetation + rock sets, instanced | Poly Haven / Quaternius-style CC0 packs | **CC0** | $0 |
| Real elevation | USGS 3DEP | **Public domain** | $0 — fetch on demand, cache tiles |
| Hero one-offs | MeshProvider seam (`src/space/assets.ts`, already the registered-empty contract) | Provider ToS — gated on billing confirmation per §6 | TBD — never on the critical path |
| License ledger | `docs/assets/LICENSES.md` — **does not exist yet**; create on first asset import in S2 | — | — |

No purchases required for S0–S4. The only money risk is MeshProvider
usage (deferred, gated) and LLM keys (§7).

## 7. Interpreter cost and quota

**Today's interpreter is rules-only — $0 and 4.6 ms mean** (baseline
measurement). No model call sits between utterance and the box room;
that is part of the problem.

**Existing LLM lanes** (all through `src/generation/llm.ts`, which
already supports per-lane provider/key/model/caps):

| Lane | Callsite | Budget today |
|---|---|---|
| RESOLVE | `vite.config.ts:162–205` entity resolver — 1 call per short utterance (<12 words) | 60 calls/session + per-utterance cache + `IMAGINE_{TAG}_DAILY_CAP` (llm.ts:43–64) |
| PROPOSE | component-graph proposer (`scripts/refine-check.mts`) | lane-tagged, uncapped by default |
| EVAL | benchmark judge (`scripts/eval.mts`, `src/generation/judge.ts`) | skipped under `--quick` |

**Quota risk (confirmed):** `.env` holds only the shared
`GEMINI_API_KEY` — `llmConfig` (llm.ts:74–81) falls back to it for
**every** lane. Eval traffic and interactive traffic already compete on
one thin prepaid credential; a SPEC lane would add a call to nearly
every space utterance.

**Proposal:**

1. **Dedicated key per lane** — provision `IMAGINE_SPEC_KEY` (+ re-use
   `IMAGINE_RESOLVE_KEY`) so space traffic never burns the shared
   credential. The env schema already exists; only keys are needed.
   One-line ask for approval under §12.6.
2. **Spec-interpretation calls per request: 1** (utterance + context →
   draft SpaceSpec/WorldSpec JSON, jsonMode, ~1–2k output tokens on
   flash-lite class). Real-place names may add ≤1 RESOLVE call;
   attached references add 1 image call (the twin lane's pattern).
3. **Caching** — normalize + cache by `(prompt, schemaVersion)` as
   RESOLVE already does by utterance; vibe-blend resolutions cached by
   blend signature; repeat prompts are free. Deterministic validation/
   repair/build stays local and free.
4. **Honest degrade** — no key → `ok:false` → the interpreter returns
   a needs-input question or a rules-derived minimal spec labeled
   `approximation`, never a silent preset. `laneFailureOf` already
   distinguishes `quota` from `logic` for eval accounting.

## 8. Deviations from the directive

- **Screenshots:** §2 asks for "a screenshot of each" — captured 8
  representative renders (one per outcome class) instead of 30, because
  the baseline is deterministic and the signature groups already prove
  which prompts share a scene; the full 30-result × 4-direction grid is
  a required artifact of S8 regardless. If the founder wants all 30 now,
  `npx tsx scripts/spaces-shots.mts` produces them in one run.
- **Baseline is DOM-free** — the runner replays `engine.type`'s gates
  without network; the entity resolver is recorded as eligible rather
  than executed. No live-app number differs by design; a browser run
  adds nothing except latency and quota cost.
- **Schema delivered as a draft code file** (`src/space/spec.draft.ts`)
  rather than inline in this report — keeps it compilable and
  reviewable; marked DRAFT and unimported.

## 9. Risks

- **Shared-key exhaustion** — the prepaid Gemini credential is thin; a
  SPEC lane without a dedicated key will hit `429` under eval load.
  Mitigated by the lane plan above and `laneFailureOf` honest
  accounting; still the top operational risk.
- **Scope of S1 honesty** — "remove every silent fallback" includes
  the RC-6 `imagine` wipe, which existing flows may unknowingly rely on
  (subject change = reset). Needs an explicit replace-subject UX
  decision in S1, not just a guard.
- **Determinism discipline** — same spec + same seed must hold across
  solver, materials, and vegetation scatter; `prng.ts` exists but
  everything downstream must thread the seed (tests to land with S1).
- **Baseline signature is a proxy** — room dims + node/material/mood
  sets, not the full §10.1 signature (room graph, footprint hash).
  Good enough to measure the current collapse; the real signature
  lands with SpaceSpec in S1.
- **`scene`-kind prompts going image-channel** is arguably a feature
  for cinematic asks; the re-route in S1 must preserve the escape (a
  space request that wants a *picture* can still choose image via
  explicit medium words — strategy.ts:34 already honors that).

## 10. Proposal for S1 — Unblock

Per §11, sized to one PR:

1. **Kill the silent box.** `buildScene` stops emitting the fixed room
   for unrecognized spatial subjects; unbuildable requests surface an
   honest build state (`built | approximation | needs input | failed`)
   per §1/§8.3. The legacy room survives only as an explicitly chosen
   sample.
2. **Route spaces through interpret → validate → build.** A space
   recognizer ahead of `KIND_PATTERNS` (rooms/buildings/interiors/
   vibes) emits a draft `SpaceSpec`; `validate`+repair logs each fix;
   the single-room solver (§5) produces shell + openings + zones;
   furnishing uses the existing 17-concept catalog; materials come
   from a first-pass DNA → material map.
3. **Fix the world gate.** Space/world utterances reach
   `interpretWorldCommand`-equivalent handling without requiring a
   pre-existing `generation`; the RC-6 wipe gains a confirm-or-branch
   path instead of silent destruction.
4. **Honest states end to end** — every result carries its build state
   into the UI; `imagine` after `world-generate` can no longer erase a
   world silently.
5. **Pass bar:** distinctness on prompts 1–15 (zero identical pairs
   above the S0 signature threshold), zero legacy-room results,
   `eval:quick` stays green (verified this phase: 152 pass · 0 fail ·
   2 not_measurable · 20 not_run).

**STOP — awaiting written founder approval before any S1 code.**
