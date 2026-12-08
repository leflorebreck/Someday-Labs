# Intro Rebuild — Phase I0: Audit and plan

- **Directive:** `docs/product/entry.md` (SWE-2 High), under `docs/product/someday.md`
- **Audit base:** commit `c317c76` ("Kettle gooseneck + motorcycle disc brakes / big front wheel") — the tree moved mid-audit; see §10.
- **Date:** 2026-12-08 · **Author:** Devin (subagent)
- **Status:** audit only. No intro/app code was modified; nothing was deleted.

---

## 1. What shipped (three sentences)

This phase shipped no product code — it is the audit the directive requires before any visual work. The full intro pipeline was inventoried (routes, files, bundles, generator, shader, timeline, assets), the current intro was measured against a dev server and a production preview, and every I0 deliverable — delete/keep list, camera path, asset list, tier plan, renderer decision, copy truth table, and the proof-beat recommendation — is below with measured evidence. One material defect surfaced: the battery tripwire silently disables the WebGL intro on this machine (and would on any device reporting ≤20 % discharging), which means every headless screenshot and fps number produced by the existing probes to date is of the **2D painted fallback**, not the real sky city.

## 2. Evidence

### 2.1 Screenshots (current intro, for the record)

| Frame | File | What it is |
|---|---|---|
| Threshold poster | `docs/screens/someday/intro/01-threshold.png` | wordmark + Enter, Ivory on Night |
| WebGL city + doorways | `/tmp/entry-gl-5600.png` | **the real sky city** — captured only because `getBattery()` was mocked (see §3.6 finding). Violet sky, cyan-lit Spire, instanced block towers, magenta orbit ring, dark isle discs |
| Painted fallback world | `docs/screens/someday/intro/03-world.png`, `14-fallback-world.png` | what headless/no-WebGL users actually get — same composition, 2D canvas |
| Transition / sections | `docs/screens/someday/intro/02-transition.png`, `04–08-section.png` | lens pass mid-seat; scroll-section cards over the city |
| Judged engine renders | `eval/renders/adfc0f8/{esp,toa,ble,mix,gri,mot,ket}-*.png` | last judged snapshot set — honest but blocky concept-model look; relevant to §9 |

### 2.2 Bundle sizes — `npm run build` (vite 8.3.2 + rolldown, typecheck clean)

Measured on `dist/` of the audit commit. Raw = file size; gzip = `gzip -c` (and vite's reporter).

| Chunk | Raw | gzip | When it loads |
|---|---|---|---|
| `index-*.js` (entry: React + boot + router + Intro + intro-fallback/gate/sound + `tokens.css`+`intro.css`+shell css) | 243,380 B | **76.3 kB** (vite: 77.15 kB) | first request |
| `index-*.css` (all app CSS, one file) | 93,178 B | 18.9 kB | first request |
| Inter woff2 ×3 (400/500/600) | 72.4 kB total | already compressed | first request |
| `intro-world-*.js` (sky city) | 15,703 B | 5.9 kB | lazy, after Enter |
| `three.module-*.js` | 736,580 B | 186.9 kB | lazy, after Enter |
| `render-*.js` (spatial adapter) | 81,090 B | 26.8 kB | lazy, after Enter |
| `projects-*.js`, `Shell-*.js`, `Workspace-*.js`, `world-*.js`, `engine-*.js`, `App-*.js` … | — | 1.7–84.7 kB gz each | lazy, post-entry |
| `rapier-*.js` (physics wasm) | 4,335 kB | 1,670 kB | lazy, sim paths only |

**Pre-Enter payload (production preview, measured by `scripts/intro-check.mts` response listener): 637 kB decoded across 8 requests, zero three.js.** The initial-JS gate (≤200 kB gzip) passes at 77 kB — Master Phase 2a already split the 774 kB monolith the directive cites (report: `docs/reports/master-phase-2.md`; commit `acc8912`). Per-act streaming is already the architecture's shape: nothing but the threshold ships pre-Enter.

### 2.3 Performance — measured, methods stated

**Method.** Production bundle served by `vite preview` on `127.0.0.1:4173`; dev bundle on `127.0.0.1:5199`. Probes: `scripts/intro-check.mts` (five Playwright journeys + fps + draw calls + transfer), `scripts/dbg-entry.mts` (timeline marks + fps), and three new audit probes (`scripts/i0-*.mts`, Appendix A). Browser: installed Google Chrome, headless, `--enable-unsafe-swiftshader` ⇒ **all GPU numbers below are software-GL (SwiftShader) and do not count toward any gate.**

| Measurement | Value | Context |
|---|---|---|
| Time-to-interactive (skip visible) | **1,383 ms** prod preview / 2,202 ms dev cold | localhost, unthrottled — not a Fast-4G number |
| Pre-Enter transfer | 637 kB decoded / 8 requests | prod; dev reported 3.9 MB / 28 req (unminified modules) |
| three.js before Enter | none | verified by response URL scan |
| **Draw calls, WebGL city** | **49–54** (peek 54 during lens pass) | SwiftShader, `__INTRO_SCENE().drawCalls`, battery mocked |
| **fps, entry timeline** | **23** | software GL |
| **fps, after arrival** | **31** | software GL; rAF ≈ cap under SwiftShader at 1440×900 |
| Draw calls / fps as the existing probes report them | **1 / 31** | 2D canvas fallback — see defect below |
| Entry timeline length | 5.4 s authored (seat 1.8 / seal 0.8 / boot 2.4 / arrive 0.4) | `Intro.tsx:170` |
| `intro-check` result | **green on preview** (24 checks); 1 fail on dev (TTI 2202 ms > 1 s bar — cold transform) | |
| `dbg-entry` lens sampling | lens uniforms live (distort→1, ca→0.9, gain ramp) | battery-mocked run only |

**Defect found — the WebGL city never mounts on this host.** `Intro.tsx:92-96` computes `useGL = webglOK() && !lowPowerSync() && !battLow`; `getBattery()` here reports `{level: 0.15, charging: false}` (headless host battery emulation), tripping `battLow` → `useGL=false` → the lazy import of `intro-world` never runs and the painted fallback stays. The tripwire is intentional for low-power devices, but it is **silent and unconditional**: a visitor on a laptop at 19 % unplugged gets the poster forever, no downgrade note, and `intro-check`'s "draw calls ≤150" check passes vacuously on `drawCalls:1` from the 2D fallback. All historical intro fps/draw-call numbers are therefore fallback numbers. Mocking `navigator.getBattery` restores the real scene (49–54 draws; the city renders correctly under SwiftShader).

Second consequence: under software GL the timeline's own 30 fps tripwire (`Intro.tsx:202-205`) fires at ~2 s and jumps straight to the doorways, so the seat/seal/boot sequence is rarely seen whole in automation.

## 3. Inventory

### 3.1 Routes (`src/shell/route.ts`, `router.tsx`)

| Path | Route | Intro relevance |
|---|---|---|
| `/` | home | intro owns it for fresh sessions (`introShouldPlay()`); then the classic Home |
| `/play[/id]` | play | **the product's creation route** — `Workspace.tsx:111-126` reads `?idea=` / `?world=` / `?space=` |
| `/library` | library | saved worlds |
| `/s/:payload` | share | live links |
| `/e/:payload` | embed | embeds |
| `/design` | design | token specimen page |
| `/perf` + `?perf=1` | perf | `PerfOverlay` (see 3.5) |
| `/accuracy` | accuracy | dev/QA route, gated by env flag |
| `/legacy` | legacy | the pre-shell app |

`intro-gate.ts`: `navigator.webdriver` → product directly; `sessionStorage someday.intro=seen` → product; saved projects → classic entry; `localStorage someday.intro.seen` → doorways (returning visitor). All wrapped in try/catch.

### 3.2 File inventory (every file that serves the intro)

| File | Lines | Role | In entry chunk? |
|---|---|---|---|
| `src/main.tsx` | ~15 | root; imports index/tokens/shell css + 3 Inter weights | yes |
| `src/shell/boot.tsx` | 49 | lazy `Shell`/`DesignPage`/`PerfOverlay`; intro gating | yes |
| `src/shell/route.ts` + `router.tsx` | 78 | History-API router | yes |
| `src/shell/Intro.tsx` | 448 | component: threshold → entering → world; entry timeline rAF; SECTIONS card tour; Made/Makers dialogs; skip/sound/classic chrome | yes |
| `src/shell/intro-fallback.ts` | 231 | 2D painted sky city + `IntroScene` interface | yes |
| `src/shell/intro-gate.ts` | 41 | seen/returning/webdriver/saved-work gates | yes |
| `src/shell/intro-sound.ts` | 49 | bootTone + arriveChord (WebAudio oscillators) | yes |
| `src/shell/intro.css` | 291 | intro styles; mostly on-token (strays: cyan leak `rgba(60,220,255,.2)`, red CA fringe, warm ambers) | yes |
| `src/shell/intro-world.ts` | 641 | the WebGL sky city (below) | **no — lazy chunk, 5.9 kB gz** |
| `src/shell/tokens.css` | 117 | directive palette verbatim + springs + 8-pt | yes |
| `src/world/presets.ts` | 76 | 4 world presets → SECTIONS cards | yes (data only) |
| `src/shell/PerfOverlay.tsx` | 144 | fps/p50/p95/act/draws-per-act/chunks + JSON export — **missing tier, GPU string, memory** (§7 asks for them) | lazy |
| `src/shell/{Shell,Home,Workspace,…}` | — | product side; not intro | lazy |

Probes: `scripts/intro-check.mts` (5 journeys), `scripts/dbg-entry.mts` (timeline probe), `scripts/a11y.mts`, `scripts/shell-smoke.mts` — all runnable, working.

### 3.3 The sky-city generator (`intro-world.ts`, 641 lines)

All-procedural, zero assets, ~50 draw calls via instancing:

- **Spire**: two flat-shaded cylinders, cyan `EdgesGeometry` lines, additive beam+tip sprites (`59f0ff`/`9df4ff`/`d8fbff` — banned cyan glow).
- **City**: 2×150 `InstancedMesh` of translated `BoxGeometry` in 4 radial bands; canvas-painted window emissive maps (warm/cool mix); additive `gridTexture` ring-roads + radial avenues disc; 16 magenta `ff4fa8` beacon sprites (banned magenta).
- **Isles**: 9 flat-shaded dodecahedrons + warm edge lines + underglow sprites — the "dark discs" the brief cites; the current "fix" is exactly the failing look.
- **Sky**: `skyCanvas()` equirect gradient — `#020410→#0a1140→#2a1e58→#6a3670→#e8784a→#ffd9a0` (midnight→**violet→magenta**→warm) used as both `scene.background` and `scene.environment`; painted nebula + stars.
- **Motion**: 9 bobbing orbit platforms on a violet `8a5cf0` torus, 30 instanced craft with additive trails on lane paths, 26 drifting cloud sprites, breath/dip camera micro-motion.
- **Camera**: `CatmullRomCurve3` through 5 authored points, repaired by a 14-iteration collision-avoid pass against tower/isle bounds; look-target spline orbits the Spire.
- **Grade**: `FogExp2(0x3a3f5c)`, exposure/fog/backgroundIntensity animated by `reveal`; **ACESFilmic** (needs AgX), sRGB out, `WebGLRenderer` default (LDR) render target.

### 3.4 The headset (lens) shader

`intro-world.ts:463-519` — one fullscreen quad over a `WebGLRenderTarget` with GLSL `ShaderMaterial`: barrel distortion (radius²), 9-tap tent blur, radial chromatic aberration, gain ramp, highlight glare, lens vignette, gasket light leak. Seven uniforms driven by the entry timeline (`Intro.tsx:170-246`): seat 0–1.8 s (fov 58→34, distort/ca/vig/leak in), seal 1.8–2.6 s (peak), boot 2.6–5.0 s (reveal ramp, blur out, glare, fov→72), arrive →5.4 s (all zero → direct render, no post cost). Plus an SVG titanium rim overlay and `intro-leak`/`intro-fringe`/`intro-horizon` DOM layers.

The **plumbing is reusable** (uniform-bag + quad + lensOn() gate + `setLens` API); the **content is mostly reusable too** — the new Act 2 wants exactly CA-for-300-ms, gain ramp, vignette; barrel/leak styling changes with the new visor.

### 3.5 Scroll / timeline / chrome

- One rAF timeline (2.1 s–5.4 s) drives every uniform — clean pattern, keep.
- `.intro` is a `position:fixed` `overflow-y:auto` container; `scrollTop` → `progress` (0..1) → camera spline param; `IntersectionObserver` toggles `.on` per section. Scroll camera only on non-mobile, non-reduced. Mobile renders every-other-frame (~30 fps cap). This is the directive's "sticky canvas mapped to native scroll" in spirit; the new 5-act timeline can ride the same mechanism.
- Reduced-motion: `prefers-reduced-motion` state → `opts.reduced` → static frame (renders 4×, no loop), quick path to doorways; 2D fallback draws one frame.
- Chrome: top-right `sound off` / `Skip→Enter the studio` / `classic entry`; bottom-left? (sound is actually top-right in `.intro-meta`) — directive wants wordmark-left / Skip-right / sound bottom-left / 2 px progress hairline — needs rework.
- `?perf=1` / `/perf` overlay exists and records per-act draw calls via `__PERF` + `__INTRO_SCENE` seam. Gaps vs §7: no tier, GPU string (`WEBGL_debug_renderer_info`), or `performance.memory` fields.

### 3.6 Assets on disk

`public/` contains **only** `favicon.svg` (9.5 kB) and `icons.svg` (5 kB). The intro has **zero assets** — everything is procedural (canvas textures, primitive geometry, synthesized audio). `docs/assets/` does not exist yet; `LICENSES.md` must be created. There is no video, no splat, no glTF, no HDR, no photograph anywhere in the intro.

## 4. Delete / keep list

| File / subsystem | Verdict | Reason |
|---|---|---|
| `intro-world.ts` — entire sky-city scene (Spire, towers, isles, ring, craft, painted sky, city textures) | **DELETE** | Directive §4.1. Banned palette throughout (violet sky, cyan edge-light, magenta beacons/ring, neon grid). Reads as game, not film — verified in `/tmp/entry-gl-5600.png` |
| `intro-fallback.ts` painted city drawing | **DELETE the drawing, KEEP the pattern** | Same banned palette. The `IntroScene` interface + painted-fallback-first + WebGL-swap architecture is exactly what §8's still-frames path needs — re-skin, don't discard the shape |
| Lens shader pass (quad + `setLens` plumbing) | **KEEP (retune)** | Matches Act 2 spec (CA 300 ms, boot gain, vignette); drop/retune barrel + gasket leak for the new visor |
| Entry timeline rAF + `setFov/setReveal/setBreath/setDip` API | **KEEP** | Sound single-clock pattern; new acts ride it |
| `Intro.tsx` SECTIONS card tour + `WORLD_PRESETS` cards + Made/Makers dialogs + doorways | **DELETE from intro** | Replaced by Act 5b's single action; the card content is honest and belongs on Home/Library, not the intro. The three-CTA structure conflicts with §2A rule 7 (one action) |
| Threshold poster (`intro-gate`, wordmark + Enter) | **DELETE** | Act 1 replaces it; wordmark moves to the boot beat |
| Scroll→progress plumbing + IntersectionObserver section reveal | **KEEP (rework)** | Same mechanism the directive prescribes (sticky canvas + native scroll); sections become act boundaries |
| Reduced-motion / no-WebGL / low-power detection (`useReduced`, `webglOK`, `lowPowerSync`, `battLow`, fps tripwire) | **KEEP (fix)** | These are the tier system's inputs. **Fix the silent `battLow` disable → route it into the tier decision with a visible tier in `?perf=1`** |
| `intro-gate.ts` keys | **KEEP (remap)** | `someday.intro.seen` → "open on Act 5b with Replay" per §5; webdriver + saved-work gates unchanged |
| `intro-sound.ts` (gesture-gated oscillators) | **KEEP (extend)** | Pattern is right (off-by-default, AudioContext on gesture); add ambient pad + wind per §5 Sound |
| `boot.tsx` lazy architecture + prefetch on Enter | **KEEP** | Already the per-act streaming model; extend prefetch to act boundaries |
| `route.ts`/`router.tsx`, `PerfOverlay` + `__PERF`/`__INTRO_SCENE` seams | **KEEP (extend)** | Add tier/GPU/memory to the overlay |
| `tokens.css` | **KEEP** | Identical to §3.4 tokens |
| Lints in `verify.mts` (copylint, contrast, firstlight) | **KEEP** | The truth-table CI test joins them in I3 |
| `intro.css` | **REWORK** | Structure reusable (canvas layering, chrome, reduced-motion block); palette strays to remove |
| Camera spline + collision-avoid iterator | **DELETE (technique noted)** | Path itself is of the old world; the self-repairing-spline technique may be worth porting for hero-object clearance |
| `?idea=` URL-param handoff | **REPLACE** | §6 forbids prompt text in URL — carry via session state (`sessionStorage`), minimal `Workspace` change (see §10 deviations-to-make) |

## 5. Camera path + six key frames

One camera, no perceptual cuts. The 400 ms of visor black in Act 2 is where the room scene hands off to the world scene — continuous for the viewer, clean for engineering.

### 5.1 Top-down plan (X = east toward the rising sun; units meters; platform at origin, 1,250 m over a cloud sea at ~1,100 m)

```
                         NORTH (−Z)
        ┌──────────────────────────────────────────────────────────┐
        │   (K) scotch-yoke colossus          (H) mountain hotel   │
        │   x +4200  z −700  y 1520           x +1350 z −800 y1420 │
        │        ●‾‾‾‾‾‾‾‾‾‾⌒⌒                    ●                │
        │      ↙                       ╲            ↗              │
        │   ↙    RETURN ARC (climbs    ╲         ↗                 │
        │  ↙      to ~1700 m, banks    ╲       ↗                   │
        │ ↙       N→W→SW over clouds)  ╲     ↗                     │
        │                                ╲  ↗                      │
        │   (C) café at lift top         ╲↗                        │
        │   x +2450 z +250  y 1520   ●←———(road, motorcycle        │
        │                              ╲   headlight N→S, ~3300)   │
        │                               ╲                          │
        │   (G) glass house on cliff     ╲        SUN → EAST (+X)   │
        │   x +620  z −140  y 1180  ●     ╲                         │
        │                                ╲   OUTBOUND, ~200–260 m/s │
        │      ┌────────┐                   ╲                       │
        │      │PLATFORM│●→→→→→→→→→→→→→→→→→→→╲→→→→→→→→→→→→→→→→→→   │
        │      │(0,1250,0)│                                        │
        │      └────────┘   camera start — eye +1.6 m, faces east  │
        └──────────────────────────────────────────────────────────┘

   Act 1/2 happen INSIDE the room (separate coordinate space, shown below):

   room top-down (m):
        window (tall, east wall)                 desk face ↓
   ┌───────────────────────────┐
   │ ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓ │     V = visor on desk (0, 0.75, −0.2)
   │  N   L        V           │     L = lamp, N = notebook+cup
   │       desk   ◆            │     camera: (0.7, 1.55, +2.4)
   │         cam ──────→ V     │        → (0, 1.30, +0.35) at rim
   └───────────────────────────┘        → visor = camera at seal
```

Path summary: Act 1 slow push-in (≈2.5 m over ~8 s of scroll). Act 2 lands the eye inside the visor. Act 3 opens at the platform rail, eye-height, facing east. Act 4 is one smooth convex outbound curve — south of G (its east face toward us), climbing north past H, arcing south-east over C, crossing the saddle road while the motorcycle light moves, banking north around K, then one wide counterclockwise return that climbs over the cloud sea and descends on final approach back to the platform, re-settling eye-height at the rail facing east into the risen sun. Look-target spline rides ~60–100 m ahead, biased to whichever hero holds focus; angular velocity capped (§5 Motion). Total path ≈ 11 km; at authored scroll pace ≈ 50–70 s of scrubbing. Separate 16:9 and 9:16 paths per §11/I2 — the 9:16 variant narrows the arc and lowers it so heroes stay in-frame vertically.

### 5.2 Six key frames

| # | Act | Frame description |
|---|---|---|
| KF1 | 1 | **05:00, blue hour.** Interior, 35–50 mm, shallow DoF. Desk along a tall window; warm lamp pool left; open notebook with a pencil house sketch, ceramic cup; the visor right-of-center, rim catching the lamp. Mountains black outside, sky just blue. Copy sits lower third. |
| KF2 | 2 | **The seal.** Brushed-titanium inner rim fills the top of frame, edges vignetting to black; then 400 ms of black; a hairline of First Light (#F3C98B→#F7E6CF) crosses center and widens — SOMEDAY resolves inside it, tracking tightening; beneath, Titanium: *Describe anything. See it in 3D.* CA ≤300 ms only. |
| KF3 | 3 | **Eyelids open.** Pale stone platform, brushed-titanium fittings, low glass rail; cloud sea below; cold blue air; the sun breaks the horizon and First Light floods the frame. **This is the share-card frame.** *Now open them.* |
| KF4 | 4 | **First hero.** Glass house cantilevered off a cliff, facing east, lit windows — left third of frame; cloud sea mid-ground; layered peaks dissolving in aerial haze. Quoted caption on focus. |
| KF5 | 4 | **Scale.** The brass-and-steel scotch-yoke, building-height, turning slowly, catching the low sun; behind/below, the hotel's warm windows and the motorcycle's headlight threading the saddle road. Reads "world," not "asset demo." |
| KF6 | 5b | **Yours.** Platform empty and lit, sun up. Dead-center: frosted Graphite pill, Ivory text, one line of Titanium beneath; a First-Light hairline marks it. Wordmark top-left, Enter top-right. One action. |

## 6. Asset list — new direction

| Asset | Use | Proposed source | License | Est. size / cost |
|---|---|---|---|---|
| Act-1 room splat (`.spz`/`.ply`) | preferred Act-1 | **founder records a real room** — Scaniverse (free export) or Polycam/Luma | original work | 5–20 MB splat; $0 (Scaniverse); Polycam/Luma export tiers ~$0–30/mo **if founder prefers them — flag for approval** |
| Splat renderer | splat playback in three | `gsplat`/`@mkkellogg/gaussian-splats-3d` or tiny custom shader | MIT | ~50–150 kB JS |
| Act-1 fallback interior | authored room if splat fails | original glTF + CC0 textures | original + CC0 | 5–15 MB |
| Desk props (notebook, pencil, cup, lamp) | Act-1 dressing | original + Poly Haven models/textures | CC0 | 2–4 MB |
| Notebook sketch texture | Act-1 hero detail | founder draws + scans | original | <1 MB |
| Visor | Act-2 (own design: brushed titanium band, ivory fabric, dark curved glass — must not resemble AVP/Quest) | original glTF | original | 2–5 MB |
| Platform | Act 3/5 stage | original geometry + CC0 stone/titanium/glass textures (Poly Haven `brushed_metal`, `stone`) | original + CC0 | 3–8 MB |
| Terrain — San Juan peaks | Act-4 world | **USGS 3DEP DEM** (public domain) + erosion detail pass | public domain | 10–50 MB source → 8–15 MB streamed tiles |
| Triplanar rock/snow textures | terrain shading | Poly Haven / ambientCG (`rock_face_*`, `snow_*`) | CC0 | 6–10 MB KTX2 |
| Sky | atmosphere | **computed** — precomputed-scattering shader (Hillaire-style, port of three `Sky`+`Atmosphere` or LUT textures baked at build) | code / MIT | <0.5 MB |
| Cloud sea | Act-3/4 layer | shader-authored volumetric raymarch (High) + noise impostors (Med/Low) | code | <0.2 MB |
| 5 hero objects (glass house, hotel, café, motorcycle, scotch-yoke) | Act-4 peaks | authored glTF 2.0, meshopt/Draco + KTX2, 3 LODs + far impostors | **original or commissioned** | 8–20 MB each; commissioning 5 game-grade photoreal assets is the largest open cost — **est. $2k–8k if outsourced; needs founder approval (§12.6)** |
| Sound (ambient pad + wind + boot tone) | §5 sound | original synthesis (extend `intro-sound.ts`) or licensed | original / licensed | $0–200; license logged |
| Lens/post passes | grade | shaders (existing lens pass extends) | code | — |

**Costs requiring approval:** possible splat-app export tier ($0–30), hero-asset commissioning ($2k–8k if not authored in-house), optional licensed sound ($0–200). Everything else is CC0/public-domain/original. `docs/assets/LICENSES.md` to be created when assets land.

## 7. Tier plan + renderer decision

### 7.1 Renderer: **WebGL2** — recommended, per §4.10's "only if the audit shows clean support" test it does not.

Evidence:
- The whole codebase drives the classic build — `three()` in `src/space/render.ts:27` does `import('three')`; every scene (`intro-world.ts`, `render.ts`, `world/view.ts`) uses `T.WebGLRenderer`, classic materials (`MeshPhysicalMaterial`, `MeshBasicMaterial`, sprites, `CanvasTexture`), and raw-GLSL `ShaderMaterial`. Zero `webgpu`/TSL usage in `src/` (grep-clean).
- `three@0.186` ships `three/webgpu` but it is a **separate 2.2 MB-raw module** (~3× the 736 kB classic build) with node-material semantics — adopting it means porting every material and the lens shader, and doubling QA surface.
- WebGPU in Safari only landed with Safari 26 (Sept 2025) — the Medium tier (iPhone 13+, "recent" devices) sits overwhelmingly on iOS ≤18 today, so it would run the WebGL2 fallback anyway. Paying 3× module weight for a minority path fails §7's byte budget.
- Everything §4 asks for is proven in WebGL2 and partly already in-repo: `AgXToneMapping` + `NeutralToneMapping` exist in the three build; `GTAOPass`/`EffectComposer`/`PMREMGenerator` are already used in `render.ts` (lines 745, 761-798, 1212-1216); half-float targets, CSM, TAA/SMAA and raymarched impostors are all standard WebGL2. ACESFilmic→AgX is a one-line change.
- Revisit WebGPU only if compute-driven clouds become the measured bottleneck — a Phase-I1 finding, not a plan.

### 7.2 Tiers (per §7, mapped onto today's detection)

| Tier | Detect | Budgets |
|---|---|---|
| High | `webgl2` + benchmark ≤300 ms + not low-power | 60 fps, p95 ≤20 ms, DPR ≤2 — volumetric clouds half-res + temporal reprojection, TAA, GTAO, CSM, bloom/grain |
| Medium | `webgl2` + benchmark pass but low-power signal (hc≤4, mem≤2, saveData, **battery** — folded into the tier instead of silently killing GL) or benchmark borderline | steady 30 fps, p95 ≤36 ms, DPR ≤1.5 — impostor clouds, SMAA, no volumetrics |
| Low | `webgl2` + failed benchmark, or `webgl` only | 30 fps, impostor clouds, minimal post |
| Still | no GL at all | §8 still-frames path (reuses `IntroScene` painted-canvas shape) |

Dynamic downgrade after 2 s below target — the existing entry tripwire generalizes into this. Boot benchmark ≤300 ms runs during Act 1's push-in (it measures the room, not the world — the world streams behind it). Every tier lands in `?perf=1` (overlay gains tier/GPU-string/memory — small add, noted for I2/I3).

## 8. Copy truth table

Flags are proposed names for a `src/shell/claims.ts` (I2); "live" = capability exists in this codebase today, verified by code path.

| Claim line (§2/2A verbatim) | Capability flag | Live today? | Evidence |
|---|---|---|---|
| *Every building you've ever walked into was once a sentence.* | none (emotive) | n/a | copy-only; note the engine's strongest builds today are objects/machines, not buildings — see §10 deviation note |
| *Most never leave the notebook.* | none | n/a | copy-only |
| *Close your eyes.* | none | n/a | copy-only |
| **Describe anything. See it in 3D.** | `cap.describe3d` | **LIVE** | `/play?idea=` → `engine.type()` → interpreter → `SpatialView`; deterministic local pipeline, no key needed |
| *Now open them.* | none | n/a | copy-only |
| 5 hero captions (quoted sentences) | none — §9 "no false credit" applies | n/a | captions claim nothing about provenance — compliant |
| caption 2nd line *Built in Someday in 8.4 seconds.* | `cap.heroBuiltInEngine` per object | **FALSE** | no hero is engine-built; line must stay hidden per §2 rule |
| *Everything here began as a sentence.* | none (emotive) | n/a | copy-only |
| *Built in X seconds.* (5a, live-measured) | `cap.proofBeat` + live timer | mechanism LIVE, **bar not met** | `engine.type()` builds live and elapsed time is trivially measurable; realism bar on Medium unmet → stays behind flag per §2 gate |
| *"Lower the back."* second edit | `cap.typedEdit` | **LIVE** | typed edits mutate params (`identity/seq` evals: "make it narrower" → width_mm) |
| *Say it. See it. Change it.* | `cap.speech` ∧ `cap.describe3d` ∧ `cap.typedEdit` | **LIVE** | `SpeechEngine` wired (`engine.ts:236,2088`, `micSupported`); caveat: Web Speech absent in Safari/Firefox → key to `micSupported` |
| *This one's yours.* / labels / placeholders | none | n/a | copy-only |
| *It appears in 3D in seconds.* | `cap.describe3d` ∧ ≤10 s bar | **LIVE** | Master Phase 2 report: first creation <10 s, ops p95 0.3 ms |
| *Change anything by saying so.* | `cap.speech` ∧ `cap.typedEdit` | **LIVE** | same as above; "anything" is aspirational — interpreter covers the stated grammar |
| *When it's right, have it made.* | `cap.commerce` | **FALSE** | commerce is Master Phase 4; `.btn.commitment` styled, no consumer; Makers door honestly says "soon" → **line must not render** |
| *Or step inside it.* | `cap.stepInside` | **PARTIAL** | `Workspace.tsx:191-199` `enterWorld()` + 'Be' tab + WASD walk exist — **only for `world.generation` builds** (terrain worlds), not object scenes. Show only for world-type creations until widened |
| *Speak it into existence. Literally.* | `cap.speech` | **LIVE** | keyed to `micSupported` ("literally" is false without a mic path) |
| *Explore first* | `cap.explore` | **LIVE** | `/play?world=` presets (4) + Home lanes + library exist; 'explore mode' as a named surface doesn't — enters via the same creation route |
| *Introducing Someday.* (title/share, 90-day) | `flag.launch90` | to build | trivial date flag |
| *Free to start.* (meta, conditional) | `cap.freePlan` | **ambiguous** | no plans/billing exist — everything is free today, but no `plan` concept to key to; wire flag when plans land |
| A/B lines (Test 1 A/B, Test 2) | experiment flags | n/a | A/B framework in I3, off at launch |
| *Built in Someday in 8.4 seconds.* on 5a | measured-live requirement | n/a | timer reads `engine.type()` start→first frame — honest measurement is easy; the flag is the realism bar |

CI truth test (I3): each line registers `line ↔ flag` in one table; test iterates flags off → asserts non-render; asserts no line exists without a flag. Banned-word lint already exists (`copylint.mts` in `verify`).

## 9. Proof-beat object recommendation

**Recommendation: the electric motorcycle.** Fallback: the stand mixer / espresso machine. Defer the chair.

Evidence (last *judged* eval, `eval/reports/2026-12-08-adfc0f8.md`, 31/35; later run 402'd on quota):

| Candidate | Judged | Notes |
|---|---|---|
| **motorcycle** | **4/5** pass (mot-1…4) | Most sculptural render in `eval/renders/adfc0f8/mot-*.png` — reads as a real motorcycle, not a box. mot-5's miss (disc brakes, front wheel) was fixed in `c317c76` (`front_wheel_mm` param + brake discs). It is **already an Act-4 hero** — Act 5 then pays off Act 4 ("the bike from the ridge, built live in front of you"). Editable proof params exist: `seat_height_mm`, `wheelbase_mm`, `front_wheel_mm`, fender variants — a second sentence like *"lower the seat"* or *"spoked wheels"* produces a visible canonical change |
| espresso / toaster / blender / mixer / grinder | 5/5 each | judge-clean but renders read as boxy appliances (see `esp-1.png`) — weaker "film" object on the platform; mixer's bowl/column silhouette is the strongest of them if a non-vehicle is wanted |
| kettle | 2/5 | gooseneck fix landed in `c317c76`, unjudged since — insufficient evidence |
| chair (directive's example) | not in the judged set | `construct/chairAssembly.ts` builds it as **6 literal boxes** with hard-coded oak/beech materials — the weakest geometry of the candidates and "oak and linen" has no linen support. The "lower the back" beat works via the `height` param (`backH = H − seatH − thick`), and `loop-check` proves the edit journey, but the object would need a realism pass before it could face the Act-5 close-up. Pick only if the founder wants the sentence verbatim |

The §2 gate decides shipping regardless: 5a stays behind `cap.proofBeat` until the chosen object builds to the Master Directive realism bar on Medium. The motorcycle is the best evidence-backed target for that bar.

## 10. Deviations from the directive

1. **None taken on code** — audit phase touched no intro/app code.
2. **The 774 kB complaint is stale** — Master Phase 2a already split it: entry is 77 kB gzip, three.js lazy post-Enter (verified).
3. **Prompt-in-URL exists today** (`?idea=`/`?world=`/`?space=` in `Workspace.tsx:111-126`, `Home.tsx:62-63`, `Intro.tsx:47-70`). §6.1 requires session state instead — flagging as a required change in I2, minimal: `Workspace` reads `sessionStorage` before falling back to params (params stay for shareable links — recommend keeping them for `/play?world=` preset links but not for typed prompts).
4. **Opening line flagged** — *"Every building you've ever walked into was once a sentence"* leads with architecture while the engine's judged-best output is objects/machines; §2A says propose copy changes in the report, so: keep it (it's emotive, not a capability claim), but note the mismatch.
5. **Perf overlay gaps** — lacks tier, GPU string, memory (§7 wants all three); one-screen add in I2.
6. **Environment handoff doesn't exist** — product canvas (SpatialView/RoomEnvironment PMREM or WorldView sky) shares nothing with a future platform scene; §6.6's exception (carried prompt + environment preset) will be needed and called out.
7. **Working tree moved mid-audit** — a concurrent process landed `c317c76` (kettle/motorcycle fixes) during the audit and swept my probe scripts and regenerated screenshots into it; `src/space/spec.draft.ts` remains untracked (not mine). Numbers above were re-verified after that commit.
8. **intro-check's draw-call check is vacuous** — it asserts `≤150` and passed on `drawCalls:1` from the fallback; the probe suite should assert the WebGL scene actually mounted (e.g., `drawCalls ≥ 20` on the GL journey, or a battery mock in CI) — noted as a probe fix for I2, not a gate change.

## 11. Open risks

1. **Silent battery disable** (`battLow`) — real users on ≤20 % unplugged see the poster forever; fix inside the tier system (I2), and meanwhile all probe runs should mock `getBattery` (Appendix A).
2. **Software-GL blindness** — every automated fps number is SwiftShader; the §7 tiers can only be certified on the founder's MacBook/iPhone (as the directive intends).
3. **Hero-asset cost/time** — five photoreal glTF heroes is the largest unpriced work; commissioning needs approval; the §4.11 pre-rendered-plates fallback may be needed if real-time lookdev fails.
4. **Splat workflow unproven** — three-compatible splat rendering adds a dependency; the authored-interior fallback must stay real.
5. **Act-5 realism** — even the best engine build is concept-model grade today; 5a stays flagged off until it clears the bar — plan for 5b-only as the default ship shape.
6. **Copy mismatch** — "buildings" opening line vs object-strength engine; founder decision.
7. **`enterWorld` scope** — "step inside it" only covers world builds; if 5b keeps that line it must hide for object prompts or the capability must widen.

## 12. Proposed next phase — I1 Lookdev (per §11)

Exactly as the directive scopes it: one frame — the Act 3/4 boundary (platform, cloud sea at dawn, two peaks, glass house) at final quality on High and Medium, WebGL2 pipeline, screenshots at 2560×1440 + iPhone resolution, and the perf JSON. Before that frame is built: fold `battLow` into tier detection (non-visual instrumentation change), and decide the hero-asset sourcing question (§6) since the glass house is in the I1 frame. Estimated scope: atmosphere sky + AgX pipeline + aerial fog + terrain blockout + platform + one hero + PMREM-from-sky — no camera system, no copy, no other acts.

**STOP — awaiting written founder approval.**

---

## Appendix A — Supporting artifacts created this phase

| File | Purpose | Disposition |
|---|---|---|
| `scripts/i0-env-probe.mts` | GL/power detection environment probe | delete in cleanup |
| `scripts/i0-batt-probe.mts` | confirms `getBattery(){level:0.15,charging:false}` trip | delete in cleanup |
| `scripts/i0-gl-probe{,2,3}.mts` | reproduces `loadWorld()` standalone (53 draws OK) and flags | delete in cleanup |
| `scripts/i0-dbg-entry-gl.mts` | `dbg-entry` variant with `getBattery` mocked — **the only way the real scene is measured headless** | keep until the probe suite mocks battery natively |
| `docs/screens/someday/intro/*.png` | refreshed by this phase's `intro-check` runs | kept (regenerated artifacts) |
| `/tmp/entry-gl-*.png`, `/tmp/imagine-*.png` | scratch captures | ephemeral |

All ran against `npx vite --port 5199` (dev) and `npx vite preview --port 4173` (prod `dist/`). `npm run build` green throughout; no lint/test regressions introduced (no source edits).
