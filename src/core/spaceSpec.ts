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
  secondary?: string[];             // spaces we can't build yet (patio, loft)
  extraRooms?: string[];            // named secondary rooms in the ask
  timeOfDay?: Environment['timeOfDay'];
  era?: string;                     // "2100", "1950s", "victorian"
  /** interpreter already knows this can't build — reason to record */
  needsInput?: string;
  /** a question worth asking the person instead of guessing */
  question?: string;
}

// ── the validated spec — persisted, hashed, rendered ────────
export interface SpaceRoom {
  id: string;
  type: string;
  label: string;
  targetAreaM2: number;
  ceilingHeightM: number;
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

export interface SpaceShell {
  widthM: number;
  depthM: number;
  heightM: number;
  wallThicknessM: number;
  orientationDeg: number;           // azimuth of the door wall
  ceilingCharacter: 'flat' | 'beamed' | 'vaulted' | 'coffered';
  openings: SpaceOpening[];
}

export interface SpacePlacement {
  id: string;
  concept: string;                  // furnishing concept id (FURNISH / catalog)
  transform: { position: Vec3; yaw: number };
  zone: string;                     // which zone placed it ('bar','work'…)
  params?: Record<string, number>;  // solved sizes ('counter-run' span, …)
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
  materialSet: string[];            // 'wood' | 'marble' | 'concrete' | 'brass'…
  palette: { role: 'floor' | 'wall' | 'ceiling' | 'accent'; hex: string }[];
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
}
export const FURNISH: Record<string, FurnishConcept> = {
  'bookshelf':        { size: [0.9, 1.8, 0.32], cat: 'bookshelf' },
  'sofa':             { size: [2.0, 0.85, 0.9], cat: 'sofa' },
  'table':            { size: [1.6, 0.75, 0.9], cat: 'table' },
  'desk-lamp':        { size: [0.3, 0.55, 0.18], cat: 'desk lamp' },
  'floor-lamp':       { size: [0.3, 1.6, 0.3], cat: 'floor lamp' },
  'potted-plant':     { size: [0.5, 0.8, 0.5], cat: 'potted plant' },
  'chair':            { size: [0.45, 0.98, 0.45], node: 'chair' },
  'stool':            { size: [0.38, 0.68, 0.38], node: 'stool' },
  'bar':              { size: [2.4, 1.1, 0.78], node: 'bar' },
  'counter-run':      { size: [0, 0.95, 0.65], node: 'counter-run' }, // length solved
  'island':           { size: [2.0, 0.95, 0.9], node: 'island' },
  'shelf':            { size: [2.0, 1.7, 0.36], node: 'shelf' },
  'pendant':          { size: [0.36, 0.8, 0.36], node: 'pendant', hanging: true },
  'fridge':           { size: [0.9, 1.9, 0.7], node: 'fridge' },
  'sign':             { size: [1.1, 0.7, 0.05], node: 'sign' },
  'fireplace':        { size: [1.3, 1.2, 0.5], node: 'fireplace' },
  'bed':              { size: [1.7, 0.6, 2.15], node: 'bed' },
  'nightstand':       { size: [0.5, 0.55, 0.45], node: 'nightstand' },
  'bathtub':          { size: [1.75, 0.62, 0.8], node: 'bathtub' },
  'treatment-table':  { size: [1.9, 0.78, 0.75], node: 'treatment-table' },
  'tatami':           { size: [0.9, 0.05, 1.8], node: 'tatami', surface: true },
  'low-table':        { size: [1.0, 0.35, 0.6], node: 'low-table' },
  'coffee-table':     { size: [1.1, 0.42, 0.6], node: 'coffee-table' },
  'desk':             { size: [1.4, 0.75, 0.7], node: 'desk' },
  'cushion':          { size: [0.55, 0.12, 0.55], node: 'cushion' },
  'plinth':           { size: [0.45, 1.1, 0.45], node: 'plinth' },
  'vanity':           { size: [1.2, 0.9, 0.55], node: 'vanity' },
  'sconce':           { size: [0.2, 0.3, 0.14], node: 'sconce', onWall: true },
  'mirror':           { size: [1.0, 0.9, 0.04], node: 'mirror', onWall: true },
  'wall-shelf':       { size: [1.4, 0.8, 0.25], node: 'wall-shelf', onWall: true },
  'candle':           { size: [0.14, 0.24, 0.14], node: 'candle' },
  'rug':              { size: [2.4, 0.02, 1.7], node: 'rug', surface: true },
};

/** nouns that belong to a space's program — the interpreter uses
    this to keep "with a fireplace" out of the object harvest when a
    space was already claimed this utterance */
export const FURNISH_ALIAS = /\b(fireplace|island|bathtub|tub|library|bar|counter|desk|bed|sofa|couch|settee|mirror|rug|carpet|shelf|shelves|bookshelf|bookcase|table|chair|stool|seat|lamp|pendant|chandelier|plant|flower|candle|sign|window|skylight|fridge|refrigerator|plinth|vanity|sconce|tatami|cushion|nightstand|kitchen|patio|terrace|loft|garden|deck|rooftop|basement|garage|courtyard|balcony|porch|stairs|staircase|pool)\b/;

/** a furnishing want word → concept id + how many */
const WANT_CONCEPT: [RegExp, string][] = [
  [/\bfire ?place|hearth\b/, 'fireplace'],
  [/\bisland\b/, 'island'],
  [/\b(soaking |bath ?)?tub\b|\bbath\b/, 'bathtub'],
  [/\blibrary|bookshelves\b/, 'bookshelf'],
  [/\bbar\b/, 'bar'],
  [/\bdesk\b/, 'desk'],
  [/\bpiano\b/, 'plinth'],          // closest honest renderable
  [/\bbed\b/, 'bed'],
  [/\bsofa|couch\b/, 'sofa'],
  [/\bmirror\b/, 'mirror'],
  [/\brug|carpet\b/, 'rug'],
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
  | 'floor';                         // covering a floor patch (tatami/rug)

interface ZonePlan { c: string; n: number; a: Anchor; /** spacing along `along` rows */ gap?: number }
interface RoomDef {
  area: number; ceiling: number; aspect: number;
  windows: 'none' | 'some' | 'expansive';
  zones: ZonePlan[];
}
const Z = (c: string, n: number, a: Anchor, gap?: number): ZonePlan => ({ c, n, a, gap });

const ROOM_DEFS: Record<string, RoomDef> = {
  reading: { area: 15, ceiling: 2.7, aspect: 1.15, windows: 'some', zones: [
    Z('fireplace', 1, 'w'), Z('bookshelf', 2, 'n'), Z('sofa', 1, 'facing:fireplace'),
    Z('coffee-table', 1, 'front:sofa'), Z('floor-lamp', 1, 'corner'), Z('potted-plant', 1, 'corner'), Z('rug', 1, 'c'),
  ]},
  bar: { area: 22, ceiling: 2.55, aspect: 1.5, windows: 'none', zones: [
    Z('bar', 1, 'n'), Z('stool', 5, 'along:bar', 0.62), Z('table', 2, 'c'), Z('chair', 4, 'around:table'),
    Z('wall-shelf', 1, 'wall:bar'), Z('pendant', 3, 'over:bar', 0.8), Z('potted-plant', 1, 'corner'),
  ]},
  bedroom: { area: 15, ceiling: 2.6, aspect: 1.15, windows: 'some', zones: [
    Z('bed', 1, 'n'), Z('nightstand', 2, 'flank:bed'), Z('shelf', 1, 'w'),
    Z('floor-lamp', 1, 'corner'), Z('potted-plant', 1, 'corner'), Z('rug', 1, 'front:bed'),
  ]},
  kitchen: { area: 14, ceiling: 2.7, aspect: 1.3, windows: 'some', zones: [
    Z('counter-run', 1, 'n'), Z('island', 1, 'c'), Z('stool', 2, 'along:island', 0.6),
    Z('fridge', 1, 'w'), Z('pendant', 2, 'over:island', 0.9), Z('potted-plant', 1, 'corner'),
  ]},
  spa: { area: 12, ceiling: 2.6, aspect: 1.1, windows: 'some', zones: [
    Z('treatment-table', 1, 'c'), Z('shelf', 1, 'e'), Z('nightstand', 1, 'front:treatment-table'),
    Z('potted-plant', 2, 'corner'), Z('candle', 2, 'corner'), Z('rug', 1, 'c'),
  ]},
  office: { area: 10, ceiling: 2.6, aspect: 1.15, windows: 'some', zones: [
    Z('desk', 1, 'n'), Z('chair', 1, 'front:desk'), Z('bookshelf', 1, 'e'),
    Z('desk-lamp', 1, 'on:desk'), Z('potted-plant', 1, 'corner'),
  ]},
  lounge: { area: 18, ceiling: 3.0, aspect: 1.25, windows: 'some', zones: [
    Z('sofa', 2, 'facing:c'), Z('coffee-table', 1, 'c'), Z('floor-lamp', 2, 'corner'),
    Z('potted-plant', 1, 'corner'), Z('rug', 1, 'c'),
  ]},
  tearoom: { area: 10, ceiling: 2.4, aspect: 1.05, windows: 'some', zones: [
    Z('tatami', 4, 'floor'), Z('low-table', 1, 'c'), Z('cushion', 4, 'around:low-table'),
    Z('potted-plant', 1, 'corner'), Z('shelf', 1, 'n'),
  ]},
  bathroom: { area: 10, ceiling: 2.6, aspect: 1.1, windows: 'some', zones: [
    Z('bathtub', 1, 'e'), Z('vanity', 1, 'n'), Z('potted-plant', 1, 'corner'),
    Z('sconce', 2, 'wall:vanity'), Z('rug', 1, 'c'),
  ]},
  retail: { area: 28, ceiling: 3.0, aspect: 1.6, windows: 'some', zones: [
    Z('shelf', 3, 'rows'), Z('bar', 1, 's'), Z('table', 2, 'c'), Z('pendant', 3, 'c'),
    Z('sign', 1, 'n'), Z('potted-plant', 1, 'corner'),
  ]},
  serve: { area: 34, ceiling: 2.9, aspect: 1.4, windows: 'some', zones: [
    Z('bar', 1, 'n'), Z('table', 3, 'c'), Z('chair', 6, 'around:table'),
    Z('pendant', 3, 'over:table', 1.6), Z('potted-plant', 2, 'corner'),
  ]},
  display: { area: 32, ceiling: 3.4, aspect: 1.5, windows: 'some', zones: [
    Z('plinth', 4, 'grid'), Z('sign', 2, 'n'), Z('pendant', 3, 'c'), Z('potted-plant', 1, 'corner'),
  ]},
  lobby: { area: 38, ceiling: 3.6, aspect: 1.5, windows: 'expansive', zones: [
    Z('bar', 1, 'n'), Z('sofa', 2, 'facing:c'), Z('coffee-table', 1, 'c'),
    Z('pendant', 3, 'over:bar', 0.8), Z('potted-plant', 2, 'corner'), Z('bookshelf', 2, 'e'),
  ]},
  dine: { area: 14, ceiling: 2.7, aspect: 1.15, windows: 'some', zones: [
    Z('table', 1, 'c'), Z('chair', 4, 'around:table'), Z('pendant', 1, 'over:table'), Z('shelf', 1, 'n'),
  ]},
  cabin: { area: 18, ceiling: 2.6, aspect: 1.15, windows: 'some', zones: [
    Z('fireplace', 1, 'w'), Z('sofa', 1, 'facing:fireplace'), Z('low-table', 1, 'c'),
    Z('cushion', 2, 'around:low-table'), Z('shelf', 1, 'n'), Z('floor-lamp', 1, 'corner'),
  ]},
  room: { area: 16, ceiling: 2.7, aspect: 1.2, windows: 'some', zones: [
    Z('sofa', 1, 'w'), Z('coffee-table', 1, 'c'), Z('floor-lamp', 1, 'corner'),
    Z('potted-plant', 1, 'corner'), Z('bookshelf', 1, 'n'),
  ]},
};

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
const SECONDARY_SPACE = /\b(patio|terrace|loft|garden|deck|rooftop|roof terrace|basement|cellar|garage|courtyard|pool|porch|balcony|outbuilding|annex(?:e)?)\b/g;

/** vibe/style words that shape the DNA — beyond STYLE_RE's design
    languages, these are mood and materiality */
const VIBE_WORD = /\b(moody|warm|cool|cozy|cosy|bright|calm|airy|expensive|luxurious|luxury|elegant|grand|soft|coastal|brutalist|industrial|rustic|scandinavian|nordic|japandi|japanese|zen|kyoto|minimal|minimalist|modern|contemporary|retro|vintage|mid-?century|speakeasy|alpine|lodge|cabin|hygge|wabi ?sabi|dark|candlelit|intimate|snug|french|italian|mediterranean|moroccan|parisian|tuscan|victorian|gothic|colonial|bauhaus|futurist|cyberpunk|art ?deco|clinical|monastic|tropical|bohemian|theatrical|midnight|noir|serene|tranquil|lush|glass)\b/g;

const CREATION_VERB = /^(?:imagine|imagining|picture|show me|let'?s (?:do|make|build|imagine|design)|build|design|create|make|open|i want|i'?d like|i'?m (?:thinking of|imagining|picturing|dreaming of)|dreaming of|thinking (?:of|about)|how about|what about|invent|like a)\b/;

// ══ THE RULES INTERPRETER ════════════════════════════════════
// A space ask → a SpaceDraft, or null (not a space ask). The caller
// passes the WHOLE normalized utterance: clauses like "with an
// island" are captured as wants, not separate parses.
export function spaceDraftFromText(text: string, opts: { hasSubject: boolean }): SpaceDraft | null {
  // matching runs on an accent-folded copy; the label keeps the user's
  // own text (café stays café)
  const raw = text.toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ').trim();
  const t = raw.replace(/[éèêë]/g, 'e').replace(/[àâä]/g, 'a').replace(/[ôö]/g, 'o').replace(/[ûü]/g, 'u');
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
  const secondary = [...new Set([...t.matchAll(SECONDARY_SPACE)].map((m) => m[1]))];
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
  } else if (multiRoom || (buildingHit && !roomNounOnly) || (lodgeHit && extraRooms.length > 1)) {
    scope = 'building';
    const what = multi ?? buildingHit ?? `${extraRooms.length + 1} spaces`;
    needsInput = `multi-room solving is S4 — ${typeof what === 'string' ? `this ask names "${what}"` : 'this ask names several rooms'}; the single-room builder holds`;
    question = lodgeHit
      ? 'A multi-room lodge is S4 territory — want me to build the great hall on its own?'
      : 'That ask names more than one room — S4 territory. Which single room should I build?';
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

  // vibe + time + era — the like-framed noun contributes as a vibe
  const vibe = [...new Set([...t.matchAll(VIBE_WORD)].map((m) => m[1]))];
  if (likeSpan) for (const w of likeSpan[1].split(/\s+/)) if (new RegExp(VIBE_WORD.source).test(w)) vibe.push(w);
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
    wants: wantWords,
    secondary: secondary.length ? secondary : undefined,
    extraRooms: extraRooms.length ? extraRooms : undefined,
    timeOfDay,
    era,
    needsInput,
    question,
  };
}

// ══ DNA — vibe words → numbers ═══════════════════════════════
// S1 blends a small anchor table; the 40-entry vibe library is S2.
// Every field lands inside its declared range.
const VIBE_DNA: [RegExp, Partial<Record<keyof Omit<SpaceDNA, 'vibeBlend' | 'palette' | 'materialSet' | 'windows' | 'ceilingCharacter'>, number>> & { windows?: SpaceDNA['windows']; ceiling?: SpaceDNA['ceilingCharacter']; materials?: string[] }][] = [
  [/cozy|cosy|warm|hygge|lodge|cabin|alpine|intimate|snug|rustic/, { warmth: 0.85, colorTempK: 2400, contrast: 0.55, density: 0.55, textureLevel: 0.6, ceiling: 'beamed' }],
  [/speakeasy|moody|dark|midnight|noir|theatrical/, { warmth: 0.7, colorTempK: 2200, contrast: 0.8, windows: 'none', formality: 0.6, ornament: 0.35, density: 0.6 }],
  [/scandinavian|nordic|bright|morning|airy|calm|coastal/, { warmth: 0.45, colorTempK: 5600, contrast: 0.2, windows: 'expansive', density: 0.25, textureLevel: 0.3, formality: 0.3 }],
  [/brutalist|concrete|industrial|raw/, { warmth: 0.35, colorTempK: 4500, contrast: 0.45, textureLevel: 0.85, ornament: 0.05, formality: 0.2, materials: ['concrete'] }],
  [/luxury|luxurious|expensive|elegant|premium|grand|hotel/, { formality: 0.85, ornament: 0.5, warmth: 0.6, colorTempK: 3000, contrast: 0.5, materials: ['marble', 'brass'] }],
  [/minimal|minimalist|japandi|zen|japanese|kyoto|wabi ?sabi|monastic/, { density: 0.15, ornament: 0.05, warmth: 0.55, colorTempK: 3500, textureLevel: 0.25, formality: 0.5 }],
  [/1970s|seventies|sixties|retro|vintage|mid-?century|fifties/, { era: 0.25, warmth: 0.75, textureLevel: 0.6, ornament: 0.4, density: 0.55 }],
  [/medieval|victorian|edwardian|gothic|colonial/, { era: 0.1, ornament: 0.7, warmth: 0.7, colorTempK: 2400, ceiling: 'beamed' }],
  [/modern|contemporary|clinical|futurist/, { era: 0.9, formality: 0.45, textureLevel: 0.2 }],
  [/soft|calm|serene/, { textureLevel: 0.35, contrast: 0.15, warmth: 0.6 }],
];

function dnaFromDraft(draft: SpaceDraft): SpaceDNA {
  const hits: { vibe: string; patch: (typeof VIBE_DNA)[number][1] }[] = [];
  for (const v of draft.vibe) {
    for (const [re, patch] of VIBE_DNA) if (re.test(v)) { hits.push({ vibe: v, patch }); break; }
  }
  const blend = (key: 'warmth' | 'formality' | 'density' | 'ornament' | 'era' | 'textureLevel' | 'colorTempK' | 'contrast', def: number) =>
    hits.length ? hits.reduce((s, h) => s + (h.patch[key] ?? def), 0) / hits.length : def;
  const windows = hits.find((h) => h.patch.windows)?.patch.windows;
  const ceiling = hits.find((h) => h.patch.ceiling)?.patch.ceiling;
  const materials = [...new Set(hits.flatMap((h) => h.patch.materials ?? []))];
  const warmth = blend('warmth', 0.5), formality = blend('formality', 0.4), texture = blend('textureLevel', 0.4);
  const concrete = materials.includes('concrete');
  const palette: SpaceDNA['palette'] = [
    { role: 'floor', hex: concrete ? '#8f8d88' : formality > 0.65 ? '#d8d1c4' : warmth > 0.6 ? '#6b4a33' : '#b7a98f' },
    { role: 'wall', hex: concrete ? '#9a9894' : warmth > 0.6 ? '#d9c9b0' : formality > 0.65 ? '#e2ddd3' : '#d6d9d7' },
    { role: 'ceiling', hex: '#efe9df' },
    { role: 'accent', hex: warmth > 0.65 ? '#7a4a35' : '#3a5a58' },
  ];
  if (!materials.length) materials.push(warmth > 0.55 ? 'wood' : formality > 0.65 ? 'marble' : 'plaster');
  return {
    vibeBlend: hits.map((h) => ({ vibe: h.vibe, weight: +(1 / hits.length).toFixed(3) })),
    warmth, formality,
    density: blend('density', 0.4), ornament: blend('ornament', 0.3),
    era: blend('era', 0.7), textureLevel: texture,
    colorTempK: Math.round(blend('colorTempK', 4000)),
    contrast: blend('contrast', 0.35),
    windows: windows ?? 'some',
    ceilingCharacter: ceiling ?? 'flat',
    materialSet: materials,
    palette,
  };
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
  const dna = dnaFromDraft(draft);
  const rng = prng(seed ^ hashString(draft.label));
  let ids = 0;
  const id = (p: string) => `${p}-${++ids}`;

  // ── scope gate — honest records, never a fake build ──
  const base: Omit<SpaceSpec, 'buildState' | 'buildNotes'> = {
    version: 1, seed, intent: draft.label, scope: draft.scope,
    program: { rooms: draft.roomType ? [{ id: id('room'), type: draft.roomType, label: draft.roomLabel ?? draft.label, targetAreaM2: draft.areaM2 ?? ROOM_DEFS[draft.roomType]?.area ?? 16, ceilingHeightM: draft.ceilingM ?? ROOM_DEFS[draft.roomType]?.ceiling ?? 2.7 }] : [] },
    furnishing: [], dna,
  };
  if (draft.needsInput) {
    return { ...base, buildState: 'needs_input', buildNotes: [draft.needsInput, ...(draft.secondary ?? []).map((s) => `${s} — a second space; outdoor/level work lands later`)] };
  }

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

  // ── openings — door on the south wall, windows by DNA ──
  const openings: SpaceOpening[] = [];
  const doorX = Math.round((0.25 + rng() * 0.5) * W * 20) / 20;
  openings.push({ id: id('op'), kind: 'door', wall: 'south', centerM: doorX, widthM: 0.92, heightM: 2.1, sillM: 0, glazed: false });
  const winCount = dna.windows === 'none' ? 0 : dna.windows === 'expansive' ? 3 + Math.floor(rng() * 2) : 1 + Math.floor(rng() * 2);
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
    openings.push({ id: id('op'), kind: 'window', wall, centerM: Math.min(Math.max(center, winW / 2 + 0.3), span - winW / 2 - 0.3), widthM: winW, heightM: 1.2, sillM: 0.9, glazed: true });
  }
  // rotate the whole plan so 'facing' puts glazing toward the view
  const orient = { north: 0, east: 90, south: 180, west: 270 }[draft.facing ?? 'south'];

  // ── furnishing — anchor-driven, seeded, collision-checked ──
  const placed: SpacePlacement[] = [];
  const boxes: Box[] = [];
  const dropped: string[] = [];
  const corridor: Box = { x: doorX - W / 2, z: D / 2 - Math.min(2.6, D * 0.55) / 2, hx: 0.48, hz: Math.min(2.6, D * 0.55) / 2 };
  const findPlaced = (concept: string) => placed.find((p) => p.concept === concept);

  const fits = (b: Box, surface = false) =>
    Math.abs(b.x) + b.hx <= W / 2 - 0.04 && Math.abs(b.z) + b.hz <= D / 2 - 0.04
    && (surface || (!overlap(b, corridor, 0.04)
      && boxes.every((o) => !overlap(b, o, 0.06))));

  const commit = (concept: string, x: number, z: number, yaw: number, zone: string, opts?: { y?: number; surface?: boolean }) => {
    const [l, , w] = FURNISH[concept].size;
    const b = boxOf(x, z, l, w, yaw);
    placed.push({ id: id('f'), concept, transform: { position: [x, opts?.y ?? (FURNISH[concept].hanging ? H - 0.75 : 0), z], yaw }, zone });
    if (!FURNISH[concept].surface) { b.tag = concept; boxes.push(b); }
  };

  const tryPositions = (concept: string, cands: [number, number][], yaw: (x: number, z: number) => number, zone: string): boolean => {
    const fc = FURNISH[concept];
    for (const [x, z] of cands) {
      const y = yaw(x, z);
      const b = boxOf(x, z, fc.size[0], fc.size[2], y);
      if (fits(b, fc.surface)) { commit(concept, x, z, y, zone); return true; }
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

  let tableCount = 0;
  for (const z of zones) {
    const fc = FURNISH[z.c];
    if (!fc) { dropped.push(`${z.c} — no furnishing concept`); continue; }
    const n = Math.max(1, Math.round(z.n * (z.a === 'floor' || fc.surface ? 1 : 0.6 + density * 0.8)));
    for (let i = 0; i < n; i++) {
      const [l, , wd] = fc.size;
      let ok = false;
      if (z.a === 'floor') {
        // floor covering: a woven patch under the center — 2×2
        const col = i % 2, row = Math.floor(i / 2);
        ok = tryPositions(z.c, [[(col - 0.5) * l, (row - 0.5) * wd]], () => 0, z.c);
      } else if (z.a === 'grid') {
        const cols = Math.ceil(Math.sqrt(n)), gx = W * 0.55 / Math.max(1, cols - 1), gz = D * 0.55 / Math.max(1, Math.ceil(n / cols) - 1);
        ok = tryPositions(z.c, [[-W * 0.275 + (i % cols) * gx, -D * 0.275 + Math.floor(i / cols) * gz]], () => 0, z.c);
      } else if (z.a === 'rows') {
        ok = tryPositions(z.c, [[0, -D / 2 + 0.7 + i * Math.min(1.5, (D - 1.8) / Math.max(1, n - 1) || 0)]], () => 0, z.c);
      } else if (z.a === 'c' || z.a === 'facing:c') {
        // keep center items out of the door corridor — biased north half
        ok = tryPositions(z.c, jittered((rng() - 0.5) * W * 0.3, -D * (0.12 + rng() * 0.2), W * 0.25), faceCenter, z.c);
      } else if (z.a === 'corner') {
        ok = tryPositions(z.c, cornersCycle(l, wd), (x, zz) => faceCenter(x, zz) + (rng() - 0.5) * 0.4, z.c);
      } else if (z.a === 'n' || z.a === 's' || z.a === 'e' || z.a === 'w') {
        const wall = ({ n: 'north', s: 'south', e: 'east', w: 'west' } as const)[z.a];
        ok = tryPositions(z.c, wallCands(wall, l, wd, n, i), () => WALL_YAW[wall], z.c);
      } else if (z.a.startsWith('along:')) {
        const host = findPlaced(z.a.slice(6));
        if (!host) { dropped.push(`${z.c} — no ${z.a.slice(6)} to sit along`); break; }
        const [hx, , hz] = host.transform.position;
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
        const dist = (host ? FURNISH[host.concept].size[0] / 2 : 0) + wd / 2 + (i === 0 ? 1.05 : 1.7 + i * 0.5);
        const ang = host ? rng() * Math.PI * 0.5 - Math.PI * 0.25 : (i === 0 ? 0.35 : Math.PI - 0.35);
        const base: [number, number] = [tx + Math.sin(ang) * dist, tz + Math.cos(ang) * dist];
        ok = tryPositions(z.c, [base, ...jittered(base[0], base[1], 0.8)], (x, zz) => faceToward([x, zz], [tx, tz]), z.c);
      } else if (z.a.startsWith('front:')) {
        const host = findPlaced(z.a.slice(6));
        if (!host) { dropped.push(`${z.c} — no ${z.a.slice(6)} in front`); break; }
        const [hx, , hz] = host.transform.position;
        const front = host.transform.yaw === 0 ? 1 : host.transform.yaw === Math.PI ? -1 : 0;
        const cands: [number, number][] = front !== 0
          ? [[hx, hz + front * (FURNISH[host.concept].size[2] / 2 + wd / 2 + 0.15)]]
          : [[hx, hz + Math.sign(-hz || 1) * (FURNISH[host.concept].size[2] / 2 + wd / 2 + 0.15)]];
        ok = tryPositions(z.c, cands.concat(jittered(...cands[0], 0.5)), (x, zz) => faceToward([x, zz], [hx, hz]), z.c);
      } else if (z.a.startsWith('around:')) {
        // chairs gather around tables — when several exist they share
        const hosts = placed.filter((p) => p.concept === z.a.slice(7) || p.concept.startsWith(z.a.slice(7)));
        const host = hosts.length ? hosts[tableCount % hosts.length] : findPlaced('table');
        if (!host) { dropped.push(`${z.c} — no ${z.a.slice(7)} to gather around`); break; }
        if (host.concept === 'table') tableCount++;
        const [hx, , hz] = host.transform.position;
        const r = Math.max(FURNISH[host.concept].size[0], FURNISH[host.concept].size[2]) / 2 + 0.42;
        const ang = (i * 2 * Math.PI) / Math.max(n, 4) + (rng() - 0.5) * 0.3;
        const base: [number, number] = [hx + Math.sin(ang) * r, hz + Math.cos(ang) * r];
        ok = tryPositions(z.c, [base, ...jittered(base[0], base[1], 0.6)], (x, zz) => faceToward([x, zz], [hx, hz]), z.c);
      } else if (z.a.startsWith('flank:')) {
        const host = findPlaced(z.a.slice(6));
        if (!host) { dropped.push(`${z.c} — no ${z.a.slice(6)} to flank`); break; }
        const [hx, , hz] = host.transform.position;
        const side = i === 0 ? -1 : 1;
        const x = hx + side * (FURNISH[host.concept].size[0] / 2 + l / 2 + 0.12);
        ok = tryPositions(z.c, [[x, hz], ...jittered(x, hz, 0.4)], () => host.transform.yaw, z.c);
      } else if (z.a.startsWith('on:')) {
        const host = findPlaced(z.a.slice(3));
        if (!host) { dropped.push(`${z.c} — nothing to sit on`); break; }
        const [hx, , hz] = host.transform.position;
        commit(z.c, hx + (FURNISH[host.concept].size[0] / 2 - l / 2 - 0.05) * Math.cos(host.transform.yaw), hz, host.transform.yaw, z.c, { y: FURNISH[host.concept].size[1] });
        ok = true;
      } else if (z.a.startsWith('wall:')) {
        const host = findPlaced(z.a.slice(5));
        if (!host) { dropped.push(`${z.c} — no ${z.a.slice(5)} to hang above`); break; }
        const [hx, , hz] = host.transform.position;
        const inward = host.transform.yaw === 0 ? -1 : 1;
        commit(z.c, hx + (i - (n - 1) / 2) * (l + 0.4), hz + inward * (FURNISH[host.concept].size[2] / 2 + wd / 2 + 0.02), host.transform.yaw, z.c, { y: z.c === 'sconce' ? 1.8 : 1.45 });
        ok = true;
      } else {
        ok = tryPositions(z.c, jittered((rng() - 0.5) * W * 0.4, (rng() - 0.5) * D * 0.4, 0.8), faceCenter, z.c);
      }
      if (!ok) dropped.push(`${z.c} — no clear spot (${z.a})`);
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
      const clear = !overlap(b, corridor, 0.04) && boxes.every((o) => o.tag === 'counter-run' || !overlap(b, o, 0.06));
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
  return {
    ...base,
    program: { rooms: [{ ...(base.program.rooms[0] ?? { id: id('room'), type: draft.roomType ?? 'room', label: draft.roomLabel ?? draft.label }), targetAreaM2: Math.round(W * D * 10) / 10, ceilingHeightM: H }] },
    shell, furnishing: placed,
    buildState: approximating || dropped.length || draft.secondary?.length ? 'approximation' : 'built',
    buildNotes: notes,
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
  // the door corridor must stay clear ≥0.9m wide into the room
  for (const d of doors) {
    const cx = d.centerM - W / 2;
    const corr: Box = { x: cx, z: D / 2 - Math.min(2.6, D * 0.55) / 2, hx: 0.45, hz: Math.min(2.6, D * 0.55) / 2 };
    for (const p of spec.furnishing) {
      const fc = FURNISH[p.concept];
      if (!fc || fc.surface || fc.hanging) continue;
      const b = boxOf(p.transform.position[0], p.transform.position[2], (p.params?.span as number) ?? fc.size[0], fc.size[2], p.transform.yaw);
      if (overlap(corr, b)) problems.push(`walkway from ${d.id} blocked by ${p.concept} <0.9m`);
    }
  }
  // furnishing pairwise overlap + containment — elevated items
  // (y>0.3) ride on surfaces; floor solids are checked in plan
  const solids = spec.furnishing.filter((p) => { const f = FURNISH[p.concept]; return f && !f.surface && !f.hanging && !f.onWall && p.transform.position[1] < 0.3; });
  for (let i = 0; i < solids.length; i++) {
    const a = solids[i], fa = FURNISH[a.concept];
    const ba = boxOf(a.transform.position[0], a.transform.position[2], (a.params?.span as number) ?? fa.size[0], fa.size[2], a.transform.yaw);
    if (Math.abs(ba.x) + ba.hx > W / 2 + 0.01 || Math.abs(ba.z) + ba.hz > D / 2 + 0.01)
      problems.push(`${a.concept} escapes the footprint`);
    for (let j = i + 1; j < solids.length; j++) {
      const c = solids[j], fcj = FURNISH[c.concept];
      const bc = boxOf(c.transform.position[0], c.transform.position[2], (c.params?.span as number) ?? fcj.size[0], fcj.size[2], c.transform.yaw);
      if (overlap(ba, bc, -0.02)) problems.push(`${a.concept} and ${c.concept} interpenetrate`);
    }
  }
  return problems;
}
