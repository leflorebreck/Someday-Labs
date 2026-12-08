# Master Phase 3a — Product vertical: motorcycle template, param gestures, realism pass

## 1. What changed

**The `motorcycle` idea template** — first non-appliance vertical, proving the
template machinery generalizes past `small_appliance` (new `IdeaState.category`
value `vehicle`).

- `src/idea/types.ts` — `TemplateId += 'motorcycle'`; `MaterialId += 'aluminum' | 'carbon_fiber'`
  (full MATERIALS entries); new `Edit` variant `{ type:'set_param'; param; value }`.
- `src/idea/templates.ts` — `motorcycle` TemplateDef: parts
  frame / front_wheel / rear_wheel / front_fork / swingarm / seat / handlebar /
  headlight / battery_pack / motor / front_fender / rear_fender; params
  width/height/depth **plus** `wheelbase_mm` (1180–1750, init 1470),
  `wheel_diameter_mm` (430–690, init 560), `seat_height_mm` (700–940, init 810);
  variants `frame` spine/trellis/minimal, `wheels` disc/spoked, `seat` solo/two_up,
  `fenders` fitted/none. Shared `SCALE_PARAM` / `MOVE_PARAM` part→param tables
  (`scaleParamFor`, `moveParamFor`) — the scale handle, creation clauses, and the
  ground-slide all resolve through the same maps. `ACCENTS.motorcycle`,
  `TEMPLATE_WORDS` += motorcycle/motorbike/e-motorbike/bike.
- `src/idea/compile.ts` — `case 'motorcycle'` builder (~140 lines): wheel axles
  derived from `wheelbase_mm`, tire radius from `wheel_diameter_mm`, seat from
  `seat_height_mm`; each wheel = tire `ring` + rim/hub/spoke extras; fork pair +
  clamp, swingarm pair, frame style varies tube layout (trellis adds `frame-down`
  + 4 web tubes, minimal thins), lofted battery + seat (upturned tail kick),
  motor cylinder + belt disc, handlebar + riser, headlight + housing, fender arcs.
  Extras gated by `partVisible`.
- `src/idea/interpret.ts` — `MATERIAL_WORDS` += aluminum/carbon-fiber;
  `PARAM_WORDS` targets ("longer wheelbase" → `wheelbase_mm`, "lower seat" →
  `seat_height_mm`, "bigger wheels" → `wheel_diameter_mm`); `TEMPLATE_NOUN` +=
  motorcycle/motorbike/bike; `CREATION_VARIANTS` += trellis/spine/minimal frame,
  spoked/disc wheels, solo seat, two-up, "no fenders"; style words ("futuristic",
  "minimal") seed `state.style`. **Latent bug fixed**: `param in tmpl.params`
  (always false on an array) → `tmpl.params.some(p => p.id === param)`, so
  `CREATION_PARAMS` ("long"/"low") actually seeds.
- `src/idea/apply.ts` — `case 'set_param'`: validates the param exists + lock,
  clamps to declared min/max, mm readback with `clamped` flag; exported
  `applyEdits(doc, edits, sourceText)` — the same validated/atomic/recorded path
  as `sayIdea`, for pre-typed gesture commits.
- `src/domains/registry.ts` — `automotive_transport.precision.templates: ['motorcycle']`.
- `eval/golden/golden-set.v1.json` — +5 motorcycle prompts mot-1..mot-5 (35 total).

**Drag handles on idea parts → typed param commits** (`src/idea/gesture.ts`, new):

- `ideaDragEdits(idea, id, drag)` — scale handle → `set_param` on the part's
  owning param (wheel→`wheel_diameter_mm`, seat→`seat_height_mm`…); ground-slide
  → `set_param` only where a param owns the position (a wheel sliding along the
  ground IS a wheelbase edit — `MOVE_PARAM` sign-maps front/rear); every other
  move refuses with an honest label and commits nothing.
- `engine.gestureIdeaDrag(end)` / `engine.ideaDragLabel(...)` — released drags
  land through `applyEdits` + `landIdea` (same undo/commit/render path as
  speech); live drags read out the mm the release will commit, clamped to the
  template's declared bounds.
- `WorldObject.moveParam` (new canonical-ish field, `core/types.ts`) — the
  owning param is stamped on the object at compile time so `canMove` in
  `core/manipulate.ts` answers the boundary-clean way: data, not a core→idea
  import.
- Wired in **both** stages: `App.tsx` (`/legacy`) and `shell/Workspace.tsx`
  (`/play` — the route that actually serves ideas). Idea parts refuse
  rotate/duplicate; extra geometry (`idea-front_wheel-hub`) hoists to its base
  part at `beginDrag`.

**Realism pass** (targets the a3ed9b3 judge flags):

- `renderSceneSnapshot` now runs RenderPass → GTAOPass (radius .3, blend .85,
  matching the live view) → OutputPass — snapshots get the same AO the live
  stage has had.
- **Contact-shadow fix**: `nodeGroup` used to drop a dark disc at `box.min.y`
  under *every* unmounted node — param-derived parts (a frame tube drawn at
  0.28 m) dragged solid ellipses into mid-air. Discs now appear only when the
  node's lowest point actually reaches the floor (`worldMinY ≤ 0.1`) or the node
  `resting` on another (new `SceneNode.resting`, set by `applyStacking` on
  `placedOn` — a chair on a table keeps its surface disc).
- Appliance geometry upgrades per judge notes: espresso group-head/portafilter/
  handle rework; kettle gooseneck spout + lid; toaster dark slot insets
  (`slot-rim` extras) + lever + dial; blender square-jar variant; mixer speed
  lever + bowl-lift arm; grinder portafilter-holder fork arms + rest.

## 2. Tests

| Test | Result | Bar | Status |
|---|---|---|---|
| `npm run verify` (boundaries → smoke → acceptance → build → lint) | green | green | **pass** |
| `npm run eval:quick` | **152 pass · 0 fail** | ≥147/0 | **pass** |
| Judged understanding eval (`scripts/eval.mts --suite=understanding`) | **0/35 run — every judge candidate HTTP 402** | — | **NOT RUN (quota)** |
| Browser probe: create → 6 speech edits → trellis → real-pointer wheel drag | `set_param:wheelbase_mm` rev 2, wheels ±0.735 → ±0.875, honest refusal on non-param parts | — | pass |
| Node probes: seeding, edit grammar, gesture edits + labels | all land | — | pass |

Screenshots: `/tmp/p3a-01-created.png` … `/tmp/p3a-09-after-drag.png`.
Probe scripts: `scripts/probe/moto*.mts` (untracked).

## 3. Bugs found *during* verification (all fixed, all re-verified)

1. **`applyEdits` never assigned `s = r.state`** — gesture commits appended a
   revision carrying the readback ("Wheelbase 1470 → 1750") but the *unchanged*
   head state (hash-identical). Caught by a real-pointer drag: the doc recorded
   the edit, the bike didn't move. Fixed and re-verified end-to-end.
2. **`/play` route had no idea-drag wiring** — my gesture wiring only landed in
   `App.tsx` (`/legacy`); `shell/Workspace.tsx` has its own pointer pipeline and
   would have committed idea drags as raw `move-entity` offsets (a lie the next
   compile erases). Wired `onPointerMove` live mm readout + `onPointerUp` →
   `gestureIdeaDrag`.
3. **Floating contact-shadow discs** (above) — visible as a wheelbase-wide dark
   ellipse floating at axle height under the trellis build.
4. **core→idea boundary violation** — `canMove` imported template tables; replaced
   with `moveParam` stamped on the WorldObject at compile.
5. **Acceptance regex** — `/idea-slot/` counted the new `slot-rim` insets;
   tightened to `^idea-slot(-\d+)?$` (the check's intent is "4 slot openings").
6. **Drag preview label unclamped** — `ideaDragLabel` could read "1470 → 2230 mm"
   mid-drag then commit 1750; preview now clamps to the declared bounds.

## 4. Top failures / honest caveats

1. **The judge never ran.** Every judge candidate returned HTTP 402
   (`gemini-3.1-pro-preview`, `gemini-pro-latest`, `gemini-3.5-flash`,
   `gemini-2.5-flash`, `gemini-flash-latest`). The a3ed9b3 appliance flags the
   geometry pass targeted cannot be re-measured — those fixes are verified only
   by construction + screenshots.
2. **Transient preview lies**: during a wheel slide or scale pull, the dragged
   mesh visually detaches/rescales until release — the commit is honest (typed
   param + clamp), the preview is a momentary fib by design.
3. The moto probe needed system Chrome + `--enable-unsafe-swiftshader`;
   Playwright's own chromium isn't installed on this machine.
4. `eval/results/c7ee38a.json` + `eval/reports/2026-12-08-c7ee38a.md` are the
   eval artifacts; `scripts/probe/` is untracked tooling. **Nothing committed.**

## 5. Model calls

EVAL: ~8 judge-candidate probes + 35 prompt attempts, all HTTP 402.
RESOLVE: 0. PROPOSE: 0.

## 6. Decisions

- `moveParam` lives on the canonical object (stamped at compile) rather than
  `core` asking `idea` — the layer rule stays clean and the answer is data.
- Ground-slides commit only where a param owns position; all other moves refuse
  with a reason ("position is parametric — drag the scale handle, or say 'longer
  wheelbase'") and commit nothing.
- The contact disc means "grounds where it meets a surface": floor only when the
  geometry reaches it, surface when `placedOn` put it there — never mid-air.
- Refusals are labels on a real drag attempt, not silent pointer dead-zones —
  the hand learns the affordance it actually has.

## 7. Questions for the founder

1. Re-run the judged suite when the eval key has quota? The appliance-realism
   claims are unjudged until then.
2. Worth an `IMAGINE_EVAL_KEY` so eval runs don't share the dev key's quota?
3. Commit? I've left everything uncommitted per instruction — `git status` shows
   15 modified files + `src/idea/gesture.ts` + probe scripts.

## 8. Next step

Master Phase 3b — the second product vertical (the directive's pick), or
re-judged understanding + realism scores once quota returns.
