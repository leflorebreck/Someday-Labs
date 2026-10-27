# Execution and realism foundation

Status: initial execution fixes implemented; Phase A incomplete; Phase B blocked.
Baseline: `da64739`. This work does not certify the earlier roadmap as meeting
the new execution, realism, or universal-operation requirements.

## Reproduced failures

Fixtures use the actual interpreter, reducer, scene builder, and operations.
The regression checks live in the opening “EXECUTION RELIABILITY” section of
`scripts/acceptance.ts`; browser coverage is in `scripts/shell-smoke.mts`.

| Instruction / operation | Intended effect | Baseline result and cause | Correction / regression |
| --- | --- | --- | --- |
| `put the unicorn here` with no unicorn | Unresolved-reference error | `place-object` for the subject; name resolution silently fell back to `subjectId` | Unique reference resolution; missing name yields no operation |
| `put it here` without a terrain point | Request a point | Planned a placement at `[0,0]`; shell and SDK ignored `needsPoint` | No operation without a point; both callers also enforce the flag |
| `put the table here` with two tables | Ask which table | First array match won | Ambiguity yields no operation; first/second references choose stable existing identities |
| `move the snow globe here` | Move that object | Snow weather operation; environmental keywords ran first | Placement resolves before environmental parsing |
| `set-material` for the second of two tables | Change only that ID | ID lowered to a name, then matched the first table | IDs retained in material/color intents; unrelated objects asserted unchanged |
| `delete-entity` for one of two tables | Delete only that ID | Name-based deletion could remove both | ID retained through reduction; sibling identity preserved |
| `place-object` with missing ID | Reject stale target | Subject placed at the requested location | Explicit IDs never fall back to the subject |
| `put the table on the bar`, or `place-on` via the bus | Persist support relationship and move geometry | Reducer set `placedOn`, but `diffWorlds` omitted it; bus/SDK discarded the edit | Diff now includes `placedOn`; bus commit, geometry, undo/redo and portable restoration tested |
| `put the table on the bar` in the browser | Bottom contacts bar top | Table floated; support bounds treated a horizontal foot rail as vertical | Part rotation is included in support bounds; browser asserts actual mesh gap below 1 mm |
| Stack centered boxes in reverse object order | Bottom contact throughout the chain | Origin was treated as the bottom; parents were not evaluated first | Subtract child bottom and resolve supports before dependents |
| `place the engine inside the fuselage` | Containment, or explicit limitation | `set-interior` changed the environment instead | Explicit unsupported response; no containment implementation claimed |
| `move the chair behind the building` | Relative placement | No placement implementation | Explicit unsupported response for covered relationship grammar |
| `move the table 20 meters left` | Twenty-meter displacement | Offset clamped to four scene units | Out-of-range measured commands now refuse explicitly; metric conversion remains blocked on ADR 0006 |
| Rotation with `Infinity` | Reject invalid input | Angle-normalization loop never terminates | Finite-number guard and bounded modulo normalization |
| Stored component size `[2,4,2]`, position `[0,2,0]` | Four-meter height | Scene builder rendered height `0.9`, due to automatic scene normalization | Reproduced; not fixed pending coordinate migration |

Additional coverage includes absolute terrain coordinates (zero, negative,
fractional and kilometer-scale values), surface-command variations, missing
targets, invalid coordinates, unchanged materials and scale after placement,
and missing-pointer terrain brushes. These are regression tests for a limited
subset, not a claim that the requested general placement suite passes.

The existing “put it on a grocery shelf / marble counter / walnut desk”
workflow remains a **presentation scene** request, explicitly captioned that
way. It creates the existing rendered setting, not a reference to an authored
surface entity. Named-object placement does not use that fallback.

## Root cause: incompatible spatial conventions

`ComponentForm` and the assembly prompt specify meters. `assemblyNodes` in
`src/space/scene.ts` normalizes most assemblies to a roughly 1.8-unit stage.
The normalization can change with the aggregate bounds of the assembly.
`WorldObject.offset` is added **after** normalization, in presentation units;
`attachOffset` also uses that presentation frame. Marble assemblies bypass
normalization because the solver consumes their actual coordinates.

`WorldView.buildPlaced` reuses those normalized meshes and seats their bounding
box on terrain whose coordinates are meters. Placement changes the terrain
anchor, but does not restore physical dimensions. The terrain seat samples the
center of the footprint; it is not a general collision/footprint solver.

Simply removing normalization would move existing saved attachments and change
the meaning of saved offsets, playback, camera framing and direct manipulation.
Existing generic objects can also have only a name and descriptors; their
geometry comes from presentation defaults, not authored dimensions.

The requested consistent metric placement and persistent constraints need the
explicit migration proposed in `docs/adr/0006-metric-spatial-state.md`.
No such migration has been applied.

## Rendering audit

Installed versions: Three.js `0.186.1`, three-gpu-pathtracer `0.0.26`
(package ranges in `package.json`; lockfile controls installed packages).

Present:

- `MeshPhysicalMaterial`, transmission, clearcoat, fixed IOR, fabric sheen,
  procedural grain and anisotropic texture filtering.
- ACES filmic tone mapping, plausible product FOVs, PCF soft shadows.
- PMREM reflections derived from `RoomEnvironment`; this is a generated
  environment, not a photographic HDRI asset.
- Rounded box geometry, component forms, specialized rocket geometry.
- Bounded world path tracing, procedural terrain/weather/water and adaptive
  world quality tiers.

Gaps:

- Geometry proportions and transforms can disagree with metric state before
  shading begins. Fixing exposure cannot repair this.
- Unrecognized categories use primitive geometry. An arbitrary new product
  does not automatically gain a detailed, recognizable editable form.
- No integrated photographic HDRI loader, SSAO/GTAO pass, SSR pass, TAA pass,
  or cascaded outdoor shadows was found in the two active renderers.
  PMREM supplies environment reflections, not reflections of nearby objects.
- These techniques are not declared impossible: implementation and hardware
  measurement are still required.
- Current contact-shadow discs approximate contact rather than solve general
  occlusion; large-world terrain seating does not ensure footprint contact.
- `space/passes.ts` produces shaded, depth, silhouette, edges and identity
  masks. It does not produce a normal pass. The existing hybrid job system
  generates state-keyed images; that is not temporally coherent appearance on
  live geometry and does not meet the requested no-still-overlay contract.
- No six-scene, three-distance real-photo comparison has passed. No measured
  60-fps result on a specified mid-range laptop is claimed.

The surface-placement screenshots document a specific geometry/contact fix:
`docs/screens/after/execution-surface-floating-baseline.png` shows the floating
table before the bounds correction; `execution-surface-after.png` shows the
corrected placement. `execution-surface-before.png` shows the scene before
issuing the placement command. These do not demonstrate photographic realism.
The support bounds remain conservative for curved/rotated geometry; they are
not a general surface manifold or collision solver.

## Existing reusable capabilities

- Canonical `ImaginationState`, intents/reducer, engine, history, project files,
  undo/redo, branches, SDK and shell bus already exist.
- Construction has typed plans, domain validation and rocket/chair/marble/
  tower/launcher domains. This should be extended rather than replaced.
- Simulation includes business feasibility models and bounded physical models,
  assumptions, recorded results, sensitivity and comparison. No verified
  driving, flight-control, or banana behavior pack is present.
- The development provider registry has a real internal drafting provider.
  It is not an arbitrary software execution sandbox.
- Story/future modes retain narrative/scenario state; they do not imply a
  general interactive character behavior model.
- Speech uses the existing speech/engine path. Portable project file import
  exists; arbitrary image/file input is not evidence of editable geometry.
- Model output is schema-validated, but the semantic adapter's intent allowlist
  does not expose all spatial operations. The shell, SDK and language paths
  also still lack a shared verified execution-result contract.
- Successful generalization tests A/C for the new execution engine do not
  exist yet. Existing bounded product and placement checks are not substitutes.

## Prioritized implementation after the migration decision

1. Establish metric transforms and migrations without a second canonical
   state. Centralize derived bounds used by rendering, placement and inspection.
2. Implement typed placement planning and verification: surface/containment/
   relative targets, orientation, footprint contact, intersections, sequential
   dependencies, explicit ambiguity and recovery.
3. Route shell, speech and SDK through one execution interface over existing
   intents/history. Return the requested structured result statuses. Register
   only implemented construction capabilities; pass generalization A/C.
4. Fix physical geometry and proportions, then implement the missing lighting,
   reflection, occlusion and antialiasing techniques as measured needs dictate.
   Capture six scenes at wide/mid/macro before changing those render paths;
   compare after shots with attributed real photographs. Do not self-certify
   the hard realism gate from shaders or passing state tests.
5. Validate edits/reload and frame-time budgets. Only after every Phase A gate
   passes, implement the shared operation contract and ground-vehicle/banana
   packs, then aircraft.

## Validation record

Phase A verification after the ADR 0006 metric migration and the shared
execution pipeline (`src/core/execution.ts` → `engine.executePlan`):

- `npx tsx scripts/acceptance.ts` — passed, 1,305 checks. Covers unknown /
  ambiguous / missing references, exact-ID material and delete ops, surface
  placement commit/diff/undo/redo/export/reload, schema-2 migration
  immutability and idempotence across every history node, four-meter geometry
  rendering at four meters, unclamped twenty-meter moves, all supported
  relative relations verified against expected world-frame bounds with
  explicit clearances and rotated reference frames, containment envelope
  checks, cycle rejection, and partial-failure preservation.
- `npx tsc -b` / `npm run build` — passed (existing large-chunk warning only).
- `npm run lint` — zero errors, zero warnings.
- `npm run boundaries` — passed.
- `npx tsx scripts/smoke.ts` — all checks passed.
- `npx tsx scripts/shell-smoke.mts` — all checks passed, zero browser errors.
  Rendered table/bar mesh contact within 1.05e-9 units; support relationship
  survives reload; a missing containment target produces visible feedback
  ("No object named 'the engine' exists.") with the environment untouched;
  world-law ops undo through history as a single commit per plan.
- `npx tsx scripts/a11y.mts` — no serious or critical violations.
- `npx tsx scripts/browser-playback.mts --geometry-only` — rocket geometry and
  identity checks passed.
- No live provider requests were used.

Execution semantics established this pass: one execution plan produces one
history commit (multi-intent ops batch into a single gesture), verification
runs before commit, and unsupported relationships report an honest limitation
rather than mutating an unrelated facet.

Phase A gates still open: **the photographic realism gate is NOT passed.** A
six-scene × wide/mid/macro capture suite now exists
(`scripts/realism-shots.mts`, output under `docs/screens/realism/{before,after}/`)
with three attributed public references under `docs/screens/realism/reference/`
(DPLA Windsor dining chair; Wikimedia Commons marble countertop; Stanton Cafe
& Bar, Brisbane). Defects fixed against the before-captures and references:

- Every grounded node now carries a footprint-sized contact disc (previously
  only lone subjects), and the live SpatialView renders through
  EffectComposer → GTAO → OutputPass: real ambient occlusion at leg/floor
  contact, seat junctions, and wall seams.
- Texture density scales with each part's real span (~one tile per meter)
  and grain runs along tall members; wood/marble/plaster gained bump and
  roughness variation; marble regained cloudy tonal patches with branching
  veins after retuned roughness stopped clipping them.

Honest comparison against the references: geometry is still parametric
primitives (no turned spindles, worn edges, or natural asymmetry), surfaces
lack the references' micro-variation and subsurface depth, and lighting lacks
real-world bounce complexity. **The gate stays open** — the renders are
improved and verifiably grounded, but they do not read as photographs.

Everything else in Phase A is verified: full `npm run verify`, 1,305 acceptance
checks, shell-smoke, a11y, and every heavy journey — marble, loop, assembly,
collab (BroadcastChannel + LAN relay), gesture, embed, worldshot 4/4, lanshot,
r2shot, weathershot, playshot, browser-playback, worldobjshot. During that pass
three real issues were fixed: legacy journey scripts still targeted `/` after
the shell moved the app to `/legacy`; the shell's `.legacy-back` link overlayed
and blocked the legacy app's presence button; and multi-intent ops split into
multiple history commits so one undo could not restore them (plans now batch
into a single gesture).

Pass 2 (realism + Phase B in parallel):

- AO: the live SpatialView renders through EffectComposer → GTAOPass →
  OutputPass, quality-tiered (AO drops first when the frame rate sags);
  creases, joints and contacts darken physically in the after captures.
- Macro materials: bump/roughness micro-relief on wood/marble/plaster, a
  handling-smudge sheen on glossy untextured surfaces, texture density scaled
  to real part span, marble veining deepened against the countertop reference.
- Conditioning passes for the hybrid layer gained view-space normals and a
  material-ID mask (six maps total); `scripts/eval-hybrid.mts` proves every
  provider request carries all six; `scripts/hybrid-spike.mts` measured ~360 ms
  pass latency at 640×360 headless, byte-identical same-state passes, zero
  orbit-triggered provider reruns, and honest live-3D fallback on provider
  failure.
- Interpreter gap fixed: bare-noun product ideas ("a mechanical wristwatch",
  "a leather wallet") now materialize an object — the watch scene in the
  realism suite went from empty to real geometry.
- Scored gate: `docs/screens/realism/RUBRIC.md` — 7 dimensions, 17 captures,
  before 79 → after 106 of 238. Improvement is real but absolute quality is
  still short of photographic. **Verdict: NOT YET PASSED.** Final call is a
  blind side-by-side, not this number.
- Phase B first slice landed: `src/packs/contract.ts` (OperationPack —
  affordances/viewpoints/tunables/environments/fidelity tiers), vehicle pack
  (point-mass lap solver + lap pose + "lap it"/tuning through sim-assume) and
  banana pack (ballistic drop + ripen/peel canonical params → geometry).
  Param utterances on a live motion model now rerun through the same
  sim-assume → simParams → recorded-run path as rockets. 46 new acceptance
  checks; 1,351 total, zero failures.

Watch macro exposure is a known defect — small metallic products clip under
the studio env; fixing product-scene exposure balance is on the realism list.

## Rally-car demo repair

The public utterance sequence `a rally car` → `lap it` → `give it more power`
→ `lap it again` now uses the vehicle model without the construction feature
flag. The matcher recognizes cars, and qualitative pack tuning explicitly
means a 10% parameter change through `sim-assume`; it no longer adds a
component named “power.” The default inferred power is 220 kW, then 242 kW.
The recorded fixed-oval lap changes from 44.14 s to 43.70 s.

The shell playback dock now includes the vehicle model. Click **Play** after
`lap it`, or use **Lap it** on the initial dock to run and play. The view draws
one car using its canonical entity ID and frames a schematic oval derived
from the recorded trajectory. This remains a point-mass tuning comparison
with simple car geometry; keyboard driving and rally-terrain dynamics are
not implemented.

Browser diagnosis also exposed renderer continuity bugs: the composer held
the old scene after replacement, playback snapshots rebuilt unchanged
worlds every frame, and overlapping camera transitions reset lap framing.
The passes now follow the current scene, identical world references skip
rebuilds, and the latest camera transition wins. Stale asynchronous builds
are discarded before mutating live groups.

Regression coverage: `scripts/vehicle-check.mts` exercises the exact utterances,
Play, viewport picking, immutable run records, tuning and reload with
construction explicitly disabled and provider routes mocked. Its screenshot
is `/tmp/imagine-rally-playback.png`. Additional acceptance checks cover the
default model, one-car scene identity, tuning and repeated runs.
The photographic-realism gate remains **NOT YET PASSED**.
