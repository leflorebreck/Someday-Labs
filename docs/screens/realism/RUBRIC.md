# Photographic-realism gate — scored rubric

Six scenes × wide/mid/macro, before vs after. `scripts/realism-shots.mts`
captures the same geometry, camera and lighting each run; `before/` is the
pre-pass baseline, `after/` is current. Reference photographs are in
`reference/` with provenance in `REFERENCES.md`.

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

## Verdict

**NOT YET PASSED.** The pass produced a real, measurable improvement
(+34% total, strongest at macro where it was most needed: AO junctions,
contact grounding, marble veining, directional grain). But at 106/238 the
renders still read as competent realtime, not photographs:

- Walls are still clean planes at every distance.
- Procedural grain repeats visibly at macro (chair back, bar front).
- No edge wear, dust, fingerprints, or handling marks — surfaces are
  uniformly new.
- Glass is opaque-ish; metal small-objects overexpose (watch macro is a
  named defect).
- Geometry is parametric — no turned spindles, no organic asymmetry.

The subjective side-by-side remains the user's blind judgment; this rubric
records the measured state.
