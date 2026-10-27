# Photographic-realism gate — scored rubric

Six scenes × wide/mid/macro, before vs after. `scripts/realism-shots.mts`
captures the same geometry, camera and lighting each run; `before/` is the
pre-pass baseline, `after/` is current raster, `traced/` is the R1
path-traced photo capture (`npx tsx scripts/realism-shots.mts traced`).
Reference photographs are in `reference/` with provenance in
`REFERENCES.md`.

## Rubric (0–2 per dimension)

| Score | Meaning |
|---|---|
| 0 | Absent, wrong, or actively distracting |
| 1 | Present but visibly artificial / weak |
| 2 | Reads plausibly at this distance |

Dimensions: **AO** (ambient occlusion in creases/junctions) · **CS** (contact
shadows grounding objects) · **MV** (micro-variation: texture, roughness,
imperfection) · **EB** (edge bevels/transitions — no razor-sharp CG edges) ·
**RF** (reflections/specular response believable for the material) ·
**EC** (exposure + color — nothing clipped, hues plausible) · **SC** (scale
cues — texture frequency matches real dimensions, object size legible).

Macro shots weight MV/EB/SC hardest; wide shots weight AO/EC. Max 14.

## Scores — before → after

| Scene·distance | B | A | Δ | Notes (after) |
|---|---|---|---|---|
| cafe wide      | 7 | 8 | +1 | AO line at wall/floor junction now reads; walls still flat white at this distance, plaster texture invisible |
| cafe mid       | 7 | 8 | +1 | Same — AO grounding helps, furniture still floats visually against blank walls |
| cafe macro     | 6 | 9 | +3 | Marble veining survives under key light; plank seams + junction AO present; wood still uniform board-by-board |
| chair wide     | 7 | 8 | +1 | Contact discs + GTAO under legs; wood reads wood at this range |
| chair mid      | 6 | 9 | +3 | AO under seat and at back joint grounds the assembly; grain direction now follows members |
| chair macro    | 4 | 8 | +4 | Back/seat junction darkens physically; grain still stripey-banded — the single biggest remaining tell |
| perfume wide   | 7 | 8 | +1 | Grounded; bottle silhouette fine; no sparkle/refraction from glass |
| perfume mid    | 6 | 8 | +2 | Brass rail reads metal; glass still reads as opaque-ish plastic |
| perfume macro  | 5 | 8 | +3 | AO under objects + plank variation help; wood grain repetitive; glass lacks transmission depth |
| watch wide     | 2 | 4 | +2 | Before: empty scene (materialization bug, fixed). After: watch exists — case/strap legible at this range |
| watch mid      | 2 | 4 | +2 | Case/strap/crown now readable; exposure hot, white-on-white washes detail |
| watch macro    | 2 | 3 | +1 | Still badly overexposed — the product studio env clips small metallic objects. Known defect, not a pass |
| rocket wide    | 7 | 8 | +1 | Pad grounds the vehicle; metal stages carry a gradient |
| rocket mid     | 7 | 8 | +1 | Interstage seam AO visible; lattice reads; still uniform surface finish |
| rocket macro   | 5 | 6 | +1 | Seam lines + AO help; large smooth cylinders read bare — no panel lines, fasteners or paint variation |
| alpine wide    | 8 | 8 | 0  | Generated terrain path — baked relief shading already strong; GTAO doesn't apply to the tile renderer |
| alpine mid     | 8 | 8 | 0  | Same — rock texture + slope snow are the credible part already |

**Totals**: before 79 · after 106 (of 238 across 17 captures).
Alpine-macro does not exist — generated terrain has no macro subject; noted
rather than invented.

## Scores — raster after → traced (R1 photo capture)

Same scenes, same distances, captured through `capturePhoto` — the
bounded path tracer (`docs/screens/realism/traced/`). These are real
converged frames (global illumination, soft shadows, bounce light),
not the live raster loop.

| Scene·distance | A | T | Δ | Notes (traced) |
|---|---|---|---|---|
| cafe wide      | 8 | 9 | +1 | Real GI grounding under every piece; warm floor bounce. Back wall clips to white — env capture carries a blown pane |
| cafe mid       | 8 | 10 | +2 | Soft shadows, plank shading, junction darkening all physical now — the raster's tells are mostly gone |
| cafe macro     | 9 | 10 | +1 | Marble + wood hold under traced light; still clean walls, no wear |
| chair wide     | 8 | 9 | +1 | Soft leg shadows real; frame reads grounded without the contact-disc trick |
| chair mid      | 9 | 10 | +1 | Under-seat darkness is bounced-light occlusion now, not GTAO approximation |
| chair macro    | 8 | 9 | +1 | Clean convergence, soft shading; grain banding still visible in texture |
| perfume wide   | 8 | 8 | 0 | Bottle reads glass even at distance; scene sparse |
| perfume mid    | 8 | 9 | +1 | First honest transmission — the bottle body refracts, a little washed |
| perfume macro  | 8 | 10 | +2 | Glass transmits, liquid line visible, cap reflects, soft traced shadow — the single biggest delta of the pass |
| watch wide     | 4 | 5 | +1 | Exposure corrected; geometry still sparse at this range |
| watch mid      | 4 | 6 | +2 | No longer clipped — bezel/dial/strap read; thin product geometry is the limit now, not light |
| watch macro    | 3 | 7 | +4 | Overexposure defect gone: bezel, dial, strap all legible under env light. Still simple, but honestly lit |
| rocket wide    | 8 | 9 | +1 | Traced grounding shadow; stages hold their gradient |
| rocket mid     | 8 | 9 | +1 | Interstage + lattice under real light; clean |
| rocket macro   | 6 | 9 | +3 | Brushed-cap highlight falloff is the most photographic patch of the suite; surfaces still bare of panel detail |
| alpine wide    | 8 | 5 | −3 | REGRESSION: far-field/env capture reads as black voids and dead water — the world-channel tracer path, not the new object path |
| alpine mid     | 8 | 5 | −3 | Same — near field traces (green slope reads) but the cube-env middle ground collapses to black |

**Totals**: raster-after 106 · traced 139 (of 238).

## Verdict

**NOT YET PASSED** — but the gap changed shape. The raster ladder
stalled at "competent realtime"; the traced object captures cross into
"approaches a photograph" on the strong shots (perfume macro, cafe mid,
rocket macro): real GI, real soft shadows, glass that transmits, and the
watch's overexposure defect is gone because light transport is now
physical.

What still fails:

- Alpine/world photo capture regresses (black far field, dead water) —
  the world-channel tracer's env approximation, pre-existing and now
  measured against the object path.
- Macro surfaces are still unworn — no edge wear, dust, fingerprints,
  asymmetry; parametric geometry remains the ceiling.
- Traced capture takes ~10–30 s (SwiftShader; far less on a real GPU)
  and lives in photo mode only — live orbit stays raster.
- Café back wall clips white through the env capture.

The subjective side-by-side remains the user's blind judgment; this rubric
records the measured state.
