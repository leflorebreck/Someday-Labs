# Spaces — Phase 4 (S4: Buildings)

**Date:** 2026-12-10 · **Scope:** `src/core/spaceSpec.ts` (program graph `programFromDraft` + floor-plan solver `solveBuilding`, partition/level/stair/outdoor shell fields, per-room sub-solves, police pass, connectivity flood, extended `spaceProblems`), `src/core/interpreter.ts` (comma-clause program fold at the space-draft site, `openKitchen` flag), `src/core/types.ts` (`imagine.clause`), `src/space/scene.ts` + `src/space/spaces.ts` (SceneSpec.room S4 fields, stair `rise` scale, entry-room camera), `src/space/walk.ts` (partition colliders, `openSlabEdges`/`slabEdgeSegs`, `floorAt` ground sampler), `src/space/render.ts` (partitions, slabs, edge rails, pitched roof, patio pads), `scripts/spaces-s4.mts` gate + `scripts/spaces-s4-shots.mts`, `scripts/spaces-s{1,2,3}.mts` (16–30 honesty check widened for the S6 world lane).

## 1. What shipped

**Program graphs.** A multi-room ask compiles to `ProgramRoom[]` — keyed rooms with types, levels, required adjacencies (`adjacent`), `openPlan` flags, `stair` carriers and `outdoor` attachments (`programFromDraft`, spaceSpec.ts:~1850). Homes get a `main` living hub; counted rooms ("two-bedroom", "ten rooms") hang off the hub or, ≥4, off a real `corridor` — a lodge/hotel ask puts the corridor *upstairs* and flags the stair carrier. Chained asks ("three connected rooms") lay a row in sequence. Named extras ("a bar and a library") attach to the hub; patios/decks attach outside; lofts attach above. "Open kitchen" survives parsing as `draft.openKitchen` — the qualifier is stripped from `extraRooms`, so the draft carries the flag itself and the plan cuts a **wide pass opening, not a leaf door**.

**The floor-plan solver** (`solveBuilding`, ~spaceSpec.ts:2010) packs rooms per level: hub+spoke layouts (spokes flank the hub on full shared edges), corridor wings, mezzanine lofts (carrier volume rises to 1.8×H, slab at 0.58·H) and full upper storeys (slab at H0, stairwell hole already carved). Every shared edge between same-level rooms is a real `SpacePartition` — leaf doors sit toward the edge end so beds keep their walls; open-plan pairs get a wide pass. `partitionCorridors` derives a walkway box per door, and a police pass nudges or honestly drops furnishing that lands in a walkway or the stairwell. A connectivity flood from the hub through doored partitions + the stair either cuts doors for stranded rooms or reports them by name.

**Per-room furnishing.** Each room sub-solves `validateSpace` against its own rect (openings injected as edits, `noAutoOpenings` suppresses the auto pass), then placements are re-origined into the shell frame at their level's floor height. Outdoor rooms solve against their pad rect — the café's patio gets bistro tables, planters, a bench, chairs.

**Scene plumbing.** `SceneSpec.room` carries `rooms`, `partitions` (with storey span `y0`/`y1` — a wall under a loft tops at the slab), `floors`, `stairs`, `outdoorRects`, `roof`. `buildSpaceScene` emits them; the stair node's `rise` param scales its risers to the real slab height.

**Renderer.** `buildGeneratedRoom` draws thin partition walls with the shell's own door-gap segmentation + ajar leaves; upper slabs; **railings on exposed slab edges** (the same `openSlabEdges` the walker collides); patio pads; and a **pitched roof** (two slope planes + gable triangles) for alpine/cozy massing. Under `openCeiling` the roof lifts with the ceiling — the aerial dollhouse's job is exposing the plan.

**Walkthrough.** `partitionSegs` make interior walls collide (door gaps passable, level-aware via `y0`/`y1`); `slabEdgeSegs` guard every exposed slab edge *except the stair's landing gap*; `floorAt` replaces the flat `() => 0` ground sampler — the stair footprint is a ramp to `slabY`, a slab holds its height under feet, and stepping off an unrailed edge drops honestly to the ground floor. The stair mesh is skipped by the obstacle pass — it's a ramp underfoot, not a box in the way. The entry camera aims at the room the door opens into (a shallow lobby reads down its length, not into its near wall).

## 2. Screenshots

`docs/screens/spaces-s4/` — 16 `renderSceneSnapshot` captures via `scripts/spaces-s4-shots.mts`, interior-from-entry + aerial dollhouse per building:

- `16-apartment-aerial` — the five-room plan read: partitions, ajar leaf doors, kitchen counters, the bath, pendants over the living space.
- `19-cabin-loft-interior` — the loft slab edge + railing visible overhead, sconce, ajar bathroom door.
- `23-ski-lodge-aerial` — the upper storey: corridor + guest rooms under exposed beams, roof lifted for the plan read.
- `18-cafe-patio-aerial` — the café program with the furnished patio north of the shell.

## 3. Results against the S4 bar

Gate: `npx tsx scripts/spaces-s4.mts` → `eval/spaces/s4.json` — **38 checks, 0 failures.**

| Bar | Method | Result |
|---|---|---|
| Prompts 16–23 produce `built` multi-room specs | `spaceProblems` + per-prompt program asserts | **PASS** — 8/8 built, zero problems: apartment (5 rooms/7 partitions), hotel lobby (3/3), café+patio (2 rooms + outdoor pad), cabin+loft (3 rooms/2 levels/slabs+stair/pitched roof), gallery (3 chained/2 doored partitions), restaurant (wide pass), glass house (east glazing), ski lodge (13 rooms/19 partitions/2 levels/corridor/stair/pitched roof) |
| Adjacency honored | required `adjacent` pairs → doored partitions; open kitchens → pass ≥1.8 m | **PASS** |
| Connectivity | flood-fill through doored partitions + stair | **PASS** — zero stranded rooms on all 8 |
| Levels/stairs | cabin loft slab+stair+upper room; lodge corridor+10 rooms upstairs | **PASS** |
| Walk reads the plan | `partitionSegs`/`slabEdgeSegs`/`floorAt` on the emitted scene | **PASS** — stair ramps to slabY, slab holds height, open edges railed, ground stays ground |
| Exterior massing | `roof:'pitched'` on alpine/cozy buildings; patio rect outside envelope + door out | **PASS** |
| Determinism | same ask twice → identical spec signature | **PASS** |
| Prompts 1–15 regression | single-room, signature-distinct, problem-free | **PASS** — 15/15 |
| S1 + S2 + S3 gates | `spaces-s1.mts`, `spaces-s2.mts`, `spaces-s3.mts` | **PASS** — all clear (16–30 check widened for the new world lane) |
| `npm test` / `npm run eval:quick` | offline gates | **PASS** — 152 pass, 0 fail |
| `npm run verify` | full gate | **PARTIAL** — every step green except `build`, blocked by `src/core/garmentSpec.ts` (10 tsc errors) — an untracked WIP from a concurrent agent, untouched here; zero errors in this phase's files |

## 4. Deviations from the directive

- **Interpreter clause-fold.** `clauses()` splits asks on commas — "a ski lodge with a lobby, a bar and ten rooms" parsed as two clauses and the second *replaced* the building with a lone bar+rooms. At the space-draft site the interpreter now folds comma-sliced program fragments back into the standing building draft by re-parsing the joined clause text (the `imagine` intent carries `clause` for this). A clause with its own building noun still replaces; correction markers ("actually", "instead", "wait") still splice. Verified: the lodge solves to lobby+bar+10 rooms upstairs; "a mountain cabin, actually a bathroom" still replaces.
- **`openKitchen` on the draft.** The qualifier was stripped before `extraRooms`, so "an open kitchen" solved a leaf door instead of a pass — the draft now carries the flag.
- **`levels` counts the loft.** A mezzanine produce slabs + a stair but `levels` stayed 1; now `levelHeightsM[1]` drives it.
- **Stair mesh vs ramp.** The drawn stair is the authored 9-step mesh height-scaled to the slab (steep at 3.6 m climbs — reads as a stair, not a measured stair); the *walkable* ramp is `floorAt`'s honest slope. A parametric riser-count mesh is a candidate refinement.
- **Slab-edge rails are drawn, not furnished.** Railing geometry + colliders derive from `openSlabEdges` (same source — they can't disagree) rather than catalog railing placements; the placed-railing path was removed to avoid doubles.

## 5. Open risks and costs

- **Ten identical lodge rooms.** The guest wing stamps one solved bedroom program per room — honest, stated in the program, but rooms don't vary. A per-room seed pass could vary them.
- **World-lane collision (S6 landed concurrently).** `worldmodel.ts`'s new `worldSpecFromText` claims geography nouns before the space block — and `islands?` is a furnishing noun too ("a chef's kitchen with an island" read as a landmass, prompt 4 lost its spec). The interpreter now carves exactly that case: when `island` is the *only* world anchor and the clause parses as a room, the room wins; every other anchor keeps the world lane's priority ("a mountain village", "a jungle lodge" still generate worlds). The s1–s3 gates' 16–30 honesty check accepts `world` as a buildState — a generated WorldSpec is an honest outcome, not a miss.
- **Interior camera reads the entry room only.** The shot stands just inside the door aimed at that room's heart — the far rooms are walked, not seen. A room-hop ("take me to the kitchen") is unimplemented.
- **Shallow-entry aiming heuristic.** Rooms <3.6 m deep relative to the entry read down their long axis — a judgment call, logged here.
- **Partition walls have no baseboards** and windows never sit on interior walls (per §10.5) — interiors are honest but plain at partition faces.
- **The loft slab's south edge rail** blocks a legitimate "lean out" view — intentional: an unguarded 2.7 m edge isn't honest.
- **`worldmodel.ts`, `world.ts`, `operations.ts`, `master-phase-8.md`, `garmentSpec.ts`** changed/added by concurrent agents this session — untouched here except the interpreter's island carve above. `garmentSpec.ts` is mid-flight and currently the only thing failing `npm run verify`'s build step.

## 6. Proposal for next phase

Per the directive, the natural **S5 is spatial memory + interiors depth**: placement↔entity is already canonical ("the fireplace we put in the bedroom" resolves through `entityId`), and the walk can now traverse two storeys — a climb-aware controller + room-hop navigation would make the walkthrough the review surface the spec intends. S6 (world/site massing — the cliff, the village) remains the honest next frontier after that.
