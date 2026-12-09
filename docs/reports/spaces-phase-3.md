# Spaces — Phase 3 (S3: Furnishing)

**Date:** 2026-12-09 · **Scope:** `src/core/spaceSpec.ts` (75-concept `FURNISH` catalog, `ROOM_DEFS` rebuild, solver rewrite, `PLACEMENT_ALIAS`/`furnishingConceptFor`, `studio` room type), `src/core/world.ts` (placement↔entity binding on add/remove), `src/space/spaces.ts` (`spaceParts` for every new concept, bound-entity node emission, `chandelier`/`table-lamp` fixture lights), `src/space/scene.ts` (bound-id skip), `src/space/render.ts` (marble vein rework), `scripts/spaces-s3.mts` scorer + `scripts/spaces-s3-shots.mts`.

## 1. What shipped

**The parametric catalog.** `FURNISH` (spaceSpec.ts:163) grew from 32 to **75 concepts**, organized in families: the S1/S2 core (32); S3 seating (`sectional`, `lounge-chair`, `banquette`, `booth`, `ottoman`, `bench`); tables & case goods (`side-table`, `bistro-table`, `console`, `credenza`, `wardrobe`, `dresser`, `filing-cabinet`); kitchen/bar/serve (`back-bar`, `wine-rack`, `range`, `espresso`, `display-case`, `host-stand`, `reception`, `cart`); bath (`shower`, `toilet`, `towel-rail`); light (`chandelier`, `table-lamp`); decor (`curtain`, `art`, `planter`, `floor-vase`, `divider`, `piano`); retail (`clothes-rack`, `display-bin`, `mannequin`); studio/office (`workbench`, `pegboard`, `whiteboard`, `easel`); and structure (`column`, `beam`, `stair`, `railing`). Every concept carries solver dims plus optional `rotatable`/`surface`/`hanging`/`onWall`/`mountY` flags, and every concept emits real parametric parts through `spaceParts` (spaces.ts:69) — the scorer asserts none falls through to the honest-default box.

**ROOM_DEFS rebuilt** (spaceSpec.ts:384) — 17 room types with dense per-room vocabularies that exercise the catalog: bedrooms get wardrobes/dressers/benches/sconce pairs/curtains; the speakeasy bar carries a `back-bar` mirror shelf, wine-rack, booths and candles; `serve` (restaurant/café) packs a bar + back-bar + espresso + host-stand + booths + tables with chairs + sconce/pendant pools; `lobby` gets reception + flanking columns + chandelier; a new `studio` room type (workbench/pegboard/easel/shelves) extends `ROOM_LEX`. Zone grammar gained nothing new — the same anchor DSL now drives a catalog three times its size.

**The furnishing solver** (validateSpace furnishing block, ~spaceSpec.ts:1090–1444) was rewritten for dense programs in small shells:

- **Priority ordering** — relational zones (`flank:`, `around:`, `on:`, `wall:`, `over:`, `front:`, `along:`) solve only after their anchor pieces exist; structural pieces claim floor area before fillers gather around them.
- **Rotation alternatives** — a `rotatable` concept tries ±90°/180° yaws at each candidate before moving on.
- **Wall-adjacency fallback** (`fallbackSpot`, ~line 1176) — a failed anchor sweeps slots along every wall (nearest to the preferred spot first), then proximity rings around the preferred point. Rescues land in `buildNotes` ("N furnishing items moved off their anchor to a clear spot") — honest, never silent.
- **Floor tiling that fits** (`floorTiling`, ~line 1218) — floor coverings search the largest honest grid first (cols×rows×rotation), then shed mats until a grid fits the shell; leftovers fall back or drop honestly.
- **`wall:` pairs flank the host** — sconce pairs spread to the host's edges, not crowd its center.
- **The `window` anchor** dresses the nearest glazing; `on:` distributes across like hosts (two lamps, two nightstands).

**Placement↔entity unification** — the S2 "placements don't back-propagate to entities" risk closed. `SpacePlacement.entityId` (spaceSpec.ts:111) lets a canonical object claim the spec's unclaimed placement of its concept: `PLACEMENT_ALIAS`/`furnishingConceptFor` (lines 261–321) bridge entity names to catalog concepts. `add-object` binds (world.ts:390), `buildSpaceScene` emits the entity AT the solved spot with its own offset/turn/scale/stated material (spaces.ts:700), the generic object pass skips `boundIds` (scene.ts:1012), and `remove-object` scrubs the claimed placement so the inferred furnishing can't pop back (world.ts:403). Result: *"there is a stone fireplace" lands on the solver's spot; "move the fireplace to the left" shifts it; "make the bar longer" stretches the placed bar (widthScale honored); "remove the fireplace" deletes it for real.* The named-wins dedup from S2 is subsumed — there is no second fireplace to dedupe.

**Marble veins fixed** (render.ts:50–110) — the flagged "sketchy at vanity distance" texture. Veins now share a geological drift direction, run edge-to-edge across the face (no dangling endpoints), carry a soft tonal halo under a thin density-varying core, and fork sparsely — mineral seams, not pencil marks. Verified in `room-spa-bath.png` at vanity distance.

**Fixture lights** — `chandelier` and `table-lamp` join the FIXTURE_LIGHT pool (spaces.ts:544); `floor-lamp` emits at shade height (1.45 m).

## 2. Screenshots

`eval/spaces/screens-s3/` — 10 real `renderSceneSnapshot` captures via `scripts/spaces-s3-shots.mts`:

- `room-restaurant.png` — the dense serve program: bar + espresso on it, sconce pair on the bar wall, pendant row, tables + chairs, booth, host-stand — 22 items in 34 m², zero drops.
- `room-lobby.png` — luxury hotel lobby: columns flanking reception, brass sconce pair, marble everywhere, chandelier overhead (out of frame top).
- `room-spa-bath.png` — the marble vanity at inspection distance: reworked veins read as drifting mineral seams with soft halos; sconce glows over the mirror.
- `room-studio.png` — workbench + pegboard + easel + shelves, the new studio room type.
- `dir-tea-0..3.png` — four directions of a Kyoto tea room — the former worst-case room now packs tatami + cushions + low-table + shelves at 2 drops (was 8).
- `bind-room/entity/moved.png` — the unification story: reading room → "there is a tall bookshelf" lands on the solver's spot → "move the bookshelf to the left" visibly shifts it.

## 3. Results against the S3 bar

Scorer: `npx tsx scripts/spaces-s3.mts` → `eval/spaces/s3.json` — **108 checks, 0 failures.**

| Bar | Method | Result |
|---|---|---|
| **Plausibility at 100% on single rooms** | `spaceProblems` on every one of the 17 `ROOM_DEFS` programs solved into its own shell | **PASS** — 17/17 room types: zero problems (door clearance, corridor, interpenetration, footprint), ≥3 furnishing each, ≥55% of zone asks packed |
| ~60-concept catalog | `Object.keys(FURNISH)` + every concept emits parts + no default-box fallthrough + every zone concept resolves + dims inside furniture bounds | **PASS** — 75 concepts, 0 empty, 0 default-boxed, 0 dangling zone refs |
| Placement↔entity unification | add-object binds `entityId`; node renders at solved spot (position match < 0.01 m); no duplicate node; `move` shifts the node; `remove` deletes entity + placement; non-furnishing entities bind nothing | **PASS** — 8 checks |
| Drop-rate vs baseline | dropped-for-clearance items across prompts 1–15 vs S2's 35-item baseline | **PASS** — **5 drops, 41 rescues** (was 35/—). Kyoto tea room 8→2, spa 4→0, prompts 2/3/4/5/6/10 → 0 |
| S1 + S2 regression | every prior assert kept: 15/15 specs, 0 legacy, distinct signatures, deterministic rebuilds, vibe-match axes, reference extraction, 4-directions distinct on sig+DNA+layout, lighting rigs | **PASS** — all green |
| Prompts 1–15 build / 16–30 honest | benchmark | **PASS** |
| Byte-identical rebuilds | `canonicalJSON(buildScene(w))` × 2 per prompt | **PASS** |
| `npm run verify` | boundaries → smoke → acceptance → `tsc -b && vite build` → lint → copylint → contrast → firstlight | **PASS** — "VERIFY OK" |
| `eval:quick` | full quick eval | **PASS** — 152 pass, 0 fail |

## 4. Deviations from the directive

- **Two build errors fixed outside spaces scope.** `src/shell/intro2/camera.ts` (unused params) and `src/shell/intro2/proof.ts` (unused import) — untracked in-flight intro files — were failing `tsc -b`. Minimal fixes applied (underscore-prefix, import drop) so `verify` is green; no behavior touched.
- **Bedroom night rig:** the S2 assert wants every night point light above 1.4 m; a `table-lamp` on a nightstand honestly sits at ~0.9 m. Rather than weaken the assert, the bedroom zones now use sconces + floor-lamp (which emits at shade height, 1.45 m) — `table-lamp` is showcased in the lounge instead.
- **Semantic moves share the existing location-word limits.** `move-object`'s "left/right/back/front" applies the same ±2.1 m shift general objects get — a bound entity at a wall can clip through it ("move the fireplace left" at the west wall). Same limitation as every entity today; room-aware clamping is a candidate S4 refinement.
- **`surfaces` (rug/tatami) never block.** They don't push into the collision set, so a rug can slide under a table — intended (that's what rugs do).
- **One acceptance regression caught and fixed in-flight:** "make the bar longer" initially no-op'd on bound entities because the bound node hardcoded widthScale; the entity's stated words (`scaleOf/heightOf/widthOf` + material) now drive the node.

## 5. Open risks and costs

- **Density scaling hides in counts.** `z.n` is scaled by DNA density (a serene bedroom asks for 2 nightstands, solves 1) — by design, but a dense-ask sparse-dna room reads lighter than its zones suggest.
- **The remaining 5 drops are honest** (`coffee-table`, `sofa`, 2×`cushion`, `potted-plant` in genuinely packed shells) — the fallback can't conjure floor area; multi-room floor plans (S4) are the real answer for programs that don't fit one shell.
- **`wall:`/`on:` mounts don't collision-check hosts' walls** — an onWall piece can overlap a window opening it isn't anchored to. Acceptable at benchmark distance; a real facade pass belongs to S4 shell work.
- **Bound entities render the concept's canonical parts** — "a *stone* fireplace" gets the concept's stone-tone surround via `boundMats`, but a radically different stated form ("a pink neon fireplace") still looks like a fireplace. Same §7 compromise as inferred content elsewhere.
- **Structure concepts are flat.** `stair`/`railing`/`column`/`beam` render but nothing routes circulation between them — they're furnishing, not an assembled second storey. Multi-storey is S4+.

## 6. Proposal for next phase

Per the directive, **Master Phase 5** begins next — the spaces work is left green and reviewable for it. For the spaces thread itself, the natural S4 is **multi-room floor plans**: `draft.secondary`/`extraRooms` already parses "a two-bedroom apartment" honestly ("only the room was built"); the solver's zone machinery + corridor logic generalizes to connected shells with shared walls and real circulation. The placement↔entity bridge is in place for S5's spatial memory ("the fireplace we put in the bedroom").
