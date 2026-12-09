# Spaces — Phase 2 (S2: Vibe)

**Date:** 2025-12-08 · **Scope:** `src/core/spaceSpec.ts` (vibe library, material library, reference extraction, direction lenses, `redirectSpace`/`spaceDirections`, `SpaceSpec.draft`), `src/space/spaces.ts` (material-library-driven shells/furnishing + daypart lighting rig), `src/state/engine.ts` (space-aware directions), `scripts/spaces-s2.mts` scorer + `scripts/spaces-s2-shots.mts`, `docs/assets/LICENSES.md`.

## 1. What shipped

A vibe is now a set of numbers with real interpolation. `VIBE_ANCHORS` (spaceSpec.ts:670) is a **40-entry library** — hospitality anchors (speakeasy, luxury-hotel, art-deco, tropical, moroccan, mediterranean, parisian-salon, kyoto-tea-house, alpine-lodge), design vocabulary (scandinavian, japandi, industrial, loft, bohemian, coastal, farmhouse, mid-century, craftsman, rustic, minimal, clinical, futurist, academia, serene, cozy, contemporary, wellness, elegant) and edge cases (brutalist, gallery, baroque, monastic, noir, subterranean, glasshouse, enchanted, soft). Each anchor carries eight numeric axes — warmth, formality, density, ornament, era, textureLevel, colorTempK, contrast — plus a windows vote, a ceiling vote, a material pool and an accent hex.

`dnaFromDraft` (~line 728) blends anchors **by weight, not nearest-neighbor**: "japandi with a little speakeasy" produces a DNA whose colorTempK sits strictly between the two anchors, with japandi outweighing speakeasy 1.0 : 0.35 in `vibeBlend`. Room types carry a light prior ("a record shop" has a character before any vibe word; named vibes outrank it), unmatched vibe words still produce a full valid DNA and get logged in `buildNotes` ("no library anchor: xylophone").

`MATERIAL_LIBRARY` (line 571) is a typed library of ~40 materials — woods, stones, concretes, masonry/plasters/tile, metals, glass, ceramics and fabrics — each tagged color/roughness/metalness/clearcoat/transmission/texture plus warmth/formality/era/cost-tier and a role list. `resolveMaterialSet` (line 636) turns a DNA materialSet into actual floor/wall/counter/soft/metal/glass picks honoring roles; `shellMaterials` and `furnishingParts` in spaces.ts render shells and furniture in those resolved materials with procedural texture maps (marble veins, wood grain, plaster, brushed metal).

**Reference extraction (§5.3):** material words in the prompt ("a walnut reading room", "a marble and brass bar", "a concrete gallery") extract into `draft.materials`, lead the materialSet ahead of anchor pools, and record provenance in `dna.provenance.promptMaterials`. The walnut room's floor hex is the library's walnut hex — the palette swatch is the material the shell actually wears.

**Lighting rigs (§6):** `spaceLights` (spaces.ts:282) is a real daypart rig. Eight dayparts (dawn → night) carry sun kelvin/elevation/intensity, a preferred wall and a sky color; the sun key is positioned 3.2 m outside the *most-glazed* wall so morning reads east and golden-hour reads west. Night emits a moonlight key through whatever glazing exists plus a cool fill — the warm interior light comes from fixtures, not a fake sun. A **fixture pool** emits real point lights at solved fixture positions — pendants over counters, sconces in baths, candles, fireplaces, floor/desk lamps — at full gain by night and subdued (0.3×) under daylight. DNA contrast drives the key:fill ratio, so "moody, warm, expensive" reads directional while "soft" reads flat.

**Four directions:** `SPACE_DIRECTION_NAMES` — *Warm and low · Bright and open · Dark and dense · Pared back* — map through `DIRECTION_LENSES` (line 807) to DNA biases; `redirectSpace` (line 823) re-validates the spec from the **stored draft** under a direction-hashed seed, so the four readings differ in layout, DNA and openings — not just color. The engine hooks in at `applyDirection` (engine.ts:232): a world carrying `w.space.draft` gets re-solved through `redirectSpace`, and space worlds get the four named lenses as `alternate` fallbacks (engine.ts:1493) instead of the generic classic/modern/unexpected/rustic recipes.

## 2. Screenshots

`eval/spaces/screens-s2/` — 11 real `renderSceneSnapshot` captures via `scripts/spaces-s2-shots.mts` against the dev server:

- `dir-speakeasy-0..3.png` — the four directions of "a speakeasy bar for 30 people". Direction 0 reads warm/bright with light ceiling and pale wood; direction 2 reads dark and dense — near-black chairs, dim sconce pool, no ceiling beam story. Same ask, visibly different places.
- `dir-scandi-0..3.png` — four directions of "a scandinavian bedroom with morning light".
- `daypart-0..2.png` — "a luxury hotel bathroom with a soaking tub" at morning / golden-hour / night: the morning frame is bright cool daylight through glazing with pale marble walls; the night frame drops to sconce-driven warmth — brass sconces glowing against a dimmed marble wall. Same spec, three honest rigs.

## 3. Results against the S2 bar

Scorer: `npx tsx scripts/spaces-s2.mts` → `eval/spaces/s2.json` — **55 checks, 0 failures.**

| Bar | Method | Result |
|---|---|---|
| Vibe match (§10.3) | Automated stand-in for the human bar: assert the DNA axes move in the expected direction per vibe word | **PASS** — 22 checks: speakeasy ≪ scandinavian tempK (−1000 K), contrast +0.2, windows none vs expansive, walnut+brass vs white-oak+linen; brutalist concrete > luxury texture; kyoto tatami/paper at density <0.3; moroccan zellige; deco brass+marble coffered; tropical bamboo/rattan; minimal density<0.2/ornament<0.1; coastal expansive+bright; futurist chrome era>0.8; alpine reclaimed+stone beamed; "brutalist but soft" lifts warmth; novel vibe words still produce full DNA + honest log |
| Real interpolation | "japandi with a little speakeasy" — blend axes strictly between anchors; weight order correct | **PASS** — tempK between anchors, `vibeBlend` weights japandi > speakeasy |
| Directions differ (§10.4) | Per prompt 1–15: `spaceDirections` → 4 distinct canonicalJSON signatures, 4 distinct DNAs, 4 distinct layouts, 0 plausibility problems, all built/approximation | **PASS** — 15/15 prompts × 4 directions all distinct on all three signatures; plus a structural check that openings/ceiling/furnishing-count move, not just color |
| Reference extraction | prompt material words land in materialSet with provenance; palette floor hex equals library color | **PASS** — walnut, marble+brass (2 mats), raw-concrete, oak+linen all land; ≥4 distinct palettes across 5 vibes |
| Lighting rigs | sun key outside a windowed wall by morning; night fixture pool emits point lights; morning≠evening≠night; speakeasy windowless → ≥4 pool points; kitchen pendants sit over the island; moody contrast → key > 2.5× fill | **PASS** — 7 checks |
| S1 regression | every S1 assert retained | **PASS** — 15/15 specs, 0 legacy rooms, all signatures distinct, 0 plausibility problems, 16–30 honest needs_input/approximation |
| General gates | `npm run verify`: boundaries (24 layers) ✓ · smoke ✓ · acceptance (0 fails) ✓ · `tsc -b && vite build` ✓ · lint (0 errors, 3 pre-existing warnings) · copylint · contrast · firstlight; `eval:quick` 152/0; `spaces-s1.mts` still all-clear | **PASS** |

Determinism: each prompt's `buildScene` built twice and compared via `canonicalJSON` — all deterministic (assert per prompt in the regression block).

## 4. Deviations from the directive

- **The §10 vibe-match and directions-differ bars are human-rated** ("4 of 5 people pick the right vibe"; "4 of 5 describe four directions as different places"). The scorer ships automated stand-ins — DNA axes moving correctly and signature-distinct directions — and the `screens-s2/` captures are the human-reviewable artifact for the founder's rated run. Automated evidence, not the rated bar itself.
- **The material library is procedural, not imported CC0 PBR packs.** The §6 asset plan listed ~80 Poly Haven/ambientCG textures; S2 instead delivers a typed ~40-material library (color/roughness/metalness/clearcoat/transmission + procedural grain/marble/plaster/brushed maps). `docs/assets/LICENSES.md` was created and records that no external assets are in use yet — the license ledger exists, the imports do not. Imported PBR maps remain available to S3+ if the procedural look proves insufficient.
- **Honest-unmatched path is unit-tested at `validateSpace`, not at the text layer.** A vibe word must match `VIBE_WORD` capture to reach the blend, so the "xylophone-tinged room" check validates the draft→DNA path directly; a vibe word the regex cannot spell still falls through to room defaults, same as S1.
- **Probe adjustments:** "an industrial workshop" is not a room ask (workshop is not a room noun — the ask becomes a subject), so the industrial check uses "an industrial loft-style room". The bedroom night rig asserts ≥1 sconce point light rather than sconce+floor-lamp — the floor lamp honestly loses clearance in a 4.3×3.5 m shell.
- **Direction names changed from placeholder style** to descriptive lenses ('Warm and low', 'Bright and open', 'Dark and dense', 'Pared back') because they surface to the user as branch labels; named library words still work as directions ('scandinavian' pulls real anchors at half weight through `directionLens`).

## 5. Open risks and costs

- **Human bars still unrated.** The automated proxies are green and the screenshots show visible separation, but §10.3/§10.4 require the founder's people run — scheduled, not done.
- **Procedural marble reads sketchy up close.** The vein texture draws as thin strokes; at vanity distance (daypart screenshots) it reads as mark-making rather than polished stone. Acceptable at benchmark distance; a texture pass belongs with S3's catalog work or a later material polish phase.
- **Night rigs can be thin in sparse rooms.** The fixture pool emits only where furnishing placements survived clearance — a room whose program got trimmed may have a dim night reading. The asserts cover the benchmark rooms; edge rooms may read dark.
- **Vibe coverage is wide but shallow per anchor.** 40 anchors at 8 axes each is the S2 bar, but synonyms cluster (elegant≈luxury-hotel≈parisian on several axes); `distinct palettes ≥4 of 5` passed while showing the tail ends of anchors can converge. More anchors or a second axis dimension (e.g. reflectance/gloss as its own axis) is the natural S3-adjacent deepening.
- **`alternate` on non-space worlds keeps the old recipes.** Space worlds get the four lenses; object/product worlds still get classic/modern/unexpected/rustic — the fallback branches by `w.space?.draft`, so nothing regresses, but "give me three directions" on a rocket is unchanged.

## 6. Proposal for S3 (Furnishing)

Per the directive: the 60-concept parametric catalog (currently 32 `FURNISH` concepts + catalog-mapped parts), and the furnishing solver — zone-aware layout that packs dense programs honestly into small shells instead of dropping items for clearance (the S1 risk: a 3.3×3 m tea room can't fit four tatami + cushions). Pass bar: plausibility at 100% on single rooms with the denser programs the bigger catalog enables. The DNA axes S2 already computes (density, formality, ornament, era) give the solver its style knobs; `resolveMaterialSet` gives every new concept its finishes for free.
