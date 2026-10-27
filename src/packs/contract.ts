// ─────────────────────────────────────────────────────────────
// OPERATION PACKS — the shared contract Phase B builds on.
//
// A pack is NOT a separate subsystem. It is a declarative bundle
// around the ONE canonical path:
//
//   utterance / pointer / SDK → intent → applyIntents → world
//     → FeasModel run (recorded, immutable, comparable) → pose
//
// The pack declares *what its subject affords* — the interpreter,
// sim registry, pose dispatch and scene builder consume the
// declaration. Nothing here bypasses intents; a pack that can't
// express a behavior through the shared path doesn't ship it.
//
//   match        does this pack own this world's subject?
//   affordances  verb patterns → the operation they trigger
//                (a sim-run, a param edit, a camera op — all ops
//                on canonical state, all undoable)
//   viewpoints   camera presets the subject offers (ShotType +
//                zoom on the existing semantic camera — cockpit,
//                inspection, chase…)
//   tunables     the model parameters a user may turn — these map
//                1:1 onto the FeasModel's declared variables, so a
//                tuning edit is the same path as "make the diameter
//                1.2 m" on a rocket: sim-assume → simParams → rerun
//   environments location presets that pick the scene's ground/sky
//   fidelity     honest per-tier behavior — what the pack does at
//                each quality tier and what it refuses below
//   model        the FeasModel id that owns the subject's physics
// ─────────────────────────────────────────────────────────────

import type { ShotType, WorldState } from '../core/types';

export interface PackViewpoint {
  id: string;
  label: string;
  /** words that request it — "cockpit view", "inspection" */
  verbs: RegExp;
  shot: ShotType;
  zoom?: number; // 0 far → 1 close
}

export interface PackTunable {
  /** FeasModel variable key — simParams[key] is canonical state */
  key: string;
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  /** verb patterns a user would naturally say */
  words: RegExp;
}

export interface PackAffordance {
  id: string;
  label: string;
  /** utterance pattern that triggers it */
  verbs: RegExp;
  /** what it emits — the intent the canonical path runs */
  intent: 'sim-run' | 'inspect' | 'camera';
  /** for intent 'camera' — the viewpoint id */
  viewpoint?: string;
}

export interface PackEnvironment {
  id: string;
  label: string;
  /** written to environment.location — groundFor() picks it up */
  location: string;
}

export interface PackFidelity {
  /** solver timestep per quality tier — lower tiers stay honest,
      just coarser */
  dt: Record<string, number>;
  /** the lowest tier this pack still operates at — below it the
      affordance reports a limitation instead of pretending */
  minTier: 'draft' | 'studio' | 'studio+';
}

export interface OperationPack {
  id: string;
  label: string;
  /** does this pack own this world? (subject + descriptors) */
  match: (w: WorldState) => boolean;
  /** FeasModel id (MODELS registry in sim/run.ts) */
  model: string;
  affordances: PackAffordance[];
  viewpoints: PackViewpoint[];
  tunables: PackTunable[];
  environments: PackEnvironment[];
  fidelity: PackFidelity;
}

const PACKS: OperationPack[] = [];

export function registerPack(pack: OperationPack) {
  if (!PACKS.some((p) => p.id === pack.id)) PACKS.push(pack);
}

/** the pack that owns this world's subject, if any */
export function packFor(w: WorldState): OperationPack | null {
  return PACKS.find((p) => p.match(w)) ?? null;
}

/** every registered pack — for manifest/tests */
export function allPacks(): readonly OperationPack[] {
  return PACKS;
}
