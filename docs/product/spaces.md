# SOMEDAY — SPACES AND WORLDS
## Devin directive: space and world generation (SWE-2 High)

This directive expands Master Directive Phase 5 (architecture and interiors) and Phase 9 (worlds), and replaces their space and world sections. Everything else in the Master Directive (docs/product/someday.md) still governs. If anything here conflicts with it, stop and ask.

---

## 0. How to Work

- Diagnose before you build. Delete nothing before Phase S0 is approved.
- One PR per phase. Each phase ends at a STOP that needs written founder approval.
- Write each report to docs/reports/spaces-phase-<n>.md.
- Measure every number you report and state the method. Report failures; never tune a bar quietly until it passes.

---

## 1. The Problem

Every space or world request returns the same designated room. Someday can't make new rooms, can't design from a vibe, and can't build new worlds. Spaces are the heart of Someday. Fix the cause, then build the system.

**The goal:** a person describes any space or world, by function, by vibe or with a reference. Someday generates a new, coherent, walkable place that matches it, offers four meaningfully different directions, and lets the person change any part of it while everything else stays put.

**Non-negotiable:** there is no silent fallback to a preset, ever. If Someday can't build what was asked, it shows an honest build state (built, approximation, needs input, failed) and says why.

---

## 2. Diagnosis (Phase S0)

Trace a space request end to end: prompt → interpreter → domain routing → builder → scene → renderer. Find exactly where diversity collapses, and prove it with evidence: file, line, and a failing test.

Check these candidates first:
1. The interpreter maps every space intent to one template ID.
2. The architecture module implements only one preset.
3. A scene or asset cache key ignores the prompt or spec.
4. A route or world loader loads a fixed scene file.
5. A failure or timeout path falls back to the default room without saying so.
6. The spec is generated correctly, but the builder ignores its parameters.

More than one of these may be true. Report all of them.

**Baseline.** Run the 30-prompt benchmark (section 9) on the current build. Record:
- How many distinct spaces come back.
- How many are the legacy room.
- How long each one takes.
- A screenshot of each.

---

## 3. Representation

Spaces and worlds live in ImaginationState as typed specs. The renderer draws from the spec, never the other way around (Contract 3).

**SpaceSpec**
- **Program:** rooms, each with a stable ID, type, target area, ceiling height, level, required adjacencies and function zones.
- **Shell:** footprint polygon, walls (thickness, height, material), floors, ceilings (flat, vaulted, beamed, coffered), openings (doors, windows, skylights) with size, sill height and orientation, stairs, levels.
- **Furnishing:** zones (sleep, lounge, dine, cook, work, bar, bathe, display, circulation) containing objects from the catalog, each with a stable ID, a transform, and parameters.
- **Light:** site orientation, time of day, sun, sky, artificial fixtures (type, position, color temperature in K, intensity, IES profile).
- **Design DNA** (from the Master Directive, extended for spaces):
  - Style lineage, palette, material set, density, proportion and ceiling character.
  - Light mood, with color temperature, contrast and key-to-fill ratio.
  - Texture and ornament level.
  - Era, formality and warmth.
  - All numeric, all within ranges.

**WorldSpec**
- **Site:** terrain source (procedural or real elevation), climate and biome, sky, time and weather, water.
- **Regions:** biome zones, vegetation density and species set.
- **Settlements:** a road and path graph, parcels, and buildings. Each building references a SpaceSpec for its interior and an exterior massing spec.
- **Landmarks and points of interest:** each with a stable ID.
- **Spawn point** for first-person entry.

**Determinism:** the same spec plus the same seed produces the same place, byte for byte.

---

## 4. Pipeline

The LLM proposes typed specs. Validated, deterministic code builds them. This is a Master Directive principle.

1. **Interpret.** Turn the prompt and any references into a typed SpaceSpec or WorldSpec draft: program, Design DNA and site.
   - The interpreter always returns a spec, or a needs-input question. It never returns a template ID.
2. **Validate.**
   - Check areas, adjacency satisfiability, dimension ranges and Design DNA ranges.
   - Repair what's repairable and log each repair.
3. **Solve the layout.** Deterministic and seeded.
   - **Single room:** derive the footprint from area and the aspect ratio implied by the vibe. Place openings by orientation and function. Then lay out the function zones.
   - **Multi-room:** use a constrained-growth floor-plan solver. Rooms grow from seeds on a grid, respecting target areas and the adjacency graph, followed by a corridor and connectivity pass. Lopes et al. 2010 is the reference method; propose an alternative in S0 if you have a better one.
   - **Buildings:** derive exterior massing from the plan and the style (roof form, facade rhythm, window-to-wall ratio).
4. **Build the shell.** Procedural walls, floors, ceilings, openings, trim and stairs, with real thicknesses and real reveals at openings.
5. **Furnish.** A rule-based placement solver:
   - Wall affinity, focal points (fireplace, view, bar), conversation groups, clearances, rugs that anchor groups, lighting layers (ambient, task, accent), and decor density from Design DNA.
6. **Materialize.** Map Design DNA to PBR materials from the tagged library (section 6).
7. **Light.**
   - Sun and sky from orientation and time.
   - Fixtures from the light mood.
   - Rect area lights, IES profiles and light probes.
   - Baked irradiance or progressive lightmaps after generation where the tier allows.
8. **Compose the world** (WorldSpec only):
   - Terrain: procedural noise plus hydraulic erosion, or real elevation (USGS 3DEP).
   - Biome materials and instanced vegetation scatter.
   - Water.
   - Road graph, parcels and buildings.
   - Landmarks.
   - Sky, time and weather.
   - Chunked streaming with LODs and impostors.
9. **Render and enter.** Real-time 3D in the single live viewport, with first-person walking, collision from walls and furniture, and doors that open.

**Four directions.** One prompt returns four directions that differ in layout, in Design DNA and in seed, not just in color. Each direction is labeled in a few plain words (*Warm and low*, *Bright and open*).

---

## 5. Vibe Intelligence

A vibe is a set of numbers, not a mood board.

1. **Vibe library.** Write 40 anchor vibes, each fully specified as Design DNA: materials, palette, light mood, density, proportions, ceiling character, era and signature objects. Examples:
   - *speakeasy*: low ceiling, dark walnut and brass, 2200 K pools of light, high density, no windows.
   - *Scandinavian morning*: tall ceiling, white oak and linen, big east glazing, 5600 K daylight, low density.
   - *alpine lodge*, *Kyoto tea house*, *brutalist gallery*, *Mediterranean courtyard*, *1970s conversation pit*, *Parisian salon*, *desert modern*, *Art Deco lobby*.
   - Cover hospitality, residential, retail, workplace, wellness and fantasy.
2. **Interpolation.** Any vibe the person names maps to a weighted blend of anchors plus explicit overrides. "Japandi with a little speakeasy" is a real blend, not one or the other. Novel vibes must still produce a full, valid Design DNA.
3. **References.** Images the person attaches are run through the Master Directive's reference intelligence:
   - Extracted: palette, materials, light temperature and direction, density, proportions and ceiling character.
   - Recorded as provenance on the Design DNA.
   - Style is fair game. Logos, marks and copyrighted artwork never are.
4. **Vibe edits** ("moodier", "more light", "make it feel expensive") are relative moves in Design DNA space. They change only the parameters they imply.

---

## 6. Assets

**Parametric interior catalog.** Expand the concept catalog (src/core/catalog.ts and chairAssembly) to 60 parametric concepts. Each takes Design DNA, so one concept produces many styles: leg profile, proportions, edge detail and material.

Minimum set:
- Beds, nightstands, sofas, sectionals, lounge chairs, dining chairs, stools.
- Dining, coffee and side tables; desks.
- Shelving and bookcases, consoles, wardrobes.
- Kitchen runs and islands, appliances, bar counters and back bars.
- Bathtubs, vanities, showers.
- Fireplaces, rugs.
- Pendants, floor lamps, sconces, chandeliers.
- Curtains and blinds, plants and planters, framed art, mirrors.
- Columns, beams, stairs, railings.

**Material library.** 80 PBR materials from CC0 sources (Poly Haven, ambientCG): woods, stones, plasters, concretes, tiles, fabrics, leathers, metals, glass and terrain. Each is tagged with warmth, roughness band, formality, era and cost tier, so Design DNA can select them.

**World assets.** CC0 vegetation and rock sets, instanced. Use real elevation data (USGS 3DEP, public domain) wherever a real place is named.

**Hero one-offs.** The image-to-3D MeshProvider (already approved in principle) handles items the catalog can't make. It's gated on billing confirmation and never on the critical path.

**Licenses.** Record every asset in docs/assets/LICENSES.md with its source, license, author and files. No real brand marks.

---

## 7. Editing and Identity

Every operation from the Master Directive works on spaces and worlds, through ImaginationState, with revision numbers (Contract 1).

**Typical edits**
- "Add a reading nook by the window."
- "Open the kitchen to the living room."
- "Move the bar to the center."
- "Make the ceiling taller."
- "Swap the oak for walnut."
- "Make it night."
- "Put a café on that ridge." This is *build X in place Y*, and it must execute reliably.
- "Add a second floor."
- "Make the village bigger."

**Identity rules**
- Rooms, objects, buildings and landmarks keep their IDs across edits.
- **Zero untargeted drift.** An edit to one element leaves every other element's transform, parameters and materials unchanged. A test asserts this.
- Direct manipulation (drag, resize, rotate) and natural language edit the same spec.
- Undo and redo work across both.

---

## 8. Experience Rules

1. **Plain-language requests:** "a cozy bar," "my studio apartment but warmer," "a hotel lobby above the clouds."
2. **First result fast**, then refinement streams in. Never a blank wait. Show the shell first, then furnishing, then light.
3. **Honest progress and honest states.** Never show the legacy room as a stand-in.
4. **Enter any space** in first person (the user's own view, no third person). Walking speed is human, and the eye height is 1.6 m.
5. **Real scale cues** everywhere: doors are 2.0–2.1 m, counters 0.9 m, ceilings at real heights.
6. **The legacy room** survives only as a sample the person explicitly picks. It is never a fallback, never a default, and never a routing target.

---

## 9. The 30-Prompt Benchmark

Commit these prompts to eval/spaces/benchmark.json and run them every phase.

**Single rooms (10)**
1. A cozy reading room with a fireplace.
2. A speakeasy bar for 30 people.
3. A Scandinavian bedroom with morning light.
4. A chef's kitchen with an island.
5. A spa treatment room.
6. A minimalist home office.
7. A 1970s conversation pit.
8. A Kyoto tea room.
9. A luxury hotel bathroom with a soaking tub.
10. A record shop.

**Vibe-only (5)**
11. Moody, warm, expensive.
12. Bright, calm, coastal.
13. Brutalist but soft.
14. Like a ski lodge at midnight.
15. Japandi with a little speakeasy.

**Multi-room and buildings (8)**
16. A two-bedroom apartment with an open kitchen.
17. A boutique hotel lobby with a bar and a library.
18. A café with a back patio.
19. A mountain cabin with a loft.
20. A gallery with three connected rooms.
21. A small restaurant with an open kitchen.
22. A glass house on a cliff, facing east.
23. A ski lodge with a lobby, a bar and ten rooms.

**Worlds (7)**
24. A mountain village at night in the snow.
25. A desert oasis town.
26. A floating archipelago at sunrise.
27. A coastal town on cliffs.
28. A forest with a hidden tea house.
29. A future city with gardens on every roof.
30. Telluride's box canyon with a new hotel on the ridge.

---

## 10. Quality Bars

The founder runs the human-rated bars with people who haven't seen Someday.

1. **Distinctness (automated).**
   - Compute a layout signature for every benchmark result: room graph, footprint hash, material set, light mood.
   - Pass: zero pairs above the similarity threshold set in S0, and zero results that are the legacy room.
2. **Prompt fidelity.** The first direction matches the request for 8 of 10 sampled prompts. All four directions together match for 10 of 10.
3. **Vibe match.** Shown a space plus four vibe words, 4 of 5 people pick the right vibe, on 8 of 10 vibe prompts.
4. **Directions differ.** For each of 5 prompts, 4 of 5 people describe the four directions as four different places.
5. **Plausibility (automated), 100% of results:**
   - Every room is reachable.
   - Door clear width is 80 cm or more, walkways 90 cm or more.
   - No interpenetrating objects; everything sits on a surface.
   - Windows sit only on exterior walls, and stairs meet code-like rise and run.
6. **Edit drift (automated).** Zero untargeted drift across a 50-edit script.
7. **Realism.** The Master Directive bar: 70% of interior frames read as plausible photographs.
8. **Speed.**

   | Result | Target |
   |---|---|
   | First single room visible | 10 s or less (p50) |
   | Multi-room building | 20 s or less (p50) |
   | World first view | 15 s or less, then streaming |
   | Parametric edits | 1 s or less |
   | Direct manipulation | 100 ms or less (p95) |

   Measure on real devices; the founder runs the script.
9. **Walk.** First-person walking at 60 fps on the High tier and 30 fps on Medium, with no clipping through walls.

---

## 11. Build Order

Every phase ends at a STOP.

**S0 — Diagnosis and architecture.** Deliver:
- The root cause or causes, with evidence.
- The baseline benchmark.
- The SpaceSpec and WorldSpec schemas.
- The solver choice, with a recommendation.
- The asset plan with licenses and any costs.
- Interpreter cost per request and quota risk. The earlier work hit the shared free-tier Gemini key, so propose separate keys and caching.

**STOP.**

**S1 — Unblock.**
- Remove every silent fallback.
- Route all space requests through interpret → validate → build.
- Generate single rooms of any type from a spec: shell, openings, furnishing from the existing catalog, materials from Design DNA.
- Honest build states.
- Pass: distinctness on prompts 1–15, and zero legacy-room results.

**STOP.**

**S2 — Vibe.** Deliver:
- The vibe library and interpolation.
- The material library.
- Lighting rigs.
- Reference extraction.
- Four distinct directions.
- Pass: the vibe-match and directions-differ bars.

**STOP.**

**S3 — Furnishing.** Deliver:
- The 60-concept parametric catalog.
- The furnishing solver.
- Pass: plausibility at 100% on single rooms.

**STOP.**

**S4 — Buildings.** Deliver:
- Program graphs and the floor-plan solver.
- Levels and stairs.
- Exterior massing.
- Walkable doors.
- Pass: prompts 16–23.

**STOP.**

**S5 — Editing.** Deliver:
- Every typical edit in section 7.
- *Build X in place Y*.
- Direct manipulation parity.
- Pass: the zero-drift test.

**STOP.**

**S6 — Worlds.** Deliver:
- Terrain, biomes, vegetation, water, sky, time and weather.
- Settlements and landmarks.
- Streaming.
- First-person entry.
- Pass: prompts 24–30.

**STOP.**

**S7 — Realism and speed.** Deliver:
- GI and lightmaps, a material pass and post-processing.
- Tier tuning.
- Pass: the realism, speed and walk bars, measured on real devices.

**STOP.**

**S8 — Verification.** Run the full benchmark and every bar. Attach a screenshot grid of all 30 results, four directions each. Open an issue for each failure with a proposed fix.

**STOP.**

---

## 12. Rules

1. Diagnose first. Fix the cause, not the symptom.
2. No silent fallback to any preset, anywhere.
3. The LLM proposes specs; deterministic code builds them. Never let the model emit geometry directly.
4. ImaginationState is the single source of truth. Representations are rebuilt from state (Contract 3).
5. No general-purpose engine rewrites. Extend the existing modules, and justify anything new in the report.
6. No new paid services, keys or asset purchases without approval. List the costs in S0.
7. Keep main green: typecheck, lint, tests and the existing verify script. Add the benchmark and the drift test to CI.
8. Every gate needs written founder approval.

---

## 13. Report Format (each phase)

1. What shipped, in three sentences.
2. A benchmark screenshot grid for the prompts the phase covers.
3. Results against each bar touched in the phase, with the method stated.
4. Deviations from this directive, with reasons.
5. Open risks and costs.
6. The proposal for the next phase.

---

SOMEDAY LABS: SPEAK IT INTO EXISTENCE. LITERALLY.
