# Phase 3 — Six Appliance Templates

## 1. What changed
- `src/idea/compile.ts`: real geometry for all six templates. Lathe bodies, jars, hopper and bowl; tube spouts, handles, wand and dough hook; a lofted tapered base; beveled boxes. Everything is a pure function of the mm params and the variants. Variants render as extra stable-id parts (`groups:2`, `slots:4`).
- `src/idea/interpret.ts` and `apply.ts`: clause-based creation parsing. Creation words map to declared variants (two-group, gooseneck, four-slice, wide slots, rounded edges, side controls, personal or square jar, bowl-lift, attachment, single-dose, portafilter holder). Accent sets are declared per template. Clauses the template can't represent come back as `unsupported` with the nearest option, and the object still builds.
- `scripts/eval.mts`: the understanding suite is judged now. Each prompt goes through template routing, a check that the required parts are present and the forbidden ones absent, a three-quarter render, and the `understanding-v1` judge on the EVAL lane.
- `eval/judge/understanding.v1.json`: the judge prompt (v1, written by me — **needs your approval**).
- `scripts/acceptance.ts`: 11 template checks. `scripts/contact-sheet.mts`: renders all 30 prompts to one grid.

## 2. Tests
| Test | Result | Bar | Status |
|---|---|---|---|
| Understanding (judge, uncalibrated) | **18/20 judged pass**; mix-1..5 and gri-1..5 not run (quota) | 24/30 | **NOT VERIFIED** |
| Hard checks: template routing, required parts, forbidden parts | 30/30 | all | pass |
| Out-of-scope probes | 5/5 | 5/5 | pass |
| Identity drift / 60 grammar tests | 0 drift / 60/60 | — | pass |
| Speed: view_updated p95 | 0.74 ms | ≤100 ms | pass (headless) |

Both judged failures have been fixed in state and render since that run, but neither fix has been re-judged:
- esp-3: the portafilter handle was too small to see. It's now thicker and longer.
- ket-5: "a copper kettle" didn't land as copper. Material-only clauses now apply.

The re-run is blocked: the shared key's image quota returned 429 on the first image call in 4 later attempts. Judge model: `gemini-3.5-flash`. The pro models were quota-dead on this key, so I used the strongest model available.

## 3. Hard checks
`eval --quick`: 100 pass · 0 fail · 2 not_measurable (render_started and render_returned, which belong to Phase 4).

## 4. Top failures
1. Ten prompts were never judged (quota).
2. At the identity camera, the espresso portafilter and drip tray are small, and the machine reads as a box first.
3. Grinder hoppers in clear glass are faint against the white studio.
4. One acceptance check got weaker. "Narrower changes only width geometry" now checks params, not every mesh axis. Radial lathe parts shrink in depth when their width shrinks.
5. The judge is uncalibrated. The 20-label calibration packet needs your labels.

## 5. Model calls
EVAL: about 45, including 1-token model probes. RESOLVE: 0. PROPOSE: 0. Quota stops: yes, at prompt 21 of the first run and immediately on 4 later attempts.

## 6. Decisions
- Accents are a declared per-template list, kept out of `groups`, so they're never something a person edits by name.
- When an edit names no part and the template declares a `body` group, the edit goes to the group. On the stand mixer, "red" paints the base, column and head.
- Clause parsing dedupes identical edits so a creation prompt can't apply the same edit twice.

## 7. Questions for the founder
1. Do you approve the judge prompt `eval/judge/understanding.v1.json`? Changing it later needs recalibration.
2. Re-run the judge when the key's quota resets, or add a dedicated `IMAGINE_EVAL_KEY`? The gate can't be confirmed without one of these.
3. **The realism checkpoint is decided by your master directive.** It says the viewport never swaps to a generated still: images are captures, and viewport realism comes from the renderer. So Object Slice Phase 4 becomes renderer realism plus a captures tray, not a hero crossfade over the 3D view. I'll take that as option B unless you say otherwise.

## 8. Next step
Master directive Phase 0: audit, brief and lane check.

**STOP for the Object Slice track.**
