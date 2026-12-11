# Milestone report — the plaza shell (one-world P1)

## What shipped, in three sentences

`/center` is a walkable first-person plaza — daylight, a colonnade of
arches around a glowing Main Stage, a New Today ring just off the dais,
and four district sectors on the rim reached by light pathways. Every
published snapshot in the `SnapshotStore` gets a deterministic door-marker
(hash(slug) → district + position), its poster/name/creator/line fades in
on approach and out on leave, and stepping through a door glides into the
existing `/c/{slug}` visit machinery and back to the same spot. A receding
glass dock carries the Center button, a street of doors for Your Spaces
(private veiled, shared glowing), and the universal input — one
"what do you want to make?" field routed by a table, not a parser.

## Scope delivered

- **The Center** (`src/plaza/`): `scene.ts` builds the place procedurally —
  gradient-daylight dome, hemisphere + sun, ivory stone ground with ring
  inlays, a dais + glowing proscenium as the Main Stage, 28 instanced
  columns with instanced arch lintels, per-district terrace + gate arch,
  light-path strips (no in-world signage text anywhere). `view.ts` is the
  first-person controller: the shared avatar capsule (`src/core/avatar`)
  walks on flat ground against real colliders (columns, gate posts,
  marker slabs — via `space/walk.ts`'s `boxSegs`, reused unmodified).
- **Deterministic placement** (`placement.ts`): pure, DOM-free. Fresh
  creations (< 36 h, honest recency from `createdAt`) stand on the New
  Today ring ordered `publishedAt` desc; everything else lands in its
  district sector at rim radius with `hash(slug)` → angle + row plus a
  deterministic de-collision walk. Verified identical across reloads.
- **Districts**: New Today ring near the Center + `worlds / spaces /
  machines / objects` sectors on the rim; pathways lead there.
- **The dock** (`dock.tsx` + `.plaza-*` in `shell.css`): recedes while you
  move, returns on pointer intent near the bottom edge or on stop.
  Center button, Your Spaces doors, universal input.
- **Universal input routing** (`intent.ts`): an ordered rule table —
  `build a cabin` → new private space (`/play?idea=…`),
  `take me to the Main Stage` / `the worlds district` → glide,
  `what's spreading` / `new today` → New Today glide,
  `my cabin` / `open the X` → opens that door (`/play/{id}` for your
  spaces, `/c/{slug}` for published). Unknown destinations answer
  honestly instead of silently building.
- **Transitions**: all movement is a continuous eased glide (~8.5 m/s,
  smoothstep); Esc or the dock's Center button is the one quiet gesture
  home. `prefers-reduced-motion` → glides become cuts; fades stay fades.
- **Arrival**: `/center` route added to `route.ts` + `Shell.tsx` (lazy
  chunk — three.js stays out of the entry bundle). Every existing route
  untouched; `src/world/*`, `src/space/walk.ts`, `intro2/*`, `preview/*`,
  `workers/` not modified.

## Gate results — `npx tsx scripts/plaza-check.mts`

**61 checks, all green** (vs. the ≥25 bar), against
`npx vite --port 5199`:

- node section: 15 placement checks (determinism, order-independence,
  ring ordering, sector containment, no collisions ≥ 2.2 m, markers face
  the stage, anchor resolution) + 12 routing checks (all four intent
  classes + honest refusal).
- browser: render, 12-seed placement identical across reload,
  approach-reveal + fade-out, walk moves the avatar, dock recede/return,
  glide continuity (mid-flight sample), enter → `/c/` visit → return to
  the same spot (pose restored from sessionStorage, < 4.5 m drift),
  Esc → Center, the three routed utterances through the real input,
  reduced-motion context, routes-untouched, zero page errors.
- perf, 50 placed creations, **two labeled passes** (renderer string
  read live, not assumed):

  | backend | fps | draw calls | tris |
  |---|---|---|---|
  | ANGLE Metal — Apple M1 (hardware) | **60** | 32 | 17,458 |
  | SwiftShader (forced, `--use-angle=swiftshader`) | **8** | 32 | 17,458 |

  The instanced marker set (pedestal + slab + glow-frame = 3 calls for
  any count) is why 50 doors cost almost nothing. 8 fps under LLVM
  SwiftShader is honest — software rasterization at 1440×900 is the
  floor, not the target.

- `scripts/boundaries.mts`: green — `plaza` layer registered
  (`core, share, state, shell, space`), `shell` gained the `plaza` edge.
- `npm test`: green (boundaries → smoke → idea → domain → reference →
  acceptance).
- `npx tsc -b`: clean.
- `npm run lint` (oxlint): 0 errors; 6 warnings, all pre-existing in
  scripts outside this milestone.

## Screenshots

`docs/screens/plaza/` — `center-arrival.png` (spawn view: colonnade,
stage, dock), `approach-reveal.png` (the label card on a door),
`main-stage.png`, `new-today.png`, `district-rim.png` (rim markers +
gate + pathway), `inside-visit.png` (the `/c/` visit), `perf-50.png`.

## Honest approximations

1. **Entering is a route change, not an in-scene portal.** The spec's
   own instruction was to reuse the `/c/` first-person machinery — the
   door glide is continuous, then `VisitView` mounts (canvas swap).
   The pose is saved and restored so the return lands on the same spot.
2. **Posters draw only when a real poster exists** — a marker's face
   stays blank ivory otherwise; no fake imagery is generated.
3. **No shadow map** — the daylight read comes from hemisphere + one
   directional light + emissive accents; contact is suggested by the
   dais/marker bases, not cast shadows. A shadow pass is a later tier.
4. **"Build a cabin" passes the raw utterance** to `/play?idea=…`; the
   workspace's own pipeline interprets it (same as Home).
5. **Your Spaces doors** = local projects (private → veiled) + this
   device's published snapshots (shared → glowing). There is no
   project→slug link table today, so a published draft shows as two
   doors rather than one door changing state.
6. **New Today is strict recency** — 36 h, no engagement weighting.
   With a LocalStore (this device), the plaza is your own shelf; a
   RemoteStore feeds the same placement through `storeFor()` unchanged.

## Deviations

- `scripts/boundaries.mts` was edited (additive): the `plaza` layer had
  to be declared for the gate to pass; `shell` gained its edge. No
  grandfathered entries added.
- Marker reveal is a DOM label (glass card), which is chrome, not
  in-world signage — consistent with "no signage text in-world".

## Open risks

- Districts cap at ~sector span; a 500-snapshot feed will crowd the rim
  (de-collision walks radius outward, unbounded). A paging/LOD scheme
  belongs in a later phase.
- `center` is unlinked from Home — reachable by route only, per the
  additive-only scope.

## Files

New: `src/plaza/{placement,intent,scene,view,dock,Center}.tsx/ts`,
`scripts/plaza-check.mts`, `docs/screens/plaza/*`, this report.
Edited (additive): `src/shell/route.ts` (+`center` route),
`src/shell/Shell.tsx` (+lazy mount), `src/shell/shell.css` (+`.plaza-*`),
`scripts/boundaries.mts` (+plaza layer).
