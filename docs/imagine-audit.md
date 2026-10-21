# Imagine — platform audit (Phase 0, M0)

Baseline (commit `8e2986c`, 2026-06-24): `npm run build` exit 0 (tsc -b + vite; one non-fatal >500 kB chunk warning — three.module). `npm run lint`: 0 warnings, 0 errors. `npm test`: `scripts/smoke.ts` all checks passed + `scripts/acceptance.ts` **963 checks, 0 failures**. Dev config: vite; construction features behind `globalThis.__IMAGINE_CONSTRUCT` or `VITE_IMAGINE_CONSTRUCT=1`; browser scripts run on `:5199`. Before-shots: `docs/screens/before/` (home-empty, workspace-marble, workspace-run at 1440×900).

## Stack & entry

- React 19 + three 0.186 + Vite 8 + TS ~6; oxlint; no router, no state lib, no test framework (tests are `tsx` node scripts with DOM stubs + Playwright for browser).
- Entry: `src/main.tsx` → `src/App.tsx` (one screen; spatial stage + panels + SimCard). Styles: `src/index.css` (hand-rolled, light theme — target is a full dark "Obsidian Studio" reskin).

## Engine layers (existing — preserve)

- **Canonical state**: `src/core/types.ts` `ImaginationState` (`objects[]` with stable ids, `offset/rotateY/sizeScale/parent/attachOffset`, `form`, `environment`, `simParams`, `simulations[]`, `participants`, `taste`…). Serialized via `src/core/history.ts` version graph (commit/undo/redo/rewind/fork, per-branch, localStorage `imagine.history.v1`).
- **Intent → world**: `src/core/interpreter.ts` (utterance→`Intent[]`, ~40 kinds) → `src/core/semantic.ts` (optional LLM adapter → rules) → `src/core/world.ts` `applyIntents` pure reducer. `src/core/hash.ts` `stateHash`.
- **Engine orchestrator**: `src/state/engine.ts` `ImagineEngine` — snapshot/undo/redo, commit coalescing (~900 ms), render seq, shared sim clock (`playSim/pauseSim/seekSim/seekSimEvent/setSimSpeed/stopSim`), `playback`+`pose` on `Snapshot`.
- **Construction**: `src/construct/{domains,validate,rocketAssembly,chairAssembly,marbleAssembly}.ts` — validated plans → canonical assemblies; `constructEnabled()` gate.
- **Simulation**: `src/sim/run.ts` model registry + param aliases + dep signatures + stale detection + sensitivity + immutable `Simulation` records; solvers `rocket2.ts` (1-D staged + recovery), `chairTip.ts` (rigid-body tip), `marble.ts` (planar point-circle on tilted table). Generic fallback `src/sim/generic.ts`.
- **Motion**: `src/motion/playback.ts` deterministic clock; `pose.ts` `poseFor(world,run,t)` dispatch (rocket/chair/marble); poses are derived, never persisted.
- **Spatial**: `src/space/strategy.ts` channel routing; `scene.ts` `buildScene` (pure); `render.ts` lazy three.js `createSpatialView` — orbit, raycast pick, `beginDrag/dragTo/endDrag` (floor-plane move, selRing rotate, selHandle scale, alt-duplicate), `setWorld` morph continuity.
- **Manipulation contract**: `src/core/manipulate.ts` — gestures become intents (`move-entity`, `resize-entity` factor or param, `rotate-entity`, `duplicate-entity`, `place-on`, `attach-entity`); `canMove`/`SYNCED` guards.
- **Persistence**: `src/state/projects.ts` saved artifacts (world+history+frames) in localStorage; `src/collab/session.ts` BroadcastChannel same-origin sync.
- **Providers**: `src/generation/` `VisualProvider` contract (gemini proxy / pollinations / procedural), typed `ProviderFailure`; `cinematic.ts`+`cinematic-server.ts` Runway seam (disabled by default).
- **Dev layer**: `src/develop/` materialization analysis (`analyzeMaterialization`).

## Parity map — where existing capability lives in the new shell

| Existing | New home |
|---|---|
| Spatial stage + orbit/drag/rotate/scale gestures | Workspace viewport (M2) — same `createSpatialView` |
| Interpreter + Construction Intelligence | Command bar (NL → same intents) + creation router |
| `ImagineEngine` undo/redo/commit | Command bus wraps engine; undo/redo surface unchanged |
| Rocket assembly + 1-D sim + recovery | Rocket Lab card → workspace; same dock, "Analytical" badge |
| Chair tip sim | Physics Playground card / Invention Lab |
| Marble table + planar solver | Physics Playground flagship |
| SimCard/run chips/compare/sensitivity | Experiments drawer + playback dock |
| Projects localStorage | Library + storage adapter (same store, IndexedDB for thumbs) |
| `HybridVisualState` / providers / hero | Details drawer status; Realize action when configured |
| Collab session | Together sheet → share/settings (existing seams kept) |
| Taste/TASTE leans, labels/typography | Inspector + command bar (unchanged intents) |
| Legacy shell (`App.tsx`) | `/legacy` route until parity |

## Dependency decisions

| Need | Decision | Why existing can't |
|---|---|---|
| Routing | ~80-line internal History-API router (`src/shell/router.tsx`) | App is a single component; react-router is 40 kB + conventions we don't need for 5 routes |
| Physics (tower topple, vehicles) | **No Rapier.** Extend the bespoke solver family: `marble.ts` planar solver is already deterministic & recorded; new `topple.ts` (2.5-D rigid boxes + impulse) and wheel drive approximated honestly | Rapier WASM ~1.5 MB + non-reproducible float paths conflict with immutable deterministic run records; bespoke solvers already satisfy determinism + recording |
| Fonts | `@fontsource-variable/geist`, `@fontsource-variable/jetbrains-mono`, `@fontsource/instrument-serif` (devDeps, bundled woff2) | No font infra exists; fontsource ships the same woff2s we'd vendor, with maintained version pins; zero runtime requests |
| Share links | `pako` (zlib) — the ONE new runtime dep | URL-fragment share needs real compression; hand-rolled LZ is worse |
| a11y check | `axe-playwright` (devDep) | no a11y tooling exists |
| Post FX | `three/examples/jsm` EffectComposer/passes | already bundled in three |
| Thumbnails | thin IndexedDB wrapper (no idb dep) | localStorage too small/synchronous for PNG caches |

## Baseline screenshots

`docs/screens/before/home-empty-1440.png` (light, minimal entry), `workspace-marble-1440.png`, `workspace-run-1440.png`.

## Risks / notes

- `App.tsx` is one large component (~1000+ lines): new shell gets new components; `App.tsx` mounts unchanged at `/legacy`.
- Commit coalescing (~900 ms) means tests wait ≥1.5 s after gestures — journey scripts encode this.

---

## World-engine program — audit delta (Phase 0, 2026-07)

Baseline at `a7d505e`: build 0 errors, lint 0/0, `npm test` = smoke + **1071 acceptance checks, 0 failures**, shell smoke 47/47, `test:browser` green, axe 0 serious/critical. The M0–M7 Obsidian-shell program shipped (tokens, kit, routes `/` `/play/:id` `/library` `/s/:p` `/legacy`, ops bus, storage adapter, dock, Home/Library/ShareView, versions/alternates/share-export).

### Capability probe (`scripts/capability-probe.mts`, headless Chrome @ Apple M1)

| Feature | Result |
|---|---|
| WebGL2 | ✓ (ANGLE Metal / Apple M1) — 16384 tex, 4× MSAA, 16× aniso |
| Float RTs | ✓ `EXT_color_buffer_float` + `OES_texture_float_linear` → R1 feasible via WebGL2 |
| WebGPU | adapter present (not required — R1 targets the WebGL2 path, ADR-0002) |
| OffscreenCanvas / Workers | ✓ / ✓ |
| SharedArrayBuffer | ✗ — `crossOriginIsolated` false; workers are message-passing only |
| WASM SIMD | ✓ — Rapier `rapier3d-compat` viable (ADR-0001) |
| Cores / memory | 8 / 8 GB (reported) |

### What does NOT exist (all new in this program)

- Terrain generation of any kind: no noise/PRNG, no heightfield, no tiles/streaming/LOD, no hydrology/climate/biome, no vegetation scatter.
- `WorldSpec`, `laws`, `time`, `weather`, `deltas`, `spawn`, `avatar`, `reality` — none exist on `ImaginationState` (schemaVersion + migrations required, §3.2).
- Avatar / Be mode: no character controller, no collision vs scene, no enter/exit.
- Module layers: code is organized by concern (`core` `sim` `space` `construct` …) but no boundary enforcement exists.
- Pack SDK, R1–R3 realism tiers, workers for heavy work, cloud/accounts, Commons, REST API, embeds.
- Current spatial renderer draws a single bounded scene (~meters); it does not stream, does not camera-relative-render at km scale, and has no sky/atmosphere/water.

### What maps forward (preserve + promote)

- `ImaginationState` + version graph + ops/intent pipeline → the canonical `WorldState` carries the same entity set plus world sections; one tree, per §3.2.
- `ops.ts` op/apply/invert + `bus.ts` → operation-bus contract §3.4 (extend with Generate*/Sculpt*/SetLaws ops).
- `createSpatialView` + `buildScene` → R0 renderer core (morph continuity already solves seamless edits).
- `Simulation`/run records + dock + pose machinery → §9 runtime contract and §9.4 runs/compare.
- Assemblies (`marble`/`tower`/`launcher`/`rocket`/`chair`) → Construction Engine templates.
- Providers (`generation/`) + typed failures + `HybridVisualState` → R2 seam.
- `session.ts` BroadcastChannel → collab transport seam (ADR-0005).
- Storage adapter + `projects.ts` → local world persistence (regenerate, don't store tiles).

### Dependency ADRs (`docs/adr/`)

- 0001 Rapier physics + character controller (lazy `rapier3d-compat`; bespoke solvers stay for recorded runs).
- 0002 `three-gpu-pathtracer` + `three-mesh-bvh` for R1; denoiser deferred; flag-gated.
- 0003 In-house seeded noise/PRNG (integer-hash, tile-keyed, order-independent).
- 0004 Boundary lint via `scripts/boundaries.mts` (not dependency-cruiser).
- 0005 Collab = op-log replication over BroadcastChannel/WS (not Yjs mirror; deferred to M13).
- Deferred: zip/fflate (M12 exports), server stack (M12), KTX2 (M9 evaluate), OIDN denoiser (M9 evaluate).
- Gesture commits coalesce; NL utterances route through the same reducer — ops bus wraps `Intent[]`, not a second mutation path.
