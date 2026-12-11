# Preview v2 — one-city Someday

The `/preview` route is a single continuous Three.js city containing all ten
places. Nothing page-loads; every move is a scripted camera leg (glide, drift,
door pass, unveil reveal, live dusk, tree walk) or free WASD + mouse-look.

## Places

| # | Shot | Place |
|---|------|-------|
| 01 | `01-arrival.png` | Arrival — first light over the rim terrace |
| 02 | `02-center.png` | The Center — amphitheater + plinth |
| 03–05 | `03-now`, `04-now-inside`, `05-family-tree` | The Now — trend clusters, inside a cluster, the family tree (original → newest remix) |
| 06 | `06-sound-home.png` | Sound's home |
| 07–08 | `07-neighborhood`, `08-cabin` | Your neighborhood (doors you keep) + the Cabin (build together) |
| 09–11 | `09-unveiling`, `10-vessel-flight`, `11-new-today` | The unveiling — cloth lift, vessel flight, landing in New today |
| 12–13 | `12-live-dusk`, `13-live-applause` | Live at the Center — dusk shift + applause |
| 14 | `14-archive.png` | The archive |
| 15–17 | `15-drift`, `16-drift-next`, `17-step-inside` | The Drift — floating moment cards, next, step inside |

`journey.webm` (~2 min) is one uninterrupted Playwright `recordVideo` capture of
the whole traverse, driven by `scripts/tmp/pv2.mts` (gitignored probe).

## Perf (real WebGL, not SwiftShader)

Renderer: `ANGLE (Apple, ANGLE Metal Renderer: Apple M1)` — headless real GPU.

| Place | fps | draw calls | tris | TTFF |
|---|---|---|---|---|
| Center (walk) | ~57–60 | 236 | 103.6k | ~2.7 ms |
| Drift | ~54–57 | 271 | 111.4k | — |

TTFF = mean per-frame render time measured around the loop. No dynamic-
resolution tier downgrade triggered on this hardware.

## Honest approximations

- **Audio is synthesized, not recorded.** Arrival chime, applause, laugh, wind,
  and the live-set swell are WebAudio oscillators + filtered noise (`audio.ts`).
  No samples, no spatialization beyond distance gain. Mute is a real toggle.
- **People are implied, not modeled.** Applause/laugh/door-presence chips
  ("Mom is editing", "the creation waits under cloth") and DOM plates stand in
  for avatars. No NPC geometry.
- **The cloud sea is a flat FBM shader plane**, not volumetric clouds — same
  approach as `lookdev/clouds.ts`.
- **Buildings are massing blocks** (stone/brushed procedural PBR) with emissive
  window slots, not modeled facades. The cabin is the only "built" interior.
- **The family tree is a line of pedestals** with spinning gold knots, not a
  branching graph; remix order is left→right per the copy in `map.ts`.
- **Drift "step inside" is a camera leg into the card's field**, not a separate
  scene — the card contents are the same geometries seen up close.
- **The unveil cloth is a skinned-vertex approximation** (vertex-displaced
  plane animated up and off), not a cloth sim.
- **DOM anchors are projected each frame** from world anchors in `map.ts`;
  plates fade by camera distance — a chip is a caption, not a clickable 3D
  object (dock buttons are the real controls).
- **Sky is the shared equirect + PMREM bake** from `lookdev/sky.ts`; the live
  set shifts fog/sun toward dusk but it's a grade, not a time-of-day system.
- **Collision is coarse** — a deck-bounds clamp plus a few authored blockers;
  you can walk through scenery off the main paths.
