// IDEA INTERPRETER — phrase → typed edits + readback + confidence.
// Rule-primary (spec: model proposes, deterministic code validates —
// rules are the deterministic layer; LLM adapter can slot in later).
// Contract: returns { edits, readback, confidence } — never writes state.
// Validation lives in apply.ts.

import type { Edit, IdeaState, MaterialId, Finish, SurfaceId, BackdropId, LightingId } from './types.ts';
import { MATERIALS, MATERIAL_IDS } from './types.ts';
import { TEMPLATES, ACCENTS, resolveTarget, scaleParamFor } from './templates.ts';
import type { TemplateDef } from './templates.ts';
import { referencesOf } from '../core/references.ts';

export const INTERPRETER_VERSION = 'idea-rules-v1';

export interface Interpreted {
  edits: Edit[];
  readback: string;
  confidence: number;
  unsupported?: { requested: string; nearest: string };
  alternate?: string;
}

// ── lexicons ─────────────────────────────────────────────────
const MATERIAL_WORDS: [RegExp, MaterialId][] = [
  [/\bbrushed steel|stainless steel|steel\b/, 'brushed_steel'],
  [/\bpolished chrome|chrome\b/, 'polished_chrome'],
  [/\bcopper\b/, 'copper'],
  [/\bbrass\b/, 'brass'],
  [/\bwalnut\b/, 'walnut'],
  [/\boak\b|wooden|wood\b/, 'oak'],
  [/\bclear glass\b/, 'clear_glass'],
  [/\bfrosted glass|frosted\b/, 'frosted_glass'],
  [/\bglass\b/, 'clear_glass'],
  [/\bceramic\b/, 'ceramic'],
  [/\brubber\b/, 'rubber'],
  [/\blinen\b/, 'linen'],
  [/\bleather(-wrapped)?\b/, 'leather'],
  [/\baluminum\b|\baluminium\b/, 'aluminum'],
  [/\bcarbon[- ]?fiber\b|\bcarbon\b/, 'carbon_fiber'],
  [/\bplastic\b/, 'plastic'],
];
const FINISH_WORDS: [RegExp, Finish][] = [
  [/\bmatte\b/, 'matte'], [/\bgloss(y|ier)?\b/, 'gloss'],
  [/\bsatin\b/, 'satin'], [/\bbrushed\b/, 'brushed'],
];
const COLOR_WORDS: [RegExp, string][] = [
  [/\bmatte red|red\b/, 'red'], [/\bblue\b/, 'blue'], [/\bwhite\b/, 'white'],
  [/\bblack\b/, 'black'], [/\bcream\b/, 'cream'], [/\bgrey|gray\b/, 'grey'],
  [/\bpastel green|green\b/, 'pastel green'], [/\bpastel yellow|yellow\b/, 'pastel yellow'],
];
const SURFACE_WORDS: [RegExp, SurfaceId][] = [
  [/\bmarble\b/, 'marble'], [/\bwalnut\b/, 'walnut'], [/\boak\b/, 'oak'],
  [/\bconcrete\b/, 'concrete'], [/\blinen\b|tablecloth/, 'linen_tablecloth'],
  [/\bwhite studio|studio surface|studio\b/, 'white_studio'],
];
const BACKDROP_WORDS: [RegExp, BackdropId][] = [
  [/\bsunlit kitchen\b/, 'sunlit_kitchen'], [/\bmodern kitchen|bright.*kitchen\b/, 'modern_kitchen'],
  [/\bcafe|café\b/, 'cafe'], [/\bkitchen\b/, 'modern_kitchen'], [/\bstudio\b/, 'studio'],
  [/\bgarage\b/, 'garage'], [/\bworkshop\b|\btool ?shed\b/, 'workshop'],
  [/\boutside\b|\boutdoors?\b|\bgarden\b|\bdriveway\b|\bbackyard\b|\bpark\b/, 'outdoor'],
];
const LIGHT_WORDS: [RegExp, LightingId][] = [
  [/\bsoft morning|morning light\b/, 'soft_morning'], [/\bgolden hour\b/, 'golden_hour'],
  [/\bbright|daylight|sunlit|sunny\b/, 'bright_daylight'], [/\bstudio\b/, 'studio'],
];
const DIM_WORDS: [RegExp, { param: string; dir: 'up' | 'down' }][] = [
  [/\bnarrower|thinner|slimmer\b/, { param: 'width_mm', dir: 'down' }],
  [/\bwider|broader|fatter\b/, { param: 'width_mm', dir: 'up' }],
  // 'longer' routes to the template's length axis — wheelbase on the
  // motorcycle, width on the appliances (their longest edge is W)
  [/\blonger|lengthier\b/, { param: 'length', dir: 'up' }],
  [/\bstubbier|more compact lengthwise\b/, { param: 'length', dir: 'down' }],
  [/\btaller|higher\b/, { param: 'height_mm', dir: 'up' }],
  [/\bshorter|lower|squat(ter)?\b/, { param: 'height_mm', dir: 'down' }],
  [/\bdeep(er)?\b/, { param: 'depth_mm', dir: 'up' }],
  [/\bshallower\b/, { param: 'depth_mm', dir: 'down' }],
  [/\bbigger|larger\b/, { param: 'width_mm', dir: 'up' }],
  [/\bsmaller|compact\b/, { param: 'width_mm', dir: 'down' }],
];

/** the param a "longer" targets — the template's length axis */
const lengthParam = (tmpl: TemplateDef): string =>
  tmpl.params.some((p) => p.id === 'wheelbase_mm') ? 'wheelbase_mm' : 'width_mm';

/** param names a clause can address directly — "a bit longer wheelbase",
    "bigger wheels". Only consulted when the clause also carries a
    dimension word, so "make the seat leather" stays a material edit. */
const PARAM_ALIASES: Record<string, RegExp[]> = {
  wheelbase_mm: [/\bwheelbase\b/, /\bwheel ?base\b/],
  wheel_diameter_mm: [/\bwheel (?:diameter|size)\b/, /\bdiameter\b/, /\b(?:front |rear )?wheels?\b/, /\brim size\b/],
  seat_height_mm: [/\bseat height\b/, /\bseat\b/, /\bsaddle\b/],
  height_mm: [/\bheight\b/],
  width_mm: [/\bwidth\b/],
  depth_mm: [/\bdepth\b/, /\blength\b/],
};
export function paramTargetIn(t: string, tmpl: TemplateDef): string | null {
  for (const p of tmpl.params) {
    const name = p.id.replace(/_mm$/, '').replace(/_/g, '[ _]?');
    if (new RegExp(`\\b${name}\\b`).test(t)) return p.id;
    for (const re of PARAM_ALIASES[p.id] ?? []) if (re.test(t)) return p.id;
  }
  return null;
}
const CAMERA_WORDS: [RegExp, IdeaState['camera']][] = [
  [/\bback\b/, 'back'], [/\babove|top|overhead|bird'?s eye\b/, 'top'],
  [/\bside\b/, 'side'], [/\bthree[- ]quarter|three_quarter\b/, 'three_quarter'],
  [/\bfront\b/, 'front'],
];

const AMOUNT = (t: string): 'bit' | 'much' | 'default' =>
  /\bmuch|way|a lot|really|very\b/.test(t) ? 'much' : /\ba bit|a little|slightly|somewhat\b/.test(t) ? 'bit' : 'default';

/** design-language vocabulary — "make it more minimal" is a typed op,
    not a material guess. Canonical word on the right. */
const STYLE_CANON: Record<string, string> = {
  minimal: 'minimal', minimalist: 'minimal', retro: 'retro', brutalist: 'brutalist',
  industrial: 'industrial', scandinavian: 'scandinavian', bauhaus: 'bauhaus',
  'art deco': 'art deco', deco: 'art deco', 'mid-century': 'mid-century', midcentury: 'mid-century',
  victorian: 'victorian', organic: 'organic', futuristic: 'futuristic', maximalist: 'maximalist',
  ornate: 'ornate', playful: 'playful', luxe: 'luxe', luxurious: 'luxe', sleek: 'sleek',
  utilitarian: 'utilitarian', cozy: 'cozy', japandi: 'japandi', 'wabi sabi': 'wabi sabi',
  'wabi-sabi': 'wabi sabi',
};
/** a stated language shift lands as a visible surface shift too —
    deterministic, small: the hero part's finish follows the word */
const STYLE_FINISH: Record<string, Finish> = {
  minimal: 'matte', brutalist: 'matte', industrial: 'brushed', utilitarian: 'brushed',
  luxe: 'gloss', sleek: 'gloss', retro: 'gloss',
};

/** the material an avoid-reference swaps in — the next library
    material, cycling past anything else avoided */
export function nextMaterial(current: MaterialId, avoid: Set<MaterialId>): MaterialId {
  const i = MATERIAL_IDS.indexOf(current);
  for (let k = 1; k <= MATERIAL_IDS.length; k++) {
    const cand = MATERIAL_IDS[(i + k) % MATERIAL_IDS.length];
    if (cand !== current && !avoid.has(cand)) return cand;
  }
  return current;
}

/** part-name candidates mentioned in `t`, longest match first */
function targetIn(t: string, idea: IdeaState): { name: string; ids: string[] } | null {
  const tmpl = TEMPLATES[idea.template];
  const names = [...tmpl.parts.map((p) => p.id), ...Object.keys(tmpl.groups)]
    .flatMap((n) => [n, n.replace(/_/g, ' ')]);
  names.sort((a, b) => b.length - a.length);
  for (const n of names) {
    if (new RegExp(`\\b${n}\\b`).test(t)) {
      const ids = resolveTarget(tmpl, n.replace(/\s/g, '_'));
      if (ids) return { name: n, ids };
    }
  }
  return null;
}

function materialOf(t: string): { material?: MaterialId; finish?: Finish; color?: string } {
  const out: { material?: MaterialId; finish?: Finish; color?: string } = {};
  for (const [re, m] of MATERIAL_WORDS) if (re.test(t)) { out.material = m; break; }
  for (const [re, f] of FINISH_WORDS) if (re.test(t)) { out.finish = f; break; }
  for (const [re, c] of COLOR_WORDS) if (re.test(t)) { out.color = c; break; }
  return out;
}

/** material/finish/color a free-text phrase resolves to — exported for
    the photo→twin mapper (vision output words → library MaterialId) */
export function materialFor(text: string): { material?: MaterialId; finish?: Finish; color?: string } {
  return materialOf(' ' + text.toLowerCase() + ' ');
}

/** typed setting edits a place phrase produces — "a garage" → backdrop,
    "a marble counter" → surface, "golden hour" → lighting. Shared by the
    edit interpreter and the "build X in Y" placement path. */
export function settingEditsFor(place: string): Edit[] {
  const t = ' ' + place.toLowerCase() + ' ';
  const edits: Edit[] = [];
  const onM = t.match(/\bon (?:a|an|the)?\s*(.+?)\s*(?:counter|table|surface|slab|tablecloth|desk)\b/);
  if (onM) for (const [re, s] of SURFACE_WORDS) if (re.test(onM[1])) { edits.push({ type: 'set_setting', field: 'surface', value: s }); break; }
  for (const [re, s] of SURFACE_WORDS)
    if (!edits.length && /\bcounter|table|surface|slab|tablecloth|desk\b/.test(t) && re.test(t)) { edits.push({ type: 'set_setting', field: 'surface', value: s }); break; }
  for (const [re, b] of BACKDROP_WORDS) if (re.test(t)) { edits.push({ type: 'set_setting', field: 'backdrop', value: b }); break; }
  if (/\bin (?:a|an|the)\s|\bwith\b|\bunder\b|\bat\b/.test(t) || LIGHT_WORDS.some(([re]) => re.test(t)))
    for (const [re, l] of LIGHT_WORDS) if (re.test(t)) { edits.push({ type: 'set_setting', field: 'lighting', value: l }); break; }
  return edits;
}

/** "build X in Y" — splits a placement utterance into the thing being
    placed and the setting it lands in. Verb forms ("put my kettle in a
    garage") and bare forms ("kettle in a sunlit kitchen") both match;
    returns null when there's no `in/on` split. */
export function placementIn(text: string): { thing: string; place: string; verb: boolean } | null {
  const s = text.trim();
  const v = s.match(/^(?:build|rebuild|put|place|set|sit|stand|move|show|see|render)\s+(?:me\s+|my\s+|the\s+|a\s+|an\s+|our\s+|that\s+|this\s+)*(.+?)\s+(in|on)\s+(?:a\s+|an\s+|the\s+|my\s+|our\s+)*(.+)$/i);
  if (v) return { thing: v[1].trim(), place: `${v[2] === 'on' ? 'on ' : ''}${v[3].trim()}`, verb: true };
  const b = s.match(/^(?:my\s+|the\s+|a\s+|an\s+|our\s+)*(.+?)\s+(in|on)\s+(?:a\s+|an\s+|the\s+|my\s+|our\s+)*(.+)$/i);
  if (b) return { thing: b[1].trim(), place: `${b[2] === 'on' ? 'on ' : ''}${b[3].trim()}`, verb: false };
  return null;
}

// ── the interpreter ──────────────────────────────────────────
export function interpretEdit(text: string, idea: IdeaState): Interpreted {
  const t = ' ' + text.toLowerCase().trim() + ' ';
  const tmpl = TEMPLATES[idea.template];
  const edits: Edit[] = [];
  const reads: string[] = [];

  // revert — before anything else mutates
  if (/\bundo\b/.test(t)) { edits.push({ type: 'revert', to: 'before' }); reads.push('back one step'); }
  else if (/\bgo back to\b|return to\b/.test(t)) {
    const m = materialOf(t);
    edits.push({ type: 'revert', to: (m.finish ?? m.material ?? m.color ?? 'before') as string });
    reads.push('back to the earlier revision');
  }

  if (edits.length) return { edits, readback: reads.join('; '), confidence: 0.85 };

  // lock / unlock
  const lockM = t.match(/\b(?:keep|pin|hold|lock)\s+(?:the\s+)?(.+?)\s+(?:as it is|as-is|like that|unchanged)\b/)
    ?? t.match(/\bkeep\s+(.+?)\s+(?:like (?:this|that)|the same)\b/)
    ?? t.match(/^\s*keep\s+(?:the\s+)?(.+?)\s*$/);
  if (lockM) {
    const tgt = targetIn(lockM[1], idea);
    const field = /\bcolor|colour\b/.test(lockM[1]) ? '.color' : '';
    const id = tgt ? tgt.ids[0] : 'body';
    edits.push({ type: 'lock', target: `part:${id}${field}` });
    reads.push(`locked ${tgt?.name ?? 'the body'}${field ? ' color' : ''}`);
    return { edits, readback: reads.join('; '), confidence: tgt ? 0.9 : 0.6 };
  }

  // style op — "make it (more|less) minimal/brutalist/retro…" records a
  // design-language word on the idea; a mapped hero finish lands with it
  const styleM = t.match(/\bmake (?:it|the \w+(?:\s+\w+)?) (?:more\s+|a bit more\s+|somewhat\s+|feel\s+)?([a-z][\w-]*(?:\s+[a-z][\w-]*)?)\b/)
    ?? t.match(/\b(?:more|less)\s+([a-z][\w-]*(?:\s+[a-z][\w-]*)?)\b/);
  if (styleM) {
    const canon = STYLE_CANON[styleM[1]] ?? STYLE_CANON[styleM[1].replace(/\s+/g, '-')] ?? STYLE_CANON[styleM[1].replace(/-/g, ' ')];
    if (canon) {
      const on = !/\bless\b|\bnot\b/.test(t);
      edits.push({ type: 'set_style', word: canon, on });
      reads.push(`design language ${on ? '+' : '−'}${canon}`);
      const fin = on && STYLE_FINISH[canon];
      if (fin) { edits.push({ type: 'set_material', target: `part:${tmpl.parts[0].id}`, finish: fin }); reads.push(`${tmpl.parts[0].id.replace(/_/g, ' ')}: ${fin}`); }
    }
  }

  // fork — four readings by default; a stated count wins
  if (/\b(?:(?:four|three|two)\s+)?directions\b|\b(?:four|three|two)\s+(?:options|versions)\b|\bgive me\s+.*(?:directions|options|versions)\b|\banother (?:version|option|direction|take|reading)\b/.test(t)) {
    edits.push({ type: 'fork_directions' });
    reads.push('directions');
  }

  // camera
  if (/\bshow|view|from|angle\b/.test(t) || CAMERA_WORDS.some(([re]) => re.test(t))) {
    for (const [re, cam] of CAMERA_WORDS) if (re.test(t)) { edits.push({ type: 'set_camera', preset: cam }); reads.push(`${cam} view`); break; }
  }

  // setting — surface ("on a marble counter") / backdrop / lighting
  const onM = t.match(/\bon (?:a|an|the)?\s*(.+?)\s*(?:counter|table|surface|slab|tablecloth|desk)\b/);
  if (onM) for (const [re, s] of SURFACE_WORDS) if (re.test(onM[1])) { edits.push({ type: 'set_setting', field: 'surface', value: s }); reads.push(`on ${s.replace(/_/g, ' ')}`); break; }
  if (/\bin (?:a|an|the)\s/.test(t)) {
    for (const [re, b] of BACKDROP_WORDS) if (re.test(t)) { edits.push({ type: 'set_setting', field: 'backdrop', value: b }); reads.push(`${b.replace(/_/g, ' ')} backdrop`); break; }
    if (/\bbright|sunlit|light\b/.test(t)) for (const [re, l] of LIGHT_WORDS) if (re.test(t)) { edits.push({ type: 'set_setting', field: 'lighting', value: l }); reads.push(`${l.replace(/_/g, ' ')} light`); break; }
  }
  if (/\b(?:in|with)\s+soft morning|golden hour|bright daylight|morning light\b/.test(t))
    for (const [re, l] of LIGHT_WORDS) if (re.test(t)) { edits.push({ type: 'set_setting', field: 'lighting', value: l }); reads.push(`${l.replace(/_/g, ' ')} light`); break; }

  // swap_part — "use round knobs", "use four slots", "gooseneck spout", "dough hook", "no hopper"
  const useM = t.match(/\buse\s+(?:a|an|the)?\s*(.+?)\s*$/) ?? t.match(/\bwith\s+(?:a|an)\s+(.+?)\s*(?:fitted)?\s*$/);
  if (useM) {
    const what = useM[1];
    for (const v of tmpl.variants) {
      for (const opt of v.options) {
        const words = opt === '4' ? 'four' : opt === '2' ? 'two' : opt.replace(/_/g, ' ');
        if (new RegExp(`\\b${words}\\s*${v.id.replace(/_/g, ' ')}?s?\\b|\\b${opt.replace(/_/g, ' ')}\\b`).test(what)) {
          edits.push({ type: 'swap_part', variant: v.id, value: opt });
          reads.push(`${v.id.replace(/_/g, ' ')} → ${words}`);
          break;
        }
      }
    }
  }
  if (/\bno hopper\b|without (?:a |the )?hopper\b/.test(t)) { edits.push({ type: 'swap_part', variant: 'hopper', value: 'none' }); reads.push('single-dose, no hopper'); }
  if (/\bno fenders?\b|fenderless\b|without (?:the |any )?fenders?\b/.test(t) && tmpl.variants.some((v) => v.id === 'fenders'))
    { edits.push({ type: 'swap_part', variant: 'fenders', value: 'none' }); reads.push('fenders → none'); }

  // "the size of a car" — far outside any template: max step, clamped in apply
  if (/\bsize of (?:a|an)\s+(car|house|building|truck|room)\b/.test(t))
    { edits.push({ type: 'scale_param', param: 'width_mm', dir: 'up', amount: 'max' }); reads.push('width up — clamped'); }
  // scale_param — a clause naming a param directly ("a bit longer
  // wheelbase", "bigger wheels") targets that param, not a generic axis
  else {
    const pHit = DIM_WORDS.some(([re]) => re.test(t)) ? paramTargetIn(t, tmpl) : null;
    if (pHit) {
      const dir = /\bshorter|smaller|lower|narrower|less|tighter|stubbier\b/.test(t) ? 'down' : 'up';
      edits.push({ type: 'scale_param', param: pHit, dir, amount: AMOUNT(t) });
      reads.push(`${pHit.replace(/_mm$/, '').replace(/_/g, ' ')} ${dir === 'up' ? 'up' : 'down'}`);
    } else for (const [re, d] of DIM_WORDS) {
      if (re.test(t)) {
        const param = d.param === 'length' ? lengthParam(tmpl) : d.param;
        edits.push({ type: 'scale_param', param, dir: d.dir, amount: AMOUNT(t) });
        reads.push(`${param.replace('_mm', '')} ${d.dir === 'up' ? 'up' : 'down'}`);
        break;
      }
    }
  }

  // avoid references — "no chrome", "without plastic", "not brass".
  // Scoped when the clause names a part ("no plastic handle" → the
  // handle only); the avoided material swaps to the next library
  // material — an honest substitution, never a silent delete.
  const avoids = referencesOf(text).filter((r) => r.kind === 'avoid');
  const avoidTerms = new Set(avoids.flatMap((r) => r.text.toLowerCase().split(/\s+/)));
  const avoidMats = new Set(MATERIAL_WORDS
    .filter(([re]) => [...avoidTerms].some((w) => re.test(` ${w} `)))
    .map(([, m]) => m));
  if (avoidMats.size) {
    const scoped = new Set<string>();
    for (const w of avoidTerms) (resolveTarget(tmpl, w) ?? []).forEach((id) => scoped.add(id));
    for (const p of idea.parts) {
      if (!avoidMats.has(p.material) || (scoped.size && !scoped.has(p.id))) continue;
      const next = nextMaterial(p.material, avoidMats);
      edits.push({ type: 'set_material', target: `part:${p.id}`, material: next });
      reads.push(`${p.id.replace(/_/g, ' ')}: ${MATERIALS[p.material].label} → ${MATERIALS[next].label}`);
    }
  }

  // set_material / finish / color on a part (or body by default)
  const tgt = targetIn(t, idea);
  const mat = materialOf(t);
  if (mat.material && avoidMats.has(mat.material)) delete mat.material;   // "no chrome" must not apply chrome
  const wantsMaterialEdit = (mat.material || mat.finish || mat.color)
    && (tgt || /\bmake (it|the body)|body|give it\b/.test(t) || (mat.color && !/\bcounter|table|surface\b/.test(t)));
  if (wantsMaterialEdit && !edits.some((e) => e.type === 'swap_part')) {
    const isGroup = tgt && TEMPLATES[idea.template].groups[tgt.name.replace(/\s/g, '_')];
    const fallback = TEMPLATES[idea.template].groups.body ? 'group:body' : `part:${TEMPLATES[idea.template].parts[0].id}`;
    const ids = isGroup ? [`group:${tgt.name.replace(/\s/g, '_')}`] : tgt ? tgt.ids.map((i) => `part:${i}`) : [fallback];
    for (const id of ids) {
      edits.push({ type: 'set_material', target: id, material: mat.material, finish: mat.finish, color: mat.color });
      reads.push(`${tgt?.name ?? 'body'}: ${[mat.material?.replace(/_/g, ' '), mat.finish, mat.color].filter(Boolean).join(' ')}`);
    }
  }

  // unsupported detection — "add a <foreign noun>", out-of-library material
  const addM = t.match(/\badd (?:a|an)\s+(.+?)\s*$/) ?? t.match(/\bbuilt-in\s+(.+)/);
  let unsupported: Interpreted['unsupported'];
  if (addM && !edits.length) unsupported = { requested: addM[1].trim(), nearest: 'swap_part on a declared variant' };

  // replace / swap — "replace the knob with a square knob" routes to
  // swap_part when the target is a declared variant family; anything
  // else is honest unsupported + nearest, never a silent rewrite
  const repM = t.match(/\b(?:replace|swap)\s+(?:the\s+)?(.+?)\s+(?:with|for)\s+(?:a|an|the)?\s*(.+?)\s*$/);
  if (repM) {
    const want = repM[2];
    let hit = false;
    for (const v of tmpl.variants) {
      if (!new RegExp(`\\b${v.id.replace(/_/g, ' ')}s?\\b`).test(repM[1])) continue;
      for (const opt of v.options) {
        const words = opt === '4' ? 'four' : opt === '2' ? 'two' : opt.replace(/_/g, ' ');
        if (new RegExp(`\\b${words}\\b`).test(want)) {
          if (!edits.some((e) => e.type === 'swap_part' && e.variant === v.id && e.value === opt)) {
            edits.push({ type: 'swap_part', variant: v.id, value: opt });
            reads.push(`${v.id.replace(/_/g, ' ')} → ${words}`);
          }
          hit = true; break;
        }
      }
      if (hit) break;
    }
    if (!hit) unsupported = { requested: `replace ${repM[1].trim()} with ${want.trim()}`, nearest: 'swap_part on a declared variant' };
  }
  const outMat = t.match(/\b(?:make it|made|out) of\s+(\w+)/);
  if (outMat && !MATERIAL_WORDS.some(([re]) => re.test(outMat[1])))
    unsupported = { requested: `${outMat[1]} material`, nearest: 'frosted_glass' };


  // ambiguity never blocks: most likely reading applied, one alternative offered
  let alternate: string | undefined;
  if (wantsMaterialEdit && !tgt) alternate = `apply to every part of the ${tmpl.label}`;
  else if (/\b(bigger|larger|smaller)\b/.test(t)) alternate = /\bsmaller\b/.test(t) ? 'shorter instead' : 'taller instead';

  const confidence = edits.length ? (tgt || edits.every((e) => e.type !== 'set_material') ? 0.85 : 0.7) : 0.4;
  return { edits, readback: reads.join('; ') || 'no change', confidence: alternate ? Math.min(confidence, 0.6) : confidence, unsupported, alternate };
}

// ── creation-seeding vocabulary ──────────────────────────────
// Words a creation prompt uses that the edit grammar doesn't cover —
// run per clause by seedFromPrompt, never during conversational edits.

/** part aliases a creation clause might use for a declared part id */
const PART_ALIASES: Record<string, Record<string, string>> = {
  blender: { cup: 'jar', jug: 'jar' },
  kettle: { 'power light': 'indicator', light: 'indicator', 'water window': 'window' },
  coffee_grinder: { 'bean hopper': 'hopper' },
  espresso_machine: { 'steam arm': 'steam_wand', 'pressure dial': 'gauge' },
  motorcycle: {
    'front wheel': 'front_wheel', 'rear wheel': 'rear_wheel', 'front forks': 'front_fork',
    forks: 'front_fork', handlebars: 'handlebar', bars: 'handlebar',
    saddle: 'seat', headlamp: 'headlight', engine: 'motor', battery: 'battery_pack',
    'battery pack': 'battery_pack', mudguards: 'fenders', 'rear swingarm': 'swingarm',
  },
};

/** swap `alias` words for their part ids so targetIn/material land */
export function aliasClause(template: string, clause: string): string {
  let c = ` ${clause.toLowerCase()} `;
  for (const [k, id] of Object.entries(PART_ALIASES[template] ?? {}))
    c = c.replace(new RegExp(`\\b${k}\\b`, 'g'), id.replace(/_/g, ' '));
  return c.trim();
}

const TEMPLATE_NOUN = /\b(?:machine|maker|kettle|toaster|blender|mixer|grinder|espresso|appliance|motorcycles?|motorbikes?|bikes?)\b/;

// creation-only words → declared variants (skipped when the template lacks them)
const CREATION_VARIANTS: [RegExp, string, string][] = [
  [/\b(?:single|one)[- ](?:group|head)\b/, 'groups', '1'],
  [/\b(?:two|2|double)[- ](?:group|head)\b/, 'groups', '2'],
  [/\b(?:four|4)[- ](?:slice|slot)s?\b/, 'slots', '4'],
  [/\b(?:two|2)[- ](?:slice|slot)s?\b/, 'slots', '2'],
  [/\bgooseneck\b/, 'spout', 'gooseneck'],
  [/\b(?:extra[- ]wide|wide) slots?\b|bagels?\b/, 'slot_width', 'wide'],
  [/\brounded edges?\b|rounded\b/, 'edges', 'rounded'],
  [/\bsquare edges?\b/, 'edges', 'square'],
  [/\bcontrols? (?:on the )?side\b/, 'controls', 'side'],
  [/\bcontrols? (?:on the )?front\b/, 'controls', 'front'],
  [/\bpersonal\b/, 'jar', 'personal'],
  [/\bsquare jar\b/, 'jar_shape', 'square'],
  [/\bround jar\b/, 'jar_shape', 'round'],
  [/\bbowl[- ]lift\b/, 'lift', 'bowl_lift'],
  [/\btilt[- ]head\b/, 'lift', 'tilt_head'],
  [/\bdough hook\b/, 'attachment', 'dough_hook'],
  [/\bwhisk\b/, 'attachment', 'whisk'],
  [/\bbeater\b/, 'attachment', 'beater'],
  [/\bsingle[- ]dose\b|\bno hopper\b|without (?:a |the )?hopper\b/, 'hopper', 'none'],
  [/\bportafilter holder\b/, 'output', 'portafilter_holder'],
  [/\bcatch cup\b/, 'output', 'catch_cup'],
  [/\btall\b/, 'shape', 'tall'],
  [/\b(?:round|squat)\b/, 'shape', 'round'],
  [/\bsquare knobs?\b/, 'knob', 'square'],
  // motorcycle — frame style, wheel style, seat length, fenders
  [/\btrellis\b/, 'frame', 'trellis'],
  [/\bspine (?:frame|chassis)\b|\bspine\b/, 'frame', 'spine'],
  [/\bminimal(?:ist)? frame\b/, 'frame', 'minimal'],
  [/\bspokes?\b|spoked\b/, 'wheels', 'spoked'],
  [/\bdisc wheels?\b/, 'wheels', 'disc'],
  [/\bsolo (?:seat|saddle)\b/, 'seat', 'solo'],
  [/\btwo[- ]?up\b/, 'seat', 'two_up'],
  [/\bno fenders?\b|fenderless\b|without (?:the |any )?fenders?\b/, 'fenders', 'none'],
];

const CREATION_PARAMS: [RegExp, string, 'up' | 'down'][] = [
  [/\b(?:wide|long|broad|large|big)\b/, 'width_mm', 'up'],
  [/\b(?:compact|small|slim|narrow)\b/, 'width_mm', 'down'],
  [/\btall\b/, 'height_mm', 'up'],
  [/\b(?:short|low|squat)\b/, 'height_mm', 'down'],
];

/** creation-word edits for one clause: variant swaps, "chrome accents",
    param nudges (gated on the clause naming the appliance so "a small
    power light" doesn't shrink the whole thing). */
export function creationEdits(clause: string, tmpl: TemplateDef, idea?: IdeaState): Edit[] {
  const t = ` ${clause.toLowerCase()} `;
  const out: Edit[] = [];
  // material-word clauses ("a copper kettle", "in polished chrome") carry no
  // color or make/body marker, so the edit grammar skips them — seed them here.
  if (idea) {
    const mat = materialOf(t);
    if (mat.material || mat.color || mat.finish) {
      const tg = targetIn(t, idea);
      const isGroup = tg && tmpl.groups[tg.name.replace(/\s/g, '_')];
      const fallback = tmpl.groups.body ? 'group:body' : `part:${tmpl.parts[0].id}`;
      const target = isGroup ? `group:${tg.name.replace(/\s/g, '_')}` : tg ? `part:${tg.ids[0]}` : fallback;
      out.push({ type: 'set_material', target, material: mat.material, finish: mat.finish, color: mat.color });
    }
    // design-language words in the brief ("a minimalist exterior",
    // "futuristic") seed the idea's stated style — they ride through to
    // world.style and the DNA's designLanguage
    for (const key of Object.keys(STYLE_CANON)) {
      const canon = STYLE_CANON[key];
      if (new RegExp(`\\b${key}\\b`).test(t) && !out.some((e) => e.type === 'set_style' && e.word === canon)) {
        out.push({ type: 'set_style', word: canon, on: true });
        const fin = STYLE_FINISH[canon];
        if (fin) out.push({ type: 'set_material', target: `part:${tmpl.parts[0].id}`, finish: fin });
      }
    }
    // a clause naming a part + a size word ("a big front wheel") nudges
    // the param that owns that part's size — the same mapping the drag
    // handle uses, so voice and hand agree
    const tg = targetIn(t, idea);
    if (tg && /\b(?:big|bigger|large|larger|wider|longer|taller|higher|smaller|lower|narrower)\b/.test(t)) {
      const param = scaleParamFor(tmpl.id, tg.ids[0]);
      const dir = /\bsmaller|lower|narrower|shorter\b/.test(t) ? 'down' : 'up';
      if (param) out.push({ type: 'scale_param', param, dir, amount: 'bit' });
    }
  }
  for (const [re, variant, value] of CREATION_VARIANTS)
    if (re.test(t) && tmpl.variants.some((v) => v.id === variant && v.options.includes(value)))
      out.push({ type: 'swap_part', variant, value });
  if (/\baccents?\b/.test(t)) {
    const mat = materialOf(t.replace(/\baccents?\b/, '')).material ?? (t.match(/\b(\w[\w-]*)\s+accents?\b/)?.[1] as MaterialId | undefined);
    if (mat && mat in MATERIALS) for (const id of ACCENTS[tmpl.id] ?? []) out.push({ type: 'set_material', target: `part:${id}`, material: mat });
  }
  if (TEMPLATE_NOUN.test(t))
    for (const [re, param, dir] of CREATION_PARAMS) {
      if (!re.test(t)) continue;
      if (param === 'height_mm' && tmpl.variants.some((v) => v.id === 'shape')) continue; // kettle 'tall' → shape variant
      // "a long motorcycle" lengthens the wheelbase, not the bar width
      const p = param === 'width_mm' && /\blong\b/.test(t) ? lengthParam(tmpl) : param;
      if (!tmpl.params.some((q) => q.id === p)) continue;
      out.push({ type: 'scale_param', param: p, dir, amount: 'default' });
    }
  return out;
}

const KNOWN_STOP = new Set(['the', 'a', 'an', 'and', 'with', 'that', 'its', 'it', 'for', 'out', 'of', 'off', 'on', 'in', 'at', 'very', 'really', 'showing', 'fitted', 'level', 'front', 'back', 'right', 'left', 'side', 'top', 'one', 'two', 'four', 'also', 'made', 'from']);

/** does a clause name something the template can represent? Used to
    decide whether a no-edit clause is unsupported or just description. */
export function clauseKnown(clause: string, tmpl: TemplateDef): boolean {
  const words = clause.toLowerCase().replace(/[^a-z-]+/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !KNOWN_STOP.has(w));
  const label = tmpl.label.split(/\s+/);
  const generic = new Set(['machine', 'appliance', 'maker', 'countertop', 'electric', 'style', 'commercial', 'minimal', 'retro', 'power',
    'motorcycle', 'bike', 'vehicle', 'futuristic', 'minimalist', 'exposed', 'mechanical', 'components', 'exterior', 'components']);
  for (const w of words) {
    if (label.includes(w) || generic.has(w)) return true;
    if (resolveTarget(tmpl, w.replace(/\s/g, '_'))) return true;
    const u = w.replace(/[\s-]/g, '_');
    if (tmpl.variants.some((v) => v.options.includes(u))) return true;
  }
  return false;
}
