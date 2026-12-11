# Preview v2 — one-city Someday

The `/preview` route is a single continuous Three.js city containing all eleven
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
| 18–20 | `18-making-empty`, `19-making-materialize`, `20-making-done` | Making — your studio: the empty room + universal input, the nook assembling live, the grown window after one refinement |
| 09, 21, 25–27, 10–11 | `09-unveiling`, `21-unveil-made`, `25-unveil-stage`, `26-unveil-lift`, `27-unveil-flight`, `10-vessel-flight`, `11-new-today` | The unveiling — on the Main Stage: the veiled creation on the glowing dais with the crowd gathered around it, the lift + applause, the naming card, then the flight to New Today (09/10/11 predate the move to the stage) |
| 28–31 | `28-program-gather`, `29-program-lift2`, `30-program-mid`, `31-program-five-landed` | The Program (`?program`) — an unveiling hour: five cloths arc across the dais, each lifts in turn and flies to its own plinth in New Today; the seat frames stage + crowd, name chips land with each creation |
| 12–13 | `12-live-dusk`, `13-live-applause` | Live at the Center — dusk shift + applause |
| 14 | `14-archive.png` | The archive |
| 15–17 | `15-drift`, `16-drift-next`, `17-step-inside` | The Drift — floating moment cards, next, step inside |

`journey.webm` (~2.5 min) is one uninterrupted Playwright `recordVideo` capture of
the whole traverse — including the Making arc — driven by `scripts/tmp/pv3.mts`
(gitignored probe).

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
  plane animated up and off), not a cloth sim. The unveiling plays on the
  Main Stage — the same crowd system that gathers for Live pulls into a
  tight ring around the dais for the lift; the applause is one radial
  wavefront (lift + warm tint), not per-person animation.
- **The Program (`?program`) is a scripted bill, not a scheduler.** Five
  authored archetypes (vessel / knot / tower / rings / form study) wait
  under five cloths on the dais; one phase clock runs hold → lift →
  reveal → flight for each in turn. The pacing is environmental — the
  key light sleeps between lifts and the gathered ring creeps a step
  closer — there is no countdown UI. The camera sits in a fixed "seat"
  vantage; WASD or a click walks out and the bill plays on. Each
  creation lands on its own plinth on the New Today shelf (per-slot
  flight arc, re-parented on touchdown) and gets a distance-revealed
  name chip. Carrying your studio piece to it swaps the nook maquette
  into slot 0 — yours goes first. Reduced motion snaps every lift and
  flight; ?packed just makes the ring thicker.
- **Making is scripted mockery, not generation.** The input is real and takes
  focus, but it auto-types a fixed utterance as a demo affordance and any text
  builds the same reading nook. "Make the window bigger" is a preset growth
  ramp on the room's window (frame, shaft, floor pool, point light), not an
  interpreter result. Pieces arrive by spring-eased scale + drop (back-ease,
  staggered delays); reduced motion snaps them to final.
- **The unveiled object is a maquette.** When you arrive at the unveiling from
  Making, a miniature of the nook (walnut shelf, glowing window, chair, lamp)
  swaps in under the cloth — legible continuity, not the literal creation —
  and that same maquette flies to New Today.
- **Your studio sits behind the private door** ("Your studio — only you") on
  the facade; the door chain crosses the shared garden's corner to a bare room
  north of the new-space lot. The room is mock geometry: no ceiling, a light-
  panel "window" with mullions rather than a real opening.
- **DOM anchors are projected each frame** from world anchors in `map.ts`;
  plates fade by camera distance — a chip is a caption, not a clickable 3D
  object (dock buttons are the real controls).
- **Sky is the shared equirect + PMREM bake** from `lookdev/sky.ts`; the live
  set shifts fog/sun toward dusk but it's a grade, not a time-of-day system.
- **Collision is coarse** — a deck-bounds clamp plus a few authored blockers;
  you can walk through scenery off the main paths.
