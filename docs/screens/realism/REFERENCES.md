# Realism references — attribution

Reference photographs used for honest comparison in the realism gate.
Each file was verified byte-identical against its source thumbnail.
These are comparison anchors, not pixel-perfect ground truth: capture
conditions, subject and framing differ from our scenes, so scores are
rubric judgments against plausible appearance, not image metrics.

| File | Subject | Scene it anchors | Source | Author / collection | License |
|---|---|---|---|---|---|
| `chair-dpla.jpg` | Wooden Windsor-style dining chair, studio photo | chair (mid + macro) | [Wikimedia Commons file](https://commons.wikimedia.org/wiki/File:Wooden_Windsor_Style_Dining_Chair_-_DPLA_-_3e7784e234906be3d2e48b5218621ea1_(page_20).jpg) (960px thumbnail, byte-verified) | Missouri Historical Society via DPLA cooperation project | Public domain |
| `marble-wmc.jpg` | Marble countertop slab, cloudy field + branching veins | cafe bar top, perfume counter (macro) | [Wikimedia Commons file](https://commons.wikimedia.org/wiki/File:Marble_for_Countertops_01.jpg) (960px thumbnail, byte-verified) | Stilfehler (own work) | CC BY-SA 4.0 |
| `cafe-wmc.jpg` | Stanton Cafe and Bar interior, Brisbane — bar, seating, wood, warm light | cafe (wide + mid) | [Wikimedia Commons file](https://commons.wikimedia.org/wiki/File:Stanton_Cafe_and_Bar_in_Brisbane,_Queensland_03.jpg) (960px thumbnail, byte-verified) | Kgbo (own work) | CC BY-SA 4.0 |

## Coverage gaps (honest)

- No attributed reference yet for: perfume/consumer-product macro,
  mechanical wristwatch macro, rocket/launch-pad, alpine terrain vista.
  Those scene comparisons are qualitative, not reference-anchored.
- The cafe reference is a real interior with bounced daylight; our scene
  is a generated shell — lighting comparison is aspirational, not matched.
- CC BY-SA images are used here only as comparison documentation. If they
  are ever embedded in shipped UI or marketing, attribution must ride along.
