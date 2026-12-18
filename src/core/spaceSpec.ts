// ─────────────────────────────────────────────────────────────
// SPACE SPEC — S1 · docs/product/spaces.md
//
// Natural-language space asks compile to a SpaceSpec that lives on
// ImaginationState as plain JSON (Contract 1). The interpreter emits
// a SpaceDraft (what the person meant); validateSpace() repairs it
// into a SpaceSpec — or an honest needs_input/failed record, never a
// silent fallback (§4.1, §10).
//
//   draft (interpreter.ts) → validate → spec → src/space/spaces.ts
//
// S1 builds ONE room. Multi-room programs, buildings and worlds are
// recognized and recorded as needs_input — the spec is honest about
// what it can't do yet (S4 solver, S6 worlds).
//
// Determinism: same spec + same seed → identical geometry (§3).
// ─────────────────────────────────────────────────────────────

import type { SubjectKind, Environment } from './types';
import { prng, hashString } from './prng';

export type Vec3 = [number, number, number];
export type SpaceScope = 'room' | 'building' | 'world';
export type SpaceBuildState = 'built' | 'approximation' | 'needs_input' | 'failed';

// ── what the interpreter produces — unvalidated ─────────────
export interface SpaceDraft {
  scope: SpaceScope;
  label: string;                    // subject phrase ("a cozy reading room")
  kind: SubjectKind;                // channel hint for the imagine intent
  roomType?: string;                // canonical RoomDef key or 'custom'
  roomLabel?: string;               // human label ("speakeasy bar")
  capacity?: number;
  areaM2?: number;
  sizeM?: [number, number];         // explicit W×D
  ceilingM?: number;
  facing?: 'north' | 'south' | 'east' | 'west';
  vibe: string[];                   // style/mood words
  wants: string[];                  // furnishing asks (fireplace, island, tub…)
  secondary?: string[];             // attachments (patio, loft, deck…)
  extraRooms?: string[];            // named secondary rooms in the ask
  /** "open kitchen" — the qualifier is stripped from extraRooms at
      parse; the draft keeps the flag so the plan knows the kitchen
      wants a wide pass, not a leaf door (S4) */
  openKitchen?: boolean;
  /** counted rooms — "two-bedroom" → {bedroom:2}, "ten rooms" →
      {room:10}, "three connected rooms" → {primary:3} (S4) */
  counts?: { primary?: number; bedroom?: number; room?: number };
  /** the building noun that made this a building ask (S4 program) */
  building?: string;
  /** named placement — "on a cliff", "on a ridge" (S4 exterior) */
  site?: string;
  /** S4 internal — per-room sub-solves inject their plan openings as
      edits; suppresses the generated door/window pass (never set on
      a persisted draft) */
  noAutoOpenings?: boolean;
  timeOfDay?: Environment['timeOfDay'];
  era?: string;                     // "2100", "1950s", "victorian"
  /** material ids named in the prompt ("oak", "marble", "brutalist"→concrete)
      — reference extraction (S2 §5.3); they override vibe defaults */
  materials?: string[];
  /** stated shell surfaces ("black floors", "deep red walls") — the
      stated words are kept exactly; the library never overrides them */
  surfaces?: { floor?: string; wall?: string; ceiling?: string };
  /** "inspired by the Madeline Auberge Collection" — recorded as
      provenance; its words feed the vibe blend, the reference is
      never copied */
  inspiredBy?: string;
  /** per-vibe-word weight — "a little speakeasy" lands at 0.35 (S2) */
  vibeWeight?: Record<string, number>;
  /** direction reading applied on a re-validation (four-directions, S2) */
  bias?: DirectionBias;
  /** which direction this spec reads ("Warm and low") — label only */
  direction?: string;
  /** shell edits the person asked for AFTER the room existed —
      recorded so a re-validation replays them: an added window
      survives "make the room bigger" (Phase 5, contract 1) */
  edits?: SpaceEdit[];
  /** interpreter already knows this can't build — reason to record */
  needsInput?: string;
  /** a question worth asking the person instead of guessing */
  question?: string;
}

/** a direction lens moves DNA axes — additive nudges inside declared
    ranges (spaces.md §5.4: vibe edits are relative moves) */
export interface DirectionBias {
  warmth?: number; formality?: number; density?: number; ornament?: number;
  era?: number; textureLevel?: number; colorTempK?: number; contrast?: number;
  windows?: SpaceDNA['windows'];
  ceiling?: SpaceDNA['ceilingCharacter'];
  materials?: string[];
}

// ── the validated spec — persisted, hashed, rendered ────────
export interface SpaceRoom {
  id: string;
  type: string;
  label: string;
  targetAreaM2: number;
  ceilingHeightM: number;
  /** S4 — which level the room sits on (0 = ground); absent on a
      single-room spec */
  level?: number;
  /** S4 — the room's solved rect inside the shell frame (centered
      origin: x,z span the shell's width/depth, y0 = level floor) */
  rect?: { x0: number; z0: number; x1: number; z1: number };
  /** S4 — an attached outdoor space (patio/deck/courtyard): floored,
      unfurnished walls — it reads outside the shell */
  outdoor?: boolean;
  /** S5 — a grafted annex ("put a café on that ridge"): a walled
      interior room outside the envelope, doored through the shell */
  annex?: boolean;
  /** S5 — which shell side the annex shares its wall + door with */
  annexSide?: WallSide;
  /** S5 — an annex's own wall openings in annex-local coordinates
      (the outward window); the shared wall stays the shell's */
  openings?: SpaceOpening[];
}

export type WallSide = 'north' | 'south' | 'east' | 'west';
export interface SpaceOpening {
  id: string;
  kind: 'door' | 'window';
  wall: WallSide;
  /** center along the wall from its start: N/S walls measure W→E,
      E/W walls measure N→S */
  centerM: number;
  widthM: number;
  heightM: number;
  sillM: number;                    // height above finished floor
  glazed?: boolean;
}

/** S4 — an interior wall between two rooms (or a room and interior
    circulation void). Runs along one axis at a fixed coordinate;
    its openings are doors only — windows never sit on interior
    walls (§10.5). `center` measures along the axis from `from`,
    the same convention shell openings use. */
export interface SpacePartition {
  id: string;
  axis: 'x' | 'z';                  // runs along x or z
  at: number;                       // the fixed coordinate of the wall line
  from: number;                     // span start along the axis
  to: number;                       // span end along the axis
  level: number;                    // floor the wall stands on
  /** the two rooms (or the room and the void 'open') this wall
      separates — walkable doors live on these lines */
  between: [string, string];
  openings: { id: string; center: number; width: number; height: number }[];
}

export interface SpaceShell {
  widthM: number;
  depthM: number;
  heightM: number;
  wallThicknessM: number;
  orientationDeg: number;           // azimuth of the door wall
  ceilingCharacter: 'flat' | 'beamed' | 'vaulted' | 'coffered';
  openings: SpaceOpening[];
  /** S4 — interior walls of a multi-room plan */
  partitions?: SpacePartition[];
  /** S4 — number of floors (1 = single-storey); level 1 floor sits
      at `levelsHeightM` — the ground storey ceiling */
  levels?: number;
  /** S4 — height of each level's floor above the ground storey:
      levelHeightsM[1] = the upper floor slab's y */
  levelHeightsM?: Record<number, number>;
  /** S4 — upper floor slabs (a mezzanine covers part of the plan; a
      full storey covers it all) */
  floors?: { x0: number; z0: number; x1: number; z1: number; y: number; id: string }[];
  /** S4 — exterior massing read: pitched roofs for alpine/mountain
      programs, flat otherwise */
  roof?: 'flat' | 'pitched';
  /** S4 — real stair runs: the rect is the stairwell footprint, `top`
      the landing point (on the slab), `dir` the climb direction,
      `slabY` the floor it reaches. The walk sampler turns runs into
      ground; the hole is carved out of `floors` already. */
  stairs?: { room: string; x0: number; z0: number; x1: number; z1: number; top: [number, number]; slabY: number; dir: [number, number] }[];
}

export interface SpacePlacement {
  id: string;
  concept: string;                  // furnishing concept id (FURNISH / catalog)
  transform: { position: Vec3; yaw: number };
  zone: string;                     // which zone placed it ('bar','work'…)
  /** S4 — the room this placement belongs to (placements carry
      building-frame coordinates; roomId is provenance) */
  roomId?: string;
  params?: Record<string, number>;  // solved sizes ('counter-run' span, …)
  /** S3 placement↔entity unification — a canonical object claimed
      this placement ("a reading room with a fireplace"); the entity
      renders AT the solved spot and moves/removes take it with them */
  entityId?: string;
}

export interface SpaceDNA {
  vibeBlend: { vibe: string; weight: number }[];
  warmth: number;                   // 0 cool … 1 warm
  formality: number;                // 0 casual … 1 ceremonial
  density: number;                  // 0 sparse … 1 packed
  ornament: number;                 // 0 bare … 1 ornate
  era: number;                      // 0 historical … 1 contemporary
  textureLevel: number;             // 0 smooth … 1 grained
  colorTempK: number;               // 1800 candle … 6500 daylight
  contrast: number;                 // 0 flat … 1 theatrical
  windows: 'none' | 'some' | 'expansive';
  ceilingCharacter: SpaceShell['ceilingCharacter'];
  materialSet: string[];            // ids into MATERIAL_LIBRARY ('dark-walnut' | 'marble' | 'brass'…)
  /** S5 — recorded material swaps ("swap the oak for walnut") applied
      post-resolution so palette + scene + furnishing agree */
  materialSwaps?: [string, string][];
  palette: { role: 'floor' | 'wall' | 'ceiling' | 'accent'; hex: string }[];
  /** where DNA inputs came from (S2 §5.3 — prompt extraction is recorded) */
  provenance?: { promptMaterials?: string[] };
}

export interface SpaceSpec {
  version: 1;
  seed: number;
  intent: string;
  scope: SpaceScope;
  program: { rooms: SpaceRoom[] };
  shell?: SpaceShell;               // absent until a room is actually solvable
  furnishing: SpacePlacement[];     // solved placements — canonical positions
  dna: SpaceDNA;
  /** stated shell surfaces kept exact — resolved over the DNA picks
      in the space layer (spaces.md §12: stated always wins) */
  surfaces?: { floor?: string; wall?: string; ceiling?: string };
  /** named placement from the ask — "cliff", "ridge" (S4 exterior) */
  site?: string;
  /** the draft this spec was validated from — directions re-validate
      from it with a lens + a new seed (S2 four-directions) */
  draft?: SpaceDraft;
  buildState: SpaceBuildState;
  buildNotes: string[];             // repairs + approximations — honest log
}

// ══ VOCABULARY ═══════════════════════════════════════════════

/** furnishing concept dims [length(x), height(y), width(z)] — the
    solver needs footprints; the space layer owns the geometry.
    `cat` names a catalog entry whose components become the parts. */
export interface FurnishConcept {
  size: [number, number, number];
  cat?: string;                     // render via catalog components
  node?: string;                    // render via the scene vocab (chair, bar…)
  surface?: boolean;                // floor covering — others may stand on it
  hanging?: boolean;                // ceiling-mounted (y from ceiling drop)
  onWall?: boolean;                 // mounted to a wall behind an anchor
  mountY?: number;                  // onWall center height above the floor
  rotatable?: boolean;              // the solver may try ±90° yaws to fit
}
export const FURNISH: Record<string, FurnishConcept> = {
  // — the S1/S2 core —
  'bookshelf':        { size: [0.9, 1.8, 0.32], cat: 'bookshelf', rotatable: true },
  'sofa':             { size: [2.0, 0.85, 0.9], cat: 'sofa', rotatable: true },
  'table':            { size: [1.6, 0.75, 0.9], cat: 'table', rotatable: true },
  'desk-lamp':        { size: [0.3, 0.55, 0.18], cat: 'desk lamp' },
  'floor-lamp':       { size: [0.3, 1.6, 0.3], cat: 'floor lamp' },
  'potted-plant':     { size: [0.5, 0.8, 0.5], cat: 'potted plant' },
  'chair':            { size: [0.45, 0.98, 0.45], node: 'chair', rotatable: true },
  'stool':            { size: [0.38, 0.68, 0.38], node: 'stool', rotatable: true },
  'bar':              { size: [2.4, 1.1, 0.78], node: 'bar', rotatable: true },
  'counter-run':      { size: [0, 0.95, 0.65], node: 'counter-run' }, // length solved
  'island':           { size: [2.0, 0.95, 0.9], node: 'island', rotatable: true },
  'shelf':            { size: [2.0, 1.7, 0.36], node: 'shelf', rotatable: true },
  'pendant':          { size: [0.36, 0.8, 0.36], node: 'pendant', hanging: true },
  'fridge':           { size: [0.9, 1.9, 0.7], node: 'fridge', rotatable: true },
  'sign':             { size: [1.1, 0.7, 0.05], node: 'sign', onWall: true, mountY: 1.75 },
  'fireplace':        { size: [1.3, 1.2, 0.5], node: 'fireplace', rotatable: true },
  'bed':              { size: [1.7, 0.6, 2.15], node: 'bed', rotatable: true },
  'nightstand':       { size: [0.5, 0.55, 0.45], node: 'nightstand', rotatable: true },
  'bathtub':          { size: [1.75, 0.62, 0.8], node: 'bathtub', rotatable: true },
  'treatment-table':  { size: [1.9, 0.78, 0.75], node: 'treatment-table', rotatable: true },
  'tatami':           { size: [0.9, 0.05, 1.8], node: 'tatami', surface: true },
  'low-table':        { size: [1.0, 0.35, 0.6], node: 'low-table', rotatable: true },
  'coffee-table':     { size: [1.1, 0.42, 0.6], node: 'coffee-table', rotatable: true },
  'desk':             { size: [1.4, 0.75, 0.7], node: 'desk', rotatable: true },
  'cushion':          { size: [0.55, 0.12, 0.55], node: 'cushion', rotatable: true },
  'plinth':           { size: [0.45, 1.1, 0.45], node: 'plinth', rotatable: true },
  'vanity':           { size: [1.2, 0.9, 0.55], node: 'vanity', rotatable: true },
  'sconce':           { size: [0.2, 0.3, 0.14], node: 'sconce', onWall: true, mountY: 1.8 },
  'mirror':           { size: [1.0, 0.9, 0.04], node: 'mirror', onWall: true, mountY: 1.55 },
  'wall-shelf':       { size: [1.4, 0.8, 0.25], node: 'wall-shelf', onWall: true, mountY: 1.45 },
  'candle':           { size: [0.14, 0.24, 0.14], node: 'candle', rotatable: true },
  'rug':              { size: [2.4, 0.02, 1.7], node: 'rug', surface: true },
  // — S3: seating —
  'sectional':        { size: [2.6, 0.85, 1.6], rotatable: true },
  'lounge-chair':     { size: [0.85, 0.95, 0.9], rotatable: true },
  'banquette':        { size: [1.8, 1.05, 0.55], rotatable: true },
  'booth':            { size: [1.5, 1.15, 1.35], rotatable: true },
  'ottoman':          { size: [0.6, 0.42, 0.6], rotatable: true },
  'bench':            { size: [1.4, 0.45, 0.38], rotatable: true },
  // — S3: tables & case goods —
  'side-table':       { size: [0.45, 0.55, 0.45], rotatable: true },
  'bistro-table':     { size: [0.7, 0.75, 0.7], rotatable: true },
  'console':          { size: [1.4, 0.78, 0.4], rotatable: true },
  'credenza':         { size: [1.6, 0.75, 0.45], rotatable: true },
  'wardrobe':         { size: [1.6, 2.0, 0.6], rotatable: true },
  'dresser':          { size: [1.2, 0.9, 0.5], rotatable: true },
  'filing-cabinet':   { size: [0.45, 1.3, 0.6], rotatable: true },
  // — S3: kitchen, bar & serve —
  'back-bar':         { size: [2.0, 0.9, 0.35], onWall: true, mountY: 1.05 },
  'wine-rack':        { size: [0.9, 1.8, 0.35], rotatable: true },
  'range':            { size: [0.7, 0.95, 0.65], rotatable: true },
  'espresso':         { size: [0.42, 0.45, 0.42] },
  'display-case':     { size: [1.2, 1.15, 0.6], rotatable: true },
  'host-stand':       { size: [0.5, 1.1, 0.5], rotatable: true },
  'reception':        { size: [2.2, 1.05, 0.7], rotatable: true },
  'cart':             { size: [0.8, 0.9, 0.5], rotatable: true },
  // — S3: bath —
  'shower':           { size: [0.9, 2.1, 0.9], rotatable: true },
  'toilet':           { size: [0.4, 0.78, 0.7], rotatable: true },
  'towel-rail':       { size: [0.6, 0.08, 0.1], onWall: true, mountY: 1.35 },
  // — S3: light —
  'chandelier':       { size: [0.7, 0.8, 0.7], hanging: true },
  'table-lamp':       { size: [0.24, 0.42, 0.24] },
  // — S3: decor & dressing —
  'curtain':          { size: [1.6, 2.4, 0.14], onWall: true, mountY: 1.35 },
  'art':              { size: [0.8, 1.0, 0.04], onWall: true, mountY: 1.55 },
  'planter':          { size: [0.4, 0.5, 0.4], rotatable: true },
  'floor-vase':       { size: [0.35, 0.7, 0.35], rotatable: true },
  'divider':          { size: [1.6, 1.75, 0.05], rotatable: true },
  'piano':            { size: [1.5, 1.3, 0.65], rotatable: true },
  // — S3: retail —
  'clothes-rack':     { size: [1.2, 1.6, 0.5], rotatable: true },
  'display-bin':      { size: [1.2, 0.9, 0.6], rotatable: true },
  'mannequin':        { size: [0.45, 1.7, 0.45], rotatable: true },
  // — S3: studio / workshop / office —
  'workbench':        { size: [1.8, 0.9, 0.75], rotatable: true },
  'pegboard':         { size: [1.6, 1.1, 0.08], onWall: true, mountY: 1.35 },
  'whiteboard':       { size: [1.8, 1.2, 0.06], onWall: true, mountY: 1.4 },
  'easel':            { size: [0.7, 1.7, 0.7], rotatable: true },
  // — S3: structure —
  'column':           { size: [0.35, 2.7, 0.35] },
  'beam':             { size: [3.0, 0.28, 0.2], hanging: true },
  'stair':            { size: [1.0, 2.6, 2.8], rotatable: true },
  'railing':          { size: [2.0, 1.0, 0.08], rotatable: true },
};

/** nouns that belong to a space's program — the interpreter uses
    this to keep "with a fireplace" out of the object harvest when a
    space was already claimed this utterance */
export const FURNISH_ALIAS = /\b(fireplace|island|bathtub|tub|shower|toilet|library|bar|counter|desk|bed|sofa|couch|settee|sectional|chaise|armchair|lounge chair|dining chair|bench|booth|banquette|ottoman|pouf|mirror|rug|carpet|curtains?|blinds|art|painting|shelf|shelves|bookshelf|bookcase|wardrobe|dresser|console|credenza|sideboard|table|chair|stool|seat|lamp|pendant|chandelier|sconce|plant|planter|flower|vase|candle|sign|window|skylight|fridge|refrigerator|oven|range|stove|espresso|plinth|vanity|sconce|tatami|cushion|nightstand|piano|divider|screen|easel|workbench|whiteboard|pegboard|column|mannequin|kitchen|patio|terrace|loft|garden|deck|rooftop|basement|garage|courtyard|balcony|porch|stairs|staircase|pool)\b/;

/** every furnishing concept id an entity name can stand in for — the
    S3 placement↔entity bridge: the scene builder checks this to drop
    a placement the named entity replaces; world.ts uses the same map
    to bind placements to entity ids so "move the fireplace" moves the
    solved placement's spot (§7 identity). */
export const PLACEMENT_ALIAS: [string, RegExp][] = [
  ['fireplace', /fire ?place|hearth/],
  ['bathtub', /tub|bath\b/],
  ['shower', /shower/],
  ['toilet', /toilet|wc\b/],
  ['bar', /\bbar\b|counter|reception/],
  ['counter-run', /counter|worktop|kitchen/],
  ['island', /island/],
  ['bookshelf', /bookshelf|bookcase|library/],
  ['shelf', /\bshelf\b|shelves|rack/],
  ['wardrobe', /wardrobe|closet|armoire/],
  ['dresser', /dresser|chest of drawers/],
  ['credenza', /credenza|sideboard|buffet/],
  ['console', /console/],
  ['sofa', /sofa|couch|settee/],
  ['sectional', /sectional/],
  ['lounge-chair', /armchair|lounge chair|club chair/],
  ['chair', /chair|seat/],
  ['stool', /stool/],
  ['banquette', /banquette/],
  ['booth', /booth/],
  ['bench', /bench/],
  ['ottoman', /ottoman|pouf|footrest/],
  ['table', /table\b/],
  ['bistro-table', /bistro|cafe table/],
  ['desk', /desk/],
  ['bed', /\bbed\b/],
  ['piano', /piano/],
  ['divider', /divider|screen/],
  ['easel', /easel/],
  ['workbench', /workbench|work bench/],
  ['potted-plant', /plant|tree|flower/],
  ['planter', /planter/],
  ['floor-vase', /vase|urn/],
  ['floor-lamp', /lamp/],
  ['desk-lamp', /desk lamp|lamp/],
  ['table-lamp', /table lamp/],
  ['chandelier', /chandelier/],
  ['pendant', /pendant/],
  ['sconce', /sconce/],
  ['rug', /rug|carpet/],
  ['curtain', /curtains?|drapes|blinds/],
  ['art', /\bart\b|painting|picture|frame/],
  ['mirror', /mirror/],
  ['fridge', /fridge|refrigerator/],
  ['range', /range|stove|oven|cooker/],
  ['espresso', /espresso|coffee machine/],
  ['wine-rack', /wine rack|wine cellar/],
  ['clothes-rack', /clothes rack|clothing rack/],
  ['mannequin', /mannequin|dummy/],
  ['whiteboard', /whiteboard/],
  ['pegboard', /pegboard/],
  ['reception', /reception|front desk/],
  ['column', /column|pillar/],
];

/** the furnishing concept an entity name binds to — first match wins
    (same rule the named-wins renderer check uses) */
export function furnishingConceptFor(name: string): string | undefined {
  const n = name.toLowerCase();
  return PLACEMENT_ALIAS.find(([, re]) => re.test(n))?.[0];
}

/** S5 — the footprint a placement actually occupies: `params.span`
    owns stretched runs (counter-run); `params.scale` is a stated
    resize ("make the bookshelf bigger" or a scale-handle drag).
    Solve, colliders and asserts all read this — one truth. */
export function placementFootprint(p: SpacePlacement): [number, number] {
  const fc = FURNISH[p.concept];
  const sc = (p.params?.scale as number) ?? 1;
  return fc ? [((p.params?.span as number) ?? fc.size[0]) * sc, fc.size[2] * sc] : [1, 1];
}

/** S5 — a named sub-zone's furnishing recipe ("a reading nook by the
    window"). Each entry is concept + count; the solver anchors the
    cluster at the named feature and fits each piece honestly. */
export const ZONE_RECIPES: [RegExp, { c: string; n?: number }[]][] = [
  [/\b(reading\s+)?nook|reading (corner|spot|chair)|cozy corner|quiet corner\b/, [{ c: 'lounge-chair' }, { c: 'side-table' }, { c: 'floor-lamp' }, { c: 'bookshelf' }]],
  [/\bbreakfast (nook|corner)|dining nook\b/, [{ c: 'bistro-table' }, { c: 'chair', n: 2 }]],
  [/\bwork ?space|desk (area|corner)|work corner|study (corner|nook|spot)|office nook\b/, [{ c: 'desk' }, { c: 'chair' }, { c: 'desk-lamp' }]],
  [/\bcoffee (bar|station|corner)\b/, [{ c: 'espresso' }, { c: 'stool', n: 2 }]],
  [/\bconversation (pit|area)|seating (area|group|arrangement)\b/, [{ c: 'sofa' }, { c: 'lounge-chair', n: 2 }, { c: 'coffee-table' }]],
  [/\bdisplay (wall|area)|gallery wall\b/, [{ c: 'shelf', n: 2 }, { c: 'art' }]],
  [/\bbar\b/, [{ c: 'bar' }, { c: 'stool', n: 3 }, { c: 'back-bar' }]],
  [/\bfire ?side|hearth (area|side)\b/, [{ c: 'fireplace' }, { c: 'lounge-chair', n: 2 }]],
];

/** a furnishing want word → concept id */
const WANT_CONCEPT: [RegExp, string][] = [
  [/\bfire ?place|hearth\b/, 'fireplace'],
  [/\bisland\b/, 'island'],
  [/\b(soaking |bath ?)?tub\b|\bbath\b/, 'bathtub'],
  [/\bshower\b/, 'shower'],
  [/\blibrary|bookshelves\b/, 'bookshelf'],
  [/\bbar\b/, 'bar'],
  [/\bdesk\b/, 'desk'],
  [/\bpiano\b/, 'piano'],
  [/\bbed\b/, 'bed'],
  [/\bsofa|couch\b/, 'sofa'],
  [/\bsectional\b/, 'sectional'],
  [/\barmchair|club chair\b/, 'lounge-chair'],
  [/\bbooth\b/, 'booth'],
  [/\bbench\b/, 'bench'],
  [/\bmirror\b/, 'mirror'],
  [/\brug|carpet\b/, 'rug'],
  [/\bcurtains?|drapes\b/, 'curtain'],
  [/\bchandelier\b/, 'chandelier'],
  [/\bwardrobe|closet\b/, 'wardrobe'],
  [/\beasel\b/, 'easel'],
  [/\bplanter\b/, 'planter'],
  [/\bcolumn|pillar\b/, 'column'],
  [/\bworkbench|work bench\b/, 'workbench'],
  [/\bwhiteboard\b/, 'whiteboard'],
];

// ── room type registry ───────────────────────────────────────
type Anchor =
  | 'n' | 's' | 'e' | 'w'            // flush to a wall, spread along it
  | 'c'                              // near center, seeded
  | 'corner'                         // next free corner
  | `around:${string}`               // ring facing a placed concept
  | `along:${string}`                // row along the front of a concept
  | `over:${string}`                 // hanging above a concept
  | `facing:${string}`               // placed facing a concept (seating)
  | `front:${string}`                // just in front of a concept
  | `flank:${string}`                // pair flanking a concept on its wall
  | `on:${string}`                   // sits on top of a concept
  | `wall:${string}`                 // wall-mounted above/behind a concept
  | 'grid'                           // even grid inside the room
  | 'rows'                           // parallel rows from the north wall
  | 'floor'                          // covering a floor patch (tatami/rug)
  | 'window';                        // mounted at a window opening (curtains)

interface ZonePlan { c: string; n: number; a: Anchor; /** spacing along `along` rows */ gap?: number }
export interface RoomDef {
  area: number; ceiling: number; aspect: number;
  windows: 'none' | 'some' | 'expansive';
  /** vibe-library anchor id used as the room's prior — a 'record shop'
      has character before a single vibe word is named (S2) */
  vibe?: string;
  /** per-room-type material defaults (MATERIAL_LIBRARY ids) — vibe +
      prompt materials take precedence (S2 §6) */
  mats?: { floor?: string; wall?: string; counter?: string };
  zones: ZonePlan[];
}
const Z = (c: string, n: number, a: Anchor, gap?: number): ZonePlan => ({ c, n, a, gap });

export const ROOM_DEFS: Record<string, RoomDef> = {
  reading: { area: 15, ceiling: 2.7, aspect: 1.15, windows: 'some', vibe: 'cozy', mats: { floor: 'oak', wall: 'plaster' }, zones: [
    Z('fireplace', 1, 'w'), Z('bookshelf', 2, 'n'), Z('sofa', 1, 'facing:fireplace'),
    Z('lounge-chair', 1, 'facing:fireplace'), Z('coffee-table', 1, 'front:sofa'), Z('side-table', 1, 'flank:sofa'),
    Z('floor-lamp', 1, 'corner'), Z('potted-plant', 1, 'corner'), Z('rug', 1, 'c'), Z('sconce', 2, 'wall:fireplace'),
  ]},
  bar: { area: 22, ceiling: 2.55, aspect: 1.5, windows: 'none', vibe: 'speakeasy', mats: { floor: 'dark-walnut', wall: 'dark-walnut', counter: 'walnut' }, zones: [
    Z('bar', 1, 'n'), Z('back-bar', 1, 'wall:bar'), Z('stool', 5, 'along:bar', 0.62),
    Z('table', 2, 'c'), Z('chair', 4, 'around:table'), Z('booth', 1, 'w'), Z('wine-rack', 1, 'e'),
    Z('pendant', 3, 'over:bar', 0.8), Z('sconce', 2, 'wall:bar'), Z('potted-plant', 1, 'corner'), Z('candle', 1, 'on:table'),
  ]},
  bedroom: { area: 15, ceiling: 2.6, aspect: 1.15, windows: 'some', vibe: 'serene', mats: { floor: 'white-oak', wall: 'plaster' }, zones: [
    Z('bed', 1, 'n'), Z('nightstand', 2, 'flank:bed'), Z('dresser', 1, 'e'), Z('wardrobe', 1, 'w'),
    Z('bench', 1, 'front:bed'), Z('sconce', 2, 'wall:bed'), Z('floor-lamp', 1, 'corner'),
    Z('curtain', 1, 'window'), Z('rug', 1, 'front:bed'), Z('potted-plant', 1, 'corner'), Z('art', 1, 'wall:dresser'),
  ]},
  kitchen: { area: 14, ceiling: 2.7, aspect: 1.3, windows: 'some', vibe: 'contemporary', mats: { floor: 'oak', wall: 'ceramic', counter: 'granite' }, zones: [
    Z('counter-run', 1, 'n'), Z('island', 1, 'c'), Z('stool', 2, 'along:island', 0.6),
    Z('fridge', 1, 'w'), Z('range', 1, 'n'), Z('pendant', 2, 'over:island', 0.9),
    Z('shelf', 1, 'w'), Z('potted-plant', 1, 'corner'),
  ]},
  spa: { area: 12, ceiling: 2.6, aspect: 1.1, windows: 'some', vibe: 'wellness', mats: { floor: 'travertine', wall: 'lime-plaster' }, zones: [
    Z('treatment-table', 1, 'c'), Z('shelf', 1, 'e'), Z('cart', 1, 'front:treatment-table'),
    Z('stool', 1, 'flank:treatment-table'), Z('potted-plant', 2, 'corner'), Z('candle', 2, 'corner'),
    Z('divider', 1, 'w'), Z('rug', 1, 'c'),
  ]},
  office: { area: 10, ceiling: 2.6, aspect: 1.15, windows: 'some', vibe: 'minimal', mats: { floor: 'oak', wall: 'plaster' }, zones: [
    Z('desk', 1, 'n'), Z('chair', 1, 'front:desk'), Z('bookshelf', 1, 'e'), Z('filing-cabinet', 1, 'e'),
    Z('desk-lamp', 1, 'on:desk'), Z('whiteboard', 1, 'w'), Z('potted-plant', 1, 'corner'),
  ]},
  lounge: { area: 18, ceiling: 3.0, aspect: 1.25, windows: 'some', vibe: 'mid-century', mats: { floor: 'walnut', wall: 'plaster' }, zones: [
    Z('sofa', 2, 'facing:c'), Z('lounge-chair', 2, 'facing:c'), Z('coffee-table', 1, 'c'),
    Z('console', 1, 'n'), Z('side-table', 1, 'flank:sofa'), Z('floor-lamp', 2, 'corner'), Z('table-lamp', 1, 'on:console'),
    Z('potted-plant', 1, 'corner'), Z('ottoman', 1, 'c'), Z('art', 1, 'wall:console'), Z('rug', 1, 'c'),
  ]},
  tearoom: { area: 10, ceiling: 2.4, aspect: 1.05, windows: 'some', vibe: 'kyoto-tea-house', mats: { floor: 'tatami-rush', wall: 'paper' }, zones: [
    Z('tatami', 4, 'floor'), Z('low-table', 1, 'c'), Z('cushion', 4, 'around:low-table'),
    Z('shelf', 1, 'n'), Z('floor-vase', 1, 'corner'), Z('potted-plant', 1, 'corner'), Z('divider', 1, 'w'),
  ]},
  bathroom: { area: 10, ceiling: 2.6, aspect: 1.1, windows: 'some', vibe: 'wellness', mats: { floor: 'porcelain', wall: 'ceramic', counter: 'marble' }, zones: [
    Z('bathtub', 1, 'e'), Z('vanity', 1, 'n'), Z('toilet', 1, 'w'), Z('shower', 1, 'corner'),
    Z('sconce', 2, 'wall:vanity'), Z('mirror', 1, 'wall:vanity'), Z('towel-rail', 1, 'w'),
    Z('potted-plant', 1, 'corner'), Z('rug', 1, 'c'),
  ]},
  retail: { area: 28, ceiling: 3.0, aspect: 1.6, windows: 'some', vibe: 'contemporary', mats: { floor: 'polished-concrete', wall: 'plaster', counter: 'walnut' }, zones: [
    Z('shelf', 3, 'rows'), Z('display-bin', 2, 'grid'), Z('clothes-rack', 1, 'e'), Z('bar', 1, 's'),
    Z('mannequin', 1, 'c'), Z('sign', 1, 'n'), Z('pendant', 3, 'c'), Z('potted-plant', 1, 'corner'),
  ]},
  serve: { area: 34, ceiling: 2.9, aspect: 1.4, windows: 'some', vibe: 'cozy', mats: { floor: 'oak', wall: 'plaster', counter: 'walnut' }, zones: [
    Z('bar', 1, 'n'), Z('back-bar', 1, 'wall:bar'), Z('espresso', 1, 'on:bar'), Z('host-stand', 1, 's'),
    Z('booth', 2, 'w'), Z('table', 3, 'c'), Z('chair', 6, 'around:table'), Z('sconce', 2, 'wall:bar'),
    Z('pendant', 3, 'over:table', 1.6), Z('potted-plant', 2, 'corner'),
  ]},
  display: { area: 32, ceiling: 3.4, aspect: 1.5, windows: 'some', vibe: 'gallery', mats: { floor: 'polished-concrete', wall: 'plaster' }, zones: [
    Z('plinth', 4, 'grid'), Z('bench', 1, 'c'), Z('sign', 2, 'n'), Z('art', 2, 'n'),
    Z('pendant', 3, 'c'), Z('potted-plant', 1, 'corner'),
  ]},
  lobby: { area: 38, ceiling: 3.6, aspect: 1.5, windows: 'expansive', vibe: 'luxury-hotel', mats: { floor: 'marble', wall: 'plaster', counter: 'marble' }, zones: [
    Z('reception', 1, 'n'), Z('column', 2, 'flank:reception'), Z('sofa', 2, 'facing:c'), Z('lounge-chair', 2, 'facing:c'),
    Z('coffee-table', 1, 'c'), Z('console', 1, 'w'), Z('bookshelf', 2, 'e'), Z('chandelier', 1, 'c'),
    Z('sconce', 2, 'wall:reception'), Z('planter', 2, 'corner'), Z('art', 1, 'wall:console'), Z('rug', 1, 'c'),
  ]},
  dine: { area: 14, ceiling: 2.7, aspect: 1.15, windows: 'some', vibe: 'elegant', mats: { floor: 'oak', wall: 'plaster' }, zones: [
    Z('table', 1, 'c'), Z('chair', 4, 'around:table'), Z('credenza', 1, 'n'), Z('pendant', 1, 'over:table'),
    Z('sconce', 2, 'wall:credenza'), Z('art', 1, 'wall:credenza'), Z('potted-plant', 1, 'corner'), Z('rug', 1, 'c'),
  ]},
  cabin: { area: 18, ceiling: 2.6, aspect: 1.15, windows: 'some', vibe: 'alpine-lodge', mats: { floor: 'reclaimed-wood', wall: 'reclaimed-wood', counter: 'walnut' }, zones: [
    Z('fireplace', 1, 'w'), Z('sofa', 1, 'facing:fireplace'), Z('lounge-chair', 1, 'facing:fireplace'),
    Z('low-table', 1, 'c'), Z('cushion', 2, 'around:low-table'), Z('shelf', 1, 'n'),
    Z('floor-lamp', 1, 'corner'), Z('bench', 1, 'front:fireplace'), Z('rug', 1, 'front:fireplace'),
  ]},
  studio: { area: 20, ceiling: 2.8, aspect: 1.3, windows: 'some', vibe: 'workshop', mats: { floor: 'raw-concrete', wall: 'plaster' }, zones: [
    Z('workbench', 1, 'n'), Z('pegboard', 1, 'wall:workbench'), Z('stool', 1, 'front:workbench'),
    Z('shelf', 2, 'e'), Z('easel', 1, 'c'), Z('workbench', 1, 'w'), Z('filing-cabinet', 1, 'w'),
    Z('floor-lamp', 1, 'corner'), Z('potted-plant', 1, 'corner'), Z('cart', 1, 'c'),
  ]},
  room: { area: 16, ceiling: 2.7, aspect: 1.2, windows: 'some', vibe: 'serene', mats: { floor: 'oak', wall: 'plaster' }, zones: [
    Z('sofa', 1, 'w'), Z('coffee-table', 1, 'c'), Z('floor-lamp', 1, 'corner'),
    Z('potted-plant', 1, 'corner'), Z('bookshelf', 1, 'n'), Z('rug', 1, 'c'),
  ]},
  // — S4 program-only types: they exist to be placed by the floor-plan
  //   solver, never the room a person asks for directly —
  patio: { area: 14, ceiling: 0, aspect: 1.4, windows: 'none', vibe: 'coastal', mats: { floor: 'terracotta' }, zones: [
    Z('bistro-table', 2, 'c'), Z('chair', 4, 'around:bistro-table'), Z('planter', 3, 'corner'),
    Z('bench', 1, 's'), Z('floor-lamp', 1, 'corner'),
  ]},
  corridor: { area: 12, ceiling: 2.6, aspect: 4.0, windows: 'none', zones: [] },
  loft: { area: 10, ceiling: 0, aspect: 1.6, windows: 'none', vibe: 'alpine-lodge', mats: { floor: 'reclaimed-wood' }, zones: [
    Z('bed', 1, 'n'), Z('nightstand', 1, 'flank:bed'), Z('rug', 1, 'c'), Z('cushion', 1, 'corner'),
    Z('floor-lamp', 1, 'corner'), Z('railing', 1, 's'),
  ]},
};

/** a room WORD ("library", "bedroom") → its RoomDef key — the floor-plan
    program reads named extra rooms through this; unknown words keep
    the room-type default ('room'). */
export const ROOM_WORD_TYPE: [RegExp, string][] = [
  [/bedroom|guest room|bed chamber/, 'bedroom'],
  [/kitchen/, 'kitchen'],
  [/bathroom|bath\b/, 'bathroom'],
  [/library|reading room|study/, 'reading'],
  [/bar\b|pub|tavern/, 'bar'],
  [/living room|lounge|sitting room|parlou?r|salon|den/, 'lounge'],
  [/dining room/, 'dine'],
  [/office|study|den/, 'office'],
  [/lobby|hall|foyer/, 'lobby'],
  [/gallery|showroom/, 'display'],
];

/** noun → room type. Ordered: the first match wins, so specific
    multiword phrases precede their tails ('hotel lobby' → lobby). */
const ROOM_LEX: [RegExp, string][] = [
  [/\b(hotel |en[ -]?suite |hotel's )?(bath ?room|washroom|powder room|ensuite)\b/, 'bathroom'],
  [/\b(hotel |grand )?lobby|foyer|entry ?hall|reception (?:area|hall)\b/, 'lobby'],
  [/\b(reading room|library|reading nook)\b/, 'reading'],
  [/\b(speakeasy|cocktail (?:bar|lounge)|taproom|wine bar|dive bar|bar|pub|tavern)\b/, 'bar'],
  [/\b(bedroom|bed chamber|guest room|master (?:bedroom|suite)|boudoir)\b/, 'bedroom'],
  [/\b(kitchen|galley|scullery|chef'?s? kitchen)\b/, 'kitchen'],
  [/\b(spa|treatment room|massage room|wellness room|sauna|hammam)\b/, 'spa'],
  [/\b(home office|office|workspace|work room|studio office|den office)\b/, 'office'],
  [/\b(conversation pit|sunken lounge|living room|family room|parlou?r|salon|den|sitting room)\b/, 'lounge'],
  [/\b(tea room|tearoom|tea house|chashitsu)\b/, 'tearoom'],
  [/\b(record (?:shop|store)|vinyl shop|shop|store|boutique|retail (?:space|shop)|market stall)\b/, 'retail'],
  [/\b(café|cafe|coffee shop|restaurant|bistro|diner|pizzeria|trattoria|bakery|eatery|brasserie)\b/, 'serve'],
  [/\b(gallery|showroom|exhibition (?:space|hall|room)|museum|studio gallery)\b/, 'display'],
  [/\b(dining room|banquet hall|breakfast room)\b/, 'dine'],
  [/\b(mountain )?cabin|hut|bothy\b/, 'cabin'],
  [/\b(workshop|maker ?space|atelier|pottery|art studio|music studio|recording studio|dance studio|yoga studio|photo studio|rehearsal (?:room|space)|studio)\b/, 'studio'],
  [/\broom\b/, 'room'],
];

const BUILDING_WORD = /\b(apartment|flat|penthouse|house|home|hotel|building|tower|skyscraper|high-?rise|villa|mansion|castle|church|cathedral|school|hospital|resort|condo|duplex|townhouse|estate)\b/;
// 'island' singular is a kitchen island — only the plural and the
// compounded phrases name a place on the map
const WORLD_WORD = /\b(village|township|town|city|metropolis|archipelago|islands|desert island|isle|canyon|oasis|forest|coastline|coastal (?:town|village|city)|valley|countryside|kingdom|region|world|planet|landscape|harbo?u?r|seaport|port town|fjord)\b/;
// 'lodge' sits between room and building — a lodge is one great hall
// unless the ask names extra rooms; handled by the multi-room signal.
const LODGE_WORD = /\b(?:ski |hunting |fishing )?lodge\b/;

/** the ask names extra ROOMS (not just furnishings) — secondary
    nouns that are either zone-able inside one room or signal a real
    multi-room program */
const ZONEABLE = /\b(bar|library|open kitchen|kitchen|reading nook|breakfast nook|fireplace)\b/;
const MULTI_SIGNAL = /\b(two|three|four|five|six|seven|eight|nine|ten|\d+)[ -]?(?:bedroom|room)s?\b|\b(?:several|multiple|connected|adjoining|linked)\s+rooms?\b|\bupstairs\b|\bsecond floor\b|\bmultiple (?:floors|levels)\b/;
const SECONDARY_SPACE = /\b(?:(back|rear|front|side|roof|rooftop)\s+)?(patio|terrace|loft|garden|deck|rooftop|roof terrace|basement|cellar|garage|courtyard|pool|porch|balcony|outbuilding|annex(?:e)?)\b/g;

/** vibe/style words that shape the DNA — beyond STYLE_RE's design
    languages, these are mood and materiality */
const VIBE_WORD = /\b(moody|warm|cool|cozy|cosy|bright|calm|airy|expensive|luxurious|luxury|elegant|grand|soft|coastal|brutalist|industrial|rustic|scandinavian|nordic|japandi|japanese|zen|kyoto|minimal|minimalist|modern|contemporary|retro|vintage|mid-?century|speakeasy|alpine|lodge|cabin|hygge|wabi ?sabi|dark|candlelit|intimate|snug|french|italian|mediterranean|moroccan|parisian|tuscan|victorian|gothic|colonial|bauhaus|futurist|cyberpunk|art ?deco|clinical|monastic|tropical|bohemian|theatrical|midnight|noir|serene|tranquil|lush|glass|ski|chalet|fantasy|enchanted|baroque|rococo|tiki|desert|adobe|warehouse|onsen|hammam|conservatory|greenhouse|bunker|grotto|cellar|maximalist|eclectic|boho|gatsby|pavilion|bookish|sterile|shadowy|dim|pastel|sparse|formal|sophisticated|refined|functionalist|opulent|palatial|subterranean|academic|breezy|earthy|futuristic|mountain|auberge)\b/g;

/** material words that override vibe defaults into the DNA (S2 §5.3 —
    reference extraction; provenance lands on the spec) */
const MATERIAL_WORD = /\b(white oak|oak|walnut|mahogany|teak|pine|cedar|bamboo|birch|ash|reclaimed(?:\s+wood)?|marble|travertine|granite|slate|terrazzo|limestone|polished concrete|board-?formed concrete|concrete|brick|terra ?cotta|zellige|tile|ceramic|porcelain|brushed brass|brass|copper|bronze|stainless steel|steel|iron|chrome|frosted glass|smoked glass|glass|leather|suede|velvet|linen|wool|boucle|canvas|cork|rattan|wicker|plaster|stucco|shoji|paper|tatami|stone)\b/g;
const MATERIAL_ALIAS: [RegExp, string][] = [
  [/white oak|birch|ash/, 'white-oak'], [/^oak$/, 'oak'], [/^walnut$/, 'walnut'],
  [/mahogany/, 'dark-walnut'], [/^teak$/, 'teak'], [/^pine$/, 'pine'], [/^cedar$/, 'cedar'],
  [/bamboo/, 'bamboo'], [/reclaimed/, 'reclaimed-wood'],
  [/^marble$/, 'marble'], [/travertine/, 'travertine'], [/^granite$/, 'granite'],
  [/^slate$/, 'slate'], [/terrazzo/, 'terrazzo'], [/limestone/, 'limestone'],
  [/polished concrete/, 'polished-concrete'], [/board-?formed/, 'board-formed-concrete'],
  [/concrete/, 'raw-concrete'], [/^brick$/, 'brick'], [/terra ?cotta/, 'terracotta'],
  [/zellige/, 'zellige'], [/^tile$/, 'ceramic'], [/^ceramic$/, 'ceramic'], [/porcelain/, 'porcelain'],
  [/brushed brass/, 'brushed-brass'], [/^brass$/, 'brass'], [/^copper$/, 'copper'],
  [/bronze/, 'copper'], [/stainless steel|chrome|^steel$/, 'chrome'], [/^iron$/, 'iron'],
  [/frosted glass/, 'frosted-glass'], [/smoked glass/, 'smoked-glass'], [/^glass$/, 'clear-glass'],
  [/^leather$/, 'leather'], [/^suede$/, 'suede'], [/^velvet$/, 'velvet'], [/^linen$/, 'linen'],
  [/^wool$/, 'wool'], [/boucle/, 'boucle'], [/^canvas$/, 'canvas'], [/^cork$/, 'cork'],
  [/rattan|wicker/, 'rattan'], [/^plaster$/, 'plaster'], [/^stucco$/, 'stucco'],
  [/shoji|paper/, 'paper'], [/^tatami$/, 'tatami-rush'], [/^stone$/, 'stone'],
];

const CREATION_VERB = /^(?:imagine|imagining|picture|show me|let'?s (?:do|make|build|imagine|design)|build|design|create|make|open|i want|i'?d like|i'?m (?:thinking of|imagining|picturing|dreaming of)|dreaming of|thinking (?:of|about)|how about|what about|invent|like a)\b/;

// stated shell surfaces — "black floors", "deep red walls", "walnut
// flooring", "walls in marble". The adjective vocabulary is colors,
// finishes and material nouns; the stated word is kept verbatim (§12:
// stated always wins over the library pick).
export const SURFACE_WORD_RE =
  '(?:deep |dark |light |matte |glossy |charred |warm )?(?:black|white|red|blue|green|gre[yi]|charcoal|cream|ivory|navy|teal|terracotta|burgundy|oxblood|sage|pink|yellow|orange|purple|brown|gold|silver|copper|bronze)' +
  '|white oak|oak|walnut|mahogany|teak|pine|cedar|bamboo|birch|ash|reclaimed(?: wood)?|marble|travertine|granite|slate|terrazzo|limestone|polished concrete|concrete|brick|terra ?cotta|zellige|tile|ceramic|porcelain|stone|wood|wooden|plaster|stucco|shoji|tatami|velvet|linen|wool';
const SURFACE_ROLES: [string, 'floor' | 'wall' | 'ceiling'][] = [
  ['floors?|flooring', 'floor'], ['walls?', 'wall'], ['ceilings?', 'ceiling'],
];
/** surface asks anywhere in a clause — "black floors and deep red
    walls" yields both. Also "the walls are sage" / "floors in oak". */
export function surfacesFromText(t: string): NonNullable<SpaceSpec['surfaces']> | undefined {
  const out: NonNullable<SpaceSpec['surfaces']> = {};
  for (const [alt, role] of SURFACE_ROLES) {
    const m = t.match(new RegExp(`\\b(${SURFACE_WORD_RE})\\s+(?:${alt})\\b`))
      ?? t.match(new RegExp(`\\b(?:${alt})\\s+(?:in|of|painted|are|be|should be|become|made of|go|turn)\\s+(${SURFACE_WORD_RE})\\b`));
    if (m) out[role] = m[1].replace(/\s+/g, ' ').trim();
  }
  return Object.keys(out).length ? out : undefined;
}

// ══ SPACE EDITS — Phase 5 typed shell ops ════════════════════
// The `space-edit` intent (types.ts): resize the footprint or
// ceiling, add/resize/move an opening, set a shell surface. The
// interpreter emits them; applySpaceEdit folds the edit into the
// spec's draft and re-validates — one solver path, same seed, so a
// change touches only what it targets and furnishing reflows through
// real dependencies. An edit that can't land rejects with a reason
// and changes nothing (contract 1).
export type SpaceEdit =
  | { kind: 'resize'; factor?: number; widthFactor?: number; depthFactor?: number; areaFactor?: number; sizeM?: [number, number]; areaM2?: number }
  | { kind: 'ceiling'; factor?: number; heightM?: number }
  | { kind: 'add-opening'; opening: 'door' | 'window'; wall?: WallSide; centerM?: number; widthM?: number; heightM?: number; sillM?: number; count?: number; lateral?: 'left' | 'center' | 'right' }
  | { kind: 'resize-opening'; opening: 'door' | 'window'; wall?: WallSide; factor?: number; heightFactor?: number; widthM?: number; heightM?: number }
  | { kind: 'move-opening'; opening: 'door' | 'window'; wall?: WallSide; centerM?: number; lateral?: 'left' | 'center' | 'right' }
  | { kind: 'surface'; role: 'floor' | 'wall' | 'ceiling'; value: string }
  // ── S5 furnishing ops — recorded on the draft, replayed after the
  // zone solve so a move/add survives a later re-validation (contract 1)
  | { kind: 'move-item'; match: string; to?: 'center' | 'corner' | 'window' | WallSide; at?: [number, number]; from?: [number, number]; yaw?: number; room?: string }
  | { kind: 'turn-item'; match: string; from?: [number, number]; yaw?: number; delta?: number; room?: string }
  | { kind: 'scale-item'; match: string; from?: [number, number]; scale?: number; factor?: number; room?: string }
  | { kind: 'add-zone'; items: { c: string; n?: number }[]; near?: 'window' | 'corner' | 'center' | WallSide | string; room?: string }
  // ── S5 material ops — canonical swap pairs on the DNA; resolveMaterialSet
  // applies them post-resolution so palette + scene agree
  | { kind: 'swap-material'; from: string; to: string }
  // ── S5 plan ops — building-only: partition/rect surgery replays
  // inside solveBuilding BEFORE the furnishing sub-solves see it
  | { kind: 'open-plan'; a: string; b?: string }
  | { kind: 'move-partition'; a: string; b?: string; delta: number }
  // ── S5 grafts — additive structure applied post-solve (same code
  // path at apply-time and on replay → zero drift, deterministic)
  | { kind: 'add-level' }
  | { kind: 'build-at'; roomType: string; label: string; at?: string };

const OPENING_MARGIN = 0.3;           // same clearance the generated windows keep
const wallSpan = (wall: WallSide, W: number, D: number): number => (wall === 'north' || wall === 'south') ? W : D;
const clampCenter = (c: number, w2: number, span: number): number =>
  Math.min(Math.max(c, w2 / 2 + OPENING_MARGIN), span - w2 / 2 - OPENING_MARGIN);
const LATERAL_FRAC = { left: 0.28, center: 0.5, right: 0.72 } as const;

/** is `center` free of same-wall openings? (±0.3 m clearance on edges) */
const openingCollides = (openings: SpaceOpening[], wall: WallSide, centerM: number, widthM: number, ignoreId?: string) =>
  openings.some((o) => o.wall === wall && o.id !== ignoreId && Math.abs(o.centerM - centerM) < (o.widthM + widthM) / 2 + 0.3);

/** a working center on the wall — the asked spot first, then
    alternating offsets outward; null when no real gap remains */
function placeCenter(openings: SpaceOpening[], wall: WallSide, requested: number, widthM: number, span: number, ignoreId?: string): number | null {
  const c = +clampCenter(requested, widthM, span).toFixed(2);
  if (!openingCollides(openings, wall, c, widthM, ignoreId)) return c;
  for (let k = 1; k <= 12; k++) {
    for (const sign of [-1, 1]) {
      const cand = +clampCenter(requested + sign * k * 0.25, widthM, span).toFixed(2);
      if (!openingCollides(openings, wall, cand, widthM, ignoreId)) return cand;
    }
  }
  return null;
}

/** the clear path a door opening needs into the room — derived from
    the door's actual wall so a moved door re-solves circulation
    (§10.5: the walkway assert reads the same box) */
function openingCorridor(o: SpaceOpening, W: number, D: number): { x: number; z: number; hx: number; hz: number } {
  const along = o.wall === 'north' || o.wall === 'south' ? D : W;
  const len = Math.min(2.6, along * 0.55);
  if (o.wall === 'south') return { x: o.centerM - W / 2, z: D / 2 - len / 2, hx: 0.48, hz: len / 2 };
  if (o.wall === 'north') return { x: o.centerM - W / 2, z: -D / 2 + len / 2, hx: 0.48, hz: len / 2 };
  if (o.wall === 'east') return { x: W / 2 - len / 2, z: o.centerM - D / 2, hx: len / 2, hz: 0.48 };
  return { x: -W / 2 + len / 2, z: o.centerM - D / 2, hx: len / 2, hz: 0.48 };
}

/** the walkway a partition door owes into EACH room it joins — the
    same convention as openingCorridor: 0.96 m across the leaf, up to
    2.6 m into the room it opens onto. Both the plan solve and the
    plausibility asserts read the same boxes. */
function partitionCorridors(pt: SpacePartition, o: SpacePartition['openings'][number], rects: ReadonlyMap<string, { x0: number; z0: number; x1: number; z1: number }>): { x: number; z: number; hx: number; hz: number }[] {
  const out: { x: number; z: number; hx: number; hz: number }[] = [];
  for (const k of pt.between) {
    const r = rects.get(k);
    if (!r) continue;
    if (pt.axis === 'x') {          // wall runs along z at x=pt.at
      const intoEast = r.x0 > pt.at - 0.01;
      const len = Math.min(2.6, (r.z1 - r.z0) * 0.55);
      out.push({ x: pt.at + (intoEast ? len / 2 : -len / 2), z: o.center, hx: len / 2, hz: 0.48 });
    } else {                        // wall runs along x at z=pt.at
      const intoSouth = r.z0 > pt.at - 0.01;
      const len = Math.min(2.6, (r.x1 - r.x0) * 0.55);
      out.push({ x: o.center, z: pt.at + (intoSouth ? len / 2 : -len / 2), hx: 0.48, hz: len / 2 });
    }
  }
  return out;
}

/** one recorded shell edit applied to generated openings — returns
    an error string when it can't land (validateSpace logs it; the
    reducer rejects the intent that introduced it, never half-applies) */
function applyOpeningEdit(openings: SpaceOpening[], W: number, D: number, H: number, edit: SpaceEdit, mkId: () => string): string | null {
  switch (edit.kind) {
    case 'add-opening': {
      const kind = edit.opening;
      const wall = edit.wall ?? WALL_SIDES.find((s) => !openings.some((o) => o.kind === kind && o.wall === s)) ?? 'north';
      const span = wallSpan(wall, W, D);
      const widthM = edit.widthM ?? (kind === 'door' ? 0.92 : 1.2);
      const heightM = edit.heightM ?? (kind === 'door' ? 2.1 : 1.2);
      const sillM = edit.sillM ?? (kind === 'door' ? 0 : 0.9);
      if (kind === 'door' && widthM < 0.8) return `a door needs ≥0.8 m clear width — ${widthM} m asked`;
      if (widthM > span - 2 * OPENING_MARGIN) return `a ${widthM} m ${kind} can't fit the ${span.toFixed(1)} m ${wall} wall`;
      if (sillM + heightM > H + 0.01) return `a ${heightM} m ${kind} at a ${sillM} m sill tops the ${H} m wall`;
      const n = Math.max(1, Math.min(4, Math.round(edit.count ?? 1)));
      const frac = edit.lateral ? LATERAL_FRAC[edit.lateral] : 0.5;
      for (let k = 0; k < n; k++) {
        const requested = edit.centerM ?? span * (n === 1 ? frac : (k + 1) / (n + 1));
        const centerM = placeCenter(openings, wall, requested, widthM, span);
        if (centerM == null) return `the ${span.toFixed(1)} m ${wall} wall has no ${widthM} m gap left for a ${kind}`;
        openings.push({ id: mkId(), kind, wall, centerM, widthM, heightM, sillM, glazed: kind === 'window' });
      }
      return null;
    }
    case 'resize-opening': {
      const targets = openings.filter((o) => o.kind === edit.opening && (!edit.wall || o.wall === edit.wall));
      if (!targets.length) return `no ${edit.opening}${edit.wall ? ` on the ${edit.wall} wall` : ''} to resize`;
      // plan all sizes first — a failure on any target lands nothing
      const planned = targets.map((o) => {
        const span = wallSpan(o.wall, W, D);
        return {
          o, span,
          widthM: edit.widthM ?? +(o.widthM * (edit.factor ?? 1)).toFixed(2),
          heightM: edit.heightM ?? +(o.heightM * (edit.heightFactor ?? edit.factor ?? 1)).toFixed(2),
        };
      });
      for (const p of planned) {
        if (p.o.kind === 'door' && p.widthM < 0.8) return `narrowing ${p.o.id} to ${p.widthM} m drops the door under the 0.8 m minimum`;
        if (p.widthM > p.span - 2 * OPENING_MARGIN) return `a ${p.widthM} m ${p.o.kind} can't fit the ${p.span.toFixed(1)} m ${p.o.wall} wall`;
        if (p.o.sillM + p.heightM > H + 0.01) return `a ${p.heightM} m ${p.o.kind} at a ${p.o.sillM} m sill tops the ${H} m wall`;
      }
      for (const p of planned) {
        p.o.widthM = p.widthM; p.o.heightM = p.heightM;
        const c = placeCenter(openings, p.o.wall, p.o.centerM, p.widthM, p.span, p.o.id);
        if (c == null) return `widening ${p.o.id} to ${p.widthM} m leaves it no room on the ${p.o.wall} wall`;
        p.o.centerM = c;
      }
      return null;
    }
    case 'move-opening': {
      const o = openings.find((x) => x.kind === edit.opening);
      if (!o) return `no ${edit.opening} to move`;
      const wall = edit.wall ?? o.wall;
      const span = wallSpan(wall, W, D);
      if (o.widthM > span - 2 * OPENING_MARGIN) return `the ${o.widthM} m ${o.kind} can't fit the ${span.toFixed(1)} m ${wall} wall`;
      const requested = edit.centerM
        ?? (edit.lateral ? LATERAL_FRAC[edit.lateral] * span
        : (wall !== o.wall ? (o.centerM / wallSpan(o.wall, W, D)) * span : span / 2));
      const centerM = placeCenter(openings, wall, requested, o.widthM, span, o.id);
      if (centerM == null) return `no gap for the ${o.kind} on the ${wall} wall`;
      o.wall = wall;
      o.centerM = centerM;
      return null;
    }
    default: return null;
  }
}

// ══ S5 grafts — additive structure applied post-solve ═════════
// "Add a second floor" / "put a café on that ridge": the new part
// grafts onto the solved spec — nothing existing is re-laid, so
// untargeted elements stay byte-identical (zero drift). The edit is
// recorded on draft.edits; this same code replays at the tail of
// every validation, so the graft survives a later resize.

/** nudge placements that collide with `box` — a deterministic fan
    inside their own room rect; returns how many moved. Used by the
    grafts where a new stair/door claims floor honestly. */
function nudgeClear(spec: SpaceSpec, box: Box, avoid: Box[] = []): number {
  const sh = spec.shell!;
  const bound = { x0: -sh.widthM / 2, z0: -sh.depthM / 2, x1: sh.widthM / 2, z1: sh.depthM / 2 };
  const others = spec.furnishing.filter((q) => !FURNISH[q.concept]?.surface && !FURNISH[q.concept]?.hanging && !FURNISH[q.concept]?.onWall && q.concept !== 'stair');
  const otherBoxes = others.map((q) => {
    const [l, w] = placementFootprint(q);
    return { id: q.id, b: boxOf(q.transform.position[0], q.transform.position[2], l, w, q.transform.yaw) };
  });
  let moved = 0;
  for (const p of spec.furnishing) {
    const fc = FURNISH[p.concept];
    if (!fc || fc.surface || fc.hanging || fc.onWall || p.concept === 'stair') continue;
    const [l, wd] = placementFootprint(p);
    const pb = boxOf(p.transform.position[0], p.transform.position[2], l, wd, p.transform.yaw);
    if (!overlap(pb, box, 0.05)) continue;
    const rr = spec.program.rooms.find((r) => r.id === p.roomId)?.rect ?? bound;
    const inRect = (b: Box) => b.x - b.hx >= rr.x0 + 0.03 && b.x + b.hx <= rr.x1 - 0.03 && b.z - b.hz >= rr.z0 + 0.03 && b.z + b.hz <= rr.z1 - 0.03;
    let landed = false;
    for (const [dx, dz] of [[0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6], [1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2], [0.9, 0.9], [-0.9, 0.9], [0.9, -0.9], [-0.9, -0.9], [1.8, 0], [-1.8, 0]] as [number, number][]) {
      const nx = +(p.transform.position[0] + dx).toFixed(2), nz = +(p.transform.position[2] + dz).toFixed(2);
      const nb = boxOf(nx, nz, l, wd, p.transform.yaw);
      if (!inRect(nb) || overlap(nb, box, 0.05) || avoid.some((a) => overlap(nb, a, 0.02))) continue;
      if (otherBoxes.some((o) => o.id !== p.id && overlap(nb, o.b, 0.06))) continue;
      p.transform.position[0] = nx; p.transform.position[2] = nz;
      const ob = otherBoxes.find((o) => o.id === p.id);
      if (ob) ob.b = nb;
      landed = true; moved++;
      break;
    }
    if (!landed) spec.buildNotes.push(`the ${p.concept} stands where the new work lands — reported, not moved`);
  }
  return moved;
}

/** "add a second floor" — a full slab over the envelope minus the
    stair's hole, a stair run inside the largest ground room, and an
    open upper level. Grafts, never re-lays. */
function graftLevel(spec: SpaceSpec): string | null {
  const sh = spec.shell;
  if (!sh) return 'no shell to build on';
  if ((sh.levels ?? 1) > 1 || sh.levelHeightsM?.[1] !== undefined) return 'the plan already has an upper level';
  const W = sh.widthM, D = sh.depthM, H0 = sh.heightM;
  const H1 = 2.6;
  const carrier = [...spec.program.rooms]
    .filter((r) => (r.level ?? 0) === 0 && !r.outdoor && !r.annex)
    .sort((a, b) => ((b.rect ? (b.rect.x1 - b.rect.x0) * (b.rect.z1 - b.rect.z0) : 0)
      - (a.rect ? (a.rect.x1 - a.rect.x0) * (a.rect.z1 - a.rect.z0) : 0)))[0];
  // a single-room plan never got a room rect — the room IS the whole
  // footprint (the footprint check measures wall-hugging pieces
  // against it, so it's stamped to the shell, not the wall face)
  const carrierRect = carrier?.rect;
  if (carrier && !carrier.rect) carrier.rect = { x0: -W / 2, z0: -D / 2, x1: W / 2, z1: D / 2 };
  if (!carrier?.rect) return 'no ground-floor room to carry the stair';
  const wt = sh.wallThicknessM ?? 0.15;
  // lanes are measured off the wall face, not the footprint edge
  const cr = { x0: carrier.rect.x0 + wt, z0: carrier.rect.z0 + wt, x1: carrier.rect.x1 - wt, z1: carrier.rect.z1 - wt };
  const stairLen = FURNISH.stair.size[2], stairW = FURNISH.stair.size[0];
  // lanes, in solve-convention order: along the room's north edge then
  // its south, climbing west then east. A 0.3 m approach at the foot
  // and 0.2 m past the top step — real landing clearances.
  const lanes = ([[-1, cr.z0 + 0.15 + stairW / 2], [-1, cr.z1 - 0.15 - stairW / 2], [1, cr.z0 + 0.15 + stairW / 2], [1, cr.z1 - 0.15 - stairW / 2]] as [number, number][])
    .map(([dir, zc]) => {
      const foot = dir === -1 ? cr.x1 - 0.3 : cr.x0 + 0.3;
      const top = dir === -1 ? foot - stairLen - 0.15 : foot + stairLen + 0.15;
      if (top < cr.x0 + 0.2 || top > cr.x1 - 0.2) return null;
      return {
        room: carrier.id,
        x0: +((dir === -1 ? top - 0.25 : foot - 0.25).toFixed(2)), z0: +(zc - stairW / 2 - 0.15).toFixed(2),
        x1: +((dir === -1 ? foot + 0.25 : top + 0.25).toFixed(2)), z1: +(zc + stairW / 2 + 0.15).toFixed(2),
        top: [+top.toFixed(2), +zc.toFixed(2)] as [number, number], slabY: H0, dir: [dir, 0] as [number, number],
        zc, yaw: dir === -1 ? Math.PI / 2 : -Math.PI / 2,
      };
    }).filter((r): r is NonNullable<typeof r> => !!r);
  if (!lanes.length) return `the ${carrier.label ?? carrier.type} is too narrow to carry a stair`;
  // the run is new furniture-scale geometry — commit the first lane
  // whose pieces can be nudged clear; roll back the ones that can't
  // nudges must not trade the stair for a blocked walkway — every
  // door's corridor, shell and partition both, is off-limits
  const rectMap = new Map(spec.program.rooms.filter((r) => r.rect).map((r) => [r.id, r.rect!]));
  const doorCorridors = [
    ...(sh.openings ?? []).filter((o) => o.kind === 'door').map((o) => openingCorridor(o, W, D)),
    ...(sh.partitions ?? []).flatMap((pt) => pt.openings.flatMap((o) => partitionCorridors(pt, o, rectMap))),
  ];
  for (const lane of lanes) {
    const keep = {
      floors: sh.floors, stairs: sh.stairs, heights: sh.levelHeightsM, levels: sh.levels, heightM: sh.heightM,
      rooms: spec.program.rooms.length, furn: spec.furnishing.length, notes: spec.buildNotes.length,
      pos: spec.furnishing.map((p) => [p.transform.position[0], p.transform.position[2], p.transform.yaw] as [number, number, number]),
    };
    const hole = { x0: lane.x0, z0: Math.max(-D / 2, lane.z0), x1: lane.x1, z1: Math.min(D / 2, lane.z1) };
    const cuts = [
      { x0: -W / 2, z0: -D / 2, x1: W / 2, z1: hole.z0 },
      { x0: -W / 2, z0: hole.z1, x1: W / 2, z1: D / 2 },
      { x0: -W / 2, z0: hole.z0, x1: hole.x0, z1: hole.z1 },
      { x0: hole.x1, z0: hole.z0, x1: W / 2, z1: hole.z1 },
    ].filter((c) => c.x1 - c.x0 > 0.02 && c.z1 - c.z0 > 0.02);
    sh.floors = [...(sh.floors ?? []), ...cuts.map((c, i) => ({ ...c, y: H0, id: `slab-upper-${i}` }))];
    sh.stairs = [...(sh.stairs ?? []), { room: lane.room, x0: lane.x0, z0: lane.z0, x1: lane.x1, z1: lane.z1, top: lane.top, slabY: lane.slabY, dir: lane.dir }];
    sh.levelHeightsM = { ...(sh.levelHeightsM ?? { 0: 0 }), 1: H0 };
    sh.levels = 2;
    sh.heightM = +(H0 + H1).toFixed(2);
    spec.program.rooms.push({
      id: 'level-1-upper', type: 'room', label: 'the second floor',
      targetAreaM2: +(W * D).toFixed(1), ceilingHeightM: H1,
      level: 1, rect: { x0: -W / 2, z0: -D / 2, x1: W / 2, z1: D / 2 },
    });
    spec.furnishing.push({
      id: `f-stair-${carrier.id}`, concept: 'stair', roomId: carrier.id,
      transform: { position: [(lane.x0 + lane.x1) / 2, 0, lane.zc], yaw: lane.yaw },
      zone: 'stair', params: { rise: +(H0 / 2.6).toFixed(3) },
    });
    const runBox = { x: (lane.x0 + lane.x1) / 2, z: lane.zc, hx: (lane.x1 - lane.x0) / 2, hz: stairW / 2 + 0.35 };
    const nudged = nudgeClear(spec, runBox, doorCorridors);
    // a piece the nudge couldn't clear is a real interpenetration —
    // undo the whole graft and try the next lane, never a fused stair
    // the same box spaceProblems measures — not the nudge corridor
    const stairBox = boxOf((lane.x0 + lane.x1) / 2, lane.zc, stairW, stairLen, lane.yaw);
    const stuck = spec.furnishing.some((p) => {
      const fc = FURNISH[p.concept];
      if (!fc || fc.surface || fc.hanging || fc.onWall || p.concept === 'stair') return false;
      const [l, wd] = placementFootprint(p);
      return overlap(boxOf(p.transform.position[0], p.transform.position[2], l, wd, p.transform.yaw), stairBox, 0.05);
    });
    if (!stuck) {
      if (nudged) spec.buildNotes.push(`${nudged} furnishing item${nudged > 1 ? 's' : ''} shifted clear of the stair`);
      return null;
    }
    sh.floors = keep.floors; sh.stairs = keep.stairs; sh.levelHeightsM = keep.heights;
    sh.levels = keep.levels; sh.heightM = keep.heightM;
    spec.program.rooms.length = keep.rooms;
    spec.furnishing.length = keep.furn;
    spec.buildNotes.length = keep.notes;
    spec.furnishing.forEach((p, i) => { [p.transform.position[0], p.transform.position[2], p.transform.yaw] = keep.pos[i]; });
    carrier.rect = carrierRect;
  }
  return `the ${carrier.label ?? carrier.type} has no clear wall run for a stair — it stays one level`;
}

/** "put a café on that ridge" — a walled annex room grafted outside
    the envelope on the named edge, doored through the shell and
    furnished by the same room solver. Everything additive. */
function graftAnnex(spec: SpaceSpec, roomType: string, label: string, at?: string): string | null {
  const sh = spec.shell;
  if (!sh) return 'no shell to graft onto';
  const type = ROOM_DEFS[roomType] ? roomType : 'room';
  const W = sh.widthM, D = sh.depthM;
  // which shell side — a named room's nearest exterior edge, else the
  // site words; an unresolvable referent grafts to the back (north)
  let side: WallSide =
    /\b(front|street|entrance|south)\b/.test(at ?? '') ? 'south'
    : /\b(left|west)\b/.test(at ?? '') ? 'west'
    : /\b(right|east)\b/.test(at ?? '') ? 'east' : 'north';
  let along = 0;
  const named = at ? spec.program.rooms.find((r) => (r.level ?? 0) === 0 && r.rect && !r.annex
    && (r.type === at || r.label.toLowerCase().includes(at.toLowerCase()) || r.id === at)) : undefined;
  if (named?.rect) {
    const d: [WallSide, number][] = [['north', named.rect.z0 + D / 2], ['south', D / 2 - named.rect.z1], ['east', W / 2 - named.rect.x1], ['west', named.rect.x0 + W / 2]];
    side = d.sort((a, b) => a[1] - b[1])[0][0];
    along = side === 'north' || side === 'south' ? (named.rect.x0 + named.rect.x1) / 2 : (named.rect.z0 + named.rect.z1) / 2;
  }
  // "on that ridge" doesn't name a wall — if the preferred side's
  // corridor can't clear furnishing the graft tries the other walls
  // and reports; a named side ("on the east side", "beside the bar")
  // stays where asked
  const pinned = !!named || /\b(front|street|entrance|south|left|west|right|east|north|back|rear)\b/.test(at ?? '');
  const sides: WallSide[] = pinned ? [side] : [side, ...(['north', 'south', 'east', 'west'] as WallSide[]).filter((s) => s !== side)];
  for (const s of sides) {
    const err = tryAnnexSide(spec, s, along, type, label);
    if (!err) return null;
    if (pinned) return err;
  }
  return `no wall gives the ${label} a clear door corridor — it wasn't grafted`;
}

/** one graft attempt on a wall — commits door + room + furnishing,
    rolls the whole thing back when the door corridor can't clear */
function tryAnnexSide(spec: SpaceSpec, side: WallSide, along: number, type: string, label: string): string | null {
  const sh = spec.shell!;
  const W = sh.widthM, D = sh.depthM;
  const span = side === 'north' || side === 'south' ? W : D;
  const [aw0, ad0] = roomFootprint(type);
  const aw = Math.min(aw0, span - 1.0);
  if (aw < 1.6) return `the ${side} wall is too short for a ${label} annex`;
  const cx = +Math.min(Math.max(along, -span / 2 + aw / 2 + 0.35), span / 2 - aw / 2 - 0.35).toFixed(2);
  const rect = side === 'north' ? { x0: cx - aw / 2, z0: -D / 2 - ad0, x1: cx + aw / 2, z1: -D / 2 }
    : side === 'south' ? { x0: cx - aw / 2, z0: D / 2, x1: cx + aw / 2, z1: D / 2 + ad0 }
    : side === 'east' ? { x0: W / 2, z0: cx - aw / 2, x1: W / 2 + ad0, z1: cx + aw / 2 }
    : { x0: -W / 2 - ad0, z0: cx - aw / 2, x1: -W / 2, z1: cx + aw / 2 };
  // a door through the shared shell span — the corridor into the
  // interior keeps its 0.9 m honesty via the usual asserts
  const s0 = (side === 'north' || side === 'south' ? rect.x0 + W / 2 : rect.z0 + D / 2);
  const s1 = (side === 'north' || side === 'south' ? rect.x1 + W / 2 : rect.z1 + D / 2);
  // prefer the door whose interior corridor clears furnishing — the
  // 0.9 m walkway into the main room keeps its honesty from day one
  const corrBlocked = (cm: number) => {
    const corr = openingCorridor({ id: 'probe', kind: 'door', wall: side, centerM: cm, widthM: 0.92, heightM: 2.1, sillM: 0 }, W, D);
    return spec.furnishing.some((p) => {
      const fc = FURNISH[p.concept];
      if (!fc || fc.surface || fc.hanging || fc.onWall) return false;
      const [l, wd] = placementFootprint(p);
      return overlap(boxOf(p.transform.position[0], p.transform.position[2], l, wd, p.transform.yaw), corr);
    });
  };
  const clearCenter = (): number | null => {
    let fallback: number | null = null;
    for (const c of [(s0 + s1) / 2, s0 + 0.7, s1 - 0.7, s0 + aw * 0.3, s1 - aw * 0.3]) {
      const cm = placeCenter(sh.openings, side, c, 0.92, span);
      if (cm == null) continue;
      if (!corrBlocked(cm)) return cm;
      fallback ??= cm;
    }
    return fallback;
  };
  const centerM = clearCenter();
  if (centerM == null) return `no gap on the ${side} wall for the ${label}'s door`;

  // snapshot everything the attempt touches — a blocked corridor
  // rolls the whole graft back before the next side is tried
  const keep = {
    openings: sh.openings.length, rooms: spec.program.rooms.length, furn: spec.furnishing.length,
    notes: spec.buildNotes.length, scope: spec.scope,
    rects: spec.program.rooms.map((r) => r.rect),
    pos: spec.furnishing.map((p) => [p.transform.position[0], p.transform.position[2], p.transform.yaw] as [number, number, number]),
  };
  const door: SpaceOpening = { id: `op-annex-${spec.program.rooms.length}`, kind: 'door', wall: side, centerM, widthM: 0.92, heightM: 2.1, sillM: 0 };
  sh.openings.push(door);
  // the annex is the first rect'd room on a single-room plan — the
  // footprint check switches to room rects, so the main room gets
  // its shell-spanning rect stamped first
  for (const r of spec.program.rooms)
    if (!r.rect && !r.annex && (r.level ?? 0) === 0)
      r.rect = { x0: -W / 2, z0: -D / 2, x1: W / 2, z1: D / 2 };
  const key = `annex-${spec.program.rooms.filter((r) => r.annex).length + 1}`;
  const annexRoom: SpaceRoom = {
    id: key, type, label, targetAreaM2: +(aw * ad0).toFixed(1),
    ceilingHeightM: ROOM_DEFS[type].ceiling, level: 0, rect, annex: true, annexSide: side,
  };
  spec.program.rooms.push(annexRoom);
  // furnish the annex through the same room solver — the door lands
  // on the wall facing the shell, a window on the wall facing out
  const facing: WallSide = side === 'north' ? 'south' : side === 'south' ? 'north' : side === 'east' ? 'west' : 'east';
  const outward: WallSide = side;
  // the annex's own wall coordinate — the shared span measured from
  // the annex rect's near edge
  const localDoor = centerM - s0;
  const sub = validateSpace({
    scope: 'room', label: `annex:${key}:${label}`, kind: spec.draft?.kind ?? 'place',
    roomType: type, roomLabel: label,
    vibe: spec.draft?.vibe ?? [], vibeWeight: spec.draft?.vibeWeight, materials: spec.draft?.materials,
    // the solve keeps furnishing boxes inside its footprint — size it
    // a wall's margin in from the annex envelope so nothing reaches
    // through the shared wall or out past the outer one
    sizeM: [+(aw - 0.3).toFixed(2), +(ad0 - 0.3).toFixed(2)], noAutoOpenings: true, bias: spec.draft?.bias,
    wants: [],
    edits: [
      { kind: 'add-opening', opening: 'door', wall: facing, centerM: +localDoor.toFixed(2), widthM: 0.92 },
      { kind: 'add-opening', opening: 'window', wall: outward, centerM: +((aw / 2).toFixed(2)), widthM: 1.2 },
    ],
  }, spec.seed ^ hashString(`annex:${key}:${label}`));
  annexRoom.openings = sub.shell?.openings;
  const rx = (rect.x0 + rect.x1) / 2, rz = (rect.z0 + rect.z1) / 2;
  const annexBoxes: { id: string; b: Box }[] = [];
  const annexBox = (p: SpacePlacement) => {
    const [l, wd] = placementFootprint(p);
    return boxOf(p.transform.position[0], p.transform.position[2], l, wd, p.transform.yaw);
  };
  // furnishing keeps the shared wall's thickness off its footprint —
  // a piece flush to the shared face reaches into the main room:
  // an annex east of the shell shares its WEST edge (rect.x0), etc.
  const sh2 = { x0: rect.x0 + (side === 'east' ? 0.2 : 0.03), x1: rect.x1 - (side === 'west' ? 0.2 : 0.03), z0: rect.z0 + (side === 'south' ? 0.2 : 0.03), z1: rect.z1 - (side === 'north' ? 0.2 : 0.03) };
  const insideAnnex = (b: Box) => b.x - b.hx >= sh2.x0 && b.x + b.hx <= sh2.x1 && b.z - b.hz >= sh2.z0 && b.z + b.hz <= sh2.z1;
  for (const p of sub.furnishing) {
    const placed = {
      ...p, roomId: key,
      transform: { ...p.transform, position: [+(p.transform.position[0] + rx).toFixed(2), p.transform.position[1], +(p.transform.position[2] + rz).toFixed(2)] as [number, number, number] },
    };
    // cluster placements can edge past the envelope — slide the piece
    // back inside its own walls; if nothing clears it drops honestly
    const fc = FURNISH[p.concept];
    if (fc && !fc.surface && !fc.hanging && !insideAnnex(annexBox(placed))) {
      let fit = false;
      for (let step = 0.15; step <= 1.5 && !fit; step += 0.15) {
        for (const [nx, nz] of [[placed.transform.position[0] - step * Math.sign(placed.transform.position[0] - rx || 1), placed.transform.position[2]], [placed.transform.position[0], placed.transform.position[2] - step * Math.sign(placed.transform.position[2] - rz || 1)]] as [number, number][]) {
          const nb = boxOf(nx, nz, ...placementFootprint(placed), placed.transform.yaw);
          if (insideAnnex(nb) && !annexBoxes.some((o) => overlap(nb, o.b, 0.06))) {
            placed.transform.position[0] = +nx.toFixed(2); placed.transform.position[2] = +nz.toFixed(2);
            fit = true; break;
          }
        }
      }
      if (!fit) { spec.buildNotes.push(`the ${label}'s ${p.concept.replace(/-/g, ' ')} found no room inside its walls`); continue; }
    }
    annexBoxes.push({ id: placed.id, b: annexBox(placed) });
    spec.furnishing.push(placed);
  }
  const nudged = nudgeClear(spec, openingCorridor(door, W, D),
    (spec.shell!.openings ?? []).filter((o) => o.kind === 'door' && o !== door).map((o) => openingCorridor(o, W, D)));
  // a piece the nudge couldn't move off the corridor is a real
  // blockage — undo the attempt and let the caller try the next wall
  if (corrBlocked(centerM)) {
    sh.openings.length = keep.openings;
    spec.program.rooms.length = keep.rooms;
    spec.program.rooms.forEach((r, i) => { r.rect = keep.rects[i]; });
    spec.furnishing.length = keep.furn;
    spec.buildNotes.length = keep.notes;
    spec.scope = keep.scope;
    spec.furnishing.forEach((p, i) => { [p.transform.position[0], p.transform.position[2], p.transform.yaw] = keep.pos[i]; });
    return `the ${side} wall's door corridor stays blocked — furnishing can't clear it`;
  }
  if (nudged) spec.buildNotes.push(`${nudged} furnishing item${nudged > 1 ? 's' : ''} shifted clear of the ${label}'s door`);
  spec.scope = 'building';
  return null;
}

/** recorded structure edits replay at the tail of every validation —
    the SAME graft code path an apply-time edit takes (contract 1) */
function applyStructureEdits(spec: SpaceSpec, edits: SpaceEdit[] | undefined): SpaceSpec {
  for (const e of edits ?? []) {
    if (e.kind === 'add-level') {
      const err = graftLevel(spec);
      spec.buildNotes.push(err ? `a second floor — ${err}` : 'a second level landed — slab, stair, and an open upper floor');
    } else if (e.kind === 'build-at') {
      const err = graftAnnex(spec, e.roomType, e.label, e.at);
      spec.buildNotes.push(err ? `put a ${e.label}${e.at ? ` on ${e.at}` : ''} — ${err}` : `the ${e.label} annex stands off the ${spec.program.rooms.find((r) => r.annex)?.annexSide ?? 'back'} side — furnished through the same solver`);
    }
  }
  return spec;
}

const shade = (hex: string, f: number): string =>
  '#' + [1, 3, 5].map((i) => Math.round(Math.min(255, Math.max(0, parseInt(hex.slice(i, i + 2), 16) * f))).toString(16).padStart(2, '0')).join('');

// color words a stated surface can name — tuned to sit inside the
// Someday palette (deep, matte, mineral), not pure primaries
const SURFACE_COLORS: [RegExp, string][] = [
  [/\bcharcoal\b/, '#2d2d30'], [/\bblack\b/, '#1a1a1d'],
  [/\bivory\b/, '#efe8d6'], [/\bcream\b/, '#e6dcc6'], [/\bwhite\b/, '#f2efe8'],
  [/\bdeep red\b/, '#7c231e'], [/\bcrimson\b/, '#7c231e'], [/\bburgundy\b/, '#571f2c'],
  [/\boxblood\b/, '#461a1c'], [/\bred\b/, '#8a2a22'],
  [/\bnavy\b/, '#1e2a44'], [/\bteal\b/, '#2a5854'], [/\bblue\b/, '#33507a'],
  [/\bsage\b/, '#87967e'], [/\bgreen\b/, '#3c5a40'],
  [/\borange\b/, '#bd6530'], [/\byellow\b/, '#d4ba6e'], [/\bpink\b/, '#d0a0a0'],
  [/\bpurple\b/, '#53385a'], [/\bbrown\b/, '#64452e'], [/\bgre[yi]\b/, '#8b8b89'],
  [/\bsilver\b/, '#b3b7bb'], [/\bgold\b/, '#a9863f'], [/\bcopper\b/, '#a4684a'], [/\bbronze\b/, '#7c5a35'],
];

/** a stated shell surface ("black", "deep red", "dark walnut") → a
    resolvable material. Material-library ids win — "walnut walls" is
    the walnut entry, tinted by the stated modifier ("dark walnut").
    Color phrases map to tuned hexes; unresolvable words return null
    and the spec notes the vibe pick stands (stated, never faked). */
export function statedSurface(word: string): { color: string; roughness: number; clearcoat?: number; texture?: SpaceMaterial['texture']; materialId?: string } | null {
  const w = word.toLowerCase().replace(/\s+/g, ' ').trim();
  if (!w) return null;
  const mid = MATERIAL_ALIAS.find(([re]) => re.test(w))?.[1]
    ?? MATERIAL_ALIAS.find(([re]) => new RegExp(re.source.replace(/^\^|\$$/g, '')).test(w))?.[1];
  const m = mid && MATERIAL_LIBRARY[mid];
  if (m) {
    const color = /\b(?:dark|deep|charred|blackened)\b/.test(w) ? shade(m.color, 0.7)
      : /\b(?:light|pale|bleached)\b/.test(w) ? shade(m.color, 1.22) : m.color;
    return { materialId: mid, color, roughness: m.roughness, clearcoat: m.clearcoat, texture: m.texture };
  }
  const hit = SURFACE_COLORS.find(([re]) => re.test(w));
  if (!hit) return null;
  let color = hit[1];
  if (/\b(?:dark|charred)\b/.test(w)) color = shade(color, 0.72);
  else if (/\b(?:light|pale)\b/.test(w)) color = shade(color, 1.18);
  return { color, roughness: /\b(?:glossy|polished)\b/.test(w) ? 0.3 : /\bmatte\b/.test(w) ? 0.92 : 0.78 };
}

// ══ THE RULES INTERPRETER ════════════════════════════════════
// A space ask → a SpaceDraft, or null (not a space ask). The caller
// passes the WHOLE normalized utterance: clauses like "with an
// island" are captured as wants, not separate parses.
export function spaceDraftFromText(text: string, opts: { hasSubject: boolean }): SpaceDraft | null {
  // matching runs on an accent-folded copy; the label keeps the user's
  // own text (café stays café)
  const raw = text.toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ').trim();
  const t = raw.replace(/[éèêë]/g, 'e').replace(/[àâä]/g, 'a').replace(/[ôö]/g, 'o').replace(/[ûü]/g, 'u');
  // a business-model ask is a ledger, not a room — "café business
  // model" must never reach the room lexicon (Phase 7)
  if (/\bbusiness\s+(?:model|plan|case)\b|\bunit[\s-]economics\b|\b(?:financial|revenue|pricing)\s+model\b|\bpricing\s+(?:structure|tiers?)\b/.test(t)) return null;
  // questions and commands are not space asks — "what does the
  // kitchen cost" is a query about an existing subject, not a build
  if (/^(?:what|how|why|where|when|which|who|is|are|was|were|do|does|did|can|could|would|should|will|run|undo|redo|save|compare|turn|move|zoom|add|put|take|give|remove|delete|list|explain|tell|stop|help|keep|play|pause|rotate|spin|attach|detach|measure|weigh|repeat|go |start)\b/.test(t)) return null;
  // existential openings introduce an entity, not a room — "there's a
  // marble bar" adds a bar; "imagine a bar" builds one
  if (/^there'?s?\b|^there (?:is|are|was|were)\b/.test(t)) return null;
  // with a subject already imagined, a space ask needs an explicit
  // re-imagine verb — "add a bathroom" is an object, not a respec
  if (opts.hasSubject && !CREATION_VERB.test(t)) return null;

  // "like a ski lodge at midnight" / "a little speakeasy" frame the
  // noun as a vibe — strip the framed span before the noun scan and
  // feed its words to the DNA instead
  const likeSpan = t.match(/\blike a\s+([a-z' -]+?)(?:\s+(?:at|in|on|with|for)\b|$)/) ?? t.match(/\ba little\s+(?:bit of\s+)?([a-z' -]+?)(?:\s+(?:at|in|on|with|for)\b|$)/);
  const scanT = likeSpan ? t.replace(likeSpan[0], ' ') : t;
  // adjectives welded to building nouns ('boutique hotel') describe
  // the building, not a shop — drop them before scanning extras
  const clean = scanT.replace(/\b(boutique|luxury|grand|historic|old|new|small|little)\s+(hotel|inn|lodge|motel|building)\b/g, '$2');

  // ── the noun scan — the EARLIEST room noun in the text wins
  // ("a small restaurant with an open kitchen" is a restaurant that
  // happens to contain a kitchen zone, not a kitchen in a restaurant)
  let roomType: string | undefined;
  let roomWord = '';
  let roomIdx = Infinity;
  for (const [re, type] of ROOM_LEX) {
    const m = clean.match(re);
    if (m && (m.index ?? Infinity) < roomIdx) { roomType = type; roomWord = m[0]; roomIdx = m.index ?? Infinity; }
  }
  const buildingHit = clean.match(BUILDING_WORD)?.[0];
  const worldHit = clean.match(WORLD_WORD)?.[0];
  const lodgeHit = clean.match(LODGE_WORD)?.[0];

  const wantWords = [...new Set(WANT_CONCEPT.filter(([re]) => re.test(t)).map(([, c]) => c))];
  const secondary = [...new Set([...t.matchAll(SECONDARY_SPACE)].map((m) => `${m[1] ? m[1] + ' ' : ''}${m[2]}`))];
  const multi = clean.match(MULTI_SIGNAL)?.[0];

  // extra named rooms: other room-lex hits beyond the first — kept
  // as the matched words so zone-ability checks read real nouns
  const extraRooms: string[] = [];
  if (roomType) {
    const rest = clean.replace(roomWord, ' ').replace(new RegExp(BUILDING_WORD.source, 'g'), ' ');
    for (const [re, type] of ROOM_LEX) {
      const m = rest.match(re);
      // same-type second mentions ('spa' + 'treatment room') are one
      // room; a bare 'room' noun after a typed room is still that room
      if (m && type !== roomType && m[0] !== 'room' && !extraRooms.includes(m[0])) extraRooms.push(m[0]);
    }
  }
  const zoneableOnly = extraRooms.length > 0 && extraRooms.every((r) => ZONEABLE.test(r));

  // ── scope decision ──
  let scope: SpaceScope | null = null;
  let needsInput: string | undefined;
  let question: string | undefined;

  const multiRoom = !!multi || (extraRooms.length > 0 && !zoneableOnly);
  // a building noun inside a room phrase ('hotel lobby', 'home
  // office', 'hotel room') is a room ask, not a building ask
  const roomNounOnly = roomType && (!buildingHit || roomWord.includes(buildingHit));

  if (worldHit) {
    scope = 'world';
    needsInput = `world generation is S6 — a ${worldHit} is beyond the single-room builder`;
    question = `I can't build a ${worldHit} yet — want me to build a room inside it instead?`;
  } else if (
    multiRoom || (buildingHit && !roomNounOnly) || (lodgeHit && extraRooms.length > 1)
    || secondary.length > 0                       // S4 — patio/loft/deck attachments are a program
    || (buildingHit && extraRooms.length > 1)     // S4 — 'a hotel lobby with a bar and a library'
    || (/\bopen[- ]?kitchen\b/.test(t) && extraRooms.some((r) => /kitchen/.test(r)))  // S4 — an open kitchen is a real room + a wide pass
  ) {
    // S4 — a program graph + the floor-plan solver build it for real
    scope = 'building';
  } else if (lodgeHit) {
    scope = 'room';
    roomType = 'cabin';
    roomWord = lodgeHit;
  } else if (roomType) {
    scope = 'room';
  } else {
    // vibe-only — "Moody, warm, expensive." Every content word is a
    // vibe word or filler, and nothing else claims the clause.
    const meat = t
      .replace(likeSpan?.[0] ?? '', ' ')
      .replace(/[^a-z0-9' -]+/g, ' ')
      .replace(new RegExp(VIBE_WORD.source, 'g'), ' ')
      .replace(/\b(like a|a little|a bit|a|an|the|some|but|with|and|of|at|in|on|for|very|really|quite|little|someplace|somewhere)\b/g, ' ')
      .replace(/\bto\s+\w+\b/g, ' ')
      .replace(/\d{4}s?/g, ' ')
      .trim();
    if (!meat && t.length > 0 && t.length < 90 && !opts.hasSubject) {
      scope = 'room';
      roomType = 'room';
    }
  }
  if (!scope) return null;

  // capacity / dimensions / ceiling / facing
  const cap = t.match(/\b(?:for|seats?|seat(?:ing for)?)\s*(\d+)\s*(?:people|persons|guests|diners|patrons|seats?)?\b|\b(\d+)\s*people\b/);
  const capacity = cap ? parseInt(cap[1] ?? cap[2], 10) : undefined;
  const sizeM = t.match(/\b(\d+(?:\.\d+)?)\s*(?:m|meter|metre)s?\s*(?:by|x|×)\s*(\d+(?:\.\d+)?)\s*(?:m|meter|metre)s?\b/);
  const ceilM = t.match(/\b(\d+(?:\.\d+)?)\s*(?:m|meter|metre)s?\s*(?:ceilings?|tall|high)\b/);
  const facing = t.match(/\bfacing\s+(north|south|east|west)\b/)?.[1] as SpaceDraft['facing'];
  // S4 — counted rooms: "two-bedroom" counts bedrooms, "ten rooms"
  // counts generic rooms, "three connected rooms" repeats the primary
  const NUMWORD: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
  const countOf = (w: string | undefined): number | undefined => w ? (NUMWORD[w] ?? (/^\d+$/.test(w) ? parseInt(w, 10) : undefined)) : undefined;
  const counts: SpaceDraft['counts'] = {};
  const bedCt = t.match(/\b(two|three|four|five|six|seven|eight|nine|ten|\d+)[ -]?bedroom/);
  if (bedCt) counts.bedroom = countOf(bedCt[1]);
  const roomCt = t.match(/\b(two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\d+)\s+((?:connected|adjoining|linked)\s+)?rooms?\b/);
  // "ten rooms" counts generic rooms; "three connected rooms" repeats
  // the primary type chained (a gallery of three rooms, not 3 kinds)
  if (roomCt) counts[roomCt[2] ? 'primary' : 'room'] = countOf(roomCt[1]);
  const site = t.match(/\bon a\s+(cliff|ridge|hill(?:side)?|beach|lakefront|riverfront|bluff|ledge|mountaintop|summit)\b/)?.[1];

  // vibe + time + era — the like-framed noun contributes as a vibe;
  // 'a little X' lands at 0.35 weight so it seasons, not dominates (S2)
  const vibe = [...new Set([...t.matchAll(VIBE_WORD)].map((m) => m[1]))];
  let vibeWeight: Record<string, number> | undefined;
  if (likeSpan) {
    const little = /\ba little\b/.test(likeSpan[0]);
    for (const w of likeSpan[1].split(/\s+/)) if (new RegExp(VIBE_WORD.source).test(w)) {
      if (!vibe.includes(w)) vibe.push(w);
      if (little) (vibeWeight ??= {})[w] = 0.35;
    }
  }
  // reference extraction — material words in the ask override vibe
  // defaults ("oak", "marble", "brutalist" already rides the vibe table)
  const materials = [...new Set([...t.matchAll(MATERIAL_WORD)].map((m) => MATERIAL_ALIAS.find(([re]) => re.test(m[1]))?.[1]).filter((x): x is string => !!x))];
  // stated shell surfaces + inspiration — "black floors and deep red
  // walls" keeps its exact words; "inspired by X" is provenance, its
  // words already feed the vibe blend where the library knows them
  const surfaces = surfacesFromText(t);
  const inspiredBy = raw.match(/\binspired\s+by\s+([^,.;]+)/)?.[1]?.trim();
  const eraM = t.match(/\b(19\d0s|19\d{2}s|medieval|victorian|edwardian|fifties|sixties|seventies|eighties|nineties|retro|mid-?century)\b/);
  if (eraM) vibe.push(eraM[1]);
  const timeOfDay: Environment['timeOfDay'] =
    /morning light|morning\b/.test(t) ? 'morning' :
    /midnight\b/.test(t) ? 'night' :
    /golden hour\b/.test(t) ? 'golden-hour' :
    /sunrise|dawn\b/.test(t) ? 'dawn' :
    /night|evening\b/.test(t) ? 'night' : undefined;

  // "a city in 2100" — the tail year is an era, not part of the name
  const eraTail = raw.match(/\s+in\s+((?:19|20|21)\d{2})\s*$/);
  const era = eraTail?.[1] ?? eraM?.[1];
  const label = raw
    .replace(CREATION_VERB, '')
    .replace(/^\s+/, '')
    .replace(/^i'?ve been (?:thinking about|dreaming of|imagining)\s+/, '')
    .replace(/^like a\s+/, '')
    .replace(/^(?:to\s+)?(?:open|start|launch|found|run|build|create|design|imagine|make)\s+/, '')
    .replace(/\s+in\s+(?:19|20|21)\d{2}\s*$/, '')
    .replace(/\s+inspired\s+by\s+.+$/, '')
    .replace(/\s+(?:with|for|facing)\s+.+$/, '')
    .replace(/\s+(?:in|at|on|near|by|under|above|beneath)\s+(?:the\s+)?[a-z][a-z .'-]+$/, '')
    .replace(/^(?:a|an|the|some|my|our)\s+/, '')
    .replace(/[.,;:!?\s]+$/, '')
    .trim() || raw;
  const kind: SubjectKind =
    scope === 'world' ? 'scene'
    : /^(bar|serve|retail|office|lobby)$/.test(roomType ?? '') ? 'business'
    : 'place';

  return {
    scope, label, kind,
    roomType: roomType ?? 'room',
    roomLabel: roomWord || undefined,
    capacity,
    sizeM: sizeM ? [parseFloat(sizeM[1]), parseFloat(sizeM[2])] : undefined,
    ceilingM: ceilM ? parseFloat(ceilM[1]) : undefined,
    facing,
    vibe: [...new Set(vibe)],
    vibeWeight,
    materials: materials.length ? materials : undefined,
    surfaces,
    inspiredBy,
    wants: wantWords,
    secondary: secondary.length ? secondary : undefined,
    extraRooms: extraRooms.length ? extraRooms : undefined,
    openKitchen: /\bopen[- ]?kitchen\b/.test(t) || undefined,
    counts: Object.keys(counts).length ? counts : undefined,
    building: buildingHit ?? lodgeHit,
    site,
    timeOfDay,
    era,
    needsInput,
    question,
  };
}

// ══ MATERIAL LIBRARY — S2 §6 ═════════════════════════════════
// Tagged PBR entries: warmth / formality / era / cost tier / roles, so
// Design DNA can SELECT them instead of receiving a fixed wall/floor
// pick. All procedural (no downloaded textures — see
// docs/assets/LICENSES.md); `texture` names the shader grain.
export type MatRole = 'floor' | 'wall' | 'ceiling' | 'counter' | 'soft' | 'fixture' | 'glass';
export interface SpaceMaterial {
  id: string;
  color: string;
  roughness: number;
  metalness?: number;
  texture?: 'marble' | 'wood' | 'plaster' | 'brushed' | 'leather' | 'fabric' | 'grain';
  clearcoat?: number;
  transmission?: number;
  opacity?: number;
  warmth: number;                     // 0 cool … 1 warm
  formality: number;                  // 0 casual … 1 ceremonial
  era: number;                        // 0 historical … 1 contemporary
  cost: 1 | 2 | 3;                    // budget tier
  roles: MatRole[];
}
const M = (id: string, color: string, roughness: number, tags: Pick<SpaceMaterial, 'warmth' | 'formality' | 'era' | 'cost' | 'roles'>, extra?: Partial<SpaceMaterial>): SpaceMaterial =>
  ({ id, color, roughness, ...tags, ...extra });

export const MATERIAL_LIBRARY: Record<string, SpaceMaterial> = Object.fromEntries([
  // woods
  M('white-oak', '#c9b394', 0.55, { warmth: 0.55, formality: 0.4, era: 0.85, cost: 2, roles: ['floor', 'counter'], }, { texture: 'wood' }),
  M('oak', '#a9805a', 0.6, { warmth: 0.65, formality: 0.4, era: 0.5, cost: 2, roles: ['floor', 'counter'] }, { texture: 'wood' }),
  M('walnut', '#6b4a33', 0.55, { warmth: 0.75, formality: 0.6, era: 0.45, cost: 3, roles: ['floor', 'counter'] }, { texture: 'wood' }),
  M('dark-walnut', '#4a3222', 0.5, { warmth: 0.8, formality: 0.7, era: 0.3, cost: 3, roles: ['floor', 'counter', 'wall'] }, { texture: 'wood' }),
  M('teak', '#8a6238', 0.5, { warmth: 0.7, formality: 0.55, era: 0.4, cost: 3, roles: ['floor', 'counter'] }, { texture: 'wood' }),
  M('pine', '#d4b98a', 0.65, { warmth: 0.6, formality: 0.25, era: 0.4, cost: 1, roles: ['floor', 'wall'] }, { texture: 'wood' }),
  M('cedar', '#a8744a', 0.6, { warmth: 0.7, formality: 0.4, era: 0.4, cost: 2, roles: ['wall', 'floor', 'counter'] }, { texture: 'wood' }),
  M('bamboo', '#c9b078', 0.55, { warmth: 0.55, formality: 0.3, era: 0.8, cost: 1, roles: ['floor', 'wall', 'counter'] }, { texture: 'wood' }),
  M('reclaimed-wood', '#7a5a3c', 0.75, { warmth: 0.75, formality: 0.3, era: 0.3, cost: 2, roles: ['floor', 'wall', 'counter'] }, { texture: 'wood' }),
  // stones
  M('marble', '#e4e0d7', 0.3, { warmth: 0.35, formality: 0.9, era: 0.5, cost: 3, roles: ['floor', 'wall', 'counter'] }, { texture: 'marble' }),
  M('travertine', '#d9cfba', 0.5, { warmth: 0.55, formality: 0.6, era: 0.4, cost: 3, roles: ['floor', 'wall', 'counter'] }, { texture: 'marble' }),
  M('slate', '#4a4f52', 0.7, { warmth: 0.3, formality: 0.5, era: 0.5, cost: 2, roles: ['floor', 'wall'] }),
  M('granite', '#5a5a58', 0.45, { warmth: 0.35, formality: 0.6, era: 0.5, cost: 2, roles: ['counter', 'floor'] }),
  M('terrazzo', '#d5d0c6', 0.4, { warmth: 0.5, formality: 0.5, era: 0.6, cost: 2, roles: ['floor', 'counter'] }, { texture: 'grain' }),
  M('limestone', '#d6d0c0', 0.65, { warmth: 0.5, formality: 0.5, era: 0.3, cost: 2, roles: ['wall', 'floor'] }),
  M('stone', '#8a8578', 0.8, { warmth: 0.45, formality: 0.4, era: 0.2, cost: 2, roles: ['wall', 'floor'] }),
  // concretes
  M('polished-concrete', '#a8a6a0', 0.35, { warmth: 0.3, formality: 0.4, era: 0.9, cost: 1, roles: ['floor'] }),
  M('raw-concrete', '#8f8d88', 0.85, { warmth: 0.3, formality: 0.3, era: 0.7, cost: 1, roles: ['floor', 'wall'] }),
  M('board-formed-concrete', '#94928c', 0.9, { warmth: 0.3, formality: 0.35, era: 0.7, cost: 1, roles: ['wall', 'floor'] }, { texture: 'grain' }),
  // masonry / plasters / tile
  M('brick', '#8a4f3a', 0.85, { warmth: 0.65, formality: 0.3, era: 0.25, cost: 1, roles: ['wall'] }),
  M('plaster', '#d8cfbf', 0.8, { warmth: 0.5, formality: 0.35, era: 0.4, cost: 1, roles: ['wall', 'ceiling'] }, { texture: 'plaster' }),
  M('lime-plaster', '#ded6c4', 0.75, { warmth: 0.55, formality: 0.4, era: 0.3, cost: 2, roles: ['wall', 'ceiling'] }, { texture: 'plaster' }),
  M('stucco', '#d9d2c2', 0.85, { warmth: 0.55, formality: 0.3, era: 0.4, cost: 1, roles: ['wall'] }),
  M('terracotta', '#b06a42', 0.8, { warmth: 0.8, formality: 0.3, era: 0.3, cost: 1, roles: ['floor'] }),
  M('zellige', '#4a7a78', 0.3, { warmth: 0.45, formality: 0.6, era: 0.3, cost: 3, roles: ['wall', 'counter'] }, { clearcoat: 0.4 }),
  M('ceramic', '#dedad2', 0.35, { warmth: 0.45, formality: 0.4, era: 0.6, cost: 1, roles: ['wall', 'floor'] }, { clearcoat: 0.3 }),
  M('porcelain', '#e8e6e0', 0.25, { warmth: 0.4, formality: 0.5, era: 0.7, cost: 2, roles: ['floor', 'wall', 'counter'] }, { clearcoat: 0.35 }),
  // soft goods
  M('linen', '#e0d8c8', 0.9, { warmth: 0.5, formality: 0.35, era: 0.5, cost: 1, roles: ['soft'] }, { texture: 'fabric' }),
  M('wool', '#b0a898', 0.95, { warmth: 0.6, formality: 0.4, era: 0.4, cost: 2, roles: ['soft', 'floor'] }, { texture: 'fabric' }),
  M('velvet', '#5a4a5a', 0.85, { warmth: 0.6, formality: 0.75, era: 0.3, cost: 3, roles: ['soft'] }, { texture: 'fabric' }),
  M('boucle', '#ddd6c8', 0.95, { warmth: 0.55, formality: 0.5, era: 0.6, cost: 2, roles: ['soft'] }, { texture: 'fabric' }),
  M('canvas', '#c9c2b0', 0.9, { warmth: 0.45, formality: 0.2, era: 0.5, cost: 1, roles: ['soft'] }, { texture: 'fabric' }),
  M('leather', '#6a4a30', 0.65, { warmth: 0.7, formality: 0.55, era: 0.4, cost: 3, roles: ['soft', 'counter'] }, { texture: 'leather' }),
  M('suede', '#9a7a58', 0.8, { warmth: 0.65, formality: 0.5, era: 0.4, cost: 2, roles: ['soft'] }, { texture: 'leather' }),
  M('rattan', '#b09468', 0.8, { warmth: 0.6, formality: 0.3, era: 0.5, cost: 1, roles: ['soft'] }, { texture: 'fabric' }),
  // metals
  M('brass', '#c9a15a', 0.35, { warmth: 0.7, formality: 0.7, era: 0.35, cost: 3, roles: ['fixture', 'counter'] }, { metalness: 0.85 }),
  M('brushed-brass', '#b8935a', 0.45, { warmth: 0.7, formality: 0.65, era: 0.6, cost: 3, roles: ['fixture'] }, { metalness: 0.85, texture: 'brushed' }),
  M('copper', '#b8735a', 0.4, { warmth: 0.75, formality: 0.55, era: 0.4, cost: 3, roles: ['fixture'] }, { metalness: 0.9 }),
  M('blackened-steel', '#3a3a38', 0.55, { warmth: 0.35, formality: 0.4, era: 0.75, cost: 2, roles: ['fixture', 'counter'] }, { metalness: 0.7 }),
  M('chrome', '#c9ccd1', 0.15, { warmth: 0.2, formality: 0.5, era: 0.8, cost: 2, roles: ['fixture'] }, { metalness: 0.95 }),
  M('iron', '#4a4844', 0.7, { warmth: 0.4, formality: 0.3, era: 0.3, cost: 1, roles: ['fixture'] }, { metalness: 0.6 }),
  // glass + organic
  M('clear-glass', '#e8ecec', 0.06, { warmth: 0.4, formality: 0.5, era: 0.8, cost: 2, roles: ['glass'] }, { transmission: 0.85, opacity: 0.4 }),
  M('frosted-glass', '#e0e6e4', 0.35, { warmth: 0.4, formality: 0.45, era: 0.7, cost: 2, roles: ['glass'] }, { transmission: 0.6, opacity: 0.6 }),
  M('smoked-glass', '#5a5a58', 0.15, { warmth: 0.4, formality: 0.6, era: 0.6, cost: 3, roles: ['glass'] }, { transmission: 0.5, opacity: 0.7 }),
  M('paper', '#efe8d8', 0.9, { warmth: 0.5, formality: 0.4, era: 0.3, cost: 1, roles: ['wall'] }, { texture: 'fabric' }),
  M('tatami-rush', '#b9a97e', 0.95, { warmth: 0.6, formality: 0.35, era: 0.2, cost: 1, roles: ['floor'] }, { texture: 'fabric' }),
  M('cork', '#b08a5a', 0.85, { warmth: 0.6, formality: 0.25, era: 0.6, cost: 1, roles: ['floor', 'wall'] }),
  M('stone-pebble', '#7a7568', 0.9, { warmth: 0.45, formality: 0.3, era: 0.4, cost: 1, roles: ['floor'] }),
].map((m) => [m.id, m]));

export function spaceMaterial(id: string | undefined): SpaceMaterial | undefined {
  return id ? MATERIAL_LIBRARY[id] : undefined;
}

/** the resolved shell/furnishing picks — vibe pool + room defaults →
    one material id per role; spaces.ts turns these into MaterialSpecs */
export interface ResolvedMaterials { floor: string; wall: string; counter: string; soft: string; metal: string; glass: string; ceiling: string }
export function resolveMaterialSet(materialSet: string[], roomType: string | undefined, warmth: number, formality: number, swaps?: [string, string][]): ResolvedMaterials {
  const def = ROOM_DEFS[roomType ?? 'room'] ?? ROOM_DEFS.room;
  const pick = (role: MatRole, roomPick: string | undefined, fallback: string) =>
    // materialSet order is precedence: prompt-named ids lead the pool
    materialSet.find((m) => MATERIAL_LIBRARY[m]?.roles.includes(role)) ?? roomPick ?? fallback;
  const r: ResolvedMaterials = {
    floor: pick('floor', def.mats?.floor, warmth > 0.55 ? 'oak' : 'polished-concrete'),
    wall: pick('wall', def.mats?.wall, 'plaster'),
    counter: pick('counter', def.mats?.counter, formality > 0.6 ? 'marble' : 'walnut'),
    soft: pick('soft', undefined, 'linen'),
    metal: pick('fixture', undefined, 'brass'),
    glass: pick('glass', undefined, 'clear-glass'),
    ceiling: 'plaster',
  };
  // S5 — "swap the oak for walnut": each recorded pair rewrites the
  // roles `from` holds, provided `to` can cover them honestly
  const ROLE_OF: Record<keyof ResolvedMaterials, MatRole> =
    { floor: 'floor', wall: 'wall', counter: 'counter', soft: 'soft', metal: 'fixture', glass: 'glass', ceiling: 'ceiling' };
  for (const [from, to] of swaps ?? []) {
    const toDef = MATERIAL_LIBRARY[to];
    if (!toDef) continue;
    for (const k of Object.keys(r) as (keyof ResolvedMaterials)[])
      if (r[k] === from && toDef.roles.includes(ROLE_OF[k])) r[k] = to;
  }
  return r;
}

// ══ VIBE LIBRARY — S2 §5.1 · 40 anchors, fully specified ═════
// A vibe is a set of numbers, not a mood board: every anchor declares
// all eight blend axes plus windows, ceiling, a material pool and an
// accent. Interpolation is a real weighted mix across anchors — never
// nearest-neighbor collapse (§5.2).
export interface VibeAnchor {
  id: string;
  match: RegExp;
  /** warmth · formality · density · ornament · era · textureLevel · colorTempK · contrast */
  axes: [number, number, number, number, number, number, number, number];
  windows: SpaceDNA['windows'];
  ceiling: SpaceDNA['ceilingCharacter'];
  materials: string[];              // MATERIAL_LIBRARY ids, precedence order
  accent: string;                   // palette accent hex
}
const V = (id: string, match: RegExp, axes: VibeAnchor['axes'], windows: VibeAnchor['windows'], ceiling: VibeAnchor['ceiling'], materials: string[], accent: string): VibeAnchor =>
  ({ id, match, axes, windows, ceiling, materials, accent });

export const VIBE_ANCHORS: VibeAnchor[] = [
  // hospitality
  V('speakeasy', /speakeasy|noir|midnight|theatrical|candlelit|shadowy/, [0.78, 0.62, 0.68, 0.4, 0.3, 0.55, 2200, 0.8], 'none', 'flat', ['dark-walnut', 'brass', 'leather', 'smoked-glass'], '#7a4a2a'),
  V('luxury-hotel', /luxury|luxurious|expensive|premium|grand|palatial|opulent|hotel|auberge/, [0.65, 0.9, 0.5, 0.6, 0.75, 0.4, 2900, 0.45], 'expansive', 'coffered', ['marble', 'brass', 'velvet', 'walnut'], '#c9a15a'),
  V('art-deco', /art ?deco|deco|gatsby|1920s|twenties/, [0.65, 0.9, 0.55, 0.85, 0.2, 0.35, 2800, 0.6], 'some', 'coffered', ['marble', 'brass', 'velvet', 'smoked-glass'], '#c9a15a'),
  V('tropical', /tropical|tiki|balinese|bali|jungle|island/, [0.7, 0.2, 0.5, 0.4, 0.6, 0.65, 4800, 0.3], 'expansive', 'vaulted', ['bamboo', 'rattan', 'teak', 'linen'], '#3a7a4a'),
  V('moroccan', /moroccan|riad|marrakech|marrakesh/, [0.8, 0.6, 0.6, 0.85, 0.2, 0.7, 2800, 0.5], 'some', 'flat', ['zellige', 'plaster', 'brass', 'wool'], '#3a6b66'),
  V('mediterranean', /mediterranean|tuscan|italian|greek|ibiza/, [0.7, 0.4, 0.35, 0.35, 0.25, 0.6, 4000, 0.3], 'expansive', 'beamed', ['terracotta', 'lime-plaster', 'travertine', 'iron'], '#c97c3f'),
  V('parisian-salon', /parisian|french|salon|haussmann/, [0.6, 0.85, 0.5, 0.75, 0.15, 0.4, 3000, 0.35], 'some', 'coffered', ['marble', 'velvet', 'brass', 'oak'], '#c9a15a'),
  V('kyoto-tea-house', /kyoto|tea house|chashitsu|japanese|zen|wabi ?sabi|onsen/, [0.55, 0.7, 0.12, 0.1, 0.3, 0.35, 3400, 0.3], 'some', 'flat', ['tatami-rush', 'cedar', 'paper', 'bamboo'], '#5a6b4a'),
  V('alpine-lodge', /alpine|ski|chalet|lodge|cabin|hunting|mountain/, [0.85, 0.35, 0.55, 0.35, 0.35, 0.7, 2600, 0.45], 'some', 'beamed', ['reclaimed-wood', 'stone', 'wool', 'iron'], '#8a3b2a'),
  V('wellness', /spa|wellness|therapeutic|hammam|bath/, [0.6, 0.5, 0.2, 0.2, 0.7, 0.4, 3200, 0.25], 'some', 'flat', ['travertine', 'cedar', 'linen', 'slate'], '#7a8a7a'),
  // residential
  V('scandinavian', /scandinavian|nordic|hygge|bright|airy|breezy/, [0.5, 0.3, 0.2, 0.08, 0.85, 0.3, 5600, 0.15], 'expansive', 'flat', ['white-oak', 'linen', 'wool', 'pine'], '#8fa8a0'),
  V('japandi', /japandi/, [0.55, 0.45, 0.15, 0.08, 0.8, 0.3, 3600, 0.25], 'some', 'flat', ['white-oak', 'linen', 'paper', 'bamboo'], '#8a7a5a'),
  V('mid-century', /mid-?century|fifties|1950s|1960s|mad men/, [0.65, 0.4, 0.35, 0.25, 0.4, 0.4, 3200, 0.3], 'expansive', 'flat', ['teak', 'wool', 'leather', 'brass'], '#c97c3f'),
  V('seventies-pit', /1970s|seventies|sixties|retro|conversation pit/, [0.8, 0.25, 0.5, 0.45, 0.35, 0.55, 2700, 0.4], 'some', 'flat', ['walnut', 'leather', 'boucle', 'smoked-glass'], '#b06a28'),
  V('coastal', /coastal|beach|seaside|nautical|shore/, [0.55, 0.3, 0.3, 0.15, 0.7, 0.4, 5200, 0.2], 'expansive', 'flat', ['white-oak', 'linen', 'rattan', 'canvas'], '#3a6b66'),
  V('rustic-farmhouse', /rustic|farmhouse|country|cottage|barn|homestead|earthy/, [0.8, 0.2, 0.5, 0.3, 0.3, 0.7, 2700, 0.3], 'some', 'beamed', ['reclaimed-wood', 'linen', 'iron', 'terracotta'], '#7a5a3a'),
  V('victorian', /victorian|edwardian|gothic|colonial|medieval/, [0.7, 0.85, 0.7, 0.8, 0.1, 0.6, 2500, 0.5], 'some', 'coffered', ['dark-walnut', 'velvet', 'brass', 'marble'], '#6a3a3a'),
  V('desert-modern', /desert|palm springs|southwestern|adobe|santa fe/, [0.75, 0.35, 0.3, 0.2, 0.7, 0.5, 3800, 0.35], 'expansive', 'flat', ['polished-concrete', 'terracotta', 'leather', 'white-oak'], '#c98a5a'),
  V('cozy', /cozy|cosy|snug|intimate|warm|comfortable/, [0.9, 0.25, 0.55, 0.35, 0.45, 0.55, 2400, 0.4], 'some', 'beamed', ['reclaimed-wood', 'wool', 'linen', 'iron'], '#a05a2a'),
  V('serene', /calm|serene|tranquil|peaceful|quiet|still/, [0.55, 0.4, 0.15, 0.1, 0.7, 0.3, 4800, 0.15], 'some', 'flat', ['white-oak', 'linen', 'limestone'], '#8fa8a0'),
  V('bohemian', /bohemian|boho|eclectic|maximalist|lush/, [0.8, 0.15, 0.75, 0.7, 0.5, 0.6, 2800, 0.3], 'some', 'flat', ['rattan', 'velvet', 'terracotta', 'wool'], '#a05a3a'),
  V('vintage', /vintage|antique|old-?fashioned/, [0.7, 0.45, 0.55, 0.45, 0.3, 0.6, 2700, 0.35], 'some', 'flat', ['walnut', 'leather', 'brass', 'wool'], '#8a5a3a'),
  // retail + workplace
  V('industrial', /industrial|warehouse|loft|factory/, [0.45, 0.3, 0.4, 0.1, 0.65, 0.85, 4200, 0.45], 'some', 'flat', ['raw-concrete', 'brick', 'blackened-steel', 'reclaimed-wood'], '#8a8a86'),
  V('bauhaus', /bauhaus|modernist|functionalist/, [0.4, 0.55, 0.3, 0.15, 0.5, 0.3, 4500, 0.3], 'expansive', 'flat', ['chrome', 'polished-concrete', 'leather', 'oak'], '#c97c3f'),
  V('workshop', /workshop|maker|atelier|craft|studio/, [0.55, 0.2, 0.5, 0.15, 0.6, 0.7, 4500, 0.3], 'some', 'flat', ['reclaimed-wood', 'raw-concrete', 'iron', 'cork'], '#8a7a5a'),
  V('contemporary', /modern|contemporary|current/, [0.5, 0.5, 0.3, 0.15, 0.9, 0.3, 4300, 0.3], 'expansive', 'flat', ['polished-concrete', 'white-oak', 'chrome', 'clear-glass'], '#3a5a58'),
  V('minimal', /minimal|minimalist|sparse|pared|essential/, [0.45, 0.4, 0.08, 0.02, 0.85, 0.2, 4500, 0.15], 'some', 'flat', ['polished-concrete', 'white-oak', 'linen'], '#9a9894'),
  V('clinical', /clinical|sterile|laboratory|surgical|hospital/, [0.15, 0.6, 0.15, 0.02, 0.9, 0.15, 6000, 0.15], 'some', 'flat', ['porcelain', 'chrome', 'polished-concrete'], '#c9ccd1'),
  V('futurist', /futurist|cyberpunk|sci-?fi|neon|tomorrow/, [0.2, 0.5, 0.4, 0.3, 0.95, 0.25, 6200, 0.7], 'none', 'flat', ['chrome', 'smoked-glass', 'polished-concrete', 'blackened-steel'], '#4a6a9a'),
  V('academia', /academic|library|scholarly|collegiate|ivy|bookish/, [0.7, 0.65, 0.65, 0.5, 0.25, 0.55, 2700, 0.4], 'some', 'beamed', ['dark-walnut', 'leather', 'brass', 'wool'], '#5a4a2a'),
  // culture + edge
  V('brutalist', /brutalist|brutalism/, [0.3, 0.5, 0.2, 0.05, 0.7, 0.9, 4500, 0.5], 'some', 'flat', ['board-formed-concrete', 'raw-concrete', 'blackened-steel'], '#9a9894'),
  V('gallery', /gallery|museum|exhibition|white cube|showroom/, [0.4, 0.65, 0.1, 0.05, 0.85, 0.2, 5000, 0.3], 'some', 'flat', ['polished-concrete', 'plaster', 'white-oak'], '#9a9894'),
  V('elegant', /elegant|refined|sophisticated|formal|polished/, [0.55, 0.85, 0.35, 0.5, 0.6, 0.35, 3000, 0.35], 'some', 'coffered', ['marble', 'velvet', 'brass', 'oak'], '#c9a15a'),
  V('baroque', /baroque|rococo|gilded|ornate|palace|versailles/, [0.7, 0.95, 0.65, 0.95, 0.05, 0.5, 2600, 0.5], 'some', 'coffered', ['marble', 'brass', 'velvet', 'walnut'], '#c9a15a'),
  V('monastic', /monastic|monastery|cloister|ascetic|abbey/, [0.4, 0.7, 0.1, 0.05, 0.15, 0.7, 4000, 0.4], 'some', 'vaulted', ['limestone', 'oak', 'iron'], '#8a8578'),
  V('noir', /moody|dark|dim|cinematic|brooding/, [0.6, 0.5, 0.4, 0.3, 0.5, 0.5, 2300, 0.85], 'none', 'flat', ['dark-walnut', 'leather', 'brass', 'smoked-glass'], '#4a3a5a'),
  V('subterranean', /cave|grotto|underground|subterranean|bunker|cellar/, [0.45, 0.3, 0.35, 0.15, 0.4, 0.9, 2400, 0.7], 'none', 'vaulted', ['raw-concrete', 'stone', 'iron'], '#5a5a56'),
  V('glasshouse', /glass|pavilion|transparent|conservatory|greenhouse/, [0.5, 0.4, 0.25, 0.1, 0.85, 0.25, 5200, 0.25], 'expansive', 'flat', ['clear-glass', 'blackened-steel', 'polished-concrete'], '#6a8a7a'),
  V('enchanted', /fantasy|elven|enchanted|fairytale|storybook|magical|mystical/, [0.65, 0.4, 0.55, 0.65, 0.3, 0.6, 3000, 0.55], 'some', 'vaulted', ['reclaimed-wood', 'limestone', 'copper', 'wool'], '#5a7a4a'),
  V('soft', /soft|gentle|pastel|tender|delicate/, [0.65, 0.3, 0.25, 0.2, 0.7, 0.35, 4200, 0.1], 'some', 'flat', ['linen', 'white-oak', 'wool'], '#d9a8a0'),
];

// ══ DNA — weighted interpolation across anchors (§5.2) ════════
const rgb = (hex: string): [number, number, number] =>
  [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
const mixHex = (pairs: [string, number][]): string => {
  const t = pairs.reduce((s, [, w]) => s + w, 0) || 1;
  const c = pairs.reduce((a, [h, w]) => { const [r, g, b] = rgb(h); return [a[0] + r * w, a[1] + g * w, a[2] + b * w]; }, [0, 0, 0]);
  return '#' + c.map((v) => Math.round(v / t).toString(16).padStart(2, '0')).join('');
};

function dnaFromDraft(draft: SpaceDraft): { dna: SpaceDNA; unmatched: string[] } {
  // votes: one entry per anchor, weight = the strongest word pointing
  // at it. 'a little speakeasy' lands at 0.35 — it seasons, not steers.
  const votes = new Map<string, number>();
  const unmatched: string[] = [];
  for (const word of draft.vibe) {
    const a = VIBE_ANCHORS.find((an) => an.match.test(word));
    if (!a) { unmatched.push(word); continue; }
    votes.set(a.id, Math.max(votes.get(a.id) ?? 0, draft.vibeWeight?.[word] ?? 1));
  }
  // the room type carries a light prior — 'a record shop' has a
  // character before any vibe word; named vibes outrank it
  const prior = ROOM_DEFS[draft.roomType ?? 'room']?.vibe;
  if (prior) votes.set(prior, Math.max(votes.get(prior) ?? 0, draft.vibe.length ? 0.35 : 1));
  const anchors = [...votes.entries()]
    .map(([id, w]) => ({ a: VIBE_ANCHORS.find((v) => v.id === id)!, w }))
    .sort((x, y) => y.w - x.w);
  const total = anchors.reduce((s, x) => s + x.w, 0) || 1;
  const blend = (i: number, def: number) => anchors.length ? anchors.reduce((s, x) => s + x.a.axes[i] * x.w, 0) / total : def;

  const bias = draft.bias ?? {};
  const c01 = (v: number) => Math.min(1, Math.max(0, v));
  const warmth = c01(blend(0, 0.5) + (bias.warmth ?? 0));
  const formality = c01(blend(1, 0.4) + (bias.formality ?? 0));
  const texture = c01(blend(5, 0.4) + (bias.textureLevel ?? 0));

  // windows + ceiling = weighted vote over anchors; an explicit
  // direction bias wins outright
  const vote = <T>(get: (a: VibeAnchor) => T): T | undefined => {
    if (!anchors.length) return undefined;
    const tally = new Map<T, number>();
    for (const x of anchors) tally.set(get(x.a), (tally.get(get(x.a)) ?? 0) + x.w);
    return [...tally.entries()].sort((p, q) => q[1] - p[1])[0][0];
  };

  // materials: prompt-named ids lead (reference extraction §5.3),
  // then direction-bias adds, then the anchor pools by weight
  const promptMats = (draft.materials ?? []).filter((m) => MATERIAL_LIBRARY[m]);
  const blended = anchors.flatMap((x) => x.a.materials);
  let materialSet = [...new Set([...promptMats, ...(bias.materials ?? []), ...blended])].slice(0, 6);
  if (!materialSet.length) materialSet.push(warmth > 0.55 ? 'oak' : formality > 0.65 ? 'marble' : 'plaster');

  // S5 — recorded swaps: rewrite the pool AND the resolved roles
  const swaps = (draft.edits ?? []).filter((e) => e.kind === 'swap-material').map((e) => [(e as { from: string }).from, (e as { to: string }).to] as [string, string]);
  if (swaps.length) materialSet = materialSet.map((m) => swaps.reduce((v, [f, t]) => (v === f ? t : v), m));

  // palette — floor/wall are the resolved shell materials (the swatch
  // the DNA claims is the one the shell actually wears); accent is a
  // real weighted mix of anchor accents
  const mats = resolveMaterialSet(materialSet, draft.roomType, warmth, formality, swaps);
  const accent = anchors.length ? mixHex(anchors.map((x) => [x.a.accent, x.w])) : warmth > 0.65 ? '#7a4a35' : '#3a5a58';

  return {
    unmatched,
    dna: {
      vibeBlend: anchors.map((x) => ({ vibe: x.a.id, weight: +(x.w / total).toFixed(3) })),
      warmth, formality,
      density: c01(blend(2, 0.4) + (bias.density ?? 0)),
      ornament: c01(blend(3, 0.3) + (bias.ornament ?? 0)),
      era: c01(blend(4, 0.7) + (bias.era ?? 0)),
      textureLevel: texture,
      colorTempK: Math.min(6500, Math.max(1800, Math.round(blend(6, 4000) + (bias.colorTempK ?? 0)))),
      contrast: c01(blend(7, 0.35) + (bias.contrast ?? 0)),
      windows: bias.windows ?? vote((a) => a.windows) ?? 'some',
      ceilingCharacter: bias.ceiling ?? vote((a) => a.ceiling) ?? 'flat',
      materialSet,
      materialSwaps: swaps.length ? swaps : undefined,
      palette: [
        { role: 'floor', hex: MATERIAL_LIBRARY[mats.floor].color },
        { role: 'wall', hex: MATERIAL_LIBRARY[mats.wall].color },
        { role: 'ceiling', hex: '#efe9df' },
        { role: 'accent', hex: accent },
      ],
      provenance: promptMats.length ? { promptMaterials: promptMats } : undefined,
    },
  };
}

// ══ FOUR DIRECTIONS — S2 §4 / Master Directive contract ════════
// One prompt returns four readings that differ in layout, DNA and
// seed — not just color. Each named direction maps to a lens; the
// name also lands as a half-weight vibe word when the library knows
// it ('scandinavian' pulls real anchors), and the spec re-validates
// from the stored draft under a direction-hashed seed.
export const SPACE_DIRECTION_NAMES = ['Warm and low', 'Bright and open', 'Dark and dense', 'Pared back'] as const;

const DIRECTION_LENSES: { label: string; match: RegExp; bias: DirectionBias }[] = [
  { label: SPACE_DIRECTION_NAMES[0], match: /warm|cozy|rustic|classic|traditional|country|homely|understated|quiet|timeless/i,
    bias: { warmth: 0.22, colorTempK: -900, density: 0.12, textureLevel: 0.1, ceiling: 'beamed' } },
  { label: SPACE_DIRECTION_NAMES[1], match: /modern|contemporary|minimal|sleek|clean|scandinavian|bright|light|airy|open/i,
    bias: { warmth: -0.12, colorTempK: 1500, windows: 'expansive', density: -0.2, ornament: -0.12, era: 0.15 } },
  { label: SPACE_DIRECTION_NAMES[2], match: /unexpected|wild|bold|experimental|avant|surreal|dramatic|mood|dark|dim|industrial|raw|loft|warehouse|noir|dense/i,
    bias: { colorTempK: -1400, contrast: 0.3, density: 0.18, textureLevel: 0.2, warmth: 0.05 } },
  { label: SPACE_DIRECTION_NAMES[3], match: /different|other|new|another|opposite|inverse|reverse|luxur|premium|upscale|elegant|refined|expensive|pared|formal|back/i,
    bias: { ornament: -0.25, density: -0.15, era: 0.1, formality: 0.15, colorTempK: 600 } },
];

function directionLens(name: string, index: number): (typeof DIRECTION_LENSES)[number] {
  return DIRECTION_LENSES.find((l) => l.label.toLowerCase() === name.toLowerCase() || l.match.test(name))
    ?? DIRECTION_LENSES[index % DIRECTION_LENSES.length];
}

export function redirectSpace(spec: SpaceSpec, direction: string, seed: number, index?: number): SpaceSpec {
  if (!spec.draft) return spec;
  const i = index ?? hashString(direction) % DIRECTION_LENSES.length;
  const lens = directionLens(direction, i);
  const word = direction.toLowerCase();
  // a known vibe word rides the blend at half weight; a lens the
  // library doesn't know still moves the numeric axes
  const knowsWord = VIBE_ANCHORS.some((a) => a.match.test(word)) && !spec.draft.vibe.includes(word);
  const vibe = knowsWord ? [...spec.draft.vibe, word] : spec.draft.vibe;
  const vibeWeight = knowsWord ? { ...spec.draft.vibeWeight, [word]: spec.draft.vibeWeight?.[word] ?? 0.55 } : spec.draft.vibeWeight;
  // index scaling keeps same-lens names ('classic' + 'rustic') from
  // collapsing onto one DNA
  const scale = 1 + i * 0.12;
  const lensBias: DirectionBias = {};
  for (const [k, v] of Object.entries(lens.bias))
    (lensBias as Record<string, unknown>)[k] = typeof v === 'number' ? +(v * scale).toFixed(3) : v;
  const prev = spec.draft.bias ?? {};
  const bias: DirectionBias = { ...prev };
  for (const [k, v] of Object.entries(lensBias)) {
    if (typeof v === 'number' && typeof (bias as Record<string, unknown>)[k] === 'number')
      (bias as Record<string, number>)[k] = ((bias as Record<string, number>)[k]) + v;
    else if (typeof v === 'number') (bias as Record<string, number>)[k] = v;
    else (bias as Record<string, unknown>)[k] = v;
  }
  return validateSpace({ ...spec.draft, vibe, vibeWeight, bias, direction }, seed ^ hashString(direction));
}

/** the four readings of the same ask — the engine's alternate
    control lands these as branches (spaces.md §4, S2) */
export function spaceDirections(spec: SpaceSpec, seed: number): { name: string; spec: SpaceSpec }[] {
  return SPACE_DIRECTION_NAMES.map((name, i) => ({ name, spec: redirectSpace(spec, name, seed, i) }));
}

// ══ THE SOLVER — draft → validated, furnished spec ═══════════
const WALL_SIDES: WallSide[] = ['north', 'south', 'east', 'west'];
// inward-facing yaw per wall (concept models face +z)
const WALL_YAW: Record<WallSide, number> = { north: 0, south: Math.PI, east: -Math.PI / 2, west: Math.PI / 2 };

interface Box { x: number; z: number; hx: number; hz: number; tag?: string }
const boxOf = (x: number, z: number, l: number, w: number, yaw: number): Box => {
  const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
  return { x, z, hx: l / 2 * c + w / 2 * s, hz: l / 2 * s + w / 2 * c };
};
const overlap = (a: Box, b: Box, gap = 0) =>
  Math.abs(a.x - b.x) < a.hx + b.hx + gap && Math.abs(a.z - b.z) < a.hz + b.hz + gap;

export function validateSpace(draft: SpaceDraft, seed: number): SpaceSpec {
  const notes: string[] = [];
  const { dna, unmatched } = dnaFromDraft(draft);
  if (unmatched.length) notes.push(`vibe word(s) with no library anchor — blended on the defaults: ${unmatched.join(', ')}`);
  if (dna.provenance?.promptMaterials?.length) notes.push(`materials named in the ask: ${dna.provenance.promptMaterials.join(', ')}`);
  if (draft.direction) notes.push(`direction "${draft.direction}" — a re-reading of the same ask`);
  if (draft.inspiredBy) notes.push(`inspired by ${draft.inspiredBy} — the design language is translated, never copied`);
  if (draft.surfaces) notes.push(`stated surfaces kept exact: ${Object.entries(draft.surfaces).map(([r, w]) => `${w} ${r}`).join(', ')}`);
  // stated surfaces wear the shell — "black floors" shows the floor
  // black. The palette reports the color the room actually is, so a
  // declared surface always beats the vibe pick on its own role.
  for (const role of ['floor', 'wall', 'ceiling'] as const) {
    const word = draft.surfaces?.[role];
    if (!word) continue;
    const st = statedSurface(word);
    if (st) dna.palette = dna.palette.map((p) => p.role === role ? { ...p, hex: st.color } : p);
    else notes.push(`surface "${word}" (${role}) — no material or color match; the vibe pick stands`);
  }
  const rng = prng(seed ^ hashString(draft.label));
  let ids = 0;
  const id = (p: string) => `${p}-${++ids}`;

  // ── scope gate — honest records, never a fake build ──
  const base: Omit<SpaceSpec, 'buildState' | 'buildNotes'> = {
    version: 1, seed, intent: draft.label, scope: draft.scope, draft,
    program: { rooms: draft.roomType ? [{ id: id('room'), type: draft.roomType, label: draft.roomLabel ?? draft.label, targetAreaM2: draft.areaM2 ?? ROOM_DEFS[draft.roomType]?.area ?? 16, ceilingHeightM: draft.ceilingM ?? ROOM_DEFS[draft.roomType]?.ceiling ?? 2.7 }] : [] },
    furnishing: [], dna,
    surfaces: draft.surfaces,
  };
  if (draft.needsInput) {
    return { ...base, buildState: 'needs_input', buildNotes: [draft.needsInput, ...(draft.secondary ?? []).map((s) => `${s} — a second space; outdoor/level work lands later`)] };
  }

  // S4 — a building ask takes the program solve: program → rows →
  // partition walls → per-room furnishing through the same machinery
  if (draft.scope === 'building') return applyStructureEdits(solveBuilding(draft, seed), draft.edits);

  const def = ROOM_DEFS[draft.roomType ?? 'room'] ?? ROOM_DEFS.room;
  // a vibe-only ask ("moody, warm, expensive") names no room — the
  // build is honest about guessing a lounge-scale space
  const approximating = draft.roomType === 'custom' || !ROOM_DEFS[draft.roomType ?? 'room'] || !draft.roomLabel;
  if (!draft.roomLabel) notes.push('no room type named — built as a lounge-scale room on the stated vibe');

  // ── footprint ──
  let area = draft.sizeM ? draft.sizeM[0] * draft.sizeM[1]
    : draft.areaM2 ?? Math.max(def.area, (draft.capacity ?? 0) * 1.15 || 0);
  if (area < 6) { notes.push(`requested ${area.toFixed(1)} m² — repaired to the 6 m² minimum`); area = 6; }
  if (area > 400) { notes.push(`requested ${area.toFixed(0)} m² — a single room is capped at 400 m²`); area = 400; }
  const aspect = Math.min(2.2, Math.max(0.6, def.aspect + (rng() - 0.5) * 0.2));
  let W = draft.sizeM?.[0] ?? Math.sqrt(area * aspect);
  let D = draft.sizeM?.[1] ?? area / W;
  W = Math.round(W * 10) / 10; D = Math.round(D * 10) / 10;
  let H = draft.ceilingM ?? Math.round((def.ceiling + (dna.formality - 0.4) * 0.4) * 10) / 10;
  if (H < 2.1) { notes.push(`ceiling ${H} m is below the 2.1 m minimum — repaired`); H = 2.1; }
  if (H > 6) { notes.push(`ceiling ${H} m is above the single-room 6 m cap — repaired`); H = 6; }

  // ── openings — door on the south wall, windows by DNA. A room
  //    inside a building brings its own plan's openings as edits —
  //    no auto door or windows (S4). ──
  const openings: SpaceOpening[] = [];
  const doorX = Math.round((0.25 + rng() * 0.5) * W * 20) / 20;
  if (!draft.noAutoOpenings)
    openings.push({ id: id('op'), kind: 'door', wall: 'south', centerM: doorX, widthM: 0.92, heightM: 2.1, sillM: 0, glazed: false });
  const winCount = draft.noAutoOpenings ? 0 : dna.windows === 'none' ? 0 : dna.windows === 'expansive' ? 3 + Math.floor(rng() * 2) : 1 + Math.floor(rng() * 2);
  const winWalls: WallSide[] = [...(['north', 'east', 'west'] as const)].sort(() => rng() - 0.5);
  if (draft.facing && draft.facing !== 'south') {
    // 'facing east' aims the glazing at the view
    const idx = winWalls.indexOf(draft.facing);
    if (idx > 0) { winWalls.splice(idx, 1); winWalls.unshift(draft.facing); }
    else if (idx < 0) winWalls.unshift(draft.facing);
  }
  const winW = dna.windows === 'expansive' ? 1.6 : 1.2;
  for (let i = 0; i < winCount; i++) {
    const wall = winWalls[i % winWalls.length];
    const span = wall === 'north' ? W : D;
    const center = Math.round((0.2 + rng() * 0.6) * span * 20) / 20;
    // a reused wall nudges the new window into a real gap; a wall
    // with no gap left drops the window honestly
    const centerM = placeCenter(openings, wall, center, winW, span);
    if (centerM == null) { notes.push(`the ${wall} wall is full — window ${i + 1} dropped`); continue; }
    openings.push({ id: id('op'), kind: 'window', wall, centerM, widthM: winW, heightM: 1.2, sillM: 0.9, glazed: true });
  }
  // recorded shell edits replay on every re-validation — an added
  // window survives "make the room bigger"; an opening a shrunken
  // wall can't hold is reported, never silently kept (Phase 5).
  (draft.edits ?? []).forEach((e, idx) => {
    const err = applyOpeningEdit(openings, W, D, H, e, () => id('op'));
    if (err) notes.push(`edit ${idx + 1} could not apply — ${err}`);
  });
  // rotate the whole plan so 'facing' puts glazing toward the view
  const orient = { north: 0, east: 90, south: 180, west: 270 }[draft.facing ?? 'south'];

  // ── furnishing — anchor-driven, seeded, collision-checked ──
  // S3 solver: anchor pieces place before their dependents; a failed
  // candidate retries rotated before moving on; a failed anchor falls
  // back to a wall-adjacency scan, then a proximity ring — drops are
  // recorded honestly only when nothing fits.
  const placed: SpacePlacement[] = [];
  const boxes: Box[] = [];
  const dropped: string[] = [];
  let rescued = 0;
  // the corridor reads the ACTUAL door — a moved door re-solves
  // circulation instead of leaving an invisible block where it was.
  // EVERY door reserves its walkway — a room entered through a
  // partition door (a building's room) keeps it clear just the same.
  const corridor: Box[] = openings.filter((o) => o.kind === 'door').map((o) => openingCorridor(o, W, D));
  if (!corridor.length)
    corridor.push({ x: doorX - W / 2, z: D / 2 - Math.min(2.6, D * 0.55) / 2, hx: 0.48, hz: Math.min(2.6, D * 0.55) / 2 });
  const findPlaced = (concept: string) => placed.find((p) => p.concept === concept);
  const findAllPlaced = (concept: string) => placed.filter((p) => p.concept === concept);

  const fits = (b: Box, surface = false) =>
    Math.abs(b.x) + b.hx <= W / 2 - 0.04 && Math.abs(b.z) + b.hz <= D / 2 - 0.04
    && (surface || (corridor.every((c) => !overlap(b, c, 0.04))
      && boxes.every((o) => !overlap(b, o, 0.06))));

  const commit = (concept: string, x: number, z: number, yaw: number, zone: string, opts?: { y?: number; surface?: boolean; params?: Record<string, number> }) => {
    const fc = FURNISH[concept];
    const b = boxOf(x, z, fc.size[0], fc.size[2], yaw);
    const p: SpacePlacement = { id: id('f'), concept, transform: { position: [x, opts?.y ?? (fc.hanging ? H - 0.75 : 0), z], yaw }, zone, params: opts?.params };
    placed.push(p);
    // surfaces ride under other items; wall-hung pieces ride above them
    if (!fc.surface && !fc.onWall) { b.tag = p.id; boxes.push(b); }
  };

  // rotation alternatives before dropping: a rotatable concept tries
  // ±90°/180° at each candidate before the next position is tried
  const tryPositions = (concept: string, cands: [number, number][], yaw: (x: number, z: number) => number, zone: string): boolean => {
    const fc = FURNISH[concept];
    for (const [x, z] of cands) {
      const y0 = yaw(x, z);
      const yaws = fc.rotatable ? [y0, y0 + Math.PI / 2, y0 - Math.PI / 2, y0 + Math.PI] : [y0];
      for (const y of yaws) {
        const b = boxOf(x, z, fc.size[0], fc.size[2], y);
        if (fits(b, fc.surface)) { commit(concept, x, z, y, zone); return true; }
      }
    }
    return false;
  };

  const jittered = (bx: number, bz: number, spread: number): [number, number][] => {
    const out: [number, number][] = [];
    for (let i = 0; i < 10; i++) out.push([bx + (rng() - 0.5) * spread * (1 + i * 0.3), bz + (rng() - 0.5) * spread * (1 + i * 0.3)]);
    return out;
  };

  const wallCands = (wall: WallSide, l: number, w: number, count: number, idx: number): [number, number][] => {
    const inset = 0.06;
    const along = wall === 'north' || wall === 'south' ? W : D;
    const usable = Math.max(0.01, along - l - 0.5);
    // sweep positions along the whole wall, biased toward the slot
    // this item would hold if its siblings shared the wall evenly
    const anchor = count === 1 ? 0.5 : (idx + 0.5) / count;
    const us: number[] = [];
    for (const off of [0, -0.12, 0.12, -0.24, 0.24, -0.36, 0.36, -0.5, 0.5]) {
      const u = anchor + off + (rng() - 0.5) * 0.08;
      if (u > 0.02 && u < 0.98) us.push(u);
    }
    const toPos = (u: number): [number, number] => {
      const a = -usable / 2 + usable * u;
      if (wall === 'north') return [a, -D / 2 + w / 2 + inset];
      if (wall === 'south') return [a, D / 2 - w / 2 - inset];
      if (wall === 'east') return [W / 2 - w / 2 - inset, a];
      return [-W / 2 + w / 2 + inset, a];
    };
    return us.map(toPos);
  };
  const corners: [number, number][] = [[-W / 2 + 0.5, -D / 2 + 0.5], [W / 2 - 0.5, -D / 2 + 0.5], [-W / 2 + 0.5, D / 2 - 0.5], [W / 2 - 0.5, D / 2 - 0.5]];
  let cornerIdx = 0;
  const cornersCycle = (l: number, w: number): [number, number][] => {
    const c = corners[cornerIdx++ % corners.length];
    const inset = Math.max(l, w) / 2 + 0.08;
    const bx = Math.sign(c[0]) * (W / 2 - inset), bz = Math.sign(c[1]) * (D / 2 - inset);
    return [c, [bx, bz], ...jittered(bx, bz, 0.5)];
  };
  const faceCenter = (x: number, z: number) => Math.atan2(-x, -z);
  const faceToward = (from: [number, number], to: [number, number]) => Math.atan2(to[0] - from[0], to[1] - from[1]);

  // wall-adjacency fallback (S3) — sweep slots along every wall,
  // nearest wall to the preferred spot first; then rings around the
  // preferred point. Deterministic; the concept's own yaw rules apply.
  const wallOrder = (px: number, pz: number): WallSide[] =>
    (['north', 'east', 'west', 'south'] as WallSide[]).sort((a, b) => {
      const d = (w: WallSide) => w === 'north' ? pz + D / 2 : w === 'south' ? D / 2 - pz : w === 'east' ? W / 2 - px : px + W / 2;
      return d(a) - d(b);
    });
  const fallbackSpot = (concept: string, prefer: [number, number], face: [number, number] | undefined, zone: string): boolean => {
    const fc = FURNISH[concept];
    if (fc.hanging || fc.onWall) return false;
    const [px, pz] = prefer;
    for (const wall of wallOrder(px, pz)) {
      const along = wall === 'north' || wall === 'south' ? W : D;
      const step = Math.max(0.3, Math.min(fc.size[0], fc.size[2]) * 0.6);
      const count = Math.max(2, Math.round((along - 0.4) / step));
      for (let k = 0; k <= count; k++) {
        const u = 0.06 + 0.88 * (k / count);
        const depth = fc.size[2] / 2;
        const a = -along / 2 + along * u;
        const [x, zz]: [number, number] =
          wall === 'north' ? [a, -D / 2 + depth + 0.06] :
          wall === 'south' ? [a, D / 2 - depth - 0.06] :
          wall === 'east' ? [W / 2 - depth - 0.06, a] : [-W / 2 + depth + 0.06, a];
        const yaws = face ? [faceToward([x, zz], face)]
          : fc.rotatable ? [WALL_YAW[wall], WALL_YAW[wall] + Math.PI / 2, WALL_YAW[wall] - Math.PI / 2] : [WALL_YAW[wall]];
        for (const y of yaws) {
          if (fits(boxOf(x, zz, fc.size[0], fc.size[2], y), fc.surface)) { commit(concept, x, zz, y, zone); return true; }
        }
      }
    }
    // interior proximity rings around the preferred point
    for (let ring = 0; ring < 6; ring++) {
      const r = 0.35 + ring * 0.45;
      const steps = Math.max(6, Math.round(r * 10));
      for (let s = 0; s < steps; s++) {
        const a = (s / steps) * Math.PI * 2;
        const x = px + Math.sin(a) * r, zz = pz + Math.cos(a) * r;
        const yaws = face ? [faceToward([x, zz], face), faceToward([x, zz], face) + Math.PI / 2] : [faceCenter(x, zz)];
        for (const y of yaws) {
          if (fits(boxOf(x, zz, fc.size[0], fc.size[2], y), fc.surface)) { commit(concept, x, zz, y, zone); return true; }
        }
      }
    }
    return false;
  };

  // floor coverings tile a centered patch; the layout search tries the
  // honest count first, then sheds mats until a grid fits the shell —
  // a 3.3×3 tea room gets 3 tatami in a row + a fallback slot, not 0
  const floorTiling = (concept: string, n: number): { pos: [number, number][]; yaw: number } => {
    const [l, , wd] = FURNISH[concept].size;
    for (let count = n; count >= 1; count--) {
      for (let cols = 1; cols <= count; cols++) {
        const rows = Math.ceil(count / cols);
        for (const rot of [0, Math.PI / 2]) {
          const mw = rot ? wd : l, md = rot ? l : wd;
          const gw = cols * mw, gd = rows * md;
          if (gw > W - 0.1 || gd > D - 0.1) continue;
          const pos: [number, number][] = [];
          for (let k = 0; k < count; k++) {
            const c = k % cols, r = Math.floor(k / cols);
            const rowItems = Math.min(cols, count - r * cols);
            pos.push([(c - (rowItems - 1) / 2) * mw, (r - (rows - 1) / 2) * md]);
          }
          return { pos, yaw: rot };
        }
      }
    }
    return { pos: [], yaw: 0 };
  };

  const windowXY = (o: SpaceOpening, depth: number): [number, number] => {
    const inset = depth + 0.02;
    if (o.wall === 'north') return [o.centerM - W / 2, -D / 2 + inset];
    if (o.wall === 'south') return [o.centerM - W / 2, D / 2 - inset];
    if (o.wall === 'east') return [W / 2 - inset, o.centerM - D / 2];
    return [-W / 2 + inset, o.centerM - D / 2];
  };

  // density scales repeatable furnishing counts (never below 1
  // structural item, never dropping wall anchors)
  const density = Math.min(1, Math.max(0, dna.density));
  const zones = [...def.zones];
  // wants not already covered append zones — "with a fireplace"
  const covered = new Set(zones.map((z) => z.c));
  for (const want of draft.wants ?? []) {
    if (!FURNISH[want] || covered.has(want)) continue;
    covered.add(want);
    zones.push({ c: want, n: 1, a: 'e' });
  }
  // zoneable extra rooms fold in as zones — "a lobby with a bar
  // and a library" builds one room holding all three
  for (const ex of draft.extraRooms ?? []) {
    if (/bar|pub|tavern/.test(ex) && !covered.has('bar')) { covered.add('bar'); zones.push(Z('bar', 1, 'w'), Z('stool', 3, 'along:bar', 0.6)); }
    else if (/library|reading|study|nook/.test(ex) && !covered.has('bookshelf')) { covered.add('bookshelf'); zones.push(Z('bookshelf', 2, 'w')); }
    else if (/kitchen/.test(ex) && !covered.has('counter-run')) { covered.add('counter-run'); zones.push(Z('counter-run', 1, 'w'), Z('fridge', 1, 'w')); }
    else if (/fire ?place/.test(ex) && !covered.has('fireplace')) { covered.add('fireplace'); zones.push(Z('fireplace', 1, 'e')); }
  }

  // anchor pieces before dependents — a relational anchor resolves
  // only after its host exists, and structural pieces claim floor area
  // ahead of the fillers that gather around them (S3 §4.5)
  const ordered = zones
    .map((z, i) => ({ z, i }))
    .sort((a, b) => (a.z.a.includes(':') ? 1 : 0) - (b.z.a.includes(':') ? 1 : 0) || a.i - b.i)
    .map((x) => x.z);

  let tableCount = 0;
  for (const z of ordered) {
    const fc = FURNISH[z.c];
    if (!fc) { dropped.push(`${z.c} — no furnishing concept`); continue; }
    const n = Math.max(1, Math.round(z.n * (z.a === 'floor' || fc.surface ? 1 : 0.6 + density * 0.8)));
    // 'floor' coverings lay out as a unit — the tiling search picks the
    // largest honest grid first, leftovers fall back or drop
    if (z.a === 'floor') {
      const tiling = floorTiling(z.c, n);
      tiling.pos.forEach((p) => commit(z.c, p[0], p[1], tiling.yaw, z.c));
      for (let i = tiling.pos.length; i < n; i++)
        if (!fallbackSpot(z.c, [0, 0], undefined, z.c)) dropped.push(`${z.c} — no clear spot (${z.a})`);
      continue;
    }
    for (let i = 0; i < n; i++) {
      const [l, , wd] = fc.size;
      let ok = false;
      let prefer: [number, number] = [0, 0];
      let face: [number, number] | undefined;
      if (z.a === 'grid') {
        const cols = Math.ceil(Math.sqrt(n)), gx = W * 0.55 / Math.max(1, cols - 1), gz = D * 0.55 / Math.max(1, Math.ceil(n / cols) - 1);
        prefer = [-W * 0.275 + (i % cols) * gx, -D * 0.275 + Math.floor(i / cols) * gz];
        ok = tryPositions(z.c, [prefer], () => 0, z.c);
      } else if (z.a === 'rows') {
        prefer = [0, -D / 2 + 0.7 + i * Math.min(1.5, (D - 1.8) / Math.max(1, n - 1) || 0)];
        ok = tryPositions(z.c, [prefer], () => 0, z.c);
      } else if (z.a === 'c' || z.a === 'facing:c') {
        // keep center items out of the door corridor — biased north half
        const cands = jittered((rng() - 0.5) * W * 0.3, -D * (0.12 + rng() * 0.2), W * 0.25);
        prefer = cands[0];
        ok = tryPositions(z.c, cands, faceCenter, z.c);
      } else if (z.a === 'corner') {
        const cands = cornersCycle(l, wd);
        prefer = cands[0];
        ok = tryPositions(z.c, cands, (x, zz) => faceCenter(x, zz) + (rng() - 0.5) * 0.4, z.c);
      } else if (z.a === 'window') {
        const wins = openings.filter((o) => o.kind === 'window');
        if (!wins.length) { dropped.push(`${z.c} — no window to dress`); break; }
        const win = wins[Math.min(i, wins.length - 1)];
        const [wx, wz] = windowXY(win, fc.size[2] / 2);
        commit(z.c, wx, wz, WALL_YAW[win.wall], z.c, { y: fc.mountY ?? 1.3 });
        ok = true;
      } else if (z.a === 'n' || z.a === 's' || z.a === 'e' || z.a === 'w') {
        const wall = ({ n: 'north', s: 'south', e: 'east', w: 'west' } as const)[z.a];
        const cands = wallCands(wall, l, fc.onWall ? 0.05 : wd, n, i);
        prefer = cands[0];
        if (fc.onWall) {
          // wall-hung pieces mount at height — no floor clearance needed
          commit(z.c, cands[0][0], cands[0][1], WALL_YAW[wall], z.c, { y: fc.mountY ?? 1.45 });
          ok = true;
        } else ok = tryPositions(z.c, cands, () => WALL_YAW[wall], z.c);
      } else if (z.a.startsWith('along:')) {
        const host = findPlaced(z.a.slice(6));
        if (!host) { dropped.push(`${z.c} — no ${z.a.slice(6)} to sit along`); break; }
        const [hx, , hz] = host.transform.position;
        prefer = [hx, hz]; face = [hx, hz];
        const gap = z.gap ?? 0.6;
        const total = (n - 1) * gap;
        // sit on the side the host faces, facing back at it
        const front = Math.cos(host.transform.yaw) >= 0 ? 1 : -1;
        const cands: [number, number][] = [[hx - total / 2 + i * gap, hz + front * (FURNISH[host.concept].size[2] / 2 + wd / 2 + 0.28)]];
        ok = tryPositions(z.c, cands.concat(jittered(...cands[0], 0.4)), () => host.transform.yaw + Math.PI, z.c);
      } else if (z.a.startsWith('over:')) {
        const host = findPlaced(z.a.slice(5));
        if (!host) { dropped.push(`${z.c} — nothing to hang over`); break; }
        const [hx, , hz] = host.transform.position;
        const gap = z.gap ?? 0.8;
        const x = hx - ((n - 1) * gap) / 2 + i * gap;
        commit(z.c, x, hz, 0, z.c, { y: H - 0.72 - (rng() - 0.5) * 0.1 });
        ok = true;
      } else if (z.a.startsWith('facing:')) {
        const host = z.a === 'facing:c' ? undefined : findPlaced(z.a.slice(7));
        const tx = host ? host.transform.position[0] : 0;
        const tz = host ? host.transform.position[2] : 0;
        prefer = [tx, tz]; face = [tx, tz];
        const dist = (host ? FURNISH[host.concept].size[0] / 2 : 0) + wd / 2 + (i === 0 ? 1.05 : 1.7 + i * 0.5);
        const ang = host ? rng() * Math.PI * 0.5 - Math.PI * 0.25 : (i === 0 ? 0.35 : Math.PI - 0.35);
        const base: [number, number] = [tx + Math.sin(ang) * dist, tz + Math.cos(ang) * dist];
        ok = tryPositions(z.c, [base, ...jittered(base[0], base[1], 0.8)], (x, zz) => faceToward([x, zz], [tx, tz]), z.c);
      } else if (z.a.startsWith('front:')) {
        const host = findPlaced(z.a.slice(6));
        if (!host) { dropped.push(`${z.c} — no ${z.a.slice(6)} in front`); break; }
        const [hx, , hz] = host.transform.position;
        prefer = [hx, hz]; face = [hx, hz];
        const front = host.transform.yaw === 0 ? 1 : host.transform.yaw === Math.PI ? -1 : 0;
        const cands: [number, number][] = front !== 0
          ? [[hx, hz + front * (FURNISH[host.concept].size[2] / 2 + wd / 2 + 0.15)]]
          : [[hx, hz + Math.sign(-hz || 1) * (FURNISH[host.concept].size[2] / 2 + wd / 2 + 0.15)]];
        ok = tryPositions(z.c, cands.concat(jittered(...cands[0], 0.5)), (x, zz) => faceToward([x, zz], [hx, hz]), z.c);
      } else if (z.a.startsWith('around:')) {
        // chairs gather around tables — when several exist they share
        const hosts = placed.filter((p) => p.concept === z.a.slice(7));
        const host = hosts.length ? hosts[tableCount % hosts.length] : findPlaced('table');
        if (!host) { dropped.push(`${z.c} — no ${z.a.slice(7)} to gather around`); break; }
        if (host.concept === 'table') tableCount++;
        const [hx, , hz] = host.transform.position;
        prefer = [hx, hz]; face = [hx, hz];
        const r = Math.max(FURNISH[host.concept].size[0], FURNISH[host.concept].size[2]) / 2 + 0.42;
        const ang = (i * 2 * Math.PI) / Math.max(n, 4) + (rng() - 0.5) * 0.3;
        const base: [number, number] = [hx + Math.sin(ang) * r, hz + Math.cos(ang) * r];
        ok = tryPositions(z.c, [base, ...jittered(base[0], base[1], 0.6)], (x, zz) => faceToward([x, zz], [hx, hz]), z.c);
      } else if (z.a.startsWith('flank:')) {
        const host = findPlaced(z.a.slice(6));
        if (!host) { dropped.push(`${z.c} — no ${z.a.slice(6)} to flank`); break; }
        const [hx, , hz] = host.transform.position;
        prefer = [hx, hz]; face = [hx, hz];
        const side = i === 0 ? -1 : 1;
        const x = hx + side * (FURNISH[host.concept].size[0] / 2 + l / 2 + 0.12);
        ok = tryPositions(z.c, [[x, hz], ...jittered(x, hz, 0.4)], () => host.transform.yaw, z.c);
      } else if (z.a.startsWith('on:')) {
        // surfaces distribute across like hosts — two lamps, two stands
        const hosts = findAllPlaced(z.a.slice(3));
        const host = hosts.length ? hosts[i % hosts.length] : undefined;
        if (!host) { dropped.push(`${z.c} — nothing to sit on`); break; }
        const [hx, , hz] = host.transform.position;
        commit(z.c, hx + (FURNISH[host.concept].size[0] / 2 - l / 2 - 0.05) * Math.cos(host.transform.yaw), hz, host.transform.yaw, z.c, { y: FURNISH[host.concept].size[1] });
        ok = true;
      } else if (z.a.startsWith('wall:')) {
        const hosts = findAllPlaced(z.a.slice(5));
        const host = hosts.length ? hosts[i % hosts.length] : undefined;
        if (!host) { dropped.push(`${z.c} — no ${z.a.slice(5)} to hang above`); break; }
        const [hx, , hz] = host.transform.position;
        const inward = host.transform.yaw === 0 ? -1 : 1;
        // a pair of sconces flanks the piece it lights, not crowds it —
        // the spread is measured from the host's edges, not its center
        const spread = n === 1 ? 0
          : ((i - (n - 1) / 2) / Math.max(1, (n - 1) / 2)) * (FURNISH[host.concept].size[0] / 2 + l / 2 + 0.18);
        commit(z.c, hx + spread, hz + inward * (FURNISH[host.concept].size[2] / 2 + wd / 2 + 0.02), host.transform.yaw, z.c, { y: fc.mountY ?? 1.45 });
        ok = true;
      } else {
        ok = tryPositions(z.c, jittered((rng() - 0.5) * W * 0.4, (rng() - 0.5) * D * 0.4, 0.8), faceCenter, z.c);
      }
      if (!ok) {
        if (fallbackSpot(z.c, prefer, face, z.c)) rescued++;
        else dropped.push(`${z.c} — no clear spot (${z.a})`);
      }
    }
  }
  if (rescued) notes.push(`${rescued} furnishing item${rescued > 1 ? 's' : ''} moved off their anchor to a clear spot`);

  // ══ S5 furnishing ops — recorded edits replay after the zone solve ══
  // move/turn/scale retarget a placement by referent; add-zone anchors
  // a furnishing cluster at a named feature. Everything runs through
  // the same fits machinery — an op that can't land reports honestly,
  // and the box ledger keeps pace so later passes see the truth.
  const matchPl = (m: string, from?: [number, number]) =>
    (from ? placed.find((x) => Math.hypot(x.transform.position[0] - from[0], x.transform.position[2] - from[1]) < 0.03) : undefined)
    ?? placed.find((x) => x.id === m)
    ?? placed.find((x) => x.concept === m && !x.entityId)
    ?? placed.find((x) => x.concept === m)
    ?? placed.find((x) => x.concept === furnishingConceptFor(m));
  const selfClear = (b: Box, selfId: string, surface = false) =>
    Math.abs(b.x) + b.hx <= W / 2 - 0.04 && Math.abs(b.z) + b.hz <= D / 2 - 0.04
    && (surface || (corridor.every((c) => !overlap(b, c, 0.04))
      && boxes.every((o) => o.tag === selfId || !overlap(b, o, 0.06))));
  const rebox = (p: SpacePlacement) => {
    const bi = boxes.findIndex((o) => o.tag === p.id);
    const [l, wd] = placementFootprint(p);
    const b = boxOf(p.transform.position[0], p.transform.position[2], l, wd, p.transform.yaw);
    if (bi >= 0) boxes[bi] = b;
    return b;
  };
  const anchorSpot = (near: string | undefined): [number, number] => {
    if (near === 'window') {
      const win = openings.find((o) => o.kind === 'window');
      if (win) return windowXY(win, 1.0);
      notes.push('no window to stand the cluster by — it found the clearest corner');
    }
    if (near === 'center') return [0, 0];
    if (near === 'north' || near === 'south' || near === 'east' || near === 'west')
      return near === 'north' ? [0, -D / 2 + 1.0] : near === 'south' ? [0, D / 2 - 1.0] : near === 'east' ? [W / 2 - 1.0, 0] : [-W / 2 + 1.0, 0];
    if (near) {
      const ref = matchPl(near);
      if (ref) return [ref.transform.position[0] + 0.9, ref.transform.position[2]];
      if (near !== 'corner') notes.push(`no ${near} to anchor by — the cluster found the clearest corner`);
    }
    return corners.find(([cx, cz]) => boxes.every((o) => Math.hypot(o.x - cx, o.z - cz) > 1.2)) ?? corners[0];
  };
  // a deterministic fan around a wanted point — no rng draws, so an
  // edit never perturbs the solve of everything else (zero drift)
  const FAN: [number, number][] = [[0, 0], [0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9], [0.9, 0.9], [-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [1.7, 0], [-1.7, 0], [0, 1.7], [0, -1.7]];
  for (const e of draft.edits ?? []) {
    if (e.kind === 'add-zone') {
      const base = anchorSpot(e.near);
      let idx = 0;
      for (const it of e.items) {
        const fc = FURNISH[it.c];
        if (!fc) { notes.push(`the ${it.c} isn't in the furnishing catalog — reported`); continue; }
        const n = Math.max(1, Math.min(6, it.n ?? 1));
        for (let k = 0; k < n; k++, idx++) {
          if (fc.hanging) { commit(it.c, base[0], base[1], 0, it.c); continue; }
          if (fc.onWall) { commit(it.c, base[0], base[1], faceCenter(base[0], base[1]), it.c, { y: fc.mountY ?? 1.45 }); continue; }
          let ok = false;
          for (const [dx, dz] of idx === 0 ? [[0, 0] as [number, number], ...FAN.slice(1)] : FAN) {
            const x = +(base[0] + dx).toFixed(2), z = +(base[1] + dz).toFixed(2);
            const yaws = fc.rotatable ? [faceToward([x, z], [0, 0]), faceToward([x, z], base)] : [faceToward([x, z], base)];
            for (const y of yaws) {
              if (fits(boxOf(x, z, fc.size[0], fc.size[2], y), fc.surface)) { commit(it.c, x, z, y, it.c); ok = true; break; }
            }
            if (ok) break;
          }
          if (!ok && !fallbackSpot(it.c, base, [0, 0], it.c)) dropped.push(`${it.c} — no clear spot near the ${e.near ?? 'corner'}`);
        }
      }
    } else if (e.kind === 'move-item') {
      const p = matchPl(e.match, e.from);
      if (!p) { notes.push(`move — there's no ${e.match} here`); continue; }
      const [l, wd] = placementFootprint(p);
      let target: [number, number] | null = null;
      if (e.at) target = e.at;
      else if (e.to === 'center') target = [0, 0];
      else if (e.to === 'window') {
        const win = openings.find((o) => o.kind === 'window');
        target = win ? windowXY(win, wd / 2 + 0.15) : null;
      } else if (e.to === 'corner') {
        target = corners.find(([cx, cz]) => selfClear(boxOf(cx, cz, l, wd, p.transform.yaw), p.id)) ?? null;
      } else if (e.to === 'north' || e.to === 'south' || e.to === 'east' || e.to === 'west') {
        const s = e.to;
        target = s === 'north' ? [p.transform.position[0], -D / 2 + wd / 2 + 0.06]
          : s === 'south' ? [p.transform.position[0], D / 2 - wd / 2 - 0.06]
          : s === 'east' ? [W / 2 - wd / 2 - 0.06, p.transform.position[2]]
          : [-W / 2 + wd / 2 + 0.06, p.transform.position[2]];
      }
      if (!target) { notes.push(`move the ${e.match} — nowhere named to put it`); continue; }
      let landed = false;
      for (const [dx, dz] of [[0, 0] as [number, number], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6], [0.3, 0.3], [-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3]]) {
        const tx = +(target[0] + dx).toFixed(2), tz = +(target[1] + dz).toFixed(2);
        const yaws = e.yaw !== undefined ? [e.yaw] : (FURNISH[p.concept]?.rotatable ? [p.transform.yaw] : [p.transform.yaw]);
        for (const y of yaws) {
          if (selfClear(boxOf(tx, tz, l, wd, y), p.id, FURNISH[p.concept]?.surface)) {
            p.transform.position[0] = tx; p.transform.position[2] = tz;
            if (e.yaw !== undefined) p.transform.yaw = y;
            rebox(p); landed = true; break;
          }
        }
        if (landed) break;
      }
      if (!landed) notes.push(`the ${p.concept} can't stand where asked — it stayed put`);
    } else if (e.kind === 'turn-item') {
      const p = matchPl(e.match, e.from);
      if (!p) { notes.push(`turn — there's no ${e.match} here`); continue; }
      const ny = e.yaw ?? (p.transform.yaw + (e.delta ?? Math.PI));
      const [l, wd] = placementFootprint(p);
      const b = boxOf(p.transform.position[0], p.transform.position[2], l, wd, ny);
      if (!selfClear(b, p.id, FURNISH[p.concept]?.surface)) { notes.push(`the ${p.concept} can't swing that way — it overlaps`); continue; }
      p.transform.yaw = ((ny % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      rebox(p);
    } else if (e.kind === 'scale-item') {
      const p = matchPl(e.match, e.from);
      if (!p) { notes.push(`scale — there's no ${e.match} here`); continue; }
      const cur = (p.params?.scale as number) ?? 1;
      const sc = +Math.min(3, Math.max(0.4, e.scale ?? cur * (e.factor ?? 1.25))).toFixed(2);
      if (sc === cur) continue;
      const prev = p.params;
      p.params = { ...(p.params ?? {}), scale: sc };
      if (!selfClear(rebox(p), p.id, FURNISH[p.concept]?.surface)) {
        p.params = prev; rebox(p);
        notes.push(`a ${sc}× ${p.concept} doesn't clear its neighbors — it kept its size`);
      }
    }
  }

  // counter-run needs a real length — stretch it along the wall it
  // sits on (x runs along n/s walls, z along e/w walls)
  for (const p of placed) if (p.concept === 'counter-run') {
    const alongZ = Math.abs(Math.sin(p.transform.yaw)) > 0.5;
    const fc = FURNISH['counter-run'];
    let span = Math.max(fc.size[0], Math.round((alongZ ? D : W) * 0.8 * 10) / 10);
    // the stretch can reach past neighbors the un-stretched box
    // cleared — trim back toward the size that already fit
    while (span > fc.size[0]) {
      const b = boxOf(p.transform.position[0], p.transform.position[2], span, fc.size[2], p.transform.yaw);
      const clear = corridor.every((c) => !overlap(b, c, 0.04)) && boxes.every((o) => o.tag === p.id || !overlap(b, o, 0.06));
      if (clear) break;
      span = Math.round((span - 0.2) * 10) / 10;
    }
    p.params = { span };
  }
  if (dropped.length) notes.push(`dropped ${dropped.length} furnishing item${dropped.length > 1 ? 's' : ''} for clearance — ${dropped.join('; ')}`);
  if (draft.secondary?.length) notes.push(...draft.secondary.map((s) => `${s} — a second space; only the room was built`));

  const shell: SpaceShell = {
    widthM: W, depthM: D, heightM: H, wallThicknessM: 0.15,
    orientationDeg: orient, ceilingCharacter: dna.ceilingCharacter, openings,
  };
  return applyStructureEdits({
    ...base,
    program: { rooms: [{ ...(base.program.rooms[0] ?? { id: id('room'), type: draft.roomType ?? 'room', label: draft.roomLabel ?? draft.label }), targetAreaM2: Math.round(W * D * 10) / 10, ceilingHeightM: H }] },
    shell, furnishing: placed,
    buildState: approximating || dropped.length || draft.secondary?.length ? 'approximation' : 'built',
    buildNotes: notes,
  }, draft.edits);
}

// ══ S4 — PROGRAM GRAPH + FLOOR-PLAN SOLVER ═════════════════
// A multi-room ask compiles to a typed program: rooms with roles,
// required adjacencies, level assignments and outdoor attachments
// (spaces.md §4.3). The solver packs the program into rows per
// level — the hub room spans its row; spokes lay in flanking rows
// so every spoke shares a full edge with its hub. Chained programs
// ("three connected rooms") lay one row in sequence. Deterministic:
// same program + same seed → same plan, byte for byte.
export interface ProgramRoom {
  key: string;                      // stable program id ('main','bedroom-1'…)
  type: string;                     // RoomDef key
  label: string;
  level: number;                    // 0 ground, 1 upper
  outdoor?: boolean;                // patio/deck/courtyard — outside the shell
  adjacent?: string;                // key of the room it must share a door with
  openPlan?: boolean;               // wide pass opening instead of a leaf door
  stair?: boolean;                  // this room carries the stair to the next level
}

const HOME_WORD = /apartment|flat|condo|duplex|townhouse|house|home|villa|mansion|estate|cabin|chalet|bungalow/;
const OUTDOOR_SECONDARY = /patio|terrace|deck|courtyard|porch|balcony|garden|veranda/;
const UPPER_SECONDARY = /loft|mezzanine|rooftop|roof (?:deck|terrace)|attic/;
const STATED_DARK = /basement|cellar|pool|garage|outbuilding|annex(?:e)?/;

/** the ask → a typed program, or null when it isn't a building ask.
    Returned notes say what the program assumed — implied rooms are
    declared, never smuggled. */
export function programFromDraft(draft: SpaceDraft): { rooms: ProgramRoom[]; notes: string[] } | null {
  if (draft.scope !== 'building') return null;
  const notes: string[] = [];
  const rooms: ProgramRoom[] = [];
  const building = draft.building ?? '';
  const home = HOME_WORD.test(building) || /^cabin$/.test(draft.roomType ?? '');
  const primaryType = draft.roomType ?? 'room';
  const hub = (): string => rooms[0]?.key ?? 'primary';

  // ── the hub — the room everything attaches to. A home's hub is
  //    the living space even when the ask names bedrooms first;
  //    a stated lobby/serve/gallery is its own hub.
  if (home && !/lounge|lobby|serve|display|retail|bar|dine|cabin|chalet/.test(primaryType)) {
    rooms.push({ key: 'main', type: 'lounge', label: 'living room', level: 0 });
  }

  // ── the primary room + its chain ("three connected rooms"). A
  //    generic "room" primary is skipped when a living hub already
  //    stands in — "a glass house" is living+service, not two lounges.
  const genericPrimary = primaryType === 'room' && rooms.length > 0;
  const nPrimary = draft.counts?.primary ?? (genericPrimary || (primaryType === 'bedroom' && draft.counts?.bedroom) ? 0 : 1);
  for (let i = 0; i < nPrimary; i++) {
    const prev = i === 0 ? '' : i === 1 ? 'primary' : `primary-${i}`;
    rooms.push({
      key: i === 0 ? 'primary' : `primary-${i + 1}`,
      type: primaryType === 'room' && home ? 'lounge' : primaryType,
      label: i === 0 ? (draft.roomLabel ?? draft.label) : `${draft.roomLabel ?? primaryType} ${i + 1}`,
      level: 0, adjacent: prev || undefined,
    });
  }

  // ── counted rooms ──
  const nBed = Math.max(draft.counts?.bedroom ?? 0, primaryType === 'bedroom' ? 1 : 0);
  if (nBed > 1 || (nBed === 1 && primaryType !== 'bedroom'))
    for (let i = 0; i < nBed; i++)
      rooms.push({ key: `bedroom-${i + 1}`, type: 'bedroom', label: `bedroom ${nBed > 1 ? i + 1 : ''}`.trim(), level: 0, adjacent: hub() });
  const nRoom = draft.counts?.room ?? 0;
  if (nRoom > 0) {
    // a wing of generic rooms is a guest wing — through a corridor,
    // not door-through-door (≥4 rooms); under that they hang off hub
    const useCorridor = nRoom >= 4;
    const onUpper = /lodge|hotel|inn\b/.test(building) && useCorridor;
    const level = onUpper ? 1 : 0;
    if (useCorridor) {
      rooms.push({ key: 'corridor', type: 'corridor', label: onUpper ? 'upper corridor' : 'corridor', level, adjacent: onUpper ? undefined : hub() });
      if (onUpper && !rooms.some((r) => r.stair)) rooms[0].stair = true;
      notes.push(`the ${nRoom} rooms sit off a real corridor${onUpper ? ' upstairs' : ''} — not door-through-door`);
    }
    for (let i = 0; i < nRoom; i++)
      rooms.push({ key: `room-${i + 1}`, type: 'bedroom', label: `guest room ${i + 1}`, level, adjacent: useCorridor ? 'corridor' : hub() });
  }

  // ── extra named rooms — a bar off the lobby, a library, a kitchen.
  //    An "open kitchen" asks for a pass opening, not a leaf door.
  const openKitchen = !!draft.openKitchen || /\bopen[- ]?kitchen\b/.test(draft.label + ' ' + (draft.extraRooms ?? []).join(' ')) || draft.wants.includes('island') && /open/.test(draft.label);
  for (const ex of draft.extraRooms ?? []) {
    const type = ROOM_WORD_TYPE.find(([re]) => re.test(ex))?.[1] ?? 'room';
    const open = openKitchen && /kitchen/.test(ex);
    rooms.push({
      key: type, type, label: ex, level: 0, adjacent: hub(),
      openPlan: open || (/kitchen/.test(ex) && /\bopen\b/.test(draft.label)),
    });
    if (open) notes.push('the kitchen reads open-plan — a wide pass opening, not a leaf door');
  }

  // ── attachments — patios outside, lofts above ──
  for (const s of draft.secondary ?? []) {
    if (OUTDOOR_SECONDARY.test(s)) {
      rooms.push({ key: s, type: 'patio', label: s, level: 0, outdoor: true, adjacent: hub() });
      notes.push(`${s} — an outdoor space attached to the ${rooms[0]?.label ?? 'room'}`);
    } else if (/rooftop|roof (?:deck|terrace)/.test(s)) {
      rooms.push({ key: 'roofdeck', type: 'patio', label: s, level: 1, outdoor: true, adjacent: hub() });
      if (!rooms.some((r) => r.stair)) rooms[0].stair = true;
      notes.push(`${s} — an open deck on the upper level`);
    } else if (UPPER_SECONDARY.test(s)) {
      rooms.push({ key: 'loft', type: 'loft', label: s, level: 1, adjacent: hub() });
      rooms[0].stair = true;
      notes.push(`${s} — a mezzanine over the main room, reached by a real stair`);
    } else if (STATED_DARK.test(s)) {
      notes.push(`${s} — an attachment the solver can't do yet; the rest was built`);
    }
  }
  if (home && !rooms.some((r) => r.type === 'bathroom')) {
    rooms.push({ key: 'bathroom', type: 'bathroom', label: 'bathroom', level: 0, adjacent: hub() });
    notes.push('a bathroom is implied by the program — the ask named none');
  }
  return rooms.length >= 2 ? { rooms, notes } : null;
}

// ── the plan solve ───────────────────────────────────────────
type Rect = { x0: number; z0: number; x1: number; z1: number };
const rectW = (r: Rect) => r.x1 - r.x0;
const rectD = (r: Rect) => r.z1 - r.z0;
const round1 = (v: number) => Math.round(v * 10) / 10;

/** a room type's footprint from its RoomDef (area × aspect) */
function roomFootprint(type: string): [number, number] {
  const def = ROOM_DEFS[type] ?? ROOM_DEFS.room;
  const a = Math.max(6, def.area);
  const w = Math.sqrt(a * Math.min(2.2, Math.max(0.6, def.aspect)));
  return [round1(w), round1(a / w)];
}

/** one level's row structure — shared by the span estimate and the
    layout so they always agree. A chain is one row where each room
    touches the previous ("three connected rooms"); a hub+spokes
    level puts spokes in flanking row(s). */
function rowSplit(rooms: ProgramRoom[]): { hub: ProgramRoom; chain: ProgramRoom[] | null; north: ProgramRoom[]; south: ProgramRoom[] } {
  const hub = rooms[0], spokes = rooms.slice(1);
  if (spokes.length > 0 && spokes.every((s) => s.key.startsWith('primary') && s.adjacent?.startsWith('primary')))
    return { hub, chain: [hub, ...spokes], north: [], south: [] };
  const twoRows = spokes.length >= 5;
  const northFirst = !twoRows && spokes.length > 1 && !!hub.stair;
  return {
    hub, chain: null,
    north: twoRows ? spokes.filter((_, i) => i % 2 === 1) : spokes.slice(0, northFirst ? 1 : 0),
    south: twoRows ? spokes.filter((_, i) => i % 2 === 0) : spokes.slice(northFirst ? 1 : 0),
  };
}

/** lay one level inside a W×D target: hub row + spoke row(s).
    The hub stretches to cover the widest spoke row so every spoke
    shares a full edge with it (declared honestly, the hub grows).
    The last room of each row and the last row's depth fill the
    target exactly — no interior voids: every edge is either a
    shared wall or the shell itself. */
function layRooms(rooms: ProgramRoom[], W: number, D: number): { rects: Map<string, Rect>; note?: string } {
  const rects = new Map<string, Rect>();
  if (rooms.length === 1) {
    rects.set(rooms[0].key, { x0: -W / 2, z0: -D / 2, x1: W / 2, z1: D / 2 });
    return { rects };
  }
  const { hub, chain, north, south } = rowSplit(rooms);
  // chain mode — one row, each room adjacent to the previous
  if (chain) {
    let x = -W / 2;
    chain.forEach((r, i) => {
      const [rw] = roomFootprint(r.type);
      const w = i === chain.length - 1 ? W / 2 - x : rw;
      rects.set(r.key, { x0: x, z0: -D / 2, x1: x + w, z1: D / 2 });
      x += w;
    });
    return { rects };
  }
  const [hw, hd0] = roomFootprint(hub.type);
  const southSizes = south.map((r) => roomFootprint(r.type));
  const northSizes = north.map((r) => roomFootprint(r.type));
  const rowW = (sizes: [number, number][]) => sizes.reduce((s, [w]) => s + w, 0);
  const hubW = Math.max(hw, rowW(southSizes), rowW(northSizes), W);
  const northD = Math.max(...northSizes.map(([, d]) => d), 0);
  const southD = Math.max(...southSizes.map(([, d]) => d), 0);
  // the hub row absorbs whatever depth the spoke rows leave — the
  // great hall is the slack room (declared, rooms grow)
  const hd = Math.max(hd0, D - northD - southD);
  const z0 = -D / 2;
  rects.set(hub.key, { x0: -W / 2, z0: z0 + northD, x1: W / 2, z1: z0 + northD + hd });
  const layRow = (rs: ProgramRoom[], sizes: [number, number][], rowZ0: number, rowZ1: number) => {
    let x = -W / 2;
    rs.forEach((r, i) => {
      const w = i === rs.length - 1 ? W / 2 - x : sizes[i][0];
      rects.set(r.key, { x0: x, z0: rowZ0, x1: x + w, z1: rowZ1 });
      x += w;
    });
  };
  layRow(north, northSizes, z0, z0 + northD);
  layRow(south, southSizes, z0 + northD + hd, z0 + D);
  const grew = hubW > hw + 0.05;
  return { rects, note: grew ? `the ${hub.label} spans the full ${round1(hubW)} m width so every room meets it` : undefined };
}

/** shared boundary segment between two rects, or null */
function sharedEdge(a: Rect, b: Rect): { axis: 'x' | 'z'; at: number; from: number; to: number } | null {
  const eps = 0.001;
  const zOverlap = Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0);
  const xOverlap = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  if (Math.abs(a.x1 - b.x0) < eps && zOverlap > 0.01) return { axis: 'x', at: a.x1, from: Math.max(a.z0, b.z0), to: Math.min(a.z1, b.z1) };
  if (Math.abs(b.x1 - a.x0) < eps && zOverlap > 0.01) return { axis: 'x', at: b.x1, from: Math.max(a.z0, b.z0), to: Math.min(a.z1, b.z1) };
  if (Math.abs(a.z1 - b.z0) < eps && xOverlap > 0.01) return { axis: 'z', at: a.z1, from: Math.max(a.x0, b.x0), to: Math.min(a.x1, b.x1) };
  if (Math.abs(b.z1 - a.z0) < eps && xOverlap > 0.01) return { axis: 'z', at: b.z1, from: Math.max(a.x0, b.x0), to: Math.min(a.x1, b.x1) };
  return null;
}

/** S5 — a spoken room word ("the kitchen", "living room") → a room's
    program key: ROOM_LEX types first, then key/type/label matches */
export function roomKeyOf(rooms: readonly (ProgramRoom | SpaceRoom)[], word: string): string | undefined {
  const w = word.toLowerCase().trim();
  if (!w) return undefined;
  const type = ROOM_LEX.find(([re]) => re.test(w))?.[1];
  const keyOf = (r: ProgramRoom | SpaceRoom) => ('key' in r ? r.key : r.id);
  const hit = rooms.find((r) => r.type === type && type)
    ?? rooms.find((r) => keyOf(r) === w || r.type === w)
    ?? rooms.find((r) => r.label.toLowerCase().includes(w) || w.includes(keyOf(r).replace(/-\d+$/, '')) || w.includes(r.type));
  return hit ? keyOf(hit) : undefined;
}

/** the whole building solve: program → rooms → rows → rects →
    partitions + doors → per-room furnishing through the same
    single-room machinery, translated into the building frame. */
function solveBuilding(draft: SpaceDraft, seed: number): SpaceSpec {
  const notes: string[] = [];
  const { dna, unmatched } = dnaFromDraft(draft);
  if (unmatched.length) notes.push(`vibe word(s) with no library anchor — blended on the defaults: ${unmatched.join(', ')}`);
  if (dna.provenance?.promptMaterials?.length) notes.push(`materials named in the ask: ${dna.provenance.promptMaterials.join(', ')}`);
  if (draft.direction) notes.push(`direction "${draft.direction}" — a re-reading of the same ask`);
  if (draft.inspiredBy) notes.push(`inspired by ${draft.inspiredBy} — the design language is translated, never copied`);
  if (draft.surfaces) notes.push(`stated surfaces kept exact: ${Object.entries(draft.surfaces).map(([r, w]) => `${w} ${r}`).join(', ')}`);
  for (const role of ['floor', 'wall', 'ceiling'] as const) {
    const word = draft.surfaces?.[role];
    if (!word) continue;
    const st = statedSurface(word);
    if (st) dna.palette = dna.palette.map((p) => p.role === role ? { ...p, hex: st.color } : p);
    else notes.push(`surface "${word}" (${role}) — no material or color match; the vibe pick stands`);
  }
  const rng = prng(seed ^ hashString(draft.label));
  let ids = 0;
  const id = (p: string) => `${p}-${++ids}`;

  const prog = programFromDraft(draft);
  if (!prog)
    return { version: 1, seed, intent: draft.label, scope: 'building', draft, program: { rooms: [] }, furnishing: [], dna, surfaces: draft.surfaces, site: draft.site, buildState: 'needs_input', buildNotes: ['the ask names a building but no buildable program — no room types resolved', ...notes] };
  notes.push(...prog.notes);

  const interiors = prog.rooms.filter((r) => !r.outdoor);
  const outdoors = prog.rooms.filter((r) => r.outdoor);

  // ── level assignments: every level fills one shared envelope.
  //    Natural spans first (rooms sized by their RoomDef), then a
  //    second pass stretches each level to the envelope — hubs and
  //    last rooms absorb the slack, honestly declared. ──
  const levelIds = [...new Set(interiors.map((r) => r.level))].sort((a, b) => a - b);
  // lofts are mezzanines laid over their carrier, not row members —
  // they never enter layRooms; their rect is derived from the carrier
  const perLevel = new Map<number, ProgramRoom[]>();
  const natural = new Map<number, { w: number; d: number }>();
  const hubRank = (r: ProgramRoom) => (r.key === 'main' || r.key === 'primary' ? 0 : r.type === 'corridor' ? 0 : 1);
  for (const l of levelIds) {
    const lr = interiors.filter((r) => r.level === l && r.type !== 'loft').sort((a, b) => hubRank(a) - hubRank(b));
    if (!lr.length) continue;
    perLevel.set(l, lr);
    const ws = lr.map((r) => roomFootprint(r.type));
    if (lr.length === 1) natural.set(l, { w: ws[0][0], d: ws[0][1] });
    else {
      const sp = rowSplit(lr);
      const sumW = (rs: ProgramRoom[]) => rs.reduce((s, r) => s + roomFootprint(r.type)[0], 0);
      const maxD = (rs: ProgramRoom[]) => Math.max(...rs.map((r) => roomFootprint(r.type)[1]), 0);
      natural.set(l, sp.chain
        ? { w: sp.chain.reduce((s, r) => s + roomFootprint(r.type)[0], 0), d: maxD(sp.chain) }
        : { w: Math.max(ws[0][0], sumW(sp.north), sumW(sp.south)), d: maxD(sp.north) + ws[0][1] + maxD(sp.south) });
    }
  }
  const W = round1(Math.max(...[...natural.values()].map((s) => s.w)));
  const D = round1(Math.max(...[...natural.values()].map((s) => s.d)));
  const rects = new Map<string, Rect>();
  for (const l of perLevel.keys()) {
    const laid = layRooms(perLevel.get(l)!, W, D);
    if (laid.note) notes.push(laid.note);
    for (const [k, r] of laid.rects) rects.set(k, r);
  }
  // a loft room claims the north part of its carrier's footprint —
  // the slab itself is carved under "floors" below
  for (const loft of interiors.filter((r) => r.type === 'loft')) {
    const carrier = interiors.find((r) => r.stair) ?? interiors[0];
    const cr = rects.get(carrier.key);
    if (cr) rects.set(loft.key, { x0: cr.x0, z0: cr.z0, x1: cr.x1, z1: cr.z0 + Math.min(rectD(cr) * 0.55, 2.6) });
  }

  // level heights: ground storey takes the tallest ground room; an
  // upper level stacks its own ceiling on top; a lone loft is a
  // mezzanine inside a taller main volume, not a full storey
  const ceilingOf = (r: ProgramRoom) => {
    const def = ROOM_DEFS[r.type] ?? ROOM_DEFS.room;
    return round1(draft.ceilingM ?? Math.min(6, Math.max(2.4, def.ceiling + (dna.formality - 0.4) * 0.4)));
  };
  const groundCeilings = (perLevel.get(0) ?? []).map((r) => ceilingOf(r));
  const H0 = round1(Math.max(...groundCeilings, 2.4));
  const fullStorey = levelIds.includes(1) && interiors.filter((r) => r.level === 1).some((r) => r.type !== 'loft');
  const loftOnly = levelIds.includes(1) && !fullStorey;
  const H1 = fullStorey ? round1(Math.max(...(perLevel.get(1) ?? []).map((r) => ceilingOf(r)), 2.4)) : 0;
  // a mezzanine grows the main volume: the loft slab sits at 0.58·H so
  // both halves keep real headroom
  const H = loftOnly ? round1(Math.max(H0 * 1.8, 4.4)) : round1(H0 + H1);
  const loftY = loftOnly ? round1(H * 0.58) : H0;
  const levelHeights: Record<number, number> = { 0: 0 };
  if (fullStorey) levelHeights[1] = H0;
  if (loftOnly) levelHeights[1] = loftY;
  // the vertical span a room on this level occupies — a loft's is the
  // space above its slab inside the tall volume, not a full storey
  const spanH = (lev: number) => lev ? (fullStorey ? H1 : round1(H - loftY)) : (loftOnly ? H : H0);
  if (loftOnly) notes.push(`the main volume rises to ${H} m so the loft keeps ${round1(H - loftY)} m of headroom`);

  // ── S5 move-partition: "slide the kitchen wall toward the living
  //    room" — shift a shared edge BEFORE walls + furnishing derive
  //    from it. The two rooms resize in place; nothing else re-lays.
  for (const e of draft.edits ?? []) if (e.kind === 'move-partition') {
    const ka = roomKeyOf(prog.rooms, e.a);
    const ra = ka ? rects.get(ka) : undefined;
    if (!ka || !ra) { notes.push(`move-partition — there's no ${e.a} wall to slide`); continue; }
    const kb = e.b ? roomKeyOf(prog.rooms, e.b)
      : prog.rooms.find((r) => r.key !== ka && rects.get(r.key) && sharedEdge(ra, rects.get(r.key)!))?.key;
    const rb = kb ? rects.get(kb) : undefined;
    const edge = ra && rb ? sharedEdge(ra, rb) : null;
    if (!edge || !rb || !kb) { notes.push(`the ${e.a} doesn't share a wall${e.b ? ` with the ${e.b}` : ''} — nothing slid`); continue; }
    // delta > 0 pushes the wall toward room B — A grows, B shrinks
    const aRoom = prog.rooms.find((r) => r.key === ka)!, bRoom = prog.rooms.find((r) => r.key === kb)!;
    if (edge.axis === 'x') {
      const west = Math.abs(ra.x1 - edge.at) < 0.02 ? ra : rb, east = west === ra ? rb : ra;
      const sgn = east === rb ? 1 : -1;              // wall moves toward B
      const at = +Math.min(Math.max(edge.at + e.delta * sgn, west.x0 + 1.8), east.x1 - 1.8).toFixed(2);
      west.x1 = at; east.x0 = at;
    } else {
      const north = Math.abs(ra.z1 - edge.at) < 0.02 ? ra : rb, south = north === ra ? rb : ra;
      const sgn = south === rb ? 1 : -1;
      const at = +Math.min(Math.max(edge.at + e.delta * sgn, north.z0 + 1.8), south.z1 - 1.8).toFixed(2);
      north.z1 = at; south.z0 = at;
    }
    notes.push(`the ${aRoom.label} wall slid toward the ${bRoom.label}`);
  }

  // ── partitions: every shared edge between same-level rooms is a
  //    real interior wall; a required adjacency cuts a door ──
  const partitions: SpacePartition[] = [];
  const doorsByPair = new Map<string, { openPlan?: boolean }>();
  for (const r of prog.rooms) {
    if (!r.adjacent || r.outdoor) continue;
    const a = prog.rooms.find((x) => x.key === r.adjacent);
    if (!a) { notes.push(`${r.label} — its named neighbor "${r.adjacent}" doesn't exist in the program`); continue; }
    doorsByPair.set([a.key, r.key].sort().join('|'), { openPlan: r.openPlan });
  }
  for (const l of levelIds) {
    const lr = perLevel.get(l) ?? [];
    for (let i = 0; i < lr.length; i++) for (let j = i + 1; j < lr.length; j++) {
      const a = lr[i], b = lr[j];
      const ra = rects.get(a.key)!, rb = rects.get(b.key)!;
      const edge = sharedEdge(ra, rb);
      if (!edge) continue;
      const pair = doorsByPair.get([a.key, b.key].sort().join('|'));
      const openings: SpacePartition['openings'] = [];
      if (pair) {
        const span = edge.to - edge.from;
        const w = pair.openPlan ? Math.min(2.6, span - 0.8) : 0.92;
        // a leaf door sits toward the edge's end — like a real hotel
        // room's entry — leaving the wall clear for the bed/sofa;
        // a wide pass opening keeps the middle
        const center = pair.openPlan
          ? edge.from + span / 2 + (rng() - 0.5) * Math.max(0, span - w - 1.2) * 0.5
          : edge.from + Math.min(span * 0.3, 1.3) + rng() * 0.25;
        openings.push({ id: id('d'), center: +center.toFixed(2), width: +Math.max(0.86, w).toFixed(2), height: 2.1 });
      }
      partitions.push({ id: id('pt'), ...edge, level: l, between: [a.key, b.key], openings });
    }
  }
  // required adjacencies that never met — honest report. A loft
  // meets its carrier through the stair, never through a wall door.
  for (const r of prog.rooms) {
    if (!r.adjacent || r.outdoor || r.type === 'loft') continue;
    const a = prog.rooms.find((x) => x.key === r.adjacent)!;
    const ra = rects.get(a.key), rb = rects.get(r.key);
    if (!ra || !rb || !sharedEdge(ra, rb))
      notes.push(`${r.label} could not reach its ${a.label} — they didn't solve flush; it's reported, not faked`);
  }

  // ── S5 open-plan: "open the kitchen to the living room" — widen
  //    the shared wall's door into a pass BEFORE circulation and the
  //    per-room furnishing solves read it ──
  for (const e of draft.edits ?? []) if (e.kind === 'open-plan') {
    const ka = roomKeyOf(prog.rooms, e.a);
    const kb = e.b ? roomKeyOf(prog.rooms, e.b) : (prog.rooms.find((r) => r.key === 'main' || r.key === 'primary')?.key ?? interiors[0]?.key);
    const pt = ka && kb ? partitions.find((p) => p.between.includes(ka) && p.between.includes(kb)) : undefined;
    if (pt) {
      const span = pt.to - pt.from;
      const w = Math.min(2.6, span - 0.8);
      if (w < 0.9) notes.push(`the ${e.a} wall is too short to open — the door stands`);
      else {
        pt.openings = [{ id: pt.openings[0]?.id ?? id('d'), center: +((pt.from + pt.to) / 2).toFixed(2), width: +w.toFixed(2), height: 2.1 }];
        notes.push(`the ${e.a} opened to the ${e.b ?? 'main room'} — a ${w.toFixed(1)} m pass replaces the door`);
      }
    } else notes.push(`the ${e.a} doesn't share a wall with the ${e.b ?? 'main room'} here — nothing opened`);
  }

  // ── level-1 floors + stairs ──
  // A stair is a furnishing-like placement climbing a real ramp; the
  // upper slab is carved around its footprint so the top step meets
  // walkable floor. stairRuns feed the spec; the walk sampler turns
  // them into ground.
  const floors: NonNullable<SpaceShell['floors']> = [];
  const stairRuns: NonNullable<SpaceShell['stairs']> = [];
  const stairLen = FURNISH.stair.size[2], stairW = FURNISH.stair.size[0];
  if (fullStorey) {
    // the stair: inside the stair-carrying room, climbing north so its
    // top lands inside the level-1 corridor. The carrier keeps its
    // whole run: pick the top's z inside the corridor's z-band ∩ a
    // level-0 room that can hold the run south of it.
    const corridor = interiors.find((r) => r.type === 'corridor' && r.level === 1);
    const corr = corridor ? rects.get(corridor.key)! : undefined;
    if (corridor && corr) {
      const runLen = stairLen + 0.3;
      let placedStair = false;
      for (const carrier of perLevel.get(0) ?? []) {
        const cr = rects.get(carrier.key)!;
        // two climbs tried, north-then-south — the stair's top must sit
        // inside the corridor's z-band while its whole run stays inside
        // the carrier room (a furnishing never crosses a wall)
        let topLo = Math.max(corr.z0 + 0.4, cr.z0 + 0.4);
        let topHi = Math.min(corr.z1 - 0.4, cr.z1 - 0.4 - runLen);
        let dir: [number, number] = [0, -1];
        let topZ = 0;
        if (topHi >= topLo) topZ = (topLo + topHi) / 2;
        else {
          topLo = Math.max(corr.z0 + 0.4, cr.z0 + 0.4 + runLen);
          topHi = Math.min(corr.z1 - 0.4, cr.z1 - 0.4);
          if (topHi < topLo) continue;
          topZ = (topLo + topHi) / 2;
          dir = [0, 1];
        }
        const sx = Math.max(corr.x0 + 0.7, cr.x0 + 0.6);
        stairRuns.push(dir[1] === -1
          ? { room: carrier.key, x0: sx - stairW / 2 - 0.15, z0: topZ - 0.2, x1: sx + stairW / 2 + 0.15, z1: topZ + runLen, top: [sx, topZ], slabY: H0, dir }
          : { room: carrier.key, x0: sx - stairW / 2 - 0.15, z0: topZ - runLen, x1: sx + stairW / 2 + 0.15, z1: topZ + 0.2, top: [sx, topZ], slabY: H0, dir });
        placedStair = true;
        break;
      }
      if (!placedStair) notes.push('the stair found no run inside one room that lands in the upper corridor — the upper floor is reachable only in plan, not on foot');
      // the slab covers the envelope minus the stair hole
      const hole = stairRuns[0];
      const ex = { x0: -W / 2, z0: -D / 2, x1: W / 2, z1: D / 2 };
      if (hole) {
        const cuts: Rect[] = [
          { x0: ex.x0, z0: ex.z0, x1: hole.x0, z1: ex.z1 },
          { x0: hole.x1, z0: ex.z0, x1: ex.x1, z1: ex.z1 },
          { x0: hole.x0, z0: ex.z0, x1: hole.x1, z1: hole.z0 },
          { x0: hole.x0, z0: hole.z1, x1: hole.x1, z1: ex.z1 },
        ];
        cuts.forEach((c, i) => { if (rectW(c) > 0.01 && rectD(c) > 0.01) floors.push({ ...c, y: H0, id: id(`slab${i}`) }); });
      } else floors.push({ ...ex, y: H0, id: id('slab') });
    }
  } else if (loftOnly) {
    // the loft is a mezzanine: a slab over the north part of the main
    // volume; the stair runs west along the north wall under it and
    // emerges through a hole at its top.
    const carrier = interiors.find((r) => r.stair) ?? (perLevel.get(0) ?? [])[0];
    const cr = rects.get(carrier.key)!;
    const loftRoom = interiors.find((r) => r.type === 'loft');
    const slab: Rect = loftRoom && rects.get(loftRoom.key) ? rects.get(loftRoom.key)! : { x0: cr.x0, z0: cr.z0, x1: cr.x1, z1: cr.z0 + Math.min(rectD(cr) * 0.55, 2.6) };
    const stairZ = cr.z0 + 0.15 + stairW / 2;                 // strip along the north wall
    const footX = cr.x1 - 0.4, topX = footX - stairLen - 0.4; // climbs west
    stairRuns.push({
      room: carrier.key, x0: topX - 0.2, z0: stairZ - stairW / 2 - 0.15, x1: footX + 0.2, z1: stairZ + stairW / 2 + 0.15,
      top: [topX, stairZ], slabY: loftY, dir: [-1, 0],
    });
    const hole = stairRuns[0];
    const cuts: Rect[] = [
      { x0: slab.x0, z0: slab.z0, x1: hole.x0, z1: slab.z1 },
      { x0: hole.x0, z0: hole.z1, x1: hole.x1, z1: slab.z1 },
      { x0: hole.x0, z0: slab.z0, x1: hole.x1, z1: hole.z0 },
      { x0: hole.x1, z0: slab.z0, x1: slab.x1, z1: slab.z1 },
    ];
    cuts.forEach((c, i) => { if (rectW(c) > 0.01 && rectD(c) > 0.01) floors.push({ ...c, y: loftY, id: id(`slab${i}`) }); });
  }

  // ── the shell — exterior walls; openings only where a room's edge
  //    is on the envelope boundary ──
  const openings: SpaceOpening[] = [];
  const edgeOf = (r: Rect): ('north' | 'south' | 'east' | 'west')[] => {
    const out: ('north' | 'south' | 'east' | 'west')[] = [];
    const eps = 0.05;
    if (Math.abs(r.z0 - -D / 2) < eps) out.push('north');
    if (Math.abs(r.z1 - D / 2) < eps) out.push('south');
    if (Math.abs(r.x1 - W / 2) < eps) out.push('east');
    if (Math.abs(r.x0 - -W / 2) < eps) out.push('west');
    return out;
  };
  const spanOf = (r: Rect, side: 'north' | 'south' | 'east' | 'west'): [number, number] =>
    side === 'north' || side === 'south' ? [r.x0 + W / 2, r.x1 + W / 2] : [r.z0 + D / 2, r.z1 + D / 2];
  // the entry: a door on the hub's exterior edge — south preferred,
  // but never a wall whose walkway lands on the stair run
  const hub = prog.rooms.find((r) => r.key === 'main' || r.key === 'primary') ?? interiors[0];
  const hubRect = rects.get(hub.key)!;
  const hubEdges = edgeOf(hubRect);
  const stairIn = stairRuns.filter((s) => s.room === hub.key);
  const stairBox = (s: NonNullable<SpaceShell['stairs']>[number]) => ({ x: (s.x0 + s.x1) / 2, z: (s.z0 + s.z1) / 2, hx: (s.x1 - s.x0) / 2, hz: (s.z1 - s.z0) / 2 });
  {
    const candidates = [...hubEdges].sort((a, b) => (a === 'south' ? -1 : 0) - (b === 'south' ? -1 : 0));
    let lastDoor: SpaceOpening | undefined;
    for (const side of candidates.concat(candidates[0] ? [] : ['south' as const])) {
      const [s0, s1] = spanOf(hubRect, side);
      const center = (s0 + s1) / 2 + (rng() - 0.5) * Math.max(0, s1 - s0 - 3) * 0.4;
      const door: SpaceOpening = { id: id('op'), kind: 'door', wall: side, centerM: +Math.min(Math.max(center, s0 + 0.76), s1 - 0.76).toFixed(2), widthM: 0.92, heightM: 2.1, sillM: 0, glazed: false };
      if (stairIn.some((s) => overlap(openingCorridor(door, W, D), stairBox(s)))) { lastDoor ??= door; continue; }
      openings.push(door);
      break;
    }
    // every edge walked into the stair — the entry still gets cut,
    // and the note says the doorway shares the stairwell's stretch
    if (!openings.some((o) => o.kind === 'door') && lastDoor) {
      openings.push(lastDoor);
      notes.push('the entry walkway crosses the stair run — the plan is honest about it, watch the overlap');
    }
  }
  // windows on exterior edges — the same vocabulary the single-room
  // solve uses, distributed per room so every room reads lit
  const expansive = dna.windows === 'expansive';
  const perRoomWins = dna.windows === 'none' ? 0 : expansive ? 2 : 1;
  const facing = draft.facing;
  for (const room of interiors) {
    const rc = rects.get(room.key)!;
    const lev = room.level;
    const y0 = levelHeights[lev] ?? 0;
    const ext = edgeOf(rc);
    const ordered = facing ? [...ext].sort((a, b) => (a === facing ? -1 : 0) - (b === facing ? -1 : 0)) : ext;
    let count = perRoomWins;
    // the stated facing takes the whole glazing budget — "facing east"
    // means the east wall is the glazed one (expansive → per edge, plus
    // a second bay when the span allows)
    for (const side of ordered) {
      if (count <= 0 && !(facing && side === facing)) break;
      const [s0, s1] = spanOf(rc, side);
      const span = s1 - s0;
      const n = (facing && side === facing) ? Math.max(1, Math.min(3, Math.floor(span / 2.4))) : 1;
      for (let i = 0; i < n && (count > 0 || (facing && side === facing)); i++) {
        const winW = facing && side === facing ? Math.min(2.0, span / n - 0.4) : expansive ? 1.6 : 1.2;
        const u = n === 1 ? 0.5 : (i + 1) / (n + 1);
        const center = +Math.min(Math.max(s0 + span * u + (rng() - 0.5) * 0.4, s0 + winW / 2 + 0.4), s1 - winW / 2 - 0.4).toFixed(2);
        if (center - winW / 2 < s0 + 0.2 || center + winW / 2 > s1 - 0.2) continue;
        if (openings.some((o) => o.wall === side && Math.abs(o.centerM - center) < (o.widthM + winW) / 2 + 0.2)) continue;
        openings.push({
          id: id('op'), kind: 'window', wall: side, centerM: center,
          widthM: +winW.toFixed(2), heightM: expansive ? Math.min(1.8, spanH(lev) - 0.4) : 1.2,
          sillM: round1(y0 + (expansive ? 0.15 : 0.9)), glazed: true,
        });
        count--;
      }
    }
  }
  // outdoor attachments — a rect outside the envelope; the shared
  // exterior edge carries the door out (back patio opens off the back)
  const outdoorRects = new Map<string, Rect>();
  for (const r of outdoors) {
    const a = prog.rooms.find((x) => x.key === r.adjacent);
    const ar = a ? rects.get(a.key) : undefined;
    if (!ar) { notes.push(`${r.label} — no room to attach to; dropped`); continue; }
    const [aw, ad] = roomFootprint('patio');
    // direction words ride with the space's own name — "back patio"
    // goes behind the shell (north), a street terrace in front (south)
    const back = /back|rear|garden|courtyard/.test(r.label) ? 'north' : 'south';
    const side = r.level === 1 ? 'south' : back === 'north' ? (edgeOf(ar).includes('north') ? 'north' : edgeOf(ar)[0] ?? 'north') : (edgeOf(ar).includes('south') ? 'south' : edgeOf(ar)[0] ?? 'south');
    const w = Math.min(aw, rectW(ar)), d = ad;
    const cx = (ar.x0 + ar.x1) / 2;
    const rc: Rect = side === 'north' ? { x0: cx - w / 2, z0: ar.z0 - d, x1: cx + w / 2, z1: ar.z0 }
      : side === 'east' ? { x0: ar.x1, z0: (ar.z0 + ar.z1) / 2 - w / 2, x1: ar.x1 + d, z1: (ar.z0 + ar.z1) / 2 + w / 2 }
      : side === 'west' ? { x0: ar.x0 - d, z0: (ar.z0 + ar.z1) / 2 - w / 2, x1: ar.x0, z1: (ar.z0 + ar.z1) / 2 + w / 2 }
      : { x0: cx - w / 2, z0: ar.z1, x1: cx + w / 2, z1: ar.z1 + d };
    outdoorRects.set(r.key, rc);
    // the door out lives on the shell wall between the two — nudged
    // off any opening already standing on that stretch
    const [s0, s1] = side === 'north' || side === 'south' ? [Math.max(ar.x0, rc.x0) + W / 2, Math.min(ar.x1, rc.x1) + W / 2] : [Math.max(ar.z0, rc.z0) + D / 2, Math.min(ar.z1, rc.z1) + D / 2];
    let center = (s0 + s1) / 2;
    if (openings.some((o) => o.wall === side && Math.abs(o.centerM - center) < (o.widthM + 0.92) / 2 + 0.3))
      center = openings.some((o) => o.wall === side && Math.abs(o.centerM - (s0 + 0.8)) < (o.widthM + 0.92) / 2 + 0.3) ? s1 - 0.8 : s0 + 0.8;
    if (s1 - s0 > 1.0) openings.push({ id: id('op'), kind: 'door', wall: side, centerM: +Math.min(Math.max(center, s0 + 0.5), s1 - 0.5).toFixed(2), widthM: 0.92, heightM: 2.1, sillM: 0, glazed: false });
  }

  // ── S5 — recorded opening edits replay on the envelope BEFORE
  //    per-room furnishing reads them: an added window lands on the
  //    wall it was asked for, corridors keep pace ──
  for (const e of draft.edits ?? []) {
    const err = applyOpeningEdit(openings, W, D, H, e, () => id('op'));
    if (err) notes.push(`edit — ${err}`);
  }

  // ── connectivity: flood from the hub through doored partitions and
  //    the stair — a room left out gets a door cut where a shared wall
  //    allows; a room that can't be reached at all is reported ──
  {
    const reached = new Set<string>([hub.key]);
    const stairUp = stairRuns.length ? interiors.find((r) => r.level === 1 && (r.type === 'corridor' || r.type === 'loft'))?.key : undefined;
    const labelOf = (k: string) => prog.rooms.find((x) => x.key === k)?.label ?? k;
    for (let pass = 0; pass < 40; pass++) {
      let moved = false;
      for (const p of partitions)
        if (p.openings.length && reached.has(p.between[0]) !== reached.has(p.between[1])) { reached.add(p.between[0]); reached.add(p.between[1]); moved = true; }
      if (stairUp && reached.has(stairRuns[0].room) !== reached.has(stairUp)) { reached.add(stairRuns[0].room); reached.add(stairUp); moved = true; }
      if (moved) continue;
      const link = partitions.find((p) => !p.openings.length && reached.has(p.between[0]) !== reached.has(p.between[1]));
      if (!link || link.to - link.from < 1.2) break;
      link.openings.push({ id: id('d'), center: +(link.from + (link.to - link.from) / 2).toFixed(2), width: 0.92, height: 2.1 });
      const inside = link.between.find((k) => !reached.has(k))!, other = link.between.find((k) => reached.has(k))!;
      notes.push(`${labelOf(inside)} couldn't reach its named neighbor — it opens onto the ${labelOf(other)} instead`);
    }
    for (const r of interiors) if (!reached.has(r.key)) notes.push(`${r.label} is sealed off — no door or stair reaches it; reported, not faked`);
  }

  // ── furnish every room through the single-room machinery — the
  //    plan's doors/windows enter as recorded edits so corridors
  //    stay clear by construction (S3 solver, S4 frame) ──
  const allPlaced: SpacePlacement[] = [];
  const specRooms: SpaceRoom[] = [];
  const routedEdits = new Set<SpaceEdit>();
  for (const room of prog.rooms) {
    const rc = rects.get(room.key) ?? outdoorRects.get(room.key);
    if (!rc) continue;
    const w = rectW(rc), d = rectD(rc);
    const lev = room.level;
    const y0 = levelHeights[lev] ?? 0;
    // this room's own openings: shared-wall doors + exterior windows
    const edits: SpaceEdit[] = [];
    for (const p of partitions) {
      if (!p.between.includes(room.key) || p.level !== lev) continue;
      const side = p.axis === 'x' ? (Math.abs(p.at - rc.x0) < 0.05 ? 'west' : 'east') : (Math.abs(p.at - rc.z0) < 0.05 ? 'north' : 'south');
      for (const o of p.openings) {
        const span = p.axis === 'x' ? rectD(rc) : rectW(rc);
        const centerM = o.center - (p.axis === 'x' ? rc.z0 : rc.x0);
        edits.push({ kind: 'add-opening', opening: 'door', wall: side, centerM: Math.min(Math.max(centerM, 0.8), span - 0.8), widthM: o.width, heightM: o.height });
      }
    }
    // exterior openings for this room (shell walls it owns)
    for (const o of openings) {
      const side = o.wall;
      const [s0, s1] = spanOf(rc, side);
      const onEdge = (side === 'north' && Math.abs(rc.z0 - -D / 2) < 0.05) || (side === 'south' && Math.abs(rc.z1 - D / 2) < 0.05)
        || (side === 'east' && Math.abs(rc.x1 - W / 2) < 0.05) || (side === 'west' && Math.abs(rc.x0 - -W / 2) < 0.05);
      if (!onEdge || o.centerM < s0 - 0.01 || o.centerM > s1 + 0.01) continue;
      if (o.sillM >= y0 + spanH(lev) - 0.2) continue;               // opening belongs to another level
      if (o.sillM + 0.05 < y0) continue;
      const span = side === 'north' || side === 'south' ? rectW(rc) : rectD(rc);
      edits.push({ kind: 'add-opening', opening: o.kind, wall: side, centerM: Math.min(Math.max(o.centerM - s0, 0.4), span - 0.4), widthM: o.widthM, heightM: Math.min(o.heightM, spanH(lev) - (o.sillM - y0) - 0.1), sillM: o.sillM - y0 });
    }
    // S5 — recorded furnishing edits route into the room they target:
    // absolute `at`/`from` picks the rect containing it; `room:` names
    // the room; a bare match lands in the room whose zones own the
    // concept (the bar belongs to the bar room); a zone asks the hub.
    {
      const rcx = (rc.x0 + rc.x1) / 2, rcz = (rc.z0 + rc.z1) / 2;
      const contains = (pt?: [number, number]) => !!pt && pt[0] >= rc.x0 - 0.01 && pt[0] <= rc.x1 + 0.01 && pt[1] >= rc.z0 - 0.01 && pt[1] <= rc.z1 + 0.01;
      for (const e of draft.edits ?? []) {
        if (e.kind !== 'move-item' && e.kind !== 'turn-item' && e.kind !== 'scale-item' && e.kind !== 'add-zone') continue;
        const named = e.room ? roomKeyOf(prog.rooms, e.room) : undefined;
        const isZone = e.kind === 'add-zone';
        let target = false;
        if (named) target = room.key === named;
        else if (isZone) target = room.key === hub?.key;
        // a drag carries `from` — it only routes to the item's home
        // room; a drop into another room refuses honestly downstream
        else if (e.from ? contains(e.from) : (e.kind === 'move-item' && e.at && contains(e.at))) target = true;
        else {
          const m = (e as { match?: string }).match ?? '';
          const concept = m ? (FURNISH[m] ? m : furnishingConceptFor(m)) : undefined;
          const owner = concept ? prog.rooms.find((r) => ROOM_DEFS[r.type]?.zones.some((z) => z.c === concept))?.key : undefined;
          target = room.key === (owner ?? hub?.key);
        }
        if (!target) continue;
        routedEdits.add(e);
        const loc = (pt: [number, number]): [number, number] => [+(pt[0] - rcx).toFixed(2), +(pt[1] - rcz).toFixed(2)];
        edits.push(e.kind === 'move-item'
          ? { ...e, at: e.at ? loc(e.at) : undefined, from: e.from ? loc(e.from) : undefined }
          : e.kind === 'turn-item' || e.kind === 'scale-item'
            ? { ...e, from: e.from ? loc(e.from) : undefined }
            : e);
      }
    }
    const sub = validateSpace({
      scope: 'room', label: room.label, kind: draft.kind,
      roomType: room.type,
      roomLabel: room.label,
      vibe: draft.vibe, vibeWeight: draft.vibeWeight, materials: draft.materials,
      sizeM: [round1(w), round1(d)], ceilingM: room.outdoor ? undefined : spanH(lev),
      wants: [], noAutoOpenings: true, edits, bias: draft.bias,
    }, seed ^ hashString(room.key + draft.label));
    const cx = (rc.x0 + rc.x1) / 2, cz = (rc.z0 + rc.z1) / 2;
    const stairHere = stairRuns.filter((s) => s.room === room.key);
    let stairDropped = 0;
    for (const p of sub.furnishing) {
      if (room.type === 'corridor') break;
      // the stairwell is built space — the sub-solver couldn't see
      // it, so anything it put there is honestly dropped, not merged
      const fc = FURNISH[p.concept];
      if (fc && !fc.surface && !fc.hanging && !fc.onWall && stairHere.some((s) =>
        p.transform.position[0] + cx > s.x0 - fc.size[0] / 2 - 0.1 && p.transform.position[0] + cx < s.x1 + fc.size[0] / 2 + 0.1
        && p.transform.position[2] + cz > s.z0 - fc.size[2] / 2 - 0.1 && p.transform.position[2] + cz < s.z1 + fc.size[2] / 2 + 0.1)) { stairDropped++; continue; }
      allPlaced.push({
        ...p,
        roomId: room.key,
        transform: { position: [round1(p.transform.position[0] + cx), round1(p.transform.position[1] + y0), round1(p.transform.position[2] + cz)], yaw: p.transform.yaw },
      });
    }
    if (room.type !== 'corridor') notes.push(...sub.buildNotes.filter((n) => /dropped|moved off/.test(n)).map((n) => `${room.label}: ${n}`));
    if (stairDropped) notes.push(`${room.label}: ${stairDropped} furnishing item${stairDropped > 1 ? 's' : ''} stood in the stairwell — dropped`);
    specRooms.push({
      id: room.key, type: room.type, label: room.label,
      targetAreaM2: round1(w * d), ceilingHeightM: room.outdoor ? 0 : spanH(lev),
      level: lev, rect: { x0: round1(rc.x0), z0: round1(rc.z0), x1: round1(rc.x1), z1: round1(rc.z1) }, outdoor: room.outdoor || undefined,
    });
  }
  // furnishing edits that never found a room to land in — declared
  for (const e of draft.edits ?? [])
    if ((e.kind === 'move-item' || e.kind === 'turn-item' || e.kind === 'scale-item' || e.kind === 'add-zone') && !routedEdits.has(e))
      notes.push(`edit — ${e.kind === 'add-zone' ? 'the cluster' : `the ${e.match}`} found no room to land in`);
  // the stair is a furnishing-like object with a real footprint —
  // registered in the program, rendered by the stair concept (risers
  // scaled to the slab's rise), walked by the floor sampler. The
  // slab's exposed edges get their own drawn railings + colliders
  // (walk.ts openSlabEdges) — no placed railing furniture needed.
  for (const s of stairRuns) {
    const cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2;
    const yaw = Math.atan2(-s.dir[0], -s.dir[1]);
    allPlaced.push({ id: id('f'), concept: 'stair', transform: { position: [round1(cx), 0, round1(cz)], yaw }, params: { rise: s.slabY / 2.6 }, zone: 'stair', roomId: s.room });
  }

  // ── plan police — every floor-solid must sit inside its own room's
  //    rect, out of every door walkway at its level, out of the
  //    stairwell, and off its neighbors. A violator is nudged to a
  //    clear spot inside its room; what can't be nudged is dropped
  //    and declared. The check in spaceProblems reads the same boxes.
  {
    const roomRects = new Map(specRooms.map((r) => [r.id, r.rect!]));
    const walkways: { box: { x: number; z: number; hx: number; hz: number }; y0: number }[] = [];
    // Circulation comes first: a stair connects two rooms, so an upper
    // room's furniture must clear the hole even when its room id differs.
    for (const s of stairRuns) {
      const [dx, dz] = s.dir;
      const span = (dx ? s.x1 - s.x0 : s.z1 - s.z0) - .4;
      walkways.push({ box: stairBox(s), y0: s.slabY });
      for (const [offset, y0] of [[.4, s.slabY], [-span - .4, 0]]) {
        walkways.push({ box: { x: s.top[0] + dx * offset, z: s.top[1] + dz * offset, hx: .45, hz: .45 }, y0 });
      }
    }
    for (const d of openings.filter((o) => o.kind === 'door')) walkways.push({ box: openingCorridor(d, W, D), y0: d.sillM });
    for (const pt of partitions) {
      const y0 = levelHeights[pt.level] ?? 0;
      for (const o of pt.openings) for (const box of partitionCorridors(pt, o, roomRects)) walkways.push({ box, y0 });
    }
    const isFloor = (p: SpacePlacement) => { const f = FURNISH[p.concept]; return !!f && !f.surface && !f.hanging && !f.onWall; };
    const boxFor = (p: SpacePlacement, x: number, z: number) => { const f = FURNISH[p.concept]; return boxOf(x, z, (p.params?.span as number) ?? f.size[0], f.size[2], p.transform.yaw); };
    const taken: { b: Box; y: number }[] = [];
    const clears = (p: SpacePlacement, x: number, z: number): boolean => {
      const b = boxFor(p, x, z), rr = roomRects.get(p.roomId!), y = p.transform.position[1];
      if (rr && !(b.x - b.hx >= rr.x0 - 0.01 && b.x + b.hx <= rr.x1 + 0.01 && b.z - b.hz >= rr.z0 - 0.01 && b.z + b.hz <= rr.z1 + 0.01)) return false;
      if (!walkways.every((w) => Math.abs(y - w.y0) > 1.2 || !overlap(w.box, b))) return false;
      if (stairRuns.some((s) => s.room === p.roomId && overlap(stairBox(s), b, -0.05))) return false;
      return taken.every((t) => Math.abs(t.y - y) > 1.0 || !overlap(t.b, b, 0.01));
    };
    let moved = 0, droppedCount = 0;
    const kept: SpacePlacement[] = [];
    for (const p of allPlaced) {
      if (!isFloor(p) || p.zone === 'stair' || !roomRects.has(p.roomId ?? '')) { kept.push(p); continue; }
      const [px, py, pz] = p.transform.position;
      if (clears(p, px, pz)) { taken.push({ b: boxFor(p, px, pz), y: py }); kept.push(p); continue; }
      // nudge search — a small deterministic fan inside the room rect
      let rescuedAt: [number, number] | undefined;
      const rr = roomRects.get(p.roomId!)!, fc = FURNISH[p.concept];
      outer: for (const rad of [0.3, 0.6, 1.0, 1.5, 2.0])
        for (const a of [0, 45, 90, 135, 180, 225, 270, 315]) {
          const nx = Math.min(Math.max(px + Math.cos((a * Math.PI) / 180) * rad, rr.x0 + fc.size[0] / 2 + 0.05), rr.x1 - fc.size[0] / 2 - 0.05);
          const nz = Math.min(Math.max(pz + Math.sin((a * Math.PI) / 180) * rad, rr.z0 + fc.size[2] / 2 + 0.05), rr.z1 - fc.size[2] / 2 - 0.05);
          if (clears(p, round1(nx), round1(nz))) { rescuedAt = [round1(nx), round1(nz)]; break outer; }
        }
      if (rescuedAt) {
        p.transform.position = [round1(rescuedAt[0]), py, round1(rescuedAt[1])];
        taken.push({ b: boxFor(p, rescuedAt[0], rescuedAt[1]), y: py });
        kept.push(p); moved++;
      } else droppedCount++;
    }
    if (moved) notes.push(`${moved} furnishing item${moved > 1 ? 's' : ''} nudged to clear a doorway or the stairwell`);
    if (droppedCount) notes.push(`${droppedCount} furnishing item${droppedCount > 1 ? 's' : ''} could not stand honestly — dropped rather than left blocking`);
    allPlaced.length = 0;
    allPlaced.push(...kept);
  }

  const levels = levelHeights[1] !== undefined ? 2 : 1;
  const shell: SpaceShell = {
    widthM: W, depthM: D, heightM: H, wallThicknessM: 0.15,
    orientationDeg: { north: 0, east: 90, south: 180, west: 270 }[draft.facing ?? 'south'],
    ceilingCharacter: dna.ceilingCharacter, openings,
    partitions: partitions.length ? partitions : undefined,
    levels, levelHeightsM: levelHeights, floors: floors.length ? floors : undefined,
    stairs: stairRuns.length ? stairRuns : undefined,
    roof: /alpine-lodge|cozy|rustic-farmhouse|enchanted|monastic|kyoto/.test(dna.vibeBlend.map((b) => b.vibe).join(' ')) || /cabin|lodge|chalet/.test(draft.building ?? '') ? 'pitched' : 'flat',
  };
  if (draft.site) notes.push(`sited ${/^a|an|the/.test(draft.site) ? draft.site : `on a ${draft.site}`} — the massing reads it in the exterior; the terrain itself is S6`);
  return {
    version: 1, seed, intent: draft.label, scope: 'building', draft,
    program: { rooms: specRooms }, shell, furnishing: allPlaced, dna,
    surfaces: draft.surfaces, site: draft.site,
    buildState: 'built', buildNotes: notes,
  };
}

// ══ verification — the plausibility asserts (§10.5) ══════════
export function spaceProblems(spec: SpaceSpec): string[] {
  const problems: string[] = [];
  if (!spec.shell) return problems;
  const { widthM: W, depthM: D, openings } = spec.shell;
  const doors = openings.filter((o) => o.kind === 'door');
  if (!doors.length) problems.push('no door — the room is unreachable');
  for (const d of doors) if (d.widthM < 0.8) problems.push(`door ${d.id} clear width ${d.widthM}m < 0.8m`);
  for (const o of openings) if (!WALL_SIDES.includes(o.wall)) problems.push(`opening ${o.id} on a non-wall`);
  // openings can't share a stretch of wall — an edited plan is held
  // to the same standard as a generated one
  for (let i = 0; i < openings.length; i++) for (let j = i + 1; j < openings.length; j++) {
    const a = openings[i], b = openings[j];
    if (a.wall === b.wall && Math.abs(a.centerM - b.centerM) < (a.widthM + b.widthM) / 2)
      problems.push(`openings ${a.id} and ${b.id} overlap on the ${a.wall} wall`);
  }
  // the door corridor must stay clear ≥0.9m wide into the room —
  // the same box the solver reserved, so the check and the build
  // agree. Items on another level can't block a walkway; partition
  // doors carry the same obligation as shell doors.
  for (const d of doors) {
    const corr = openingCorridor(d, W, D);
    for (const p of spec.furnishing) {
      const fc = FURNISH[p.concept];
      if (!fc || fc.surface || fc.hanging || fc.onWall || p.zone === 'stair') continue;
      if (p.transform.position[1] - d.sillM > 1.2) continue;         // different storey
      const b = boxOf(p.transform.position[0], p.transform.position[2], (p.params?.span as number) ?? fc.size[0], fc.size[2], p.transform.yaw);
      if (overlap(corr, b)) problems.push(`walkway from ${d.id} blocked by ${p.concept} <0.9m`);
    }
  }
  const heights = spec.shell.levelHeightsM ?? {};
  const rectMap = new Map(spec.program.rooms.filter((r) => r.rect).map((r) => [r.id, r.rect!]));
  for (const pt of spec.shell.partitions ?? []) {
    const y0 = heights[pt.level] ?? 0;
    for (const o of pt.openings) {
      if (o.width < 0.8) problems.push(`partition door ${o.id} clear width ${o.width}m < 0.8m`);
      for (const corr of partitionCorridors(pt, o, rectMap))
        for (const p of spec.furnishing) {
          const fc = FURNISH[p.concept];
          if (!fc || fc.surface || fc.hanging || fc.onWall || p.zone === 'stair') continue;
          if (Math.abs(p.transform.position[1] - y0) > 1.2) continue;
          const b = boxOf(p.transform.position[0], p.transform.position[2], (p.params?.span as number) ?? fc.size[0], fc.size[2], p.transform.yaw);
          if (overlap(corr, b)) problems.push(`walkway from ${o.id} blocked by ${p.concept} <0.9m`);
        }
    }
  }
  // reachability — every interior room must connect to the entry
  // through doors or a real stair
  const planRooms = spec.program.rooms.filter((r) => !r.outdoor);
  if (planRooms.length > 1) {
    const reached = new Set<string>([planRooms.find((r) => r.id === 'main' || r.id === 'primary')?.id ?? planRooms[0].id]);
    // an annex joins the graph through its shell door, not a partition
    for (const r of planRooms)
      if (r.annex && spec.shell.openings.some((o) => o.kind === 'door' && o.wall === r.annexSide)) reached.add(r.id);
    for (let pass = 0; pass < 40; pass++) {
      let grew = false;
      for (const p of spec.shell.partitions ?? [])
        if (p.openings.length && reached.has(p.between[0]) !== reached.has(p.between[1])) { reached.add(p.between[0]); reached.add(p.between[1]); grew = true; }
      for (const s of spec.shell.stairs ?? []) {
        const up = planRooms.find((r) => r.level === 1 && r.rect && s.top[0] >= r.rect.x0 - 0.05 && s.top[0] <= r.rect.x1 + 0.05 && s.top[1] >= r.rect.z0 - 0.05 && s.top[1] <= r.rect.z1 + 0.05);
        if (up && reached.has(s.room) !== reached.has(up.id)) { reached.add(s.room); reached.add(up.id); grew = true; }
      }
      if (!grew) break;
    }
    for (const r of planRooms) if (!reached.has(r.id)) problems.push(`${r.label} unreachable — no door or stair connects it`);
  }
  // furnishing pairwise overlap + containment — elevated items
  // (y>0.3) ride on surfaces; floor solids are checked in plan. In a
  // building the footprint is the union of room rects — a patio's
  // chairs live outside the shell honestly.
  const roomRects = spec.program.rooms.map((r) => r.rect).filter((r): r is NonNullable<typeof r> => !!r);
  const insidePlan = (b: Box) => roomRects.length
    ? roomRects.some((r) => b.x - b.hx >= r.x0 - 0.01 && b.x + b.hx <= r.x1 + 0.01 && b.z - b.hz >= r.z0 - 0.01 && b.z + b.hz <= r.z1 + 0.01)
    : Math.abs(b.x) + b.hx <= W / 2 + 0.01 && Math.abs(b.z) + b.hz <= D / 2 + 0.01;
  const solids = spec.furnishing.filter((p) => { const f = FURNISH[p.concept]; return f && !f.surface && !f.hanging && !f.onWall && p.transform.position[1] < 0.3; });
  for (let i = 0; i < solids.length; i++) {
    const a = solids[i], fa = FURNISH[a.concept];
    const ba = boxOf(a.transform.position[0], a.transform.position[2], (a.params?.span as number) ?? fa.size[0], fa.size[2], a.transform.yaw);
    if (!insidePlan(ba))
      problems.push(`${a.concept} escapes the footprint`);
    for (let j = i + 1; j < solids.length; j++) {
      const c = solids[j], fcj = FURNISH[c.concept];
      const bc = boxOf(c.transform.position[0], c.transform.position[2], (c.params?.span as number) ?? fcj.size[0], fcj.size[2], c.transform.yaw);
      if (overlap(ba, bc, -0.02)) problems.push(`${a.concept} and ${c.concept} interpenetrate`);
    }
  }
  return problems;
}

// ══ live edits — the person speaks, the room re-solves (Phase 5) ══

/** fold a shell edit into the spec's draft and re-validate — the
    same solver + seed re-runs, so a footprint change reflows every
    placement honestly: bound entities stay bound, what no longer
    fits lands in buildNotes, and the added window survives because
    it's recorded on the draft. Returns an error and NO spec when the
    edit can't land — never a half-applied state. */
export function applySpaceEdit(spec: SpaceSpec, edit: SpaceEdit): { spec?: SpaceSpec; note?: string; error?: string } {
  if (!spec.shell) return { error: 'no built room to edit — the ask is still a record' };
  if (!spec.draft) return { error: 'this room has no editable draft — it was built before live edits' };
  const { widthM: W, depthM: D, heightM: H } = spec.shell;
  const draft: SpaceDraft = { ...spec.draft, edits: [...(spec.draft.edits ?? [])] };
  switch (edit.kind) {
    case 'resize': {
      let w = W, d = D;
      if (edit.sizeM) [w, d] = edit.sizeM;
      else {
        const wf = edit.widthFactor ?? edit.factor ?? 1, df = edit.depthFactor ?? edit.factor ?? 1;
        w = W * wf; d = D * df;
        if (edit.areaFactor) { const f = Math.sqrt(edit.areaFactor); w = W * f; d = D * f; }
        if (edit.areaM2) { const a = Math.max(w * d, 1); const f = Math.sqrt(edit.areaM2 / a); w = W * f; d = D * f; }
      }
      // the room's real floor and cap — an out-of-range ask is
      // invalid and rejects, not silently repaired (contract 1)
      const area = w * d;
      if (area < 6) return { error: `the room can't shrink under 6 m² — ${w.toFixed(1)}×${d.toFixed(1)} m asked` };
      if (area > 400) return { error: `a single room caps at 400 m² — ${w.toFixed(1)}×${d.toFixed(1)} m asked` };
      // keep the draft's stated intent intact — only dimensions change
      draft.sizeM = [Math.round(w * 10) / 10, Math.round(d * 10) / 10];
      draft.areaM2 = undefined;
      break;
    }
    case 'ceiling':
      draft.ceilingM = edit.heightM ?? Math.round(H * (edit.factor ?? 1) * 10) / 10;
      break;
    case 'add-opening': case 'resize-opening': case 'move-opening':
      draft.edits!.push(edit);
      break;
    case 'surface':
      draft.surfaces = { ...draft.surfaces, [edit.role]: edit.value };
      break;
    // ── S5 furnishing ops — recorded, replayed by the solver ──
    case 'move-item': case 'turn-item': case 'scale-item': {
      const target = spec.furnishing.find((p) => p.id === edit.match || p.concept === edit.match || p.concept === furnishingConceptFor(edit.match));
      if (!target) return { error: `there's no ${edit.match} here to ${edit.kind === 'move-item' ? 'move' : edit.kind === 'turn-item' ? 'turn' : 'resize'}` };
      // a repeat op on the same referent replaces, never stacks
      draft.edits = draft.edits!.filter((e) => !(e.kind === edit.kind && 'match' in e && e.match === edit.match));
      draft.edits!.push(edit);
      break;
    }
    case 'add-zone':
      draft.edits!.push(edit);
      break;
    case 'swap-material': {
      // rewrite stated surfaces + the prompt-material trail so the
      // swap is one fact, everywhere; the resolved roles swap at
      // resolution time through dna.materialSwaps
      if (spec.dna.materialSet.every((m) => m !== edit.from)
        && !Object.values(resolveMaterialSet(spec.dna.materialSet, spec.program.rooms[0]?.type, spec.dna.warmth, spec.dna.formality)).includes(edit.from)
        && !Object.values(spec.surfaces ?? {}).some((w) => statedSurface(w)?.materialId === edit.from))
        return { error: `there's no ${edit.from.replace(/-/g, ' ')} here to swap` };
      if (!MATERIAL_LIBRARY[edit.to]) return { error: `${edit.to} isn't a material the library knows` };
      draft.edits = draft.edits!.filter((e) => e.kind !== 'swap-material' || e.from !== edit.from);
      draft.edits!.push(edit);
      draft.materials = draft.materials?.map((m) => (m === edit.from ? edit.to : m));
      for (const role of ['floor', 'wall', 'ceiling'] as const)
        if (draft.surfaces?.[role] && statedSurface(draft.surfaces[role]!)?.materialId === edit.from)
          draft.surfaces = { ...draft.surfaces, [role]: edit.to.replace(/-/g, ' ') };
      break;
    }
    case 'open-plan': case 'move-partition': {
      const ka = roomKeyOf(spec.program.rooms, edit.a);
      if (!ka) return { error: `there's no ${edit.a} here to open` };
      const kb = edit.b ? roomKeyOf(spec.program.rooms, edit.b) : undefined;
      const pt = (spec.shell.partitions ?? []).find((p) => p.between.includes(ka) && (!kb || p.between.includes(kb)));
      if (!pt) return { error: `the ${edit.a} doesn't share a wall with the ${edit.b ?? 'main room'} here` };
      draft.edits = draft.edits!.filter((e) => e.kind !== edit.kind || e.a !== edit.a);
      draft.edits!.push(edit);
      break;
    }
    case 'add-level': {
      if ((spec.shell.levels ?? 1) > 1 || spec.shell.levelHeightsM?.[1] !== undefined)
        return { error: 'the plan already has an upper level' };
      draft.edits!.push(edit);
      break;
    }
    case 'build-at': {
      // an annex needs a shell-wall gap for its door — checked now so
      // the ask rejects before the graft, never after
      const span = (s: WallSide) => (s === 'north' || s === 'south' ? W : D);
      const side: WallSide = /\b(front|street|entrance|south)\b/.test(edit.at ?? '') ? 'south'
        : /\b(left|west)\b/.test(edit.at ?? '') ? 'west'
        : /\b(right|east)\b/.test(edit.at ?? '') ? 'east' : 'north';
      if (placeCenter(spec.shell.openings, side, span(side) / 2, 0.92, span(side)) == null)
        return { error: `no gap on the ${side} wall for the ${edit.label}'s door` };
      draft.edits!.push(edit);
      break;
    }
  }
  const next = validateSpace(draft, spec.seed);
  if (!next.shell) return { error: next.buildNotes[0] ?? 'the edit left no buildable room' };
  // entity bindings ride across the re-solve — "the fireplace" the
  // person named keeps pointing at the fireplace after a resize; a
  // placement that no longer fits is reported in buildNotes instead
  for (const b of spec.furnishing.filter((p) => p.entityId)) {
    const spot = next.furnishing.find((p) => p.concept === b.concept && !p.entityId);
    if (spot) spot.entityId = b.entityId;
  }
  // opening-planning failures are stated during replay; anything left
  // as a build note the intent layer also says out loud
  const missed = next.buildNotes.filter((n) => /could not apply/.test(n));
  return { spec: next, note: describeSpaceEdit(spec, next, edit), error: missed.length ? `applied; ${missed[0]}` : undefined };
}

/** the readback for a landed edit — what changed, measured against
    the previous spec. The same intent that failed pushes a
    "spec edit rejected — <reason>" event; never a silent skip. */
function describeSpaceEdit(before: SpaceSpec, after: SpaceSpec, edit: SpaceEdit): string {
  const dims = (s: SpaceSpec) => s.shell ? `${s.shell.widthM}×${s.shell.depthM}×${s.shell.heightM} m` : '';
  switch (edit.kind) {
    case 'resize': return `room resized — ${dims(before)} → ${dims(after)}`;
    case 'ceiling': return `ceiling ${before.shell!.heightM} m → ${after.shell!.heightM} m`;
    case 'add-opening': return `added a ${edit.opening}${edit.wall ? ` on the ${edit.wall} wall` : ''}`;
    case 'resize-opening': return `${edit.opening}s resized`;
    case 'move-opening': return `moved the ${edit.opening}${edit.wall ? ` to the ${edit.wall} wall` : ''}`;
    case 'surface': return `${edit.role} → ${edit.value}`;
    case 'move-item': case 'turn-item': case 'scale-item': {
      // placement ids remint per room on a re-solve — the same match
      // order applySpaceEdit's matchPl uses: a `from` fingerprint
      // pins the piece, then concept, then id. After the edit the
      // correspondent is the same concept in the same room.
      const matchIn = (spec: SpaceSpec) => {
        if (edit.from) {
          const pinned = spec.furnishing.find((p) => Math.abs(p.transform.position[0] - edit.from![0]) < 0.03 && Math.abs(p.transform.position[2] - edit.from![1]) < 0.03);
          if (pinned) return pinned;
        }
        return spec.furnishing.find((p) => p.concept === edit.match || p.concept === furnishingConceptFor(edit.match) || p.id === edit.match);
      };
      const pl0 = matchIn(before);
      const pl1 = pl0 && (after.furnishing.find((p) => p.concept === pl0.concept && p.roomId === pl0.roomId) ?? matchIn(after));
      const label = pl0?.concept.replace(/-/g, ' ') ?? edit.match;
      const moved = !!pl1 && (Math.abs(pl1!.transform.position[0] - pl0!.transform.position[0]) > 0.01
        || Math.abs(pl1!.transform.position[2] - pl0!.transform.position[2]) > 0.01
        || Math.abs(pl1!.transform.yaw - pl0!.transform.yaw) > 0.01
        || (pl1!.params?.scale ?? 1) !== (pl0!.params?.scale ?? 1));
      if (!moved) return `the ${label} couldn't ${edit.kind === 'move-item' ? 'move' : edit.kind === 'turn-item' ? 'turn' : 'resize'} — it stayed put`;
      return edit.kind === 'move-item' ? `moved the ${label}${edit.to ? ` to the ${edit.to}` : ''}`
        : edit.kind === 'turn-item' ? `turned the ${label}` : `resized the ${label}`;
    }
    case 'add-zone': {
      const added = after.furnishing.length - before.furnishing.length;
      return added > 0
        ? `added ${edit.items.map((i) => (i.n && i.n > 1 ? `${i.n}× ` : '') + i.c.replace(/-/g, ' ')).join(', ')}${edit.near ? ` by the ${edit.near}` : ''}`
        : `the ${edit.items[0]?.c.replace(/-/g, ' ') ?? 'pieces'} found no clear spot — reported, not placed`;
    }
    case 'swap-material': return `${edit.from.replace(/-/g, ' ')} → ${edit.to.replace(/-/g, ' ')}`;
    case 'open-plan': return `opened the ${edit.a}${edit.b ? ` to the ${edit.b}` : ''}`;
    case 'move-partition': return `slid the ${edit.a} wall`;
    case 'add-level': return (after.shell?.levels ?? 1) > (before.shell?.levels ?? 1)
      ? 'added a second floor'
      : `the second floor couldn't graft — ${after.buildNotes.find((n) => n.startsWith('a second floor'))?.replace(/^a second floor — /, '') ?? 'no room to carry the stair'}`;
    case 'build-at': {
      const annexed = after.program.rooms.filter((r) => r.annex).length - before.program.rooms.filter((r) => r.annex).length;
      return annexed > 0 ? `built a ${edit.label}${edit.at ? ` on ${edit.at}` : ''}`
        : `the ${edit.label} couldn't graft — ${after.buildNotes.find((n) => n.startsWith(`put a ${edit.label}`))?.replace(/^.*? — /, '') ?? 'no wall gap for its door'}`;
    }
  }
}

const ROOM_NOUN = '(?:the\\s+)?(?:room|space|place|hall|interior|footprint|caf[ée]|lounge|lobby|bedroom|bathroom|kitchen|studio|den|parlou?r|salon)';
const SIDE = '(north|south|east|west)';

/** utterance → typed shell edits. Runs only on a world with a built
    space; the reducer re-validates through applySpaceEdit. Returns
    [] when the clause names no shell op — downstream rules handle it. */
export function spaceEditsFromText(text: string): SpaceEdit[] {
  const t = text.toLowerCase().replace(/[’]/g, "'").replace(/[éèêë]/g, 'e').replace(/[àâä]/g, 'a').replace(/[ôö]/g, 'o').replace(/[ûü]/g, 'u').replace(/\s+/g, ' ').trim();
  const edits: SpaceEdit[] = [];
  const kindOf = (w: string): 'door' | 'window' => (/door/.test(w) ? 'door' : 'window');
  const wall = t.match(new RegExp(`\\b(?:on|in|into|to|facing|towards?|along)\\s+(?:the\\s+)?${SIDE}\\s*(?:wall|side|end)?\\b`))?.[1] as WallSide | undefined;

  // ── shell surfaces — "the walls are sage", "paint the walls deep
  // red", "make the floors marble". Same vocabulary the draft speaks.
  // A "swap the oak floor for walnut" names the TARGET after the
  // surface noun — statedSurface("oak floor") would wrongly keep oak.
  const surfSwap = t.match(/\b(?:swap|change|replace|redo|refinish)\s+(?:the\s+)?[\w' -]*?\s+(floors?|walls?|ceilings?)\s+(?:for|with|to)\s+([\w' -]+?)\s*$/);
  const swappedRole: 'floor' | 'wall' | 'ceiling' | undefined = surfSwap ? (surfSwap[1].startsWith('floor') ? 'floor' : surfSwap[1].startsWith('wall') ? 'wall' : 'ceiling') : undefined;
  const surf = surfacesFromText(t);
  for (const role of ['floor', 'wall', 'ceiling'] as const) {
    if (role === swappedRole) { if (statedSurface(surfSwap![2].trim())) edits.push({ kind: 'surface', role, value: surfSwap![2].trim() }); }
    else if (surf?.[role]) edits.push({ kind: 'surface', role, value: surf[role]! });
  }
  const paint = t.match(new RegExp(`\\b(?:paint|make|turn|change|finish|clad|cover|do)\\s+(?:the\\s+|its\\s+)?(floors?|walls?|ceilings?)\\s+(?:to\\s+|into\\s+|in\\s+|with\\s+)?(\\w[\\w -]*?)$`));
  if (paint && statedSurface(paint[2].trim())) {
    const role = paint[1].startsWith('floor') ? 'floor' : paint[1].startsWith('wall') ? 'wall' : 'ceiling';
    if (!edits.some((e) => e.kind === 'surface' && e.role === role)) edits.push({ kind: 'surface', role, value: paint[2].trim() });
  }

  // ── move an opening — "move the door to the east wall",
  // "slide the window left". Needs a destination: a wall, a lateral
  // nudge, or a center ask; a bare "move the door" lands mid-wall.
  const mv = t.match(/\b(?:move|slide|shift|relocate|swap)\s+(?:the\s+|a\s+|that\s+)?(doors?|windows?)\b(.*)$/);
  if (mv && !/\b(next to|beside|against)\b/.test(mv[2])) {
    const dest = mv[2];
    const lateral: 'left' | 'center' | 'right' | undefined = /\bleft\b/.test(dest) ? 'left'
      : /\bright\b/.test(dest) ? 'right'
      : /\b(?:center|centre|middle)\b/.test(dest) ? 'center' : 'center';
    edits.push({ kind: 'move-opening', opening: kindOf(mv[1]), wall, lateral });
  }

  // ── resize openings — "bigger windows", "make the door wider",
  // "widen the windows". Width vs height follows the word.
  const rz = t.match(/\b(bigger|larger|wider|narrower|smaller|taller|shorter|broader)\s+(?:the\s+)?(windows?|doors?|doorways?|openings?)\b/)
    ?? t.match(/\b(?:make|grow|shrink)\s+(?:the\s+|its\s+)?(windows?|doors?|doorways?|openings?)\s+(?:a\s+(?:bit|little)\s+)?(bigger|larger|wider|narrower|smaller|taller|shorter|broader)\b/)
    ?? t.match(/\b(widen|enlarge|narrow)\s+(?:the\s+|its\s+)?(windows?|doors?|doorways?|openings?)\b/);
  if (rz) {
    const word = rz[2] && /window|door|opening/.test(rz[1]) ? rz[2] : rz[1];
    const noun = /window|door|opening/.test(rz[1]) ? rz[1] : rz[2];
    const wUp = /bigger|larger|wider|broader|widen|enlarge/.test(word) ? 1.3 : /narrower|narrow|smaller/.test(word) ? 0.77 : 1;
    const hUp = /bigger|larger/.test(word) ? 1.3 : /smaller/.test(word) ? 0.77 : /taller/.test(word) ? 1.3 : /shorter/.test(word) ? 0.77 : 1;
    edits.push({ kind: 'resize-opening', opening: kindOf(noun), wall, factor: wUp, heightFactor: hUp });
  }

  // ── add openings — "add a window facing east", "another door",
  // "two windows on the north wall". Verb first, then a bare
  // directional ask ("a window facing east").
  for (const m of t.matchAll(/\b(?:add|put in|install|build|make|want|need|another|one more|a second|a new|an extra)\s+(?:(a|an|the|one|some|two|three|four|\d+)\s+)?(door|window)s?\b(?!\s+(?:bigger|larger|wider|narrower|smaller|taller|shorter|broader))/g)) {
    const n = { two: 2, three: 3, four: 4 }[m[1] ?? ''] ?? (m[1] && /^\d+$/.test(m[1]) ? +m[1] : 1);
    edits.push({ kind: 'add-opening', opening: kindOf(m[2]), wall, count: n });
  }
  if (!edits.some((e) => e.kind === 'add-opening')) {
    const bare = t.match(new RegExp(`\\b(?:a|an|one|new|another)\\s+(door|window)\\s+(?:facing|on|in)\\s+(?:the\\s+)?${SIDE}\\s*(?:wall|side|end)?\\b`));
    if (bare) edits.push({ kind: 'add-opening', opening: kindOf(bare[1]), wall: bare[2] as WallSide });
  }

  // ── footprint — "make the room bigger", "the room is too small",
  // "wider", "8 by 6 meters". Comparative words scale; digits set.
  const dim = t.match(/\b(\d+(?:\.\d+)?)\s*(?:m|meter|metre|meters|metres)?\s*(?:by|x|×)\s*(\d+(?:\.\d+)?)\s*(?:m|meter|metre|meters|metres)?\b/);
  const grow = t.match(new RegExp(`\\b(?:make|grow|expand|stretch|enlarge)\\s+${ROOM_NOUN}\\s+((?:much|a lot|way|a bit|a little|slightly|twice)\\s+)?(bigger|larger|smaller|wider|narrower|deeper|longer|taller|shorter|more spacious|more intimate)\\b`));
  const feels = t.match(new RegExp(`\\b${ROOM_NOUN}\\s+(?:is|feels?|looks?|seems?)\\s+(?:too\\s+|a bit\\s+|way\\s+|kind of\\s+|a little\\s+)?(small|cramped|tight|big|huge|cavernous|narrow)\\b`));
  const bare = t.match(/^(?:make (?:it|this|the room|the space) )?(wider|narrower|bigger|larger|smaller|deeper|taller|shorter)$/);
  if (dim && /\b(room|space|place|it|this|size|footprint|make|bigger|smaller|to|by)\b/.test(t)) {
    edits.push({ kind: 'resize', sizeM: [parseFloat(dim[1]), parseFloat(dim[2])] });
  } else {
    const word = grow?.[2] ?? feels?.[1] ?? bare?.[1];
    const boost = grow && /much|a lot|way|twice/.test(grow[1] ?? '') ? 1.5 : 1;
    if (word) {
      if (/bigger|larger|more spacious|small|cramped|tight/.test(word)) edits.push({ kind: 'resize', factor: 1.25 * boost });
      else if (/smaller|more intimate|big|huge|cavernous/.test(word)) edits.push({ kind: 'resize', factor: 1 / 1.25 });
      else if (/wider/.test(word)) edits.push({ kind: 'resize', widthFactor: 1.25 * boost });
      else if (/narrower|narrow/.test(word)) edits.push({ kind: 'resize', widthFactor: 1 / 1.25 });
      else if (/deeper|longer/.test(word)) edits.push({ kind: 'resize', depthFactor: 1.25 * boost });
      else if (/taller/.test(word)) edits.push({ kind: 'ceiling', factor: 1.2 });
      else if (/shorter/.test(word)) edits.push({ kind: 'ceiling', factor: 0.85 });
    }
  }

  // ── ceiling — "raise the ceiling", "ceilings are too low",
  // "3.5 m ceilings". Absolute wins over factor.
  const ceilM = t.match(/\b(\d+(?:\.\d+)?)\s*(?:m|meter|metre|meters|metres)\s+ceilings?\b|\bceilings?\s+(?:of|at|to)\s+(\d+(?:\.\d+)?)\s*(?:m|meter|metre|meters|metres)\b/);
  const ceil = t.match(/\b(?:raise|lift|heighten|lower|drop|bring down)\s+(?:the\s+)?ceilings?\b/)
    ?? t.match(/\b(higher|lower|taller|shorter|loftier)\s+ceilings?\b/)
    ?? t.match(/\bceilings?\s+(?:a\s+(?:bit|little)\s+)?(higher|lower|taller|shorter|loftier)\b/)
    ?? t.match(/\bceilings?\s+(?:are|feel|look|seem)s?\s*(?:too\s+)?(low|high|short|oppressive|cramped)\b/);
  if (ceilM) edits.push({ kind: 'ceiling', heightM: parseFloat(ceilM[1] ?? ceilM[2]) });
  else if (ceil) {
    const up = /raise|lift|heighten|higher|taller|loftier|low|cramped|oppressive/.test(ceil[0]);
    edits.push({ kind: 'ceiling', factor: up ? 1.2 : 0.85 });
  }

  // ══ S5 — furnishing, plan and graft ops on the live space ════
  const matId = (w: string): string | undefined =>
    MATERIAL_ALIAS.find(([re]) => re.test(w))?.[1]
    ?? (MATERIAL_LIBRARY[w.replace(/\s+/g, '-')] ? w.replace(/\s+/g, '-') : undefined);
  const itemConcept = (w: string): string | undefined =>
    FURNISH[w] ? w : furnishingConceptFor(w);
  // pure room nouns can't be dragged/scaled as furniture — "move the
  // kitchen" is a different, unbuilt op; say so rather than guessing
  const ROOM_ONLY = /\b(?:kitchen|bedroom|bathroom|restroom|living room|dining room|lounge|lobby|office|corridor|hallway|hall|attic|basement|garage|suite|pantry|closet|studio|loft|storey|floor|wall|ceiling|room|space|interior|footprint|window|door|opening)\b/;
  const nearFor = (w?: string): Extract<SpaceEdit, { kind: 'add-zone' }>['near'] => {
    const s = (w ?? '').trim();
    if (/window/.test(s)) return 'window';
    if (/corner/.test(s)) return 'corner';
    if (/center|centre|middle/.test(s)) return 'center';
    if (/north|back|rear/.test(s)) return 'north';
    if (/south|front/.test(s)) return 'south';
    if (/east|right/.test(s)) return 'east';
    if (/west|left/.test(s)) return 'west';
    const c = itemConcept(s);
    return c ?? 'corner';
  };
  const destTo = (w: string): Extract<SpaceEdit, { kind: 'move-item' }>['to'] => {
    const s = w.trim();
    if (/center|centre|middle/.test(s)) return 'center';
    if (/corner/.test(s)) return 'corner';
    if (/window/.test(s)) return 'window';
    if (/north|back|rear/.test(s)) return 'north';
    if (/south|front/.test(s)) return 'south';
    if (/east|right/.test(s)) return 'east';
    if (/west|left/.test(s)) return 'west';
    return undefined;
  };

  // ── swap a material — "swap the oak for walnut" ──
  const sw = t.match(/\b(?:swap|change|replace|trade|switch)\s+(?:the\s+|its\s+|that\s+)?([a-z][a-z' -]*?)\s+(?:for|with|to|into)\s+(?:the\s+|a\s+|an\s+|some\s+)?([a-z][a-z' -]*?)\s*$/);
  if (sw) {
    const from = matId(sw[1]), to = matId(sw[2]);
    if (from && to && from !== to) edits.push({ kind: 'swap-material', from, to });
  }

  // ── open a room to another — "open the kitchen to the living
  //    room", "open up the kitchen", "knock down the wall between" ──
  const op = t.match(/\b(?:open(?:\s+up)?|connect|merge|combine)\s+(?:the\s+|up\s+the\s+)?([a-z][a-z' -]*?)\s+(?:to|into|onto|towards?|with)\s+(?:the\s+)?([a-z][a-z' -]*?)\s*$/)
    ?? t.match(/\b(?:knock|tear|break)\s+(?:down|through|out)\s+(?:the\s+)?wall\s+between\s+(?:the\s+)?([a-z][a-z' -]*?)\s+and\s+(?:the\s+)?([a-z][a-z' -]*?)\s*$/)
    ?? t.match(/\bopen(?:\s+up)?\s+(?:the\s+)?([a-z][a-z' -]+?)\s*$/);
  if (op) edits.push({ kind: 'open-plan', a: op[1].trim(), b: op[2]?.trim() });
  // a bare "knock down the wall" aims at the main room — when it has
  // no neighbor partition the apply reports honestly instead of a wall
  else if (/\b(?:knock|tear|break|take|rip)\s+(?:down|through|out)\s+(?:the\s+|that\s+|this\s+)?(?:wall|partition|divider)\s*$/.test(t))
    edits.push({ kind: 'open-plan', a: 'room' });

  // ── slide a partition — "slide the kitchen wall toward the living
  //    room", "move the bathroom wall 0.8m" ──
  // a connector inside the noun means it was the furnishing move
  // below — "move the art to the other wall" is move-item, not a wall
  const slideM = t.match(/\b(?:move|slide|shift|push|nudge)\s+(?:the\s+)?([a-z][a-z' -]+?)\s+wall\b/);
  const slide = slideM && !/\b(?:to|into|onto|towards?|by|near)\b/.test(slideM[1]) ? slideM : null;
  if (slide) {
    const toward = t.match(/\btowards?\s+(?:the\s+)?([a-z][a-z' -]+?)(?:\s|$)/);
    const dist = t.match(/\b(\d+(?:\.\d+)?)\s*(?:m|meter|metre|meters|metres)\b/);
    edits.push({ kind: 'move-partition', a: slide[1].trim(), b: toward?.[1]?.trim(), delta: dist ? parseFloat(dist[1]) : 0.6 });
  }

  // ── a whole new level — "add a second floor", "build a loft
  //    upstairs" — the graft lands a slab + stair, additive only ──
  if (/\b(?:add|build|put on|give|make)\s+(?:the\s+|a\s+|an\s+|it\s+|this\s+|one\s+|another\s+)?(?:second|2nd|third|3rd|new|extra|upper|whole|full)?\s*(?:storey|story|level|mezzanine)\b|\b(?:second|2nd|another|extra|new|upper)\s+floor\b|\badd\s+(?:a\s+)?floor\b(?!\s+(?:lamp|mat|rug|plan|space|cushion|sweep))|\badd\s+(?:a\s+)?loft\b/.test(t))
    edits.push({ kind: 'add-level' });

  // ── build X in place Y — "put a café on that ridge". A room-typed
  //    noun grafts an annex; a furnishing noun is a zone ask handled
  //    by the add-zone fallthrough below. ──
  const put = t.match(/\b(?:put|place|build|set|plant|drop|stick|plop)\s+(?:a\s+|an\s+|the\s+|one\s+|another\s+|a second\s+)?([a-z][a-z' -]*?)\s+(?:on|in|at|by|near|onto|upon|next to|beside|behind|over by)\s+(?:the\s+|that\s+|this\s+|my\s+)?([a-z][a-z' -]*?)\s*$/);
  if (put && !edits.some((e) => e.kind === 'build-at')) {
    const what = put[1].trim(), where = put[2].trim();
    const rt = ROOM_LEX.find(([re]) => re.test(what))?.[1];
    if (rt && !itemConcept(what)) edits.push({ kind: 'build-at', roomType: rt, label: what, at: where });
  }
  // adjacent without a named side — "build a café next door",
  // "add a studio on the side" — the door gap check picks the wall
  const annex = t.match(/\b(?:add|build|put|place|attach|graft)\s+(?:a\s+|an\s+|the\s+|on\s+)?([a-z][a-z' -]*?)\s+(?:next door|adjacent|alongside|out back|on the side|beside it)\s*$/);
  if (annex && !edits.some((e) => e.kind === 'build-at')) {
    const what = annex[1].trim();
    const rt = ROOM_LEX.find(([re]) => re.test(what))?.[1];
    if (rt && !itemConcept(what)) edits.push({ kind: 'build-at', roomType: rt, label: what, at: 'side' });
  }

  // ── move a furnishing by referent — "move the bar to the center",
  //    "shift the fireplace to the corner", "the sofa to the window" ──
  const mi = t.match(/\b(?:move|slide|shift|relocate|drag|push|pull|put)\s+(?:the\s+|a\s+|that\s+|my\s+)?([a-z][a-z' -]*?)\s+(?:to|into|onto|over to|by|near|next to|beside|against|in front of|towards?)\s+(?:the\s+|a\s+)?([a-z][a-z' -]*?)\s*$/)
    ?? t.match(/\b(?:move|slide|shift|relocate|drag|push|pull|put)\s+(?:the\s+|a\s+|that\s+|my\s+)?([a-z][a-z' -]*?)\s+(?:to\s+(?:the\s+)?)?(left|right|center|centre|middle|north|south|east|west)\s*$/);
  if (mi && !slide) {
    const noun = mi[1].trim(), dest = mi[2].trim();
    const concept = !ROOM_ONLY.test(noun) ? itemConcept(noun) : undefined;
    if (concept) {
      const room = ROOM_LEX.find(([re]) => re.test(dest)) && !destTo(dest) ? dest : undefined;
      edits.push({ kind: 'move-item', match: concept, to: room ? 'center' : destTo(dest), room });
    }
  }

  // ── turn a furnishing — "turn the sofa around", "rotate the bed
  //    45 degrees" ──
  const turn = t.match(/\b(?:turn|rotate|spin|swivel|flip)\s+(?:the\s+|a\s+|that\s+)?([a-z][a-z' -]*?)\s*(?:(around|over)|(?:by\s+|to\s+)?(\d+(?:\.\d+)?)\s*(?:degrees?|deg)?)?\s*$/);
  if (turn) {
    const noun = turn[1].trim();
    const concept = !ROOM_ONLY.test(noun) ? itemConcept(noun) : undefined;
    if (concept) {
      const delta = turn[3] ? (parseFloat(turn[3]) * Math.PI) / 180 : turn[2] ? Math.PI : Math.PI;
      edits.push({ kind: 'turn-item', match: concept, delta });
    }
  }

  // ── scale a furnishing — "make the bookshelf bigger", "shrink the
  //    desk". Room/shell nouns stand down to their own ops above. ──
  const sc = t.match(/\b(?:make|grow|shrink|scale)\s+(?:the\s+|a\s+|that\s+)?([a-z][a-z' -]*?)\s+(bigger|larger|smaller|taller|shorter)\b/)
    ?? t.match(/\b(bigger|larger|smaller|taller|shorter)\s+([a-z][a-z' -]*?)\b/);
  if (sc) {
    const noun = (sc[2] && /bigger|larger|smaller|taller|shorter/.test(sc[2]) ? sc[1] : sc[2]).trim();
    const word = (sc[2] && /bigger|larger|smaller|taller|shorter/.test(sc[2]) ? sc[2] : sc[1]).trim();
    const concept = !ROOM_ONLY.test(noun) ? itemConcept(noun) : undefined;
    if (concept) edits.push({ kind: 'scale-item', match: concept, factor: /bigger|larger|taller/.test(word) ? 1.25 : 0.8 });
  }

  // ── add a furnishing or a named sub-zone — "add a reading nook by
  //    the window", "put a piano in the corner", "a bar by the door" ──
  const add = t.match(/\b(?:add|put in|put|place|install|build|create|fit|squeeze|give)\s+(?:a\s+|an\s+|the\s+|some\s+|one\s+|it\s+|this\s+|the room\s+)?([a-z][a-z' -]*?)\s*(?:(?:by|near|beside|next to|against|in front of|under|at|in|on|to)\s+(?:the\s+|a\s+|that\s+|this\s+)?([a-z][a-z' -]+?))?\s*$/);
  if (add && !edits.some((e) => e.kind === 'add-zone' || e.kind === 'build-at')) {
    const what = add[1].trim();
    if (!/^(?:door|window|opening|wall|floor|ceiling|storey|story|level|mezzanine|loft)s?\b/.test(what)) {
      const zone = ZONE_RECIPES.find(([re]) => re.test(what))?.[1];
      const c = itemConcept(what);
      const room = add[2] && ROOM_LEX.find(([re]) => re.test(add[2])) && !nearFor(add[2]) ? add[2].trim() : undefined;
      if (zone) edits.push({ kind: 'add-zone', items: zone.map((i) => ({ ...i })), near: nearFor(add[2]), room });
      else if (c) edits.push({ kind: 'add-zone', items: [{ c }], near: nearFor(add[2]), room });
    }
  }

  return edits;
}
