// ─────────────────────────────────────────────────────────────
// VEHICLE PACK — the ground-vehicle operation bundle.
//
// Everything here lowers onto the canonical path: tunables are
// FeasModel variables (simParams → rerun), viewpoints are the
// semantic camera, affordances trigger sim-runs or inspects.
// The pack adds NO parallel mechanics — it declares what a car
// affords so the shared engine surfaces it honestly.
// ─────────────────────────────────────────────────────────────

import type { OperationPack } from './contract';
import { registerPack } from './contract';

export const vehiclePack: OperationPack = {
  id: 'vehicle',
  label: 'ground vehicle',
  match: (w) => /\b(?:sports?\s*cars?|race\s*cars?|coupe|roadster|racer|go[\s-]?kart|formula|automobile)\b/i.test(w.subject ?? '') ||
    w.objects.some((o) => /car|coupe|sedan|roadster|vehicle|automobile|racer|kart/i.test(o.name ?? '')),
  model: 'vehicle',
  affordances: [
    { id: 'lap', label: 'lap the test circuit', verbs: /\blap|race|drive|run\s*(?:it|the\s*car)|how\s*fast\b/i, intent: 'sim-run' },
    { id: 'inspect', label: 'walkaround', verbs: /\binspect|look\s*(?:at|over)|walkaround|examine\b/i, intent: 'inspect' },
    { id: 'chase', label: 'chase view', verbs: /\bchase|behind\s*(?:it|the\s*car)|follow\b/i, intent: 'camera', viewpoint: 'chase' },
    { id: 'cockpit', label: 'cockpit view', verbs: /\bcockpit|driver'?s?\s*(?:view|seat|eye)|inside\b/i, intent: 'camera', viewpoint: 'cockpit' },
  ],
  viewpoints: [
    { id: 'chase', label: 'chase', verbs: /\bchase|follow|behind\b/i, shot: 'close', zoom: 0.35 },
    { id: 'cockpit', label: 'cockpit', verbs: /\bcockpit|inside|driver\b/i, shot: 'detail', zoom: 0.85 },
    { id: 'profile', label: 'profile', verbs: /\bprofile|side\b/i, shot: 'medium', zoom: 0.5 },
  ],
  tunables: [
    { key: 'power', label: 'power', unit: 'kW', min: 40, max: 1200, step: 10, words: /power|horsepower|engine|more\s*power/i },
    { key: 'mass', label: 'mass', unit: 'kg', min: 400, max: 2600, step: 20, words: /mass|weight|lighter|heavier/i },
    { key: 'grip', label: 'tire grip', unit: 'μ', min: 0.5, max: 1.8, step: 0.05, words: /grip|tires?|tyres?|slicks?/i },
    { key: 'downforce', label: 'downforce @ 50 m/s', unit: 'N', min: 0, max: 9000, step: 100, words: /downforce|wing|aero|spoiler/i },
    { key: 'drag', label: 'drag area', unit: 'CdA m²', min: 0.4, max: 1.6, step: 0.02, words: /drag|slipperier|streamline/i },
    { key: 'suspension', label: 'suspension travel', unit: 'm', min: 0.02, max: 0.5, step: 0.02, words: /suspension|travel|damping|soft|stiff|softer|stiffer/i },
  ],
  environments: [
    { id: 'circuit', label: 'test circuit', location: 'racetrack' },
    { id: 'studio', label: 'studio floor', location: 'studio' },
    { id: 'street', label: 'city street', location: 'street' },
  ],
  fidelity: {
    dt: { draft: 0.05, studio: 0.02, 'studio+': 0.01 },
    minTier: 'draft',
  },
};

registerPack(vehiclePack);
