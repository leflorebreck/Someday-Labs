# Intro Phase I3 — ship the journey

**Date:** 2026-12-10 · **Scope:** the twelve follow-ups from the I2 report §7 — the
journey becomes the entry. The cinematic five-act intro now owns `/` for fresh
visitors; the classic entry is where the gate always sent people anyway.

## What changed

**The `/` swap (deliverable 9).** `route.ts` gains `intro-legacy`; the gate in
`boot.tsx` renders `<JourneyPage>` at `/` when `introShouldPlay()` — same rules
as before (`navigator.webdriver`, sessionStorage `someday.intro=seen`, saved
projects in `imagine.projects.v1` all still land on the classic entry, verified
in `intro-check.mts` Journey 0). `/intro` still mounts the journey
unconditionally (probe route); `/intro-legacy` parks the old intro — `Intro.tsx`,
`intro-world.ts`, `intro-fallback.ts`, `intro.css` untouched and reachable. One
subtlety: with the journey at `/`, *Skip* can't SPA-navigate away (same URL —
the router dedups it), so the handoff is a real `location.assign('/')` after
`markIntroSeen()` — the gate re-evaluates on load, exactly like a second visit.

**Sound (1).** Three cues in `public/assets/intro/` — a 46 s ambient pad, a
38 s arrival wind, a 2.6 s boot tone — synthesized in-repo by
`scripts/intro-audio-gen.mts` (oscillator + filtered-noise; no samples, no
downloaded content; logged as original work in `docs/assets/LICENSES.md`).
`intro-sound.ts` decodes them lazily **only when the Sound toggle flips on**
and falls back to live-synthesized cues if a file 404s. Pad rides the whole
journey, wind swells at the Act-3 reveal, boot tone marks the eyelid open.

**Reduced-motion stills + a11y (2).** The `stills` path (forced by
`prefers-reduced-motion` or `?stills=1`) quantizes the timeline to five act
stops (`STILL_STOPS`) and crossfades through a 2D snapshot overlay
(`.journey-stillshot`) — still frames, not motion; the renderer idles between
stops. No-WebGL (or a failed world stream) takes the DOM-only `.journey-still`
fallback with the same copy schedule and the same field. `a11y.mts` now audits
the journey at Act 5b — **0 serious/critical** everywhere (one pre-existing
moderate `region` note).

**Returning visitor (3).** `localStorage someday.intro.seen` opens the journey
on Act 5b (the field is the point — they've seen the film) with a *Replay* link
that restarts from u=0. Verified: `u=1 → replay → u=0`, `replay` event recorded.

**Dynamic tier downgrade (4).** Existing logic kept and instrumented
(`journey.ts:396–409`): sustained <55 % of target fps for 2 s → one-step tier
drop (bloom off, DoF off at low, pixel-ratio capped), recorded as
`stats.downgrades`/`effectiveTier` and emitted as `tier_downgrade`. Verified
live with a 24× CDP CPU throttle: `high → medium` at 28 fps, `downgrades:1`,
`resScale 0.55`, event on the wire.

**Bundle splitting + per-act streaming (5).** `intro2/world.ts` is its own
streamed chunk — `import('./world')` runs while Act 1 renders, resolving with
the Act-3 arrival set (sky, aerial, platform, cloud sea) while terrain + house
+ heroes join when the deep fetch lands; the room→world swap holds its black
until the chunk is ready, and a failed stream takes the DOM stills fallback.
`Shell` prefetches at u>0.55 so the handoff is warm. Production measurement
(`vite preview`, real bytes): **TTI 438 ms, 1,762 KB at mount, 4,326 KB after
the world streams** (uncompressed; three.js is 719 KB of the mount cost; the
world scene + house + terrain arrive after first paint). Dev-mode transfers
(~11 MB) are unbundled modules — not the honest number.

**Analytics events (6).** `intro2/events.ts` — an allowlisted seam: fixed
event-name set, fixed prop allowlist (`act`, `u`, `dest`, `from`, `to`, `fps`,
`chars`, `tier`, `reason`, `on`, `stills`), prompt text never leaves the page
(`prompt_submitted` carries a character count only). Events land in a 128-deep
ring on `window.__INTRO_EVENTS`, **mirrored to sessionStorage** so the skip
that reloads `/` doesn't take its own event down, and forward to
`window.__IMAGINE_ANALYTICS` only if the host provides it. Names:
`act_reached`, `act_exited`, `skip`, `replay`, `proof_viewed`,
`prompt_submitted`, `handoff_success`, `cta_click`, `still_fallback`,
`tier_downgrade`, `sound_toggle`.

**Page meta + share card (7).** `intro2/meta.ts` owns §2A rule 8 — title and
share card match the promise line verbatim, and rule 9's 90-day flag:
`LAUNCH_ISO` + 90 days gates the "Introducing Someday." lead (currently
2026-02-01 + 90 — the launch-window wording is live; set the real date at
launch). `applyIntroMeta`/`restoreMeta` ride mount/unmount; `index.html` got
the static title/description/og tags and a favicon fix (was `href=""`). The
share card `public/assets/intro/og-card.png` is a real Act-3 sunrise frame
(1200×630, `scripts/intro-ogshot.mts` regenerates it).

**Truth-table CI test (8).** `scripts/intro-truth.mts` — 17 assertions, runs
in node as part of `npm run verify`: every claim line is flag-keyed, flags
flip lines in `liveClaims(overrides)` (the same predicate the render path
uses — the test exercises the real gate, not a copy), the §2 5b list verbatim,
`proofBeat` OFF so 5a stays dark, banned words / exclamation marks / "AI"
swept across all intro copy, still stops land inside copy windows, the A/B
scaffold compiled + OFF + control-resolving.

**Act-5 composition cleanup (10).** `setMotionFade` — heroes' motion layers
(the bike + its lights, the lift line + chairs) fade over u∈[0.865, 0.93] as
the camera returns to the platform for the CTA (`journey.ts:344`,
`world.ts:168`, `heroes.ts:fadeSet`). The 5b frame is clean cloud sea + sky;
the platform pylon and a rock pinnacle remain at the lower edge — static
scenery, not motion objects (see Residuals).

**Act-1/2 fps headroom (11).** The BokehPass depth pre-pass (Act 1's DoF, the
known I2 cost) now renders at 0.5× — `post.setDofScale`, `?dofscale=` probe —
and the scale is applied against the composer's *physical* pixels, so it sags
and recovers with the dynamic-resolution loop for free (previously the
off-ratio bug made it quarter-res at dpr 2 — fixed). Measured same-machine
same-viewport vs I2:

| Act | I2 (§2 report, M1 2560×1440) | I3 |
|---|---|---|
| 1 (room + DoF) | 51–53 fps, p95 ≤26 ms | **55 fps, p95 ≤17.5 ms**, GPU p95 1.7 ms |
| 2 (visor/boot) | 52–57 | **55.9 fps**, p95 ≤17.5 ms |
| 3 (arrival) | ~60 | 56.4 fps, p95 ≤17.4 ms |
| 4 (flight) | ~60 | 57.3 fps, p95 ≤17.4 ms, 33 draws |
| 5b (yours) | ~60 | 52–54 fps, p95 ≤17.5 ms |
| 4 portrait (390×844 dpr2) | — | 57.5 fps, p95 ≤17.5 ms |

All acts inside the §7 p95 ≤20 ms budget. Method identical to I2
(`i2-journey.mts perf`, headless Chrome on ANGLE Metal, `getBattery` mocked);
raw JSON beside each PNG in `docs/screens/intro/i3/`. Act-5's dip vs I2 is
the motion-fade blend — still inside budget. One earlier run measured
14–29 fps with p95 ≤254 ms under external system load (trustd + backupd
churning, load avg >8); those numbers were discarded as unrepresentative —
GPU renderMs stayed ≤10 ms throughout, the CPU scheduler was the bottleneck.

**A/B scaffold (12).** `intro2/ab.ts` — `AB_ENABLED = false` (the single
switch), the two §2A.10 tests registered verbatim (`openingLine`,
`ctaLabel`), sticky 50/50 localStorage assignment when on, control arm + no
recording while off, private-mode falls to control. The truth-table test
asserts the scaffold compiles and stays dark.

## Gates

| Gate | Result |
|---|---|
| `scripts/intro-check.mts` (9 journeys) | **green** — gate rules, skip→entry→workspace, seek→5b→handoff (prompt consumed by Workspace), returning+replay, reduced stills, mobile, no-WebGL DOM stills, axe×2, legacy park |
| `scripts/intro-truth.mts` | **green** — 17/17 |
| `scripts/a11y.mts` (incl. journey act5) | **green** — 0 serious/critical |
| `npx vite build` | green — `world-*.js` 12.9 kB + `house` 20.3 kB stream post-mount |
| `npx tsc -b` | clean on all intro/shell files |
| `npm test` | **2 pre-existing failures** — `spoken turn = ring drag`, `spoken placement = drop` (acceptance.ts:2699,2719). Both live in `src/core`/`src/space` pointer-semantics code modified by the concurrent S5 spaces agent (git status shows `interpreter.ts`, `manipulate.ts`, `world.ts`, `render.ts`, `scene.ts`, `spaces.ts`, `walk.ts` mid-edit — e.g. the new "claimed space edit owns the clause" branch in `interpreter.ts:966`). **Not intro work; flagged for that agent.** `spaceSpec.ts` typecheck errors are theirs too. |

## Deviations / residuals

- **Skip is a real reload.** The journey owns `/`, so leaving it is
  `location.assign('/')` — one extra page load vs an SPA swap. It matches the
  honest gate semantics (a returning visit) and the classic entry is light.
- **Act-5 lower frame edge** still carries the platform pylon and one rock
  pinnacle — static scenery (not motion layers). If it bothers, the cheap fix
  is dropping the tgt y of the last two world cam keys a few meters.
- **SwiftShader full-software run** was too slow to complete a journey probe;
  the downgrade verification used real-GPU + 24× CDP CPU throttle instead —
  same code path, same event.
- **90-day flag date is a placeholder** (`LAUNCH_ISO = 2026-02-01`) — set the
  real launch date; the "Introducing" lead drops automatically after it.
- **Flake surface:** `intro-check` J4 lost `window.__INTRO2` mid-run once —
  a vite full-reload fired by a *concurrent agent's* file edit on the shared
  dev server re-mounted the page between samples. Re-ran clean. On a private
  server this can't happen; on the shared one, rerun before suspecting code.
- `Intro-legacy` CSS/JS still ship in the bundle graph (17 kB chunk, lazy) —
  removal is a code delete when the team is done referencing it; the park
  keeps it diff-able.

## Files

New: `src/shell/intro2/{world,events,meta,ab}.ts`,
`scripts/{intro-audio-gen,intro-ogshot,intro-truth}.mts`,
`public/assets/intro/{pad,wind,boot}.wav` + `og-card.png`,
`docs/screens/intro/i3/`. Rewritten: `JourneyPage.tsx`, `boot.tsx`,
`intro-sound.ts`, `scripts/intro-check.mts`. Edited: `journey.ts`,
`post2.ts`, `heroes.ts`, `copy.ts`, `route.ts`, `Shell.tsx`, `intro2.css`,
`index.html`, `verify.mts`, `a11y.mts`, `docs/assets/LICENSES.md`.
Uncommitted, per instructions.
