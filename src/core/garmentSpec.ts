// ─────────────────────────────────────────────────────────────
// GARMENT SPEC — fashion and apparel (Master Phase 8).
//
// A garment ask ("imagine a linen summer dress") lands a typed
// GarmentSpec on canonical world state — fabric, fit and
// silhouette with 'stated' | 'assumed' provenance on every
// number. Utterance edits are typed GarmentEdits applied through
// applyGarmentEdit: an edit that can't land rejects with a
// reason and changes nothing.
//
// DRAPE HONESTY CONTRACT: the drape read is illustrative
// exploration only — an approximation from fabric weight, weave
// and silhouette. It is never a verified tailoring or fit check.
// Measurements default 'assumed' on a size-M base; the moment
// the person states a number it flips 'stated'.
// ─────────────────────────────────────────────────────────────

export type Provenance = 'stated' | 'assumed';

/** a centimeter measure with provenance — 'assumed' until stated */
export interface Measure { cm: number; source: Provenance }

/** the regions a garment can be measured at — keys of spec.fit */
export type FitRegion =
  | 'shoulder'   // across the shoulders, cm
  | 'chest'      // garment chest circumference
  | 'waist'      // garment waist circumference
  | 'hip'        // garment hip circumference
  | 'hemSweep'   // bottom-edge circumference (skirt sweep / leg opening)
  | 'length'     // overall top-to-hem length
  | 'sleeve';    // sleeve length, shoulder seam to cuff

export interface FabricSpec {
  /** the fabric phrase the person said, or the assumed guess */
  name: string;
  /** canonical fiber word — 'linen' | 'wool' | 'silk' | … */
  fiber: string;
  weave: 'woven' | 'knit' | 'twill' | 'satin' | 'lace' | 'hide';
  /** fabric weight, g/m² */
  weightGsm: { value: number; source: Provenance };
  /** 4-way/2-way mechanical stretch, percent */
  stretchPct: { value: number; source: Provenance };
  sheen: 'matte' | 'soft' | 'lustrous';
  /** was a fabric actually named? */
  source: Provenance;
}

export interface GarmentSpec {
  version: 1;
  /** canonical kind — 'dress' | 'coat' | 'pants' | 'sweater' | … */
  kind: string;
  /** silhouette word — 'a-line' | 'tailored' | 'oversized' | … */
  silhouette: string;
  color?: { name: string; source: Provenance };
  fabric: FabricSpec;
  /** finished garment measures by region, cm + provenance */
  fit: Partial<Record<FitRegion, Measure>>;
  /** named construction details — "give it a collar", "add pockets" */
  details?: { name: string; source: Provenance }[];
  /** honest approximation log — surfaced, never hidden */
  notes: string[];
}

// ── garment vocabulary ──────────────────────────────────────

interface KindDef {
  silhouette: string;
  /** sleeve length cm when the kind has sleeves by default */
  sleeveCm?: number;
  fit: Partial<Record<FitRegion, number>>;
}

const KINDS: Record<string, KindDef> = {
  dress:    { silhouette: 'a-line',   fit: { shoulder: 40, chest: 96, waist: 82, hip: 104, hemSweep: 150, length: 110 } },
  gown:     { silhouette: 'fit-and-flare', fit: { shoulder: 40, chest: 94, waist: 78, hip: 102, hemSweep: 210, length: 145 } },
  coat:     { silhouette: 'tailored', sleeveCm: 63, fit: { shoulder: 47, chest: 112, waist: 106, hip: 116, hemSweep: 118, length: 100 } },
  peacoat:  { silhouette: 'tailored', sleeveCm: 62, fit: { shoulder: 46, chest: 110, waist: 104, hip: 112, hemSweep: 114, length: 80 } },
  trench:   { silhouette: 'tailored', sleeveCm: 64, fit: { shoulder: 47, chest: 112, waist: 106, hip: 116, hemSweep: 122, length: 110 } },
  jacket:   { silhouette: 'tailored', sleeveCm: 63, fit: { shoulder: 45, chest: 106, waist: 98, hip: 106, hemSweep: 106, length: 74 } },
  blazer:   { silhouette: 'tailored', sleeveCm: 63, fit: { shoulder: 44, chest: 102, waist: 94, hip: 102, hemSweep: 102, length: 74 } },
  suit:     { silhouette: 'tailored', sleeveCm: 63, fit: { shoulder: 44, chest: 102, waist: 94, hip: 102, hemSweep: 102, length: 76 } },
  shirt:    { silhouette: 'straight', sleeveCm: 62, fit: { shoulder: 44, chest: 104, waist: 100, hemSweep: 104, length: 74 } },
  blouse:   { silhouette: 'relaxed',  sleeveCm: 58, fit: { shoulder: 38, chest: 96, waist: 92, hemSweep: 100, length: 64 } },
  top:      { silhouette: 'straight', fit: { shoulder: 38, chest: 92, waist: 86, hemSweep: 92, length: 60 } },
  sweater:  { silhouette: 'relaxed',  sleeveCm: 64, fit: { shoulder: 46, chest: 110, waist: 106, hemSweep: 96, length: 66 } },
  cardigan: { silhouette: 'relaxed',  sleeveCm: 64, fit: { shoulder: 46, chest: 110, waist: 106, hemSweep: 98, length: 70 } },
  hoodie:   { silhouette: 'relaxed',  sleeveCm: 65, fit: { shoulder: 48, chest: 116, waist: 112, hemSweep: 106, length: 70 } },
  skirt:    { silhouette: 'a-line',   fit: { waist: 72, hip: 100, hemSweep: 110, length: 60 } },
  pants:    { silhouette: 'straight', fit: { waist: 84, hip: 104, hemSweep: 46, length: 100 } },
  jeans:    { silhouette: 'slim',     fit: { waist: 84, hip: 102, hemSweep: 36, length: 102 } },
  shorts:   { silhouette: 'straight', fit: { waist: 84, hip: 104, hemSweep: 56, length: 45 } },
  kimono:   { silhouette: 'relaxed',  sleeveCm: 50, fit: { shoulder: 52, chest: 122, waist: 118, hemSweep: 122, length: 95 } },
  jumpsuit: { silhouette: 'straight', sleeveCm: 60, fit: { shoulder: 42, chest: 100, waist: 88, hip: 102, length: 140 } },
  vest:     { silhouette: 'tailored', fit: { shoulder: 40, chest: 100, hemSweep: 102, length: 58 } },
};

/** utterance noun → canonical kind (longest phrases first) */
const KIND_ALIASES: [RegExp, string][] = [
  [/\bcoats?\b/, 'coat'],   // generic first — last match wins, so specific kinds override below
  [/\btrench\s*coat\b|\btrench\b/, 'trench'],
  [/\bpeacoat\b|\bpea coat\b/, 'peacoat'],
  [/\bovercoat\b|\btopcoat\b|\bparka\b/, 'coat'],
  [/\bblazer\b|\bsport ?coat\b/, 'blazer'],
  [/\bsuit\b/, 'suit'],
  [/\bt-?shirt\b|\btee\b|\bpolo\b|\bshirt\b/, 'shirt'],
  [/\bblouse\b/, 'blouse'],
  [/\bcardigan\b/, 'cardigan'],
  [/\bhoodie\b|\bsweatshirt\b/, 'hoodie'],
  [/\bsweater\b|\bpullover\b|\bjumper\b/, 'sweater'],
  [/\bsundress\b|\bmaxi dress\b|\bmini dress\b|\bdress\b/, 'dress'],
  [/\bgown\b|\bballgown\b|\bball gown\b/, 'gown'],
  [/\bskirt\b/, 'skirt'],
  [/\bjeans\b/, 'jeans'],
  [/\bshorts\b/, 'shorts'],
  [/\btrousers\b|\bchinos\b|\bslacks\b|\bpants\b|\bleggings\b/, 'pants'],
  [/\bjumpsuit\b|\bromper\b|\boveralls\b/, 'jumpsuit'],
  [/\bkimono\b|\bcaftan\b|\brobe\b/, 'kimono'],
  [/\bwaistcoat\b|\bvest\b/, 'vest'],
  [/\bjacket\b|\bbomber\b|\bwindbreaker\b/, 'jacket'],
  [/\btank top\b|\bcamisole\b|\btunic\b|\btop\b/, 'top'],
  [/\bgarment\b|\boutfit\b|\bpiece\b/, 'dress'],   // bare "a garment" → dress shape
];

const GARMENT_NOUN = /\b(dress(?:es)?|gowns?|ball ?gowns?|sundress(?:es)?|coats?|peacoats?|pea coats?|overcoats?|topcoats?|parkas?|trench ?coats?|trenches|jackets?|blazers?|sport ?coats?|suits?|shirts?|t-?shirts?|tees|polos?|blouses?|tops?|tank tops?|camisoles?|tunics?|sweaters?|pullovers?|jumpers?|cardigans?|hoodies?|sweatshirts?|skirts?|pants|trousers|jeans|chinos|slacks|shorts|leggings|jumpsuits?|rompers?|overalls|kimonos?|caftans?|robes?|vests?|waistcoats?|garments?|apparel)\b/;

/** garment nouns for the interpreter's extractObjects skip —
    end-anchored like the shell-noun skip list */
export const GARMENT_TAIL = /\b(dress(?:es)?|gowns?|coats?|peacoats?|trenches|jackets?|blazers?|suits?|shirts?|blouses?|tops?|sweaters?|cardigans?|hoodies?|skirts?|pants|trousers|jeans|shorts|jumpsuits?|kimonos?|robes?|vests?|sleeves?|collars?|hoods?|belts?|cuffs?|pockets?|buttons?|hems?|hemlines?|waists?|waistlines?|fabrics?|garments?)$/;

const SILHOUETTES: [RegExp, string][] = [
  [/\ba-?line\b/, 'a-line'],
  [/\bfit[- ]and[- ]flare\b/, 'fit-and-flare'],
  [/\bball ?gown\b/, 'ballgown'],
  [/\bpencil\b/, 'pencil'],
  [/\bsheath\b|\bcolumn\b|\bshift\b/, 'sheath'],
  [/\bmermaid\b|\btrumpet\b/, 'mermaid'],
  [/\bempire\b/, 'empire'],
  [/\bwrap\b/, 'wrap'],
  [/\bboxy\b/, 'boxy'],
  [/\boversized\b|\bover-?sized\b|\bbaggy\b/, 'oversized'],
  [/\btailored\b|\bfitted\b|\bstructured\b/, 'tailored'],
  [/\brelaxed\b|\bloom?se\b|\beasy\b/, 'relaxed'],
  [/\bskinny\b/, 'skinny'],
  [/\bslim\b/, 'slim'],
  [/\bwide[- ]leg\b/, 'wide-leg'],
  [/\bbootcut\b|\bboot cut\b/, 'bootcut'],
  [/\bflared?\b|\bflare\b/, 'flared'],
  [/\bpleated\b/, 'pleated'],
  [/\bstraight\b/, 'straight'],
  [/\bbodycon\b|\bbody-?con\b/, 'bodycon'],
];

interface FabricDef { weave: FabricSpec['weave']; gsm: number; sheen: FabricSpec['sheen']; stretch: number }

const FABRICS: [RegExp, string, FabricDef][] = [
  [/\bmerino(?:\s+wool)?\b/, 'merino wool', { weave: 'knit', gsm: 230, sheen: 'matte', stretch: 10 }],
  [/\bcashmere\b/, 'cashmere', { weave: 'knit', gsm: 260, sheen: 'soft', stretch: 8 }],
  [/\bchiffon\b/, 'chiffon', { weave: 'woven', gsm: 60, sheen: 'soft', stretch: 0 }],
  [/\borganza\b/, 'organza', { weave: 'woven', gsm: 50, sheen: 'soft', stretch: 0 }],
  [/\bcorduroy\b/, 'corduroy', { weave: 'twill', gsm: 300, sheen: 'matte', stretch: 0 }],
  [/\bflannel\b/, 'flannel', { weave: 'twill', gsm: 250, sheen: 'matte', stretch: 0 }],
  [/\bseersucker\b/, 'seersucker', { weave: 'woven', gsm: 130, sheen: 'matte', stretch: 0 }],
  [/\bpolyester\b|\bpoly\b/, 'polyester', { weave: 'woven', gsm: 140, sheen: 'soft', stretch: 2 }],
  [/\bleather\b/, 'leather', { weave: 'hide', gsm: 400, sheen: 'soft', stretch: 0 }],
  [/\bsuede\b/, 'suede', { weave: 'hide', gsm: 300, sheen: 'matte', stretch: 0 }],
  [/\bjersey\b/, 'jersey', { weave: 'knit', gsm: 180, sheen: 'matte', stretch: 15 }],
  [/\bfleece\b/, 'fleece', { weave: 'knit', gsm: 300, sheen: 'matte', stretch: 8 }],
  [/\bterry(?:cloth)?\b/, 'terry', { weave: 'knit', gsm: 350, sheen: 'matte', stretch: 5 }],
  [/\bpoplin\b/, 'poplin', { weave: 'woven', gsm: 120, sheen: 'matte', stretch: 0 }],
  [/\bvoile\b/, 'voile', { weave: 'woven', gsm: 80, sheen: 'soft', stretch: 0 }],
  [/\btulle\b/, 'tulle', { weave: 'lace', gsm: 40, sheen: 'soft', stretch: 0 }],
  [/\bcrepe\b/, 'crepe', { weave: 'woven', gsm: 130, sheen: 'soft', stretch: 0 }],
  [/\blinen\b/, 'linen', { weave: 'woven', gsm: 185, sheen: 'matte', stretch: 0 }],
  [/\bcotton\b/, 'cotton', { weave: 'woven', gsm: 160, sheen: 'matte', stretch: 1 }],
  [/\bsilk\b/, 'silk', { weave: 'satin', gsm: 85, sheen: 'lustrous', stretch: 0 }],
  [/\bsatin\b/, 'satin', { weave: 'satin', gsm: 110, sheen: 'lustrous', stretch: 0 }],
  [/\bwool\b/, 'wool', { weave: 'woven', gsm: 300, sheen: 'matte', stretch: 2 }],
  [/\btweed\b/, 'tweed', { weave: 'twill', gsm: 380, sheen: 'matte', stretch: 0 }],
  [/\bdenim\b/, 'denim', { weave: 'twill', gsm: 380, sheen: 'matte', stretch: 1 }],
  [/\bvelvet\b/, 'velvet', { weave: 'woven', gsm: 320, sheen: 'lustrous', stretch: 0 }],
  [/\bnylon\b/, 'nylon', { weave: 'woven', gsm: 120, sheen: 'soft', stretch: 5 }],
  [/\blace\b/, 'lace', { weave: 'lace', gsm: 90, sheen: 'matte', stretch: 5 }],
  [/\bcanvas\b/, 'canvas', { weave: 'woven', gsm: 350, sheen: 'matte', stretch: 0 }],
  [/\bknit\b/, 'knit', { weave: 'knit', gsm: 280, sheen: 'matte', stretch: 12 }],
  [/\bviscose\b|\brayon\b/, 'viscose', { weave: 'woven', gsm: 120, sheen: 'soft', stretch: 1 }],
];

// color words — local copy of world.ts COLORS (core→core cycle avoided)
const COLOR_RE = /\b(white|black|red|blue|green|silver|gold|golden|pink|purple|orange|yellow|brown|grey|gray|cream|ivory|navy|teal|maroon|beige|charcoal|amber|copper|bronze|crimson|scarlet|violet)\b/;

/** named lengths → overall length cm (a size-M base) */
const LENGTH_NAMES: [RegExp, number][] = [
  [/\bfloor[- ]length\b|\bfloor\b/, 145],
  [/\bmaxi\b/, 135],
  [/\bmidaxi\b/, 125],
  [/\bmid-?calf\b|\btea[- ]length\b/, 120],
  [/\bmidi\b/, 110],
  [/\bknee[- ]length\b|\bknee\b/, 95],
  [/\bmini\b/, 45],
  [/\bshort\b/, 55],
  [/\bankle[- ]length\b|\bankle\b/, 140],
];

/** adjectives that scale fabric weight */
const WEIGHT_WORDS: [RegExp, number][] = [
  [/\bultra-?light\w*|featherweight\b/, 0.55],
  [/\blightweight\b|\blight\b/, 0.7],
  [/\bmid-?weight\b|\bmedium weight\b/, 1],
  [/\bheavyweight\b/, 1.4],
  [/\bheavy\b/, 1.3],
  [/\bchunky\b/, 1.35],
  [/\bsheer\b/, 0.5],
  [/\bgauzy\b/, 0.55],
];

const SIZES: Record<string, number> = { xs: 0.88, s: 0.94, m: 1, l: 1.08, xl: 1.18, '2xl': 1.28 };

const REGION_WORDS: [RegExp, FitRegion][] = [
  [/\bshoulders?\b|\bshoulder line\b/, 'shoulder'],
  [/\b(?:chest|bust|bodice|torso)\b/, 'chest'],
  [/\bwaist(?:line)?\b/, 'waist'],
  [/\bhips?\b|\bseat\b/, 'hip'],
  [/\bhem\s*sweep\b|\bhem(?:line)?\b|\bbottom edge\b|\bsweep\b|\bleg opening\b|\bcuffs?\b/, 'hemSweep'],
  [/\boverall length\b|\blength\b/, 'length'],
  [/\binseam\b/, 'length'],
  [/\bsleeves?\b/, 'sleeve'],
];

const fitOf = (spec: GarmentSpec, r: FitRegion): Measure | undefined => spec.fit[r];

function fabricFromWords(t: string): { name: string; fiber: string; def: FabricDef; gsmScale: number; stretch?: number } | null {
  let hit: { name: string; fiber: string; def: FabricDef } | null = null;
  for (const [re, fiber, def] of FABRICS) {
    const m = t.match(re);
    if (m) { hit = { name: m[0], fiber, def }; break; }
  }
  if (!hit) return null;
  let gsmScale = 1;
  for (const [re, s] of WEIGHT_WORDS) if (re.test(t)) { gsmScale = s; break; }
  const stretch = /\b(?:4-?way|two-?way|2-?way)\s+stretch\b|\bstretchy\b|\bstretch\b/.test(t)
    ? Math.max(hit.def.stretch, /\b4-?way\b/.test(t) ? 30 : 15) : undefined;
  const gsmM = t.match(/\b(\d{2,3})\s*gsm\b/);
  const stretchM = t.match(/\b(\d{1,2})\s*%\s*stretch\b/);
  return {
    ...hit,
    gsmScale: gsmM ? +gsmM[1] / hit.def.gsm : gsmScale,
    stretch: stretchM ? +stretchM[1] : stretch,
  };
}

function mkFabric(hit: { name: string; fiber: string; def: FabricDef; gsmScale: number; stretch?: number }, source: Provenance): FabricSpec {
  return {
    name: hit.name,
    fiber: hit.fiber,
    weave: hit.def.weave,
    weightGsm: { value: Math.round(hit.def.gsm * hit.gsmScale), source: 'assumed' }, // the gsm figure is world knowledge even when the fiber is stated
    stretchPct: { value: hit.stretch ?? hit.def.stretch, source: hit.stretch !== undefined ? 'stated' : 'assumed' },
    sheen: hit.def.sheen,
    source,
  };
}

// ── draft: utterance → GarmentSpec ──────────────────────────

export interface GarmentDraft { subject: string; spec: GarmentSpec }

/** "imagine a linen summer dress" / bare "a heavyweight wool
    peacoat" → a full spec. Returns null when the clause isn't a
    garment ask (question words, no garment noun, or an edit on
    an existing subject that names no garment). */
export function garmentDraftFromText(t: string, opts: { hasSubject: boolean }): GarmentDraft | null {
  const s = t.toLowerCase().trim();
  const gm = s.match(GARMENT_NOUN);
  if (!gm || gm.index === undefined) return null;
  // the garment noun must be the head of the ask — "a boutique
  // with dresses" is a shop, not a garment; "a rack of coats"
  // is furniture. "a pair of trousers" stays a garment.
  const before = s.slice(0, gm.index);
  if (/\b(with|and|inside|containing|of)\b/.test(before) && !/\bpair of\s*$/.test(before)) return null;
  // "a dress shop" / "a suit collection" — the garment word is
  // an adjective for the thing that follows it
  const after = s.slice(gm.index + gm[0].length);
  if (/^\s*(shop|store|boutique|studio|brand|label|collection|line|show|runway|district|factory|maker|designer|size|rack|form|mannequin|dummy|hanger|box|bag)\b/.test(after)) return null;
  // question words without a creation verb are asks ABOUT garments
  const verb = /\b(imagine|imagining|design|designing|create|creating|make|making|build|building|draft|sketch|want|picture|picturing|dream|idea|concept|invent|try|thinking of|show me|sew|cut|tailor|wear|wearing|style)\b/.test(s);
  if (!verb && opts.hasSubject) return null;
  if (!verb && /^(?:how|what|why|does|do|is|are|can|could|would|should|will|where|when)\b/.test(s)) return null;

  // the garment noun the phrase hangs on — last alias that hits
  let kind = 'dress';
  for (const [re, k] of KIND_ALIASES) { re.lastIndex = 0; if (re.test(s)) kind = k; }
  const def = KINDS[kind];

  const fit: Partial<Record<FitRegion, Measure>> = {};
  for (const [r, cm] of Object.entries(def.fit) as [FitRegion, number][]) fit[r] = { cm, source: 'assumed' };
  if (def.sleeveCm !== undefined) fit.sleeve = { cm: def.sleeveCm, source: 'assumed' };

  // stated size letter scales the assumed base
  const sizeM = s.match(/\bsize\s+(xs|s|m|l|xl|2xl)\b/) ?? s.match(/\b(xs|s|m|l|xl|2xl)\s+size\b/);
  if (sizeM && SIZES[sizeM[1]]) {
    const f = SIZES[sizeM[1]];
    for (const r of Object.keys(fit) as FitRegion[]) fit[r] = { cm: Math.round(fit[r]!.cm * f), source: 'stated' };
  }

  // stated measures — "a 32 inch waist", "the waist is 80cm", "waist of 80"
  for (const [re, region] of REGION_WORDS) {
    const word = re.source.replace(/\\b/g, '');
    const num =
      s.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(cm|in(?:ch(?:es)?)?)\\s*(?:waist|inch)?\\s*${word}`)) ??
      s.match(new RegExp(`${word}[^\\d]{0,12}?(\\d+(?:\\.\\d+)?)\\s*(cm|in(?:ch(?:es)?)?)`));
    if (num) {
      const v = +num[1];
      const cm = /in\b/.test(num[2]) && num[2] !== 'cm' ? Math.round(v * 2.54) : Math.round(v);
      if (cm >= REGION_BOUNDS[region][0] - 15 && cm <= REGION_BOUNDS[region][1] + 40)
        fit[region] = { cm: Math.min(Math.max(cm, REGION_BOUNDS[region][0]), REGION_BOUNDS[region][1]), source: 'stated' };
    }
  }

  // named length — "floor length", "a midi dress", "cropped"
  for (const [re, cm] of LENGTH_NAMES) {
    if (re.test(s) && fit.length) { fit.length = { cm, source: 'stated' }; break; }
  }
  if (/\bcropped?\b|\bcrop\b/.test(s) && fit.length) fit.length = { cm: Math.round(fit.length.cm * 0.62), source: 'stated' };
  if (/\bsummer\b/.test(s) && fit.length && kind === 'dress') fit.length = { cm: Math.min(fit.length.cm, 100), source: 'assumed' };
  if (/\bshort\b/.test(s) && kind === 'shorts') fit.length = { cm: 45, source: 'assumed' };

  // silhouette — last word wins ("a tailored a-line coat" → the
  // second noun-ish silhouette is the cut)
  let silhouette = def.silhouette;
  for (const [re, name] of SILHOUETTES) { re.lastIndex = 0; if (re.test(s)) silhouette = name; }
  // "tailored wool trousers" — 'tailored' is the silhouette word
  const fabricHit = fabricFromWords(s);
  const fabric = mkFabric(fabricHit ?? { name: `${kind} cloth`, fiber: guessFiber(kind), def: FABRICS.find(([, f]) => f === guessFiber(kind))![2], gsmScale: 1 }, fabricHit ? 'stated' : 'assumed');

  const colorM = s.match(COLOR_RE);
  const spec: GarmentSpec = {
    version: 1, kind, silhouette, fabric, fit,
    color: colorM ? { name: colorM[1], source: 'stated' } : undefined,
    notes: [],
  };
  if (!fabricHit) spec.notes.push(`fabric assumed — ${fabric.name} guessed from typical ${kind} cloth`);
  if (sizeM) spec.notes.push(`fit scaled to stated size ${sizeM[1].toUpperCase()}`);
  spec.notes.push('measurements assumed on a size-M base until you state them');
  spec.notes.push('drape read is illustrative — an approximation from fabric weight and silhouette, not a fit check');
  return { subject: subjectOf(s), spec };
}

function guessFiber(kind: string): string {
  if (/dress|gown/.test(kind)) return 'cotton';
  if (/coat|peacoat|trench|jacket|blazer|suit/.test(kind)) return 'wool';
  if (/sweater|cardigan|hoodie/.test(kind)) return 'knit';
  if (/pants|jeans|shorts/.test(kind)) return 'denim';
  if (/shirt|blouse|top|skirt/.test(kind)) return 'cotton';
  return 'cotton';
}

function subjectOf(s: string): string {
  return s
    .replace(/^(?:i'?m\s+)?(?:imagining|imagine|picturing|thinking of|thinking about|dreaming of|picture|design(?:ing)?|creat(?:e|ing)|mak(?:e|ing)|build(?:ing)?|draft(?:ing)?|sketch(?:ing)?|invent(?:ing)?|want|show me|let'?s (?:do|make|build|imagine)|how about|what about|try)\s+/, '')
    .replace(/^(?:to\s+)?(?:a|an|the|my|our|some|one)\s+/, '')
    .replace(/\s*(?:please|now)\s*$/, '')
    .trim();
}

// ── edits: utterance → typed GarmentEdits ───────────────────

export type GarmentEdit =
  | { kind: 'length'; op: 'longer' | 'shorter' | 'set'; cm?: number; by?: number; pct?: number }
  | { kind: 'sleeve'; op: 'add' | 'remove' | 'longer' | 'shorter' | 'set'; cm?: number; by?: number; pct?: number }
  | { kind: 'fit'; region: FitRegion | 'all'; op: 'tighter' | 'looser' | 'set'; cm?: number; by?: number; pct?: number }
  | { kind: 'fabric'; name?: string; fiber?: string; weave?: FabricSpec['weave']; gsm?: number; gsmSource?: Provenance; gsmScale?: number; stretchPct?: number; stretchSource?: Provenance; sheen?: FabricSpec['sheen'] }
  | { kind: 'color'; color: string }
  | { kind: 'detail'; detail: string; op: 'add' | 'remove' }
  | { kind: 'silhouette'; silhouette: string; garmentKind?: string };
const cmOf = (v: number, unit: string) => (/in\b/.test(unit) && unit !== 'cm' ? Math.round(v * 2.54) : Math.round(v));

/** parse one clause into typed garment edits — runs only when a
    garment spec is live. Multiple edits per clause are fine:
    "tighter at the waist and longer sleeves" lands both. */
export function garmentEditsFromText(t: string, spec: GarmentSpec): GarmentEdit[] {
  const s = t.toLowerCase().trim();
  const edits: GarmentEdit[] = [];

  // ── "too tight / too short / too heavy" — honest direction fixes ──
  const tooM = s.match(/\btoo\s+(tight|loose|baggy|short|long|heavy|bulky|stiff)\b/);
  if (tooM) {
    const x = tooM[1];
    if (x === 'tight') edits.push({ kind: 'fit', region: 'all', op: 'looser' });
    if (x === 'loose' || x === 'baggy') edits.push({ kind: 'fit', region: 'all', op: 'tighter' });
    if (x === 'short') edits.push({ kind: 'length', op: 'longer' });
    if (x === 'long') edits.push({ kind: 'length', op: 'shorter' });
    if (x === 'heavy' || x === 'bulky') edits.push({ kind: 'fabric', gsmScale: 0.75 });
    if (x === 'stiff') edits.push({ kind: 'fabric', gsmScale: 0.8 });
  }

  // ── verb forms — "lengthen the hem", "reduce the waist 4cm" ──
  const verbM = s.match(/\b(lengthen|shorten|increase|decrease|reduce|raise|lower|grow|shrink)\s+(?:the\s+|it'?s?\s+|them\s+)?(hem|hemline|length|inseam|skirt|dress|coat|sleeves?|waist|chest|hips?|bodice|fit|ease|size|weight|fabric)?\s*(?:by\s+)?(\d+(?:\.\d+)?)?\s*(%|cm|in(?:ch(?:es)?)?)?\b/);
  if (verbM) {
    const v = verbM[1], regW = verbM[2] ?? '', amt = verbM[3] ? +verbM[3] : undefined, unit = verbM[4];
    const isCm = unit === 'cm' || /in(?:ch)/.test(unit ?? '');
    const delta = amt !== undefined && isCm ? cmOf(amt, unit!) : undefined;
    const pctv = amt !== undefined && unit === '%' ? amt : undefined;
    if (/sleeve/.test(regW)) {
      if (/lengthen|increase|raise|grow/.test(v)) edits.push({ kind: 'sleeve', op: 'longer', by: delta, pct: pctv });
      else edits.push({ kind: 'sleeve', op: 'shorter', by: delta, pct: pctv });
    } else if (/waist|chest|hip|bodice|fit|ease|size/.test(regW)) {
      const region: FitRegion = /waist/.test(regW) ? 'waist' : /chest|bodice/.test(regW) ? 'chest' : /hip/.test(regW) ? 'hip' : 'waist';
      if (/increase|raise|grow|lengthen/.test(v)) edits.push({ kind: 'fit', region, op: 'looser', by: delta, pct: pctv });
      else edits.push({ kind: 'fit', region, op: 'tighter', by: delta, pct: pctv });
    } else if (/weight|fabric/.test(regW)) {
      edits.push({ kind: 'fabric', gsmScale: /increase|raise|grow/.test(v) ? 1.25 : 0.8 });
    } else if (regW || /lengthen|shorten/.test(v)) {
      if (/lengthen|increase|raise|grow/.test(v)) edits.push({ kind: 'length', op: 'longer', by: delta, pct: pctv });
      else edits.push({ kind: 'length', op: 'shorter', by: delta, pct: pctv });
    }
  }

  // ── construction details — "give it a collar", "add pockets" ──
  const det = s.match(/\b(?:add|give\s+(?:it|them|the\s+\w+)|with|put on|attach)\s+(?:a\s+|an\s+|some\s+|the\s+)?(collar|hood|pockets?|belt|cuffs?|buttons?|zip(?:per)?|lining|train|bow|pleats?|ruffles?|embroidery|trim|lapels?)\b/)
    ?? s.match(/\b(?:remove|lose|drop|take off|cut off|no)\s+(?:the\s+|its\s+)?(collar|hood|pockets?|belt|cuffs?|buttons?|zip(?:per)?|train|bow|pleats?|ruffles?|trim|lapels?)\b/);
  if (det) {
    const removing = /\b(remove|lose|drop|take off|cut off|no)\b/.test(det[0]);
    edits.push({ kind: 'detail', detail: det[1].replace(/s$/, ''), op: removing ? 'remove' : 'add' });
  }

  // ── sleeves: add / remove / length ──
  if (/\b(?:add|give\s+(?:it|the\s+\w+)|with|put on)\s+(?:some\s+|a\s+pair of\s+)?(?:long\s+)?sleeves\b/.test(s)) {
    edits.push({ kind: 'sleeve', op: 'add' });
  } else if (/\b(?:remove|lose|drop|take off|cut off|no)\s+(?:the\s+)?sleeves\b|\bsleeveless\b|\bgo sleeveless\b/.test(s)) {
    edits.push({ kind: 'sleeve', op: 'remove' });
  } else {
    const slLen = s.match(/\b(?:make\s+(?:the\s+|it'?s\s+)?sleeves|sleeves)\s+(longer|shorter)\b/)
      ?? s.match(/\b(longer|shorter)\s+sleeves\b/)
      ?? s.match(/\b(long|short)(?:en)?\s+the\s+sleeves\b/);
    if (slLen) edits.push({ kind: 'sleeve', op: /^short/.test(slLen[1]) ? 'shorter' : 'longer' });
    const slSet = s.match(/\bsleeves?\s+(?:to|of|at|=|is|are|be)\s*(\d+(?:\.\d+)?)\s*(cm|in(?:ch(?:es)?)?)/);
    if (slSet) edits.push({ kind: 'sleeve', op: 'set', cm: cmOf(+slSet[1], slSet[2]) });
  }

  // ── length: hem / overall ──
  const lenPct = s.match(/\b(\d{1,2})\s*%\s*(longer|shorter)\b/) ?? s.match(/\b(longer|shorter)\s+by\s+(\d{1,2})\s*%\b/);
  const lenWord = s.match(/\b(?:make\s+(?:it|them|the\s+\w+)|go|hem(?:line)?|skirt|dress|coat|length|it)\s*(?:a bit\s+|a little\s+|much\s+)?(longer|shorter)\b/)
    ?? s.match(/\b(longer|shorter)\s+(?:hem|hemline|skirt|dress|coat|length|it|them)\b/);
  const lenSet = s.match(/\b(?:the\s+)?(?:hem|hemline|skirt|dress|coat|length|inseam|it|they)\s+(?:is|are|be|to|at|=|of)\s*(\d+(?:\.\d+)?)\s*(cm|in(?:ch(?:es)?)?)\b/);
  let lenSetCm = lenSet ? cmOf(+lenSet[1], lenSet[2]) : undefined;
  for (const [re, cm] of LENGTH_NAMES) if (re.test(s)) { lenSetCm = cm; break; }
  if (/\bcrop(?:ped)?\b/.test(s) && spec.fit.length) lenSetCm = Math.round(spec.fit.length.cm * 0.62);
  if (lenSetCm !== undefined && !/sleeve/.test(s)) edits.push({ kind: 'length', op: 'set', cm: lenSetCm });
  else if (lenPct) edits.push({ kind: 'length', op: lenPct[2] === 'shorter' || /shorter/.test(lenPct[0]) ? 'shorter' : 'longer', pct: +(lenPct[1].match(/\d+/) ? lenPct[1] : lenPct[2]) });
  else if (lenWord && !/sleeve|shoulder/.test(s)) edits.push({ kind: 'length', op: lenWord[1] === 'shorter' ? 'shorter' : 'longer' });
  else if (/^(?:a bit |a little |much )?(longer|shorter)$/.test(s)) edits.push({ kind: 'length', op: s.includes('shorter') ? 'shorter' : 'longer' });

  // ── fit: tighter / looser / stated numbers ──
  const fitRev = s.match(/\b(?:make\s+)?(?:the\s+)?(waist|waistline|chest|bust|bodice|hips?|seat|shoulders?|hem|hemline|legs?|skirt)\s+(tighter|looser|closer|roomier|wider|fuller|slimmer|narrower)\b/);
  const fitDir = s.match(/\b(tighter|looser|closer|roomier|snugger|wider|fuller|nipped|let out|taken in|taken-in)\s*(?:fit|cut)?\s*(?:at|around|through|in|across|over)?\s*(?:the\s+)?(waist|waistline|chest|bust|bodice|torso|hips?|seat|shoulders?|hemline?|hem sweep|legs?|bottom|skirt|all over|everywhere|overall)?\b/)
    ?? s.match(/\b(?:take|took)\s+(?:it|them|the\s+\w+)\s+in\s*(?:at|around)?\s*(?:the\s+)?(waist|waistline|chest|bodice|hips?|seat|sides?)?\b/)
    ?? s.match(/\blet\s+(?:it|them|the\s+\w+)\s+out\s*(?:at|around)?\s*(?:the\s+)?(waist|waistline|chest|bodice|hips?|seat|sides?)?\b/);
  if (fitDir) {
    let op: 'tighter' | 'looser' = /looser|roomier|wider|fuller|let out/.test(fitDir[0]) ? 'looser' : 'tighter';
    const regionW = fitDir[2] ?? fitDir[1];
    const region: FitRegion | 'all' =
      /waist/.test(regionW ?? '') ? 'waist'
      : /chest|bust|bodice|torso/.test(regionW ?? '') ? 'chest'
      : /hip|seat/.test(regionW ?? '') ? 'hip'
      : /shoulder/.test(regionW ?? '') ? 'shoulder'
      : /hem|legs?|bottom|skirt/.test(regionW ?? '') ? 'hemSweep'
      : 'all';
    const pctM = s.match(/\b(\d{1,2})\s*%\s*(tighter|looser)\b/);
    edits.push({ kind: 'fit', region, op, pct: pctM ? +pctM[1] : undefined });
  }
  if (fitRev) {
    const region: FitRegion =
      /waist/.test(fitRev[1]) ? 'waist' : /chest|bust|bodice/.test(fitRev[1]) ? 'chest'
      : /hip|seat/.test(fitRev[1]) ? 'hip' : /shoulder/.test(fitRev[1]) ? 'shoulder' : 'hemSweep';
    edits.push({ kind: 'fit', region, op: /looser|roomier|wider|fuller/.test(fitRev[2]) ? 'looser' : 'tighter' });
  }
  // stated region numbers — "the waist is 80cm", "waist of 32 inches"
  for (const [re, region] of REGION_WORDS) {
    if (region === 'sleeve' || region === 'length' || region === 'hemSweep') continue; // those land above / on 'hem sweep'
    const word = re.source.replace(/\\b/g, '');
    const m = s.match(new RegExp(`(?:the\\s+)?(?:${word})\\s*(?:is|are|be|to|at|=|of)\\s*(\\d+(?:\\.\\d+)?)\\s*(cm|in(?:ch(?:es)?)?)`))
      ?? s.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(cm|in(?:ch(?:es)?)?)\\s*(?:${word})`));
    if (m && m[1] !== undefined) edits.push({ kind: 'fit', region, op: 'set', cm: cmOf(+m[1], m[2]) });
  }
  const sweepSet = s.match(/\bhem\s*sweep\s+(?:is|to|of|=)\s*(\d+(?:\.\d+)?)\s*(cm|in)/);
  if (sweepSet) edits.push({ kind: 'fit', region: 'hemSweep', op: 'set', cm: cmOf(+sweepSet[1], sweepSet[2]) });
  if (/\bslimmer\s+(?:fit|legs?|cut|silhouette)\b|\bslim (?:it|them) down\b/.test(s)) edits.push({ kind: 'fit', region: 'all', op: 'tighter' });

  // ── fabric: swaps + weight ──
  const fabPhrase =
    s.match(/\b(?:switch|change|swap|convert|turn|go|move)\s+(?:it|them|the\s+\w+)?\s*(?:to|into|over to|in)\s+(?:a\s+|an\s+)?(.+?)\s*$/) ??
    s.match(/\b(?:use|make it|make the \w+|do it in|out of|in)\s+((?:a\s+|an\s+)?[\w '-]+?)\s*$/);
  if (fabPhrase) {
    const hit = fabricFromWords(fabPhrase[1]);
    if (hit && !COLOR_RE.test(fabPhrase[1].replace(hit.name, ''))) {
      const f = mkFabric(hit, 'stated');
      edits.push({ kind: 'fabric', name: f.name, fiber: f.fiber, weave: f.weave, gsm: f.weightGsm.value, gsmSource: 'assumed', stretchPct: f.stretchPct.value, stretchSource: hit.stretch !== undefined ? 'stated' : 'assumed', sheen: f.sheen });
    }
  }
  const gsmM = s.match(/\b(\d{2,3})\s*gsm\b/);
  if (gsmM) edits.push({ kind: 'fabric', gsm: +gsmM[1] });
  if (/\b(?:heavier|thicker|beefier|chunkier|weightier)\b/.test(s) && /\b(?:fabric|cloth|material|weight|knit|wool|cotton|denim|it|them|make)\b/.test(s))
    edits.push({ kind: 'fabric', gsmScale: 1.3 });
  if (/\b(?:lighter|thinner|airier)\b/.test(s) && /\b(?:fabric|cloth|material|weight|knit|it|them|make)\b/.test(s))
    edits.push({ kind: 'fabric', gsmScale: 0.75 });
  if (/\bmore (?:structured|sculpted|crisp)\b|\bstructure it\b/.test(s)) edits.push({ kind: 'fabric', gsmScale: 1.25 });
  if (/\bmore (?:fluid|drapey|flowing)\b|\bflowier\b|\bdrapier\b/.test(s)) edits.push({ kind: 'fabric', gsmScale: 0.8 });

  // ── color ──
  const col = s.match(/\b(?:make|paint|dye|color|colour|turn|go|in)\s+(?:it|them|the\s+\w+|this|that)?\s*(?:a\s+|an\s+)?(?:deep|dark|light|pale|bright|rich|soft|muted)?\s*(white|black|red|blue|green|silver|gold|golden|pink|purple|orange|yellow|brown|grey|gray|cream|ivory|navy|teal|maroon|beige|charcoal|amber|copper|bronze|crimson|scarlet|violet)\b/);
  if (col) edits.push({ kind: 'color', color: col[1] });

  // ── silhouette ──
  const sil = s.match(/\b(?:a\s+|an\s+|more\s+|make it\s+|make it a\s+|make it an\s+|go\s+|turn it into a\s+|become\s+|cut it\s+)?(a-?line|pencil|sheath|ball ?gown|ballgown|mermaid|empire|wrap|boxy|oversized|tailored|relaxed|slim|skinny|straight|wide-?leg|bootcut|flared?|pleated|column|bodycon|fit[- ]and[- ]flare|shift)\b\s*(skirt|dress|coat|cut|fit|silhouette)?\s*$/);
  if (sil && /\b(?:make|more|a\s|an\s|go|turn|become|cut|in)\b/.test(s) && !/\bsize\b|fabric|color|colour/.test(s)) {
    const silEdit: Extract<GarmentEdit, { kind: 'silhouette' }> = { kind: 'silhouette', silhouette: sil[1].replace(/\s+/g, '-') };
    // "make it a pencil skirt" on a dress → the kind changes too
    const kindM = s.match(GARMENT_NOUN);
    if (kindM) for (const [re, k] of KIND_ALIASES) {
      re.lastIndex = 0;
      if (re.test(kindM[0])) { if (k !== spec.kind) silEdit.garmentKind = k; break; }
    }
    edits.push(silEdit);
  }

  // de-dupe — two patterns can land the same op on one clause
  return edits.filter((e, i) => edits.findIndex((x) => JSON.stringify(x) === JSON.stringify(e)) === i);
}

// ── apply: spec + edit → new spec | honest rejection ────────

export const REGION_BOUNDS: Record<FitRegion, [number, number]> = {
  shoulder: [30, 70], chest: [60, 200], waist: [50, 170], hip: [60, 220],
  hemSweep: [30, 400], length: [25, 220], sleeve: [10, 95],
};

const TORSO_REGIONS: FitRegion[] = ['shoulder', 'chest', 'waist', 'hip', 'hemSweep', 'length'];

export function applyGarmentEdit(spec: GarmentSpec, edit: GarmentEdit): { spec?: GarmentSpec; note?: string; error?: string } {
  const next: GarmentSpec = { ...spec, fabric: { ...spec.fabric, weightGsm: { ...spec.fabric.weightGsm }, stretchPct: { ...spec.fabric.stretchPct } }, fit: { ...spec.fit }, notes: [...spec.notes] };
  const bump = (r: FitRegion, cm: number, stated: boolean): string | null => {
    const m = fitOf(next, r);
    if (!m) return `a ${next.kind} has no ${r === 'hemSweep' ? 'hem' : r} to adjust`;
    const [lo, hi] = REGION_BOUNDS[r];
    const v = Math.min(Math.max(cm, lo), hi);
    next.fit[r] = { cm: v, source: stated ? 'stated' : m.source };
    return null;
  };

  switch (edit.kind) {
    case 'length': {
      if (!next.fit.length) return { error: `a ${next.kind} has no length to adjust` };
      const cur = next.fit.length.cm;
      const cm = edit.cm ?? (edit.by !== undefined ? cur + edit.by : edit.pct ? cur * (1 + (edit.op === 'shorter' ? -1 : 1) * edit.pct / 100) : cur + (edit.op === 'shorter' ? -10 : 10));
      const err = bump('length', Math.round(cm), edit.cm !== undefined);
      if (err) return { error: err };
      return { spec: next, note: `length → ${next.fit.length.cm} cm` };
    }
    case 'sleeve': {
      if (edit.op === 'add') {
        if (next.fit.sleeve) return { error: 'it already has sleeves' };
        next.fit.sleeve = { cm: KINDS[next.kind]?.sleeveCm ?? 58, source: 'assumed' };
        next.notes.push('sleeves added — length assumed until you state it');
        return { spec: next, note: 'sleeves added' };
      }
      if (edit.op === 'remove') {
        if (!next.fit.sleeve) return { error: `a ${next.kind} has no sleeves to remove` };
        delete next.fit.sleeve;
        return { spec: next, note: 'sleeves removed' };
      }
      if (!next.fit.sleeve) return { error: `a ${next.kind === 'dress' || next.kind === 'gown' ? 'sleeveless ' + next.kind : next.kind} has no sleeves — say "add sleeves" first` };
      const cur = next.fit.sleeve.cm;
      const cm = edit.cm ?? (edit.by !== undefined ? cur + edit.by : edit.pct ? cur * (1 + (edit.op === 'shorter' ? -1 : 1) * edit.pct / 100) : cur + (edit.op === 'shorter' ? -6 : 6));
      const err = bump('sleeve', Math.round(cm), edit.cm !== undefined);
      if (err) return { error: err };
      return { spec: next, note: `sleeve → ${next.fit.sleeve.cm} cm` };
    }
    case 'fit': {
      if (edit.op === 'set' && edit.cm !== undefined) {
        const r = edit.region === 'all' ? 'waist' : edit.region;
        const err = bump(r, edit.cm, true);
        if (err) return { error: err };
        return { spec: next, note: `${r} → ${edit.cm} cm` };
      }
      const regions: FitRegion[] = edit.region === 'all'
        ? TORSO_REGIONS.filter((r) => next.fit[r])
        : [edit.region];
      const allowed = regions.filter((r) => next.fit[r]);
      if (!allowed.length) {
        const name = edit.region === 'hemSweep' ? 'hem' : edit.region;
        return { error: `a ${next.kind} has no ${name} to ${edit.op === 'tighter' ? 'take in' : 'let out'}` };
      }
      const step = (r: FitRegion) => {
        const m = next.fit[r]!;
        const pct = edit.pct ?? 0;
        const d = edit.by ?? (pct ? m.cm * pct / 100 : (edit.op === 'tighter' ? -4 : 6));
        bump(r, Math.round(m.cm + d), false);
      };
      for (const r of allowed) step(r);
      const label = allowed.length > 1 ? 'overall fit' : allowed[0] === 'hemSweep' ? 'hem' : allowed[0];
      return { spec: next, note: `${label} ${edit.op}${edit.pct ? ` ${edit.pct}%` : ''} — ${allowed.map((r) => `${r === 'hemSweep' ? 'hem' : r} ${next.fit[r]!.cm} cm`).join(', ')}` };
    }
    case 'fabric': {
      if (edit.gsmScale !== undefined) {
        const v = Math.round(next.fabric.weightGsm.value * edit.gsmScale);
        next.fabric.weightGsm = { value: Math.min(Math.max(v, 30), 900), source: next.fabric.weightGsm.source };
        return { spec: next, note: `fabric weight → ${next.fabric.weightGsm.value} gsm` };
      }
      if (edit.fiber || edit.weave || edit.gsm || edit.stretchPct !== undefined || edit.sheen) {
        next.fabric = {
          name: edit.name ?? next.fabric.name,
          fiber: edit.fiber ?? next.fabric.fiber,
          weave: edit.weave ?? next.fabric.weave,
          weightGsm: { value: edit.gsm ?? next.fabric.weightGsm.value, source: edit.gsm !== undefined ? (edit.gsmSource ?? 'stated') : next.fabric.weightGsm.source },
          stretchPct: { value: edit.stretchPct ?? next.fabric.stretchPct.value, source: edit.stretchPct !== undefined ? (edit.stretchSource ?? 'stated') : next.fabric.stretchPct.source },
          sheen: edit.sheen ?? next.fabric.sheen,
          source: edit.fiber ? 'stated' : next.fabric.source,
        };
        return { spec: next, note: `fabric → ${next.fabric.name}` };
      }
      return { error: 'no fabric change named' };
    }
    case 'color': {
      next.color = { name: edit.color, source: 'stated' };
      return { spec: next, note: `color → ${edit.color}` };
    }
    case 'detail': {
      next.details = [...(next.details ?? [])];
      if (edit.op === 'add') {
        if (next.details.some((d) => d.name === edit.detail)) return { error: `it already has ${edit.detail === 'collar' ? 'a collar' : edit.detail + 's'}` };
        next.details.push({ name: edit.detail, source: 'stated' });
        return { spec: next, note: `${edit.detail} added` };
      }
      if (!next.details.some((d) => d.name === edit.detail)) return { error: `no ${edit.detail} on this ${next.kind}` };
      next.details = next.details.filter((d) => d.name !== edit.detail);
      return { spec: next, note: `${edit.detail} removed` };
    }
    case 'silhouette': {
      if (edit.garmentKind && edit.garmentKind !== next.kind) {
        const def = KINDS[edit.garmentKind];
        if (!def) return { error: `i don't know the cut of a ${edit.garmentKind} yet` };
        // carry the stated measures across; new regions fill assumed
        const fit: Partial<Record<FitRegion, Measure>> = {};
        for (const [r, cm] of Object.entries(def.fit) as [FitRegion, number][])
          fit[r] = next.fit[r] ?? { cm, source: 'assumed' };
        if (def.sleeveCm !== undefined) fit.sleeve = next.fit.sleeve ?? { cm: def.sleeveCm, source: 'assumed' };
        next.fit = fit;
        next.kind = edit.garmentKind;
        next.notes.push(`re-cut as a ${edit.garmentKind} — unmeasured regions assumed`);
      }
      next.silhouette = edit.silhouette;
      // a silhouette is a cut decision — nudge unmeasured ease honestly
      const nudge = edit.silhouette === 'oversized' ? 8 : edit.silhouette === 'slim' || edit.silhouette === 'skinny' || edit.silhouette === 'bodycon' ? -4 : 0;
      if (nudge) for (const r of ['chest', 'waist', 'hip'] as FitRegion[]) if (next.fit[r]) bump(r, next.fit[r]!.cm + nudge, false);
      return { spec: next, note: `silhouette → ${edit.silhouette}` };
    }
  }
}

// ── drape: the illustrative read ────────────────────────────

export interface DrapeRead { index: number; cls: 'structured' | 'crisp' | 'fluid' | 'flowing'; label: string }

/** 0 (holds its shape) → 1 (liquid). Derived from gsm, weave,
    stretch and silhouette — illustrative, never a fit check. */
export function drapeOf(spec: GarmentSpec): DrapeRead {
  const gsm = spec.fabric.weightGsm.value;
  let x = 1 - (gsm - 50) / 750;
  x += { knit: 0.10, satin: 0.05, lace: 0.08, woven: 0, twill: -0.10, hide: -0.35 }[spec.fabric.weave];
  x += spec.fabric.stretchPct.value / 300;
  x += /tailored|structured|boxy/.test(spec.silhouette) ? -0.15
    : /a-line|fit-and-flare|ballgown|flared|wrap/.test(spec.silhouette) ? 0.10
    : /pencil|slim|skinny|bodycon|sheath|column/.test(spec.silhouette) ? -0.05 : 0;
  x = Math.min(1, Math.max(0, x));
  const cls = x < 0.28 ? 'structured' : x < 0.55 ? 'crisp' : x < 0.78 ? 'fluid' : 'flowing';
  return { index: +x.toFixed(2), cls, label: `${cls} drape (illustrative)` };
}
