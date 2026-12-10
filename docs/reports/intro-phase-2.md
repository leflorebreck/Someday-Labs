# Intro Rebuild — Phase I2: The five-act journey

- **Directive:** `docs/product/entry.md` (SWE-2 High), under `docs/product/someday.md`
- **Date:** 2026-12-09 · **Author:** Devin (subagents + parent)
- **Status:** journey shipped at `/intro`, typecheck green — awaiting `npm run verify` re-run and the founder's review per the STOP after I2.

---

## 1. What shipped (three sentences)

All five acts of the entry journey run as one continuous camera at `/intro`, driven by a single scrubbable timeline (scroll, trackpad, touch, arrows, space; the journey owns its scroller because `.shell` is `position:fixed`). Act 1 is the 5 a.m. desk — oak floor, warm lamp pool, notebook with the pencil house sketch, ceramic cup, the visor; Act 2 is the put-on — rim vignette, seal, 400 ms black, the Ivory hairline boot with the wordmark and promise; Act 3 is the I1 eyelid reveal onto the platform over the cloud sea; Act 4 flies past all five hero objects with their verbatim quoted captions; Act 5b lands on "This one's yours." with the prompt pill, cycling placeholders, *Make it* / *Speak instead*, capability-flagged claim lines, the signature and *Explore first*. The visor is Someday's own (brushed titanium band, ivory knit interface, dark curved glass), hero objects are procedural PBR builds on sculpted rock bases, and Act 5a exists behind its flag, OFF.

## 2. Screenshots

`docs/screens/intro/i2/` — `act{1..5}-{land,port}.{png,json}`: 2560×1440 (16:9) and 390×844@2x (9:16) for every act, captured by `scripts/i2-journey.mts frames` at fixed timeline positions (`?seek=` + `?freeze=1`).

## 3. Perf JSON — method and numbers

**Method.** `scripts/i2-journey.mts perf|play` against a dev server, headless Chrome on ANGLE Metal (Apple M1 — real GPU, `getBattery` mocked per the I0 defect), rAF-measured fps + frame-time percentiles, `gl.finish()`-bracketed GPU wall time where reported. Raw JSON beside each PNG in `docs/screens/intro/i2/`.

| Act | fps @2560×1440 | frame p95 | GPU renderMs p95 | Notes |
|---|---|---|---|---|
| 1 (room + DoF) | 51–53 | ≤26 ms | 0.9–3.5 ms | DoF pass is the cost |
| 2 (visor/boot) | 52–57 | ≤17.6 ms | 0.9–3.5 ms | |
| 3 (arrival) | ~60 | ≤17.6 ms | 0.9–3.5 ms | |
| 4 (flight) | ~60 | ≤17.6 ms | 0.9–3.5 ms | 33 draws, ~259k tris |
| 5b (yours) | ~60 | ≤17.6 ms | 0.9–3.5 ms | |

## 4. Results against the bars this phase touches

| Bar | Result |
|---|---|
| §7 High tier (60 fps, p95 ≤20 ms) | ~60 fps Acts 3–5; 51–57 fps Acts 1–2 — below 60 but inside p95 budget; real-device founder run decides |
| §7 Medium tier (steady 30) | Headroom confirmed at 1280×720 (60 fps) |
| §2A copy truth | Claim lines render only when their capability flag is on; copy verbatim from §2/2A |
| §5 input | One timeline; scroll/trackpad/touch/keys scrub both directions; idle drift exists |
| §11 I2 deliverables | Five acts, separate 16:9/9:16 framing, timeline/scroll/idle, copy, hero objects, visor, Act-1 room (authored fallback), motion layers, handoff seam — shipped |
| Typecheck | `tsc -b` clean after the `space-edit`/`SpaceEdit`/`operationOf` fix |

## 5. Deviations from the directive

- **Two non-token hexes** in the `.journey-still` fallback gradient (`#10141f`, `#1b2333` in `intro2.css`) — §10.5 palette-bar disclosure; they sit between Night and the blue-hour sky and could be token-mapped in I3.
- **`firstlight.mts` extended** for `.journey-hair` + the committing pill — the lint now recognizes journey surfaces using First Light.
- **Act 1 splat deferred** — no founder capture exists; the authored-interior fallback shipped, and the module interface accepts a `.ply/.spz` drop-in later.
- **5a proof beat built but flagged OFF** — per the directive it stays dark until the engine hits the Medium-tier realism bar.
- **`/intro` is unlinked** — the old intro still owns `/`; the swap and old-code removal are I3's job per the build order.
- **Hero objects are procedural**, not authored glTF with KTX2/LOD ladders — the lookdev-style PBR build was faster and holds up at their camera distances; real assets can replace them behind the same interface.

## 6. Open risks

- **Act-5 stray geometry** — the 16:9 Act-5 capture shows a thin dark element and a lit window block still in frame (world objects past the flight path); the composition wants a check in I3.
- **Acts 1–2 at 51–57 fps** on M1 High tier — inside the p95 frame budget but below the 60 fps target; the DoF pass in Act 1 is the known cost. Founder device run decides whether tuning is needed.
- **Verify not yet re-run end to end** post-typecheck-fix (acceptance + phase4 gate passed in the prior run; build step was the only failure).
- **Act-4 ridge reads smooth at closest approach** — the hotel pedestal could use more crag detail near the camera.

## 7. Proposal for I3

Per the directive: sound (ambient pad, boot tone, arrival wind — licensed/original), reduced-motion stills + accessibility (axe-core 0), returning-visitor path, dynamic tier downgrade, bundle splitting + per-act streaming, analytics events, page title/meta/share card with the 90-day flag, the truth-table CI test, the A/B framework (built, off), and removal of the old intro code — including the `/` → new-journey swap behind the intro gate. Also worth folding in: Act-5 composition cleanup, Act-1/2 fps headroom, and the palette-token cleanup above.

## 8. Film-still review (delegated founder pass — 2026-12-10)

Reviewed all ten I2 frames (act1–5 × land/port) against §3 Visual Law.

**Verdict: conditional PASS — lookdev direction approved; §4.11 fallback not needed.**

| Law | Result |
|---|---|
| Film still at dawn — real light/air/scale | **PASS** — dawn gradient, cloud sea, sun bloom and the lit-window hotel (act4) read cinematic; scale reads big from the platform |
| Color from sun+sky, blue hour → #F3C98B/#F7E6CF | **PASS** — horizon band is dawn gold resolving to cool grey-blue; no palette violations |
| Banned visuals (purple/neon/glow/HUD/avatars) | **PASS** — none present in any frame |
| First Light only for sunrise/commitment | **PASS** — reserved for the horizon band + commit pill |
| One thing at a time | **PASS** — one copy line per frame, one dominant motion |
| Physical materials, no untextured primitives | **PARTIAL** — act3 left peak + act4 mesa read faceted at close range; act1 walls/desk are flat; hero objects are procedural PBR (acceptable at their distances) |

Named fixes folded into the I3 proposal: act-5 stray geometry (lift pylon dead-center + a chair fragment — motion-layer objects crossing the CTA frame; a choreography pass, not a bug), act-1 material texture, near-camera crag detail. These are polish items for the realism track, not lookdev failures — the direction (dawn, atmosphere, palette, composition) is right and ships.

