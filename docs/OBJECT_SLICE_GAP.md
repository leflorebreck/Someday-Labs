# Object Slice v1 — gap audit (spec §3–§8 vs repo)

Audit of `Build Spec: Object Slice v1` against the current codebase.
**Important:** the spec's "starting point" status report is stale — a
hybrid image pipeline (`src/state/jobs.ts`, `src/space/passes.ts`,
engine hero states) already implements most of §6–§7 behind
`VITE_IMAGINE_HYBRID`. The real gaps are the idea-state schema, the
typed edit grammar, template params/locks, and server persistence.

Verdicts: ✅ satisfies · 🟡 partial/reuse-with-changes · ❌ missing · ⚠️ contract conflict needing a decision.

## §3 Contracts

| # | Contract | Verdict | Evidence / gap |
|---|---|---|---|
| 1 | Structured edit + revision #, interpreter writes state only, validated, invalid rejected w/ reason | 🟡 | `Intent[]`→`applyIntents` pure reducer + op validation exist; history commits = revisions. Missing: typed `Edit` union (§5), readback+confidence output, template-constraint validation, "unsupported + nearest" response. No half-apply risk — reducer is atomic per intent list. |
| 2 | Render job carries revision; stale results stored under own revision, never shown current | 🟡 | `ImageJob.stateHash`/`stateVersion` recorded; supersede aborts pending jobs. **Gap:** a provider that ignores `AbortSignal` can still land a stale result — `latest.set(entityId, result)` is unconditional and `heroUrl` only checks entityId, not stateHash. Needs a head-check on result landing. |
| 3 | Rebuilt from state, never previous image; passes may condition | ⚠️ | Prompt is compiled from state only (`compilePrompt(w)` + STRICT) and control maps derive from `renderPasses` — good. **Conflict:** `surfaceRef` passes the *previous hero image* to multi-reference providers ("surface detail only"). Literal violation of "never from the previous image"; defensible if truly detail-only — needs a written decision. |
| — | Real dims in mm | ⚠️ | Canonical state is **meters** (`spatial.units:'m'`, all dims/positions). Spec schema says mm. Recommend: keep meters internally, convert at export/spec-sheet — flag for approval. |
| — | Materials from fixed library | 🟡 | Materials are descriptor-driven in `scene.ts`; no fixed 12-entry library with PBR params + prompt phrase yet. Data addition, no architecture change. |
| — | Named components from first revision | ✅ | `WorldObject`s have stable ids; catalog/grounded/construct parts are named components. |

## §4 Idea state schema

| Element | Verdict | Notes |
|---|---|---|
| `IdeaState` doc (ideaId/branchId/revision/parentRevision/category/template/params/parts/setting/camera/locks) | ❌ | No such schema. `WorldState`/`ImaginationState` is the canonical doc — richer (participants, development, sims, referents). **Decision needed:** (a) extend WorldState with an appliance facet (template id, params, locks, setting enums) — preserves "one canonical state" invariant; (b) IdeaState as a separate persisted doc projected into WorldState — creates two sources of truth, violates the spec's own "canonical idea state is the asset". Recommend (a). |
| Stable part ids | ✅ | Entity ids stable across versions/branches. |
| `params` bounded per template + linked constraints | ❌ | Catalog entries have dims but no param ranges or constraint links ("narrower body scales tank"). New: template definitions (construct-domain pattern fits — `src/construct/*Assembly.ts` are parametric builders). |
| `setting` library (surface/backdrop/lighting enums) | 🟡 | `world.environment`/camera/lighting exist and are intent-editable; not a fixed named library. Add enum + mapping. |
| `camera` presets incl. "show the back" | 🟡 | Camera→shot exists; verify "back" preset + `set_camera` edit coverage. |
| `locks` | ❌ | No lock concept (protectedFacets scopes facets, not params/parts). Small addition to state + edit validation. |
| `RevisionRecord` (edit, sourceText, interpreterVersion, full snapshot) | 🟡 | History commits store world snapshots + labels; **missing** `interpreterVersion`, structured `edit`, `sourceText` fields — extend commit metadata. |
| Immutability / branch from revision | ✅ | Version graph is append-only; `fork`/branch isolation tested. |
| Material library (~12 entries → PBR + prompt phrase) | ❌ | New data file; map to existing material descriptors + `compilePrompt` phrases. |
| Six templates (espresso, kettle*, toaster, blender, stand mixer, grinder) | 🟡 | Kettle exists in `catalog.ts` (static spec, no params). Others missing. Templates need parametric builders — reuse construct-assembly pattern or extend catalog with param ranges. *Kettle catalog entry is close but param-less.* |

## §5 Interpreter / edit grammar

| Element | Verdict | Notes |
|---|---|---|
| 9 edit types | 🟡 | Effects mostly exist as intents (resize/material/camera/undo/directions/revert). Missing as typed contract: `scale_param` (param-stepped 5/10/25%), `set_setting` (library-bound), `swap_part` (template variants), `lock/unlock`, `fork_directions` (axes-constrained fork — "three directions" exists but not axis-declared), readback line, confidence, `unsupported`+nearest. |
| Model proposes / deterministic validates | ⚠️ | Spec assumes LLM interpreter @ temp0 + schema + version. Repo is **rule-based interpreter + optional semantic adapter** (`semantic.ts`, validates model output). Rules are likely *more* reliable for a 9-edit grammar — recommend keeping rules as primary, LLM adapter optional; the 60-pair test contract works either way. Decision flagged. |
| Validation: clamp+say-so, locked→reject w/ reason, unsupported→nearest, ambiguity→apply+offer alt | ❌ | Partial: ops validate referents; no clamp-readback, no locks, no unsupported-nearest, no ambiguity-alternate contract. New interpreter output layer. |
| 60 phrase→edit unit tests | ❌ | New test file; acceptance suite has interpreter tests but not this contract. |

## §6 Router

| Element | Verdict | Notes |
|---|---|---|
| Instant vs photoreal path split | 🟡 | `enqueue(tier:'draft'|'final')` exists; draft warms cache, final on explicit render — matches spirit; edit-type→path routing table not explicit. |
| 1.5 s idle debounce | ✅ | `settleMs` default 1500 (`hybridSettleMs`). |
| One job/revision, one active/idea, fork ≤3 parallel | 🟡 | One pending per entityId + supersede ✓; **no per-revision dedup beyond stateHash key** (equivalent in practice); fork-3-parallel unverified. |
| Cancel on newer revision | 🟡 | AbortController supersede ✓; provider-ignore-abort stale-land gap (contract 2). |
| 60 s timeout → fallback | ❌ | No job timeout — a hung provider call never resolves to `unavailable`. Add timer → abort → unavailable state. |
| Routing decision logs (edit type, path, latency) | ❌ | Speed-test telemetry events (`edit_applied`,`view_updated`,`render_started`,`render_returned`) don't exist as a named event log. Small addition. |

## §7 3D view + photoreal layer

| Element | Verdict | Notes |
|---|---|---|
| Three.js scene from state, PBR materials, state-diff updates only affected meshes | ✅ | `scene.ts`/`render.ts` — pure `buildScene`, continuity morphing, descriptor→material. |
| `renderPasses(state, camera)` → color/depth/normal/part-mask | 🟡 | `src/space/passes.ts` exists: shaded/depth/normal/edges/silhouette/idMask/matMask + idMap/matMap. Signature is `(world,w,h)` — camera comes from `world.camera`; spec wants explicit camera param (orbit-commit case). Minor. |
| Photoreal request: deterministic prompt, conditioning, seed=ideaId, provider interface w/ timeout/cancel/retry, provider+model recorded | 🟡 | `compilePrompt` deterministic ✓; `controlMaps` conditioning ✓; per-entity seed ✓ (entityId not ideaId — equivalent); retry×3 on transient ✓; **provider.model version not in cache key or recorded meta** — add. Request shape is `VisualProvider.render→AsyncGenerator<Frame>` not `render(request)→{imageUrl,meta}` — adapter or accept existing shape. |
| Job lifecycle queued→running→returned/failed/timed out | 🟡 | `pending→passes→rendering→validating→ready/ready_with_warning/failed/superseded/unavailable` — richer than spec; add `timed out` via §6 timer. |
| Cache = hash(request+conditioning+seed+model) | 🟡 | `fnv1a(entityId|stateHash|camKey|seed|tier)` — **missing provider/model version** (spec requires); conditioning hash implicit in stateHash (passes derive from state — ok). |
| Hero crossfade in place over 3D; edit/orbit crossfades back; no toggle/split | 🟡 | `Snapshot.hero` states exist (`none/pending/ready/stale/unavailable`) + `heroUrl`; **UI crossfade compositing unverified** — likely partial; this is the visible "one canvas" work. |
| Orbit view-only; Render at orbit commits custom camera | 🟡 | Drag/orbit exists view-only; camera commit path needs check. |
| Fallback states table (Current/Rendering/Slow/Unavailable) | 🟡 | Hero states cover most; **no explicit 'Slow' (>30 s)** state or progress copy ("Photoreal in about 30 s"). UI copy work. |
| Hero↔3D mask overlap ≥0.9 auto-checked | ✅ | `driftGate` IoU vs silhouette pass + one tighter retry — exceeds spec. |

## §8 Persistence

| Element | Verdict | Notes |
|---|---|---|
| Autosave every edit (RevisionRecord) | 🟡 | History commits persist to localStorage ✓; needs edit/sourceText/interpreterVersion metadata (§4). |
| Reopen head of last branch, hash-match, hero from cache | 🟡 | Projects save/restore + validation ✓; hero cache is in-memory only — a reopened idea re-queues (spec allows: "or a job is queued if none exists"). Cross-session render cache = server-side anyway → covered by persistence decision. |
| Branch from revision / lineage / fork_directions×3 | ✅ | Version-graph fork + "three directions" tested. |
| History strip: per-revision 3D snapshot + hero, preview, branch-from-here/make-current | 🟡 | History frames exist (renders of canonical state); hero-per-revision + strip UI new. |
| Idea list: thumbnail, auto-title, last-edited | ✅ | Library + IndexedDB thumbs exist (device-local). |
| **Server-side ideas/branches/revisions/renders + device token** | ❌⚠️ | **Contract conflict:** repo invariant is device-local only (localStorage+IDB, share links in URL, no server). `api-server.mts` is an unauthenticated dev bridge — not a real backend. Spec wants cross-day server persistence → needs either a minimal ideas API + token (new infra, billing/hosting decision) or an explicit spec amendment to device-local. **Founder decision required.** |

## §9 One-canvas

| Element | Verdict | Notes |
|---|---|---|
| One viewport/camera, hero conditioned on same-camera passes | 🟡 | Passes render at `world.camera`; orbit-commit must feed camera into both — verify. |
| Sentence box + readback line + Undo per edit | 🟡 | Speech/text input + undo ✓; **readback line + per-edit undo chip = new UI** (interpreter must emit readback first). |
| Directions: 3 thumbnails, heroes resolve, choose → current branch | 🟡 | Directions exist; thumbnail+hero-resolve UX new. |
| History strip collapsed edge | ❌ | New UI component. |
| Desktop-first, usable at phone width | 🟡 | Existing responsive work; hero canvas adds a constraint. |

## Step-0 blockers (not code)

1. **Dedicated lane keys** — `IMAGINE_RESOLVE_KEY`, `IMAGINE_PROPOSE_KEY`, `IMAGINE_EVAL_KEY` must be set by the founder; shared key is quota-dead. (Baseline rule: never run on shared key.)
2. **Founder decisions needed:**
   - mm vs meters storage (recommend meters internally).
   - Server-side persistence vs device-local invariant (recommend: ship device-local v1, server sync as fast-follow — or approve minimal ideas API).
   - Rule-based vs LLM interpreter for the edit grammar (recommend rules-primary).
   - `surfaceRef` previous-image conditioning — keep (detail-only) or drop to satisfy contract 3 literally.
   - Realism source confirmation (§11) — generated hero conditioned on passes is already the built path; real-time-renderer alternative would obsolete §6–7 work that exists.

## Gap list summary (build order per spec §12)

- **Already done (credit where due):** job queue+debounce+cache+supersede, render passes (depth/normal/edges/silhouette/id+mat masks), drift-gate IoU ≥ threshold w/ retry, deterministic state-only prompts, per-entity seeds, hero state machine, version-graph branches/fork/revert, library+thumbnails, pure fast reducer (100 ms edits plausible), kettle catalog entry.
- **Must build:** IdeaState appliance facet (template/params/locks/setting enums) on WorldState; 6 parametric appliance templates + material library; typed Edit grammar + readback/confidence/validation/locks/unsupported-nearest + 60-pair tests; job timeout→unavailable + 'Slow' state + telemetry events; stale-result head-check; provider/model in cache key+meta; hero crossfade compositing + readback/undo chip + history strip + directions UX; RevisionRecord metadata (edit/sourceText/interpreterVersion); persistence decision implementation.
- **Must decide:** the five ⚠️/❌-decision items above.
