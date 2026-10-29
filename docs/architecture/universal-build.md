# Universal Build — Phases 2–4 design

Status: **design for review — nothing here is implemented.** Phase 1 baseline
(`docs/accuracy/benchmark.md`) drives the Phase 4 ordering; this document is the
plan that consumes it.

## 0. Invariant

One input path, one spec, one gate. Every rung of resolution emits the same
`Grounding` spec with per-field provenance; `verifyGrounding` gates every spec
before a single canonical object is committed. Failure retries once, then falls
to the next rung — never silently.

```
utterance ──► resolve(text, world) ──► Grounding spec ──► verifyGrounding ──► build-grounded ──► world
                │ ladder                  per-field                    │ fail: retry ×1
                ▼                         provenance                   ▼
            rung + reason                                            next rung
```

Today the pipeline already emits `Grounding` specs from two sources —
`resolveGrounding` (retrieval) and `catalogGrounding` (curated knowledge). The
design makes the emission **uniform across five more rungs** and puts the ladder
under one entry point, so "which rung resolved this and why" is a recorded fact,
not a routing accident.

## 1. Phase 2 — resolution ladder

### 1.1 One entry point

**Change** `engine.ts` input routing (currently `groundingQuery → catalogQuery →
planSpatialCommand → semanticInterpret`, `engine.ts:682-697`) into a single
`resolve(text, world): Resolution` call in a new module,
`src/core/resolve.ts`. `Resolution` records `{ rung, reason, spec?, ops? }`.
The engine's existing behavior (plans, sim commands, control intents) keeps its
priority — `resolve` only owns *object-materialization* utterances.

```
resolve(text, world)
 1. existing-world referent / user override      — "make it taller", stated dims
 2. learned library                              — per-user store (Phase 3)
 3. catalog                                     — `catalogQuery` today
 4. retrieval                                   — `groundingQuery` (named/historical/geographic)
 5. model-proposed Grounding spec               — new; LLM emits spec JSON
 6. mesh provider                              — flagged; Phase 5 spike first
 7. labeled approximation                       — last resort, honestly marked
```

**Ordering note.** Today retrieval runs *before* catalog. The ladder inverts
that for single-subject ordinary concepts: "a table" hits the catalog (rung 3)
before any network call; "the Eiffel Tower" still reaches retrieval (rung 4)
because `catalogQuery` returns null and the named-entity matcher fires. The
strict single-subject guard on `catalogQuery` is what makes this safe — scene
descriptions never match rung 3 and fall through intact.

**Rung 5 — model-proposed spec.** A second LLM call (alongside the existing
`/api/imagine/assemble` component interpreter) whose output is a **Grounding
spec**, validated by `groundingProblem` before it can apply. Few-shot examples:
the 8 catalog entries serialized as spec JSON. All fields emitted
`origin: 'assumed'`; zero sources; the panel reads "model knowledge — typical
values, nothing retrieved" (same phrasing the catalog uses). The catalog lexicon
is reused as the material vocabulary the model may pick from, so model specs
stay inside what the renderer can express.

**Rung 7 — labeled approximation.** When every spec-emitting rung fails, the
existing free/semantic fallback produces the generic object preview *and* the
spec records `mode: 'approximated'` + a notice ("no construction knowledge —
nearest generic form"). Today that fallback is silent.

**Verification loop.** `verifyGrounding` already runs inside `build-grounded`.
The ladder wraps it: `attempt = specFromRung(); ok = verify(attempt); if (!ok) retry once; else advance`.
Each rung's result — resolved, verified, retried, or fell through — appends to a
per-object `resolutionLog` on the spec (`rung`, `reason`, `attempts`,
`fallbackFrom`). The GroundingPanel shows the rung badge + reason line; no new
UI panel.

### 1.2 Provenance rules

| Rung | `origin` on every emitted field | Sources |
|---|---|---|
| user override | `user-stated` | — |
| learned | `learned` | stored spec ref |
| catalog | `assumed` | — |
| retrieval | `retrieved` / `measured` per evidence | fetched docs |
| model-proposed | `assumed` | — (zero by construction) |
| mesh provider | `measured` (mesh dims only) | provider response |
| approximation | `assumed` | — |

`learned` is a new provenance literal — **add** to the `origin` union in
`types.ts`/`grounding.ts`, one-line change plus panel copy. Nothing upgrades:
a learned value stored as `assumed` re-emits as `learned·assumed` (composite
label: "learned from your earlier assumed-value build"), never `retrieved`.

### 1.3 Compound inputs — scene graph

**Add** `src/core/scene-graph.ts`. When the utterance contains multiple
entities + relations ("a café with a marble bar and a round table"), resolution
splits:

1. **Parse** — entities, relations (`on`, `beside`, `inside`, `facing`,
   `aligned`), global style words. The existing interpreter already extracts
   entity tokens; the new parser runs *upstream* of rung selection and only when
   `catalogQuery`'s single-subject guard fails on relation-bearing input.
2. **Resolve each entity** through the full ladder independently — a named
   landmark inside a scene still reaches retrieval.
3. **Layout solver** — a constraint pass over resolved envelopes:
   `on` → stack along +y (reuse `applyStacking` semantics);
   `beside` → ±x separation by summed half-widths + gap;
   `inside` → parent AABB containment with a scale-shrink rule;
   `facing`/`aligned` → yaw. Collision = iterative push-out on 2D footprints;
   scale reconciliation = no entity may exceed 3× the median entity envelope
   without an explicit stated dim.
4. **Emit one `build-grounded` per entity** plus placement ops — the same ops
   the catalog path uses today, so undo/commit/lineage are free.

Regression coverage: the two regressions the catalog guard already exposed
(café-scene hijack, chair-motion hijack) become permanent acceptance fixtures
for the parser's routing decisions.

## 2. Phase 3 — learning and cohesive extension

### 2.1 Per-user learned library

**Add** `src/core/library.ts` — persisted to `localStorage` under
`imagine.learned`, keyed by normalized concept string, versioned entries:

```
{ concept, spec, provenance, scores, corrections, versions[], createdAt, lastUsed }
```

**Promotion rule** — a spec enters the library only when *all* hold:

- `verifyGrounding` passed on its build,
- the build committed to history (`commitNow` fired),
- no undo touched it within the same session window (the existing undo stack
  already marks this),
- no "this is wrong"-class correction intent within N utterances.

The promotion check hooks `commitNow` + the undo notifier — **change**, not new
plumbing: `engine.commitNow` calls `library.maybePromote(world)`.

**Honesty rules baked into the type:** `assumed` stays `assumed` on re-emission
(origin `learned·assumed`); a learned entry can never supply a value the user
stated in the current utterance — user-stated dims are applied *after* the
learned spec is cloned (same override order as `statedDims` today). No global
promotion; cross-user sharing needs an explicit opt-in design before it exists.

### 2.2 Cohesive extension — constraints ledger + bounded edits

**Add** `WorldState.constraints` — a per-world ledger that survives
re-grounding:

```
{ statedDims: Record<entityId, dims>, statedMaterials: …, style: {palette?, era?, materialFamily?} }
```

Every `user-stated` field that lands in a spec *also* writes the ledger. On
re-grounding (retrieval refresh) the ledger re-applies on top — retrieved data
improves the unstated fields, stated fields are untouched. This closes a real
gap: today a `beginGrounding` refresh silently discards stated dims.

**Bounded edits.** Follow-up utterances already resolve to intents against the
component graph (`resize-entity`, `set-material`, …). The extension rule: edits
are intent-level ops against the existing spec's components — `build-grounded`
is *not* re-run unless the user asks for a full rebuild. After any edit,
components not named by the intent are byte-identical (the acceptance suite
already asserts this shape on chairAssembly edits; the rule generalizes).

**Shared style context.** New objects inherit the world's `constraints.style`
when the utterance doesn't specify — a stated "industrial" palette propagates to
"add a matching shelf" without re-stating.

**Ambiguous nuance.** Interpreter picks the likeliest reading, applies it, and
emits an assumption notice + one-click alternatives in the existing
`flashHint`/`alternates` seam — **reuse**, no new UI.

## 3. Phase 4 — closed-loop accuracy

**Add** `src/accuracy/refine.ts` — the render→critique→edit loop, driven only
through canonical ops:

```
render → critique(VLM rubric + silhouette IoU) → propose bounded spec edits
→ apply as intents → re-render → score
max 4 iterations · accept only on strict improvement · else revert
```

- **Critique** reuses the Phase 1 judge (`scripts/benchmark.mts`'s rubric call,
  extracted to a shared module so the same prompt judges dev-loop and
  benchmark alike) plus `trisMask`/`iou` on held-out views.
- **Proposals** are intent lists only — `resize-entity`, `move-entity`,
  `set-material`, component add/remove through `build-grounded`'s component
  path. The loop can never emit raw geometry; every iteration remains a
  verified spec.
- **Ledger integration** — proposed edits can't contradict stated constraints;
  a proposal that would is dropped before application.
- **Log** every iteration's score + accepted/rejected to `eval/refine-log` —
  the same honesty discipline as the benchmark.

**Primitive/generator work is ordered by the Phase 1 baseline's worst
categories — now measured** (`docs/accuracy/benchmark.md`):

1. **landmark — 1.75 overall, recognizability 1.0.** Eiffel's fitTower mesh
   holds fit-to-input 0.78 on the elevation yet reads as an unrecognizable
   solid spire on every view. Demonstrated gap: the fitted tower is a solid
   loft — no porosity, no legs, no arch. The **lattice/truss generator with
   porosity-aware mass** is the ordered fix; taper parameters stay untuned.
2. **ordinary-other — 1.77 overall, proportions 1.35.** Two distinct
   mechanisms: (a) `approximation` fallback when `/api/imagine/assemble`
   fails or its output is rejected — hammock and bicycle failed validation
   *deterministically* on `tube` forms with zero size components (the
   validator rejects the whole 11-component assembly over one bad form);
   kettle/café degraded transiently on quota; (b) assemble-produced
   assemblies that build but read poorly (guitar 1.62). Ordered fixes:
   per-component validation tolerance + the rung-5 Grounding-spec path with
   verify-retry, then assemble-part proportion scoring in the closed loop.
3. **vehicle — 1.84 overall, features 1.25.** Car fit-to-input 0.97 with
   recognizability 1.0 — the defining Phase-4 tension: *fit-to-input does
   not predict recognizability*. The loft misses defining features (wheels
   present but unlabeled/unshaded, no glazing, no lamps on a gray mesh).
   Ordered fix: feature completeness on harness builds (wheel shading,
   glazing pass) rather than better envelope fitting.

Additional measured finding: **catalog is not uniformly strong** — bookshelf
reads as a closed cabinet from all angles (recog 1.0; shelves invisible
behind side/back panels) despite passing envelope verification. Catalog
geometry still needs per-entry review.

## 4. Phase 5 — mesh provider spike (report only)

After Phase 4: run one image-to-3D provider on the benchmark's 5 worst prompts.
Same rubric, plus latency + cost per build. Canonical-representation questions
the spike must answer: single mesh object + collision proxy vs component graph;
which intent ops survive (resize yes, component-rename no); physics-proxy
derivation. **Recommend, don't integrate** — rung 6 stays flagged off.

## 5. Reuse / change / add — summary

| | What |
|---|---|
| **Reuse** | `Grounding` spec + `verifyGrounding` + `build-grounded` ops (all rungs) · `catalogQuery` strict guard · `groundingQuery`/`resolveGrounding` retrieval · `/api/imagine/assemble` LLM seam · drift-gate `iou.ts` · `renderPasses` · `trisMask`/held-out scoring · `alternates`/`flashHint` for ambiguity · `commitNow`/undo hooks · chairAssembly/construct domains (unchanged rungs above them) |
| **Change** | `engine.ts` routing → single `resolve()` entry · `origin` union gains `learned` · `commitNow` gains `maybePromote` · `beginGrounding` refresh path honors the constraints ledger · panel shows rung + reason |
| **Add** | `src/core/resolve.ts` (ladder) · `src/core/scene-graph.ts` (compound parse + layout) · `src/core/library.ts` (learned store) · `WorldState.constraints` (ledger) · `src/accuracy/refine.ts` (closed loop) · `docs/accuracy/benchmark.md` consumption → generator ordering |

## 6. Explicitly out of scope

- Global/cloud learned library — needs an opt-in design first.
- Mesh-provider integration — Phase 5 recommends only.
- New spec types — the ladder emits the *existing* `Grounding`; if a rung can't
  fill it honestly, it falls through instead of extending the schema.
- Eiffel taper tuning, threshold tuning on the benchmark — prohibited by the
  brief's held-out rule.
