// CATALOG — model knowledge for ordinary concepts, expressed as data.
//
// A "wooden chair" never earns a retrieval round-trip — but it is not
// dimensionless either. Real objects have typical sizes, components
// and materials that any builder knows. The catalog encodes that
// knowledge honestly: every value is `origin: 'assumed'` — typical,
// not measured — and every component is labeled so edits land on the
// right part. Named real entities still go through retrieval first
// (groundingQuery wins); the catalog only sees ordinary concepts.
//
// The output is the SAME structured spec retrieval produces — a
// Grounding record — so construction, verification, overrides and the
// panel all work identically whether knowledge came from the
// catalog or from published sources.

import type { ComponentForm, WorldObject } from './types';
import { groundId, blankGrounding, type Grounding, type GroundProperty } from './grounding';

export interface CatalogComponent {
  name: string;
  shape: ComponentForm['shape'];
  /** absolute meters — wins over sizeFrac */
  size?: [number, number, number];
  /** fraction of the concept's [length, height, width] envelope */
  sizeFrac?: [number, number, number];
  /** center as a fraction of the envelope: x∈[-.5,.5]·L, y∈[0,1]·H, z∈[-.5,.5]·W */
  positionFrac: [number, number, number];
  rotation?: [number, number, number];
  /** lathe profile as fractions — [radiusFrac of width, yFrac of height] */
  profile?: [number, number][];
  /** tube path as fractions of [length, height, width] */
  pathFrac?: [number, number, number][];
  /** edge softening, meters — upholstery and finished surfaces are never sharp */
  bevel?: number;
  material: string;
  note?: string;
}

export interface CatalogSpec {
  concept: string;
  label: string;
  /** typical real-world envelope, meters — origin 'assumed' */
  dims: { length: number; width: number; height: number };
  components: CatalogComponent[];
  /** what the catalog knows beyond shape — style, era, construction */
  notes: string[];
}

/** Leg sized as fractions so it rescales with stated dims — `top` is
    the height fraction it reaches, `rFrac` its thickness vs length. */
const leg = (name: string, x: number, z: number, top: number, rFrac: number, material = 'wood'): CatalogComponent =>
  ({ name, shape: 'cylinder', sizeFrac: [rFrac, top, rFrac], positionFrac: [x, top / 2, z], material });

// NOTE — 'chair' is deliberately absent: src/construct/chairAssembly.ts
// already owns it (canonical seat/back/leg-N parts + the tipping sim
// domain). Cataloging it here would fork the representation into a
// static assembly and break 'tip it'. Same for rocket/tower/marble/
// launcher — the construct layer is their home.
export const CATALOG: CatalogSpec[] = [
  {
    concept: 'table', label: 'dining table',
    dims: { length: 1.6, width: 0.9, height: 0.75 },
    notes: ['top height ≈0.74 m — pairs with 0.45 m seating', 'legs inset ~6% of length from the corners'],
    components: [
      { name: 'top', shape: 'box', sizeFrac: [1, 0.05, 1], positionFrac: [0, 0.975, 0], material: 'wood', note: 'the working surface' },
      { name: 'apron', shape: 'box', sizeFrac: [0.9, 0.1, 0.85], positionFrac: [0, 0.9, 0], material: 'wood' },
      { name: 'leg front-left', shape: 'lathe', profile: [[0.031, 0], [0.028, 0.3], [0.033, 0.7], [0.039, 0.85]], positionFrac: [-0.44, 0, -0.4], material: 'wood' },
      { name: 'leg front-right', shape: 'lathe', profile: [[0.031, 0], [0.028, 0.3], [0.033, 0.7], [0.039, 0.85]], positionFrac: [-0.44, 0, 0.4], material: 'wood' },
      { name: 'leg rear-left', shape: 'lathe', profile: [[0.031, 0], [0.028, 0.3], [0.033, 0.7], [0.039, 0.85]], positionFrac: [0.44, 0, -0.4], material: 'wood' },
      { name: 'leg rear-right', shape: 'lathe', profile: [[0.031, 0], [0.028, 0.3], [0.033, 0.7], [0.039, 0.85]], positionFrac: [0.44, 0, 0.4], material: 'wood' },
    ],
  },
  {
    concept: 'desk lamp', label: 'desk lamp',
    dims: { length: 0.3, width: 0.18, height: 0.55 },
    notes: ['two-arm articulation — base, lower arm, upper arm, shade', 'shade throws light downward at the work surface'],
    components: [
      { name: 'base', shape: 'cylinder', sizeFrac: [0.6, 0.045, 1], positionFrac: [0.2, 0.023, 0], material: 'black steel', note: 'weighted' },
      { name: 'lower arm', shape: 'cylinder', size: [0.014, 0.3, 0.014], positionFrac: [0.02, 0.3, 0], rotation: [0, 0, -0.3], material: 'brushed steel' },
      { name: 'upper arm', shape: 'cylinder', size: [0.014, 0.26, 0.014], positionFrac: [-0.12, 0.62, 0], rotation: [0, 0, 0.9], material: 'brushed steel' },
      { name: 'joint', shape: 'sphere', size: [0.03, 0.03, 0.03], positionFrac: [-0.08, 0.45, 0], material: 'black plastic' },
      { name: 'shade', shape: 'lathe', profile: [[0.22, 0], [0.25, 0.02], [0.13, 0.15], [0.10, 0.19]], positionFrac: [-0.19, 0.793, 0], rotation: [0, 0, 0.55], material: 'brushed steel', note: 'open end down' },
      { name: 'bulb', shape: 'sphere', size: [0.04, 0.04, 0.04], positionFrac: [-0.167, 0.78, 0], material: 'glowing frosted glass' },
    ],
  },
  {
    concept: 'wine bottle', label: 'wine bottle',
    dims: { length: 0.092, width: 0.092, height: 0.31 },
    notes: ['bordeaux profile — cylindrical body, steep shoulder, cork neck', 'label band sits at ~55% height'],
    components: [
      { name: 'body', shape: 'lathe', profile: [[0.485, 0], [0.485, 0.62], [0.44, 0.68], [0.17, 0.8], [0.16, 0.97], [0.19, 0.98], [0.17, 1.0]], positionFrac: [0, 0, 0], material: 'bottle glass' },
      // thin paper shell wrapped proud of the glass — a solid cylinder at
      // body radius z-fights and reads as transparency
      { name: 'label', shape: 'lathe', profile: [[0.47, 0.38], [0.5, 0.38], [0.5, 0.6], [0.47, 0.6], [0.47, 0.38]], positionFrac: [0, 0, 0], material: 'cream paper' },
      { name: 'capsule', shape: 'cylinder', size: [0.034, 0.05, 0.034], positionFrac: [0, 0.9, 0], material: 'silver foil' },
      { name: 'punt', shape: 'cylinder', sizeFrac: [0.55, 0.02, 0.55], positionFrac: [0, 0.01, 0], material: 'bottle glass', note: 'the dimple in the base' },
    ],
  },
  {
    concept: 'mug', label: 'mug',
    dims: { length: 0.11, width: 0.082, height: 0.1 },
    notes: ['capacity ≈350 ml at these dimensions', 'handle is sized for two fingers'],
    components: [
      { name: 'cup', shape: 'cylinder', sizeFrac: [0.73, 1.0, 1], positionFrac: [-0.135, 0.5, 0], material: 'glazed ceramic' },
      { name: 'coffee', shape: 'cylinder', sizeFrac: [0.62, 0.01, 0.85], positionFrac: [-0.135, 0.9, 0], material: 'dark brown liquid', note: 'contents surface' },
      { name: 'handle', shape: 'tube', size: [0.01, 0.01, 0.01], pathFrac: [[0.218, 0.7, 0], [0.39, 0.68, 0], [0.45, 0.5, 0], [0.39, 0.32, 0], [0.218, 0.3, 0]], positionFrac: [0, 0, 0], material: 'glazed ceramic' },
    ],
  },
  {
    concept: 'bookshelf', label: 'bookshelf',
    dims: { length: 0.9, width: 0.32, height: 1.8 },
    notes: ['five-bay layout — shelves ~0.4 m apart fits hardcovers upright', 'a back panel keeps it rigid'],
    components: [
      { name: 'side left', shape: 'box', sizeFrac: [0.035, 1, 1], positionFrac: [-0.483, 0.5, 0], material: 'wood' },
      { name: 'side right', shape: 'box', sizeFrac: [0.035, 1, 1], positionFrac: [0.483, 0.5, 0], material: 'wood' },
      { name: 'back', shape: 'box', sizeFrac: [0.93, 0.98, 0.04], positionFrac: [0, 0.5, 0.47], material: 'wood' },
      { name: 'top', shape: 'box', sizeFrac: [0.94, 0.015, 0.95], positionFrac: [0, 0.985, 0], material: 'wood' },
      { name: 'shelf 1', shape: 'box', sizeFrac: [0.93, 0.014, 0.9], positionFrac: [0, 0.24, 0], material: 'wood' },
      { name: 'shelf 2', shape: 'box', sizeFrac: [0.93, 0.014, 0.9], positionFrac: [0, 0.47, 0], material: 'wood' },
      { name: 'shelf 3', shape: 'box', sizeFrac: [0.93, 0.014, 0.9], positionFrac: [0, 0.7, 0], material: 'wood' },
      { name: 'shelf 4', shape: 'box', sizeFrac: [0.93, 0.014, 0.9], positionFrac: [0, 0.93, 0], material: 'wood' },
    ],
  },
  {
    concept: 'sofa', label: 'two-seat sofa',
    dims: { length: 2.0, width: 0.9, height: 0.85 },
    notes: ['seat height ≈0.45 m like a chair; cushions rest on the frame', 'arms ~55% of total height'],
    components: [
      { name: 'frame', shape: 'box', sizeFrac: [0.9, 0.35, 0.9], positionFrac: [0, 0.24, 0], bevel: 0.03, material: 'black fabric', note: 'the structure under the cushions' },
      { name: 'back', shape: 'box', sizeFrac: [0.9, 0.65, 0.22], positionFrac: [0, 0.675, 0.39], bevel: 0.05, material: 'grey fabric' },
      { name: 'arm left', shape: 'box', sizeFrac: [0.09, 0.6, 1], positionFrac: [-0.455, 0.42, 0], bevel: 0.045, material: 'grey fabric' },
      { name: 'arm right', shape: 'box', sizeFrac: [0.09, 0.6, 1], positionFrac: [0.455, 0.42, 0], bevel: 0.045, material: 'grey fabric' },
      { name: 'cushion left', shape: 'box', sizeFrac: [0.4, 0.16, 0.72], positionFrac: [-0.21, 0.47, -0.06], bevel: 0.05, material: 'grey fabric', note: 'seat' },
      { name: 'cushion right', shape: 'box', sizeFrac: [0.4, 0.16, 0.72], positionFrac: [0.21, 0.47, -0.06], bevel: 0.05, material: 'grey fabric', note: 'seat' },
      { name: 'back cushion left', shape: 'box', sizeFrac: [0.4, 0.3, 0.14], positionFrac: [-0.21, 0.68, 0.28], rotation: [0.15, 0, 0], bevel: 0.05, material: 'grey fabric' },
      { name: 'back cushion right', shape: 'box', sizeFrac: [0.4, 0.3, 0.14], positionFrac: [0.21, 0.68, 0.28], rotation: [0.15, 0, 0], bevel: 0.05, material: 'grey fabric' },
      leg('foot front-left', -0.44, -0.38, 0.07, 0.02, 'dark wood'),
      leg('foot front-right', -0.44, 0.38, 0.07, 0.02, 'dark wood'),
      leg('foot rear-left', 0.44, -0.38, 0.07, 0.02, 'dark wood'),
      leg('foot rear-right', 0.44, 0.38, 0.07, 0.02, 'dark wood'),
    ],
  },
  {
    concept: 'door', label: 'interior door',
    dims: { length: 1.0, width: 0.18, height: 2.06 },
    notes: ['slab 0.9×2.03 m — the standard interior leaf', 'handle at ~1.0 m; envelope depth includes its projection'],
    components: [
      { name: 'slab', shape: 'box', sizeFrac: [0.9, 0.985, 0.32], positionFrac: [0, 0.497, 0], bevel: 0.004, material: 'white painted wood' },
      { name: 'jamb left', shape: 'box', sizeFrac: [0.05, 1, 1], positionFrac: [-0.475, 0.5, 0], material: 'white painted wood' },
      { name: 'jamb right', shape: 'box', sizeFrac: [0.05, 1, 1], positionFrac: [0.475, 0.5, 0], material: 'white painted wood' },
      { name: 'head jamb', shape: 'box', sizeFrac: [0.95, 0.025, 1], positionFrac: [0, 0.988, 0], material: 'white painted wood' },
      { name: 'handle', shape: 'cylinder', size: [0.018, 0.13, 0.018], positionFrac: [0.36, 0.5, -0.14], rotation: [Math.PI / 2, 0, 0], material: 'brushed steel' },
      { name: 'hinge top', shape: 'box', size: [0.012, 0.1, 0.06], positionFrac: [-0.45, 0.85, 0.32], material: 'steel' },
      { name: 'hinge bottom', shape: 'box', size: [0.012, 0.1, 0.06], positionFrac: [-0.45, 0.15, 0.32], material: 'steel' },
    ],
  },
  {
    concept: 'laptop', label: 'laptop (open)',
    dims: { length: 0.36, width: 0.28, height: 0.245 },
    notes: ['open envelope — screen leans back ~15° past vertical', 'keyboard deck and trackpad on the base'],
    components: [
      { name: 'base', shape: 'box', sizeFrac: [1, 0.07, 1], positionFrac: [0, 0.035, 0], material: 'aluminum' },
      { name: 'keyboard', shape: 'box', sizeFrac: [0.88, 0.012, 0.4], positionFrac: [0, 0.078, 0.26], material: 'black plastic' },
      { name: 'trackpad', shape: 'box', sizeFrac: [0.4, 0.008, 0.26], positionFrac: [0, 0.075, -0.3], material: 'black glass' },
      { name: 'hinge', shape: 'cylinder', size: [0.015, 0.3, 0.015], positionFrac: [0, 0.07, 0.42], rotation: [0, 0, Math.PI / 2], material: 'aluminum' },
      { name: 'screen', shape: 'box', sizeFrac: [1, 0.96, 0.035], positionFrac: [0, 0.531, 0.375], rotation: [-0.26, 0, 0], bevel: 0.004, material: 'aluminum' },
      { name: 'display', shape: 'box', sizeFrac: [0.92, 0.85, 0.01], positionFrac: [0, 0.525, 0.36], rotation: [-0.26, 0, 0], material: 'glossy black plastic', note: 'the lit face' },
    ],
  },
];

/** Stated dimensions in the utterance — "60cm tall", "a 2 m table".
    Keyed units win per axis; a bare number lands on the concept's
    dominant axis. Returns overrides as meters. */
/** Material words the catalog understands — aliases fold to a canonical
    name ("wooden" → "wood", "metal" → "steel"). */
const MATERIALS: Record<string, string> = {
  wood: 'wood', wooden: 'wood', oak: 'oak', walnut: 'walnut', pine: 'pine', mahogany: 'mahogany', plywood: 'plywood',
  steel: 'steel', metal: 'steel', iron: 'iron', brass: 'brass', copper: 'copper', chrome: 'chrome', titanium: 'titanium',
  aluminum: 'aluminum', aluminium: 'aluminum',
  glass: 'glass', leather: 'leather', fabric: 'fabric', velvet: 'velvet', marble: 'marble', granite: 'granite',
  concrete: 'concrete', plastic: 'plastic', ceramic: 'ceramic', gold: 'gold', silver: 'silver',
  'carbon fiber': 'carbon fiber', wicker: 'wicker', rattan: 'rattan', canvas: 'canvas',
  birch: 'birch', maple: 'maple', bronze: 'bronze', cork: 'cork',
};

/** Stated material in the utterance → overrides the entry's primary
    material (the most common one across its components) on the
    components that used it. Explicit request, honestly noted. */
export function statedMaterial(text: string, entry: CatalogSpec): { material: string; replaced: string } | null {
  const t = text.toLowerCase();
  const hit = Object.keys(MATERIALS).sort((a, b) => b.length - a.length)
    .find((w) => new RegExp(`\\b${w}\\b`).test(t));
  if (!hit) return null;
  const counts = new Map<string, number>();
  for (const c of entry.components) counts.set(c.material, (counts.get(c.material) ?? 0) + 1);
  const primary = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const material = MATERIALS[hit];
  return material === primary ? null : { material, replaced: primary };
}

/** Colors the renderer can actually resolve — keep in step with the
    COLORS table in src/space/scene.ts. */
const COLOR_WORDS = ['white', 'black', 'red', 'blue', 'green', 'golden', 'gold', 'silver', 'pink',
  'orange', 'yellow', 'brown', 'grey', 'gray', 'cream', 'teal', 'navy'];
const COLOR_LEAD = new RegExp(`^(?:${COLOR_WORDS.join('|')})\\s+`);

/** Stated color in the utterance — recolors the components that use the
    entry's primary material ('a blue sofa' → blue upholstery). */
export function statedColor(text: string): string | null {
  const hit = new RegExp(`\\b(${COLOR_WORDS.join('|')})\\b`).exec(text.toLowerCase());
  return hit ? hit[1] : null;
}

export function statedDims(text: string, entry: CatalogSpec): Partial<Record<'length' | 'width' | 'height', number>> {
  const out: Partial<Record<'length' | 'width' | 'height', number>> = {};
  const unit = (v: string, u: string) => v && u ? parseFloat(v) * (u === 'mm' ? 0.001 : u === 'cm' ? 0.01 : 1) : NaN;
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*(mm|cm|m)\s*(?:by|x|×)?\s*(tall|high|wide|across|long|deep|thick)?\b/gi)) {
    const v = unit(m[1], m[2].toLowerCase());
    if (!Number.isFinite(v) || v <= 0) continue;
    const w = (m[3] ?? '').toLowerCase();
    if (w === 'tall' || w === 'high') out.height = v;
    else if (w === 'wide' || w === 'across') out.width = v;
    else if (w === 'long' || w === 'deep') out.length = v;
    else if (w === 'thick') out.width = v;
    else {
      // bare — dominant axis of this concept
      const dom = (Object.entries(entry.dims) as [keyof typeof entry.dims, number][]).sort((a, b) => b[1] - a[1])[0][0];
      if (!(dom in out)) out[dom] = v;
    }
  }
  return out;
}

/** Words allowed around a catalog concept — fillers, spec words and
    qualifiers. Anything else means the utterance describes a scene or
    an edit, not this single object: the free path handles those. */
const CATALOG_FILLER = new Set(('a an the me my our your this that build create imagine make give show draw ' +
  'design model render fabricate please thanks ok okay so just really very quite some kind sort type ' +
  'of style like for to').split(' '));
const CATALOG_QUALIFIER = new Set(('tall high wide across long deep thick short big small large huge ' +
  'little tiny narrow broad slim fat low shallow open closed empty single double twin round square ' +
  'rectangular oval modern antique vintage old new classic simple basic plain standard typical sturdy ' +
  'elegant minimalist scandinavian rustic normal sized two-seat three-seat corner standing freestanding ' +
  'dining side coffee bedside work patio outdoor indoor').split(' '));
const isSpecWord = (w: string) =>
  CATALOG_FILLER.has(w) || CATALOG_QUALIFIER.has(w) || w in MATERIALS ||
  /^\d+(?:\.\d+)?(?:mm|cm|m|in|ft|inch|inches|feet|foot|meter|meters|litre|liter|oz)?$/.test(w) ||
  /^[a-z]+$/.test(w) && /(red|blue|green|white|black|silver|golden|gold|pink|purple|orange|yellow|brown|grey|gray|cream|ivory|navy|teal|maroon|beige|charcoal|amber|copper|bronze|crimson|scarlet|violet|walnut|oak|steel|wood|wooden|marble|glass|metal|leather|fabric)/.test(w);

/** Match an utterance to a catalog concept — much stricter than a noun
    hit: the concept must be the utterance's whole subject. 'a wooden
    chair' builds a chair; 'a café with a marble bar and a round table'
    is a scene and stays on the free path. Only when the world has no
    subject yet, never on command/edit phrasing, never in free mode. */
export function catalogQuery(text: string, w: { subject?: string | null; grounding?: { mode: string } | null }): { entry: CatalogSpec; query: string } | null {
  if (/\bimagine freely\b/i.test(text) || w.grounding?.mode === 'free') return null;
  if (w.subject) return null;
  if (/^(?:undo|redo|start over|save|photo|take|make it|give it|lap|drop|set |show |what |how |where|the |this |that |move |tilt|turn|spin|attach|detach|release|put |place |add )/i.test(text)) return null;
  // longest concept match wins ("wine bottle" beats "bottle")
  const t = text.toLowerCase();
  const entry = [...CATALOG].sort((a, b) => b.concept.length - a.concept.length)
    .find((e) => new RegExp(`\\b${e.concept.replace(/ /g, '\\s+')}\\b`).test(t));
  if (!entry) return null;
  // the residue around the concept must be spec words only
  const residue = t.replace(new RegExp(`\\b${entry.concept.replace(/ /g, '\\s+')}\\b`), '')
    .replace(/[.,!?;:]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (residue.split(' ').filter(Boolean).some((w) => !isSpecWord(w))) return null;
  return { entry, query: text.replace(/^(?:build|create|imagine|make|give me|show me)\s+(?:me\s+)?/i, '').replace(/^(?:a|an|the)\s+/i, '').trim() };
}

/** Resolve a catalog concept into the same structured spec retrieval
    produces — a ready Grounding whose values are honestly 'assumed'
    (typical catalog knowledge) or user-stated overrides. Zero sources:
    nothing was retrieved and nothing is claimed to be. */
export function catalogGrounding(query: string, entry: CatalogSpec, stated: Partial<Record<'length' | 'width' | 'height', number>> = {}): Grounding {
  const g = blankGrounding(query);
  g.entity = { id: `catalog-${entry.concept}`, label: `${entry.label} (typical)`, kind: 'object' };
  const statedMat = statedMaterial(query, entry);
  const color = statedColor(query);
  const counts = new Map<string, number>();
  for (const c of entry.components) counts.set(c.material, (counts.get(c.material) ?? 0) + 1);
  const primary = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const effective = statedMat?.material ?? primary;
  g.catalog = { ...entry, components: entry.components.map((c) => {
    let material = c.material === primary ? effective : c.material;
    let note = c.material === primary && statedMat ? `${statedMat.material} — user stated` : c.note;
    if (color && material === effective && material !== color && !material.startsWith(`${color} `)) {
      material = `${color} ${material.replace(COLOR_LEAD, '')}`;
      note = `${color} — user stated`;
    }
    return material === c.material && note === c.note ? c : { ...c, material, note };
  }) };
  g.status = 'ready';
  const prop = (key: 'length' | 'width' | 'height', v: number): GroundProperty => {
    const user = stated[key] !== undefined;
    return {
      key, label: key, unit: 'm', value: user ? stated[key]! : v,
      origin: 'assumed', confidence: user ? 1 : 0.5, evidence: [],
      note: user ? 'User stated in the request.' : 'Typical catalog value — not measured or retrieved.',
      required: true, tolerance: 0.01, overridden: user || undefined,
    };
  };
  g.properties = [
    prop('length', entry.dims.length),
    prop('width', entry.dims.width),
    prop('height', entry.dims.height),
  ];
  g.notices = [
    `${entry.label}: built from built-in knowledge — typical dimensions and components, not retrieved specs. Adjust any value in the panel.`,
    ...entry.notes,
    ...(Object.keys(stated).length ? [`Your stated dimensions override the typical values.`] : []),
    ...(statedMat ? [`${statedMat.replaced} → ${statedMat.material} on the primary parts — user stated.`] : []),
    ...(color ? [`${color} on the primary parts — user stated.`] : []),
  ];
  return g;
}

/** Build the assembly — one WorldObject per catalog component inside
    the resolved envelope (stated/overridden dims rescale the whole
    assembly). Every object keeps groundingKeys so verification and
    the panel trace back to the properties. */
export function catalogObjects(g: Grounding): WorldObject[] {
  const spec = g.catalog;
  if (!spec) throw new Error('catalogObjects called on a non-catalog grounding');
  const value = (key: string) => g.properties.find((p) => p.key === key)?.value as number;
  const [l, w, h] = [value('length'), value('width'), value('height')];
  if (![l, w, h].every((n) => Number.isFinite(n) && n > 0)) throw new Error('Length, width and height are required.');
  const prefix = `ground-${groundId(g.entity.id)}`;
  return spec.components.map((c, i) => {
    // lathe profiles are fractions — [radiusFrac of width, yFrac of
    // height] — resolved to meters against the CURRENT envelope, so
    // stated/overridden dims rescale the profile too
    const profile = c.profile?.map(([r, y]) => [r * w, y * h] as [number, number]);
    const path = c.pathFrac?.map(([x, y, z]) => [x * l, y * h, z * w] as [number, number, number]);
    if (!c.size && !c.sizeFrac && !profile?.length && !path?.length) throw new Error(`catalog component "${c.name}" has no size`);
    const size = (c.size ?? c.sizeFrac?.map((f, j) => f * [l, h, w][j])
      ?? (() => { const r = Math.max(...profile!.map(([x]) => x)); const ys = profile!.map(([, y]) => y);
        return [r * 2, Math.max(...ys) - Math.min(...ys), r * 2]; })()) as [number, number, number];
    const position = [c.positionFrac[0] * l, c.positionFrac[1] * h, c.positionFrac[2] * w] as [number, number, number];
    return {
      id: `${prefix}-${i}-${c.name.replace(/\s+/g, '-')}`,
      kind: 'object' as const,
      name: `${c.name}${c.note ? ` (${c.note})` : ''}`,
      descriptors: [],
      spatial: { version: 1 as const, units: 'm' as const },
      material: c.material,
      form: {
        shape: c.shape, size, position,
        ...(c.rotation ? { rotation: c.rotation } : {}),
        ...(c.bevel ? { bevel: c.bevel } : {}),
        ...(profile?.length ? { profile } : {}),
        ...(path?.length ? { path } : {}),
      },
      groundingKeys: ['length', 'width', 'height'],
    };
  });
}
