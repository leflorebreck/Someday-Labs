// ─────────────────────────────────────────────────────────────
// IMAGINE — core types
// Separation of concerns:
//   INTENT      what the user means            (interpreter.ts)
//   WORLD STATE what currently exists          (this file, world.ts)
//   VISUALIZATION how the world is rendered    (generation/)
//   INTERACTION how the user explores/changes  (state/engine.ts, ui/)
// ─────────────────────────────────────────────────────────────

import type { DevelopmentState } from '../develop/types';

export type Mode = 'idea' | 'business' | 'story' | 'future' | 'open';

export type SubjectKind =
  | 'place' | 'business' | 'object' | 'character' | 'scene' | 'concept' | null;

export interface Entity {
  id: string;
  kind: string;
  name: string;
  descriptors: string[];
  /** entity state version — bumped on every mutation of this entity */
  v?: number;
}

export interface Character extends Entity {
  role?: string;
  origin?: string;
}

export interface ComponentForm {
  shape: 'box' | 'cylinder' | 'sphere' | 'lathe' | 'tube' | 'ring' | 'extrusion' | 'silhouette' | 'fin' | 'loft';
  size: [number, number, number];
  position: [number, number, number];
  rotation?: [number, number, number];
  profile?: [number, number][];
  path?: [number, number, number][];
  /** 'loft' — cross-section rings bottom→top: [y, w, d, x?, z?] where
      w/d are the ellipse axes and x/z the ring center (default 0) */
  sections?: number[][];
  bevel?: number;
  profileHoles?: [number, number][][];
  anchor?: [number, number, number];
}

export interface WorldObject extends Entity {
  groundingKeys?: string[];
  /** Schema 2: form geometry and transform fields are in meters. Unknown
   * legacy primitives retain display units until explicitly dimensioned.
   * offset/rotateY/sizeScale remain the ONLY writable transform values. */
  spatial?: {
    version: 1;
    units: 'm' | 'legacy-display';
    /** Absolute base replaces form/layout positioning; offset remains a delta. */
    origin?: [number, number, number];
    relation?: {
      kind: 'on' | 'inside' | 'left' | 'right' | 'front' | 'behind' | 'under';
      targetId: string;
      gap: number;
    };
    /** Provenance only, never applied again after migration. */
    migratedDisplayScale?: number;
  };
  form?: ComponentForm;
  inferred?: boolean;
  role?: 'shell' | 'structure' | 'surface' | 'detail' | 'soft' | 'transparent' | 'contents';
  location?: string;
  material?: string;
  parent?: string;              // entity id this belongs to (product components)
  spec?: string;                // drafted specification output (closed loop)
  offset?: [number, number, number];  // pointer-drag delta on the computed layout position — canonical
  sizeScale?: number;           // pointer-drag uniform scale multiplier — canonical
  rotateY?: number;             // pointer-drag yaw in radians, on top of the layout's facing — canonical
  placedOn?: string;            // entity id this object rests on (drop-on-target / "put the vase on the table") — canonical
  attachOffset?: [number, number, number];  // structural attach: local translation under `parent` — the free object's local transform. Absent → scene derives face-flush. Canonical.
  attachYaw?: number;              // parent's rotateY at attach — the join's frame; a carrier's turn swings its members by the delta. Canonical.
  moveParam?: string;              // idea part whose position a param owns — the only honest ground-slide the pointer can commit (a wheel's slide IS a wheelbase edit)
  label?: TextSpec;                // editable surface text — real canonical content, rendered as a decal; never a texture fake
  motion?: MotionSpec;             // authored/procedural motion on this entity — canonical, hashed; the live view animates it
}

// An authored or procedural motion attached to an entity — NOT a
// solver record. "spin the globe slowly" writes this; the view
// plays it on the presentation clock. Kinds name what the words
// meant: spin (constant angular rate), oscillate (periodic rock),
// bob (vertical sinusoid), orbit (circular translation).
export interface MotionSpec {
  kind: 'spin' | 'oscillate' | 'bob' | 'orbit';
  axis?: 'x' | 'y' | 'z';          // spin/oscillate axis (default z for spin about a crank axis, y for a turntable)
  rate?: number;                   // rad/s for spin/oscillate/orbit; Hz-ish angular rate
  amp?: number;                    // radians (oscillate) or meters (bob/orbit)
  label?: string;                  // the words that authored it — provenance
}

// canonical typography — every field independent; absent fields
// resolve from the idea's taste leans (luxury → serif, wide tracked)
// at scene derivation, so style words dress the words too
export interface TextSpec {
  content: string;
  color?: string;                  // ink
  size?: number;                   // nominal letter height, meters
  font?: string;                   // 'serif'|'sans'|'mono'|'script'|'condensed' or a CSS family stack
  weight?: string;                 // 'light'|'regular'|'medium'|'bold' or '300'..'900'
  spacing?: number;                // letter tracking, em fraction
  align?: 'left' | 'center' | 'right';
  italic?: boolean;
}

export interface Environment {
  location?: string;
  interior?: boolean;
  timeOfDay?: 'dawn' | 'morning' | 'midday' | 'afternoon' | 'golden-hour' | 'dusk' | 'evening' | 'night';
  weather?: 'clear' | 'rain' | 'snow' | 'fog' | 'storm' | 'overcast';
  atmosphere?: string[];
  era?: string;
  backdrop?: string;             // explicit sky/background word — "make the sky crimson"
}

export type ShotType = 'wide' | 'establishing' | 'medium' | 'close' | 'detail' | 'aerial' | 'interior' | 'exterior' | 'back' | 'side';

export interface Camera {
  shot: ShotType;
  zoom: number; // 0 = far, 1 = close
  room?: string; // "take me to the kitchen" — a space's named room anchors the interior shot
}

// Whose eyes the representation is seen through. Semantic — the
// provider renders it, the state owns it.
export type Perspective =
  | 'observer' | 'owner' | 'customer' | 'architect'
  | 'character' | 'investor' | 'employee' | 'future-self';

// What kind of representation work a request asks for.
export type RenderOperation =
  | 'generate'      // fresh representation of the state
  | 'edit'          // same subject, changed state — continuity wanted
  | 'variant'       // intentional alternative of the same idea
  | 'context'       // same subject, different environment
  | 'perspective'   // same subject, different eyes
  | 'experience';   // moving through / living the idea

// Typed failure — a provider problem must never be confused with
// a product problem. State is preserved either way.
export type FailureKind =
  | 'interpretation_failed'
  | 'validation_failed'
  | 'provider_unavailable'
  | 'provider_unauthorized'
  | 'provider_rate_limited'
  | 'provider_unsupported'
  | 'representation_failed'
  | 'action_not_connected'
  | 'action_failed'
  | 'collaboration_unavailable'
  | 'persistence_failed';

// One entry in an imagination's representation history — every
// frame (or failure) tied back to the entities it depicts.
export interface RepresentationRecord {
  id: string;
  entityIds: string[];        // subject + components depicted
  branch?: string;
  parentId?: string;          // the representation this continued from
  providerId: string;
  operation: RenderOperation;
  status: 'sketch' | 'final' | 'failed';
  nodeId?: string;            // version node the frame attached to
  error?: string;
  failure?: FailureKind;
  createdAt: number;
}

// Story mode — narrative continuity
export interface NarrativeState {
  events: string[];                  // things that happened, in order
  timeline: string[];                // scene captions
  currentScene?: string;
  referents: Record<string, string>; // 'he' -> character name, 'there' -> place
}

// Future mode — scenario model.
// Invariant: a scenario is a *visualized possibility*, never a prediction.
export interface ScenarioState {
  horizon?: string;        // "five years from now"
  assumptions: string[];   // user-supplied premises ("if my business succeeds")
  facet?: string;          // what we're looking at: office, tuesday, company...
  branch: number;          // which possible future
}

// What kind of visual artifact best represents the thought.
// Not every imagination is a place — some are diagrams, brands,
// products, people, or abstractions.
export type Representation = 'scene' | 'object' | 'diagram' | 'brand' | 'character' | 'concept';

// A participant in a shared imagination. Presence (who is here
// right now) is transport-level; this is who the idea belongs to.
export type Role = 'owner' | 'collaborator' | 'viewer';
export interface Participant { id: string; name: string; role: Role }

// A scenario run — structured consequences from stated assumptions.
// Every number carries its epistemics: what someone SAID, what the
// system ASSUMED, what the model DERIVED. Feasibility, not proof.
export interface SimAssumption { key: string; label: string; value: string; source: 'stated' | 'inferred'; text?: string }
export interface SimOutcome { label: string; value: string; kind: 'derived' | 'estimate' | 'known'; note?: string }

// the five honest states a value can be in
export type ValueState = 'known' | 'assumed' | 'estimated' | 'simulated' | 'unknown';

export interface SimVariable { key: string; label: string; value: number | null; unit?: string; source: 'known' | 'assumed' | 'unknown' }
export interface SimConstraint {
  key: string;
  label: string;          // "keep coffee above 140°F for 8h"
  target: number;
  op: 'at_least' | 'at_most';
  unit?: string;
  actual?: number;        // what the model produced
  met: 'met' | 'unmet' | 'marginal' | 'unresolved';
  source: 'stated' | 'inferred';
}
export interface SimSensitivity {
  key: string; label: string; impact: number; // max |Δmetric| over ±10% perturbations
  value?: number;              // the metric at +10% — a real solver output
  delta?: number;              // value − baseline metric, signed
  lo?: number;                 // the metric at −10% — the other direction of the same probe
  loDelta?: number;            // lo − baseline metric, signed
  unit?: string;               // the metric's unit
}

export interface Simulation {
  id: string;
  name: string;
  assumptions: SimAssumption[];
  outcomes: SimOutcome[];
  verdict: string;
  ranAt: number;
  model?: string;               // which first-pass model ran
  modelVersion?: number;        // solver schema version, when the solver declares one
  fidelity?: string;            // "Exploratory model — requires engineering validation"
  requirements?: string[];      // what the user asked for, in their words
  variables?: SimVariable[];
  constraints?: SimConstraint[];
  sensitivities?: SimSensitivity[];
  dominant?: string;            // the binding variable
  nextTest?: string;            // the next useful thing to try/learn
  uncertainty?: string;         // honest limits of the model

  // ── trajectory runs (rocket / time-stepping models) ──
  status?: 'completed' | 'failed';   // a synchronous solver either finished or honestly didn't
  solver?: string;                   // integration method + assumptions, one line
  stateHash?: string;                // the exact world the run was computed from
  stateVersion?: number;
  entityId?: string;                 // the entity the parameters describe
  motion?: { mode: 'computed' | 'authored' | 'procedural' | 'hybrid' }; // how the trajectory was produced
  metrics?: Record<string, number | string | boolean | null | undefined>;
  trajectory?: {
    t: number;
    h?: number; v?: number; a?: number; m?: number; th?: number;
    deg?: number; om?: number;       // angle + angular rate — rotational models (deg, deg/s)
    prop?: number; drag?: number; rho?: number; q?: number;
    stage?: number; engine?: string;   // staged solvers — drive motion & playback
    chute?: number;                    // 0|1 — recovery canopy deployed (discrete state)
    x?: number; z?: number;            // planar position — surface-table models (m)
    vx?: number; vz?: number;          // planar velocity (m/s)
    sp?: number; roll?: number;        // speed + accumulated roll angle (rad)
    sx?: number; sv?: number; sa?: number;  // slider position/velocity/acceleration — mechanism kinematics (m, m/s, m/s²)
    yaw?: number;              // heading (rad, rotateY convention) — drive runs
  }[];
  events?: { t: number; kind: string; detail: string }[];  // located events (burnout, separation, apogee, impact)
  warnings?: string[];               // model-limitation notices carried on the result
  configSnapshot?: Record<string, number>;  // the exact resolved params the run used — immutable
  configHash?: string;               // hash of the snapshot — 'earlier revision' vs 'matches current'
  entitySnapshot?: Record<string, { offset?: [number, number, number]; rotateY?: number; sizeScale?: number }>;
                                     // models whose layout lives in transforms (marble table) —
                                     // restored alongside configSnapshot on sim-restore
  depSignature?: string;             // hash of ONLY the design inputs the run consumed —
                                     // resolved params + transform fields of the entities
                                     // the model covers. Stale iff it differs from the
                                     // current design's signature; unrelated edits don't match.
  drive?: import('./worldmodel').DriveLog;  // the recorded input log this drive run replayed —
                                     // the record is self-contained: same hands, replayable
                                     // under any tune (Phase 12)
  vs?: SimComparison;                // deltas against the previous run of this model

  // ── optimization candidacy — every evaluated candidate keeps
  // its verdict and the reason, right on the immutable record ──
  opt?: {
    run: string;                     // which OptRun evaluated it
    iteration: number;
    feasible: boolean;               // hard constraints held
    objective: number | null;        // objective value under the session's metric
    accepted: boolean;               // feasible AND the best seen so far at eval time
    reason: string;                  // why accepted/rejected — in the record's own words
  };
}

/** A bounded optimization session — volatile bookkeeping, never
    hashed. The candidates themselves live in `simulations`; this
    only records WHAT the search was and where it stopped. */
export interface OptRun {
  id: string;
  objective: { metric: string; direction: 'max' | 'min'; label: string };
  constraint?: { metric: string; op: 'at_least' | 'at_most'; value: number; label: string };
  adjust: string[];                        // param keys allowed to move
  bounds: Record<string, [number, number]>;
  budget: number;                          // max candidate evaluations
  baselineId: string;                      // sim id of the starting config
  bestId?: string;                         // sim id of the best feasible candidate
  evaluated: number;
  feasible: number;
  stopReason: string;                      // 'converged' | 'budget' | 'no feasible candidate'
  ranAt: number;
}

// what actually changed between two experiment runs — measured,
// never invented. `combined` is honest when >1 parameter moved.
export interface SimComparison {
  runA: string;                 // name/id of the earlier run
  deltas: { key: string; label: string; from?: number; to?: number; delta?: number; pct?: number; unit?: string }[];
  changed: { key: string; label: string; from?: number; to?: number; unit?: string }[];
  text: string;                 // honest explanation from the actual numbers
}

// A decision the idea remembers — what was considered, what was
// chosen, and what was let go.
export interface DecisionRecord {
  id: string;
  question: string;
  chosen: string;
  rejected?: string[];
  by?: string;               // participant name, when shared
  at: number;
}

// Structured product concept — a beverage, device, package…
// Components live in `objects` with `parent` = the product's id.
export interface ProductSpec {
  category?: string;
  form?: string;
  variants: string[];
}

// ── Business systems (Master Phase 7) ───────────────────────
// A business model is first-class state: authored like the room,
// the rocket, the product. The solver reads it; the shell shows it;
// every number carries its provenance — 'stated' came out of the
// person's mouth, 'assumed' is a template fill-in marked as such.
export interface BusinessTier {
  id: string;                    // 't1'..'t8' — stable param namespace (t1.price)
  name: string;                  // 'drip', 'signature pour' — the tier's word
  price: number;                 // $ per unit sold
  unitCost: number;              // $ variable cost per unit
  volume: number;                // units sold per month
  source: 'stated' | 'assumed';  // provenance — assumed numbers are labeled
}
export interface CostLine {
  id: string;                    // 'rent' — stable param key
  name: string;                  // 'rent' — what the person calls it
  amount: number;                // $ per month
  kind: 'fixed' | 'variable';    // fixed rides regardless of volume
  source: 'stated' | 'assumed';
}
export interface BusinessModel {
  kind: string;                  // 'cafe' — which template authored the defaults
  tiers: BusinessTier[];
  costs: CostLine[];             // monthly fixed cost lines; variable cost lives on tiers
  demand: number;                // demand multiplier — 1 = the tier volumes as stated
  daysOpen: number;              // days open per week — turn monthly into per-day
}

// ── THE CANONICAL OBJECT ────────────────────────────────────
// ImaginationState is the thing the product owns. Models interpret,
// providers render, this is the truth. ("WorldState" remains as an
// alias for the environment-heavy shape it evolved from.)
export interface ImaginationState {
  grounding?: import('./grounding').Grounding;
  subject: string | null;
  subjectId?: string;
  subjectLabel?: TextSpec;         // the product's own editable text — canonical content decal'd onto the subject node
  entitySequence?: number;
  subjectKind: SubjectKind;
  representation: Representation;
  facet?: string;               // what aspect we're looking at: menu, branding, layout, operations…
  mode: Mode;
  environment: Environment;
  descriptors: string[];        // adjectives attached to the subject
  objects: WorldObject[];
  characters: Character[];
  lighting: string[];
  camera: Camera;
  people: { present: boolean; activity?: string; density?: 'few' | 'some' | 'crowded' };
  style: string[];
  narrative: NarrativeState;
  scenario: ScenarioState | null;
  perspective?: Perspective;    // whose eyes — default observer
  experience?: string;          // active experience rehearsal ("opening night")
  representations?: RepresentationRecord[]; // provenance log, bounded
  optRuns?: OptRun[];                    // optimization sessions — volatile, never hashed
  corrections: string[];        // explicit user corrections, in order
  direction?: string;           // creative direction name for branch variants
  product?: ProductSpec;        // structured product concept
  participants: Participant[];  // who's imagining together
  taste?: string[];             // learned preference words — what this person keeps reaching for
  simulations?: Simulation[];   // scenario runs — bounded
  simDraft?: SimAssumption[];   // stated assumptions waiting to run
  simParams?: Record<string, number>; // stated parameter overrides — canonical
                                    // model state (hashed); runs apply these
                                    // on top of inferred values until reverted
  requirements?: string[];      // constraint-bearing utterances the model mines ("carry 20 lb for 40 min")
  decisions?: DecisionRecord[]; // what was considered/chosen/rejected
  development?: DevelopmentState; // "make it real" analysis — derived, persisted, branch-scoped
  seed: number;                 // per-version variation seed for generation
  stateVersion?: number;        // monotonic — bumped on every world mutation
  /** canonical pointer into the idea doc (Object Slice) — the full
      revision graph lives in the device-local idea store */
  idea?: { ideaId: string; branchId: string; revision: number; stateHash: string };
  /** persistent design identity (Master Directive §4.B) — seeded at
      creation, structural fields refreshed on every applied change,
      versioned with every revision */
  designDNA?: import('./dna').DesignDNA;
  /** typed references the person named — "inspired by my kettle",
      "must have a gauge", "no chrome", "keep the walnut".
      References inspire; they never literal-copy a spec. */
  references?: import('./references').Reference[];
  /** photo→twin provenance — compiled from IdeaState.twin. The
      accuracy label reads it: measured only when a real photo
      reference existed AND the silhouette gate passed. */
  twin?: { source: 'photo' | 'extraction'; photo?: boolean; overlap?: { front?: number; side?: number }; extracted?: string };
  /** remix lineage — stamped when the world was forked from a shared
      link ("remixed from Kai's kettle"). Credit, never a claim. */
  remix?: { by?: string; label?: string; ideaId?: string };

  // ── world-engine sections (§3.2) — present on generated worlds;
  //    absent on object-scale ideas. Plain JSON throughout. ──
  schemaVersion?: number;
  meta?: import('./worldmodel').WorldMeta;
  generation?: import('./worldmodel').GenerationMeta;
  laws?: import('./worldmodel').WorldLaws;
  time?: import('./worldmodel').WorldTime;
  weather?: import('./worldmodel').WorldWeather;
  deltas?: import('./worldmodel').WorldDeltas;
  spawn?: { points: import('./worldmodel').SpawnPoint[]; default?: string };
  avatar?: import('./worldmodel').AvatarState;
  reality?: import('./worldmodel').RealitySettings;
  /** built objects planted in the world — rootId (entity or subjectId)
      → spot on the terrain. Canonical, world-space meters. */
  placements?: Record<string, { x: number; z: number; yaw?: number }>;
  /** the drive you took — recorded driver inputs on a placed vehicle
      (Phase 12). Canonical + hashed: a rerun replays THIS log through
      the solver under the current tune and terrain — same hands,
      measured difference. Written only by a `drive-record` intent. */
  drive?: import('./worldmodel').DriveLog;
  /** a declared goal ("reach 30 km") evaluated against recorded runs */
  challenge?: import('./worldmodel').WorldChallenge;
  /** a validated space program — the room the subject IS (spaces.md S1).
      Plain JSON, hashed, migrated; absent on non-space ideas. */
  space?: import('./spaceSpec').SpaceSpec;
  /** the business model of the idea — tiers, costs, volumes, all
      with provenance. Canonical and hashed: the financial design is
      part of the idea, preserved on branches and rewind. */
  business?: BusinessModel;
  /** a garment spec — fabric, fit, silhouette, all with provenance
      (Phase 8). Canonical and hashed; absent on non-garment ideas. */
  garment?: import('./garmentSpec').GarmentSpec;
  /** typed play behavior — triggers/conditions/actions + declared
      variables, authored in sentences (Phase 9, someday.md §8).
      Canonical + hashed + branch-preserved: the rules are part of
      the design. PLAYING mutates only a separate vars object —
      never this state. */
  play?: import('./play').PlaySpec;
}

/** @deprecated canonical name is ImaginationState */
export type WorldState = ImaginationState;

/** A typed optimization goal — what the interpreter could prove
    from the utterance. Anything it can't prove stays absent, and
    the coordinator asks rather than guesses. */
export interface OptGoal {
  objective?: { metric: 'apogee' | 'totalMass' | 'propUsed' | 'vmax' | string; direction: 'max' | 'min' };
  constraint?: { metric: 'apogee' | string; op: 'at_least' | 'at_most'; value: number };
  adjust?: string[];   // explicitly named params; empty/absent = domain defaults
}

// ── Intents ─────────────────────────────────────────────────
// Output of the interpreter. Each intent mutates the world or
// drives interaction (history / branching / save).

export type Intent =
  | { type: 'set-grounding'; grounding: import('./grounding').Grounding }
  | { type: 'build-grounded' }
  | { type: 'imagine'; subject: string; kind: SubjectKind; mode?: Mode; space?: import('./spaceSpec').SpaceDraft; clause?: string }
  | { type: 'describe'; descriptors: string[] }
  | { type: 'refine'; adds?: string[]; removes?: string[]; lighting?: string; scale?: 'smaller' | 'larger' | 'intimate' | 'grand' }  // taste: "warmer" / "less gold" / "too busy"
  | { type: 'set-location'; location: string }
  | { type: 'set-time'; timeOfDay: Environment['timeOfDay'] }
  | { type: 'set-weather'; weather: Environment['weather'] }
  | { type: 'set-atmosphere'; atmosphere: string }
  | { type: 'set-backdrop'; backdrop: string }
  | { type: 'set-interior'; interior: boolean }
  | { type: 'set-era'; era: string }
  | { type: 'add-object'; object: Omit<WorldObject, 'id'> & { id?: string } }
  | { type: 'remove-object'; match: string; id?: string }
  | { type: 'position-metric'; id: string; at?: [number, number, number]; relation?: NonNullable<WorldObject['spatial']>['relation'] }
  | { type: 'dimension-metric'; id: string; size: [number, number, number] }
  | { type: 'add-character'; character: Omit<Character, 'id'> }
  | { type: 'add-people'; activity?: string; density?: WorldState['people']['density'] }
  | { type: 'set-lighting'; lighting: string }
  | { type: 'set-scale'; scale: 'smaller' | 'larger' | 'intimate' | 'grand' }
  | { type: 'set-shot'; shot: ShotType; zoom?: number; room?: string }
  | { type: 'zoom'; direction: 'in' | 'out' }
  | { type: 'restyle'; style: string; language?: boolean }  // language: design-language shift ("make it more minimal") — appends to style + designDNA.designLanguage instead of replacing the render style
  | { type: 'replace'; what: string; withWhat: string }   // "actually, he goes to New York"
  | { type: 'replace-object'; match?: string; id?: string; with: string } // "replace the chair with a stool" — same slot, new occupant
  | { type: 'reinterpret' }                            // "try an entirely different interpretation" — fork + rebuild
  | { type: 'narrate'; text: string }                     // story beat
  | { type: 'scenario'; horizon?: string; assumption?: string; facet?: string; newBranch?: boolean }
  | { type: 'move-object'; match: string; to: string }    // "move the bar outside"
  | { type: 'move-entity'; id?: string; match?: string; delta: [number, number, number] }  // pointer drag / "shift the table 2 meters left" — scene-space delta on the computed position
  | { type: 'resize-entity'; id?: string; match?: string; factor?: number; param?: string; value?: number }  // scale-handle drag: free objects take factor→sizeScale; assembly entities carry param+value through the model path
  | { type: 'rotate-entity'; id?: string; match?: string; delta: number }  // ring/shift-drag yaw in radians / "turn the table 45 degrees"
  | { type: 'duplicate-entity'; id?: string; match?: string; delta?: [number, number, number]; targetId?: string }  // alt-drag: clone at the drop point (or onto a surface) / "another table"
  | { type: 'place-on'; id?: string; match?: string; targetId?: string; targetMatch?: string }  // drop-on-target / "put the vase on the table" — the object rests on the entity's top surface
  | { type: 'attach-entity'; id?: string; match?: string; targetId?: string; targetMatch?: string; offset?: [number, number, number] }  // side-drop / "attach the cushion to the seat" — structural join: parent membership + local offset
  | { type: 'detach-entity'; id?: string; match?: string }   // "detach the cushion" — leaves the assembly, resumes layout/offset semantics
  | { type: 'place-object'; id?: string; match?: string; at: [number, number]; yaw?: number }  // "put the rocket here" — plants the assembly on the terrain at a world point
  | { type: 'unplace-object'; id?: string; match?: string }  // "take the rocket out of the world" — back to scene-space
  | { type: 'set-label'; id?: string; match?: string; content?: string; color?: string; size?: number; sizeScale?: number; font?: string; weight?: string; spacing?: number; align?: 'left' | 'center' | 'right'; italic?: boolean }  // "the label should say FIZZ" — edits the object's canonical text decal; sizeScale multiplies the current height
  | { type: 'focus'; match: string }                      // "look at the counter" / reframe on entity
  | { type: 'undo' }                                      // revert latest world mutation
  | { type: 'redo' }
  | { type: 'rewind'; steps: number; toLabel?: string }   // "go back" / "back to before the lighting change"
  | { type: 'alternate'; count: number; directions?: string[] }  // named directions
  | { type: 'modify-entity'; match: string; attribute: string }  // "make him taller"
  | { type: 'set-representation'; kind: Representation; facet?: string }  // "show me the branding"
  | { type: 'choose'; index: number }                     // "the second one" / "I like number two"
  | { type: 'combine'; indices: number[] }                // "combine one and three"
  | { type: 'compare' }                                   // "show me the differences"
  | { type: 'add-component'; name: string; material?: string; descriptors: string[] }  // product parts
  | { type: 'set-color'; match: string; color: string; id?: string }   // "make the cap silver"
  | { type: 'use-material'; material: string; scope: 'all' | 'accents'; match?: string; id?: string }  // explicit ids never fall back to name matching
  | { type: 'invite'; name: string; role: Role }          // "bring my brother in"
  | { type: 'rehearse'; scenario: string }                // "walk me through opening night"
  | { type: 'set-perspective'; perspective: Perspective } // "from the customer's perspective"
  | { type: 'rename-branch'; name: string }               // "call this direction X"
  | { type: 'delete-branch' }                             // "drop this direction"
  | { type: 'space-edit'; edit: import('./spaceSpec').SpaceEdit }  // typed room ops (Phase 5): resize, openings, shell surfaces, ceiling
  | { type: 'garment'; spec: import('./garmentSpec').GarmentSpec }   // a garment lands whole (Phase 8) — fabric/fit/silhouette with provenance
  | { type: 'garment-edit'; edit: import('./garmentSpec').GarmentEdit }  // typed garment ops: length, sleeves, fit regions, fabric, color, silhouette
  | { type: 'materialize'; focus?: string }               // "make it real" / "start with the bottle"
  | { type: 'develop-query'; query: 'plan' | 'next' | 'blocked' | 'missing' | 'fastest' | 'cheapest'; focus?: string }
  | { type: 'run-action'; match: string }                 // "build the website" / "find a manufacturer"
  | { type: 'decide'; value: string; decisionId?: string }                     // "12 oz" / "go with premium" — resolves an open decision
  | { type: 'set-motion'; id?: string; match?: string; motion: MotionSpec | null }  // "spin the globe slowly" / "stop the wheel" — authored/procedural motion on an entity; null clears it
  | { type: 'sim-assume'; text: string; label: string; scope?: string }        // "what if rent goes up 15%" — scope 's2' scopes the edit to a selected stage/component
  | { type: 'sim-run' }                                                        // "run it" / "run the economics"
  | { type: 'sim-solve'; param: string; goal: string }                         // "what occupancy breaks even"
  | { type: 'sim-analyze'; about?: 'constraint' | 'sensitivity' | 'failure' | 'requirements' | 'missing' | 'compare' | 'optimize' }  // "what's the dominant constraint" / "compare the runs" / "why was that candidate rejected"
  | { type: 'sim-optimize'; goal?: string; opt?: OptGoal }                     // "optimize for cost" / "find the lightest design that reaches 30 km" — opt carries the typed request
  | { type: 'sim-reset' }                                                      // "restore the baseline configuration"
  | { type: 'sim-restore'; index: number | 'best' }                            // "go back to run 2's configuration" — 0-based run index, -1 = last, 'best' = latest opt session's winner
  | { type: 'business-model'; model: BusinessModel; declared?: string[] }      // "create a café business model" — the ledger lands whole; declared[] carries digit-form asks for the constraint miner
  | { type: 'biz-tier-add'; name?: string; price?: number }                    // "add a fourth tier at $18" — structural change, rerun follows
  | { type: 'biz-tier-remove'; match: string }                                 // "drop the third tier" — match is an ordinal word or tier name
  | { type: 'biz-cost-add'; name: string; amount?: number }                    // "add a delivery cost of $800" — a new fixed line
  | { type: 'explain'; about?: string }                   // "what is this" / "explain the assumptions"
  | { type: 'clarify'; question: string }                 // interpreter needs a choice
  // ── play behavior (Phase 9) — sentence-authored rules land on
  //    world.play; PLAY mutates variables only, never the design ──
  | { type: 'play-add'; behavior: Omit<import('./play').Behavior, 'id'>; variables?: import('./play').PlayVariable[]; scene?: string }  // "when you touch the door it opens"
  | { type: 'play-remove'; id?: string; match?: string }  // "forget the door rule" / "remove the rule about the coin"
  | { type: 'play-var'; variable: import('./play').PlayVariable }  // "the score starts at 3" — declares a variable's initial
  | { type: 'play-list' }                                 // "what are the rules" — inspect, never mutates
  | { type: 'world-variant'; intents: Intent[]; label: string }    // "a version where it's winter" — fork a branch with only the stated field changed
  // ── world-engine ops (§3.4) — validated operations writing the
  //    world's generation/delta/law sections. Geometry derives from
  //    these; they are the delta log. ──
  | { type: 'world-generate'; spec: import('./worldmodel').WorldSpec; seed: number }
  | { type: 'spec-update'; patch: Partial<import('./worldmodel').WorldSpec> }
  | { type: 'set-laws'; laws: Partial<import('./worldmodel').WorldLaws> }
  | { type: 'world-time'; time: Partial<import('./worldmodel').WorldTime> }
  | { type: 'world-weather'; weather: Partial<import('./worldmodel').WorldWeather> }
  | { type: 'sculpt-terrain'; stroke: import('./worldmodel').SculptStroke }
  | { type: 'paint-biome'; stroke: import('./worldmodel').PaintStroke }
  | { type: 'scatter-brush'; stroke: import('./worldmodel').ScatterStroke }
  | { type: 'add-spline'; spline: import('./worldmodel').SplineDelta }
  | { type: 'water-edit'; edit: import('./worldmodel').WaterEdit }
  | { type: 'name-region'; region: import('./worldmodel').Region }
  | { type: 'regen-region'; regionId: string; subSpec?: Partial<import('./worldmodel').WorldSpec> }
  | { type: 'remove-delta'; section: 'terrain' | 'surface' | 'water' | 'splines' | 'regions' | 'scatters'; id: string }
  | { type: 'set-spawn'; point: import('./worldmodel').SpawnPoint }
  | { type: 'set-avatar'; avatar: Partial<import('./worldmodel').AvatarState> }
  | { type: 'set-reality'; settings: Partial<import('./worldmodel').RealitySettings> }
  | { type: 'set-challenge'; challenge: import('./worldmodel').WorldChallenge | null }
  | { type: 'world-restore'; sections: Partial<Pick<ImaginationState, 'generation' | 'deltas' | 'laws' | 'time' | 'weather' | 'spawn' | 'avatar' | 'reality'>> }
  | { type: 'drive-record'; drive: import('./worldmodel').DriveLog }  // "we drove it" — the recorded
      // input log lands canonical; the reducer replays it through the drive solver,
      // files the run, and parks the vehicle where the drive ended
  | { type: 'save'; name?: string }
  | { type: 'load'; name?: string }
  | { type: 'clear' };

export interface Interpretation {
  intents: Intent[];
  caption?: string;        // what Imagine "understood", shown subtly
  correction: boolean;     // user said "actually…" — replace semantics
  scope?: string[];        // "but don't change the furniture" → protected facets
}
