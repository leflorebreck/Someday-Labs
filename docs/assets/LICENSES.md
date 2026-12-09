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
