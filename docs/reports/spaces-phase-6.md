# Spaces — Phase 6 (S6: Worlds)

**Date:** 2026-12-10 · **Scope:** `src/world/*` (`vegetation.ts` species system, `landmarks.ts` + `water.ts` + `entry.ts` new, `terrain.ts` relief, `settlements.ts` street grids + site scoring, `generate.ts` lake wiring, `stream.ts`/`tiles.ts` coverage bounds, `view.ts` the whole visual layer), `src/core/worldmodel.ts` (word→spec mappings, no-ocean sea level, `GEN_VERSIONS`), `scripts/spaces-s6.mts` gate + `scripts/spaces-s6-shots.mts`, `scripts/verify.mts` registration.

## 1. What shipped

**A world reads as a place.** Prompts 24–30 (mountain village at night, desert oasis town, floating archipelago at sunrise, coastal town on cliffs, hidden tea house, future city, Telluride's box canyon) generate full planets: terrain per stated biome, water where the ask implies it, settlements laid out as streets, landmarks with real relief, weather and time-of-day on the sky — all deterministic from `(spec, seed)`, all streamed as tiles around the camera.

**Species-aware vegetation** (`vegetation.ts`). `vegSpots` classifies each spot by local biome: tropical shores → palms, alpine/tundra → conifers, wetlands → broadleaf, cold/arid cells → dead stands; a moisture split decides conifer-vs-broadleaf elsewhere. A second, finer subgrid lays grass tufts and shrub cover in the near field. `treeSpots` stays for compat. The desert gate asserts zero trees with scrub remaining; the forest tile carries ~200 trees + ~580 cover spots.

**Derived lakes** (`water.ts`). `spec.water.lakes` becomes placed discs — same inputs, same shores, never stored. With settlements present, the first lakes park at a town's edge (the oasis spring lands beside the streets, never under them — 0.55r would flood the ring, ≥1.05r is the rule); the rest seek the lowest seeded ground. `generate.ts` folds them into the tile's water level.

**Landmarks with real relief** (`landmarks.ts` + `terrain.ts`). Volcano, waterfall, lighthouse, natural-arch place deterministically — scored seeded candidates: the volcano takes the highest dry ground and asks the heightfield to bake its cone + crater (the gate measures 479→846 m over the footprint); the waterfall finds a real scarp and reports its measured drop (60 m on the gate world); the lighthouse wants shore. Positions always agree with the terrain because they sample the same `naturalHeight` the mesh renders.

**Settlements as street knots** (`settlements.ts`). Town/city sites get two parallel main streets plus a cross lane; lot slots are gathered per lane then dealt round-robin, so a mid-size town reads as a cluster of blocks, not a single-file strip of towers. Single-structure asks ("a hidden tea house", "a new hotel on the ridge") land exactly one building via site scoring (ridge/coastal sites) — the gate asserts `count: 1` for both. Style follows context: adobe for the oasis, coastal for the cliff town, alpine for the night village.

**An ocean only when asked** (`worldmodel.ts:312`, `view.ts:935`). Stated seas keep `seaLevel: 0`; every other spec drops it to −300 so deserts, forests and plains don't drown — the same trick floating-islands already used (−500). The global water plane renders only when `spec.water.ocean` is true; shore foam, depth tint and per-tile patches remain for real water.

**Sky that follows the sun** (`view.ts:1616`). `applyAtmosphere` gains a `skyDark` uniform driven by solar elevation, decoupled from the 0.3 light floor that keeps the ground legible — 17:30 no longer renders as 40 % night with stars, while stated "night" (23:xx) and "sunrise" (5:xx) read correctly, with a warm horizon band at dawn/dusk. Weather chips drive real precipitation, dust included.

**The tile-coverage fix** (`stream.ts:137`, `tiles.ts:33`). World content is origin-centered — settlements sample `(rng()−0.5)·size·0.7`, edge falloff fades at `|x|,|z|/(size·0.5)` — but the streamers only admitted tile indices `≥ −1`. Everything on the negative half had no terrain; the always-on ocean plane had been masking the hole. The bounds now cover the full content extent: ~2× tiles resident (55–61 vs 20–48), still 52–60 fps.

**An entry worth arriving at** (`entry.ts`). The spawn is a dry, walkable vantage that *looks at* the place: 24 ring candidates around the first settlement scored by a ray-marched sight-line (water on the approach weighs more than water beyond the town), falling back to seeded flat ground around the origin aimed at the middle — replacing the old `0.15–0.85·bounds` march that aimed at the wrong quadrant. The gate asserts dry walkable ground at every spawn (35–280 m elevation).

## 2. Screenshots

`docs/screens/spaces-s6/` — 14 captures at 1280×800 via `scripts/spaces-s6-shots.mts` (Playwright → dev server, providers mocked 503, seed pinned to 1, fresh browser context per prompt so session restore can't leak the previous world). Aerial = build-mode orbit aimed at the first settlement; ground = the real "Be" entry vantage.

- `24-mountain-village-night` — dark alpine peaks under stars, snow shader on, 23:30.
- `25-desert-oasis-town` — adobe street knot on dry dunes, the spring lake at its edge. No phantom sea.
- `26-floating-archipelago` — forested island pillars over void, warm dawn band at 05:45, no mid-air ocean.
- `27-coastal-town-cliffs` — red-roofed knot on the headland, real ocean (90 % water) with shore foam.
- `28-forest-tea-house` — broadleaf meadow, single structure.
- `29-future-city-roof-gardens` — 41-building street grid in the valley.
- `30-box-canyon-ridge-hotel` — terraced canyon walls, one hotel on the rim (see §4 for the stray `box` object).

## 3. Results against the S6 bar

Gate: `npx tsx scripts/spaces-s6.mts` → `eval/spaces/s6.json` — **52 checks, 0 failures.** Registered in `scripts/verify.mts` after `spaces-s5`.

| Benchmark prompt | Result |
|---|---|
| #24 mountain village at night in the snow | **PASS** — mountains spec, alpine style, 11 buildings, snow weather, dark 23:xx sky, rivers carved (2075 water cells) |
| #25 desert oasis town | **PASS** — desert biome, adobe, 21 buildings, the spec lake exists beside the town (17 water cells on its tile), zero trees + 216 scrub |
| #26 floating archipelago at sunrise | **PASS** — islands over void, vegetation on the islands, dawn light, no ocean |
| #27 coastal town on cliffs | **PASS** — hills + coastal style, 21 buildings, 90 % water, real sea |
| #28 forest with a hidden tea house | **PASS** — 1 building, 202 trees + 579 cover on 4 tiles |
| #29 future city with gardens on every roof | **PASS** — 41 buildings on a multi-street grid |
| #30 Telluride's box canyon + ridge hotel | **PASS** — canyon spec, 1 hotel (the stray `box` object is §4) |

| Invariant | Result |
|---|---|
| Landmarks land | **PASS** — volcano / waterfall / lighthouse / natural-arch all place; cone relief measured; waterfall drop measured |
| Entry | **PASS** — all 7 spawns dry + walkable + facing the world |
| Determinism | **PASS** — byte-identical world + tile re-derivation on all 7 prompts |
| Streaming | **PASS** — near camera wants fine tiles, far camera unloads 30/57 and still wants its own fines; a wanted tile generates on the main thread |

**Perf** (headless Chrome + SwiftShader, 1280×800, quality tier 2): **52–60 fps**, drawMs **0.5–0.9 ms**, **55–61 tiles** resident, full world generation ~0.7–1.1 s per prompt (`eval/spaces/s6-shots.json`).

| Other gates | Result |
|---|---|
| `spaces-s4` / `spaces-s5` | **PASS** — re-run after the S6 changes, all green |
| `npm test` | **PASS** — smoke + acceptance, 0 failures |
| `npm run eval:quick` | **PASS** — 152 pass / 0 fail (20 realism items `not_run`, browser-lane) |
| `npx tsc -b` / `npm run build` | **PASS** — clean |
| `npm run lint` | **PASS** — 0 errors (9 warnings, all outside this slice) |

## 4. Deviations from the directive

- **#30 emits a stray `box` object.** The interpreter reads "box canyon" literally and introduces a `box` entity alongside the (correct) canyon world — visible in the aerial's OBJECTS chip. That's `interpreter.ts` noun-extraction territory, owned by a concurrent lane; the world lane's spec is right and the gate asserts it.
- **The shots script clicks "Be" through the DOM.** A `.materializing` overlay intercepts real pointer events while the mocked render fails over; `element.click()` inside `page.evaluate` is the honest path (the tab still runs its real handler).
- **The benchmark's hand-built landmark spec re-states `seaLevel: 0`.** With the no-ocean default now −300, the gate fixture that wants an ocean must say so — it does, and the s6 spec assertion was updated accordingly.

## 5. Open risks and costs

- **Towns are stylized massing.** Buildings are instanced shells with emissive window quads — readable at aerial and street range, not enterable at world scale. Roof gardens on #29 are implied by style, not yet modeled planters.
- **The canyon reads as terraced amphitheater.** #30's box canyon renders broad stepped walls rather than Telluride's narrow slot — the relief vocabulary has cones and scarps, not gorge carving.
- **World edges fall off as islands.** The bounded content extent fades at `|x|,|z|/(size·0.5)`; flying past the rim meets sea or void, honestly.
- **~2× tile residency is the new floor.** The coverage fix roughly doubled resident tiles (55–61 at q2); fps holds at 52–60 under SwiftShader, but lower tiers should keep their headroom watched on real GPUs.
- **Species choice is biome-local, not succession-aware.** Stands don't blend across ecotones; a hard palm/broadleaf line can show at biome borders.
- **Sight-line scoring is a 1.5×-distance probe.** The entry checks the approach and a little past the target; composition beyond that (what's *behind* the town) is unscored.
