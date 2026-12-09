// ─────────────────────────────────────────────────────────────
// REPRESENTATION STRATEGY — the system decides, never the user.
//
//   spatial → structured 3D scene (cheap, mutable, real-time)
//   image   → photorealistic provider frame (costly, cinematic)
//
// Structural ideas (objects, products, spaces) take the spatial
// channel so scale/material/camera mutations never hit an AI
// image model. Cinematic/speculative/non-spatial ideas go to the
// image channel. An explicit visual-medium request ("a photo",
// "watercolor") always wins over the default.
// ─────────────────────────────────────────────────────────────

import type { WorldState } from '../core/types';

export type Channel = 'spatial' | 'image';

export const isRocketAssembly = (w: WorldState): boolean =>
  w.objects.some((o) => o.name === 'stage-1' && !!o.form)
  && w.objects.some((o) => o.name === 'engine-1' && !!o.form);

export const isMarbleAssembly = (w: WorldState): boolean =>
  w.objects.some((o) => o.name === 'table' && !!o.form)
  && w.objects.some((o) => o.name === 'ball' && !!o.form)
  && w.objects.some((o) => /^(?:ramp|peg)-\d+$/.test(o.name ?? '') && !!o.form);

export const isMechanismAssembly = (w: WorldState): boolean =>
  w.objects.some((o) => o.name === 'wheel' && !!o.form)
  && w.objects.some((o) => o.name === 'crank-pin' && !!o.form);

export function representationChannel(w: WorldState): Channel {
  if (isRocketAssembly(w) || isMarbleAssembly(w) || isMechanismAssembly(w)) return 'spatial';
  if (!w.subject && !w.objects.length && !w.characters.length) return 'image';
  // non-spatial artifacts and cinematic modes stay on the image path
  if (w.representation === 'diagram' || w.representation === 'brand' || w.representation === 'concept') return 'image';
  if (w.mode === 'story' || w.scenario) return 'image';
  // explicit medium requests ("a photograph", "watercolor") own the choice
  if (w.style.some((s) => /photo|realis|watercolor|paint|illustrat|sketch|film|cinematic|render/.test(s))) return 'image';
  // spatial subjects — objects and places the user can orbit
  if (w.subjectKind === 'object' || w.representation === 'object') return 'spatial';
  if (w.subjectKind === 'business' || w.subjectKind === 'place') return 'spatial';
  return 'image';
}
