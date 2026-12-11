# Spaces — Phase 8 (S8: Verification)

**Date:** 2026-12-10 · **Scope:** `scripts/spaces-s8.mts` (new, DOM-free gate — the full benchmark + every measurable bar), `scripts/spaces-s8-shots.mts` (new, Playwright — the 30×4 screenshot grid + in-browser speed measurements), `eval/spaces/s8.json` + `eval/spaces/s8-shots.json`, `docs/screens/spaces-s8/`. **No `src/` changes by this phase. Nothing committed.**

⚠ **Tree moved mid-run.** While this verification was executing, an uncommitted working-tree change landed in `src/state/engine.ts` (authored outside this run): `applyDirection` was exported and gained `if (w.generation) w.generation.seed = (w.generation.seed ^ hashString(name)) >>> 0`, and the world-directions section of `scripts/spaces-s8.mts` was rewritten to exercise it. This report records **both** states: the failure as found at HEAD, and the current-tree result. Everything below marks which tree it was measured on.

## 1. What ran

- **Every phase gate re-run at HEAD:** `spaces-s1` … `spaces-s7` + `spaces-identity` — all green, zero failures (55+52+… checks; exact counts live in `eval/spaces/*.json`).
- **The full 30-prompt benchmark through the real path** (`interpret → applyIntents`, same as `say()`): `scripts/spaces-s8.mts` — 85 checks covering lane routing, determinism, distinctness, plausibility, four-directions on both lanes, engine-side speed, and walk colliders/spawns.
- **The screenshot grid:** `scripts/spaces-s8-shots.mts` — 120 individual captures (30 results × 4 directions) into `docs/screens/spaces-s8/` + 5 contact grids. Space prompts render their four real `spaceDirections()` re-reads through `renderSceneSnapshot`. World prompts render four seed re-draws (1/7/13/19) through the live engine + streamer at the s6/s7 aerial vantage — which, under the current tree's fix, is exactly what the four `alternate` branches now produce (a direction-hashed seed on the same spec).
- **In-browser speed measurement:** first-tile time, live rAF fps, tiles, drawMs per world seed; snapshot renderMs per space direction (SwiftShader, 880×550 + GTAO).

## 2. The grid

`docs/screens/spaces-s8/` — 120 shots + grids:

- `grid-all.png` — the whole benchmark, 30 rows × 4 direction columns.
- `grid-single-room.png` (prompts 1–10), `grid-vibe-only.png` (11–15), `grid-multi-room.png` (16–23), `grid-worlds.png` (24–30).
- Individual files: `NN-<slug>-d{0..3}.jpg` (spaces — Warm and low / Bright and open / Dark and dense / Pared back) and `NN-<slug>-d{0..3}-seed{1,7,13,19}.png` (worlds — seed re-draws).

Cell labels carry the direction name; row labels carry the prompt. One capture (#27 seed 1) showed a stale studio frame on the first pass — retaken, see **I3**.

## 3. Results against the bars

Gate: `npx tsx scripts/spaces-s8.mts` → `eval/spaces/s8.json` — **85 checks, 0 failures on the current tree** (8 failures at HEAD before the mid-run engine change; see I1).

| §10 bar | Method | Result |
|---|---|---|
| **1 · Distinctness** | Per-prompt spec signature (shell + furnishing layout + DNA) via `canonicalJSON`; legacy-room detector (`scene.room` 6×3.2, no openings) | **PASS** — 23/23 distinct space signatures, 7/7 distinct world specs, 0 legacy-room results |
| **2 · Prompt fidelity** (human) | First direction matches the ask 8/10; all four together 10/10 | Automated stand-in: every prompt lands its intended lane + correct category artifacts. Human panel still owed — the grid is the reviewable artifact |
| **3 · Vibe match** (human) | 4/5 pick the right vibe, 8/10 prompts | Automated stand-in green since S2 (DNA axes move correctly). Human panel still owed |
| **4 · Directions differ** | `spaceDirections` per prompt: 4 distinct signature/DNA/layout triples, 0 plausibility problems each; worlds: the real `applyDirection` path, four branch world-keys must differ | **PASS (spaces, 23/23)** · **worlds: FAIL at HEAD → distinct keys on current tree, spec-identical — see I1** |
| **5 · Plausibility** | `spaceProblems(spec)` on every built spec (door ≥0.8 m, walkway ≥0.9 m, no interpenetration, windows exterior-only, reachability) | **PASS** — 0 problems on all 23 built/approximated specs |
| **6 · Edit drift** | `spaces-identity.mts`: 5 rooms × 10 mixed edits through the real utterance path; canonical JSON minus the spec must be byte-identical after every edit | **PASS** — zero untargeted drift across 50 edits; save/restore round-trips byte-exact |
| **7 · Realism** (human) | 70% of interior frames read as plausible photographs | Not auto-scored — `grid-*.png` is the reviewable artifact; SwiftShader captures understate real-GPU output |
| **8 · Speed** | say() = interpret+applyIntents+solve wall-time (node); snapshot renderMs in Chrome/SwiftShader; world spec + first-tile + fps in the live app | **PASS** — see table below |
| **9 · Walk** | Per built space: spawn inside shell + clears every furnishing solid; 3 s forward through real `stepAvatar` colliders, any step crossing a collider segment = a clip. Per world: `entrySpotFor` dry+walkable; settlement wall colliders counted | **PASS** — 23/23 spaces spawn clean, **0 collider crossings in 4,140 stepped frames**; 7/7 world entries dry (35–280 m); villages carry 66–126 building wall segs |

**Speed numbers** (`eval/spaces/s8.json` + `s8-shots.json`; node for engine path, headless Chrome + SwiftShader for render/live):

| Metric | Target | Measured |
|---|---|---|
| Single room, interpret+build | ≤ 10 s p50 (first visible) | **1.3 ms p50** engine + **67 ms p50** offscreen render |
| Multi-room building | ≤ 20 s p50 | **1.5 ms p50** engine + **~67 ms p50** render; worst cell 18.0 s (#23 "Dark and dense", SwiftShader+GTAO — see I4) |
| World spec | — | **~1 ms p50** (110–210 ms in-app incl. `type()`) |
| World first view | ≤ 15 s, then streaming | **0.63–1.33 s** to first tile across 28 sessions |
| Parametric edit | ≤ 1 s | **1.9–8.8 ms** (5 edit kinds on #16) |
| Direct manipulation | ≤ 100 ms p95 | DM commits are the same `applyIntents` pass — measured ≤ 8.8 ms p95 engine-side |
| Live world fps | 60 High / 30 Medium | **36–48 fps** mean 42 (SwiftShader floor — real GPUs carry the headroom; s7 pinned-tier sweep: q0 60 / q1 53 / q2 50) |

## 4. Issues — one entry per failure, with proposed fixes

Verification only: **no fixes were made in this phase.** I1 was found at HEAD and a minimal fix appeared in the working tree mid-run (not authored here); it is reported as found → current-state.

### I1 — "Give me four directions" on a generated world produced four identical worlds — found at HEAD; partially addressed in tree

- **Prompts:** 24–30 (all world-lane asks).
- **Expected (§4):** four directions differing in layout, spec/DNA *and* seed.
- **Actual at HEAD:** `interpret('give me four directions')` → `alternate ×4`; `runControl` clones the world, randomizes `w.seed` and calls `applyDirection`, which only re-reads `w.space.draft`. `w.seed` does not feed `generation.seed` — the branch worlds were **byte-identical** (`canonicalJSON({spec, generation.seed})` equal on all four). Verified twice: the gate (8 failing checks) and an isolated probe. The only working lever was re-typing the same ask on a new seed (4/4 distinct).
- **Current tree (uncommitted, not this phase):** `applyDirection` now does `generation.seed ^= hashString(name)` — the gate re-ran green; the four branches are four distinct world draws.
- **Residual gap:** all four directions share the **same spec** — same biome, relief, water, settlement count, time. The directions differ only in the seeded draw, not in a re-read of the ask (the space lane's `redirectSpace` re-validates DNA under a lens).
- **Proposed fix (full):** mirror the space lane — store the WorldSpec draft (or source text) on `generation`, add `redirectWorld(spec, lensName, seed)` + `WORLD_DIRECTION_NAMES`/lenses that bias spec fields the draft already carries (relief/roughness, vegetation density, settlement size/count, water, time-of-day) before re-seeding. File: `src/world/worldmodel.ts` / `src/core/world.ts`, pattern: `spaceDirections`/`redirectSpace` in `src/core/spaceSpec.ts:1759`. The seed-XOR stopgap can ride inside it.

### I2 — `engine.materializing` held ≥ 30 s on prompt 29 with image providers down

- **Prompt:** 29 "A future city with gardens on every roof." (4/4 seeds, reproducible).
- **Expected:** world prompts never wait on the image channel — the world renders procedurally.
- **Actual:** first tile lands ~0.7 s, but `engine.materializing` stayed true ≥ 30 s (the harness's `waitForFunction('!materializing')` timed out on all four seeds). The flag clears on final-frame land or job failure — under mocked 503s the image job's retry/failover path held it. Only #29 reproduced; other worlds cleared within ~1 s.
- **Impact:** the world itself renders fine (procedural), but anything gated on `materializing` (UI overlays, QA harnesses) stalls half a minute.
- **Proposed fix:** skip the image-channel render entirely when `working.generation?.spec` is the landed result (worlds are never image-provider content), or bound `materializing` to the sketch frame for world results. Where: `src/state/engine.ts` render dispatch near `renderPreview`/job scheduling.

### I3 — Shot-harness flake: one capture drew a stale SpatialView frame over a live WorldView

- **Shot:** `27-a-coastal-town-on-cliffs-d0-seed1.png` (first pass).
- **Actual:** the screenshot showed the studio cyclorama with furniture while `view().stats()` already reported a live `WorldView` (57 tiles, 29 fps) — i.e., the canvas presented a stale/other-view frame at capture time. Not reproducible on retake; the other 27 world sessions captured correctly.
- **Proposed fix:** shots should verify a view-drawn frame before capture (e.g., probe `canvas.toDataURL()` for non-studio content, or a `view.ready`/`frameSeq` counter on the view). Separately worth investigating app-side: whether the SpatialView can briefly remount over a generated world (`Workspace.tsx:191` — `want = generation && !space?.shell ? 'world' : 'spatial'` re-evaluates per snap) or whether a mid-run reload restored an older snap.

### I4 — Snapshot-render tail on the heaviest multi-room spec

- **Shot:** #23 (10-room ski lodge) — "Dark and dense" **18.0 s**, "Bright and open" **11.2 s** at 880×550 + 16-sample GTAO on SwiftShader; #20 "Warm and low" 2.8 s, #18 "Bright and open" 3.3 s. p50 across all 92 space renders is 67 ms.
- **Expected:** multi-room ≤ 20 s p50 (met) — but the p95/worst tail is an order above typical.
- **Proposed fix:** none required for the bar; if the tail matters, render the first frame at reduced GTAO samples and refine — or the furnishing solve's heaviest programs (#23: 149 colliders, 21×9.5 m shell) could get a coarser first pass. Re-measure on a real GPU before treating as a defect (SwiftShader is the floor).

### I5 — Watch item: vibe-only rows may under-diverge for a human rater

- **Prompts:** 11–15. Signatures, DNA and layouts are all distinct per the gate, but several grid rows read as "same sofa/bench/lamp, different warmth" — because a vibe-only ask builds a lounge-scale room whose furnishings genuinely overlap.
- **Risk:** the human-rated "4 of 5 describe four different places" bar (§10.4) could still fail even though the automated check passes.
- **Proposed fix:** if the founder's panel confirms, give vibe-only drafts a per-direction program nudge (different room-type guess or zone emphasis per lens) rather than palette+density alone. Hold until the human rating — the spec-level machinery already diverges correctly.

## 5. Deviations and method notes

- **World grid cells are seed re-draws, not direction-lens renders.** The world lane has no `spaceDirections` equivalent; the four cells show seeds 1/7/13/19 — the same shape the fixed `alternate` produces (spec + direction-hashed seed). Honest label in each cell.
- **All browser measurements are SwiftShader** (headless Chrome, software GL) — the documented floor; §10's "real devices" bar is the founder's hardware run.
- **`s8-shots.json` `firstViewMs` for #29** was corrected to the dedicated probe value (~0.7 s); the first run's ~30 s readings measured the `materializing` wait, not first tile (see I2).
- **No benchmark prompt exercises the object lane** — lane coverage for objects is a probe ("a chrome espresso machine" → object/scene subject, no space, no world: routed correctly). Space/world coverage is the full 30.
- **85 checks on current tree / 93 executed total across runs** — the 8 HEAD failures are preserved in this report, not in the final JSON.

## 6. Open risks and costs

- **The concurrent working-tree change is unverified beyond this gate.** `generation.seed ^= hash(direction)` makes branches distinct but spec-identical (I1 residual); it is uncommitted and not mine to sign off — treat it as a candidate fix, not an accepted one.
- **Human-rated bars remain unrated** (prompt fidelity, vibe match, directions-differ, realism). The grid + all automated stand-ins are ready for the founder's panel.
- **fps under SwiftShader is the documented floor** — the 60 fps High bar needs the real-device run.
- **No paid services touched** — every run mocked provider endpoints 503; zero quota consumed.
- **Process note:** the working tree changed under this verification (engine.ts + qa-product.mts modified, screenshots regenerated by another process). S8's numbers were re-confirmed after the change; nothing was committed.

## 7. Next

S8 is the final phase. The directive's remaining obligations: the founder's human-rated panel over `docs/screens/spaces-s8/grid-*.png`, a real-device pass on the speed/walk bars, and a decision on the I1 residual (world direction lenses vs the seed-only fix currently in the tree).
