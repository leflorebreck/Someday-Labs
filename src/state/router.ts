// ─────────────────────────────────────────────────────────────
// MUTATION ROUTER — what did this utterance change?
//
// The class decides what the hybrid pipeline does next:
//   camera       → 3D only, never an image job
//   geometry     → 3D now, draft image job after settle
//   material     → 3D now, draft image job after settle
//   environment  → 3D now, draft image job after settle
//   style        → 3D now, draft image job after settle
//   direction    → branch variants, 3D thumbnails only
//   none         → nothing downstream
//
// Explicit image requests ("campaign photograph") are detected by
// the caller from the resulting channel flip — they're not a class
// here because they arrive as style/describe intents.
// ─────────────────────────────────────────────────────────────

import type { Intent } from '../core/types';

export type MutationClass = 'camera' | 'geometry' | 'material' | 'environment' | 'direction' | 'style' | 'none';

const CLASS: Partial<Record<Intent['type'], MutationClass>> = {
  // eyes only — the object didn't change
  'set-shot': 'camera', zoom: 'camera', focus: 'camera', 'set-perspective': 'camera',
  // the thing itself changed
  imagine: 'geometry', 'add-object': 'geometry', 'remove-object': 'geometry',
  'move-object': 'geometry', 'modify-entity': 'geometry', 'add-component': 'geometry',
  'set-scale': 'geometry', 'add-character': 'geometry', 'add-people': 'geometry',
  // surface changed
  'use-material': 'material', 'set-color': 'material',
  // the world around it changed
  'set-location': 'environment', 'set-time': 'environment', 'set-weather': 'environment',
  'set-atmosphere': 'environment', 'set-interior': 'environment', 'set-era': 'environment',
  'set-lighting': 'environment',
  // judgment/taste — changes how the state reads visually
  describe: 'style', refine: 'style', restyle: 'style', replace: 'style',
  'set-representation': 'style', rehearse: 'style', narrate: 'style', scenario: 'style',
};

// strongest class wins when one utterance carries several intents
const RANK: MutationClass[] = ['none', 'camera', 'style', 'environment', 'material', 'geometry'];

export function classifyMutation(intents: Intent[]): MutationClass {
  let hit: MutationClass = 'none';
  for (const i of intents) {
    const c = CLASS[i.type];
    if (c && RANK.indexOf(c) > RANK.indexOf(hit)) hit = c;
  }
  return hit;
}
