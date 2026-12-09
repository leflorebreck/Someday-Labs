# Intro Rebuild — Phase I1: Lookdev, the Act 3/4 boundary frame

- **Directive:** `docs/product/entry.md` (SWE-2 High), under `docs/product/someday.md`
- **Date:** 2026-12-09 · **Author:** Devin (subagent)
- **Status:** frame shipped, `npm run verify` green, **uncommitted** — awaiting the founder's film-still test per the STOP after I1.

---

## 1. What shipped (three sentences)

A new `/lookdev` route renders the Act 3/4 boundary live in WebGL2: a pale-limestone viewing platform on a tapered titanium pylon over a drifting cloud sea at dawn, two real-elevation peaks across it, the glass house on its cliff, and a sun breaking the horizon. The pipeline is the one the directive's §4 asks for — a computed single-scattering atmosphere baked to an equirect background + PMREM environment, aerial perspective injected into every scene material, HDR → bloom → AgX output — with the §7 tier system (high/medium/low) driving resolution caps, cloud density, atmosphere bake size, and post paths, plus a live one-way downgrade. One dominant motion, per the design language: the cloud drift and the sun's slow climb (camera breath), nothing else.

## 2. Screenshots

All captured by `scripts/i1-lookdev.mts` (Playwright, installed Chrome headless, ANGLE Metal on Apple M1 — **real GPU, not SwiftShader**), with `?tier=` forcing each tier so probes measure the real path.

| Frame | File | Viewport | Notes |
|---|---|---|---|
| Hero, landscape, High | `docs/screens/intro/i1/hero-land-high.png` | 2560×1440 | platform deck + glass rail, dawn sun over the cloud sea, two peaks + the foothill ridge, house out of frame left |
| Hero, portrait, High | `docs/screens/intro/i1/hero-port-high.png` | 390×844 (iPhone 14 logical) | the authored `port` shot — deck edge and rail against the sea, sun upper-left |
| Hero, landscape, Medium | `docs/screens/intro/i1/hero-land-medium.png` | 1280×720 | same authored `land` shot on the medium budget |
| Bench frame | `docs/screens/intro/i1/bench-high.png` | 2560×1440 | the `?bench=1` run's frame |

## 3. Perf JSON — method and numbers

**Method.** `scripts/i1-lookdev.mts` loads `/lookdev?tier=<t>&shot=<s>[&bench=1]`, mocks `navigator.getBattery` (headless Chrome reports 15 %/discharging, which under the old intro silently disabled WebGL — the I0 defect; under lookdev it would only cap the tier, but we want the real path), settles 9 s, screenshots, samples `window.__LOOKDEV()` again after a 4 s window. `fps` is rAF-measured over up to 6 s of frames; `p50ms`/`p95ms` are frame-time percentiles; `renderMs` (bench only) is `gl.finish()`-bracketed GPU wall time per frame. `sun`/`sunScreen` report the drifting sun's elevation/azimuth and NDC position. GPU string: `ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)` — real hardware GL.

| Run | fps (measured) | p50 / p95 frame ms | GPU renderMs p50 / p95 | Draw calls | Triangles |
|---|---|---|---|---|---|
| `hero-land-high` 2560×1440 | 60 settle / — | 16.7 / 18.3 | — | 96 | 259,904 |
| `bench-high` 2560×1440 | **56.7** | 16.7 / 18.1 | **2.1 / 2.7** | 96 | 259,904 |
| `hero-port-high` 390×844 | 59.8 | 16.7 / 18.1 | — | 73 | 259,648 |
| `hero-land-medium` 1280×720 | 59.2 | 16.7 / 18.2 | — | 93 | 80,314 |

Raw JSON: `docs/screens/intro/i1/{hero-land-high,hero-port-high,hero-land-medium,bench-high}.json`.

## 4. Results against the bars this phase touches

From §7's tier table and §4's pipeline asks:

| Bar | Target | Measured | Verdict |
|---|---|---|---|
| High tier | steady 60 fps, p95 ≤ 20 ms | 56.7 fps, p95 18.1 ms, GPU renderMs p95 2.7 ms | **pass on p95; fps is vsync-quantized** — frame times sit at the 60 Hz boundary (16.7/18.1 ms = one vsync slot with occasional drops); GPU work is 2.7 ms, so this is a measurement-compositor number, not a fill limit |
| Medium tier | steady 30 fps, p95 ≤ 36 ms, DPR cap 1.5 | 59.2 fps, p95 18.2 ms, dprCap 1.5 in `BUDGET` | **pass** |
| WebGL2 pipeline | §7.1 renderer decision | `WebGLRenderer` WebGL2, AgX tonemap, HDR HalfFloat composer target | pass |
| Atmosphere | computed, not an image | `sky.ts`: Rayleigh+Mie single-scatter bake → equirect `scene.background` + `PMREMGenerator` → `scene.environment` | pass |
| One dominant motion | cloud drift + sun climb + camera breath only | yes — sun drifts 0.008 °/s, clouds advect, camera breathes ±5 cm | pass |
| Initial-JS budget | unchanged paths — `/lookdev` is a lazy route | entry chunk unchanged (77.2 kB gzip in this build) | pass |

## 5. Deviations from the directive, with reasons

1. **Sun shadows are OFF on all tiers** (`world.ts:87`, `sun.castShadow = false`). At the authored ~1–2° sun elevation the fixed ±21 m ortho shadow box produced a ragged dark wedge on the deck even with an empty map (the platform holds nothing that can cast inside its bounds). Real near-field shadows belong to I2 with the hero objects and a proper cascade rig per §4.8 — a fixed box this size cannot hold grazing-incidence depth precision anyway.
2. **GTAO is OFF on all tiers** (`tier.ts` `BUDGET.*.gtao = false`; `?ao=1` re-enables). On the large flat deck it produced blocky false-occlusion patches from grazing-angle depth banding. Kept off until a temporal/upsample fix lands in I2.
3. **MSAA 0 on High** (`msaaSamples: 0`). On Apple-silicon Metal, 2–4× MSAA on the half-float HDR target cost ~10 ms/frame and pushed p95 past the bar. Aliasing is carried by grain + native DPR until §4.8's TAA lands (I2). Medium keeps 2×.
4. **No TAA** — the I1 frame is near-static; deferred to I2 with the camera system.
5. **Volumetric cloud slab deferred** — the sea is a displaced grid + impostor wisps (`clouds.ts`), not a raymarched volume; adequate at the authored distances, real volumetrics would risk the perf bar for a static frame.
6. **`?bench=1` changes the render loop** (adds `gl.finish` per frame) — it's a measurement mode, documented above.

## 6. Open risks

- **The founder's film-still test is the gate.** These frames pass machine bars; whether they pass the eye is the founder's call (STOP after I1).
- **Perf numbers are one machine** (Apple M1, headless Chrome, ANGLE Metal). §7's tiers need the founder's MacBook and iPhone runs before any gate decision; headless vsync behavior is not a shipping guarantee.
- **Coplanar-geometry discipline.** I1's worst defect (below) was two exactly-coplanar faces; any I2 geometry added flush to the deck/rail needs a real reveal or polygon offset, or the artifact returns.
- **Tier detection is untested on real low-end hardware.** The `low` tier exists (no bloom, 1× DPR, sparse clouds) but has no measured device; the live downgrade (2 s below 55 % of target → shed GTAO/bloom/DPR once) is likewise unexercised on hardware that actually trips it.
- **`/lookdev` is a dev route** — shipping it to users is an I2/I3 decision; today it is the measurement harness.

## 7. Proposal for the next phase (I2, per the directive's own sequence)

Proceed to **I2 — the journey** once the founder approves this frame: all five acts with camera paths authored for 16:9 and 9:16, the timeline/scroll/idle systems riding the existing scroll mechanism, the copy from §2/§2A verbatim, remaining hero objects + visor + Act-1 room (splat or fallback), motion layers, the product handoff, and the 5a proof beat behind its flag. Before that work lands, the §4.8 TAA and cascade-shadow rig should be designed so the deck's known weak points (grazing-incidence depth, near-coplanar trims) are solved once, not patched per object.

---

## Appendix — the deck-wedge defect, root cause and fix

The dominant bug of this phase deserves a record, because it consumed most of the debugging time and was misdiagnosed several times.

**Symptom.** A dark-navy wedge covering a large triangular region of the deck, its boundary a staircase of ~32 px texel blocks along the deck quad's triangle diagonal. Inside the wedge, dark navy interleaved with pale rectangles of *correct* stone texture. Nondeterministic across runs (identical code+resolution produced clean then wedged frames), stable within a run, present only through the composer path (`?nopost` raw render was always clean).

**Root cause.** `platform.ts` `fascia2` — the thin titanium trim ring — is a `BoxGeometry(W+0.28, 0.12, D+0.28)` positioned at `y=-0.06`, putting its top face at **exactly y=0.0, coplanar with the deck top face**, and spanning the deck's entire footprint plus 0.28 m. Two coplanar up-facing surfaces z-fight across the whole deck; the composer's HalfFloat render target resolves depth marginally differently than the default framebuffer, which is why it appeared only in post and flip-flopped run to run. The pale blocks were pixels where the deck top won the depth test; the dark navy + specular streak were the titanium (metalness 1.0, env-reflective) fascia2 top winning. The staircase boundary was the deck quad's triangulation.

**Confirmed by bisection.** `?debugmat` (red `MeshBasicMaterial` on the deck) showed the wedge pattern surviving on top of the red — a second surface, not the deck's shading; `?hide=clouds,terrain,house` isolated it to `platform.group`; reading `platform.ts` found the coplanar pair.

**Fix.** `platform.ts` — `fascia2.position.y` moved from `-0.06` to `-0.09`, putting its top 3 cm below the deck surface as a real architectural reveal (a recessed metal channel). Four consecutive 2560×1440 captures post-fix are clean; the regenerated deliverable set above is clean.

**Misdiagnoses ruled out along the way** (all verified experimentally, none the cause): the GLSL grain hash (since replaced with a 256×256 `DataTexture` LUT anyway), grain math itself (pure copy pass still wedged; a constant-fill pass proved full coverage), `tNoise` binding, stale depth in composer buffers, buffer round-trip count (the OutputPass+grain+vignette are now merged into one final `RawShaderMaterial` pass — kept, as it also measurably lowered `renderMs` from p50 2.7 → 2.1 ms), and the PMREM/environment path (a mid-frame re-bake changes deck brightness — env reflection drives it — but was not the wedge). `?noenv`, `?hide=`, `?freeze`, `?nopost`, `?noao`, `?nobloom`, `?noshadow`, `?bench` remain as probe harnesses (`?debugmat` was a temporary red-material bisection flag, removed after use).

**Files.** `src/shell/lookdev/{world,sky,aerial,clouds,terrain,platform,house,post,tier,textures}.ts` (~1,640 lines) + `src/shell/LookdevPage.tsx` + `scripts/i1-lookdev.mts` + `scripts/tmp/` probe variants. `npm run verify` green: boundaries, smoke, acceptance (138 s), phase-4 gate, build, lint (4 pre-existing warnings in unrelated probe scripts), copylint, contrast, firstlight. Nothing committed.
