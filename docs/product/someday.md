# SOMEDAY LABS
## Universal Creation Engine: Master Directive for Devin

This master directive supersedes every earlier Someday prompt. If the Object Slice or Commerce script is in the repo, treat it as added detail for its phase; where they differ, this directive wins.

### 0. HOW TO WORK

- Work through the phases in section 13, in order.
- Every phase ships working functionality in the existing application. Never substitute architecture documents, mockups, hardcoded responses, static demos or disconnected category demos for real capability.
- If a phase needs a foundation that doesn't exist yet, build it inside that phase.
- Each phase ends at a **STOP**: write the report in section 15, open one PR, and wait for the founder's written approval before merging or starting the next phase.
- Start every session by reading `docs/product/someday.md` (once it exists) and `docs/reports/`. Verify earlier work against this directive, then resume at the first phase that hasn't passed.

### 1. MISSION

Transform the existing Someday application into a Universal Creation Engine: a persistent computational environment where people express an idea, and the system understands what they intend, constructs it, and lets them interact with it, change it, explore alternatives, simulate it, have it made and keep developing it over time.

We are not building another image generator, chatbot, CAD application, interior design application or collection of disconnected AI tools. We are building one creation platform with specialized intelligence for every discipline, from architecture, products and engineering to fashion, business models and game worlds: anything expressible as structured objects, environments, models and simulations. Adding a discipline never requires rebuilding the application.

Someday serves people creating for fun, makers and brands developing products, artists building worlds, and engineers and founders testing a first thought. Fun and serious use share one engine and differ only in how far they take the loop:

**Imagine → Construct → Manipulate → Set in motion → Observe → Experiment → Compare → Refine → Realize.** Made things spark the next idea.

### 2. AUDIT FIRST

Before changing anything, inspect the whole codebase: architecture, state, generation, the Gemini integration, rendering, 3D construction, manipulation, persistence, interpretation, the interface, and tests and known failures. Report what works, what is incomplete, what to extend and what to replace.

**Known context** (starting points, not proof of completeness):

- Someday / Persistent Imagination, on the founder's machine at `/Users/breckleflore/imagine`. Development runs with `VITE_IMAGINE_CONSTRUCT=1`.
- `ImaginationState` is the canonical state. `HybridVisualState` keeps spatial, appearance and validation in sync. A provider abstraction exists, with a planned `MeshProvider`.
- Gemini runs through `src/generation/gemini.ts` (image model `gemini-2.5-flash-image`, capability level 3). Server routes: `/api/imagine/status`, `/api/imagine/represent`, `/api/imagine/resolve`, `/api/imagine/assemble`. Credentials stay server-side (`GEMINI_API_KEY` / `GOOGLE_API_KEY`).
- Each LLM lane needs its own key: `IMAGINE_RESOLVE_KEY`, `IMAGINE_PROPOSE_KEY`, `IMAGINE_EVAL_KEY`. A shared, exhausted free-tier key has caused failures that looked like logic bugs.
- `docs/architecture/universal-build.md`: reference lane (§1.4), articulation layer (§1.5), `MeshProvider` (§4.1), IP policy (§4A; `imagine.ip.marks='omit'` by default).
- The generation ladder: construct domains, catalog (`src/core/catalog.ts`), resolver, grounded retrieval, dimensions fallback, spec-to-geometry compiler, free path. Reference-driven construction with part decomposition and deterministic fitting.
- The accuracy program: tiers 1 to 3, `report.ts` and the `/accuracy` QA route. Build states: built, approximation, needs input, failed.
- Motion playback (the rocket), `chairAssembly`, the intro (threshold, four-act headset entry, sky city, doorways to `/play`) and the legacy experience at `/legacy`.

### 3. PRINCIPLES AND CONTRACTS

1. **One engine, one state.** `ImaginationState` is the single source of truth; every view, sentence, handle, motion, simulation and order reads and writes it.
2. **Creations persist.** They are computational objects that evolve, never disposable generations.
3. **Identity.** A change touches only what it targets. Everything else stays byte-identical.
4. **Understand, then build.** Interpret the intention before constructing, and keep every element coherent with the whole.
5. **Words and hands are equal.** A sentence and a drag produce the same typed operation, and conversation and view stay in sync.
6. **Looking never changes the design.** Camera, selection and playback never write state.
7. **The model proposes; code decides.** AI interprets intent and proposes changes; validated code mutates state; the renderer owns representation.
8. **One live view.** The viewport is a single real-time object: never a photo laid over 3D, and never a visible switch between the two.
9. **Honesty.** Every build carries an accuracy label. Visualizations, estimates, conceptual simulations and verified results are labeled as what they are.
10. **Freedom with precision.** People can imagine anything. Templates are a precision tier for builds that can be ordered, never a limit.
11. **Motion and presence.** Things move as naturally as they hold still, and entering anything is always first person.
12. **Restraint.** One primary action per screen, and every number specific.

**Contracts.** These are absolute.

1. Every change is a structured operation with a revision number. Interpretation writes state, never pixels. An invalid operation is rejected with a reason and never half-applied.
2. Every render or capture job carries its source revision. A result for an older revision is stored under that revision and never shown as current.
3. Every representation is rebuilt from state, never from a previous image. Depth, normal and mask passes from the 3D view may guide an image model.
4. An order is a revision. Approval freezes it, the maker builds to its state hash, and the proof check compares the finished piece with that hash. An order changes only through a change order the buyer approves.

### 4. THE FIVE SYSTEMS

**A. Intent and interpretation.** People speak, type, upload images and references, or act directly. For "a café inspired by the Madeline Auberge Collection, with black floors and deep red walls" or "an electric motorcycle with a lightweight aluminum frame," the engine identifies the creation, its domains, purpose, appearance, functional requirements, references, constraints, materials, dimensions, relationships, intended interactions and unresolved assumptions. Assumptions appear as defaults the person can change, never hidden.

- **Four directions.** A first prompt returns four valid readings, distinct along declared axes, as live 3D within 2 s. Picking one makes it current; the others stay as branches.
- **Next operations.** After every applied operation, three to five likely next operations appear as one-tap chips. Each runs as a sentence through the same interpreter.

**B. Design DNA.** Every creation carries a persistent Design DNA: identity, purpose, domains, design language, visual and functional characteristics, materials, colors, proportions, geometry requirements, structural relationships, environment, performance requirements, constraints, user modifications and design principles. A mountain café might read: Contemporary Alpine; intimate and dramatic; black stone, walnut and textured plaster; oxblood, charcoal and warm ivory; warm, layered, indirect light. A product might read: minimal industrial; aluminum, composites and rubber; targets for ergonomics, portability and durability. The structure is the same, and the attributes are domain-specific. Design DNA lives in `ImaginationState`, is versioned with every revision, and is the first thing the Identity test checks.

**C. Domain intelligence.** Domains are registered modules, never separate applications. Each module defines its identification rules, object types, required attributes, design principles, geometry, material knowledge, constraints, relationships, validation rules, representations, simulations and evaluation criteria. Initial modules: architecture and interiors; product and industrial design; mechanical engineering; electronics and hardware; automotive and transportation; fashion and apparel; business and operations; landscape and environment; world building and entertainment. The system selects domains from intent and combines several in one project: a restaurant can span architecture, interiors, furniture, lighting, kitchen equipment, operations and brand. Each domain's precision tier holds templates, catalog concepts and maker twins (a maker's real product rebuilt as an editable template): parametric, editable to the millimeter, and the only builds that can be ordered.

**D. Construction and representation.** The creation is structured, persistent and manipulable; an image is never the creation. Every representation comes from the same state: structured 3D, parametric, technical (assemblies, dimensioned views), data (business models, assumptions, simulations) and image.

- **The viewport rule.** The viewport shows the structured 3D creation, never a generated still. Realism there comes from the renderer, and later from AI refinement inside the engine. Generated images are **captures**: made on request for sharing, business content and proofs, conditioned on depth, normal and mask passes, and kept in a captures tray.
- **The 3D engine.** Extend the existing Three.js / React Three Fiber stack with persistent object ids, hierarchy, grouping, selection, inspection, transforms, duplication, deletion, component relationships, GLB/glTF import, multiple viewpoints, scene persistence and restoration, and procedural geometry where it fits.
- **Open builds.** Anything beyond the precision tier (a 2024 Porsche Cayenne Coupe, a Stratocaster, the Eiffel Tower) runs through the generation ladder, reference-driven construction and the image-to-3D `MeshProvider`. One to four photos can become a twin. "Build X in Y" places an object in a setting at true scale. Brand marks are omitted by default.
- **Accuracy labels.** Every build carries one, beside its existing build state:

| Label | Meaning | Orderable |
| --- | --- | --- |
| Makeable | A template or twin inside a maker's bounds | Yes |
| Measured | Every relevant dimension validated against references (tier 3) | After a maker twins it |
| Grounded | Some dimensions validated, the rest from priors (tier 2) | No |
| Sketch | Approximate shape with no validated dimensions (tier 1 or free path) | No |

**E. Persistence and evolution.** Persist the full creation with its generation, version and branch history. Support save, restore, undo, redo, history, branching, and comparing any two versions side by side at the same camera. A change propagates only along real dependencies: resizing a room moves furniture and changes circulation, and reshaping a product's shell rearranges what's inside. Nothing else regenerates.

### 5. PIPELINE AND OPERATIONS

Intention → interpretation → domains → Design DNA → specification → constraint and relationship validation → construction → rendering → interaction → operation → state update.

Every message passes through only the stages it needs; a message is never automatically a new generation. The fourteen typed operations: create, modify, inspect, explain, compare, duplicate, delete, move, resize, replace, reinterpret, branch, simulate and export. "Make the walls red" modifies the right materials on the right objects. "Try an entirely different interpretation" creates a branch and keeps the original.

### 6. EXPERIENCE

**The first minute.** A first-time visitor sees something striking within 10 s of choosing Create, with no account.

1. The intro: threshold, the four-act headset entry (seat, seal, boot, arrive), the sky city, and three doorways: Create, Made and Makers. Skip works from the first frame, and returning visitors land on the doorways. Known fixes: the islands read as dark discs, initial JavaScript is 774 KB against a 200 KB target, and frame rate has been measured only on software GL.
2. Create opens one sentence box with three example chips, one of them "Surprise me".
3. Four directions appear in 2 s, with next-operation chips under the readback.
4. Saving or sharing asks for an account; nothing before that does.

**Conversation and hands.** The interface treats creative and technical language as operations on the existing creation ("Keep the black floor, but make the room feel warmer"), and every operation gets a specific readback ("Narrower by 10%, now 210 mm"). Alongside sentences:

- **Select and inspect.** Select any component, then move it, change it or describe the change.
- **Drag handles.** A drag emits the same typed operation a sentence would, with millimeters updating live.
- **Looks.** Studio, Morning kitchen, Golden hour and Gallery change surface, backdrop and light together.
- **Locks.** "Keep the handle as it is" blocks later operations on that component.
- **Memory across ideas.** "Like my kettle, but in walnut": parts and materials carry across creations, and a personal palette becomes the default.
- **Starting points.** 100 curated, remixable creations across domains.

**References.** Images, descriptions, existing creations and supported URLs become structured attributes, sorted into inspiration, required, optional, avoid and preserve. "Inspired by the Madeline Auberge Collection, but a completely different café" means translating its design language into an original space. Several references combine into one coherent system (the warmth of one, the palette of another, the furniture language of a third), never a collage and never a literal copy.

**The feel.** An Apple-grade creative platform with the restraint of a luxury house. The creation is the hero, and panels float over it as glass. Springs, not easing curves; every change visible within 100 ms.

- **Color.** Night #0B0B0D, Graphite #1C1C1F, Titanium #8A8D93, Silver #D9DBDF, Ivory #F6F4EF. First Light (#F3C98B to #F7E6CF), the only warm accent, appears only when a design becomes an order and when a finished piece is revealed.
- **Type.** The system font stack, never bundled, with Inter as the fallback, on an 8-point grid.
- **Copy.** Specific numbers, no superlatives. A lint blocks best, amazing, revolutionary, seamless, world-class, game-changing, effortless, cutting-edge and magic.

### 7. REALISM

No generic AI look: coherent proportions, consistent materials, believable light, consistency across viewpoints, and aesthetics true to each discipline. Photoreal, conceptual, technical and stylized modes all draw on the same state.

- Judge realism in the live view: an object should read as a photograph while you orbit it, at true scale.
- Fix first: ambient occlusion, contact shadows and fine surface detail. The last realism gate failed on exactly these.
- Every template and domain object ships with a hero camera, studio light and a default surface.
- Use scanned, properly licensed materials (for example, CC0 from Poly Haven or ambientCG), each matched to its prompt phrase.

### 8. SIMULATION, MOTION AND PLAY

**Simulation.** A registry of providers, so new solvers never touch the core. Initial coverage: circulation, light and area studies; dimensions, weight, compatibility and basic ergonomics; kinematics and parameter sensitivity; revenue, cost, margin and pricing scenarios; environmental lighting. Every result shows its inputs, assumptions, outputs, uncertainty and limitations. Nothing illustrative is ever presented as verified engineering, structural, safety or regulatory validation.

**Motion.** Four modes: authored ("spin the blades slowly"), procedural (a fan that oscillates), analytical (a launch arc) and physics (a chair that tips). There is no universal physics engine, and playback never changes the design.

**Play.** Triggers (zone, touch, timer, variable), actions (move, rotate, animate, show or hide, speak, sound, change material, spawn), conditions, variables (score, inventory, choice) and scenes. All are written in sentences and stored as typed behavior in `ImaginationState`. Play changes only variables, never the design. The ladder: playable objects, walk-through rooms, games and scenarios, then worlds.

### 9. TOGETHER AND WORLDS

Any creation opens from a live link, without an account. A remix branches the creation and keeps a credit link to its source. Two people can edit one branch live, with authorship on every readback and locks against collisions. Rooms bridge objects and worlds, and worlds start only after rooms pass the Identity bar. Worlds are generated, built and entered, always in first person, and people create from inside them.

### 10. REALIZE

- **Share.** Live links, and a Design, Delivered card once a piece is made.
- **Export.** Spec sheet, parts list, dimensioned drawing, glTF and state JSON, all generated from state.
- **Make.** Only Makeable builds can be ordered.
  - Price is a function of state through the maker's price book, and the ship-by date comes from the maker's lead times. Both appear in every readback.
  - Approval freezes the revision and takes a deposit.
  - The maker photographs the finished piece beside a calibration card, and the proof check lays the frozen design over the photo as a ghost. When the buyer approves the proof, the balance is charged.
  - The maker is paid when delivery is confirmed or 7 days after the carrier marks it delivered, whichever comes first.
  - Each piece ships with a provenance card whose QR code opens its frozen design.
  - Plans and fees are configuration, not code (Starter: free, with an 8% fee per order).
  - Stripe Connect is the default payment candidate; propose the provider at the Phase 3 STOP. Test mode only.
- **Later.** Drops: a creator's design goes to preorder and is made once enough people commit.

### 11. ARCHITECTURE AND RELIABILITY

Logical responsibilities, not files to create: IntentInterpreter, ReferenceInterpreter, DomainRegistry, DomainAdapter, DesignDNA, CreationSpecification, ConstraintEngine, CreationPlanner, ConstructionEngine, RepresentationEngine, Renderer, MaterialSystem, ObjectInteractionSystem, SimulationRegistry, PersistenceEngine, VersioningEngine and ProviderRegistry. Integrate them with the existing abstractions and naming; never duplicate them.

- Every AI integration goes through the provider abstraction. Interpretation, state mutation, construction, rendering and persistence keep explicit boundaries.
- Use incremental rendering, targeted updates, lazy loading, consistency checks, generation status and recovery, and keep the application responsive during background work.
- Initial JavaScript stays at 200 KB or less, with heavy modules loaded on demand. Measure frame rate on real GPU hardware, not only software GL.

### 12. TESTS, SCENARIOS AND BARS

Compilation is never completion. Automated tests cover every system in section 4, every operation, dependency propagation, save and restore, cross-domain workflows, provider failures and rendering consistency.

**Acceptance scenarios.** Each must produce a structured, interactive creation that stays recognizably itself through edits.

1. **Interiors.** "Design a contemporary mountain café inspired by the Madeline Auberge Collection. I want black floors and deep red walls." The reference inspires, the floors and walls are exact, and the room changes without regenerating.
2. **Product.** "Create a futuristic electric motorcycle with a minimalist exterior and exposed mechanical components." Coherent, inspectable, editable components, with identity preserved.
3. **Engineering.** "Create a mechanical system that converts rotational motion into linear movement." The right principle, visible components and motion, clearly labeled as conceptual.
4. **Business.** "Create a café business model with three pricing tiers and let me adjust operating costs." Structured assumptions, live recalculation, and earlier scenarios preserved.
5. **Cross-domain.** "Design a mountain hotel with a restaurant, custom furniture, and a distinctive architectural identity." One project in which architecture, interiors, furniture and hospitality stay consistent through independent edits.

**Quality bars:**

| Test | Bar |
| --- | --- |
| Understanding | First direction right on 8 of 10 fresh prompts; one of the four right on 10 of 10 |
| Domain selection | Correct domains on 18 of 20 mixed prompts, including 5 multi-domain prompts |
| Speed | Operations in 100 ms or less (p95); four directions in 2 s; first creation within 10 s of Create; captures in 30 s (p50) and 45 s (p95) |
| Identity | Zero untargeted drift; 4 of 5 strangers call version 1 and version 10 the same creation |
| Realism | 70% of ratings call it a plausible photograph, on live-view screenshots and on captures |
| Honest accuracy | Every build correctly labeled; no Grounded or Sketch build ever shown as Measured |
| Play | A stranger plays a creation start to finish without instructions in 4 of 5 tries |
| Return | 3 of 5 test users reopen a saved creation within 48 hours |
| Purchase | Every reachable Makeable design shows a price and date, and the amount charged equals the amount quoted |

The founder runs the bars that need people: Identity strangers, Realism, Play and Return. Build the harness that collects and scores them, and never estimate those results yourself.

### 13. BUILD ORDER

Phases 0 to 4 make the core loop and the product vertical excellent first, because they carry the revenue and every later domain reuses them. Each later phase adds one vertical to the same engine.

**Phase 0: Audit and brief.** The audit in section 2. Commit this directive, unchanged, to `docs/product/someday.md`. Confirm each LLM lane runs on its own key. Map every system to existing code (works, incomplete, extend, replace) and estimate each phase. *Gate:* founder approval.

**Phase 1: Foundation.** Extend `ImaginationState` with Design DNA, domains, the specification, components with persistent ids and hierarchy, dependencies, parameters, references, and operation, version and branch history; migrate saved creations forward. Add the domain registry and adapter contract, and register all nine modules with their identification rules and attribute schemas. Schema-validate every model output. Define all fourteen operations: twelve work end to end now, and export and simulate arrive in Phases 4 and 6. Add dependency propagation and full persistence. Reuse the Object Slice eval harness and golden set if they exist. *Gate:* the Identity bar, propagation tests, hash-exact save and restore, old creations open, and `/legacy` still works.

**Phase 2: Creation intelligence.** The interpreter, with every field in section 4A and visible assumptions; Design DNA generation and evolution; reference intelligence; four directions, next-operation chips and the first minute, including the intro fixes; accuracy labels on every build. *Gate:* the Understanding, Domain selection and Speed bars, plus 10 reference tests in which every required attribute appears and no avoided one does.

**Phase 3: Product vertical.** Scenario 2. Exterior forms, components, dimensions and materials, editable with relationships intact. Templates and twins; open builds through the ladder and `MeshProvider`; photo to twin; "build X in Y"; drag handles, looks, locks and memory across ideas; live-view realism (occlusion, contact shadows, detail, scanned materials) and captures; live links, remix with credit and 100 starting points. *Gate:* Scenario 2; the Realism, Honest accuracy and Return bars; photo twins matching their references front and side at 0.9 silhouette overlap or better.

**Phase 4: Realize.** Export from state for every domain with geometry, and the purchase in section 10, in test mode. *Gate:* the Purchase bar, every money path completing in test mode, and exports matching the frozen state hash.

**Phase 5: Architecture and interiors.** Scenario 1. Walls, floors, ceilings, openings, rooms, furniture, fixtures, materials and lighting; dimension changes propagating to placement and circulation; alternative layouts as branches; walking through a room in first person. *Gate:* Scenario 1, and the Identity bar on 5 room sequences of 10 edits.

**Phase 6: Engineering, motion and simulation.** Scenario 3. Components, relationships, assemblies and parameters; the four motion modes on any component; kinematic visualization; the simulation registry. *Gate:* Scenario 3, an unchanged state hash after every playback and simulation, and all five result fields plus the exploration label on every result.

**Phase 7: Business systems.** Scenario 4. Products, services, pricing, customers, costs and operations as structured objects with relationships; financial and operational views; recalculation and sensitivity; scenarios kept as branches. *Gate:* Scenario 4, deterministic recalculation, and every scenario preserved.

**Phase 8: Fashion and apparel.** A garment state model for drape, fit and fabric on the same engine. *Gate:* the Identity bar on 5 garment sequences, and founder sign-off that drape reads as plausible in the live view.

**Phase 9: Worlds, play and cross-domain projects.** Scenario 5 and the play ladder. Geography, buildings, objects, atmosphere and environmental continuity; alternative versions of a world as branches; entering in first person. *Gate:* Scenario 5, the Play bar, and continuity across 10 edits.

**Phase 10: Together, live.** Two-person live editing with presence, authorship and locks. *Gate:* two clients making 100 concurrent edits converge to one state hash with no lost edits.

**Phase 11: Quality.** AI refinement inside the engine, large-scene performance, every scenario end to end, and every regression resolved. *Gate:* all bars and all five scenarios pass in one run.

**Phase 12: Worlds to enter.** Drive the Ferrari with adjustable engine and aerodynamics, labeled as exploration; create from inside the world; one shared world only after safety, moderation and age safeguards are approved.

For Phases 8 to 12, propose detailed acceptance tests at the start of the phase and STOP for approval before building. Not yet phased: multi-view video capture, after photo to twin passes. Research tracks: 4D rendering (until the live view passes the Realism bar) and an autonomous engineering loop (after Phase 6). None of these ships without a founder decision.

### 14. RULES

1. Audit first. Nothing beyond Phase 0 until the founder approves its report, and no phase starts early.
2. Never create a competing state system or a second generation architecture, and never rebuild a working system because another design seems preferable. Preserve working functionality, `/legacy` and saved creations, and keep the application operational throughout.
3. The four contracts and the viewport rule are absolute.
4. The model is never authoritative for geometry, state or persistence, and every model output is schema-validated before it touches state.
5. A failed generation or operation never destroys or corrupts the last valid state.
6. Never show a Grounded or Sketch build as Measured, or an illustrative simulation as verified.
7. Keep `verify` and `eval:quick` green. The golden set and judge calibration belong to the founder; never edit them.
8. Credentials stay on the server, and each LLM lane keeps its own key.
9. Payments run in test mode only. Never request, store or use live keys, and never create a real charge.
10. Never fabricate proof: no invented delivered photos, reviews, made moments, numbers or test results.
11. References inspire and are never copied literally. Brand marks stay omitted by default.
12. Safety, moderation and age safeguards ship before any public feed, public play or shared world.
13. No new model, provider or major dependency without approval.
14. Small, reviewable commits, each stating what changed and which checks ran.

### 15. REPORTS

At every STOP, write `docs/reports/master-phase-<n>.md` with:

1. What changed: files, commits, PR link.
2. Each bar and scenario the phase touches: result, bar, pass or fail, and change since the last run.
3. Screenshots of every screen touched.
4. The top failures, ranked.
5. Model calls per lane.
6. Decisions made, and why.
7. Questions for the founder.
8. The proposed next step.

At completion, deliver a final report of what was built, every test and acceptance result, known limitations and remaining priorities, and demonstrate the application across the initial domains.

The standard: a person can describe almost anything they want to create, and Someday understands it, constructs it, makes it interactive, lets it evolve, and can get it made. We are not building a better prompt interface. We are building an environment where imagination becomes something people can actually work with.

**SOMEDAY LABS: SPEAK IT INTO EXISTENCE. LITERALLY.**
