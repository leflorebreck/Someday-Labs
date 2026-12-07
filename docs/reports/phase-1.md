# Phase 1 — Eval Harness and Baseline

No product changes except instrumentation + one interpreter crash fix the
baseline itself exposed.

## 1. What changed

- `eval/golden/golden-set.v1.json` — Appendix A saved verbatim (30 prompts,
  5 sequences, 5 out-of-scope, 3 directions, 20 realism). Founder-owned.
- `scripts/eval.mts` — headless harness on the pure path
  (`interpret` + `applyIntents` on `emptyWorld`, same as `acceptance.ts`).
  Suites: understanding, identity, directions, out_of_scope, realism, speed
  + hard checks. `--quick` runs hard checks only; `--suite=` scopes.
- `npm run eval`, `npm run eval:quick` — wired. Pre-push hook at
  `.githooks/pre-push` (installed via `core.hooksPath`; no CI exists).
- `eval/calibration/` — `packet.html` placeholder + `labels.json` owner file.
  Judge is uncalibrated → all judge scores would report raw anyway.
- `eval/results/<commit>.json` + `eval/reports/<date>-<commit>.md` — written
  every run.
- `src/core/interpreter.ts:716` — **bug fix**: "no hopper" / "no X" phrases
  crashed (`rm[1]` was the optional `(more )?` capture group, undefined).
  Split into two captures. This would have crashed any utterance starting
  "no …" — found by the harness, exactly the kind of thing Phase 1 exists for.

## 2. The five tests — baseline scores

| Test | Score | Threshold | Status |
|---|---|---|---|
| Understanding | **0/30** recognizable on parsed-state rule | 24/30 | FAIL |
| Speed | not_measurable (no timing events exist) | 100ms p95 / 30s p50 | not_measurable |
| Identity | not_measurable (no typed edits → targets unscopeable) + **lock_ignored** | 0 drift, 4/5 sequences | FAIL |
| Realism | not_run (no hero renders — needs browser render path) | 70% | not_run |
| Return | n/a (week 4) | — | — |

Understanding detail: all 30 prompts produce *something* (intents fire —
`add-object`, `add-component`, `use-material`) but zero produce the required
part structure. Templates don't exist, so "a compact single-group espresso
machine with a pressure gauge" lands as one untyped object at best.
`esp-5`/`toa-4`/`mix-1`/`mix-3`/`gri-1` produce 0–1 objects or get
misrouted entirely (`set-weather`, `restyle`).

Directions: 3/3 pass at the intent level — `alternate` exists and fires.
(The real 3-branch fan-out lives in the engine, not the pure path —
partial credit, marked in details.)

## 3. Hard checks

| Check | Status |
|---|---|
| Lock enforcement | **FAIL** — `lock_ignored`: seq-a's "keep the portafilter as it is" → no intents; the follow-up "make the portafilter black" applied `set-color` freely |
| Revert hash-match | not_measurable (no revision records) |
| Reopen hash-match | not_measurable (no IdeaState) |
| Timings (4 events) | not_measurable (nothing emits them) |
| Untargeted drift (50 golden edits) | not_measurable (no typed targets to scope the diff) |

## 4. Top-5 failures (frequency × severity)

1. **wrong_target — 19.** Most common shape: a part-addressed phrase
   ("brushed steel portafilter handle", "walnut base") is interpreted as
   `imagine`/`add-object`/`add-component` — a *new* thing, not an edit of
   the named part. Also whole-prompt misses that land on unrelated intents
   (`set-weather`, `restyle`).
2. **not_applied — 16.** Valid edits emit zero intents: "a bit taller",
   "a bit narrower", "use round knobs", "keep the portafilter as it is",
   "in a bright modern kitchen". These are the edit-grammar gaps.
3. **lock_ignored — 1.** See hard checks.
4. **revert_wrong — latent.** "undo" emits `undo` (engine-level, works)
   but "go back to the glossy one" resolves to nothing — no named-revision
   revert.
5. **drift / regenerated — not_measurable** by design (no typed edits),
   but the data hints at it: `idsKept` shows objects being recreated
   (`seq-c` "matte red body" → `imagine,add-object` with `idsKept=0/0` —
   the object was *replaced*, not edited). Expect `regenerated` to surface
   as a real class once targets exist.

## 5. Model calls

Zero — the baseline runs fully offline on the pure interpret path.
`RESOLVE`/`PROPOSE`/`EVAL`: 0 calls each. No quota stops. (Judge needs
renders; realism needs the render layer. Both deferred, marked.)

## 6. Decisions

- **Baseline scored on parsed state, not renders** — the spec's week-1
  rule: "before the view exists, score on the parsed template and parts."
  That is exactly what this measures.
- **not_measurable = baseline failure**, per spec §1.3 — counted in the
  taxonomy where classifiable.
- **Directions partial credit** — intent exists but the branch fan-out is
  engine-side; marked in detail, not hidden.
- **Regression gate deferred to first re-run** — nothing to compare
  against yet; the plumbing compares `<commit>.json` files once a prior
  run exists.

## 7. Questions for the founder

1. `eval:quick` currently always exits 0 — a baseline-anchored
   pass/fail policy (e.g., "no new hard-check failures") lands with the
   first comparison run in Phase 2. OK for the hook to be advisory until
   then?
2. Calibration: once renders exist, the 20-item packet mixes 10 golden
   renders + 10 real photos — do you want to source the real photos
   (`eval/realism/real/` dir is ready) or should I pull licensed product
   shots through the existing image-acquisition path?

## 8. Next step

**Phase 2 — Edit engine and revisions.** The taxonomy says where to start:
`wrong_target` (19) means part-addressed utterances must resolve to typed
edits on named parts — which requires the IdeaState part ids to exist.
Build order per script: IdeaState + RevisionRecord → interpreter typed
output → validation/clamp/locks/unsupported → readback + Undo → instant
path. The interpreter crash fix shows the harness earns its keep already.

**STOP — awaiting approval to begin Phase 2.**
