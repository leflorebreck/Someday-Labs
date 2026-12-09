# Master Phase 6 — Mechanisms, motion modes, and the honesty registry

Gate (directive §13): **Scenario 3** — "Create a mechanical system
that converts rotational motion into linear movement" lands a
parametric Scotch-yoke assembly through plan → validate → assemble,
runs a recorded kinematic simulation on the shared playback clock,
and animates the machine's own entities — wheel spins, pin orbits,
slider translates — while `stateHash` stays byte-identical. Every
recorded result, model or no-model, carries the five fields (inputs ·
assumptions · outputs · uncertainty · limitations) plus a visible
exploration label. Proven by `scripts/phase6-tests.mts` (**120
checks, 0 failures** in node) and `scripts/mechanism-check.mts` (the
full browser journey, pixel-proven motion) inside a green
`npm run verify` + `eval:quick` (**152 pass, 0 fail**).

## 1. What changed

### The mechanism domain

- **`src/construct/mechanismAssembly.ts`** (new) —
  `mechanismDims(p)` resolves stroke → crank radius → every plate,
  post, rail and slot from two canonical params (`stroke`, `rpm` — a
  local `Params` alias keeps construct out of the sim layer, ADR
  0004); `mechanismObjects(p)` emits the 16-entity assembly (base,
  pedestal, guide posts, rails, wheel, shaft, crank web+pin, yoke
  cheeks+caps, rod, output block); `MECH_NAMES` /
  `MECH_SPIN|ORBIT|SLIDE` name the kinematic sets;
  `syncMechanismAssembly` re-syncs geometry when params change —
  same contract as the chair/rocket assemblies.
- **`src/construct/domains.ts`** — `mechanismDomain` registered:
  trigger phrases over rotary-to-linear subjects, the `scotch-yoke`
  plan template (17 parts, validated — **gotcha:** the plan
  validator's `CONVERT` table has no `rpm`, so the plan param speaks
  a known unit and the rpm value rides the default).
- **`src/sim/mechanism.ts`** (new) — `simulateMechanism`: closed-form
  Scotch-yoke kinematics — θ=ωt, x=r·cosθ, v=−rω·sinθ, a=−rω²·cosθ —
  ~121 samples over two revolutions; trajectory carries `sx/sv/sa`
  (slider displacement/velocity/acceleration) + `deg` (unwrapped
  crank angle); located `dead-center`/`mid-stroke` events; metrics
  `stroke, crankRadius, rpm, omega, period, vMax, aMax, cycles,
  outcome:'running'`; three warnings that are the honest
  limitations (ideal kinematics / no forces / zero-clearance slot).
- **`src/sim/run.ts`** — `mechanismModel` FeasModel (vars
  stroke/rpm/crankRadius — inputs labeled, sensitivity rides the same
  ±10% path), registered in `MODELS`, `MODEL_PARTS`, `isMotionModel`,
  `PARAM_ALIAS` (stroke|rpm|crank radius|speed). **runScenario now
  enforces the registry contract on every result** — the no-model
  path and the success path both backfill inputs/assumptions/
  outputs/uncertainty/limitations+fidelity, so a `Simulation` record
  without the five fields + an exploration label cannot exist.
- **`src/sim/compare.ts`** — mechanism metric labels in
  `METRIC_LABELS`, so run-over-run deltas read stroke/radius/speed
  instead of falling back to raw keys.

### Motion modes — `MotionSpec` on the entity

- **`src/core/types.ts`** — `WorldObject.motion?: MotionSpec`
  (`{kind:'spin'|'oscillate'|'bob'|'orbit'; rate; axis; amp; label}` —
  canonical, hashed, persisted); `Simulation.trajectory` gained
  `sx/sv/sa`; the 63rd intent `{type:'set-motion'; id; motion|null}`.
- **`src/core/interpreter.ts`** — authored-motion verbs ("spin the
  wheel slowly" → rate 0.6 rad/s, "at 30 rpm" → exact rate, rock/
  bob/orbit kinds), stop phrasings ("stop the wheel spinning", bare
  "stop the wheel"/"freeze it" — binds only when the entity actually
  carries motion, so plain stop-talk falls through); run words
  ("watch it run / see it move / turn it on") fire `sim-run` on
  motion-capable models.
- **`src/core/world.ts`** — `set-motion` reducer writes/clears the
  spec; the mechanism sync block wires the domain into the
  applyIntents path (plan → validate → assemble, `simParams` owned,
  param edits re-sync + auto-rerun).
- **`src/space/render.ts`** — a third transform owner: the
  wall-clock motion branch animates `spin/oscillate/bob/orbit` from
  `baseRotZ`/`basePos` without a world write; a recorded run's pose
  (`inPose`) still wins; `userData.mot` restores at-rest transforms
  when motion clears.

### Kinematic playback — the recorded run drives the machine

- **`src/motion/mechanismPose.ts`** (new) — `MechanismPose` (`kin`
  map): wheel/shaft/web get `rz = θ`, the pin gets the orbital delta,
  yoke/rod/output get the slider translation — pure read over
  basePos, never persisted, never hashed.
- **`src/motion/pose.ts`** — `poseFor` dispatches `mechanism` runs to
  the kinematic mapper; `src/space/render.ts` applies `kin` poses
  (position = base + delta, spin = baseRotZ + θ) last so they win
  over tweens; ghost compare supports `kin` ids.
- **`src/App.tsx`** — mechanism metrics block (stroke / crank radius
  / rpm / peak slider speed / peak accel / period), the vertical
  stroke track with the slider-position readout, `SERIES` entries
  `sx/sv/sa`, `sim.warnings` inside "model inputs & limits".
- **`src/space/strategy.ts`** — `isMechanismAssembly` keeps mechanism
  subjects on the spatial channel.

## 2. Bars and scenarios

**`scripts/phase6-tests.mts` (120/120, node):**
scenario 3 → 16-entity assembly on the spatial channel, plan
validated clean; kinematics — stroke=2r, vMax=rω, aMax=rω², dead
centers located, `deg` unwrapped; **the gate** — `stateHash`,
`stateVersion` and `designSignature` byte-identical across pose
samples at recorded + interpolated times and a full playback session
(play/pause/seek/event-seek/speed); experiment loop — "increase the
stroke by 50%" → canonical `simParams.stroke=0.21`, auto-rerun at the
new geometry, first record stale, run-over-run deltas labeled;
motion modes — computed run + authored spec + honest clear; registry
audit — mechanism, chair and the **no-model** path all carry the five
fields + label.

**`scripts/mechanism-check.mts` (browser):**
prompt → assembly visible; "watch it run" → metrics read 140 mm /
60 rpm / 0.44 m/s; play → clock advances, **canvas pixel-diff proves
the pose repaints** (99.3% frame difference at half-rev — slider at
−70 mm); dead-center event seek lands on a solver sample;
+50% stroke → second run chip, first marked stale, metrics 210 mm;
"spin the wheel slowly" → `WorldObject.motion` set, canvas repaints
on the wall clock after Settle releases the pose; "stop the wheel" →
cleared; reload → assembly + runs persist. Providers mocked 503
throughout, zero page errors.

## 3. Screenshots

`docs/screens/phase6/` — real renderer, real poses:

- `assembly.png` — the Scotch yoke at rest: bed plate, posts, rails,
  wheel+crank behind the yoke frame, rod to the output block
- `mid-run.png` — sim panel live: sine charts for slider velocity/
  acceleration, stroke track at t+1.2s, dead-center seek buttons
- `pose-halfrev.png` — the pose at θ=180°: pin at bottom dead
  center, slider pulled to −70 mm
- `two-runs.png` — run strip after the stroke edit: Run 02 current,
  Run 01 flagged stale

## 4. Top failures, ranked

1. **Plan validator rejected `rpm`** — `CONVERT` has no such unit;
   the domain plan was refused on first construction. Fixed by
   expressing the plan param in a known unit; the rpm value reaches
   `simParams` through the model's own defaults.
2. **Boundary violations** — `construct→sim` (Params) and
   `sim→motion` (SimEvent) type-only imports; both replaced by local
   structural aliases — the direction of travel is removing
   grandfathered edges, not adding them.
3. **`compareSims` ignored mechanism metrics** — its delta loop only
   walked `METRIC_LABELS`; mechanism keys added so the experiment
   diff names stroke/radius/speed honestly.
4. **Bare "stop the wheel" didn't clear motion** — the stop pattern
   demanded a `-ing` suffix; extended with a bare-stop rule that
   binds only when the entity carries motion.
5. **Authored spin invisible while a run is viewed** — by design the
   recorded pose owns transforms; the browser probe must Settle
   first. Documented behavior, not a bug — a playback pose is proof,
   an ambient spin is presentation.
6. **"by 50 percent" ≠ "by 50%"** — the existing parse reads `%` as
   scale (0.14→0.21 ✓) but the word "percent" as a fraction
   (set 0.5) — pre-existing `parseAssumption` quirk shared by every
   model; left as-is, noted for the directive.

## 5. Model calls per lane

Zero — the kinematics are closed-form, the domain is deterministic
rules, the probes stub providers to 503.

## 6. Decisions made, and why

- **Closed-form, not an integrator.** A Scotch yoke *is* its formula;
   sampling the analytic solution is more honest than pretending a
   numerical solver "discovered" sine motion. The warnings name what
   the model omits — torque, clearance, friction.
- **Two canonical params own everything.** `stroke` + `rpm` resolve
   every plate and slot in `mechanismDims`; param edits re-sync the
   assembly (the wheel visibly shrinks when stroke halves) — geometry
   follows the design, not a second shadow state.
- **`stateHash` gates on canonical state only.** Pose, playback and
   ghost overlays are reads; the gate asserts byte-identical hash +
   version + signature across the whole session — the same bar the
   rocket/chair/marble runs already hold.
- **Recorded pose outranks authored motion.** While a run is viewed,
   `kin`/`spin`/`ball` poses own transforms; the wall-clock branch
   only animates entities not in the pose. Settle returns them.
- **The registry enforces, models don't opt in.** `runScenario`
   backfills the five fields on every recorded result including the
   no-model path — an honest ledger can't depend on each solver
   remembering to say its limits.

## 7. Questions for the founder

- **"percent" vs "%"** in stated edits (50% scales, "50 percent"
   sets 0.5) — unify under the scale reading, or is fraction-as-set
   ever the right intent?
- Should a `set-motion` spec appear in the sim panel (a small chip on
   the entity row, like the stale badge), or is the viewport +
   canonical record enough surface?
- The mechanism defaults rpm=60/stroke=0.14 inside `mechanismDims`
   when params are absent — reasonable for scenario 3, but should
   "a mechanism that …" without numbers instead ask once ("how fast,
   how far?") like the acquisition flow does?

## 8. Proposed next step

Phase 7 candidates per the directive: torque/force lane on top of the
kinematics (the warnings already name the missing physics — crank
torque from a stated load is the natural next honest metric); the
belt/gear train as a second mechanism template (ratio math instead
of a yoke); or the compare view gaining a mechanism ghost playback
(two strokes overlaid — the `kin` ghost branch is already wired).

---

### Verification trail (this run)

- `npx tsx scripts/phase6-tests.mts` — **120/120 pass**
- `npx tsx scripts/mechanism-check.mts` — full browser journey green,
  providers down, 0 page errors → `docs/screens/phase6/` (4 frames)
- `npm run verify` — **green** (boundaries · smoke · acceptance ·
  phase4 · **phase6** · build · lint · copylint · contrast ·
  firstlight) — phase6 registered in `scripts/verify.mts`
- `npm run eval:quick` — **152 pass · 0 fail** (2 not_measurable,
  20 not_run — unchanged baseline)
- Changes are uncommitted in the working tree, per the standing rule
  (no commits without instruction).
