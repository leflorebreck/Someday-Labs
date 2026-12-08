// IDEA GESTURES — a pointer drag on an idea part resolves to the typed
// param edit it honestly commits. The part's position and size are
// derived from params at compile time, so the hand never writes a
// transform — it speaks the same edit an utterance would.
//
//   scale handle  → set_param on the part's owning param
//                   (wheel → wheel_diameter, seat → seat_height…)
//   ground slide  → set_param on the param owning position, where one
//                   exists (a wheel sliding along the ground IS a
//                   wheelbase edit); everything else refuses, honestly.
//
// Pure, deterministic — no model, no DOM.

import type { Edit, IdeaState } from './types.ts';
import { TEMPLATES, scaleParamFor, moveParamFor } from './templates.ts';

export interface IdeaDrag {
  kind: 'move' | 'scale';
  delta: [number, number, number];    // meters on the ground plane
  factor: number;                     // the scale handle's raw pull
}

/** world-object id → declared part id. Extra geometry nodes
    ("front_wheel-rim", "frame-down") ride their base part. */
export const ideaPartId = (id: string): string => id.replace(/^idea-/, '').split('-')[0];

const paramName = (p: string) => p.replace(/_mm$/, '').replace(/_/g, ' ');

/** the preview shows the clamped value — the same number the commit
    lands ("1470 → 1750 (clamped to the max)"), never a value the
    template refuses a beat later */
const clamped = (idea: IdeaState, param: string, v: number): number => {
  const def = TEMPLATES[idea.template]?.params.find((p) => p.id === param);
  return def ? Math.round(Math.min(def.max, Math.max(def.min, v))) : Math.round(v);
};

/** the edits a released drag commits, and the readback it reports.
    `edits` empty → a refusal with its honest reason; null → nothing
    happened (a click, a sub-mm nudge). */
export function ideaDragEdits(idea: IdeaState, id: string, d: IdeaDrag): { edits: Edit[]; label: string } | null {
  const partId = ideaPartId(id);
  const role = idea.parts.find((p) => p.id === partId)?.role.replace(/_/g, ' ') ?? partId;
  if (d.kind === 'scale') {
    const param = scaleParamFor(idea.template, partId);
    const cur = idea.params[param];
    if (cur === undefined) return { edits: [], label: `${role} has no size parameter` };
    const v = Math.round(cur * d.factor);
    if (v === cur) return null;
    return {
      edits: [{ type: 'set_param', param, value: v }],
      label: `${role} → ${paramName(param)} ${cur} → ${v} mm`,
    };
  }
  const mv = moveParamFor(idea.template, partId);
  if (!mv) return {
    edits: [],
    label: `The ${role}'s position is parametric — drag the scale handle, or say "longer wheelbase"`,
  };
  const mm = Math.round(d.delta[mv.axis] * mv.sign * 1000);
  if (!mm) return null;
  const cur = idea.params[mv.param];
  const v = cur + mm;
  return {
    edits: [{ type: 'set_param', param: mv.param, value: v }],
    label: `${paramName(mv.param)} ${cur} → ${v} mm`,
  };
}

/** live readout while a drag previews — what the release commits */
export function ideaDragLabel(idea: IdeaState, id: string, kind: 'move' | 'scale', dx: number, dz: number, factor: number): string {
  const partId = ideaPartId(id);
  if (kind === 'scale') {
    const param = scaleParamFor(idea.template, partId);
    const cur = idea.params[param];
    return cur === undefined ? '' : `${paramName(param)} ${cur} → ${clamped(idea, param, cur * factor)} mm`;
  }
  const mv = moveParamFor(idea.template, partId);
  if (!mv) return 'position is parametric';
  const cur = idea.params[mv.param];
  const mm = (mv.axis === 0 ? dx : dz) * mv.sign * 1000;
  return `${paramName(mv.param)} ${cur} → ${clamped(idea, mv.param, cur + mm)} mm`;
}
