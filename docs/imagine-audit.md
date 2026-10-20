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
- Gesture commits coalesce; NL utterances route through the same reducer — ops bus wraps `Intent[]`, not a second mutation path.
