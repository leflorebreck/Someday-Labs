# Interactive World Engine — progress checklist

- M0 audit + baseline + dep decisions + parity map — done (`docs/imagine-audit.md`, `docs/screens/before/`, baseline: build 0, lint 0/0, 963 checks 0 fail)
- M1 design tokens (`src/shell/tokens.css`) + component kit (`src/shell/kit.tsx`) — done
- M1 app shell + routes (`/` `/play/:id` `/library` `/s/:payload` `/legacy`) — done
- M1 operations + command bus + undo (`src/core/ops.ts`, `src/shell/bus.ts`) — done (OPS section, 14 checks)
- M1 storage adapter (`src/state/storage.ts`) — done
- M1 gate — done: build 0, lint 0/0, 977 checks 0 fail, shell smoke 4 routes (`docs/screens/after/{home,workspace,library,legacy}-1440.png`), only mocked-provider 503s
- M2 renderer upgrade (tone mapping, shadows, materials, env) — pending
- M2 selection + gizmos + contextual toolbar + inspector + object list — pending
- M3 marble playground + playback dock + measurements + scrub — pending
- M4 Home + creation pipeline + fallbacks + NL commands + Surprise me + Library — pending
- M5 Tower Topple + Ball-to-Basket + Invention Lab + Rocket Lab + World Creator + challenges — pending
- M6 versions + run history compare + variants/branching + share/export/capture — pending
- M7 polish + a11y (axe) + perf + visual QA 4 sizes + e2e + docs — pending
