# Vibe interpretation + world realism pass

Founder complaint addressed: "the worlds don't really look real. There is no
real interpretation to the worlds based off of the vibe."

## What shipped

**Vibe → spec, not tint** (`src/core/worldmodel.ts`)
- `WorldVibe` — a bounded, validated vector on `WorldSpec` (relief character,
  fog density/color/height, palette saturation/value, vegetation density,
  dead-vegetation bias, weather/time suggestions). No universal schema; absent
  vibe = identity vector, never invented.
- `VIBE_VOCAB` + `vibeVector(text)` — pure utterance→vector mapping. Words
  compose multiplicatively; unknown words fall through to the seed. Up to 10
  verbatim words are kept on the spec for honesty/debugging.
- Resolved at spec build (`worldmodel.ts:539+`) and on every preset
  (`presets.ts` `withVibe`) — presets keep their explicit weather/time.

**World consumers** (`src/world/`)
- `terrain.ts` — vibe reshapes the height field: `relief` scales amplitude,
  ruggedness changes the noise character; every derived cache keys on the vibe
  signature so vibes produce *different worlds*, not tinted clones.
- `vegetation.ts` — `veg` scales density (0–3x), `dead` biases dead/sparse
  species; instanced sub-canopy detail + undergrowth scatter.
- `view.ts` (largest delta, ~280 lines) — fog character, sky/sun character,
  aerial perspective on distant relief, slope-based material blending,
  ground-detail breakup.
- `materials.ts`, `water.ts` — palette family + water presence hooks.

## Gate

`npx tsx scripts/vibe-check.mts` — **58/58 green**:
- ≥6 vibe phrases produce measurably different spec fields (asserted, not
  eyeballed): desolate→sparse/rugged, lush→dense/rolling, majestic→amp 210 vs
  base 140.
- Determinism: same prompt+seed → same world. Composition cases pass.
- Perf budget holds: tile gen 119ms < 900ms, veg pass 28ms < 300ms, instance
  budget 408 < 3000, **fixture-light budget (8) preserved**.
- npm test, tsc -b, boundaries all green.

## Evidence

`docs/screens/vibe/` — 20 shots: same camera framing across vibe phrases so
the difference is legible, plus vegetation/terrain detail close-ups.
`scripts/vibe-shots.mts` reproduces them; `vibe-probe.mts` inspects live specs.

## Honest gaps

- Vocabulary is a table, not language understanding — unlisted vibes silently
  get the identity vector (the world still builds; it just doesn't lean).
- Vegetation silhouettes are improved instancing, not new geometry systems —
  closer-range shots will still read stylized.
- Weather stays cheap (fog/atmosphere) — no real particle rain/snow yet.
- The eval JSONs for s1–s8 were regenerated because vibe is now part of the
  spec hash inputs (expected — content changed, not regressions).
