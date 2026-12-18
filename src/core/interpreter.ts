// ─────────────────────────────────────────────────────────────
// INTERPRETER — incremental semantic interpretation
// Utterance → Intents. Runs on every interim speech result, so it
// must be fast, forgiving, and order-tolerant. Rule-based by
// design: swappable for an LLM behind the same signature later.
// ─────────────────────────────────────────────────────────────

import type { Interpretation, Intent, Mode, Environment, SubjectKind, WorldState, Perspective, OptGoal, MotionSpec } from './types';
import { findEntity, COLORS } from './world';
import { parseAssumption, activeModelId, isMotionModel } from '../sim/run';
import { businessModelFromText } from '../sim/business';
import { packFor } from '../packs';   // index registers the packs — packFor() must see them live
import { rocketScope } from '../construct/rocketAssembly';
import { domainFor } from '../construct/domains';
import { resolveObject } from './references';
import { isMetric } from './formLayout';
import { spaceDraftFromText, spaceEditsFromText, surfacesFromText, SURFACE_WORD_RE, roomKeyOf, FURNISH_ALIAS, type SpaceDraft } from './spaceSpec';
import { garmentDraftFromText, garmentEditsFromText, GARMENT_TAIL } from './garmentSpec';
import { worldSpecFromText } from './worldmodel';
import { playFromText, actionOnlyFromText, describeBehavior } from './play';
import { worldVariantFromText } from './variant';

const PERSPECTIVES: Record<string, Perspective> = {
  observer: 'observer', owner: 'owner', founder: 'owner',
  customer: 'customer', guest: 'customer', visitor: 'customer', client: 'customer', diner: 'customer', passerby: 'customer',
  architect: 'architect', designer: 'architect', planner: 'architect',
  character: 'character', investor: 'investor', employee: 'employee', staff: 'employee', worker: 'employee', chef: 'employee',
  'future self': 'future-self',
};

const COLOR_RE = new RegExp(`\\b(${[...COLORS].join('|')})\\b`);

const norm = (s: string) =>
  s.toLowerCase().replace(/[“”]/g, '"').replace(/[’]/g, "'").replace(/\s+/g, ' ').trim();
const match = (t: string, re: RegExp) => t.match(re);

const TIMES: Array<[RegExp, NonNullable<Environment['timeOfDay']>]> = [
  [/\b(sunrise|dawn|daybreak|first light)\b/, 'dawn'],
  [/\b(morning|breakfast|coffee in the morning|brunch|a\.m\.)\b/, 'morning'],
  [/\b(noon|midday|lunch)\b/, 'midday'],
  [/\bafternoon\b/, 'afternoon'],
  [/\b(golden hour|magic hour|late light)\b/, 'golden-hour'],
  [/\b(dusk|sunset|twilight|sundown)\b/, 'dusk'],
  [/\b(evening|wine at night|dinner|tonight|friday night|saturday night)\b/, 'evening'],
  [/\b(night|nighttime|dark|midnight|late)\b/, 'night'],
];

const WEATHERS: Array<[RegExp, NonNullable<Environment['weather']>]> = [
  [/\b(rain|raining|rainy|drizzle|pouring)\b/, 'rain'],
  [/\b(snow|snowing|snowy|winter)\b/, 'snow'],
  [/\b(fog|foggy|mist|misty|haze)\b/, 'fog'],
  [/\b(storm|stormy|thunder|lightning)\b/, 'storm'],
  [/\b(overcast|grey|gray|cloudy|gloomy)\b/, 'overcast'],
  [/\b(sunny|sunshine|blue sky|clear(?!\s+(?:the|of|out|it|a|an|my|our|up)))\b/, 'clear'],
];

const KIND_PATTERNS: Array<[RegExp, SubjectKind]> = [
  [/\b(restaurant|café|cafe|coffee shop|bar|bakery|bistro|diner|shop|store|hotel|salon|gallery|gym|studio|office|restaurant)\b/, 'business'],
  [/\b(house|home|cabin|apartment|loft|building|tower|castle|cottage|villa|mansion|church|library|museum|school|hospital)\b/, 'place'],
  [/\b(man|woman|boy|girl|person|founder|chef|artist|child|kid|detective|traveler|traveller|couple|family)\b/, 'character'],
  [/\b(phone|device|car|vehicle|chair|lamp|table|machine|robot|product|watch|instrument|tool|rocket|missile|drone|satellite|spacecraft|booster|mechanism|contraption|system|apparatus|appliance)\b/, 'object'],
  [/\b(city|town|village|street|park|forest|beach|coast|mountain|desert|island|garden|room|kitchen|ocean|river|lake|world|landscape|scene)\b/, 'scene'],
];

const OBJECT_WORDS =
  /\b(fireplace|bar|counter|tables?|chairs?|stools?|sofa|couch|piano|bookshelf|shelves|plants?|trees?|fountain|pool|stage|chandelier|candles?|windows?|skylight|terrace|patio|balcony|garden|kitchen|oven|espresso machine|wine rack|menu|sign|neon|artwork|paintings?|mirrors?|curtains?|rugs?|lamps?|car|bike|bicycle|motorcycle|suitcase|dog|cat|piano|fire|stairs|staircase|elevator|rooftop|awning|mailbox|bench|booth|booths|desk|screen|projector|hologram|bed|bathtub|sauna|vinyl|jukebox|records?|bottle|cap|lid|label|box|packaging|handle|strap|lens|button|base|top|shelf|jar|cup|glass|mug|bag|tag|liquid|logo|wrapper|crate|can|tube)\b/g;

const MATERIALS = /\b(marble|wood|wooden|oak|walnut|brass|copper|steel|glass|concrete|leather|velvet|linen|stone|brick|terra ?cotta|ceramic|iron|gold|silver|chrome)\b/g;

// a phrase that is ENTIRELY a material spec — finish modifiers plus
// material nouns; color words are extracted separately. "matte black"
// → material 'matte' + set-color 'black'; "walnut" → 'walnut';
// "paris" → null (it's a place, not a material)
const MAT_SPEC_WORD = /^(?:brushed|polished|matte|satin|smoked|frosted|clear|tinted|glossy|anodized|stainless|raw|rough|powder|coated|wood|wooden|walnut|oak|ash|pine|teak|mahogany|steel|aluminum|aluminium|titanium|brass|chrome|iron|glass|crystal|leather|suede|fabric|linen|velvet|canvas|marble|granite|stone|concrete|ceramic|porcelain|plastic|rubber|silicone|metal|paper|cardboard|lacquer|enamel|wicker|rattan|bamboo|cork|resin)$/;
const matSpec = (s: string): string | null => {
  const rest = s.trim().split(/\s+/).filter((x) => !COLORS.has(x) && !/^(of|the|a|an)$/.test(x));
  return rest.length > 0 && rest.every((x) => MAT_SPEC_WORD.test(x)) ? rest.join(' ') : null;
};

const STYLE_RE = /\b(french|italian|japanese|mediterranean|scandinavian|moroccan|mexican|american|european|english|parisian|tuscan|nordic|minimal|minimalist|modern|contemporary|brutalist|industrial|rustic|vintage|retro|art ?deco|mid-?century|victorian|gothic|colonial|bauhaus|wabi-?sabi|futurist|cyberpunk|cozy|cosy|luxurious|luxury|elegant|moody|airy|bright)\b/g;

/** the style/design-language words in a text — seeds Design DNA's
    designLanguage at creation and enriches reference records */
export function styleWordsOf(text: string): string[] {
  const re = new RegExp(STYLE_RE.source, 'gi');
  return [...new Set([...text.matchAll(re)].map((m) => m[1].toLowerCase().replace(/\s+/g, ' ')))];
}

const SCALE_WORDS: Array<[RegExp, 'smaller' | 'larger' | 'intimate' | 'grand']> = [
  [/\b(smaller|tiny|small|compact|little)\b/, 'smaller'],
  [/\b(bigger|larger|huge|vast|enormous|massive|expansive)\b/, 'larger'],
  [/\b(intimate|cozy|cosy|snug)\b/, 'intimate'],
  [/\b(grand|majestic|monumental|epic)\b/, 'grand'],
];

const DENSITY: Array<[RegExp, 'few' | 'some' | 'crowded']> = [
  [/\b(crowded|packed|busy|full of people|bustling|alive)\b/, 'crowded'],
  [/\b(a few|couple of|some)\b/, 'few'],
];

// Split an utterance into clauses; "actually/but instead/instead" marks a correction.
function clauses(text: string): { parts: string[]; correction: boolean } {
  const t = norm(text);
  const correction = /\b(actually|instead|wait|no,? |rather|change that|scratch that)\b/.test(t);
  const parts = t
    .split(/\b(?:actually|but instead|instead|and then|then|wait,?)\b|\.(?!\d)|;|,(?!\d)|(?:\.\.\.)/)
    .map((p) => p.replace(/^(change that|scratch that)\s*/,'').trim())
    .filter(Boolean);
  return { parts: parts.length ? parts : [t], correction };
}

function detectMode(t: string): Mode | null {
  if (/\b(story|once upon|there was|there were|years ago|he |she |they )\b/.test(t) && /\b(was|were|left|drove|went|came|met|found|started|moved)\b/.test(t)) return 'story';
  if (/\bfuture\b|years from now|my life|could look like|if my|succeeds|possible future|scenario/.test(t)) return 'future';
  if (/\b(business|company|startup|open a|launch|square-?foot|sq ?ft|customers|revenue)\b/.test(t)) return 'business';
  return null;
}

function extractSubject(part: string): { subject: string; kind: SubjectKind } | null {
  const m = match(part, /(?:imagining|imagine|pictur(?:e|ing)|thinking (?:of|about)|dreaming of|want|open|build|create|design|see|show me|idea for|have an idea(?: for| of)?|idea is|concept for|invent)(?:ing)?\s+(?:a|an|the|my|some|something)?\s*(.+)/);
  if (!m) return null;
  let subject = m[1].replace(/^(?:to\s+)?(?:open|create|build|design|launch)\s+(?:a\s+|an\s+)?/, '')
    .replace(/^me\s+/, '')
    .replace(/\s+(?:designed|built|made)\s+to\s+.+$/, '')      // "a rocket designed to reach…" → the rocket
    .replace(/\b(in(?!\s+(?:under|over|less|more|no\s+more|within|\d))|at(?!\s+least)|on|near|by|with(?!\s+(?:a\s+|an\s+)?\d|capacity|the ability))\s+.+$/,'').trim();
  subject = subject.replace(/^(that|this)\s+/,'');
  if (!subject || subject.length < 2 || /^(it|that|this|there|what|how|when|why|where|which|is|are|was|were)\b/.test(subject)) return null;
  let kind: SubjectKind = 'concept';
  for (const [re, k] of KIND_PATTERNS) if (re.test(subject.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))) { kind = k; re.lastIndex = 0; break; }
  return { subject, kind };
}

function extractLocation(part: string): string | null {
  const m = match(part, /\b(?:in|at|near|by|on the coast of|outside|downtown)\s+([a-z][a-z .'-]{1,40}?)(?:\s+(?:with|where|that|and|it|which)\b|$)/);
  if (!m) return null;
  const loc = m[1].replace(/\s+at\s+(?:midnight|night|dawn|noon|sunset).*$/, '').trim();
  // filter out non-places
  if (/\b(the morning|the air|side|front|inside|mind|head)\b/.test(loc)) return null;
  return loc.replace(/\bthe\b/g,'the').replace(/\b\w/g, (c) => c.toUpperCase());
}

function extractObjects(part: string, intents: Intent[], skip?: RegExp) {
  const objs = part.match(OBJECT_WORDS) ?? [];
  const mats = part.match(MATERIALS) ?? [];
  const descriptors = part.match(/\b(long|short|tall|small|large|big|round|square|wooden|marble|brass|leather|velvet|stone|glass|open|hidden|antique|modern|minimal|white|black|red|blue|green|silver|gold|golden|pink|purple|orange|yellow|brown|grey|gray|cream|ivory|navy|teal|maroon|beige|charcoal|amber|copper|bronze|crimson|scarlet|violet)\b/g) ?? [];
  for (const o of new Set(objs)) {
    const name = o.replace(/s$/, (s) => (o === 'blinds' || o === 'stairs' || o === 'glass' || o === 'lens' ? s : ''));
    if (name === 'box' && /\bbox\s+canyon\b/.test(part)) continue;  // a box canyon is terrain, not a container
    if (skip?.test(name)) continue;
    intents.push({
      type: 'add-object',
      object: { kind: 'object', name, descriptors, material: mats[0] },
    });
  }
}

interface Ctx { mode: Mode; hasSubject: boolean; world?: WorldState; names?: string[]; selected?: { id: string; name: string } }

// proper names are captured BEFORE normalization lowercases everything
function extractNames(raw: string): string[] {
  const skip = new Set(['I','The','A','An','It','He','She','They','We','You','My','What','Show','Make','There','Actually','But','And','Then','Now','This','That','Imagine','Yes','No','If','When','Where','How','Why','In','On','At','To','For','With','From','Keep','Give','Go','Put','Take','Let','Its','His','Her','Their','Our','Your','One','Two','Three','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday','January','February','March','April','May','June','July','August','September','October','November','December']);
  const names: string[] = [];
  for (const m of raw.matchAll(/\b([A-Z][a-z]{2,})\b/g)) {
    const name = m[1];
    if (skip.has(name)) continue;
    // sentence-initial common words are unreliable; keep mid-sentence names
    // and names followed by a verb
    const before = raw.slice(0, m.index).trim();
    const after = raw.slice((m.index ?? 0) + name.length);
    const verbAfter = /^\s+(walks?|walked|sat|sits|stood|stands?|enters?|entered|drove|goes|went|leaves?|left|runs?|ran|opens?|opened|starts?|started|works?|worked|lives?|lived|arrives?|arrived|sees?|saw|meets?|met|finds?|found|buys?|bought|sells?|sold|builds?|built|moves?|moved|takes?|took|gets?|got|has|had|is|was|looks?)\b/i.test(after);
    const possessive = /^'s\b/.test(after);
    if ((verbAfter || possessive) && !/\b(?:in|at|to|from|of|near)\s*$/i.test(before)) names.push(name);
  }
  return [...new Set(names)];
}

const ORDINALS: Record<string, number> = {
  first: 0, '1st': 0, one: 0, 'number one': 0, 'option one': 0,
  second: 1, '2nd': 1, two: 1, 'number two': 1, 'option two': 1,
  third: 2, '3rd': 2, three: 2, 'number three': 2, 'option three': 2,
  fourth: 3, '4th': 3, four: 3, 'number four': 3, 'option four': 3,
};
function parseOrdinals(t: string): number[] {
  const out: number[] = [];
  for (const m of t.matchAll(/\b(first|second|third|fourth|1st|2nd|3rd|4th|one|two|three|four)\b/g))
    if (ORDINALS[m[1]] !== undefined && !out.includes(ORDINALS[m[1]])) out.push(ORDINALS[m[1]]);
  const nums = t.match(/\b([1-4])\s*(?:and|,|\+)\s*([1-4])\b/);
  if (nums) { const a = +nums[1] - 1, b = +nums[2] - 1; if (!out.includes(a)) out.push(a); if (!out.includes(b)) out.push(b); }
  return out.sort();
}

const FACET_WORDS: Record<string, string> = {
  furniture: 'objects', object: 'objects', objects: 'objects', bar: 'objects', counter: 'objects',
  table: 'objects', tables: 'objects', chairs: 'objects',
  lighting: 'lighting', light: 'lighting', lights: 'lighting',
  time: 'time', morning: 'time', night: 'time', evening: 'time',
  people: 'people', crowd: 'people', customers: 'people', characters: 'people',
  weather: 'weather', rain: 'weather',
  location: 'location', place: 'location',
  style: 'style', colors: 'style', palette: 'style',
  camera: 'camera', angle: 'camera', shot: 'camera', view: 'camera',
  room: 'space', space: 'space', walls: 'space', floors: 'space', ceiling: 'space',
};

// "go back to before the lighting change" → label anchor
function rewindTarget(t: string): string | undefined {
  const m = match(t, /\b(?:before|version before|back to|return to|restore)\s+(?:the\s+)?(?:version (?:where|with|before)\s+)?(?:the\s+)?(.+?)(?:\s+(?:change|edit|version|part|one))?$/)
    ?? match(t, /\bbefore (?:the|i|we)\s+(.+)/);
  let raw = m?.[1]?.trim();
  if (!raw) return undefined;
  for (let i = 0; i < 3; i++) raw = raw.replace(/^(added?|adding|the|changed?|made|making|before|version)\s+/, '');
  return raw.replace(/\s+(change|edit|addition|version)$/,'').replace(/^the\s+/,'');
}

function interpretPart(part: string, ctx: Ctx, intents: Intent[], raw?: string): string | undefined {
  let caption: string | undefined;
  const t = part;
  const w = ctx.world;
  // Qualitative pack tuning precedes component creation: "give it
  // more power" edits a declared parameter, never adds a power object.
  const tune = t.match(/^(?:give (?:it|this)|make (?:it|this)|use)\s+(more|less)\s+(.+)$/);
  if (w && tune) {
    const param = packFor(w)?.tunables.find((p) => p.words.test(tune[2]));
    if (param) {
      const text = `${tune[1] === 'more' ? 'increase' : 'reduce'} ${param.key} by 10%`;
      intents.push({ type: 'sim-assume', text, label: text });
      return text;
    }
  }
  // These relationships need a metric placement solver. Do not let an
  // unsupported placement turn into an interior/weather/appearance edit.
  if (/^(?:put|place|set|move|build|create)\s+.+?\s+(?:inside|behind|underneath|between|next to|beside)\s+/.test(t)) {
    const question = 'This spatial relationship is not supported yet. Nothing was moved; use a supported surface placement or an explicit terrain point.';
    intents.push({ type: 'clarify', question });
    return question;
  }
  const inside = match(t, /^(?:show me|let'?s see|take me (?:to|into)|go (?:to|into))\s+(?:the\s+)?(kitchen|entrance|courtyard|dining room|bedroom|bathroom|office|studio|attic|suite|den|living room|guest room|room|garden|terrace|lobby|back|front)$/);
  if (inside && ctx.hasSubject) {
    intents.push({ type: 'set-representation', kind: 'scene', facet: inside[1] });
    if (!/^(back|front)$/.test(inside[1])) intents.push({ type: 'set-interior', interior: !/garden|terrace|courtyard/.test(inside[1]) });
    // a live space anchors the interior shot in the named room —
    // "take me to the kitchen" aims the camera into that room's heart
    if (w?.space?.shell && !/^(back|front|garden|terrace|courtyard)$/.test(inside[1]))
      intents.push({ type: 'set-shot', shot: 'interior', room: inside[1] });
    return `the ${inside[1]}`;
  }
  // a live space answers by room name too — "take me to the bar" on a
  // lodge: any program room the lexicon resolves anchors the shot
  if (!inside && w?.space?.shell && ctx.hasSubject) {
    const go = match(t, /^(?:show me|let'?s see|take me (?:to|into)|go (?:to|into))\s+(?:the\s+)?(.+?)\s*[.!?]?$/);
    if (go && roomKeyOf(w.space.program.rooms, go[1])) {
      intents.push({ type: 'set-representation', kind: 'scene', facet: go[1] });
      intents.push({ type: 'set-interior', interior: true });
      intents.push({ type: 'set-shot', shot: 'interior', room: go[1] });
      return `the ${go[1]}`;
    }
  }
  const contextView = match(t, /^(?:what would (?:this|it) look like|show (?:me )?(?:this|it))\s+(?:in|on|at)\s+(.+)$/);
  if (contextView && ctx.hasSubject) {
    intents.push({ type: 'set-location', location: toTitle(contextView[1]) });
    return `same idea — ${contextView[1]}`;
  }
  if (/^(?:make|render|show) (?:it|this) (?:photorealistic|realistic|as a photograph|photographic)$/.test(t)) {
    intents.push({ type: 'restyle', style: 'photographic' });
    return 'photographic';
  }
  // photographic request — "show me a premium campaign photograph",
  // "product shot" — switches to the image channel; the live scene
  // frame goes along as reference so the photo stays THIS product
  if (/\b(?:photograph|photography|product shot|hero shot|packshot|campaign (?:photo(?:graph)?|shot|image)|editorial shot|commercial photo)\b/.test(t)) {
    intents.push({ type: 'restyle', style: 'photographic' });
    return 'photographic';
  }

  // ── interaction commands first ──────────────────────────
  if (/\bundo\b|\btake (that|it) back\b|\bundo that\b/.test(t)) { intents.push({ type: 'undo' }); return 'undone'; }
  if (/\bredo\b|\bdo it again\b/.test(t)) { intents.push({ type: 'redo' }); return 'redone'; }
  // experiment explanation — "why did the second run reach a
  // higher altitude", "why did this configuration perform
  // differently" — must precede alternates/explain, the answer
  // is measured, not invented
  if (/\brestore\s+(?:the\s+)?(?:baseline|original|default)s?\b|\bback to (?:the\s+)?baseline\b|\breset\s+(?:the\s+)?(?:model|parameters?|design|rocket|configuration|baseline)\b|\brevert\s+(?:the\s+)?(?:model|parameters?|design|configuration|baseline)\b/.test(t)) {
    intents.push({ type: 'sim-reset' });
    return 'baseline restored';
  }
  // restore the winner of the last optimization — "restore the
  // best", "use the best design", "go back to the best result"
  if (/\b(?:restore|use|adopt|keep|revert to|go back to|apply|take)\s+(?:the\s+)?best\b|\bbest[- ](?:performing|feasible|candidate)\b|\bthe winner\b/.test(t)) {
    intents.push({ type: 'sim-restore', index: 'best' });
    return 'restoring the best feasible design';
  }
  // restore a specific recorded run's configuration — "go back to
  // run 2", "restore the first run's config", "use run three"
  const restoreRun = match(t, /\b(?:restore|revert to|go back to|return to|use|reload)\s+(?:the\s+)?(?:(\w+)(?:'s)?\s+)?(?:run|experiment|flight|simulation|configuration)s?\s*(?:#|no\.?\s*|number\s*)?(\d+|first|second|third|fourth|last|previous)?\b/);
  if (restoreRun && /run|experiment|flight|configuration/.test(t)) {
    const word = restoreRun[2] ?? restoreRun[1] ?? '';
    const idx = word === 'last' || word === 'previous' ? -1
      : word === 'first' ? 0 : word === 'second' ? 1 : word === 'third' ? 2 : word === 'fourth' ? 3
      : word ? parseInt(word, 10) - 1 : -1;
    if (Number.isFinite(idx)) { intents.push({ type: 'sim-restore', index: idx }); return `restoring run ${idx < 0 ? 'latest' : idx + 1}`; }
  }
  // "keep the second version" — adopt a compared run's design as a
  // new commit on top, never a rewrite. Ordinals resolve inside the
  // compared pair: 'second'/'latest' → the newest run, 'first' → the
  // one just before it. Explicit 'run N' above stays a literal index.
  const keepVer = match(t, /\b(?:keep|adopt|go with|stick with|stay with|take)\s+(?:the\s+)?(first|second|third|fourth|1st|2nd|3rd|4th|last|latest|new|newest)\s+(?:version|design|outcome|one|candidate)\b/);
  if (keepVer) {
    const word = keepVer[1].toLowerCase();
    const sims = w?.simulations ?? [];
    const idx = /second|2nd|last|latest|new|newest/.test(word) ? -1
      : /first|1st/.test(word) ? sims.length - 2
      : /third|3rd/.test(word) ? 2 : /fourth|4th/.test(word) ? 3 : -1;
    if (idx < 0 ? sims.length > 0 : idx >= 0 && !!sims[idx]) {
      intents.push({ type: 'sim-restore', index: idx });
      return `keeping that version — a new revision, history kept`;
    }
  }
  if (/\bcompare\s+(?:the\s+)?(?:both|last two|two|recent|previous|last|latest|first)?\s*(?:runs?|sims?|simulations?|experiments?|versions?|trajector(?:y|ies)|outcomes?)\b|\bcompare\s+(?:it|this|that|them|the model|the business|the ledger)?\s*(?:to|with|against)\b|\b(?:what|how) (?:changed|differs?|is different) between (?:the )?(?:runs?|versions?|experiments?|outcomes?)\b|\bwhy did (?:the )?(?:second|last|new|latest|first|previous|other|next|this|that|baseline)?\s*(?:run|design|configuration|simulation|version|flight|rocket|baseline|outcome)\b|\bwhy (?:does|did|do|is|was|would) (?:this|the|it|that|the second|the first|the last|the new) (?:run|design|version|flight|one|configuration|outcome)\b/.test(t)) {
    intents.push({ type: 'sim-analyze', about: 'compare' });
    return 'comparing the runs';
  }
  // inspect the assembly — "show me the components", "what's it made of"
  if (ctx.hasSubject && /\bshow me (?:the\s+|its\s+)?components?\b|\blist (?:the\s+|its\s+)?components?\b|\bwhat (?:are|is) (?:the|its)\s+(?:components|parts|structure|assembly)\b|\bwhat'?s (?:it|this) made (?:of|up of)\b|\bthe (?:component|part) (?:list|hierarchy|tree)\b/.test(t)) {
    intents.push({ type: 'explain', about: 'components' });
    return 'the assembly';
  }
  if (/\b(explain|what am i looking at|what is this|describe (this|the scene)|what are the assumptions|what did you assume|why does it look)\b/.test(t)) {
    const about = match(t, /assumptions?/) ? 'assumptions' : undefined;
    intents.push({ type: 'explain', about });
    return 'explaining';
  }
  if (/\b(go back|rewind|previous|earlier|revert)\b/.test(t) && !/\bredo\b|\bbaseline\b|\bdefault/.test(t)) {
    const toLabel = rewindTarget(t);
    const n = match(t, /\b(?:back|rewind)\s+(\d+|two|three)\b/);
    const steps = n ? (parseInt(n[1]) || { two: 2, three: 3 }[n[1]] || 1) : 1;
    intents.push({ type: 'rewind', steps, toLabel });
    return toLabel ? `back to before ${toLabel}` : 'went back';
  }
  // branch housekeeping — must precede the alternates rule, which
  // would otherwise swallow the word "direction"
  const rename = match(t, /\b(?:call|name|rename)\s+(?:this|the)\s+(?:direction|branch|version|alternate)\s+(?:to|as\s+)?["']?(.+?)["']?$/)
    ?? match(t, /\b(?:name|call)\s+this\s+(?:direction|branch)\s+["']?(.+?)["']?$/);
  if (rename) { intents.push({ type: 'rename-branch', name: rename[1].trim() }); return `direction — ${rename[1].trim()}`; }
  if (/\b(?:delete|drop|discard|remove)\s+(?:this|the|that)\s+(?:direction|branch|version|alternate)\b/.test(t)) {
    intents.push({ type: 'delete-branch' });
    return 'direction removed';
  }
  // ── Phase 9 — alternative versions of a GENERATED world fork a
  // canonical branch with only the stated field changed ("a version
  // where it's winter", "another version with no village"). Runs
  // ahead of the generic alternates rule — a world-variant is one. ──
  if (w?.generation?.spec
    && /\b(?:another|other|different|new|second|alternate|alternative|parallel)\s+(?:version|variant|take|reading|iteration|world)s?\b|\bversion\s+(?:where|with|of|in)\b|\b(?:a|an)\s+version\b/.test(t)) {
    const v = worldVariantFromText(t, w.generation.spec);
    if (v) { intents.push({ type: 'world-variant', intents: v.intents, label: v.label }); return v.label; }
  }
  if (/\b(another version|other version|different version|try again|reimagine|something else|another possible|directions?|options|alternatives|other (?:building|one|design|concept|idea)|variation|architectures?|approaches?|configurations?)\b|\bbranch (?:from here|off|this)\b/.test(t)) {
    // a plural request with no number wants the full spread — four
    // readings; a singular "another version"/"try again" wants one
    const count = /\bthree\b/.test(t) ? 3 : /\btwo\b/.test(t) ? 2 : /\bfour\b/.test(t) ? 4
      : /\b(directions|options|alternatives|versions|variations|approaches|configurations)\b/.test(t) ? 4 : 1;
    const named = [...t.matchAll(/\b(?:one|a)\s+(?:that'?s\s+|is\s+)?([a-z-]+(?:\s[a-z-]+)?)/g)]
      .map((m) => m[1].trim())
      .filter((d) => d.length > 2 && !/^(version|direction|option|way|that|like)$/.test(d));
    intents.push({ type: 'alternate', count: Math.max(count, Math.min(named.length, 4) || 1), directions: named.length ? named : undefined });
    return named.length > 1 ? `branched: ${named.join(' · ')}` : count > 1 ? `branched ${count} directions` : 'branched a new version';
  }
  // ── space edits — Phase 5 typed shell ops on a live room.
  // Emitted before the object/material rules so "make the room
  // bigger" reflows the solver instead of spawning a 'room' entity,
  // and "add a window" becomes an opening, not a floating object.
  // `spaceEditKinds` lets the rules below stand down on shell nouns
  // once a shell op claimed the clause.
  const spaceEditKinds = new Set<import('./spaceSpec').SpaceEdit['kind']>();
  if (w?.space?.shell) {
    const boundIds = new Set((w.space.furnishing ?? []).map((p) => p.entityId).filter(Boolean) as string[]);
    for (const edit of spaceEditsFromText(t)) {
      // entity arbitration — a furnishing op whose referent is a real
      // world entity defers to the entity lane when that lane owns the
      // clause: "turn the table 45°" is the ring-drag spoken (rotate-
      // entity), "put the table on the bar" stacks it (place-on), and a
      // free piece's move/resize/turn belongs to the object — the spec's
      // anonymous furnishing isn't the referent. A BOUND piece named
      // exactly stays in the spec lane: moving the bar IS moving its
      // placement. And a qualified noun that ISN'T the furnishing's
      // name ("the espresso bar" vs the 'bar' placement) is a new
      // referent — the entity lane introduces it.
      const fref = edit.kind === 'move-item' || edit.kind === 'turn-item' || edit.kind === 'scale-item' ? edit.match
        : edit.kind === 'add-zone' ? edit.items[0]?.c : undefined;
      const e = fref ? findEntity(w, fref.replace(/-/g, ' ')) : null;
      const ent = e?.kind === 'object' ? w.objects.find((o) => o.name === e.name) ?? null : null;
      const named = fref ? new RegExp(`\\b(?:the|that)\\s+${fref.replace(/-/g, '[ -]')}\\b`).test(t) : false;
      const bound = ent ? boundIds.has(ent.id) : false;
      if (fref) {
        if (edit.kind === 'turn-item' && ent && /\d+(?:\.\d+)?\s*degrees?/.test(t)) continue;
        if (edit.kind === 'add-zone' && ent && named && /\b(?:put|place|set|lay)\b[^]*\bon(?:to)?\b/.test(t)) continue;
        if (ent && !bound && (edit.kind === 'move-item' || edit.kind === 'scale-item')) continue;
        if (ent && !bound && edit.kind === 'turn-item') {
          // no degree phrasing — "turn the bench around" on a free
          // object still spins the object, not an anonymous placement
          intents.push({ type: 'rotate-entity', id: ent.id, delta: edit.delta ?? Math.PI });
          continue;
        }
        if (!named && (edit.kind === 'move-item' || edit.kind === 'turn-item' || edit.kind === 'scale-item')) continue;
      }
      intents.push({ type: 'space-edit', edit });
      spaceEditKinds.add(edit.kind);
    }
  }
  const shellNoun = /\b(rooms?|space|interior|footprint|walls?|floors?|ceilings?|doors?|windows?|openings?)\b/;
  // ── garment edits — Phase 8 typed ops on a live garment.
  // Emitted before the component/material/color rules so "make it
  // deep red" lands spec.color instead of a descriptor, "switch to
  // silk" swaps the FabricSpec instead of a use-material tag, and
  // "tighter at the waist" moves a measure instead of spawning a
  // 'waist' entity. `garmentEditKinds` lets the rules below stand
  // down once a garment op claimed the clause.
  const garmentEditKinds = new Set<import('./garmentSpec').GarmentEdit['kind']>();
  if (w?.garment) {
    for (const edit of garmentEditsFromText(t, w.garment)) {
      intents.push({ type: 'garment-edit', edit });
      garmentEditKinds.add(edit.kind);
    }
    // "how does it drape" / "how would it fit" — the illustrative
    // read runs as a normal sim record, honest about what it is
    if (!garmentEditKinds.size && /\b(?:how|what|does|would|will|could)\b/.test(t) && /\b(drape|drapes|hang|hangs|flow|flows|fit|fits|move|moves|fall|falls)\b/.test(t))
      intents.push({ type: 'sim-run' });
  }

  // design-language op — "make it more minimal / brutalist / retro…"
  // restyle with language:true appends to style + designDNA, recorded
  // as 'modify'. Fires alongside the style-word describe below.
  {
    const langM = match(t, /\bmake\s+(?:it|the\s+\w+(?:\s+\w+)?)\s+(?:more\s+|a bit more\s+|somewhat\s+|feel\s+)?(minimal|minimalist|retro|brutalist|mid-?century|industrial|scandinavian|japandi|bauhaus|art\s+deco|victorian|futuristic|organic|utilitarian|maximalist|ornate|playful|luxe|sleek|cozy)\b/)
      ?? match(t, /\b(?:more|less)\s+(minimal|minimalist|retro|brutalist|mid-?century|industrial|scandinavian|japandi|bauhaus|art\s+deco|victorian|futuristic|organic|utilitarian|maximalist|ornate|playful|luxe|sleek|cozy)\b/);
    if (langM && !/\bless\b/.test(t)) intents.push({ type: 'restyle', style: langM[1].replace(/\s+/g, ' '), language: true });
  }
  if (/\bmore (expensive|upscale|luxurious|premium|high-?end|fancy|elaborate|ambitious)\s+(version|one)?\b/.test(t)) {
    intents.push({ type: 'describe', descriptors: ['upscale', 'luxurious'] });
    intents.push({ type: 'set-lighting', lighting: 'warm' });
    return 'more luxurious';
  }
  if (/\bmore (casual|relaxed|laid-?back|rustic|simple|minimal|affordable|modest)\s+(version|one)?\b/.test(t)) {
    intents.push({ type: 'describe', descriptors: ['casual', 'understated'] });
    return 'more understated';
  }
  if (/\b(save|bookmark|come back (to this|tomorrow|later)|continue (this|later|tomorrow)|pick this up later)\b|^(?:keep|remember) (?:this|it)(?:\s+(?:version|one))?$/.test(t)) {
    const n = match(t, /save (?:this|it) (?:as|called)\s+(.+)/);
    intents.push({ type: 'save', name: n?.[1] });
    return 'saved';
  }
  // memory retrieval — "bring back the café idea", "reopen the bottle concept",
  // "open my marble run". 'open' joins the verbs, and the possessive
  // "open my X" needs no trailing noun — bare "open the X" still reads
  // as a world action further down.
  const recall = match(t, /\b(?:bring back|reopen|open|resume|pull up|retrieve)\s+(?:the\s+|my\s+|that\s+)?(.+?)\s+(idea|concept|project|thought|design)\b/)
    ?? match(t, /^open my\s+(.+?)\s*$/);
  if (recall) {
    intents.push({ type: 'load', name: recall[1] });
    return `bringing back ${recall[1]}`;
  }
  // ── development / action engine ──
  // "make it real", "make this production-ready", "start with the bottle"
  if (/\b(make (?:it|this) real|materiali[sz]e|production[- ]ready|develop (?:this|it)|how do (?:i|we) (?:build|make) this)\b/.test(t)) {
    intents.push({ type: 'materialize' });
    return 'the path to real';
  }
  // development questions — routed to the engine's dev-query control
  if (/\b(what should (?:i|we) do first|what'?s next|next (?:step|action)|where do (?:i|we) start|highest[- ]leverage)\b/.test(t)) {
    intents.push({ type: 'develop-query', query: 'next' });
    return 'what matters next';
  }
  if (/\b(what'?s blocking|blockers?|stuck|hold(?:ing)? (?:this|it) up)\b/.test(t)) {
    intents.push({ type: 'develop-query', query: 'blocked' });
    return 'what\u2019s in the way';
  }
  if (/\b(what am i missing|what'?s missing|what don'?t (?:i|we) know|define what we (?:still )?don'?t know|what else)\b/.test(t)) {
    intents.push({ type: 'develop-query', query: 'missing' });
    return 'what\u2019s missing';
  }
  if (/\b(what do (?:i|we) need|what needs to happen|development path|road ?map|how do (?:i|we) build|what would it take|research this)\b/.test(t)) {
    intents.push({ type: 'develop-query', query: 'plan' });
    return 'what it takes';
  }
  if (/\bfastest (?:path|way|route)\b|\bquickest (?:path|way)\b/.test(t)) {
    intents.push({ type: 'develop-query', query: 'fastest' });
    return 'the fastest path';
  }
  if (/\bcheapest (?:path|way|route)\b|\blowest cost\b|\bmost affordable\b/.test(t)) {
    intents.push({ type: 'develop-query', query: 'cheapest' });
    return 'the cheapest path';
  }
  // editable surface text — canonical label content decal'd onto the
  // object, not a texture suggestion. "the label should say FIZZ",
  // "label the bottle FIZZ", "write FIZZ on the bottle", "put FIZZ on
  // the bottle", "give the bottle a red label", "make the label red",
  // "remove the label". Must precede run-action ("make the label…"
  // contains an action keyword) and place-on ("put X on Y").
  const rawContent = (lowered: string) => {
    const ci = raw ? raw.toLowerCase().indexOf(lowered.toLowerCase()) : -1;
    return ci >= 0 ? (raw as string).slice(ci, ci + lowered.length) : lowered;
  };
  const labelTarget = (name: string | undefined) => {
    const e = name && w ? findEntity(w, name) : null;
    return e?.kind === 'object' ? w!.objects.find((o) => o.name === e.name)?.name : undefined;
  };
  const labelSay = match(t, /\b(?:the\s+)?(?:label|text|title|word|words)\s+(?:should\s+|must\s+|needs?\s+to\s+)?(?:say|says|read|reads|be|spell)\s+["'“]?(.+?)["'”]?\s*$/)
    ?? match(t, /\b(?:change|set)\s+(?:the\s+)?(?:label|text|title)\s+to\s+["'“]?(.+?)["'”]?\s*$/)
    ?? match(t, /\b(?:write|spell)\s+["'“]?(\w[\w .&'-]*?)["'”]?\s+on(?:to)?\s+(?:the\s+|a\s+|that\s+)?([\w-][\w -]*?)\s*$/)
    ?? match(t, /\blabel\s+(?:the\s+|a\s+|that\s+|this\s+)?((?!for\b|on\b|to\b|of\b|in\b)[\w-][\w -]*?)\s+(?:with\s+|as\s+)?["'“]?(\w[\w .&'-]*?)["'”]?\s*$/);
  if (labelSay) {
    // alternation order: [content] | [content,target] | [target,content]
    const content = labelSay[2] && /^(?:write|spell)/.test(labelSay[0]) ? labelSay[1]
      : labelSay[2] ? labelSay[2] : labelSay[1];
    const targetName = labelSay[2] && /^label/.test(labelSay[0]) ? labelSay[1]
      : labelSay[2] && /^(?:write|spell)/.test(labelSay[0]) ? labelSay[2] : undefined;
    const kept = rawContent(content.trim());
    intents.push({ type: 'set-label', match: labelTarget(targetName?.trim()), content: kept });
    return `labeled "${kept}"`;
  }
  const putText = match(t, /\b(?:put|place|set)\s+(the\s+(?:text|word|label|name)\s+)?["'“]?(?:the\s+)?(\w[\w .&'-]*?)["'”]?\s+on(?:to)?\s+(?:the\s+|a\s+)?([\w-][\w -]*?)\s*$/);
  if (putText) {
    const kept = rawContent(putText[2].trim());
    const quoted = !!raw && (raw.includes(`"${kept}`) || raw.includes(`'${kept}`) || raw.includes(`“${kept}`));
    // text only when signalled — a marker word ("put the text FIZZ
    // on…"), a quote, or all-caps writing. Otherwise it's place-on.
    const isText = !!putText[1] || quoted || (/[A-Z]/.test(kept) && !/[a-z]/.test(kept));
    if (isText && !(w && putText[1] === undefined && findEntity(w, putText[2].trim()))) {
      intents.push({ type: 'set-label', match: labelTarget(putText[3].trim()), content: kept });
      return `labeled "${kept}"`;
    }
  }
  const giveLabel = match(t, /\b(?:give|add)\s+(?:the\s+|a\s+)?([\w-][\w -]*?)\s+a\s+(?:(\w+)\s+)?label\b(?:\s+(?:that\s+say[s]?|reading|with|saying)\s+["'“]?(\w[\w .&'-]*?)["'”]?)?\s*$/);
  if (giveLabel) {
    const i: Extract<Intent, { type: 'set-label' }> = { type: 'set-label', match: labelTarget(giveLabel[1].trim()) };
    if (giveLabel[3]) i.content = rawContent(giveLabel[3].trim());
    if (giveLabel[2]) i.color = giveLabel[2];
    intents.push(i);
    return 'labeled';
  }
  const labelColor = match(t, /\b(?:make|color|colour|paint|turn)\s+(?:the\s+)?(?:[\w-]+'?s\s+)?(?:label|text|title|words?)\s+(\w+)\s*$/);
  if (labelColor && !/thin|light|regular|medium|bold|heavy|black|serif|sans|mono|script|italic|bigger|larger|smaller|tiny|huge|wide|tight|tighter|center|left|right|tracked/.test(labelColor[1]))
    { intents.push({ type: 'set-label', color: labelColor[1] }); return `label ${labelColor[1]}`; }
  if (match(t, /\b(?:remove|clear|delete|erase)\s+(?:the\s+|that\s+|its\s+)?(?:[\w-]+'?s\s+)?(?:label|text|title|words?)\s*$/)
    ?? match(t, /\btake\s+(?:the\s+)?(?:label|text)\s+off\b/)) {
    intents.push({ type: 'set-label', content: '' });
    return 'label removed';
  }

  // typography — the words are the product's, the type is the voice's.
  // "use a serif font", "bold label", "bigger text", "wide tracking",
  // "center the label", "italic". Each field merges independently.
  const TN = '(?:label|text|title|words?|letters?|type|font|typeface)';
  const typeFamily = match(t, /\b(?:use|make it|set|switch to|go with)\s+(?:a\s+|an\s+)?(serif|sans[- ]?serif|sans|mono(?:space)?|script|handwritten|cursive|condensed|typewriter)\s*(?:font|typeface|type)?\s*$/)
    ?? match(t, new RegExp(`\\b(?:make\\s+)?(?:the\\s+|a\\s+)?${TN}\\s+(serif|sans[- ]?serif|sans|mono(?:space)?|script|handwritten|cursive|condensed|typewriter)\\s*$`));
  if (typeFamily) {
    const fam = typeFamily[1].replace(/monospace|typewriter/, 'mono').replace(/sans[- ]?serif/, 'sans').replace(/handwritten|cursive/, 'script');
    intents.push({ type: 'set-label', font: fam });
    return `${fam} type`;
  }
  const WEIGHTS: Record<string, string> = { thin: '300', light: '300', regular: '400', medium: '500', bold: '700', heavy: '800', black: '900' };
  const typeWeight = match(t, new RegExp(`\\b(?:make\\s+)?(?:the\\s+)?${TN}\\s+(thin|light|regular|medium|bold|heavy|black)\\s*$`))
    ?? match(t, new RegExp(`\\b(thin|light|regular|medium|bold|heavy|black)\\s+(?:the\\s+)?${TN}\\s*$`));
  if (typeWeight) { intents.push({ type: 'set-label', weight: WEIGHTS[typeWeight[1]] }); return `${typeWeight[1]} type`; }
  const typeSize = match(t, new RegExp(`\\b(?:make\\s+)?(?:the\\s+)?${TN}\\s+(bigger|larger|huge|smaller|tiny)\\s*$`))
    ?? match(t, new RegExp(`\\b(bigger|larger|huge|smaller|tiny)\\s+(?:the\\s+)?${TN}\\s*$`));
  if (typeSize) { intents.push({ type: 'set-label', sizeScale: /huge/.test(typeSize[1]) ? 2 : /bigger|larger/.test(typeSize[1]) ? 1.35 : /tiny/.test(typeSize[1]) ? 0.5 : 0.74 }); return `${typeSize[1]} type`; }
  const typeSpace = match(t, new RegExp(`\\b(?:make\\s+)?(?:the\\s+)?${TN}\\s+(wide|wider|loose|looser|tight|tighter|narrow)\\s*(?:tracking|spacing)?\\s*$`))
    ?? match(t, /\b(wide|wider|loose|tight|letter[- ]?spaced|tracked)\s*(?:tracking|spacing|letters?)?\s*$/);
  if (typeSpace && !spaceEditKinds.size) { intents.push({ type: 'set-label', spacing: /tight|narrow/.test(typeSpace[1]) ? 0.02 : /letter|track/.test(typeSpace[1]) ? 0.16 : 0.22 }); return `${typeSpace[1]} tracking`; }
  const typeAlign = match(t, /\b(center|centre|left|right)[-\s]?align(?:ed)?\s+(?:the\s+)?(?:label|text|title|words?)\b|\b(?:center|centre|align)\s+(?:the\s+)?(?:label|text|title|words?)\s+(?:to the\s+)?(left|center|centre|right)\b|\b(center|centre)\s+(?:the\s+)?(?:label|text|title|words?)\s*$/);
  if (typeAlign) { intents.push({ type: 'set-label', align: ((typeAlign[1] ?? typeAlign[2] ?? typeAlign[3]).replace('centre', 'center')) as 'left' | 'center' | 'right' }); return 'aligned'; }
  if (match(t, new RegExp(`\\b(?:make\\s+)?(?:the\\s+)?${TN}\\s+italic\\s*$`)) ?? match(t, new RegExp(`\\bitalics?\\s+${TN}\\s*$`))) { intents.push({ type: 'set-label', italic: true }); return 'italic'; }

  // action requests — "build the website", "find a manufacturer",
  // "create the packaging specification", "send this to the designer"
  const runAct = match(t, /\b(?:build|create|make|produce|draft|generate|prepare|define|design|write|develop)\s+(?:the\s+|a\s+)?(.+(?:specification|spec|website|packaging|label|logo|prototype|document|assets?|campaign|package|brand|menu|plan|outline|script))\b/)
    ?? match(t, /\b(?:find|source|locate)\s+(?:a\s+|an\s+)?(manufacturer|supplier|printer|developer|designer|architect|contractor|photographer|vendor)s?\b/)
    ?? match(t, /\bsend (?:this|it) to\s+(?:the\s+|a\s+)?(\w[\w ]*)/);
  if (runAct) {
    intents.push({ type: 'run-action', match: runAct[1].trim() });
    return `working on — ${runAct[1].trim()}`;
  }
  const devFocus = match(t, /\b(?:start with|begin with|work on|develop|focus on|finalize|finish)\s+(?:the\s+)?(.+)/)
    ?? match(t, /\b(?:the\s+)?(\w[\w ]+?)\s+first\b/);
  if (devFocus && !/\bfirst[\s-]?(?:pass|class|attempt|draft|order|stage)\b/.test(t)) {
    const f = devFocus[1].replace(/\bfirst\b/g, '').trim();
    if (f && !/^(this|it|that)$/.test(f)) {
      intents.push({ type: 'materialize', focus: f });
      return `starting with the ${f}`;
    }
  }

  // exploration primitives — surprise, compare, rehearse
  if (/\bsurprise me\b|\bsomething unexpected\b|\bimpress me\b/.test(t)) {
    intents.push({ type: 'alternate', count: 1, directions: ['unexpected'] });
    return 'a surprise';
  }
  if (/\b(compare|the differences?|side by side|what'?s the diff|show me the diff|how are they different|which (?:one |direction |has the )?(?:makes more sense|is best|strongest|best feasibility|feasibility profile)|which has the strongest)\b/.test(t)) {
    // experiment comparison is measured — don't treat it as an
    // alternates comparison
    if (/\bruns?|sims?|simulations?|experiments?|trajector(?:y|ies)|designs?|configs?|parameters?\b/.test(t)) {
      intents.push({ type: 'sim-analyze', about: 'compare' });
      return 'comparing the runs';
    }
    intents.push({ type: 'compare' });
    return 'comparing';
  }
  const rehearse = match(t, /\b(walk me through|run through|rehearse|roleplay|role-?play|pretend (?:you'?re|you are)|practice|simulate|let me experience|experience the|put me inside|step inside|take me inside|opening night|launch day|first day|what happens when)\b\s*(.*)/);
  if (rehearse) {
    intents.push({ type: 'rehearse', scenario: (rehearse[2] || rehearse[1]).trim() });
    return `inside it — ${rehearse[1]}`;
  }

  // inviting others — "bring my brother in", "invite Sarah"
  const inv = match(t, /\b(?:bring|invite)\s+(?:my\s+)?(brother|sister|friend|friends|mom|dad|mother|father|wife|husband|partner|team|colleague|boss|investor|client|roommate|cousin|[a-z]+)\s*(?:in|into|here|to this|along)?\s*$/)
    ?? match(t, /\bshare (?:this|it) with\s+(?:my\s+)?(.+)/);
  if (inv) {
    const name = inv[1].trim().replace(/\s+(in|into|here|along)$/, '');
    if (name && !/^(the|a|an|it|this|that)$/.test(name)) {
      intents.push({ type: 'invite', name: toTitle(name), role: 'collaborator' });
      return `${toTitle(name)} is noted here — live sharing is not connected`;
    }
  }

  // ── taste — qualitative judgment, structured ────────────────
  // "warmer", "too busy", "less gold", "more intimate". Each
  // correction says what to add and what to take away; repeated
  // leans accumulate into world.taste so the idea learns them.
  if (ctx.hasSubject) {
    const TASTE: Record<string, { adds?: string[]; removes?: string[]; lighting?: string; scale?: 'smaller' | 'larger' | 'intimate' | 'grand' }> = {
      warm: { lighting: 'warm' }, warmer: { lighting: 'warm' }, cool: { lighting: 'cool' }, cooler: { lighting: 'cool' },
      bright: { lighting: 'bright' }, brighter: { lighting: 'bright' }, dim: { lighting: 'dim' }, dimmer: { lighting: 'dim' },
      moody: { lighting: 'moody' }, moodier: { lighting: 'moody' }, darker: { lighting: 'dim' }, dramatic: { lighting: 'dramatic' }, cinematic: { lighting: 'dramatic', adds: ['cinematic'] },
      premium: { adds: ['premium', 'refined'] }, luxurious: { adds: ['luxurious', 'refined'] }, luxury: { adds: ['luxurious'] },
      elegant: { adds: ['elegant'] }, upscale: { adds: ['upscale', 'refined'] }, refined: { adds: ['refined'] },
      sophisticated: { adds: ['sophisticated'] }, classier: { adds: ['refined'] },
      clean: { adds: ['clean'] }, cleaner: { adds: ['clean', 'restrained'] }, simple: { adds: ['simple'] }, simpler: { adds: ['simpler', 'restrained'] },
      minimal: { adds: ['minimal'] }, quieter: { adds: ['quiet', 'calm'] }, calm: { adds: ['calm'] }, calmer: { adds: ['calm'] },
      intimate: { adds: ['intimate'], scale: 'intimate' }, cozy: { adds: ['cozy', 'intimate'], scale: 'intimate' }, cozier: { adds: ['cozy', 'intimate'], scale: 'intimate' },
      authentic: { adds: ['authentic'] }, honest: { adds: ['honest'] }, handmade: { adds: ['handmade'] }, artisanal: { adds: ['artisanal'] },
      timeless: { adds: ['timeless'], removes: ['modern'] }, classic: { adds: ['classic', 'timeless'] },
      modern: { adds: ['modern'] }, contemporary: { adds: ['contemporary'] }, sleek: { adds: ['sleek'] }, sleeker: { adds: ['sleek'] },
      playful: { adds: ['playful'] }, fun: { adds: ['playful'] }, whimsical: { adds: ['whimsical'] },
      romantic: { adds: ['romantic'], lighting: 'warm' }, airy: { adds: ['airy', 'spacious'] }, spacious: { adds: ['spacious'] },
      nostalgic: { adds: ['nostalgic'] }, vintage: { adds: ['vintage'] }, retro: { adds: ['retro'] },
      futuristic: { adds: ['futuristic'] }, rustic: { adds: ['rustic'] }, natural: { adds: ['natural'] }, organic: { adds: ['organic'] },
      rugged: { adds: ['rugged'] }, industrial: { adds: ['industrial'] },
      expensive: { adds: ['upscale', 'premium'] }, 'high-end': { adds: ['high-end', 'premium'] }, fancy: { adds: ['elegant', 'upscale'] },
      elaborate: { adds: ['elaborate'] }, ambitious: { adds: ['ambitious'] },
      casual: { adds: ['casual'] }, relaxed: { adds: ['relaxed'] }, modest: { adds: ['modest'] }, understated: { adds: ['understated'] },
    };
    const TOO: Record<string, { adds?: string[]; removes?: string[]; lighting?: string }> = {
      busy: { adds: ['uncluttered', 'restrained'] }, cluttered: { adds: ['uncluttered', 'restrained'] }, loud: { adds: ['quiet', 'restrained'] },
      modern: { removes: ['modern'], adds: ['timeless', 'classic'] }, cold: { lighting: 'warm' }, dark: { lighting: 'bright' },
      bright: { lighting: 'dim' }, warm: { lighting: 'cool' }, sterile: { adds: ['warm', 'lived-in'] }, generic: { adds: ['specific', 'distinctive'] },
      plain: { adds: ['distinctive'] }, fussy: { adds: ['restrained', 'simple'] }, much: { adds: ['restrained'] },
    };
    const too = match(t, /^(?:it'?s |that'?s |a (?:bit|little) )?too\s+(\w[\w -]{0,20})$/);
    const less = match(t, /^(?:a (?:bit|little) )?(?:less|fewer)\s+(\w[\w -]{0,20})$/) ?? match(t, /^(?:not so much|not as much|drop the|lose the|ease up on the|ease up on)\s+(\w[\w -]{0,20})$/);
    const more = match(t, /^(?:a (?:bit|little) )?(?:more|feel|feels?)\s+(\w[\w -]{0,20})$/)
      ?? match(t, /^(?:make (?:it|this|them|the space|the room|the place))\s+(\w[\w -]{0,20})$/)
      ?? match(t, /^(\w+er)$/);
    const strip = (x: string) => x.replace(/^more\s+/, '').replace(/^(the|a|an|of|that)\s+/, '').replace(/\s+(please|though|vibe|feel|feeling)$/, '').trim();
    // a garment op claimed this clause — taste words stand down
    if (too && !garmentEditKinds.size) {
      const x = strip(too[1]);
      const d = TOO[x] ?? { adds: ['restrained'] };
      intents.push({ type: 'refine', ...d });
      return `eased — ${x}`;
    }
    if (less && !garmentEditKinds.size) {
      const x = strip(less[1]);
      const d = TASTE[x] ? { adds: TASTE[x].adds ? [] : undefined, removes: [x] } : { removes: [x] };
      intents.push({ type: 'refine', ...d });
      return `less ${x}`;
    }
    if (more && !garmentEditKinds.size) {
      const x = strip(more[1]);
      const d = TASTE[x];
      if (d) { intents.push({ type: 'refine', ...d }); return `more ${x}`; }
      // unknown adjective still lands as a descriptor — taste learns.
      // time/weather/scale words have dedicated rules downstream — don't eat them
      if (x.length > 2 && !spaceEditKinds.size && !TIMES.some(([re]) => re.test(x)) && !WEATHERS.some(([re]) => re.test(x))
        && !/\b(watercolor|painting|illustration|cartoon|anime|pixel|storybook|gouache|charcoal|pastel|noir|photograph(?:y|ic)?|realistic|photorealistic|stylized|sketch)\b/.test(x)
        && !/\b(version|one|thing|stuff|room|space|light|time|people|money|seats?|tables?|rooms?|of|the|and|to|smaller|bigger|larger|taller|shorter|longer|wider|narrower|nighttime|night|darker)\b/.test(x)) {
        intents.push({ type: 'describe', descriptors: [x] });
        return `more ${x}`;
      }
    }
  }

  // product components — "give it a silver cap", "add a gold lid", "a minimal label"
  const comp = match(t, /\b(?:give (?:it|him|her|them|the \w+)|add|with|use|has|have|needs?)\s+(?:a\s+|an\s+|the\s+)?([a-z]+\s+)?(cap|lid|label|handle|strap|lens|screen|button|base|top|box|packaging|wrapper|tag|logo|sleeve|nozzle|spout|cord|stand|cushion|pillow|armrest|footrest|headrest|tray|display)\b/);
  if (comp && !garmentEditKinds.size) {
    const desc = comp[1]?.trim().split(/\s+/).filter(Boolean) ?? [];
    const color = desc.find((d) => COLORS.has(d));
    const mats: string[] = t.match(MATERIALS) ?? [];
    const material = desc.find((d) => mats.includes(d));
    intents.push({ type: 'add-component', name: comp[2], material: material ?? color, descriptors: desc });
    return `added ${desc.join(' ')} ${comp[2]}`.trim();
  }

  // "give it red liquid" / "give the product a wooden handle" —
  // color+component (with or without the article)
  const give = match(t, /\bgive\s+(?:it|the\s+\w+|him|her|them)\s+(?:a\s+|an\s+)?(\w+\s+)?(\w+)\b/);
  if (give && !garmentEditKinds.size && !COLORS.has(give[2]) && !(spaceEditKinds.size && /\b(doors?|windows?|openings?)\b/.test(give[2]))) {
    const color = give[1] && COLORS.has(give[1].trim()) ? give[1].trim() : undefined;
    intents.push({ type: 'add-component', name: give[2], material: undefined, descriptors: color ? [color] : [] });
    return `${give[2]} ${color ? `(${color}) ` : ''}added`;
  }

  // backdrop — "make the sky crimson", "red background", "the sky
  // midnight". The sky is environment, not an entity — intercept
  // before the entity color rules so "the sky" isn't a component.
  const bd = match(t, /\b(?:background|backdrop|sky|horizon)\b\s*(?:is|be|to|as|in|of|like|make)?\s*([a-z]+(?:\s+[a-z]+)?)\s*$/)
    ?? match(t, /\b([a-z]+(?:\s+[a-z]+)?)\s+(?:background|backdrop|sky)\s*$/);
  if (bd) {
    const word = bd[1].trim().replace(/^(?:a|an|the|more|very|to|be)\s+/, '').trim();
    if (COLOR_RE.test(word) || /^(?:midnight|sunset|dusk|dawn)$/.test(word)) {
      intents.push({ type: 'set-backdrop', backdrop: word });
      return `sky → ${word}`;
    }
  }

  // targeted material — "the legs in walnut", "make the seat leather",
  // "use brushed steel on the back". Only fires when the trailing
  // phrase IS a material spec; pure colors still take set-color below.
  const useOn = match(t, /^use\s+(.+?)\s+(?:on|for|in)\s+(?:the\s+|a\s+)?(\w[\w -]*?)$/) ?? undefined;
  const inMat = !useOn ? match(t, /^(?:make|give|paint|finish|cover|clad|wrap|do|turn)\s+(?:the\s+|a\s+|that\s+)?(\w[\w -]*?)\s+(?:in|with|as|out of)\s+(.+)$/) ?? undefined : undefined;
  const bareIn = !useOn && !inMat ? match(t, /^(?:the\s+)?(\w[\w -]*?)\s+in\s+(.+)$/) ?? undefined : undefined;
  const makeMat = !useOn && !inMat && !bareIn ? match(t, /^make\s+(?:the\s+|a\s+|that\s+)?(\w[\w -]*?)\s+(\w[\w -]*?)$/) ?? undefined : undefined;
  const tmatName = (useOn?.[2] ?? inMat?.[1] ?? bareIn?.[1] ?? makeMat?.[1])?.trim();
  const tmatRaw = (useOn?.[1] ?? inMat?.[2] ?? bareIn?.[2] ?? makeMat?.[2])?.trim();
  const tmatSpec = tmatRaw && matSpec(tmatRaw);
  if (tmatName && tmatSpec && !garmentEditKinds.size && !(spaceEditKinds.size && shellNoun.test(tmatName))) {
    const colors = tmatRaw.split(/\s+/).filter((x) => COLORS.has(x));
    intents.push({ type: 'use-material', material: tmatSpec, scope: 'all', match: tmatName });
    if (colors[0]) intents.push({ type: 'set-color', match: tmatName, color: colors[0] });
    return `${tmatName} → ${tmatSpec}`;
  }

  const targeted = match(t, /^make\s+(the\s+\w+|that\s+\w+|him|her|them)\s+(\w+)(?:\s+and\s+(\w+))?$/);
  if (targeted && !garmentEditKinds.size && !(spaceEditKinds.size && shellNoun.test(targeted[1])) && !spaceEditKinds.has('scale-item') && !/\b(lighting|lights?|mood|weather|time|palette|atmosphere)\b/.test(targeted[1]) && !/^(a|an|the)$/.test(targeted[2])) {
    for (const value of targeted.slice(2).filter(Boolean))
      intents.push(COLORS.has(value) ? { type: 'set-color', match: targeted[1], color: value } : { type: 'modify-entity', match: targeted[1], attribute: value });
    return `${targeted[1]} → ${targeted.slice(2).filter(Boolean).join(' + ')}`;
  }

  // colors — "make the cap silver", "a white bottle", "red liquid"
  const colTarget = match(t, /\b(?:make|give|paint|color|colour|turn|dye)\s+(?:the\s+|it\s+|him\s+|her\s+|them\s+)?(\w+)?\s*(white|black|red|blue|green|silver|gold|golden|pink|purple|orange|yellow|brown|grey|gray|cream|ivory|navy|teal|maroon|beige|charcoal|amber|copper|bronze|crimson|scarlet|violet)\b/);
  if (colTarget && !garmentEditKinds.size && !(spaceEditKinds.size && shellNoun.test(colTarget[1] ?? '')) && !/lighting|light|mood|feel|vibe/.test(colTarget[1] ?? '')) {
    intents.push({ type: 'set-color', match: colTarget[1] ?? 'it', color: colTarget[2] });
    return `${colTarget[1] ?? 'it'} → ${colTarget[2]}`;
  }

  // answering an open decision — "12 oz", "go with premium".
  // Late in the chain: mutation commands must win over decision capture.
  const hasOpenDecisions = ctx.world?.development?.decisions?.some((d) => d.status === 'open');
  if (hasOpenDecisions) {
    const open = ctx.world!.development!.decisions.filter((d) => d.status === 'open');
    const optionWords = open.flatMap((d) => d.options?.map((o) => o.label) ?? []);
    const measure = match(t, /\b(\d+(?:\.\d+)?\s*(?:oz|ml|l|cl|g|kg|lb|seats|rooms|floors|months?|weeks?|years?|%|percent|k|m))\b/);
    const picked = match(t, /\b(?:choose|pick|go with|select|i'?ll take|make it|use)\s+(?:the\s+)?(\w[\w -]*?)\s*(?:one|option|version)?\s*$/);
    const bare = /^[a-z0-9][\w .-]{0,30}$/.test(t) ? t : undefined;
    const answer = measure?.[1] ?? picked?.[1] ?? bare;
    const ordinal = picked && ORDINALS[picked[1].trim().toLowerCase()] !== undefined;
    if (answer && !ordinal) {
      const clean = answer.trim().toLowerCase();
      const option = optionWords.find((o) => o.toLowerCase() === clean);
      // explicit verb phrases accept free-form answers; bare words must
      // name an option so commands aren't swallowed while decisions wait
      if (measure || option || picked) {
        intents.push({ type: 'decide', value: option ?? answer.trim() });
        return `decided — ${option ?? answer.trim()}`;
      }
    }
  }
  // picking an option — "the second one", "I like number two"
  const pick = match(t, /\b(?:i like|i prefer|i choose|i want|i'?ll take|go with|pick|keep|use|the best is)\s+(?:the\s+)?(first|second|third|fourth|1st|2nd|3rd|4th|one|two|three|four|number [1-4]|option [1-4]|version [1-4]|direction [1-4])\b/)
    ?? match(t, /\b(?:the\s+)?(first|second|third|fourth|1st|2nd|3rd|4th)\s+(one|option|version|direction|branch)\b/);
  if (pick) {
    const word = pick[1].replace(/^(number|option|version|direction)\s+/, '');
    const idx = ORDINALS[word] ?? ORDINALS[pick[1]] ?? ({'1':0,'2':1,'3':2,'4':3} as Record<string,number>)[word];
    if (idx !== undefined) { intents.push({ type: 'choose', index: idx }); return `chose ${pick[1]}`; }
  }
  // letters work too — "choose B", "let's go with option C"
  const letter = match(t, /\b(?:choose|pick|go with|let'?s (?:go with|pick|choose)|take|select)\s+(?:option\s+|version\s+|direction\s+|branch\s+)?([a-d])\b(?!\w)/i);
  if (letter) { intents.push({ type: 'choose', index: letter[1].toLowerCase().charCodeAt(0) - 97 }); return `chose ${letter[1].toUpperCase()}`; }
  // combining — "combine one and three", "merge the first two"
  if (/\b(combine|merge|mix|blend)\b/.test(t)) {
    const idxs = parseOrdinals(t);
    if (idxs.length >= 2) { intents.push({ type: 'combine', indices: idxs.slice(0, 3) }); return `combined ${idxs.map((i) => i + 1).join(' + ')}`; }
  }
  // "I liked the previous one better" → rewind
  if (/\b(previous|last|earlier) (version|one|image|result) (was|is|looked|feels)?\s*(better|nicer|stronger|good)\b|\bi liked (the|that) (previous|earlier|last)\b/.test(t)) {
    intents.push({ type: 'rewind', steps: 1 });
    return 'back to the better one';
  }
  // "the opposite" → inverted direction branch
  if (/\b(the opposite|do the opposite|invert|reverse|flip) (it|this|that|the concept)?\b|\bwhat if (?:i|we) did the opposite\b/.test(t)) {
    intents.push({ type: 'alternate', count: 1, directions: ['opposite'] });
    return 'the opposite direction';
  }

  // facets — "show me the menu", "the branding", "how it works", "customer experience"
  const facet = match(t, /\b(?:show me|see|what does|what would|look at)\s+(?:the\s+|my\s+|this\s+)?(menu|branding|brand|logo|packaging|customer experience|experience|operations|workflow|layout|floor ?plan|floorplan|exterior|interior|sign|signage)\b/)
    ?? match(t, /\bhow (?:does|do|would|might|could|can|will)\s+[\w\s]{0,30}?\bworks?\b/);
  if (facet) {
    const f = facet[1] ?? 'operations';
    const diagramFacets = new Set(['operations', 'workflow', 'layout', 'floor plan', 'floorplan']);
    const brandFacets = new Set(['menu', 'branding', 'brand', 'logo', 'packaging', 'sign', 'signage']);
    const kind = diagramFacets.has(f) ? 'diagram' : brandFacets.has(f) ? 'brand' : 'scene';
    intents.push({ type: 'set-representation', kind, facet: f });
    return f === 'operations' ? 'how it works' : `the ${f}`;
  }
  if (/\bhow (?:this|it|the business) works\b/.test(t)) {
    intents.push({ type: 'set-representation', kind: 'diagram', facet: 'operations' });
    return 'how it works';
  }

  // ── business structure — a ledger on the table makes tier/cost
  // words structural, not entities. Fires ahead of the removal rules
  // so "drop the third tier" never reads as an object removal.
  if (w?.business) {
    const tierAdd = match(t, /\b(?:add|create|introduce|include|make)\s+(?:a\s+|an\s+)?(?:(first|second|third|fourth|fifth|sixth|seventh|eighth|new)\s+)?(?:pricing\s+|price\s+)?tiers?\b(?:\s+(?:called|named)\s+([\w-][\w -]{0,20}?))?(?:\s+(?:at|of|for|around|priced at)\s+\$?\s*(\d+(?:\.\d+)?))?/);
    if (tierAdd) {
      intents.push({ type: 'biz-tier-add', name: tierAdd[2], price: tierAdd[3] !== undefined ? +tierAdd[3] : undefined });
      return `tier ${w.business.tiers.length + 1}${tierAdd[3] ? ` — $${tierAdd[3]}` : ''}`;
    }
    const tierRm = match(t, /\b(?:remove|drop|delete|lose|cut|get rid of|take out)\s+(?:the\s+|a\s+|an\s+)?((?:first|second|third|fourth|fifth|sixth|seventh|eighth|1st|2nd|3rd|4th|5th|6th|7th|8th|top|cheapest|premium|entry|middle|last|lowest|highest|\w[\w -]{0,20})\s*tiers?)\s*$/);
    if (tierRm) {
      intents.push({ type: 'biz-tier-remove', match: tierRm[1].replace(/\s*tiers?$/, '').trim() });
      return `tier out — ${tierRm[1]}`;
    }
    const costAdd = match(t, /\b(?:add|create|include|new)\s+(?:a\s+|an\s+)?([\w-][\w -]{0,24}?)\s+(?:cost(?:\s+line)?|expense)s?\s*(?:of|at|for|around)?\s*\$?\s*(\d[\d,]*(?:\.\d+)?)?/)
      ?? match(t, /\b(?:add|include)\s+\$?\s*(\d[\d,]*(?:\.\d+)?)\s*(?:a month\s+)?(?:of\s+)?([\w-][\w -]{0,24}?)\s+(?:costs?|expenses?)\s*$/);
    if (costAdd) {
      const name = (costAdd[1] && /\d/.test(costAdd[1]) ? costAdd[2] : costAdd[1]).trim();
      const amount = (costAdd[1] && /\d/.test(costAdd[1]) ? costAdd[1] : costAdd[2]);
      intents.push({ type: 'biz-cost-add', name, amount: amount !== undefined ? +String(amount).replace(/,/g, '') : undefined });
      return `new cost line — ${name}`;
    }
  }

  // perspective — "from the customer's perspective", "what the
  // investor sees", "through a chef's eyes". Same subject, new eyes.
  const persp = match(t, /\b(?:from|through)\s+(?:the\s+|a\s+|an\s+)?([\w -]+?)(?:'s|s')?\s+(?:perspective|point of view|eyes)\b/)
    ?? match(t, /\bwhat (?:the\s+|a\s+)?(\w[\w ]*?)\s+(?:sees|would see|experiences)\b/)
    ?? match(t, /\bwhat does (?:the\s+|a\s+)?(\w+)\s+see\b/)
    ?? match(t, /\bas (?:the|a|an)\s+(customer|owner|founder|architect|designer|investor|employee|staff|worker|chef|character|guest|visitor|client|passerby|future self)\b/);
  if (persp && ctx.hasSubject) {
    const p = PERSPECTIVES[persp[1].toLowerCase().trim()] ?? 'observer';
    intents.push({ type: 'set-perspective', perspective: p });
    return `${p === 'observer' ? 'an outside' : `the ${p}`} perspective`;
  }

  // removals — "remove the bar", "take out the fireplace", "no chairs"
  const rm1 = match(t, /\b(?:remove|take out|take away|get rid of|delete|lose|drop)\s+(?:the\s+|a\s+|an\s+)?(.+)/);
  const rm2 = rm1 ? null : match(t, /\bno\s+(?:more\s+)?(?:the\s+)?(.+?)$/);
  const rmText = (rm1?.[1] ?? rm2?.[1])?.trim();
  if (rmText && !/\bpeople|that|it|everything\b/.test(rmText) && !/^(i|we|you|he|she|they)\b/.test(rmText)) {
    const name = rmText.replace(/\bplease\b/, '').replace(/s$/, '');
    intents.push({ type: 'remove-object', match: name });
    return `removed ${name}`;
  }

  // measured moves — "shift the table 2 meters left" — the same
  // intent a pointer drag releases, reachable by voice too
  const shove = match(t, /\b(?:shift|slide|move|drag|nudge|relocate)\s+(?:the\s+|a\s+|that\s+|this\s+)?(\w[\w ]*?)\s+(\d+(?:\.\d+)?)\s*(?:m|meters?|metres?)\s+(left|right|forward|back|backward|closer|away)/);
  if (shove && !(spaceEditKinds.has('move-opening') && /\b(doors?|windows?|openings?)\b/.test(shove[1]))) {
    const n = +shove[2], dir = shove[3];
    const dx = /left/.test(dir) ? -n : /right/.test(dir) ? n : 0;
    const dz = /forward|closer/.test(dir) ? n : /back|away/.test(dir) ? -n : 0;
    const target = w ? resolveObject(w, shove[1]) : { error: 'Create an object first.' };
    if ('error' in target) { intents.push({ type: 'clarify', question: target.error }); return target.error; }
    const o = w!.objects.find((x) => x.id === target.id)!;
    const offset = o.attachOffset ?? o.offset ?? [0, 0, 0];
    if (!isMetric(o) && (Math.abs(offset[0] + dx) > 4 || Math.abs(offset[2] + dz) > 4)) {
      const question = 'This studio move exceeds the current ±4 scene-unit range. Nothing was moved; terrain placement supports world coordinates.';
      intents.push({ type: 'clarify', question }); return question;
    }
    intents.push({ type: 'move-entity', id: target.id, delta: [dx, 0, dz] });
    return `moved ${shove[1].trim()}`;
  }
  // measured scale — "make the table 1.5x bigger" / "twice as big"
  const scl = match(t, /\bmake\s+(?:the\s+|a\s+)?(\w[\w ]*?)\s+(\d+(?:\.\d+)?)\s*(?:x|×|times)\s+(bigger|larger|smaller)/)
    ?? match(t, /\b(?:scale|resize|grow)\s+(?:the\s+|a\s+)?(\w[\w ]*?)\s+(?:by|to)\s+(\d+(?:\.\d+)?)\s*(?:x|×|times)/);
  if (scl) {
    const n = +scl[2];
    intents.push({ type: 'resize-entity', match: scl[1].trim(), factor: /smaller/.test(scl[3] ?? '') ? 1 / n : n });
    return `resized ${scl[1].trim()}`;
  }


  // structural joins — "attach the cushion to the seat", "mount the
  // shelf on the wall", "connect the wing to the fuselage". Distinct
  // from rest-on ("put X on Y"): a join makes the child a member of
  // the parent's assembly. Side-face drop, spoken.
  const attach = match(t, /\b(?:attach|mount|connect|join|fasten|fix|bolt|screw|weld|glue|hang)\s+(?:the\s+|a\s+|that\s+|this\s+)?([\w-][\w -]*?)\s+(?:to|onto|on|against)\s+(?:the\s+|a\s+|that\s+)?([\w-][\w -]*?)\s*$/);
  if (attach) {
    if (w) {
      const eo = resolveObject(w, attach[1]), to = resolveObject(w, attach[2]);
      const error = 'error' in eo ? eo.error : 'error' in to ? to.error : eo.id === to.id ? 'An object cannot attach to itself.' : null;
      if (error) { intents.push({ type: 'clarify', question: error }); return error; }
      if ('id' in eo && 'id' in to) {
        intents.push({ type: 'attach-entity', id: eo.id, targetId: to.id });
        return `attached ${eo.name} to ${to.name}`;
      }
    }
  }
  // "detach the cushion", "unmount the shelf", "disconnect it"
  const detach = match(t, /\b(?:detach|unattach|unmount|disconnect|unfasten|remove the join|take off)\s+(?:the\s+|a\s+|that\s+|this\s+)?([\w-][\w -]*?)(?:\s+from\s+(?:the\s+)?[\w-][\w -]*)?\s*$/);
  if (detach) {
    const e = w ? findEntity(w, detach[1].trim()) : null;
    const eo = e?.kind === 'object' ? w!.objects.find((o) => o.name === e.name) : null;
    if (eo) { intents.push({ type: 'detach-entity', id: eo.id }); return `detached ${eo.name}`; }
  }

  // put a thing on a thing — the drop-on-target gesture, spoken
  const placeOn = match(t, /\b(?:put|place|set|rest)\s+(?:the\s+|a\s+|that\s+|this\s+)?(\w[\w ]*?)\s+on(?:to)?\s+(?:the\s+|a\s+|that\s+|top of the\s+)?(\w[\w ]*?)\s*$/);
  if (placeOn) {
    if (w) {
      // Existing product presentation presets actually build these surfaces.
      // Keep that workflow explicit; it does not resolve an authored object.
      if (!w.generation && /^(?:it|this|that)$/.test(placeOn[1])
        && /^(?:a |the )?(?:grocery shelf|shelf|marble (?:kitchen )?counter|walnut desk)$/.test(placeOn[2])
        && 'error' in resolveObject(w, placeOn[2])) {
        intents.push({ type: 'set-location', location: toTitle(placeOn[2]) });
        return `presentation scene: ${placeOn[2]}`;
      }
      const eo = resolveObject(w, placeOn[1]), so = resolveObject(w, placeOn[2]);
      const error = 'error' in eo ? eo.error : 'error' in so ? so.error : eo.id === so.id ? 'An object cannot rest on itself.' : null;
      if (error) { intents.push({ type: 'clarify', question: error }); return error; }
      if ('id' in eo && 'id' in so) {
        intents.push({ type: 'place-on', id: eo.id, targetId: so.id });
        return `${eo.name} on the ${so.name}`;
      }
    }
  }

  // measured turns — "turn the table 45 degrees" — the ring-drag, spoken
  const spin = match(t, /\b(?:turn|rotate|spin)\s+(?:the\s+|a\s+|that\s+|this\s+)?(\w[\w ]*?)\s+(\d+(?:\.\d+)?)\s*(?:degrees?|°)\s*$/)
    ?? match(t, /\b(?:turn|rotate|spin)\s+(?:the\s+|a\s+|that\s+|this\s+)?(\w[\w ]*?)\s+(a quarter|halfway|half)\s*(?:turn|around)?\s*$/);
  if (spin) {
    const deg = spin[2] && /\d/.test(spin[2]) ? +spin[2] : /half/.test(spin[2] ?? '') ? 180 : 90;
    const e = w ? findEntity(w, spin[1]) : null;
    const eo = e?.kind === 'object' ? w!.objects.find((o) => o.name === e.name) : null;
    if (eo) {
      intents.push({ type: 'rotate-entity', id: eo.id, delta: +(deg * Math.PI / 180).toFixed(4) });
      return `turned ${eo.name} ${deg}°`;
    }
  }

  // authored/procedural motion — "spin the globe slowly", "rock the
  // cradle", "orbit the moon", "stop the wheel spinning". A canonical
  // MotionSpec on the entity; the live view animates it on the
  // presentation clock — no solver, no run record (motion modes:
  // authored here, computed through sim-run).
  const still = match(t, /\b(?:stop|freeze|still|halt|keep)\s+(?:the\s+|a\s+|that\s+|this\s+)?(\w[\w -]{0,30}?)\s+(?:spinning|moving|rotating|rocking|swaying|bobbing|orbiting|turning)\s*$/)
    ?? match(t, /\b(?:stop|halt)\s+(?:the\s+|a\s+|that\s+|this\s+)?(\w[\w -]{0,30}?)\s+from\s+(?:moving|spinning|turning)\s*$/);
  if (still) {
    const e = w ? findEntity(w, still[1]) : null;
    const eo = e?.kind === 'object' ? w!.objects.find((o) => o.name === e.name) : null;
    if (eo) { intents.push({ type: 'set-motion', id: eo.id, motion: null }); return `${eo.name} stopped`; }
  }
  // bare "stop the wheel" / "freeze it" — binds only to an entity
  // that actually carries authored motion, so plain stop-talk can
  // still fall through to other handlers
  const bareStop = match(t, /\b(?:stop|freeze|halt|hold)\s+(?:the\s+|a\s+|that\s+|this\s+)?(\w[\w -]{0,30}?)\s*(?:still|in place)?\s*$/);
  if (bareStop) {
    const e = w ? findEntity(w, bareStop[1]) : null;
    const eo = e?.kind === 'object' ? w!.objects.find((o) => o.name === e.name) : null;
    if (eo?.motion) { intents.push({ type: 'set-motion', id: eo.id, motion: null }); return `${eo.name} stopped`; }
  }
  const animate = match(t, /\b(spin|rotate|swirl|revolve|turn)\s+(?:the\s+|a\s+|that\s+|this\s+)?(\w[\w -]{0,28}?)\s*(continuously|slowly|gently|quickly|rapidly|fast|forever|on its axis|at\s+\d+(?:\.\d+)?\s*(?:rpm|revolutions? per minute))\s*$/)
    ?? match(t, /\b(rock|sway|wobble|oscillate|swing)\s+(?:the\s+|a\s+|that\s+|this\s+)?(\w[\w -]{0,28}?)\s*(slowly|gently|quickly|fast|rapidly)?\s*$/)
    ?? match(t, /\b(bob)\s+(?:the\s+|a\s+|that\s+|this\s+)?(\w[\w -]{0,28}?)\s*(slowly|gently|quickly|fast)?\s*$/)
    ?? match(t, /\b(orbit)\s+(?:the\s+|a\s+|that\s+|this\s+)?(\w[\w -]{0,28}?)\s*(slowly|quickly|fast|rapidly)?\s*$/);
  if (animate) {
    const e = w ? findEntity(w, animate[2]) : null;
    const eo = e?.kind === 'object' ? w!.objects.find((o) => o.name === e.name) : null;
    if (eo) {
      const verb = animate[1], mod = animate[3] ?? '';
      const rpmM = mod.match(/(\d+(?:\.\d+)?)\s*(?:rpm|revolutions?)/);
      const rate = rpmM ? +rpmM[1] * Math.PI / 30 : /slowly|gently/.test(mod) ? 0.6 : /quickly|fast|rapidly/.test(mod) ? 4 : 1.5;
      const kind: MotionSpec['kind'] = /rock|sway|wobble|oscillate|swing/.test(verb) ? 'oscillate'
        : verb === 'bob' ? 'bob' : verb === 'orbit' ? 'orbit' : 'spin';
      intents.push({ type: 'set-motion', id: eo.id, motion: { kind, rate, axis: 'z', ...(kind === 'oscillate' ? { amp: 0.35 } : kind === 'bob' ? { amp: 0.06 } : {}), label: t } });
      return `${kind} — ${eo.name}`;
    }
  }

  // "another table" / "duplicate the bar" — the alt-drag, spoken.
  // only fires when the named thing exists; otherwise "another X"
  // stays an ordinary add through the normal rules
  const dupWord = match(t, /\b(?:duplicate|copy|clone)\s+(?:the\s+|a\s+|an\s+)?(\w[\w ]*?)\s*$/)
    ?? match(t, /\b(?:another|one more|an extra|a second|a third)\s+(\w[\w ]*?)\s*$/);
  if (dupWord) {
    const e = w ? findEntity(w, dupWord[1]) : null;
    const eo = e?.kind === 'object' ? w!.objects.find((o) => o.name === e.name) : null;
    if (eo) {
      intents.push({ type: 'duplicate-entity', id: eo.id });
      return `another ${eo.name}`;
    }
  }

  // moves — "move the bar outside", "put the counter in the corner", "move it inside"
  const mv = match(t, /\b(?:move|put|place|drag|shift|relocate)\s+(the|a|an|that|it|him|her)\s*(.*?)\s+(?:to|into|in|on|near|by|against)\s+(.+)/)
    ?? match(t, /\b(?:move|put|place|drag|shift|relocate)\s+(the|a|an|that|it|him|her)\s*(.*?)\s+(outside|inside|outdoors?|indoors?|upstairs|downstairs)\b/);
  // a claimed space edit owns the clause — "put a café on that ridge"
  // grafts an annex; it must not also spawn a phantom 'café' object
  const ref = mv ? ((mv[1] + ' ' + mv[2]).trim() || mv[1]) : '';
  const mvEntity = mv && w ? findEntity(w, ref) : null;
  if (mv && !(spaceEditKinds.has('move-opening') && /\b(doors?|windows?|openings?)\b/.test(mv[2] ?? ''))
    // a claimed space edit owns the clause — "move the bar to the
    // center" moves the furnishing, it doesn't relocate the subject
    && !(spaceEditKinds.size > 0 && (!mvEntity || (mvEntity.kind !== 'object' && mvEntity.kind !== 'character')))
    // a claimed move-item owns the clause when the referent is the
    // furnishing-BOUND entity itself — "move the bar to the center"
    // moves the placement; the bound record carries no stray location.
    // A differently-named referent ("the espresso bar") still reaches
    // the entity lane — it introduces/relocates that entity.
    && !(spaceEditKinds.has('move-item') && mvEntity?.kind === 'object'
      && (w?.space?.furnishing ?? []).some((p) => p.entityId === w?.objects.find((o) => o.name === mvEntity.name)?.id)
      && mvEntity.name === `${mv[1]} ${mv[2]}`.trim().replace(/^(?:the|a|an|that|it)\s+/i, ''))) {
    const e = mvEntity;
    const to = mv[3].trim();
    if (/outside|street|patio|terrace/.test(to) && (!e || e.kind === 'subject')) {
      intents.push({ type: 'set-interior', interior: false });
      return 'moved outside';
    }
    if (/inside|interior|indoors/.test(to) && (!e || e.kind === 'subject')) {
      intents.push({ type: 'set-interior', interior: true });
      return 'moved inside';
    }
    if (e?.kind === 'subject') {
      // "put it on a grocery shelf" — place the whole thing somewhere
      intents.push({ type: 'set-location', location: toTitle(to) });
      return `put it in ${to}`;
    }
    if (e?.kind === 'character') {
      // "put him in New York" — relocate the character's scene
      intents.push({ type: 'set-location', location: toTitle(to) });
      intents.push({ type: 'narrate', text: t });
      return `${e.name} → ${toTitle(to)}`;
    }
    if (e) {
      intents.push({ type: 'move-object', match: e.name, to });
      return `moved the ${e.name}`;
    }
    if (/outside|inside/.test(to)) {
      intents.push({ type: 'set-interior', interior: /inside/.test(to) });
      return `moved ${to}`;
    }
    const name = ref.replace(/^(the|a|an|that)\s+/, '').trim();
    if (ctx.hasSubject && name && !/^(it|him|her)$/.test(name)) {
      intents.push({ type: 'move-object', match: name, to });
      return `${name} — ${to}`;
    }
  }

  // reframing — "same concept from the street", "close up", "from above", "wider shot"
  // a claimed turn-item owns the clause — "turn the bench around"
  // rotates the furnishing, not the camera
  if (/\b(turn (?:it|this|that|her|him|them|the \w+) around|spin (?:it|this|that)(?: around)?|flip (?:it|this|that)(?: around)?|rotate (?:it|this|that))\b/.test(t)
    && !spaceEditKinds.has('turn-item')) {
    intents.push({ type: 'set-shot', shot: 'back' });
    return 'turned around';
  }
  if (/\b(every angle|all sides|from all sides|all the way around|look around it|see it from)\b/.test(t)) {
    intents.push({ type: 'set-shot', shot: 'side' });
    return 'another angle — drag the view for the rest';
  }
  if (/\b(from behind|behind it|behind this|the back of|rear view|back view|the rear)\b/.test(t)) {
    intents.push({ type: 'set-shot', shot: 'back' });
    return 'from behind';
  }
  if (/\b(from the side|side view|profile view|the side of)\b/.test(t)) {
    intents.push({ type: 'set-shot', shot: 'side' });
    return 'from the side';
  }
  if (/\b(from the street|street level|from outside|same concept from)\b/.test(t)) {
    intents.push({ type: 'set-interior', interior: false });
    intents.push({ type: 'set-shot', shot: 'exterior' });
    return 'from the street';
  }
  if (/\b(close up|close-up|look at the|focus on|zoom into|detail of|macro)\b/.test(t)) {
    const f = match(t, /(?:look at|focus on|close up on|zoom into|detail of)\s+(?:the\s+)?(.+)/);
    if (f) intents.push({ type: 'focus', match: f[1] });
    else intents.push({ type: 'set-shot', shot: 'close', zoom: 0.85 });
    return 'closer look';
  }
  if (/\bwide shot|pull back|whole (thing|place|scene)|full view|establishing\b/.test(t)) {
    intents.push({ type: 'set-shot', shot: 'wide', zoom: 0.2 });
    return 'wide shot';
  }

  // ── simulation — a scenario is assumptions; RUN yields consequences.
  // play verbs release the run when a motion model is live —
  // "release the marble", "drop the ball", "let it roll"
  if (/\b(?:release|drop|roll|launch|flick|send|fire)\s+(?:the\s+|it\s+|that\s+)*(?:marble|ball)\b|\blet\s+(?:it|the (?:marble|ball))\s+(?:go|roll|fly|rip)\b|\blet it rip\b/.test(t)) {
    intents.push({ type: 'sim-run' });
    return 'release';
  }
  // launch verbs for the launcher rig — "fire", "take the shot" —
  // gated to the live model: 'fire it' on a rocket or a marble run
  // stays its own thing. Topple words need no rule — "knock it over"
  // is already the stated-push path that every column model shares.
  if (ctx.world && activeModelId(ctx.world) === 'launcher'
    && /\b(?:fire|launch|shoot)\s+(?:it|that|the launcher|the rig|a shot)\b|\btake (?:the|a|that) shot\b|\blet it fly\b/.test(t)) {
    intents.push({ type: 'sim-run' });
    return 'take the shot';
  }
  // pack affordances — the owning pack's declared verbs run its
  // recorded sim. "lap it" on a car, "drop it" on a banana — the
  // declaration in packs/ drives this, not a per-domain regex here.
  if (ctx.world) {
    const aff = packFor(ctx.world)?.affordances.find((a) => a.intent === 'sim-run' && a.verbs.test(t));
    if (aff) {
      intents.push({ type: 'sim-run' });
      return aff.label;
    }
  }
  // economic hypotheticals ("what if rent goes up 15%") are stated
  // assumptions on the idea, not visual branches
  // run the machine — "watch it run", "see it move", "start it up":
  // a recorded kinematics run on the shared clock when a motion
  // model is live ("watch it run" on a mechanism is the whole point)
  if (ctx.world && isMotionModel(ctx.world)
    && /\b(?:watch|see|show me)\s+(?:it|this|the \w+)\s+(?:run|move|go|work|spin|turn|operate|function)\b|\bstart\s+(?:it|this|the \w+)\s*(?:up|running|moving)?\s*$|\bturn\s+(?:it|this)\s+on\b|\bget\s+it\s+(?:going|moving|running)\b/.test(t)) {
    intents.push({ type: 'sim-run' });
    return 'watch it run';
  }
  if (/\b(?:run|simulate|compute|work out|do)\s+(?:it|this|that|the (?:scenario|simulation|numbers?|economics|math|model|forecast))\b|\brun it\b|\b(?:what would (?:this|it) (?:actually )?(?:cost|make)|would (?:this|it) make money|does the math work|the unit economics|the economics)\b|\bstress\s*test\b|\bfeasib(?:le|ility)\b|\bfirst[\s-]?pass (?:model|analysis|feasibility)\b/.test(t)) {
    intents.push({ type: 'sim-run' });
    return 'run the numbers';
  }
  // optimize — typed goal extraction. Whatever can't be parsed
  // stays absent; the world layer asks rather than guessing.
  if (/\boptimi[sz]e\b|\bfind (?:the\s+)?(lightest|heaviest|cheapest|fastest|strongest)\b|\b(?:the\s+)?(?:lightest|cheapest|fastest)\s+(?:design|configuration|version|rocket|vehicle)\b/.test(t)) {
    const opt: OptGoal = {};
    // constraint — "that reaches 40 km", "to reach 30 km", "while staying under 400 kg"
    const reach = match(t, /(?:reach(?:es|ing)?|hit|attain|get to|fly to)\s*(?:an?\s*)?(?:altitude\s*(?:of)?\s*)?(\d[\d,]*)\s*(km|kilometers?|kilometres|m)\b/i);
    if (reach) opt.constraint = { metric: 'apogee', op: 'at_least', value: +reach[1].replace(/,/g, '') * (/^k/i.test(reach[2]) ? 1000 : 1) };
    const cap = match(t, /(?:without|while|but)\s+(?:exceeding|going (?:over|above)|surpassing|more than)\s*(?:a\s+(?:total\s+)?(?:mass|weight)\s+of\s+)?(\d[\d,]*)\s*(kg|tonnes?|t)\b/i);
    if (cap) opt.constraint = { metric: 'totalMass', op: 'at_most', value: +cap[1].replace(/,/g, '') * (/t|tonne/.test(cap[2]) ? 1000 : 1) };
    // objective — the quantity being traded up or down
    if (/lightest|least (?:mass|weight)|minimi[sz]e (?:the\s+)?(?:total\s+|vehicle\s+)?mass|lowest (?:mass|weight)|lighter/.test(t))
      opt.objective = { metric: 'totalMass', direction: 'min' };
    else if (/least (?:fuel|propellant)|minimi[sz]e (?:the\s+)?(?:fuel|propellant)|most efficient|efficien/.test(t))
      opt.objective = { metric: 'propUsed', direction: 'min' };
    else if (/highest|higher|altitude|farther|further|taller|maximi[sz]e|highest altitude|reach|apogee|best/.test(t))
      opt.objective = { metric: 'apogee', direction: 'max' };
    else if (/fastest|quickest|velocity|speed/.test(t))
      opt.objective = { metric: 'vmax', direction: 'max' };
    else if (/cheap|cost/.test(t))
      opt.objective = { metric: 'propUsed', direction: 'min' };
    const g = match(t, /optimi[sz]e\s+(?:for\s+)?(?:the\s+)?(\w[\w ]{0,20})?/);
    intents.push({ type: 'sim-optimize', goal: g?.[1]?.trim() || undefined, opt });
    return 'optimizing — bounded search';
  }
  // "why was that candidate rejected" — reasons live on the records
  if (/\bwhy\s+(?:was|were|did|didn'?t|wasn'?t|is|isn'?t)\s+(?:the\s+|that\s+|this\s+)?(?:candidate|design|configuration|option|result)s?\s+(?:rejected|dropped|skipped|chosen|selected|picked|accepted|kept|the best|better|worse)\b|\bwhy (?:is|was) (?:that|this|it) (?:the )?best\b|\bwhy did (?:it|you) (?:pick|choose|select|reject)\b/.test(t)) {
    intents.push({ type: 'sim-analyze', about: 'optimize' });
    return 'the candidate verdicts';
  }
  // where it breaks — "where does this fail", "the failure point"
  if (/\b(?:where|what|how)\s+(?:does|would|might|could|will)\s+(?:this|it|the \w+)\s+(?:fail|break|fall apart|go wrong|struggle|die)\b|\bwhat'?s most likely to (?:fail|break|go wrong)\b|\b(?:show me|the)\s+(?:failure point|weak(?:est)? (?:point|part|link))\b|\bshow me the (?:constraint|bottleneck)\b/.test(t)) {
    intents.push({ type: 'sim-analyze', about: 'failure' });
    return 'where it fails';
  }
  // what moves the answer — "most sensitive assumption", "biggest lever"
  if (/\bmost sensitive\b|\bsensitivit|\bwhat moves the (?:answer|needle|number|model|outcome)\b|\bbiggest (?:lever|driver|swing)\b|\bwhich (?:assumption|variable|input) matters most\b/.test(t)) {
    intents.push({ type: 'sim-analyze', about: 'sensitivity' });
    return 'what moves the answer';
  }
  // what would have to be true — the requirements themselves
  if (/\bwhat (?:would|needs? to|has to|must)\s+(?:have to\s+)?be true\b|\bwhat are the (?:requirements|constraints|specs?|assumptions)\b|\bshow me the (?:requirements|constraints)\b/.test(t)) {
    intents.push({ type: 'sim-analyze', about: 'requirements' });
    return 'what would have to be true';
  }
  // feasibility questions — "what's the dominant constraint",
  // "what breaks first", "the failure point"
  if (/\b(?:dominant|biggest|main|binding|limiting|key)\s+(?:constraint|variable|bottleneck|limit)\b|\bwhat'?s the (?:constraint|bottleneck|limit|weakest (?:link|part)|failure point)\b|\bwhat (?:breaks|fails|gives) first\b|\bfailure point\b|\bweakest (?:link|part)\b/.test(t)) {
    intents.push({ type: 'sim-analyze' });
    return 'the dominant constraint';
  }
  // "what do you need to know" — surface the missing inputs
  if (/\bwhat do you need(?: to know| from me)?\b|\bwhat (?:else )?(?:do|would) (?:you|we|i) need(?: to know)?\b|\bwhat'?s missing\b|\bwhat (?:information|data|numbers?|inputs?) do you need\b/.test(t)) {
    intents.push({ type: 'sim-analyze', about: 'missing' });
    return 'what the model needs';
  }
  // "could this work" / "is it viable" — the plain feasibility ask
  if (/\b(?:could|can|would|will)\s+(?:this|it|that)\s+(?:really\s+|actually\s+|possibly\s+)?(?:work|fly|hold up|succeed|make it|be built)\b|\bis (?:this|it)\s+(?:feasible|viable|possible|realistic|doable)\b/.test(t)) {
    intents.push({ type: 'sim-run' });
    return 'could it work';
  }
  // "what should we test next" — the validation step
  if (/\bwhat should (?:i|we)\s+(?:test|try|check|validate|measure|prototype)(?:\s+next|\s+first)?\b|\bnext (?:test|step|validation|move)\b|\bwhat'?s the next (?:test|step)\b/.test(t)) {
    intents.push({ type: 'sim-analyze' });
    return 'the next useful test';
  }
  // robustness — "which is more robust" → sensitivity view (compare
  // across assumption changes is what sensitivities already show)
  if (/\b(?:more|most) robust\b|\brobustness\b|\bholds up (?:better|best)\b/.test(t)) {
    intents.push({ type: 'sim-analyze', about: 'sensitivity' });
    return 'the more robust option';
  }
  // break-even questions — "what occupancy breaks even",
  // "what rate makes this work", "at what price does it work"
  const solve = match(t, /\b(?:what|at what)\s+(\w[\w ]*?)\s+(?:breaks? even|makes? (?:it|this) (?:work|pencil)|do(?:es)? (?:we|it) need|is needed)\b/);
  if (solve) {
    intents.push({ type: 'sim-solve', param: solve[1].trim(), goal: 'break-even' });
    return `solve for ${solve[1].trim()}`;
  }
  // a shell-edit clause ("make the room 8 by 6 meters") already
  // consumed the measurement — it is not a model assumption
  const simHit = parseAssumption(t);
  if (simHit && !spaceEditKinds.size && !garmentEditKinds.size) {
    // selection scopes the edit: a clicked stage/engine component
    // targets that stage's keys — unless the utterance already named
    // a stage ("first-stage thrust" carries its own scope)
    const scope = ctx.selected ? rocketScope(ctx.selected.name) : null;
    const scoped = scope && simHit.candidates.every((c) => !/^s\d\./.test(c)) ? scope : undefined;
    intents.push({ type: 'sim-assume', text: t, label: simHit.description, scope: scoped });
    caption ??= `assuming — ${scoped ? `${ctx.selected!.name}: ` : ''}${simHit.label}`;
  }

  // hypotheticals → scenario assumptions
  const whatIf = match(t, /\bwhat if\s+(.+)/)
    ?? match(t, /\b(?:would|could|might) (?:this|it|the \w+|we|i) (?:look|be|become|turn) like? if\s+(.+)/)
    ?? match(t, /\bif (?:we|it|the business|i)\s+(doubled?|had|expanded?|grew|added?|became|opened?)\s+(.+)/);
  if (whatIf && !simHit) {
    const assumption = (whatIf[2] ? `${whatIf[1]} ${whatIf[2]}` : whatIf[1]).replace(/[?.]$/, '').trim();
    // "what if we built a hotel on mars" with nothing yet imagined —
    // the hypothetical IS the idea. Name it, then set it somewhere.
    if (!ctx.hasSubject) {
      const built = match(assumption, /(?:built?|build|made?|open(?:ed)?|design(?:ed)?|created?|started?|owned|had|lived in|bought)\s+(?:a|an|the|some|our|my)?\s*(.+)/);
      if (built) {
        const raw = built[1].trim();
        const locM = match(raw, /\b(?:in|at|on|near|under|above|beneath)\s+(.+)$/);
        const subj = (locM ? raw.slice(0, locM.index) : raw).trim();
        if (subj && subj.length > 2) {
          let kind: SubjectKind = 'concept';
          for (const [re, k] of KIND_PATTERNS) if (re.test(subj)) { kind = k; break; }
          intents.push({ type: 'imagine', subject: subj, kind });
          if (locM) intents.push({ type: 'set-location', location: toTitle(locM[1]) });
        }
      }
      intents.push({ type: 'scenario', assumption, newBranch: false });
      return `what if — ${assumption}`;
    }
    intents.push({ type: 'scenario', assumption, newBranch: true });
    // "what if this were in New York" → same imagination, different place
    const loc = match(assumption, /\b(?:in|to|at|near|from)\s+([a-z][a-z ]{2,30}?)(?:\s*$|\s+(?:instead|too|as))/);
    if (loc && !/\b(higher|lower|bigger|smaller|more|less|earlier|later|advance|advance)\b/.test(loc[1]))
      intents.push({ type: 'set-location', location: toTitle(loc[1]) });
    // the hypothetical is lived inside the branch — "what if the
    // bottle were black" changes the branch's bottle, not the original
    const cf = match(assumption, /\b(\w[\w ]*?)\s+(?:were|was|became|becomes?|turned|looked)\s+(.+)/);
    if (cf && !/^(in|at|to|on)\b/.test(cf[2].trim())) {
      const what = cf[1].replace(/^(this|it|the)\s+/, '').trim() || 'it';
      const to = cf[2].trim();
      const color = to.match(COLOR_RE);
      const scale = to.match(/\b(bigger|larger|smaller|taller|shorter)\b/);
      const mat = to.match(MATERIALS);
      if (color) intents.push({ type: 'set-color', match: what, color: color[0] });
      else if (scale) intents.push({ type: 'modify-entity', match: what, attribute: scale[1] });
      else if (mat) intents.push({ type: 'modify-entity', match: what, attribute: mat[0] });
    }
    return `what if — ${assumption}`;
  }

  if (/^(?:start over|reset|new idea|something completely different|clear|clear it|clear this|clear the idea)\s*$/.test(t)) {
    intents.push({ type: 'clear' });
    return 'cleared';
  }
  if (/\b(zoom in|closer|get closer|move in)\b/.test(t)) { intents.push({ type: 'zoom', direction: 'in' }); return 'moved closer'; }
  if (/\b(zoom out|further|farther|pull back|wider|step back|from above|aerial|bird's eye)\b/.test(t) && !spaceEditKinds.has('resize') && !spaceEditKinds.has('resize-opening')) {
    if (/\b(above|aerial|bird)\b/.test(t)) intents.push({ type: 'set-shot', shot: 'aerial' });
    intents.push({ type: 'zoom', direction: 'out' });
    return 'pulled back';
  }
  if (/\b(inside|interior|go inside|the inside)\b/.test(t)) { intents.push({ type: 'set-interior', interior: true }); caption ??= 'moved inside'; }
  if (/\b(outside|exterior|facade|façade|street view|from the street)\b/.test(t)) { intents.push({ type: 'set-interior', interior: false }); caption ??= 'moved outside'; }

  // ── spaces — an architecture ask becomes a SpaceDraft riding the
  // imagine intent; applyIntents validates it into a SpaceSpec (or an
  // honest needs_input record) instead of the collapsed subject kinds
  // that used to land every room on the same 6×6×3.2m box. Runs ahead
  // of story beats, the generic subject path and the object harvest:
  // furnishing nouns are program, not entities.
  let spaceClaimed = false;
  let garmentClaimed = false;   // the clause landed as a garment ask

  // ── business models — an authored ledger, not a room (Phase 7).
  // "a café business model" keeps 'café' out of the space pipeline:
  // the model IS the subject. The claim also suppresses the generic
  // subject path — nothing downstream may re-read this as a place.
  const biz = !spaceEditKinds.size ? businessModelFromText(t) : null;
  if (biz) {
    intents.push({ type: 'imagine', subject: biz.subject, kind: 'business', mode: 'business' });
    intents.push({ type: 'business-model', model: biz.model, declared: biz.declared });
    caption ??= biz.subject;
    spaceClaimed = true;
  }

  // ── world asks — terrain/biomes/settlements, not rooms (S6/Phase 9
  // lane). "a desert world", "an undersea habitat", "a mountain
  // village" go to the world engine; room-scale asks fall through to
  // the space draft below. The claim also keeps them off the generic
  // subject path — a world IS the subject. Furnishing nouns that
  // collide with geography carve below ('island', 'city', 'town').
  const earlySpaceDraft = !spaceEditKinds.size && !spaceClaimed
    ? spaceDraftFromText(t, { hasSubject: ctx.hasSubject }) : null;
  const wSpec0 = !spaceEditKinds.size && !spaceClaimed
    ? worldSpecFromText(t, { hasSubject: ctx.hasSubject }) : null;
  // soft anchors are geography words that also name furnishings or
  // buildings — 'island' (a chef's kitchen island is a counter),
  // 'city'/'town' (a city loft, a town house). When one is the ONLY
  // anchor AND the clause parses as a real space (roomLabel or
  // building), the room wins; every other anchor keeps the world
  // lane's priority — "a future city", "a coastal town" are worlds.
  const softOnly = !!wSpec0 && /\b(?:islands?|cit(?:y|ies)|towns?)\b/.test(t)
    && !worldSpecFromText(
      t.replace(/\bislands?\b/g, 'isle').replace(/\bcit(?:y|ies)\b/g, 'citystate').replace(/\btowns?\b/g, 'township'),
      { hasSubject: ctx.hasSubject });
  const wSpec = softOnly && earlySpaceDraft && (earlySpaceDraft.roomLabel || earlySpaceDraft.building) ? null : wSpec0;
  if (wSpec) {
    intents.push({ type: 'imagine', subject: wSpec.setting, kind: 'place' });
    intents.push({ type: 'world-generate', spec: wSpec, seed: ctx.world?.seed ?? 777021 });
    caption ??= wSpec.setting;
    spaceClaimed = true;
  }

  // ── garments — Phase 8: an apparel ask lands a GarmentSpec on
  // canonical state, rendered as real geometry on the subject node.
  // After the business claim, before the space draft — "a wool
  // peacoat" is a garment, never a room. A clause the garment-edit
  // rules already claimed stays an edit, not a re-imagining.
  if (!spaceEditKinds.size && !garmentEditKinds.size && !spaceClaimed) {
    const gd = garmentDraftFromText(t, { hasSubject: ctx.hasSubject });
    if (gd) {
      intents.push({ type: 'imagine', subject: gd.subject, kind: 'object' });
      intents.push({ type: 'garment', spec: gd.spec });
      caption ??= gd.subject;
      spaceClaimed = true;
      garmentClaimed = true;
    }
  }

  // a clause the shell-edit rules claimed ("make the room bigger")
  // is an edit on THIS room — not a fresh space ask to re-imagine
  if (!spaceEditKinds.size && !spaceClaimed) {
    const draft = earlySpaceDraft ?? spaceDraftFromText(t, { hasSubject: ctx.hasSubject });
    if (draft) {
      const prevIdx = intents.findIndex((i) => i.type === 'imagine' && (i as { space?: unknown }).space);
      const prevDraft = prevIdx >= 0 ? (intents[prevIdx] as { space?: SpaceDraft }).space : undefined;
      const vibeOnly = !draft.roomLabel;
      // a comma-sliced program fragment continues the SAME building —
      // "a ski lodge with a lobby, a bar and ten rooms" parses as two
      // clauses; the fragment carries rooms/counts but no building
      // noun of its own, so it folds into the standing program rather
      // than re-imagining it away. A real second ask brings its own
      // building word ("a two-bedroom apartment") and still replaces.
      const correctionHere = /\b(actually|but instead|instead|wait\b|no,|rather|change that|scratch that)\b/.test(raw ?? '');
      const fragment = prevIdx >= 0 && prevDraft && (prevDraft.scope === 'building' || !!prevDraft.building)
        && !draft.building && !correctionHere
        && (!!draft.roomLabel || !!draft.counts || !!draft.extraRooms?.length || !!draft.secondary?.length);
      // re-parse the two clauses joined — "a ski lodge with a lobby"
      // alone reads as a cabin room; the whole ask reads as the lodge
      const joined = fragment && prevDraft
        ? spaceDraftFromText(`${(intents[prevIdx] as { clause?: string }).clause ?? prevDraft.label}, ${t}`, { hasSubject: ctx.hasSubject })
        : null;
      if (fragment && joined && (joined.scope === 'building' || joined.building)) {
        const priorClause = (intents[prevIdx] as { clause?: string }).clause ?? prevDraft!.label;
        intents.splice(prevIdx, 1);
        intents.push({ type: 'imagine', subject: joined.label, kind: joined.kind, space: joined, clause: `${priorClause}, ${t}` });
        caption ??= joined.label;
        spaceClaimed = true;
      } else if (prevIdx < 0 || !vibeOnly) {
        if (prevIdx >= 0) intents.splice(prevIdx, 1); // a later clause re-imagines the space
        intents.push({ type: 'imagine', subject: draft.label, kind: draft.kind, space: draft, clause: t });
        if (draft.question) intents.push({ type: 'clarify', question: draft.question });
        if (draft.era) intents.push({ type: 'set-era', era: draft.era });
        caption ??= draft.label;
        spaceClaimed = true;
      }
    }
  }

  // ── Phase 9 — play behavior ─────────────────────────────
  // Sentence-authored rules ("when you touch the door it opens")
  // land as typed Behavior records on world.play. A clause already
  // claimed as a creation ask stays creation — rules stand down.
  if (!spaceClaimed && !garmentClaimed) {
    const play = playFromText(t);
    if (play) {
      intents.push(play.scene
        ? { type: 'play-add', behavior: play.behavior, variables: play.variables, scene: play.scene }
        : { type: 'play-add', behavior: play.behavior, variables: play.variables });
      // a noun the sentence itself declares ("a coin that…") lands
      // as a real entity so the trigger has something to bind to
      if (play.declares && play.declares.name !== 'timer') {
        const exists = w?.objects.some((o) => o.name.toLowerCase() === play.declares!.name.toLowerCase())
          || play.declares.name.toLowerCase() === w?.subject?.toLowerCase();
        if (!exists) intents.push({ type: 'add-object', object: { kind: 'object', name: play.declares.name, descriptors: play.declares.descriptors } });
      }
      return play.scene ? `a scene called ${play.scene}` : describeBehavior(play.behavior as import('./play').Behavior);
    }
    // a trailing action-only clause ("it opens") merges into the
    // pending rule its trigger clause just authored
    const pending = [...intents].reverse().find((i): i is Extract<Intent, { type: 'play-add' }> => i.type === 'play-add' && i.behavior.actions.length === 0);
    const act = pending && actionOnlyFromText(t, pending.behavior.trigger.target);
    if (act && pending) {
      pending.behavior.actions.push(act.action);
      (pending.variables ??= []).push(...act.variables);
      return describeBehavior(pending.behavior as import('./play').Behavior);
    }
    // rule housekeeping — remove / inspect / declare a variable
    const ruleRm = match(t, /\b(?:remove|delete|forget|drop|clear|get rid of)\s+(?:the\s+|that\s+|this\s+)?(?:rule|behavior|behaviour|trigger)s?\s*(?:about|for|on|that|where|of|with)?\s*(.*)/);
    if (ruleRm) {
      intents.push({ type: 'play-remove', match: ruleRm[1].trim() || undefined });
      return 'rule removed';
    }
    if (/\b(?:what|which|list|show|tell)(?:\s+me)?\s+(?:are\s+)?(?:all\s+)?(?:the\s+)?(?:rules?|behaviors?|behaviours?|play\s+rules?|game\s+rules?|triggers?)\b/.test(t)
      || /^(?:list|show|read)\s+(?:me\s+)?(?:the\s+)?rules?\b/.test(t)) {
      intents.push({ type: 'play-list' });
      return 'the rules';
    }
    const varM = w?.play ? match(t, /\b(?:the\s+)?(\w[\w -]{0,24}?)\s+(?:starts? at|begins? at|is set to)\s+(-?\d+(?:\.\d+)?|\w+)\s*$/) : null;
    if (varM) {
      const n = varM[2];
      const value = /^\d/.test(n) ? parseFloat(n) : /^(true|on|yes)$/.test(n) ? true : /^(false|off|no)$/.test(n) ? false : n;
      intents.push({ type: 'play-var', variable: { name: varM[1].trim(), kind: typeof value === 'boolean' ? 'flag' : 'number', initial: value, source: 'stated' } });
      return `${varM[1].trim()} starts at ${n}`;
    }
  }

  // ── Phase 9 — cross-domain enrichment (Scenario 5) ──────
  // A stated hospitality program gets its implied rooms (a hotel
  // is lobby + restaurant + guest rooms, not one empty shell),
  // stated furniture materializes as placement-bound entities,
  // and a stated identity lands in the design language.
  const spaceIntent = intents.find((i): i is Extract<Intent, { type: 'imagine' }> => i.type === 'imagine' && !!(i as { space?: unknown }).space);
  const sd = spaceIntent?.space;
  if (sd?.scope === 'building' && /\b(?:hotel|inn|resort|motel|lodge)\b/.test(`${sd.building ?? ''} ${sd.label}`)) {
    const named = `${sd.roomLabel ?? ''} ${(sd.extraRooms ?? []).join(' ')}`;
    if (!/\b(?:lobby|foyer|reception)\b/.test(named)) sd.extraRooms = [...(sd.extraRooms ?? []), 'lobby'];
    if (!sd.counts?.room && !sd.counts?.bedroom) sd.counts = { ...sd.counts, room: 4 };
  }
  if (/\b(?:custom|bespoke|handmade|built-?in)\s+furnitur\w*\b|\bcustom\s+(?:tables?|chairs?|sofas?|beds?|desks?|shelv(?:es|ing)|banquettes?|stools?)\b/.test(t)
    && (sd || w?.space?.shell)) {
    const canon: Record<string, string> = { table: 'table', tables: 'table', chair: 'chair', chairs: 'chair', sofa: 'sofa', sofas: 'sofa', bed: 'bed', beds: 'bed', desk: 'desk', desks: 'desk', shelves: 'shelf', shelving: 'shelf', banquettes: 'banquette', banquette: 'banquette', stools: 'stool', stool: 'stool' };
    const pieces = t.match(/custom\s+(tables?|chairs?|sofas?|beds?|desks?|shelv(?:es|ing)|banquettes?|stools?)/g)
      ?.map((p) => canon[p.replace(/^custom\s+/, '')])
      .filter((x): x is string => !!x)
      ?? ['table', 'chair', 'sofa'];
    for (const name of [...new Set(pieces)]) {
      if (!w?.objects.some((o) => o.name === name && o.descriptors.includes('custom'))) {
        intents.push({ type: 'add-object', object: { kind: 'object', name, descriptors: ['custom'] } });
      }
    }
    caption ??= 'custom furniture';
  }
  if ((sd || w?.space?.shell)
    && /\b(?:distinctive|signature|iconic|memorable|recognizable)\s+(?:architectural\s+)?(?:identity|style|character|look|design|facade|façade|silhouette|architecture)\b|\barchitectural identity\b/.test(t)) {
    intents.push({ type: 'restyle', style: 'distinctive', language: true });
    intents.push({ type: 'describe', descriptors: ['distinctive'] });
    caption ??= 'a distinctive identity';
  }

  // ── future / scenario ───────────────────────────────────
  const fut = match(t, /(\w+\s+years? from now|in (\w+) years?|next year|someday|ten years from now|five years from now)/);
  const assume = match(t, /\bif\s+(.+?)(?:\bwhat|show|,|$)/) ?? match(t, /\bassuming\s+(.+)/);
  const facetM = match(t, /\b(?:my|the|this)\s+(office|company|life|tuesday|monday|morning routine|home|house|team|store|restaurant|product|wedding|studio|career|day)\b/);
  const futureSignal = fut || assume || /\b(future|could look like|possible future|scenario|years from now)\b/.test(t);
  if (!simHit && (futureSignal || (ctx.mode === 'future' && facetM))) {
    intents.push({
      type: 'scenario',
      horizon: fut?.[0],
      assumption: assume?.[1]?.trim(),
      facet: facetM?.[1],
      newBranch: /\banother|different|else\b/.test(t),
    });
    caption = facetM ? `possible future — ${facetM[1]}` : 'possible future';
  } else if (facetM && /\b(show me|see|look at|inside|inside of)\b/.test(t)) {
    // look at a facet of the current world ("show me the kitchen")
    if (ctx.hasSubject) intents.push({ type: 'set-representation', kind: 'scene', facet: facetM[1] });
    else if (!spaceClaimed) intents.push({ type: 'imagine', subject: facetM[1], kind: 'scene' });
    caption ??= facetM[1];
  }

  // ── story beats ─────────────────────────────────────────
  const mode = detectMode(t) ?? ctx.mode;
  // named characters — "John walks into the restaurant"
  for (const name of ctx.names ?? []) {
    if (new RegExp(`\\b${name.toLowerCase()}\\b`).test(t)) {
      intents.push({ type: 'add-character', character: { kind: 'person', name, descriptors: [] } });
      const act = match(t, /\b(walks?|walked|enters?|entered|drove|goes|went|sits?|sat|stood|stands?|leaves?|left|arrives?|arrived)\s+(.+)/);
      if (act) intents.push({ type: 'narrate', text: `${name} ${act[1]} ${act[2]}` });
      caption ??= name;
    }
  }
  const person = match(t, /\b(?:a|the)\s+(young|old|tall)?\s*(man|woman|boy|girl|founder|chef|artist|detective|traveler|couple|family|child)\b/);
  if (person && (mode === 'story' || /\bthere (was|were|is)\b/.test(t))) {
    intents.push({
      type: 'add-character',
      character: {
        kind: 'person',
        name: person[2],
        descriptors: person[1] ? [person[1]] : [],
      },
    });
  }
  const left = match(t, /\b(left|leaves|leaving)\s+([A-Za-z][a-z .'-]+?)(?:\s+(?:with|for|to|and|in)\b|$)/);
  const went = match(t, /\b(drove|went|goes?|moved|traveled|travelled|flew|headed|heads?|sailed|walked|ran)\s+(?:to|toward|towards|into|across)\s+([A-Za-z][a-z .'-]+)/);
  if (left) {
    intents.push({ type: 'set-location', location: toTitle(left[2]) });
    intents.push({ type: 'narrate', text: t });
    caption ??= `${left[1]} ${toTitle(left[2])}`;
  }
  if (went) {
    intents.push({ type: 'set-location', location: toTitle(went[2]) });
    intents.push({ type: 'narrate', text: t });
    caption ??= `${went[1]} to ${toTitle(went[2])}`;
  }


  // ── new subject ─────────────────────────────────────────
  // a clause that is ONLY a shell-surface ask ("i want black floors
  // and deep red walls") feeds the room's draft or a space edit —
  // it must not become a subject and wipe the world
  const surfaceOnlyClause = (spaceClaimed || spaceEditKinds.size > 0 || w?.space?.shell || intents.some((i) => i.type === 'imagine' && (i as { space?: unknown }).space))
    ? (() => {
        if (!surfacesFromText(t)) return false;
        const rest = t
          .replace(/^(?:i\s+)?(?:want|need|would like|love|prefer|give me|go for|make)\s+/, '')
          .replace(new RegExp(`\\b(?:${SURFACE_WORD_RE})\\b`, 'g'), ' ')
          .replace(/\b(?:floors?|flooring|walls?|ceilings?|surfaces?)\b/g, ' ')
          .replace(/\b(?:and|with|the|a|an|of|in|on|my|its|to|for|be|as|also|too|very|really)\b/g, ' ')
          .trim();
        return !rest;
      })()
    : false;
  if (/\b(imagining|imagine|pictur|i want|open|thinking (?:of|about)|dreaming of|show me|i have an idea|idea for|idea is|concept for|invent|build me|create|design)\b/.test(t)) {
    const s = extractSubject(t);
    // a claimed space edit owns the clause — "open the bar to the
    // lobby" is an open-plan op on the live plan, never a new subject
    if (s && !spaceClaimed && !surfaceOnlyClause && !spaceEditKinds.size && !(ctx.hasSubject && (futureSignal || facetM))) {
      intents.push({ type: 'imagine', subject: s.subject, kind: s.kind, mode: mode ?? undefined });
      caption ??= s.subject;
    }
  }

  // ── environment ─────────────────────────────────────────
  for (const [re, timeOfDay] of TIMES)
    if (re.test(t) && !/^dark\s+(wood|oak|walnut|marble|leather|stone)\b/.test(t)) { intents.push({ type: 'set-time', timeOfDay }); caption ??= timeOfDay; break; }
  for (const [re, weather] of WEATHERS)
    if (re.test(t)) { intents.push({ type: 'set-weather', weather }); caption ??= weather; break; }
  const loc = extractLocation(t);
  if (loc && !garmentEditKinds.size && /\b(in|at|near|coast|outside|downtown|to|from)\b/.test(t) && !left && !went) {
    // avoid capturing times/objects as locations — and a single-word
    // material or color ("the legs in walnut") is a finish, not a place
    const low = loc.toLowerCase();
    if (!TIMES.some(([re]) => re.test(low)) && !(COLORS.has(low) || matSpec(low)))
      intents.push({ type: 'set-location', location: loc });
  }
  // place nouns that ARE the setting — "on a launch pad", "at the
  // spaceport", "background like a SpaceX liftoff pad". These read
  // as environment, not entities to move or colors to set.
  const place = match(t, /\b(?:on|onto|at|to|from)\s+(?:a|an|the)\s+((?:launch|lift-?off|landing)\s*pad|launchpad|launch site|spaceport|cape canaveral|starbase|boca chica|runway|helipad)\b/i)
    ?? match(t, /\b(?:background|backdrop|setting|scene|environment)\b[\w' -]{0,24}?\b((?:launch|lift-?off|landing)\s*pad|launchpad|launch site|spaceport|cape canaveral|starbase|boca chica|runway|helipad|space|orbit|desert|ocean|sea|beach|meadow|field)\b/i);
  if (place) intents.push({ type: 'set-location', location: toTitle(place[1]) });
  const era = match(t, /\b(\d{4}s|19\d0s|medieval|victorian|edwardian|fifties|sixties|seventies|eighties|nineties|1920s|1950s|1960s|1970s|1980s|1990s|future|futuristic|ten years from now)\b/);
  if (era) intents.push({ type: 'set-era', era: era[1] });

  // ── attributes / objects / people ───────────────────────
  // a shell edit already consumed the size word ("make the room
  // bigger", "bigger windows") — it must not also land as a
  // world-scale descriptor
  for (const [re, scale] of SCALE_WORDS)
    if (!spaceEditKinds.size && re.test(t)) { intents.push({ type: 'set-scale', scale }); break; }
  if (t.match(MATERIALS) && !t.match(OBJECT_WORDS) && t.split(/\s+/).length <= 4 && !/^use\b/.test(t) && !garmentClaimed && !garmentEditKinds.size)
    intents.push({ type: 'describe', descriptors: [t] });
  const styles = t.match(STYLE_RE);
  if (styles && !garmentClaimed && !garmentEditKinds.size) intents.push({ type: 'describe', descriptors: [...new Set(styles)] });

  // explicit artistic style — "make it a watercolor", "in the style of
  // a comic", "pixel art style". Restyle wins over the realism default.
  const artStyle = match(t, /\b(?:in|as|like|into|style of|make it|render(?:ed)?(?: as| into)?|drawn|hand[- ]drawn|a|an)\s+.{0,10}?(watercolor|oil painting|oil paint|illustration|cartoon|anime|pixel art|impressionism|impressionist|storybook|concept art|pop art|comic(?: book)?|gouache|charcoal|pastel|ink drawing|line art|art nouveau|noir|cel[- ]shad(?:ed|ing)|stylized)\b/i)
    ?? match(t, /\b(watercolor|oil painting|illustration|cartoon|anime|pixel art|storybook|concept art|pop art|gouache|charcoal|art nouveau|noir|cel[- ]shad(?:ed|ing))\s+style\b/i);
  if (artStyle) intents.push({ type: 'restyle', style: artStyle[1].toLowerCase() });
  const warm = match(t, /\b(warm|warmer|cool|cooler|dim|dimmer|brighter|bright|soft|moody|golden|candlelit|neon|dramatic) (light|lighting|glow)\b/) ??
    match(t, /\b(?:lighting|light|lights?)\s*(?:is |be |more |gets? )?(warm|warmer|cool|cooler|dim|bright|soft|moody|golden|dramatic)\b/) ??
    match(t, /\bmake (?:the )?(?:lighting|light|it) (warm|warmer|cooler|dim|brighter|soft|moody|golden|dramatic)\b/);
  if (warm) intents.push({ type: 'set-lighting', lighting: warm[1] });
  else if (/\b(candlelight|candlelit|firelight)\b/.test(t)) intents.push({ type: 'set-lighting', lighting: 'candlelit' });
  else if (/\bneon\b/.test(t)) intents.push({ type: 'set-lighting', lighting: 'neon' });

  const atmo = match(t, /\b(feels?|feeling|vibe|atmosphere|mood)\s+(?:like|of|is)?\s*(cozy|busy|quiet|alive|calm|electric|romantic|melancholy|peaceful|energetic|dreamy|tense|festive|lively|serene|empty|still)\b/) ??
    match(t, /\b(cozy|alive|electric|romantic|dreamy|lively|serene|peaceful|bustling)\b/);
  if (atmo) intents.push({ type: 'set-atmosphere', atmosphere: atmo[1] });

  // material commands — "use brushed stainless steel" restyles the body;
  // "walnut accents" / "add brass accents" restyle only the details
  const accents = match(t, /^(?:add|with)\s+(.+?)\s+accents?\s*$/) ?? match(t, /^([a-z ]+?)\s+accents?\s*$/);
  const useM = !accents ? match(t, /^use\s+(.+?)\s*$/) : null;
  const matText = (accents?.[1] ?? useM?.[1] ?? '').trim();
  if (matText && /wood|walnut|oak|steel|stainless|alumin|titan|brass|copper|bronze|chrome|glass|crystal|leather|suede|fabric|linen|velvet|marble|stone|concrete|ceramic|porcelain|plastic|rubber|silicone|metal|iron|gold|silver|paper|cardboard|matte|satin|polished|brushed|smoked|lacquer|enamel/.test(matText)) {
    intents.push({ type: 'use-material', material: matText, scope: accents ? 'accents' : 'all' });
    caption ??= accents ? `${matText} accents` : `in ${matText}`;
    return caption;
  }

  // additions: "add X", "there's a X", "with X", bare "white bottle" / "red liquid",
  // or a bare noun-phrase riff — "marble bar", "stone fireplace"
  const objWords = t.match(OBJECT_WORDS);
  const bareNoun = !!objWords && t.split(/\s+/).length <= 4
    && !/\b(is|are|was|were|be|been|looks?|feels?|should|could|would|will|make|makes|put|move|go|goes|show|see|want|need|like|love|hate|run|open|close|change|imagine|what|how|why)\b/.test(t);
  if (/\b(add|there'?s|there is|there are|with|has|have|put|place|include|filled with|full of|sitting|standing)\b/.test(t)
    || bareNoun
    || (objWords && (COLOR_RE.test(t) || /^[a-z]+ (bottle|cap|lid|label|liquid)$/.test(t.trim())))) {
    // furnishing nouns in a space ask are ALSO real entities — "with a
    // fireplace" names one: the spec records it as program AND the
    // object list gets it, so referents/resizes keep working; the scene
    // builder's named-wins rule drops the duplicate placement
    // shell nouns a space edit already claimed stay out of the object
    // list — "add a window" makes an opening, not a floating entity;
    // a claimed furnishing op owns its nouns too — "turn the bench
    // around" rotates the placement, it doesn't spawn a second bench
    const itemOp = [...spaceEditKinds].some((k) => k === 'add-zone' || k === 'move-item' || k === 'turn-item' || k === 'scale-item');
    extractObjects(t, intents, spaceEditKinds.size ? (itemOp ? new RegExp(`\\b(doors?|windows?|openings?)$|${FURNISH_ALIAS.source}`) : /\b(doors?|windows?|openings?)$/) : (garmentEditKinds.size || garmentClaimed) ? GARMENT_TAIL : undefined);
  }
  // a comparative riff on a named thing is a mutation — "longer bar"
  const compNoun = match(t, /^(\w+er)\s+(?:the\s+|a\s+)?(\w+?)s?$/);
  if (compNoun && objWords?.includes(compNoun[2]) && !garmentEditKinds.size && !(spaceEditKinds.size && /\b(doors?|windows?|openings?)\b/.test(compNoun[2]))) intents.push({ type: 'modify-entity', match: compNoun[2], attribute: compNoun[1] });

  // bare product fragment with no subject → that IS the idea ("white bottle")
  if (!ctx.hasSubject && intents.length === 0 && objWords && t.split(/\s+/).length <= 4) {
    intents.push({ type: 'imagine', subject: t.trim(), kind: 'object' });
    caption ??= t.trim();
  }

  if (/\b(people|customers|guests|crowd|locals|students|workers|employees|staff|friends|family|diners|patrons)\b/.test(t) &&
      /\b(add|put|inside|sitting|there|fill|with|some|are|walking|working|talking|eating|drinking|dancing|playing)\b/.test(t)) {
    const density = DENSITY.find(([re]) => re.test(t))?.[1] ?? 'some';
    const act = match(t, /\b(sitting|standing|walking|working|talking|eating|drinking|dancing|playing|reading|waiting|laughing)\s*(outside|inside|around|at tables|at the bar)?\b/);
    intents.push({ type: 'add-people', activity: act?.[0], density });
    caption ??= 'people arrived';
  }

  // characters referenced mid-story ("he", "she") carry context via narrative state;
  // a fresh person mention is captured above.

  // replacements: "he doesn't go to X, he goes to Y" / "not X but Y" / "make it Y instead"
  const rep = match(t, /\b(?:doesn't|does not|don't|not|no longer)\s+(.+?)\s*(?:but|,)?\s*(?:he|she|it|they)?\s*(?:goes|go|is|has|becomes)?\s*(?:to)?\s+(.+)/) ??
    match(t, /\binstead of\s+(.+?)\s*(?:,|make it|use)\s+(.+)/);
  if (rep && /\binstead|doesn't|don't|not\b/.test(t)) {
    intents.push({ type: 'replace', what: rep[1].trim(), withWhat: rep[2].trim() });
    caption ??= `changed direction`;
  }

  // object replacement — "replace the knob with a square knob",
  // "swap the lamp for a pendant" (distinct from the narrative
  // correction above: this swaps an entity in its slot)
  const repObj = match(t, /\b(?:replace|swap)\s+(?:the\s+)?(.+?)\s+(?:with|for)\s+(?:a|an|the\s+)?(.+?)\s*$/)
    ?? match(t, /\bchange\s+(?:the\s+)?(.+?)\s+(?:to|into)\s+(?:a|an|the\s+)?(.+?)\s*$/);
  // a claimed swap-material owns the clause — "swap the oak for
  // walnut" is a material op on the live shell, not an entity swap
  if (repObj && !/\b(light|lighting|color|colour|material|background|backdrop|weather|time|era|location)\b/.test(repObj[1])
    && !spaceEditKinds.has('swap-material') && !spaceEditKinds.has('surface')) {
    // the noun extractor already queued both operands as adds — a
    // replacement isn't two new objects; drop the redundant creates
    const m1 = repObj[1].trim().replace(/^(?:the|a|an)\s+/, '');
    const m2 = repObj[2].trim().replace(/^(?:the|a|an)\s+/, '');
    for (let k = intents.length - 1; k >= 0; k--) {
      const it = intents[k];
      if (it.type === 'add-object' && (it.object.name === m1 || it.object.name === m2)) intents.splice(k, 1);
    }
    intents.push({ type: 'replace-object', match: repObj[1].trim(), with: repObj[2].trim() });
    caption ??= `replaced the ${repObj[1].trim()}`;
  }

  // reinterpret — "try an entirely different interpretation", "reinterpret it"
  if (/\breinterpret\b|\b(?:entirely|completely|totally|wholly|a)?\s*different\s+(?:interpretation|reading|take|approach)\b/.test(t)) {
    intents.push({ type: 'reinterpret' });
    caption ??= 'a different interpretation';
  }

  // entity attributes — "make him taller", "make the bar bigger",
  // "make the bottle tall and white" (both adjectives apply).
  // Emit unconditionally: unknown entities get created in world.ts
  // rather than polluting the subject's descriptors.
  const modE = match(t, /\bmake\s+(him|her|them|it|the\s+\w+|that\s+\w+)\s+(\w+)(?:\s+and\s+(\w+))?\b/);
  // world facets (lighting, mood, palette…) have dedicated rules —
  // they're not entities and must not spawn objects
  const FACET = /^(?:the\s+|that\s+)?(?:lighting|light|lights|mood|atmosphere|palette|colors?|time|weather|camera|temperature|ambiance|ambience)$/i;
  // a claimed scale-item owns the clause — "make the wardrobe bigger"
  // resizes the placement, not a phantom entity attribute
  if (modE && !garmentEditKinds.size && !(spaceEditKinds.size && shellNoun.test(modE[1])) && !spaceEditKinds.has('scale-item') && !FACET.test(modE[1]) && !/^(a|an|the)$/i.test(modE[2]) && !TIMES.some(([re]) => re.test(modE[2])) && !/^\d/.test(modE[2])) {
    intents.push({ type: 'modify-entity', match: modE[1], attribute: modE[2].trim() });
    if (modE[3]) {
      if (COLORS.has(modE[3])) intents.push({ type: 'set-color', match: modE[1], color: modE[3] });
      else intents.push({ type: 'modify-entity', match: modE[1], attribute: modE[3] });
    }
    caption ??= `${modE[1]} → ${modE.slice(2).filter(Boolean).join(' + ')}`;
  }

  if (/\bmake it\b|\bmake the\b/.test(t) && intents.length === 0) {
    // "make it" + adjective we didn't catch — treat rest as descriptor
    const rest = t.replace(/\bmake (it|the|them|this|that|more|less)\b/g, '').trim();
    if (rest) intents.push({ type: 'describe', descriptors: [rest] });
  }

  // story opening — "a man walks into a train station": the place
  // becomes the subject, the actor becomes a character, the line a beat.
  const beat = match(t, /^(?:a|an|the)\s+(\w[\w ]{0,24}?)\s+(walks?|runs?|steps?|enters?|arrives?|stands?|sits?|waits?|wanders?|drives?|rides?)\s+(?:into|in|at|to|inside|through|onto)\s+(?:the\s+|a\s+|an\s+)?(.+)$/);
  if (beat && (!ctx.hasSubject || mode === 'story')) {
    const who = beat[1].trim(), where = beat[3].replace(/[.!?]+$/, '').replace(/\s+(?:in|at)\s+.+$/, '').trim();
    if (!ctx.hasSubject) {
      intents.push({ type: 'imagine', subject: where, kind: 'place', mode: 'story' });
      intents.push({ type: 'add-character', character: { kind: 'character', name: who, descriptors: [] } });
    }
    intents.push({ type: 'narrate', text: t });
    return `${who} → ${where}`;
  }

  // story mode: an unmatched clause is a narrative beat
  if (mode === 'story' && (intents.length === 0 || /^(he|she|they)\b/.test(t)) && t.length > 3)
    intents.push({ type: 'narrate', text: t });

  return caption;
}

// A bare noun-phrase opening — "a city in 2100", "a pair of wireless
// earbuds", "a spec home in the hills" — IS the idea. No verb needed.
function bareSubject(t: string): { subject: string; kind: SubjectKind; era?: string } | null {
  let s = t.replace(/^(?:i'?m (?:thinking of|imagining|picturing)|let'?s (?:do|make|build|imagine)|how about|what about)\s+/, '')
    .replace(/^(?:a|an|the|some|my|our)\s+(?:pair of|set of|line of)?\s*/, '').trim();
  const year = s.match(/\s+in\s+((?:19|20|21)\d{2})\s*$/);
  s = (year ? s.slice(0, year.index) : s).trim();
  if (s.length < 3 || s.length > 60) return null;
  if (/^(i|we|you|he|she|they|it|make|show|go|run|what|how|why|where|when|which|who|let|put|take|give|add|remove|delete|undo|redo|save|compare|choose|pick|zoom|turn|move|start|open|close|bring|invite|explain|tell|list|help|stop|wait|actually|yes|no|ok|okay|sure|please|can|could|would|should|is|are|was|were|do|does|did|that|this|there|here|now|then|and|but|or|so|if)\b/.test(s)) return null;
  const subject = s.replace(/\s+(?:in|at|on|near|by|under|above|beneath)\s+(?:the\s+)?[a-z][a-z .'-]+$/i, '').trim() || s;
  if (subject.length < 3 || COLORS.has(subject) || TIMES.some(([re]) => re.test(subject))) return null;
  // a phrase that is ONLY style words ("make it minimal") is a
  // descriptor, not a subject — but "a luxury perfume bottle" must
  // still materialize: style is a modifier, not a veto.
  const meat = subject.toLowerCase().replace(STYLE_RE, ' ').replace(/\b(?:a|an|the|new|fresh|my|our)\b/g, ' ').trim();
  if (!meat) return null;
  let kind: SubjectKind = 'concept';
  const low = subject.normalize('NFD').replace(/[̀-ͯ]/g, '');
  for (const [re, k] of KIND_PATTERNS) { re.lastIndex = 0; if (re.test(low)) { kind = k; break; } }
  if (kind === 'concept' && /\b(brand|product|device|gadget|bottle|mug|chair|watch|phone|earbuds?|headphones?|machine|tool|vehicle|car|shoe|bag|jacket|packaging|label|perfume|speaker|camera|drone|robot)\b/.test(low)) kind = 'object';
  else if (kind === 'concept' && subject.split(/\s+/).length <= 4) kind = 'object';
  return { subject, kind, era: year?.[1] };
}

function toTitle(s: string) {
  return s.trim().replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\b(The|Of|On|In|At|To|A|An)\b/g, (w) => w.toLowerCase() === w ? w : w);
}

// "don't change the furniture" / "keep everything else the same" → protected facets
function extractScope(text: string): string[] | undefined {
  const scope = new Set<string>();
  for (const m of text.matchAll(/(?:but\s+)?(?:don'?t|do not|dont|without|never)\s+(?:change|changing|touch|touching|move|moving|alter|altering|lose|losing)\s+(?:the\s+)?(\w+)/g))
    if (FACET_WORDS[m[1]]) scope.add(FACET_WORDS[m[1]]);
  for (const m of text.matchAll(/keep\s+(?:the\s+)?(\w+)\s+(?:the\s+)?(?:same|as (?:is|they are))/g))
    if (FACET_WORDS[m[1]]) scope.add(FACET_WORDS[m[1]]);
  if (/\bkeep (everything|all of it|it all) else\b|\beverything else the same\b/.test(text))
    return ['*']; // total preservation except the explicit change — handled upstream
  return scope.size ? [...scope] : undefined;
}

// Public API — interpret one utterance (interim or final).
export function interpret(text: string, ctx: Ctx): Interpretation {
  const t0 = norm(text).replace(/[!?]+$/, '');
  const scope = extractScope(t0);
  const fullCtx: Ctx = { ...ctx, names: extractNames(text) };
  const scopedText = t0.replace(/\s*(?:but\s+)?(?:don't|do not|without)\s+(?:change|changing|touch|touching|alter|altering)\s+.+$/, '').replace(/\s*(?:but\s+)?keep everything else.*$/, '');
  const { parts, correction } = clauses(scopedText);
  const intents: Intent[] = [];
  let caption: string | undefined;

  for (const part of parts) {
    const c = interpretPart(part, fullCtx, intents, text);
    if (c) caption = c;
  }

  // direction enumerations span clauses: "three directions, one X, one Y, one Z"
  const alt = intents.find((i) => i.type === 'alternate') as Extract<Intent, { type: 'alternate' }> | undefined;
  if (alt) {
    const named = [...t0.matchAll(/\b(?:one|a)\s+(?:that'?s\s+|is\s+)?([a-z][a-z-]*(?:\s[a-z-]+)?)/g)]
      .map((m) => m[1].trim())
      .filter((d) => d.length > 2 && !/^(version|direction|option|way|that|like|different|other)$/.test(d) && !/^(of|the|and)\b/.test(d));
    if (named.length) {
      alt.directions = named.slice(0, 4);
      alt.count = Math.max(alt.count, Math.min(named.length, 3));
      caption = `branched: ${named.join(' · ')}`;
    }
    // strip stray describe intents leaked by enumeration clauses ("one modern")
    for (const name of named) {
      for (const word of name.split(/\s+/)) {
        const idx = intents.findIndex((i) => i.type === 'describe' && i.descriptors.length === 1 && i.descriptors[0] === word);
        if (idx >= 0) intents.splice(idx, 1);
      }
    }
  }

  // surface clauses can trail the room ask in another clause
  // ("…, i want black floors and deep red walls") — the draft keeps
  // them exact rather than letting walls/floors become entities
  for (const i of intents) {
    if (i.type === 'imagine' && i.space) {
      const stated = surfacesFromText(t0);
      if (stated) i.space = { ...i.space, surfaces: { ...stated, ...i.space.surfaces } };
    }
  }

  // de-dupe identical intents
  const seen = new Set<string>();
  const unique = intents.filter((i) => {
    const k = JSON.stringify(i);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  // bare noun-phrase opening — "a city in 2100" IS the idea.
  // Fires only when nothing substantive was understood and there's
  // no subject yet: modifier intents (location, time, style) still
  // apply to the thing being named.
  const MODIFIER = new Set(['set-location', 'set-time', 'set-weather', 'set-era', 'set-lighting', 'describe', 'set-atmosphere', 'add-object']);
  if (!ctx.hasSubject && !unique.some((i) => i.type === 'imagine') && unique.every((i) => MODIFIER.has(i.type))) {
    const bs = bareSubject(t0);
    if (bs) {
      unique.unshift({ type: 'imagine', subject: bs.subject, kind: bs.kind });
      if (bs.era) unique.push({ type: 'set-era', era: bs.era });
      caption ??= bs.subject;
    }
  }

  // an object-kind subject must materialize at least one entity —
  // "a mechanical wristwatch" produced an empty scene because the
  // head noun wasn't in OBJECT_WORDS. Fall back to the subject's own
  // head noun so the semantic catalog (watch/bottle/chair…) always
  // gets an object to build from. A construct domain (rocket, chair,
  // tower…) builds the real assembly downstream — no filler entity.
  const claimed = domainFor(t0);
  const garmentInBatch = unique.some((i) => i.type === 'garment');
  for (const i of unique) {
    if (i.type !== 'imagine' || i.kind !== 'object' || claimed || garmentInBatch) continue;
    const head = i.subject.replace(/^(?:a|an|the|my|our|some)\s+/i, '').trim().split(/\s+/).pop()?.replace(/[^a-z0-9-]/gi, '').toLowerCase();
    if (!head) continue;
    const covered = unique.some((o) => o.type === 'add-object' && (i.subject.toLowerCase().includes(o.object.name) || o.object.name.includes(head)));
    if (!covered) unique.push({ type: 'add-object', object: { kind: 'object', name: head, descriptors: i.subject.split(/\s+/).filter((w) => /wooden|marble|brass|leather|glass|steel|metal|ceramic|gold|silver|black|white|red|blue|green|round|square|minimal|antique|modern/.test(w)) } });
  }

  return { intents: unique, caption, correction, scope };
}
