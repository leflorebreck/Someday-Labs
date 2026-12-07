// IDEA INTERPRETER — phrase → typed edits + readback + confidence.
// Rule-primary (spec: model proposes, deterministic code validates —
// rules are the deterministic layer; LLM adapter can slot in later).
// Contract: returns { edits, readback, confidence } — never writes state.
// Validation lives in apply.ts.

import type { Edit, IdeaState, MaterialId, Finish, SurfaceId, BackdropId, LightingId } from './types.ts';
import { TEMPLATES, resolveTarget } from './templates.ts';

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
];
const LIGHT_WORDS: [RegExp, LightingId][] = [
  [/\bsoft morning|morning light\b/, 'soft_morning'], [/\bgolden hour\b/, 'golden_hour'],
  [/\bbright|daylight|sunlit|sunny\b/, 'bright_daylight'], [/\bstudio\b/, 'studio'],
];
const DIM_WORDS: [RegExp, { param: string; dir: 'up' | 'down' }][] = [
  [/\bnarrower|thinner|slimmer\b/, { param: 'width_mm', dir: 'down' }],
  [/\bwider|broader|fatter|longer\b/, { param: 'width_mm', dir: 'up' }],
  [/\btaller|higher\b/, { param: 'height_mm', dir: 'up' }],
  [/\bshorter|lower|squat(ter)?\b/, { param: 'height_mm', dir: 'down' }],
  [/\bdeep(er)?\b/, { param: 'depth_mm', dir: 'up' }],
  [/\bshallower\b/, { param: 'depth_mm', dir: 'down' }],
  [/\bbigger|larger\b/, { param: 'width_mm', dir: 'up' }],
  [/\bsmaller|compact\b/, { param: 'width_mm', dir: 'down' }],
];
const CAMERA_WORDS: [RegExp, IdeaState['camera']][] = [
  [/\bback\b/, 'back'], [/\babove|top|overhead|bird'?s eye\b/, 'top'],
  [/\bside\b/, 'side'], [/\bthree[- ]quarter|three_quarter\b/, 'three_quarter'],
  [/\bfront\b/, 'front'],
];

const AMOUNT = (t: string): 'bit' | 'much' | 'default' =>
  /\bmuch|way|a lot|really|very\b/.test(t) ? 'much' : /\ba bit|a little|slightly|somewhat\b/.test(t) ? 'bit' : 'default';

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

  // fork
  if (/\bthree directions|three options|three versions|give me .*directions\b/.test(t)) {
    edits.push({ type: 'fork_directions' });
    reads.push('three directions');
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

  // "the size of a car" — far outside any template: max step, clamped in apply
  if (/\bsize of (?:a|an)\s+(car|house|building|truck|room)\b/.test(t))
    { edits.push({ type: 'scale_param', param: 'width_mm', dir: 'up', amount: 'max' }); reads.push('width up — clamped'); }
  // scale_param
  else for (const [re, d] of DIM_WORDS) {
    if (re.test(t)) { edits.push({ type: 'scale_param', param: d.param, dir: d.dir, amount: AMOUNT(t) }); reads.push(`${d.param.replace('_mm', '')} ${d.dir === 'up' ? 'up' : 'down'}`); break; }
  }

  // set_material / finish / color on a part (or body by default)
  const tgt = targetIn(t, idea);
  const mat = materialOf(t);
  const wantsMaterialEdit = (mat.material || mat.finish || mat.color)
    && (tgt || /\bmake (it|the body)|body|give it\b/.test(t) || (mat.color && !/\bcounter|table|surface\b/.test(t)));
  if (wantsMaterialEdit && !edits.some((e) => e.type === 'swap_part')) {
    const isGroup = tgt && TEMPLATES[idea.template].groups[tgt.name.replace(/\s/g, '_')];
    const ids = isGroup ? [tgt.name.replace(/\s/g, '_')] : tgt ? tgt.ids : [TEMPLATES[idea.template].parts[0].id];
    for (const id of ids) {
      edits.push({ type: 'set_material', target: `${isGroup ? 'group' : 'part'}:${id}`, material: mat.material, finish: mat.finish, color: mat.color });
      reads.push(`${tgt?.name ?? 'body'}: ${[mat.material?.replace(/_/g, ' '), mat.finish, mat.color].filter(Boolean).join(' ')}`);
    }
  }

  // unsupported detection — "add a <foreign noun>", out-of-library material
  const addM = t.match(/\badd (?:a|an)\s+(.+?)\s*$/) ?? t.match(/\bbuilt-in\s+(.+)/);
  let unsupported: Interpreted['unsupported'];
  if (addM && !edits.length) unsupported = { requested: addM[1].trim(), nearest: 'swap_part on a declared variant' };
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
