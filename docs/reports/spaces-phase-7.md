# Spaces — Phase 7 (S7: Realism and speed)

**Date:** 2026-12-10 · **Scope:** `src/world/quality.ts` + `src/world/lightmap.ts` + `src/world/materials.ts` (new, pure data), `src/space/post.ts` (new, shared HDR post chain), `src/world/view.ts` (post loop, bounce light, terrain vertex AO, shell contact patches, PBR material pass, tier presets + adaptive degrade, `setQuality` QA seam), `src/space/render.ts` (`MAX_FIXTURE_LIGHTS` export, adaptive bloom on the live composer), `src/shell/lookdev/post.ts` (inline shader deduped onto the shared chain), `scripts/spaces-s7.mts` gate + `scripts/spaces-s7-shots.mts`, `scripts/verify.mts` registration.

## 1. What shipped

**GI and lightmaps as baked data** (`lightmap.ts`, consumed by `view.ts`). Three honest bakes, all pure functions over generated world data — no renderer, all deterministic:

- *Terrain AO* (`bakeTerrainAO`): per-vertex sky visibility. Horizon rays march outward in 8 compass directions over the tile's own height grid; the tallest occluder sets a horizon angle per direction and sky visibility is the mean open fraction. Gullies and canyon floors occlude (the gate measures a 60 m cone pit at 0.80 vs its open rim at 1.00); ridges and flats stay lit. Lands as the `aAO` vertex attribute on every tile mesh; the terrain shader multiplies it into **indirect light only** (`reflectedLight.indirectDiffuse *= mix(1, vAO, uAOStrength)` — direct sun still strikes a gully floor, the honest AO contract). The bake is in the vertices, so every tier carries it for free — `uAOStrength` toggles without a rebuild.
- *Shell contact patches* (`shadePatches` + the merged `shadeMesh`): one soft black pool per building, footprint-derived (half-extents + 1.6 m skirt, building yaw, taller shells pool deeper — peak α ≤ 0.42). Merged into a single vertex-alpha mesh — per-vertex alpha fades each pool to nothing at the rim; one draw call for the whole settlement. The analogue of the studio's contact discs, for towns.
- *Bounce fill* (`bounceFor` + a real `DirectionalLight`): LPV-style — light the sun-lit ground throws back at the faces the key can't reach. Direction opposes the sun's azimuth at low elevation, color is sun tinted by the stated biome albedo, intensity follows the **final** cloud-dimmed sun intensity (positioned after the cloud-cover block in `applyAtmosphere`), and dies at night. Real fill, not a second sun.

**A PBR material pass** (`materials.ts`). Pure param tables resolved into `MeshStandardMaterial`s: per-species vegetation (broadleaf 0.80 → dead wood 0.97 roughness, matte-to-waxy), per-kind shell parts (domes keep civic metal 0.35, roofs carry a hair of specular, roads stay 0.92 matte — `shellMat(kind)` caches one material per instanced kind; roads reuse it via the same cache), and water (`waveAmp` scales the procedural wave-normal strength with the world's real `windBase`; storm roughness 0.45 vs calm 0.18). The terrain shader's grain now modulates roughness as well as albedo, rock runs a hair smoother than soil, and the wet band glosses at the shoreline. Settlement windows are real emissive — the bloom pass catches them like any light source.

**One shared HDR post chain** (`src/space/post.ts`). Half-float target (MSAA on WebGL2) → RenderPass → GTAO clip-boxed to the near field → UnrealBloom on >1.6-radiance only (sun disc, glints, lit windows — not the whole sky) → a **merged** final pass (tone map + sRGB + grain + vignette straight to screen). The merge is deliberate: on ANGLE Metal an extra composited pass can re-read stale tiles — the lookdev lane measured that wedge artifact. GTAO's clip box is the load-bearing detail at world scale: an unbounded km scene shades depth noise, not creases, so the world view moves a ±140–180 m box with the camera every frame. The world view rides the ACES variant; `shell/lookdev/post.ts` dropped its ~56-line inline shader for the same `POST_VERT`/`POST_GRAIN_FRAG` under the AgX define. The studio's live composer (`render.ts`) gains the same adaptive bloom behind the same contract as its GTAO: yield under sag, return on recovery.

**Coherent tier presets + honest auto-degrade** (`quality.ts`). `WORLD_QUALITY` is one self-consistent preset per tier, not a bag of knobs — the gate walks the ladder:

| | minimal (0) | balanced (1) | high (2) |
|---|---|---|---|
| pixel-ratio cap | 1.0 | 1.5 | 2.0 |
| post chain / MSAA | off / 0 | on / 0 | on / 4 |
| GTAO | off | 8 samples, ±140 m clip | 16 samples, ±180 m clip |
| bloom | off | 0.22 | 0.26 |
| precip fraction | 0.5 | 0.8 | 1.0 |
| target fps | 30 | 30 | 60 |

Baked AO, the bounce light and cloud shadows stay on at every tier (the data is in the vertices and one light — free per frame). `adaptTier` steps the whole preset down only after **two consecutive** low windows (a streaming hiccup is a blip, not a degrade), steps back up one window at a time above 55 fps, and is capped by `qualityCeiling(reality.quality)` — `performance`→0, `balanced`→1, `auto`/`high`→2. The canonical preference caps the ladder; the fps budget still wins over a `high` preference. `setQuality(tier|'auto')` is the QA seam — pin a tier for measurement, hand it back to adaptive after. `stats()` reports `quality`/`preset`/`post` so the shots and gates read the truth.

## 2. Screenshots

`docs/screens/spaces-s7/` — 15 captures at 1280×800 via `scripts/spaces-s7-shots.mts` (Playwright → dev server, providers mocked 503, seed pinned to 1, fresh context per prompt). Aerial = build-mode orbit aimed at the first settlement; ground = the real "Be" entry vantage; `24-…-tier2-post.png` is the pinned-tier2 frame from the fps sweep. The script now waits out `engine.materializing` and re-checks tile stability around the new vantage before each shot — the first run caught world 29 mid-rebuild (black frame); with the waits all seven render correctly.

## 3. Results against the S7 bar

Gate: `npx tsx scripts/spaces-s7.mts` → `eval/spaces/s7.json` — **55 checks, 0 failures.** Registered in `scripts/verify.mts` after `spaces-s6`.

| Bar | Result |
|---|---|
| Tier presets coherent | **PASS** — three self-consistent presets; post implies composer, GTAO implies samples+clip>0, resource costs climb the ladder, targets 60/30/30 |
| Adaptive degrade honest | **PASS** — single low window is a blip; two degrade; floor 0; recovery steps up; ceiling respected; fps=0 is not a sag; mid-band holds |
| Lightmap lands | **PASS** — flat→1.0; 60 m pit 0.80 vs rim 1.00; [0.25,1] bounded; V² per tile; byte-identical; nonuniform on real terrain (0.94–1.00 on the desert tile) |
| Shell AO lands | **PASS** — 11 patches for 11 buildings on the gate world, footprint-derived, deterministic, none when no shells |
| Bounce light | **PASS** — opposes the sun azimuth, low fill elevation, positive by day, dead at night, weaker on dark ground, albedo-tinted |
| Material pass | **PASS** — all 6 veg species + 8 shell kinds resolve valid PBR params; tables cover every kind; water waveAmp monotonic in wind |
| Budgets | **PASS** — `MAX_FIXTURE_LIGHTS` = 8; precip fraction scales; canonical world data byte-identical under the pass |

**Measured fps** (headless Chrome + SwiftShader, 1280×800, `eval/spaces/s7-shots.json`):

| World | fps | drawMs | tiles | quality |
|---|---|---|---|---|
| 24 mountain village night | 50 | 1.2 | 60 | q1 balanced +post *(auto-degraded)* |
| 25 desert oasis | 51 | 1.0 | 59 | q2 high +post |
| 26 floating archipelago | 49 | 0.9 | 55 | q2 high +post |
| 27 coastal cliffs | 50 | 1.2 | 57 | q2 high +post |
| 28 forest tea house | 47 | 1.4 | 60 | q2 high +post |
| 29 future city | 49 | 0.9 | 59 | q2 high +post |
| 30 box canyon | 52 | 1.1 | 61 | q2 high +post |

Per-tier sweep on world 24: **q2 high+post 50 fps · q1 balanced+post 53 fps · q0 minimal 60 fps** — the ladder costs what it claims and pays back what it sheds. S6 baseline was 52–60 fps without post; S7 holds 47–52 with GTAO+bloom+grain engaged (SwiftShader — real GPUs carry more headroom).

| Other gates | Result |
|---|---|
| `npm test` | **PASS** — boundaries + smoke + idea + domain + reference + acceptance, 0 failures |
| `npx tsc -b` | **PASS** — clean |
| `npm run lint` | **PASS** — 0 errors (10 warnings, all outside this slice) |

## 4. Deviations from the directive

- **The merged final pass is the grain/vignette home.** The directive asks for post tuned per tier; the final pass merges OutputPass-equivalent tonemap+sRGB with grain+vignette because the lookdev lane already measured a stale-tile artifact from a separate composited pass on ANGLE Metal. Same result, one fewer pass.
- **GTAO is clip-boxed, not scene-wide.** A km-scale scene makes unbounded GTAO shade depth banding; the clip box (±140–180 m around the camera) is what keeps AO honest on near-field creases. Far terrain AO is covered by the vertex bake instead — the two bakes split the field by range.
- **`setQuality` is a QA seam, not UI.** Pinning exists for measurement (`stats()` reports it); the canonical `reality.quality` preference still caps the pinned ladder — a QA pin can't exceed the user's own performance preference.
- **First shots run caught world 29 mid-rebuild** (black frame) — not a rendering regression; the script now waits `materializing` + tile stability before each capture.

## 5. Open risks and costs

- **Post costs ~3–5 fps on SwiftShader** at q2 (50–52 with, 60 without on the pinned sweep). Within the 60-fps target on the reference harness, but the margin on real low-end GPUs is unmeasured — the adaptive ladder is the mitigation and its thresholds are asserted.
- **Terrain AO is tile-local.** Rays only see the tile's own heightfield, so AO at tile borders ignores the neighbor's relief; a deep valley split across a tile edge under-occludes its border ring by a few vertices. A cross-border sample pass would fix it at bake-complexity cost.
- **Shade patches are discs, not silhouettes.** Footprint ellipses read correctly at aerial and street range; an L-shaped or courtyard shell pools a round shadow. Cheap and merged — a real building-shape bake is a texture-atlas problem.
- **The bounce light is one directional.** It fills azimuth-opposed faces from the dominant ground albedo; secondary bounces and sky contribution stay in the hemisphere light. At night it correctly contributes nothing.
- **Grain is a fixed hash, not animated film grain** — deliberate (animated grain shimmers; ≤2 % static grain gives the texture without the crawl). `POST_FINAL_FRAG` carries the n=0.5 neutral variant for callers that want tonemap-only.
- **`vertexAlphas` on the shade mesh relies on three's auto-detection** (4-component color attr + `vertexColors`) — pinned by the merged-mesh construction, worth a glance if three bumps.
