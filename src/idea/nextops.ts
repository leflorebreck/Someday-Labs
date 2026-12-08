// ─────────────────────────────────────────────────────────────
// NEXT OPS + ASSUMED DEFAULTS — Object Slice lane.
// nextOpsForIdea reads the idea state and proposes utterances the
// idea interpreter provably honors (variants it hasn't tried, a
// different material, a param nudge, a new setting, a new angle) —
// the system keeps proposing next steps.
// assumedForIdea lists the seeded defaults the build assumed —
// they are real defaults, visible, changeable by speaking.
// Pure, deterministic — no model, no DOM.
// ─────────────────────────────────────────────────────────────

import type { IdeaState, MaterialId } from './types.ts';
import { MATERIALS } from './types.ts';
import { TEMPLATES, newIdea } from './templates.ts';

/** option value → spoken word ("4" → "four", "bowl_lift" → "bowl lift") */
const optionWords = (opt: string) =>
  opt === '4' ? 'four' : opt === '2' ? 'two' : opt === '1' ? 'single' : opt.replace(/_/g, ' ');

/** a stated material alternative — curated order, not the avoided list */
const MATERIAL_ALTS: MaterialId[] = ['walnut', 'copper', 'brass', 'brushed_steel', 'ceramic'];
const materialAlt = (cur: MaterialId): MaterialId => MATERIAL_ALTS.find((m) => m !== cur) ?? 'oak';

/** 3–5 utterances this idea would actually answer, stable order:
    material → variant → size → setting → camera. */
export function nextOpsForIdea(state: IdeaState): string[] {
  const t = TEMPLATES[state.template];
  const defs = newIdea(state.template, 'x', 'main');
  const ops: string[] = [];

  // an untouched part in a different material — hero first, else the
  // first part still at its template material
  const untouched = state.parts.filter((p) => p.material === t.parts.find((x) => x.id === p.id)?.material);
  const pick = state.parts[0].material === t.parts[0].material ? state.parts[0] : untouched.find((p) => p.id !== state.parts[0].id) ?? state.parts[0];
  if (pick) ops.push(`make the ${pick.id.replace(/_/g, ' ')} ${MATERIALS[materialAlt(pick.material)].label}`);

  // an untried variant option
  for (const v of t.variants) {
    if (state.variants[v.id] === defs.variants[v.id]) {
      const alt = v.options.find((o) => o !== state.variants[v.id])!;
      ops.push(`use ${/^\d|^single$/.test(alt) ? '' : 'a '}${optionWords(alt)} ${v.id.replace(/_/g, ' ')}`);
      break;
    }
  }

  // a param still at its initial value
  const fresh = t.params.find((p) => state.params[p.id] === p.initial);
  if (fresh) ops.push({ width_mm: 'a bit wider', height_mm: 'a bit taller', depth_mm: 'deeper' }[fresh.id] ?? `a bit more ${fresh.id.replace('_mm', '')}`);

  // setting, then camera
  if (state.setting.surface === defs.setting.surface) ops.push('put it on a walnut counter');
  else if (state.setting.backdrop === defs.setting.backdrop) ops.push('in a sunlit kitchen');
  else ops.push('in a studio');
  ops.push(state.camera === 'three_quarter' ? 'show the back' : 'three-quarter view');

  return ops.slice(0, 5);
}

/** the seeded defaults the build assumed — visible, changeable.
    `unsupported` lists creation clauses the template couldn't
    represent, with the nearest supported form. */
export function assumedForIdea(state: IdeaState, unsupported: { requested: string; nearest: string }[] = []): string[] {
  const hero = state.parts[0];
  const out = [
    `width ${state.params.width_mm} mm`,
    `height ${state.params.height_mm} mm`,
    `depth ${state.params.depth_mm} mm`,
    `${MATERIALS[hero.material].label} ${hero.role.replace(/_/g, ' ')}`,
    `${state.setting.surface.replace(/_/g, ' ')} counter`,
    `${state.setting.backdrop.replace(/_/g, ' ')} backdrop`,
    `${state.setting.lighting.replace(/_/g, ' ')} light`,
  ];
  for (const u of unsupported.slice(0, 2)) out.push(`not supported: ${u.requested} → ${u.nearest}`);
  return out.slice(0, 7);
}
