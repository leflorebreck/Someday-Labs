# Accuracy plan — reference-driven construction

A user types any real thing. Imagine finds reference imagery and facts,
analyzes them, and builds a parametric object whose shape matches the
references — measured by silhouette overlap, never by eye.

**Rules that hold for every phase:** only open-licensed (public domain,
CC0, CC BY, CC BY-SA) or user-supplied imagery; every accuracy number on
this page was measured by `src/accuracy/mask.ts`, not estimated; generators
take parameters only — no entity names in shape code; the fallback ladder
(T3 → T2 → T1 → T0) degrades loudly, never silently.

## Tier definitions

| Tier | Meaning |
|---|---|
| T0 | Spec-sized box (exists) |
| T1 | Category archetype from structured data (e.g. body_style) |
| T2 | Silhouettes fitted from photos |
| T3 | Silhouettes fitted from drawings / three-view blueprints |

Thresholds (Phase 4): IoU ≥ 0.90 claims the tier of its source kind;
0.80–0.90 = acceptable, labeled; < 0.80 = fall back one tier and say so.

## Phase checklist

- [x] **Phase 0 — measurement harness.** Deterministic software rasterizer
  (`src/accuracy/mask.ts`) renders any scene node set orthographically
  (side/front/top) into binary masks using the same `geometryOf` path the
  live renderer uses — no WebGL, no DOM, runs in node. IoU, coverage, and
  measured-size helpers. Offline fixtures in `src/accuracy/fixtures.ts`.
- [ ] Phase 1 — reference acquisition (licensed imagery, classified,
  cached, ranked per view)
- [ ] Phase 2 — silhouette extraction (threshold → border flood-fill →
  largest component → holes filled → simplified polyline)
- [ ] Phase 3 — general shape vocabulary + part decomposition
- [ ] Phase 4 — analysis-by-synthesis fitting (bounded coordinate descent,
  fixed seed)
- [ ] Phase 5 — accuracy report, reference overlay, overrides in the UI
- [ ] Phase 6 — (optional) detail localization: wheels/lights/engines
  placed at model-reported fractions

## Measured baseline (Phase 0)

Reference: `carRefProfile` — a fixed plausible car side outline, drawn for
this harness, not copied from any vehicle (a measuring stick, not a truth
claim). Side view, 256² masks, shared meter frame.

| Build | Side IoU | Notes |
|---|---:|---|
| Grounded car template (current) | **0.573** | silhouette + arches + details |
| T0 spec box | **0.531** | filled envelope scores well on a single blob view — IoU rewards bbox fullness, which is why fitting must use all three views |

Synthetic fixture (tapered body + cabin, `syntheticNodes`):

| Check | Result |
|---|---|
| Self-reconstruction IoU (side/front/top) | **1.000 / 1.000 / 1.000** — proves the Phase 4 contract is reachable |
| Phase 4 reconstruction target | mean IoU ≥ **0.95** (`RECONSTRUCTION_TARGET` in `src/accuracy/fixtures.ts`) |

Dimension check through masks: grounded car renders **3.939 × 1.235 m**
vs spec 3.915 × 1.235 m — +0.6 % length (detail protrusions), height
exact. The existing ≤1 % verification holds against *rendered* geometry.

## Bugs the harness already caught

- **Arch holes hung below the floor plane.** The wheel-arch hole contours
  dipped to −0.12 m and their extrude bevel ring reached ≈ −0.2 m —
  rendered geometry ~15 % over the height envelope, invisible because it
  sat under the floor. The declared-bounds check couldn't see it; the
  rasterized mask could. Fixed in `groundedObjects`: the arch floor now
  sits `bevel + 0.02 m` above ground while still cutting the sill
  (`src/core/grounding.ts`).

## Methodology notes / limitations

- Masks are *silhouettes*: occupancy, not shading. A concave error a flat
  projection can't see won't show in IoU — fitting against three views
  bounds this, and front-view fitting specifically defeats bbox stuffing.
- `measuredSize` reads the occupied pixel bbox — it includes detail parts
  that protrude (grille, lamps), which is why the car reads +0.6 % rather
  than exactly spec.
- The Phase 0 car reference is a hand-drawn outline, not a real photo.
  Phase 1+ fixtures carry licensed imagery with recorded attribution.
- Rasterization is half-space triangle fill — deterministic, resolution-
  bounded (~1 px ≈ 7 mm at 256² over a car frame). Reported IoUs are
  quantized accordingly; differences < ~0.01 are noise.
