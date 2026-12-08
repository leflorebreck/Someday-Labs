// ─────────────────────────────────────────────────────────────
// NEXT OPS + ASSUMED DEFAULTS — deterministic, non-idea lane.
// nextOpsFor reads the canonical world and proposes the handful of
// utterances the real interpreter would actually honor — the
// system keeps proposing instead of waiting for a blank prompt.
// assumedForWorld lists the defaults the build assumed so the
// person can see and change them. Pure — no model, no DOM.
// ─────────────────────────────────────────────────────────────

import type { ImaginationState } from './types';

const STYLE_SUGGESTIONS = ['minimal', 'brutalist', 'mid-century', 'industrial', 'retro'];

/** 3–5 utterances this world would actually respond to, in a stable
    order: a direction offer, a style shift, a mood shift, a look. */
export function nextOpsFor(w: ImaginationState): string[] {
  if (!w.subject && !w.objects.length && !w.generation) return [];
  const ops: string[] = [];
  ops.push('give me four directions');
  const lang = new Set([...(w.designDNA?.designLanguage ?? []), ...w.style].map((s) => s.toLowerCase()));
  const style = STYLE_SUGGESTIONS.find((s) => !lang.has(s));
  if (style) ops.push(`make it more ${style}`);
  const tod = w.environment.timeOfDay;
  if (tod !== 'night' && tod !== 'golden-hour') ops.push('at golden hour');
  else if (tod === 'night') ops.push('at midday');
  else ops.push('at night');
  const last = w.objects.at(-1);
  if (last) ops.push(`focus on the ${last.name}`);
  if ((w.simulations ?? []).some((s) => (s.trajectory?.length ?? 0) > 0)) ops.push('run it again');
  return ops.slice(0, 5);
}

/** the defaults the build assumed, as readable lines — scenario
    assumptions stay on `scenario.assumptions`; this adds the
    grounding/catalog lanes the scenario field never covered. */
export function assumedForWorld(w: ImaginationState): string[] {
  const out: string[] = [...(w.scenario?.assumptions ?? [])];
  const g = w.grounding;
  if (g) {
    const assumed = g.properties.filter((p) => p.origin !== 'sourced' && p.value !== null).slice(0, 4);
    for (const p of assumed) out.push(`${p.label} ${p.value} ${p.unit} (${p.origin === 'derived' ? 'derived' : 'assumed'})`);
    if (g.dimsSource && g.dimsSource !== 'exact' && g.dimsSource !== 'stated')
      out.push(`dimensions: ${g.dimsSource === 'class' ? 'class-typical' : `inherited from ${g.dimsFrom?.entity.label ?? g.dimsSource}`} (assumed)`);
    if (g.catalog) out.push(`${g.catalog.label ?? 'catalog'} — built-in typical dims (assumed)`);
  }
  return [...new Set(out)].slice(0, 6);
}
