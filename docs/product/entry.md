# SOMEDAY — THE ENTRY
## Devin directive: intro rebuild (SWE-2 High)

This directive replaces the current site intro completely. It sits under the Master Directive (docs/product/someday.md). If anything here conflicts with it, stop and ask.

---

## 0. How to Work

- Audit before you build. Delete nothing before Phase I0 is approved.
- One PR per phase. Each phase ends at a STOP that needs written founder approval.
- Write each report to docs/reports/intro-phase-<n>.md.
- Measure every number you report and state the method. Label software-GL numbers as such; they never count toward a gate.
- When something fails, report it. Never quietly tune a bar until it passes.

---

## 1. The Brief

The current intro doesn't work. The "sky city" reads as blocks, the islands read as dark discs, and the purple palette isn't the brand. Discard the whole visual direction: the procedural city, the palette, the islands, the neon. Keep only the infrastructure that serves the new direction, such as routing, the scroll framework and the reduced-motion pattern, and only if the audit shows it's sound.

**The new direction:** the feeling of the first time you put on a visor and leave an ordinary room for a boundless, living world. Ready Player One is the emotional reference: the cut from a small real place to an infinite one. Execute it with the restraint of an Apple product page and the calm of a luxury hotel at dawn.

**The test:** a stranger sees any frame of it and thinks *film*, not *game*.

**The messaging follows David Ogilvy** (section 2A): one big idea, the benefit stated beside the name, specifics instead of adjectives, captions that carry the message, a live demonstration, and only claims that are true today.

---

## 2. The Experience: Five Acts, One Continuous Camera

There are no cuts. One camera travels the whole way, and the viewer controls the pace.

### Act 1 — Here
5 a.m., blue hour. A real desk by a tall window with mountains outside, still dark. One warm lamp.

On the desk: an open notebook with a pencil sketch of a house facing east, a ceramic cup, and the visor.

Camera: a slow push-in with shallow depth of field.

- Copy 1: *Every building you've ever walked into was once a sentence.*
- Copy 2: *Most never leave the notebook.*

### Act 2 — Threshold
The camera reaches the visor. A first-person lift and put-on follows:

1. The visor's inner rim enters from the top of frame.
2. The edges vignette and room sound muffles.
3. A soft seal, then 400 ms of black.
4. Boot: a single hairline of Ivory light crosses the center and widens. The wordmark SOMEDAY resolves inside it, its tracking tightening. One quiet tone. Beneath the wordmark, in Titanium, the promise: *Describe anything. See it in 3D.*

At natural scroll speed this runs 4–6 s.

- Copy (before the seal): *Close your eyes.*

### Act 3 — Arrival
The line of light opens like eyelids. You stand on a platform of pale stone and brushed titanium, with a low glass rail, above a sea of clouds. The light is blue hour, the air is cold and the space is silent. Then the sun breaks the horizon: First Light becomes literal sunlight.

- Copy: *Now open them.*

### Act 4 — The World
As the sun climbs, the haze lifts off the world across the cloud sea: peaks and ridges carrying things people imagined, each at real scale. The camera makes one continuous flight past them.

The five hero objects mirror Someday's acceptance scenarios. Each caption appears on focus, set in quotation marks: it's the sentence a person would say to make that object.

| Object | Caption on focus |
|---|---|
| A glass house cantilevered off a cliff, facing east | *"A glass house on the cliff, facing east."* |
| A mountain hotel, windows lit warm | *"A hotel above the weather. Every window lit."* |
| A small café on a ridge at the top of a lift line | *"A café at the top of the lift."* |
| An electric motorcycle, headlight moving along a slender road between two peaks | *"An electric motorcycle for mountain roads."* |
| A colossal Scotch-yoke mechanism in brass and steel, the height of a building, turning slowly in the open air and catching the sun | *"A machine that turns a circle into a line."* |

When Someday can build one of these to the Master Directive realism bar, the real build replaces the authored asset, and its caption gains a second line with the measured build time (*Built in Someday in 8.4 seconds.*). Until then the caption makes no claim about how the object was made.

At least four layers of motion run at all times: cloud drift, the light shifting with the sun, moving vehicles and travelers' lights in the distance, and the mechanism. Nothing is static.

- Copy: *Everything here began as a sentence.*

### Act 5 — Proof, then Yours

**5a. Proof.** The camera returns to the platform. A sentence types itself into the field: *"A reading chair by the window, oak and linen."* The founder picks the final object in I0 from what the engine builds best.

- The real Someday engine builds the object live on the platform. No video and no pre-baked asset.
- The elapsed time appears beneath it, measured live: *Built in 8.4 seconds.* If the time isn't measured live, it isn't shown.
- A second sentence types itself: *"Lower the back."* The same object changes.
- Copy: *Say it. See it. Change it.*
- Gate: 5a ships only when the engine builds the object to the Master Directive realism bar on the Medium tier. Until then 5a stays off behind a flag, and 5b follows Act 4 directly.

**5b. Yours.** The object fades. The platform is empty and lit.

- Headline: *This one's yours.*
- A prompt field: a frosted Graphite pill with Ivory text. Label: *Describe what you want to make.*
- The placeholder cycles every 4 s through three specific examples:
  - *A cabin with a reading nook facing the mountains.*
  - *A camera bag that fits a 70–200 lens.*
  - *A lodge bar with the fireplace in the middle.*
- Primary button: *Make it*. Mic button, with the text alternative *Speak instead*.
- Beneath the field, in Titanium, one line each. Each line shows only when its capability is live (section 2A, rule 3):
  - *It appears in 3D in seconds.*
  - *Change anything by saying so.*
  - *When it's right, have it made.*
  - *Or step inside it.*
- Signature: *Speak it into existence. Literally.*
- Secondary link: *Explore first*, which enters the product's explore mode.

Submitting hands off to the product (see section 6).

---

## 2A. Messaging: Ogilvy Rules

**The big idea:** say what you want to make, and Someday builds it in 3D, keeps it the same object while you change it, and helps you make it real. Every line serves that idea or gets cut.

1. **Promise the benefit beside the name.** The first time the wordmark appears, the promise sits beneath it: *Describe anything. See it in 3D.*
2. **Specific beats clever.** Use concrete nouns, real objects and measured numbers. Adjectives never do the selling.
3. **Tell the truth and make it fascinating.** No line claims a capability that isn't shipped and passing its Master Directive bar.
   - Build a copy truth table: every claim line is keyed to a capability flag, and a line whose flag is off never renders.
   - A CI test enforces it.
   - Numbers on screen are measured live, never typed in.
4. **Captions carry the message.** After headlines, captions are the most-read words on a page. Every caption is a quoted sentence a real person could say.
5. **Demonstrate the product.** The proof beat (5a) shows the real engine working. The demonstration is the argument.
6. **Plain words.**
   - Sentence case. No puns, no jargon, no "AI" in display copy, no exclamation marks.
   - At most 12 words per screen.
   - The banned-word lint applies: best, amazing, revolutionary, seamless, world-class, game-changing, effortless, cutting-edge, magic.
7. **One action.** The page ends on one primary action, *Make it*. Everything else is secondary.
8. **Same words everywhere.** The opening line, the promise and the signature match the launch ad, the page title and the share card word for word, so every exposure compounds.
9. **News while it's news.** For 90 days after launch, the page title and share card lead with *Introducing Someday.* A date flag removes it.
10. **Test, don't guess.** After launch, run one A/B test at a time against a single metric: prompts submitted per visitor.
    - Test 1, the opening line. A: *Every building you've ever walked into was once a sentence.* B: *Describe anything. Someday builds it in 3D.*
    - Test 2, the button label. *Make it* against *Build it*.
    - Split 50/50, sticky per visitor. Run each test for at least 14 days and at least 1,000 visitors per arm.
    - Report the result with its confidence interval. The founder picks the winner.

**Metadata and share card**
- Page title: *Someday — Describe anything. See it in 3D.* For the first 90 days: *Introducing Someday — Describe anything. See it in 3D.*
- Meta description: *Describe anything and Someday builds it in 3D. Change it by saying so.* Append *Free to start.* only while a free plan is live.
- Share card: the Act 3 sunrise frame, the headline *Introducing Someday.* and the line *Describe anything. See it in 3D.*

---

## 3. Visual Law

1. **Real light, real air, real scale.** Every frame should read as a film still at dawn.
2. **Color comes from the sun and sky.** Use a physically based atmosphere: cool blue-grey blue hour resolving into warm dawn gold that matches First Light, #F3C98B → #F7E6CF.
3. **Banned visuals:** purple, magenta, neon, cyan glow, synthwave grids, emissive outlines, holograms, HUD reticles, scanlines, glitch effects, floating UI panels in the world, avatars.
4. **UI tokens:** Night #0B0B0D, Graphite #1C1C1F, Titanium #8A8D93, Silver #D9DBDF, Ivory #F6F4EF. Use First Light only for the sunrise and the moment of commitment.
5. **One thing at a time.** One line of copy on screen, and one dominant motion.
6. **Materials:** stone, glass, brushed titanium, oak, linen, brass, snow, rock. All are physically based with real roughness variation. No flat colors, no untextured primitives, no boxes standing in for anything.

---

## 4. Rendering: Why It Stops Looking Like Blocks

1. **Delete the procedural block city** and its generator.
2. **HDR pipeline.**
   - Half-float render targets.
   - AgX tone mapping, with exposure animated against the sun.
   - Correct sRGB output.
3. **Sky.**
   - A physically based atmosphere: precomputed scattering (Hillaire- or Bruneton-style). Three.js Sky is the floor, not the goal.
   - The sun position is animated by the timeline.
   - Image-based lighting is regenerated from the live sky (PMREM) at act boundaries, so every object is lit by the same sky it sits under.
4. **Clouds.**
   - High tier: a sea of clouds as a half-resolution raymarched volumetric layer with temporal reprojection.
   - Medium and Low tiers: layered noise impostor sheets with soft depth fade.
   - Clouds must catch the sun: silver linings, forward scattering (Henyey-Greenstein) and self-shadowing on High.
5. **Aerial perspective.**
   - Distance fog with in-scattering colored by sun direction, plus height fog in the valleys.
   - This is what makes distant shapes read as mountains instead of geometry. Tune it first.
6. **Terrain.**
   - Peaks come from real elevation data: USGS 3DEP (public domain) for the San Juan Mountains.
   - Detail is added with erosion, and surfaces use triplanar rock and snow materials from CC0 textures.
7. **Hero objects.**
   - Authored glTF 2.0 with PBR materials, meshopt or Draco compression, KTX2 textures and three LODs, with baked AO or lightmaps.
   - Far LODs are baked octahedral impostors.
   - Each object has to hold up at its closest camera distance.
8. **Near quality.**
   - GTAO, contact shadows, and cascaded shadow maps for the platform and the nearest hero object.
   - TAA on High; SMAA on Medium and Low.
   - Bloom only on the sun and specular highlights.
   - Film grain at 2% or less.
   - Depth of field only in Act 1.
   - Chromatic aberration only for 300 ms during the boot.
9. **Act 1 room.**
   - Preferred: a Gaussian-splat capture of a real room that the founder records on a phone (Polycam, Luma or Scaniverse; .ply or .spz), integrated with a Three.js-compatible splat renderer.
   - Fallback: an authored interior with baked lighting.
   - The move from the room to the visor is continuous either way.
10. **Renderer.**
    - Keep Three.js and don't port the engine.
    - Use the WebGPU renderer with WebGL2 fallback only if the audit shows the current stack supports it cleanly. Otherwise use WebGL2.
11. **Realism fallback.**
    - If Phase I1 lookdev fails the film-still test in real time, propose rendering the far world (sky, cloud sea, peaks, distant objects) as pre-rendered HDR plates or video from the same scene at offline quality.
    - The platform, near objects and camera stay live.
    - This needs founder approval before any work starts.

---

## 5. Page Design System

**Type**
- Font stack: -apple-system, "SF Pro Display", Inter fallback.
- Headlines: 40/44 on mobile, 72/80 on desktop, weight 600, tracking −0.022em, sentence case.
- Captions: 15/20, Titanium.
- Wordmark: SOMEDAY in caps, tracked +0.2em.

**Layout**
- 8-pt grid.
- Copy sits in the lower third or dead center, never both on one screen.
- Respect safe areas on every device.

**Chrome**
- Top bar: wordmark on the left, *Skip* on the right in Titanium. *Skip* becomes *Enter* in Act 5.
- Sound toggle at bottom left.
- A 2 px Titanium hairline at 40% opacity along the bottom shows timeline progress.
- Nothing else.

**Motion**
- Copy enters over 600 ms on cubic-bezier(0.22, 1, 0.36, 1) with a 12 px rise, and exits over 400 ms.
- UI uses springs (stiffness 170, damping 26). Nothing bounces.
- The camera follows velocity-eased splines with capped angular velocity and no jerk.

**Input**
- Scroll, trackpad, touch, arrow keys and space all drive one timeline, scrubbable in both directions.
- Use a sticky canvas mapped to native page scroll, so native scroll physics apply and back/forward navigation never breaks.
- After 4 s idle, the camera drifts forward at half speed. Any input returns control.

**Sound**
- Off by default.
- When on: one ambient pad, the boot tone, and wind on arrival.
- Original or licensed. Record the license.

**Returning visitors**
- Open directly on Act 5b with a *Replay* link.
- Wrap localStorage in try/catch.

**Copy rules**
- Section 2A governs all copy.
- Use the copy in sections 2 and 2A verbatim. Propose changes in the report; never ship them unapproved.

---

## 6. Handoff Into the Product

1. On submit, the field collapses into a thin line of First Light, and the product's creation route (identify it during the audit) loads with the prompt carried over in session state. Never put prompt text in the URL.
2. The product canvas opens in the same environment as the platform, with the same sky, sun angle and IBL, so arrival feels like one place.
3. Submit to first visible creation: 10 s or less, per the Master Directive bar.
4. If creation fails, show the product's honest build state (built, approximation, needs input, failed). Never a placeholder that pretends.
5. *Explore first* enters explore mode the same way.
6. The proof beat (5a) and the handoff use the same engine instance, warmed in the background during Act 4.
6. Don't modify the creation engine, ImaginationState or the contracts. The only exception is the minimum needed to accept a carried prompt and an environment preset; call that out in the report.

---

## 7. Performance and Devices

**Tiers** are chosen by a boot benchmark of 300 ms or less, with automatic downgrade after 2 s below target:

| Tier | Devices | Target |
|---|---|---|
| High | Apple M-series laptops and desktops, discrete GPUs | 60 fps, p95 frame ≤ 20 ms, DPR cap 2 |
| Medium | iPhone 13 and newer (Safari), recent iPads, integrated GPUs | Steady 30 fps, p95 ≤ 36 ms, DPR cap 1.5 |
| Low | Older devices | 30 fps with impostor clouds and no volumetrics |

**Load**
- First frame of Act 1 in 2.0 s or less on throttled Fast 4G.
- LCP 2.5 s or less; CLS 0.
- Initial JS 200 KB gzip or less. The old 774 KB entry chunk must be split.
- Assets stream per act, with the next act prefetched.
- Total intro transfer: 25 MB or less on High, 12 MB or less on Medium.

**Measurement**
- Ship /?perf=1: an overlay showing fps, p95 frame time, draw calls, tier, GPU string and memory.
- Ship a script that plays the full timeline automatically and writes a JSON summary.
- The founder runs it on his MacBook and iPhone. Those numbers go in the report and decide the gate.

---

## 8. Accessibility and Fallbacks

- **Reduced motion:** prefers-reduced-motion shows five still frames rendered from the same scenes, crossfaded, with the same copy and no camera flight.
- **No WebGL or WebGPU, or a failed Low tier:** the same still-frames path.
- **Keyboard:** every control is focusable with a visible Ivory focus ring. The field has a label, and the mic has a text alternative.
- **Contrast:** WCAG AA for all copy over imagery. Use a subtle local scrim where needed.
- **Audits:** axe-core reports 0 violations.

---

## 9. IP and Asset Rules

- **Ready Player One is a feeling reference only.** Use nothing from the book or film: no names, locations, characters, vehicles, visor or suit designs, keys, 1980s pop-culture references, logos, music or recognizable compositions.
- **The visor is Someday's own:** one curved band of brushed titanium, an ivory fabric interface and dark curved glass. It must not resemble Apple Vision Pro, Meta Quest or the film's visors.
- **Approved sources:** CC0 (Poly Haven, ambientCG), public domain (USGS 3DEP), purchased with a web-redistribution license, or original work.
- **License log:** record every asset in docs/assets/LICENSES.md with its source URL, license, author and file paths.
- **No brands:** no real brand marks on any object. The motorcycle carries no badges.
- **No false credit:** never caption a world object as made in Someday unless Someday made it.

---

## 10. Quality Bars

The founder runs the human-rated bars (1–4) on a phone, with people who haven't seen Someday.

1. **Film still.** Show frames from Acts 1, 3 and 4 for 3 s each and ask "Film, photo or video game?" Pass: 4 of 5 say film or photo for Acts 3 and 4.
2. **Not blocks.** Ask people to describe Act 4 in five words. Pass: 0 of 5 use *block, box, Minecraft, game* or *toy*.
3. **Understanding.** After the full intro, 4 of 5 can say in their own words what Someday does.
4. **Desire.** 3 of 5 type or say something into the field unprompted.
5. **Palette (automated).**
   - Intro code contains no color literals outside the token set and the sky model.
   - A screenshot hue check across 20 timeline samples flags any purple/magenta cluster (hue 260–320°, saturation above 25%) covering more than 1% of the frame.
6. **Performance.** Section 7 targets, measured by the founder on real devices.
7. **Accessibility.** axe-core reports 0 violations, and the reduced-motion path is complete.
8. **Recall (human-rated).** 24 hours after viewing, 4 of 5 people recall the name Someday and say what it does.
9. **Truth (automated).** With each capability flag off, its claim line doesn't render, and no claim line exists without a flag.

---

## 11. Build Order

Every phase ends at a STOP.

**I0 — Audit and plan.** No visual code in this phase. Deliver:
- An inventory of the current intro: routes, files, bundle sizes, the sky-city generator, the headset shader, the scroll system, and assets.
- A delete/keep list with reasons.
- A top-down camera path diagram and descriptions of six key frames.
- The asset list with sources and licenses.
- The tier plan and the renderer decision (WebGPU or WebGL2).
- The copy truth table: every claim line, its capability flag, and whether that capability is live today.
- A recommendation for the proof-beat object, based on what the engine builds best today.

**STOP.**

**I1 — Lookdev.** Build one frame and nothing else: the Act 3/4 boundary, with the platform, the cloud sea at dawn, two peaks and the glass house, live at final quality on the High and Medium tiers. Deliver:
- Screenshots at 2560×1440 and at iPhone resolution.
- The perf JSON.

**STOP.** The founder runs the film-still test on this frame. Nothing proceeds until it passes or the founder approves the section 4.11 fallback.

**I2 — The journey.** Deliver:
- All five acts, with camera paths authored separately for 16:9 and 9:16.
- The timeline, scroll and idle systems.
- The copy.
- The remaining hero objects, the visor, and the Act 1 room (splat or fallback).
- The motion layers and the product handoff.
- The proof beat (5a) behind its flag, plus the capability-flagged claim lines.

**STOP.**

**I3 — Finish.** Deliver:
- Sound, the reduced-motion stills, accessibility and the returning-visitor path.
- Dynamic tier downgrade.
- Bundle splitting and per-act streaming.
- Analytics events: act_reached, skip, replay, proof_viewed, prompt_submitted, handoff_success. No PII and no prompt text in analytics.
- The page title, meta description and share card (section 2A), with the 90-day date flag.
- The truth-table CI test.
- The A/B framework, built but switched off until launch.
- Removal of the old intro code and assets.

**STOP.**

**I4 — Verification.** Run every bar in section 10 and attach the evidence. Open an issue for each failure with a proposed fix.

**STOP.**

---

## 12. Rules

1. Audit first. Delete nothing before I0 is approved.
2. Stay inside the intro and the handoff. The Master Directive governs everything else.
3. Every gate needs written founder approval.
4. Show only what works: no fake product UI and no fake creation.
5. Report honestly: give measured numbers, state each method, and label software-GL results.
6. No new paid services, API keys or asset purchases without approval. List the costs in I0.
7. Keep main green: typecheck, lint, tests and the existing verify script.
8. Don't change the brand tokens or the copy. Propose changes in the report instead.
9. When in doubt, choose less. Every element must earn its place.

---

## 13. Report Format (each phase)

1. What shipped, in three sentences.
2. Screenshots of each act built so far, in 16:9 and 9:16.
3. Perf JSON per device, with the method stated.
4. Results against each bar touched in the phase.
5. Deviations from this directive, with reasons.
6. Open risks.
7. The proposal for the next phase.

---

SOMEDAY LABS: SPEAK IT INTO EXISTENCE. LITERALLY.
