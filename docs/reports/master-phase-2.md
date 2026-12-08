# Master Directive — Phase 2: Creation intelligence

## 1. What changed
Two commits: `acc8912` (experience layer) and the intelligence commit below. No PR — still no remote.

**Experience layer (`acc8912`)**
- `src/shell/tokens.css` rewritten to the directive palette: Night/Graphite/Titanium/Silver/Ivory + a single `--first-light` gradient allowed on exactly two uses (`.btn.commitment`, intro horizon line). System type stack (SF reaches Apple; Inter named, not bundled). Light mode. No elevation shadows — depth via blur and hairlines.
- Intro refined: poster-frame threshold (wordmark + Enter), Skip + sound toggle from frame 1, returning-visitor gate (localStorage → doorways), reduced-motion and low-power fallbacks, dawn-lit city fix for the dark-disc islands, doorways **Create/Made/Makers** with honest states.
- **Bundle: 282→77 KB gzip initial** (target ≤200 KB). App/three/rapier load lazily after Enter; three.js never loads pre-Enter (measured 333 KB total, 5 requests).
- `/design` specimen page, `/perf` overlay (fps, frame times, draw calls per act, chunk sizes, JSON export), `components.tsx` kit.
- Lints wired into `verify`: `copylint` (banned words — 3 real violations fixed), `contrast` (body ≥4.5:1, 12 pairs), `firstlight` (allowlist).

**Intelligence layer (this commit)**
- **Four directions**: a first prompt yields 4 readings on declared axes (proportion/material/finish/size) as live 3D, <3ms headless. Spoken counts honored (3→3, 4→4). Picking one makes it current; others stay branches.
- **Next-op chips**: deterministic `nextOpsFor` (core + idea variants) — 3–5 sentences under the readback; each runs through the same interpreter. Recomputed per revision.
- **Visible assumptions**: "assumed: width 340 mm · height 380 mm · … · walnut body · marble counter · studio light — say to change" under the readback.
- **References**: `world.references` structured into inspiration/required/optional/avoid/preserve; "like my kettle" resolves saved ideas and carries material/language into the new DNA (cross-idea memory); avoid-refs suppress matching seeded attributes; `scripts/reference-tests.mts` — **14 checks, all pass**.
- **DNA evolution**: "make it more minimal/retro/brutalist" → typed `modify` on `designLanguage`; creation style words seed DNA.
- **Accuracy labels**: `src/core/accuracy.ts` — Makeable (templates)/Measured(tier-3)/Grounded(tier-2+catalog)/Sketch(free); chip in UI next to next-ops.

## 2. Bars this phase touches
| Bar | Result | Status |
|---|---|---|
| Understanding | 18/20 judged (gemini-3.5-flash), 10 unjudged (quota); +four-directions now satisfies "1 of 4 right" structurally | partial — judge recalibration pending |
| Domain selection | 20/20 (author-written) | PASS |
| Speed | ops p95 0.3ms; directions p50 1.5ms / p95 2.7ms (<2s); first creation <10s; **initial JS 77KB gzip (<200KB)** | PASS |
| Identity | 0 drift (state + DNA) | PASS |
| Reference tests | 14/14 | PASS |

## 3. Verification
verify OK (boundaries 22 layers, copylint, contrast, firstlight, build, lint); tsc clean; test:browser, shell-smoke, intro-check (5 journeys), a11y all pass; idea-tests 60/60; domain-tests 20/20; eval:quick **147 pass / 0 fail**; acceptance 1726✓/0✗.

Screenshots: `/tmp/p2a-intro-{1..4}.png`, `/tmp/p2a-design.png`, `/tmp/p2a-perf.png`, `/tmp/p2b-{1..4}.png`.

## 4. Top failures / limits
1. Judge still uncalibrated + quota-bound on the shared key (18/20 judged; mix/gri never re-judged).
2. `.btn.commitment` styled but no consumer — needs commerce (Phase 4).
3. Video fallback is poster+crossfade — a real pre-rendered video needs a founder-supplied render.
4. Inter unbundled (system fallback only) — bundling is a dependency decision for the founder.
5. Made/Makers show honest empty states until real delivered pieces exist.

## 5. Model calls
Zero code-path calls. ~45 EVAL earlier (judge probes + one partial run).

## 6. Decisions
- Returning-visitor key `someday.intro.seen` (localStorage).
- Poster+crossfade as low-power fallback pending a real video.
- @fontsource packages kept installed, unimported (dependency removal needs approval).
- Cross-idea memory: saved ideas resolve by name for "like my kettle" — copies material family/designLanguage as inspiration, never clones.

## 7. Questions
1. Judge calibration: 20 labels needed in `eval/calibration/labels.json` once the packet is populated.
2. Inter bundle? Dedicated lane keys? Git remote?
3. Any pilot maker yet — needed for Made content and Commerce pilot templates.

## 8. Next step
Phase 3: Product vertical — scenario 2 (motorcycle), photo→twin, MeshProvider, "build X in Y", drag handles, looks, memory, live-view realism, captures, links, remix, 100 starting points.

**STOP — awaiting approval.**
