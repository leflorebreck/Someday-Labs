# Master Directive — Phase 0: Audit and Brief

## 1. What changed
- `docs/product/someday.md` — the master directive, committed unchanged.
- This report. **No source code changed in this phase.**
- PR: none possible. The repo has no git remote, so everything is committed on local `main`. To get one PR per phase, add a remote and I'll switch to branch + PR.

Earlier work this session, now treated as detail for the directive's Phases 1–3 (the directive wins where they differ): Object Slice Phases 0–3, commits `0f1876e` through `d26a541`, reports in `docs/reports/phase-*.md`.

## 2. Lanes and keys
**Not separated.** `.env` has only `GEMINI_API_KEY`, plus per-lane MODEL vars. RESOLVE, PROPOSE, EVAL and the image lane all fall back to the shared key.

The plumbing is ready: `llmConfig` reads `IMAGINE_{LANE}_KEY`, the image route reads `IMAGINE_IMAGE_KEY`, each lane has a daily cap, and every failure is tagged quota / provider_error / timeout / logic.

This is a **founder action**: I can't create keys. Until they exist, the shared free-tier key is the bottleneck. Today it stopped the Understanding judge at 20 of 30 prompts, and image calls returned 429 on four later retries.

## 3. System map (evidence in `/tmp/audit-facts.md`)

| System | Verdict | Where | What's needed |
|---|---|---|---|
| **A. Intent** | Extend | Rule interpreter `core/interpreter.ts` (62 intent kinds). `semantic.ts` adapter chain with schema validation. Typed edit grammar in `src/idea/` | Directions build 3, not 4. No next-op chips. Assumptions shown only for sims and idea creation. Resolver/proposer output reaches state without a schema gate (envelope-verified only) |
| **B. Design DNA** | Missing (pieces exist) | `descriptors`, `style`, `direction`, `product`, `taste`, `facet` on `ImaginationState`. Versioned only implicitly through history snapshots | One `designDNA` facet on ImaginationState, versioned, checked first by Identity |
| **C. Domains** | Extend | 5 construct domains (`construct/domains.ts`), 9 dev categories (`develop/analyze.ts`), `ProviderRegistry` | A DomainRegistry plus adapter contract with nine registered modules. The existing domains and the six appliance templates become entries |
| **D. Construction** | Works; one rule violation | Ladder (`engine.ts` ~791–806) runs templates first, then grounding, catalog (17), construct domains/resolver, spatial, semantic. `buildResult` states built/approximation/failed. `HybridVisualState` (`state/visual.ts:17`) | **Viewport violation (below).** MeshProvider registry is empty. Reference-driven fitting runs only from scripts and `/accuracy`. No accuracy labels in the UI. AO/scanned textures absent. No glTF export |
| **E. Persistence** | Works | `core/history.ts` version graph, `projects.ts`, `state/ideas.ts` (hash-checked), `migrate.ts` (schema v2), share links, parent/placedOn propagation | Cross-idea memory. Compare any two versions at the same camera (sims have it; designs don't) |
| **14 operations** | 9 work, 4 partial, 1 missing | create, modify, explain, compare, duplicate, delete, move, resize and branch work. Inspect, replace, reinterpret and export are partial; there's no glTF or spec sheet | Dedicated replace/reinterpret ops. Export lands in Phase 4 |
| **Simulation/motion** | Works, hard-wired | 8+ sim models, pure playback clock, stale-run detection | A SimulationRegistry: today `pose.ts` dispatches with a switch. No play/trigger system |
| **Together** | Partial | BroadcastChannel or an unauthenticated LAN relay; presence | Remix, credit and authorship are missing |
| **Realize** | Missing | — | All of it (Phase 4) |
| **Experience** | Works; over budget | Intro (4 acts, about 5.2 s). Tokens "Obsidian Studio": violet/cyan/amber, Geist via @fontsource, bundled | **Initial JS 282 KB gzip vs the 200 KB target** (entry 884 KB raw). Tokens differ from the directive's palette. Fonts are bundled. No copy lint. No `/design` or `/perf` route |
| **Tests** | Green | `npm run verify` OK. `eval:quick` 100 pass / 0 fail. 60/60 grammar tests | The judge is uncalibrated (needs 20 founder labels) |

### The viewport-rule violation (verified)
`src/App.tsx:160–162` lays a generated hero `<img class="spatial-hero">` over the live three.js canvas when a job returns. `VITE_IMAGINE_HYBRID=1` in `.env` turns this on. Under the directive, generated images are captures only.

The fix is small and comes first in Phase 1:
- Remove the overlay.
- Route the existing `ImageJobQueue` results into a captures tray. The queue already handles revisions, cache, drift gate and conditioning on passes.
- Keep contract 2: a result for an older revision stays under its own revision.

The Object Slice's planned "hero crossfade over 3D" (its Phase 4, option A) is **superseded**. Viewport realism comes from the renderer.

## 4. Gaps ranked by effect on the bars
1. **Viewport rule** (contract-level; Realism bar): remove the overlay, add the captures tray.
2. **Dedicated lane keys** (blocks Understanding, Realism and Domain-selection measurement).
3. **Design DNA + DomainRegistry** (Identity, Domain selection). Both are Phase 1 foundation.
4. **Four directions + next-op chips** (Understanding "1 of 4 right on 10/10"; Speed: 4 directions in 2 s).
5. **Live-view realism**: AO, contact shadows, detail maps, scanned CC0 materials (Realism). Needs a decision on adding texture assets.
6. **Accuracy labels in the UI** (Honest accuracy). The tiers exist; they need mapping to Makeable / Measured / Grounded / Sketch.
7. **Bundle**: 282 KB → ≤200 KB gzip (Speed: first creation in 10 s). The intro and three.js need deferring past the threshold.
8. **Remix/credit/authorship, export, commerce** (Return, Purchase). Phases 3–4.

## 5. Phase estimates (relative size, not time)
| Phase | Size | Main risk |
|---|---|---|
| 1 Foundation | L | Migrating saved creations onto DNA + domains without breaking `/legacy`; mapping the 62 intents onto 14 ops without a second state system |
| 2 Creation intelligence | L | Four directions in 2 s needs either rules or a fast lane; reference intelligence needs the RESOLVE key |
| 3 Product vertical | XL | Photo→twin at 0.9 overlap, MeshProvider integration, live-view realism and 100 starting points. Biggest phase |
| 4 Realize | L | Payments in test mode need founder-provided Stripe test keys |
| 5–7 | L each | Rooms reuse the idea engine; business models reuse scenario/sim |
| 8–12 | XL each | Garments need a new state model; worlds need safety work first |

Expected model calls per full eval run: about 30 for Understanding, 20 for the realism proxy, 20 for domain selection and 10 for reference tests. **About 80 EVAL calls.** RESOLVE: about 30. PROPOSE: about 20 (fewer when prompts hit templates).

## 6. Decisions
- **Your earlier scripts fold into this directive's phases.**
  - Object Slice Phases 0–3 count toward Phase 1 (idea state, typed edits, revisions, eval harness) and Phase 3 (templates).
  - Session A (tokens, copy lint, `/perf`, intro refinement) lands in Phase 2's first minute and the directive's Feel section.
  - Commerce v1 (Sessions B, both versions; I'll use the later one with Starter/provenance) is the detail spec for Phase 4.
  - Separate branches per session would mean parallel state work, and the directive forbids a second state system. So they run in sequence on one line.
- **`src/idea/` becomes the precision tier, not a second state system.** It already stores its pointer on `ImaginationState.idea` and compiles into the canonical world. Phase 1 makes it the appliance domain's adapter instead of a special case.

## 7. Questions for the founder
1. **Keys**: can you add `IMAGINE_RESOLVE_KEY`, `IMAGINE_PROPOSE_KEY`, `IMAGINE_EVAL_KEY` and `IMAGINE_IMAGE_KEY` to `.env`, ideally on paid quota? Nothing in Phases 2–3 can be measured reliably without them.
2. **Git remote**: add one (GitHub?) so each phase gets a real PR?
3. **Judge**: do you approve `eval/judge/understanding.v1.json`, and will you label the 20-item calibration packet once it's populated?
4. **Scanned materials**: OK to vendor CC0 texture sets (Poly Haven / ambientCG) into the repo? That's roughly 20–60 MB of assets. The alternative is fetching them on first use.
5. **Fonts**: the directive says system stack + Inter and never bundled. Today Geist/Instrument Serif/JetBrains Mono are bundled through @fontsource. Shall I remove them in Phase 2?
6. **Identity stranger packet**: run it now on the real Phase 3 geometry (`eval/packets/identity/2026-12-07-19a46db/`), or wait for Phase 1's DNA?

## 8. Proposed next step
**Phase 1 (Foundation)**, starting with the viewport-rule fix. Then the Design DNA facet, the DomainRegistry with nine modules (the appliance templates as the product module's precision tier), and the 14-operation mapping with schema validation and migration.

**STOP — awaiting approval.**
