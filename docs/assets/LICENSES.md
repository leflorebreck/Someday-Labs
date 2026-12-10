# Asset Licenses

Every third-party asset in this repo is recorded here with its source,
license, author and files (spaces.md §6: no real brand marks; CC0 only
for downloaded art).

## Spaces material library (S2)

The interior material library (`MATERIAL_LIBRARY` in
`src/core/spaceSpec.ts` — woods, stones, plasters, concretes, tiles,
fabrics, leathers, metals, glass) is **fully procedural**: each entry
is a tagged PBR parameter set (color, roughness, metalness, texture
grain name, warmth/formality/era/cost tags), and the `texture` values
map to the procedural surface grains in `src/space/render.ts`
(`makeMaterial`). No texture files, HDRIs or meshes were downloaded,
so there is nothing to license this phase.

When a real CC0 texture pack lands (Poly Haven / ambientCG, per §6),
add one row per file:

| Asset | Source | License | Author | Files |
|---|---|---|---|---|
| — none yet — | | | | |

## Entry journey audio (I3)

The three sound cues (§5 Sound: ambient pad, boot tone, arrival wind)
are **original synthesized audio** — generated in-repo by
`scripts/intro-audio-gen.mts` (oscillator + filtered-noise synthesis;
no samples, no downloaded content). Fetched and decoded lazily, only
when the Sound toggle turns on.

| Asset | Source | License | Author | Files |
|---|---|---|---|---|
| Ambient pad | synthesized in-repo (`scripts/intro-audio-gen.mts`) | Original work — © Someday Labs | Devin (Cognition) | `public/assets/intro/pad.wav` |
| Arrival wind | synthesized in-repo (`scripts/intro-audio-gen.mts`) | Original work — © Someday Labs | Devin (Cognition) | `public/assets/intro/wind.wav` |
| Boot tone | synthesized in-repo (`scripts/intro-audio-gen.mts`) | Original work — © Someday Labs | Devin (Cognition) | `public/assets/intro/boot.wav` |
| Share card (Act-3 sunrise frame) | captured from the journey renderer (`?seek=0.37`) | Original work — © Someday Labs | Devin (Cognition) | `public/assets/intro/og-card.png` |
