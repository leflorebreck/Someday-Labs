// ─────────────────────────────────────────────────────────────
// BANANA PACK — the fruit operation bundle.
//
// The pack exists to prove the contract is not rocket-shaped:
// a banana affords ripening, peeling and dropping — the same
// tunable/affordance/run path as a vehicle's downforce edit.
// Ripeness and peeled are canonical simParams that the scene
// builder reads, so "ripen it" visibly changes the part.
// ─────────────────────────────────────────────────────────────

import type { OperationPack } from './contract';
import { registerPack } from './contract';

export const bananaPack: OperationPack = {
  id: 'banana',
  label: 'banana',
  match: (w) => /\bbanana|plantain\b/i.test(w.subject ?? '') ||
    w.objects.some((o) => /banana|plantain/i.test(o.name ?? '')),
  model: 'banana',
  affordances: [
    { id: 'drop', label: 'drop it', verbs: /\bdrop|fall|release|let\s*go\b/i, intent: 'sim-run' },
    { id: 'inspect', label: 'inspect it', verbs: /\binspect|look\s*at|examine\b/i, intent: 'inspect' },
    { id: 'closeup', label: 'close up', verbs: /\bclose[\s-]?up|macro|zoom\s*in\b/i, intent: 'camera', viewpoint: 'closeup' },
  ],
  viewpoints: [
    { id: 'closeup', label: 'close up', verbs: /\bclose|macro|zoom/i, shot: 'detail', zoom: 0.9 },
    { id: 'tabletop', label: 'tabletop', verbs: /\btable|wide|stand\s*back/i, shot: 'medium', zoom: 0.4 },
  ],
  tunables: [
    { key: 'ripeness', label: 'ripeness', unit: '0–1', min: 0, max: 1, step: 0.05, words: /ripen|green|unripe|overripe|brown|spotty/i },
    { key: 'peeled', label: 'peeled', unit: '0/1', min: 0, max: 1, step: 1, words: /peel|peeled|open\s*it/i },
    { key: 'height', label: 'release height', unit: 'm', min: 0.2, max: 10, step: 0.1, words: /height|from|higher|lower|floor|ceiling/i },
  ],
  environments: [
    { id: 'counter', label: 'kitchen counter', location: 'kitchen' },
    { id: 'studio', label: 'studio floor', location: 'studio' },
  ],
  fidelity: {
    dt: { draft: 0.02, studio: 0.01, 'studio+': 0.005 },
    minTier: 'draft',
  },
};

registerPack(bananaPack);
