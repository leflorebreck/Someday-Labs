# Master Phase 12 — Worlds to enter

Gate (directive §12 of the phase list): **drive the car** — a
vehicle planted on generated terrain is drivable with adjustable
engine and aero, labeled as exploration; **create from inside the
world**; **one shared world only after safety, moderation and age
safeguards are approved.**

Proven by `scripts/phase12-tests.mts` (55 checks, all passing)
inside a green `npx tsc -b` + `npm test` + `npm run lint`
(0 errors) + `npm run verify` (registered as `['phase12']`).

## 0. Acceptance tests — proposed vs built

Directive §13 says phases 8–12 propose acceptance tests and STOP
for founder approval before building. The founder instructed to
implement directly, so the tests below are what shipped — they
stand ready for approval now rather than before the build:

| # | Proposed acceptance test | Built | Result |
|---|---|---|---|
| 1 | A deterministic drive solver over a ground function: throttle/brake/steer change-events → trajectory + metrics, with honest declared limits and replay determinism | `src/world/drive.ts` — `runDrive`, `stepDrive`, `DriveRecorder` | ✓ — same inputs byte-identical, 444.7 m @ 170.8 km/h on flat ground |
| 2 | Tune params actually move the run — power, grip, downforce, drag, suspension travel | `DriveSpec` consumed by `drive` FeasModel; `suspension` tunable in `src/packs/vehicle.ts` | ✓ — 220 kW→170.8 vs 600 kW→251.8 km/h; soft 439.2 vs stiff 421 m |
| 3 | Terrain is the road — grade, roughness, contact derating, water beaching all affect the honest result | `DriveEnv{sea,gravity,bounds}`, per-step `terrainFeel` | ✓ — uphill 361.8 vs downhill 504.3 m; water beaches the car (event + 0 distance) |
| 4 | A drive lands canonical: ONE `drive-record` commit carrying the recorded input log; replays to a `drive` run; parks the car at trajectory end; history-undo, hash + diff | `'drive-record'` op + `DriveLog` on `WorldState.drive`, `recordSim` integration in `src/core/world.ts` | ✓ — hash moved, `world.drive`+`world.placements` in diff, invertOp → history-level undo |
| 5 | Param rerun replays the SAME recorded inputs on a new tune ("more downforce") — like every other FeasModel | `drive` FeasModel + `PARAM_ALIAS` for suspension | ✓ — `simParams={downforce:3000}`, rerun used the new tune and the same inputs; earlier run marked stale, never rewritten |
| 6 | Entering drive mode from inside the world takes the wheel (not a simulation run); Esc exits; one commit on exit | `mode:'drive'` in `src/world/view.ts`, 60 Hz `stepDrive` + `DriveRecorder`, chase camera; `DRIVE_WORLD_RE`/`STOP_DRIVE_RE` in `Workspace.tsx` | ✓ — `enterDrive(rootId)`, `leaveDrive()→DriveLog` committed once by caller |
| 7 | Create from inside: point-targeted creates/edits at the look target while in Be/Drive | `interpretWorldCommand` lane (P10/P11) exercised from inside | ✓ — cabin placed at 12,8; "raise this" routes terrain edit |
| 8 | Shared worlds stay closed until the founder flags safeguards approved — share, join and shareWith all refuse honestly with the reason surfaced | `sharedWorldApproved()` in `src/state/flags.ts`, gate in `shareSpace`/`joinSpace`/`shareWith`, `Snapshot.sharedGate` | ✓ — default OFF blocks all three; flag opens; removal closes again |
| 9 | Presence keeps flowing once the gate opens | CollabSession hello/presence beats | ✓ — presence flows both ways between two engines |
| 10 | Existing suites keep passing under the new default-OFF gate | probes that need sharing set `__IMAGINE_SHARED_WORLD='1'` | ✓ — acceptance, phase10, collab, m13shot, lanshot patched and green |

## 1. What changed

New files:
- `src/world/drive.ts` — drive solver: `DriveSpec{power W, mass kg,
  grip μ, downforce N@50m/s, drag CdA, suspension m}`,
  `DriveEnv{sea,gravity,bounds}`, `runDrive → DriveResult`,
  `stepDrive`, `DriveRecorder` (change-events only, ≤20 000 frames),
  `DRIVE_WARNINGS`, `driveSpecFromParams`.
- `src/motion/drivePose.ts` — recorded drive → car pose playback.
- `scripts/phase12-tests.mts` — 55 checks in 6 sections.

Edited:
- `src/core/worldmodel.ts` — `DriveInputFrame`, `DriveLog`.
- `src/core/types.ts` — `Simulation.trajectory` gains `yaw?`,
  `Simulation.drive?` / `ImaginationState.drive?: DriveLog`,
  `'drive-record'` Intent.
- `src/core/ops.ts` — `'drive-record'` op, lowering, `invertOp` → `[]`
  (history undo), `diffWorlds` reports `'drive'`.
- `src/core/operations.ts` — op mapping.
- `src/core/world.ts` — drive-record reducer: validates log,
  `runScenario` via `recordSim`, attaches `run.drive`, parks the car
  (`placements[rootId]` at trajectory end); `drive` in the auto-rerun
  model list.
- `src/sim/run.ts` — `drive` FeasModel replays `w.drive` through
  `runDrive` on the world heightfield; `suspension` param + infer +
  `PARAM_ALIAS`.
- `src/world/view.ts` — `mode:'drive'`, `enterDrive`/`leaveDrive`/
  `driveHud`, live 60 Hz integration + `DriveRecorder`, chase camera.
- `src/state/flags.ts` — `sharedWorldApproved()` —
  `__IMAGINE_SHARED_WORLD`/`VITE_IMAGINE_SHARED_WORLD`, default OFF.
- `src/state/engine.ts` — `sharedGate()`, gate on
  `shareSpace`/`joinSpace`/`shareWith`, `Snapshot.sharedGate`.
- `src/shell/Workspace.tsx` — drive utterance routing, HUD, Esc exit,
  share pop shows the gate reason.
- `src/packs/vehicle.ts` — `suspension` tunable.
- `src/motion/pose.ts`, `src/space/render.ts`, `src/App.tsx` — drive
  pose/playback plumbing.
- `scripts/verify.mts` — `['phase12', ...]` step.
- `scripts/acceptance.ts`, `scripts/phase10-tests.mts`,
  `scripts/m13shot.mts`, `scripts/collab.mts`, `scripts/lanshot.mts` —
  set `__IMAGINE_SHARED_WORLD='1'` where the journey needs sharing.

## 2. Results

- `scripts/phase12-tests.mts`: **55/55 pass**.
- `npx tsc -b`: clean. `npm run lint`: 0 errors (7 pre-existing
  warnings in unrelated files).
- `npm test`: green — boundaries (24 layers, 19 grandfathered edges
  incl. the new `sim/run.ts → world` edge for the drive solver),
  smoke, idea grammar 60/60, domain 20/20, references 14/14,
  acceptance.
- `npm run verify`: every step green — boundaries, smoke, acceptance,
  phase4/6/7/8/9/10/**12**, spaces-s5/6/7, build, lint, copylint,
  contrast, intro-truth — **except `firstlight`, which fails on a
  pre-existing committed violation**: `src/shell/intro2.css:37`
  (`.journey-still.s3` gradient uses `--first-light` outside the two
  allowed surfaces; from commit f8fca26, unmodified by this phase).
  The rule is a founder-level design surface — flagged here, not
  edited.

## 3. Model calls per lane

None. The drive solver is hand-written longitudinal dynamics; the
gate is a flag check. No LLM, image or provider calls were added or
modified.

## 4. Decisions made, and why

- **Recorded inputs are canonical, the pose is derived.** A drive
  stores only the change-event input log + start pose (`DriveLog`);
  trajectory, metrics and poses are re-derived by `runDrive` — same
  pattern as every other FeasModel (rocket, chair, marble). Param
  reruns replay the same hands on a new tune, which is exactly the
  "labeled exploration" the phase asks for.
- **One drive = one commit.** Live driving accumulates in a
  `DriveRecorder` inside the view; `leaveDrive` hands the log to the
  caller, which applies one `drive-record` op. Esc, "stop"/"park"
  utterances, or leaving the world all funnel through the same exit.
- **The gate owns sharing, not the flag alone.** `sharedWorldApproved`
  is checked at `shareSpace`, `joinSpace` AND `shareWith` so no path
  bypasses it; `Snapshot.sharedGate.reason` surfaces the honest
  explanation ("safety, moderation and age safeguards are pending
  founder approval") and notes the read-only share copy still works.
  Default OFF because rule §12/§14 says safeguards ship before any
  shared world.
- **Honest solver limits declared.** `DRIVE_WARNINGS` labels the
  model as exploration-grade: longitudinal point-mass, no lateral
  tire model, no suspension transients beyond a grip derating.

## 5. Issues encountered / limitations

- The launch-at-standstill brake clamp pinned the car at v=0 until it
  was scoped to `throttle===0` — fixed in `drive.ts`.
- Real generated terrain is steep enough that a car parked at (0,0)
  can't launch — the model correctly refuses (traction derated by
  roughness + grade). The test finds the flattest dry spot rather
  than forcing movement; that's the honest behavior, and the UI will
  read the same when a user parks on a slope.
- `invertOp(drive-record)` returns `[]` — undo is history-level
  (rewind), matching sim-run semantics; records are never rewritten.
- Drive playback poses carry `yaw` on trajectory samples; non-drive
  runs are unaffected (optional field).

## 6. Questions for the founder

1. Is `__IMAGINE_SHARED_WORLD`/`VITE_IMAGINE_SHARED_WORLD` the right
   flag surface, or should approval be a signed config / remote flag
   once a server exists? Currently anyone running the client could
   set it — acceptable as an internal gate only.
2. Drive spec defaults (220 kW / 1400 kg / μ 0.95) are a fast-road
   baseline — should "the Ferrari" have a named preset, or does the
   vehicle pack + tunables cover it?
3. Does the founder want a browser probe (`p12shot.mts`-style) of the
   drive HUD + gate pop before sign-off? The coverage is currently
   node-level; the view layer is exercised via `driveHud` shape only.

## 7. Proposed next step

Founder review of this report + the acceptance table, then either
flip `VITE_IMAGINE_SHARED_WORLD=1` on the staging build for a manned
drive session, or proceed to the final completion report per §15.
