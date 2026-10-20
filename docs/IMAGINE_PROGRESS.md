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
- M7 polish + a11y (axe) + perf + visual QA 4 sizes + e2e + docs — pending
