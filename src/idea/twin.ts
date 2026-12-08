// PHOTO → TWIN — map a validated vision extraction onto an idea
// template. The model proposes (object, dims, materials); every write
// goes through applyEdit so only template-honest values land —
// rejected extractions surface in `notes`, never faked.
//
// Unknown objects return { open: true } — the caller routes to the
// open-build ladder (catalog / MeshProvider) or refuses honestly.

import type { Edit, IdeaState, TemplateId } from './types.ts';
import { TEMPLATES, TEMPLATE_IDS, newIdea, resolveTarget, templateFor } from './templates.ts';
import { applyEdit } from './apply.ts';
import { materialFor } from './interpret.ts';
import type { TwinExtraction } from './twinSchema.ts';

export interface TwinSeed {
  state: IdeaState;
  applied: string[];   // what landed ("width 210 → 240 mm")
  notes: string[];     // what couldn't land ("sightglass is not a kettle part")
}

export type TwinMap = TwinSeed | { open: true; object: string; confidence: number };

const MM = (v?: number) => (v && Number.isFinite(v) && v > 0 ? Math.round(v) : undefined);

/** extraction → seeded IdeaState. `photo` marks whether real image
    bytes produced this extraction — the accuracy label reads it:
    measured only when a real reference existed AND the silhouette
    gate passed; grounded otherwise. */
export function ideaFromExtraction(ex: TwinExtraction, ideaId: string, opts: { photo?: boolean } = {}): TwinMap {
  const tpl: TemplateId | null =
    (ex.template && TEMPLATE_IDS.includes(ex.template as TemplateId) ? ex.template as TemplateId : null)
    ?? templateFor(ex.object)
    ?? templateFor(`a ${ex.object}`);
  if (!tpl) return { open: true, object: ex.object, confidence: ex.confidence };

  const t = TEMPLATES[tpl];
  const applied: string[] = [];
  const notes: string[] = [];
  let s = newIdea(tpl, ideaId, 'main');
  const run = (e: Edit) => {
    const r = applyEdit(s, e);
    if (r.state) { s = r.state; applied.push(r.outcome.readback); }
    else notes.push(r.outcome.rejected ?? r.outcome.readback);
  };

  // dimensions — absolute mm only; clamps inside applyEdit keep the
  // twin inside maker bounds. Proportions alone never invent mm.
  const d = ex.dims_mm ?? {};
  const map: [keyof typeof d, string][] = [['width', 'width_mm'], ['height', 'height_mm'], ['depth', 'depth_mm']];
  for (const [k, param] of map) {
    const v = MM(d[k]);
    if (v && t.params.some((p) => p.id === param) && v !== s.params[param]) run({ type: 'set_param', param, value: v });
  }
  if (!ex.dims_mm && ex.proportions) notes.push('no absolute scale in the photo — kept template default dimensions');

  // materials — resolve each reported part name to declared part ids;
  // a part the template doesn't know is a note, never a new part
  for (const m of ex.materials ?? []) {
    const ids = resolveTarget(t, m.part) ?? resolveTarget(t, m.part.replace(/[\s-]+/g, '_'));
    const mat = materialFor(`${m.material ?? ''} ${m.color ?? ''}`);
    if (!ids) { notes.push(`${m.part}: not a ${t.label} part — skipped`); continue; }
    if (!mat.material && !mat.finish && !mat.color) { notes.push(`${m.part}: "${m.material ?? ''}" not in the material library — skipped`); continue; }
    for (const id of ids) run({ type: 'set_material', target: `part:${id}`, material: mat.material, finish: mat.finish, color: mat.color });
  }

  // component names the template knows but the extraction marked
  // absent ("no fenders", "no hopper") → variant swap where declared
  const missing = (ex.components ?? [])
    .filter((c) => c.startsWith('no ') || c.startsWith('without'))
    .map((c) => c.replace(/^(?:no|without)\s+(?:a\s+|the\s+)?/, ''));
  for (const c of missing) {
    for (const v of t.variants) {
      if (!v.options.includes('none')) continue;
      if (c.includes(v.id) || v.id.includes(c.split(' ')[0])) { run({ type: 'swap_part', variant: v.id, value: 'none' }); break; }
    }
  }

  s.twin = { source: 'extraction', photo: opts.photo === true, extracted: ex.object };
  if (ex.confidence < 0.4) notes.push(`low identification confidence (${ex.confidence})${ex.reason ? ` — ${ex.reason}` : ''}`);
  return { state: s, applied, notes };
}
