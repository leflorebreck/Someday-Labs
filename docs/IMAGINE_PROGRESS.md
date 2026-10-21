# Interactive World Engine — progress checklist

- M0 audit + baseline + dep decisions + parity map — done (`docs/imagine-audit.md`, `docs/screens/before/`, baseline: build 0, lint 0/0, 963 checks 0 fail)
- M1 design tokens (`src/shell/tokens.css`) + component kit (`src/shell/kit.tsx`) — done
- M1 app shell + routes (`/` `/play/:id` `/library` `/s/:payload` `/legacy`) — done
- M1 operations + command bus + undo (`src/core/ops.ts`, `src/shell/bus.ts`) — done (OPS section, 14 checks)
- M1 storage adapter (`src/state/storage.ts`) — done
- M1 gate — done: build 0, lint 0/0, 977 checks 0 fail, shell smoke 4 routes (`docs/screens/after/{home,workspace,library,legacy}-1440.png`), only mocked-provider 503s
- M2 renderer upgrade (tone mapping, shadows, materials, env) — done
- M2 selection + gizmos + contextual toolbar + inspector + object list — done (`3a0bbff`; selbar, focus/reset-view camera API, reset-position op, 981 checks 0 fail, shell smoke 15/15)
- M3 marble playground + playback dock (`src/shell/Dock.tsx`) + measurements + run history + stale badges + scrub/speed/event-seek — done (engine `gesture()` now counts volatile-only changes — sim-run ops landed no-op before; mobile inspector moved to a top sheet; shell smoke 22/22)
- M4 Home + creation pipeline + fallbacks + NL commands + Surprise me + Library — done (router query-string nav fix — in-SPA `/play?idea=` never routed before; verified seeds for Surprise/Explore/PROMPTS so every entry produces `imagine`; engine hints/failures toast; materializing pill; empty-state invite; WebGL fallback notice; command diff via snapshot watch; shell smoke 27/27)
- M5 Tower Topple + Ball-to-Basket + Invention Lab + Rocket Lab + World Creator + challenges — done (`src/construct/towerAssembly.ts` + `launcherAssembly.ts`, `src/sim/launcher.ts` vacuum-ballistics solver, `src/motion/towerPose.ts` spin + `launcherPose.ts` ball over existing pose variants, tower shares the chair topple solver via `simulateTip`; interpreter: launcher `fire/take the shot` gated to live model — topple words keep the stated-push param path every column shares; `blocks` count param grows above the standing top, deletions never resurrect; Home EXPLORE cards map all six M5 experiences; 1035 checks 0 fail, shell smoke 32/32)
- M6 versions + run history compare + variants/branching + share/export/capture — done (versions + directions drawers, alternates tray, compare delta table, share-link popover, PNG capture + JSON export; version restore clears playback/compare; acceptance +9, shell smoke +14)
- M7 polish + a11y (axe) + perf + visual QA 4 sizes + e2e + docs — done (`scripts/a11y.mts` axe gate — 0 serious/critical, fixed dock release-button label mismatch; `scripts/visual-qa.mts` four-size captures to `docs/screens/after/`; fixed mobile title-chip overflow past 390px; `browser.ts` repointed to `/legacy` + say() wait 1150→1400ms flake fix; `docs/KNOWN_LIMITATIONS.md`; full gate: build 0 err, lint 0/0, 1071 checks 0 fail, shell smoke 47/47, test:browser green)

## World-engine program (M0–M15)

- W-M0 world audit + capability probe + ADRs — done (`scripts/capability-probe.mts`: WebGL2+float+WebGPU+workers+WASM-SIMD on M1, no SAB; ADRs 0001–0005; audit delta in `docs/imagine-audit.md`)
- W-M1 kernel: WorldSpec + sections on ImaginationState, world ops→intents→reducer, seeded PRNG, migrateWorld at every load boundary, generator + pack contracts, boundaries gate — done (`src/core/{worldmodel,prng,migrate,generator,pack}.ts`, 17 world op kinds in `core/ops.ts`, `scripts/boundaries.mts` w/ 17 grandfathered edges wired into `npm test`; 32 M1 checks; full gate: build 0 err, lint 0/0, 1076 checks 0 fail)
- W-M2 world-first shell — done (`src/world/presets.ts` 4 validated P0 WorldSpecs; Gallery leads worlds, objects under "still here"; `WorldBar` — season/clock/weather/laws as real ops through the bus; `?world=<id>` boot; shell smoke 55/55 incl. world-ops section; `6942dd1`)
- W-M3 world generation core — done (`src/world/{noise,terrain,erode,climate,generate,tiles,stream,genWorker,view}.ts`: seeded coordinate hashing → heightfield → thermal+hydraulic-lite erosion → D8 flow → temp/moisture → biome codes; 4-vert skirted tiles at camera LOD via worker-pool message passing (no SAB); main-thread fallback = same `generateTile` bytes; `WorldView` three.js renderer code-split from Workspace — analytic normals from the continuous field kill LOD seams; spec-biome palettes, real weather states incl. dust, twilight-legible hemisphere, floating-isles gets an honest cloud-deck approximation for heightfield voids; `generateTile` prefers `spec.water.seaLevel` (reducer mirrors it into laws); Workspace swaps renderers on `world.generation`, live stats chip (tiles/fps/cached); gate: build 0 err, lint 0/0, acceptance 0 fail incl. byte-identical determinism + seam continuity + <2s/tile, `scripts/worldshot.mts` renders all 4 presets in-browser 0 errors)
- W-M4 R0 realism — done (sky shader: hashed starfield + moon disc fade in with night term; procedural tiled-alpha cloud layer whose coverage/opacity/track follow `weather.state` + `windBase` drift; precipitation `THREE.Points` recycles a camera-centered box — rain falls fast+slants on wind, snow drifts; water plane breathes a low swell; deterministic instanced trees per L0/L1 tile via `vegetation.ts` (hashed jitter, slope/moisture/temp culling, desert-only scatters none); live time — `time.speed` drifts the clock with throttled atmosphere re-application, canonical `dateTime` change resets drift, WorldBar gets a ▶/❚❚ time control; adaptive quality — rolling fps drops pixelRatio through 2→1 tiers and restores; gate: build 0 err, lint 0/0, acceptance 0 fail incl. +3 vegetation checks, worldshot 4/4 presets clean)
- W-M5 builder: intent→WorldSpec→world, brushes, NL commands, regions, Surprise me, P0 presets, regen — pending
- W-M6 Be mode: avatar, colliders, interaction, map/teleport, ambient life, Build↔Be — pending
- W-M7 settlements, roads, architecture, interiors — pending
- W-M8 Construction Engine in worlds: structures, props, vehicles, import, critic loop — pending
- W-M9 Reality R1–R3: bounded path tracing, photo mode, fidelity, materials, provenance — pending
- W-M10 simulation platform: runtime contract, Rapier, world laws, Rocket Lab in-world — pending
- W-M11 Gallery, onboarding, Library, presets, branches/evolution, challenges — pending
- W-M12 persistence, cloud, sharing, export — pending
- W-M13 Shared Idea + Commons — pending
- W-M14 developer platform: SDK, REST API, embeddable viewer, docs — pending
- W-M15 hardening: trust, observability, a11y, perf, visual QA, full e2e, docs — pending
