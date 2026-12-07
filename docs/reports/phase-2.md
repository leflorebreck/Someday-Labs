# Phase 2 — Edit Engine and Revisions

## 1. What changed

Commits: `0e95087` (idea engine core), plus this phase's bridge commit (below). No PR: there's no remote CI, so commits land on `main` locally.

- `src/idea/types.ts`: the `IdeaState`/`Part`/`Lock`/`RevisionRecord` schema from §2.1 (with `origin` reserved for remix, and `setBy` for owner locks). It also holds the 14-entry material library (PBR values plus one fixed prompt phrase each) and the setting library.
- `src/idea/templates.ts`: the six Appendix B templates (parts with stable ids and `parentId`s, mm bounds, variants with linked constraints, named groups) and `templateFor`.
- `src/idea/interpret.ts`: rule-based interpreter. Returns `{edits, readback, confidence}` plus `unsupported`/`alternate`, and is versioned `idea-rules-v1`.
- `src/idea/apply.ts`:
  - Atomic, validated apply: param edits clamp and say so; parent→child locks and field locks (`body.color`) are enforced; linked constraints are reported in the readback.
  - Immutable RevisionRecords with a content hash; reverts (one-step, numbered, or named like "the glossy one") are hash-exact.
  - Branch-from-revision and `fork_directions`. Locks hold across both.
  - Device-local reopen with a hash check on every revision.
- `src/idea/compile.ts`: `ideaToWorld` builds one world object per visible part with stable `idea-<part>` ids. Geometry is coarse boxes for now (Phase 3 replaces it). Variants control visibility, camera maps to shot, and the setting maps to the environment.
- `src/state/ideas.ts`: device-local IdeaDoc store with autosave.
- `src/state/engine.ts`:
  - Typed-edit routing runs first whenever the world holds an idea. Templates rank ahead of grounding and the catalog.
  - Rejected edits commit nothing.
  - The doc head follows the world pointer after undo or history moves.
  - `edit_applied`/`view_updated` timings are recorded.
- `src/shell/Workspace.tsx`: a readback chip with an Undo button.
- Tests and tooling:
  - `scripts/idea-tests.mts`: 60 phrase→edit tests plus one undo-walk regression test; part of `npm test`.
  - `scripts/acceptance.ts`: 12 idea-bridge checks.
  - `scripts/eval.mts`: identity, directions and out-of-scope suites now run on the idea engine, with a hard state-diff drift check and timing.
  - `scripts/identity-packet.mts`: generates the stranger-test packet.

## 2. The five tests

| Test | Score | Threshold | Status | Change since Phase 1 |
|---|---|---|---|---|
| Understanding | 0/30 (old interpret path) | 24/30 | FAIL | unchanged; this is Phase 3's gate |
| Speed: edit, 3D view | `edit_applied` p95 0.29 ms; `view_updated` (compile + buildScene) p95 0.65 ms; in-browser 3D update not timed | ≤100 ms p95 | PASS (headless) | was not_measurable |
| Speed: hero | not_measurable | 30 s p50 | — | Phase 4 |
| Identity: drift | **0 untargeted drift across 50 golden edits** | 0 | PASS | was not_measurable |
| Identity: proxy | 5/5 sequences keep their template and part ids | 4/5 | PASS (state proxy) | — |
| Identity: strangers | packet ready at `eval/packets/identity/2026-12-07-0e95087/` | 4/5 per sequence | pending founder | — |
| Realism | not_run | 70% | — | Phase 4 |

The 3D timing is headless (compile + scene build). The in-browser number lands with the telemetry hook in Phase 4.

## 3. Hard checks

All pass:
- Both lock rejections (seq-a portafilter; seq-c body color).
- All 3 reverts are hash-exact (seq-b `before:6`, seq-d "the glossy one" → `before:3`, seq-e `before:8`).
- 5/5 reopen hash-matches.
- oos-3/4/5: unsupported plus nearest for the milk fridge and the ice material; "size of a car" clamped with a readback.
- 3/3 directions: three distinct branches each, locked handle unchanged, correct lineage.

oos-1 and oos-2 are creation prompts and wait for Phase 3 template routing.

Eval: `68 pass · 30 fail · 4 not_measurable · 20 not_run`. All 30 failures are the Understanding baseline.

## 4. Top failures

1. **understanding (30)** — the golden prompts are still scored on the old interpret path. Phase 3.
2. **Coarse geometry** — all parts are boxes, so the objects aren't yet recognizable. Phase 3.
3. **Visible difference between directions** — state hashes differ, but the judge needs real renders.
4. **Some readbacks are terse** — e.g. "knob: round", "Red matte body".
5. **Espresso `groups: 2`** renders a single group-head pair.

## 5. Model calls

Zero on every lane. The interpreter is rule-based and the eval runs offline.

## 6. Decisions

- **Rule-based interpreter.** It's deterministic and doesn't need temperature 0. Its output already uses the JSON contract, so an LLM can propose edits later behind the same validation.
- **Ambiguous materials go to the template's primary part.** "make it walnut" applies to the first part (body or base) and offers "apply to every part" as the alternative.
- **The creation prompt seeds revision 1.** Words like "glossy red" or "no hopper" are in state from the first revision, so reverting to "the glossy one" works.
- **A rejected edit leaves no trace.** It creates no revision and no engine history commit (protects Identity).
- **Applying a value that's already set counts as correct.** It's scored a no-op, not a miss (3 golden edits target the default value).
- **Field locks stay narrow.** A `body.color` lock blocks color edits only; material edits to the body still go through.
- **Undo past a revert walks backward** instead of bouncing forward.

## 7. Questions for the founder

1. Please review the 10 tests I wrote, in `scripts/idea-tests.mts` under "10 validation phrases":
   - three clamp tests (`size of a car`; repeated `much narrower`; an edit at the bound is rejected)
   - two ambiguity tests (`make it walnut`, `bigger`)
   - three unsupported tests (milk fridge, ice, six slots)
   - a parent lock covering its child part
   - an atomic multi-edit rejection
2. The identity packet's `key.json` sits next to `index.html`. Move it before you share the folder.
3. Is the stranger test meaningful on box geometry, or should it run after Phase 3's real shapes? I recommend after Phase 3.

## 8. Next step

Phase 3: real geometry for the six templates (espresso machine first), with creation prompts routed through templates. Gate: 24/30 Understanding.

**STOP — awaiting approval.**
