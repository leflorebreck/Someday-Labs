// ─────────────────────────────────────────────────────────────
// EXPERIMENT RUN — an immutable record of one solver execution
// against one configuration snapshot. Runs are data ABOUT the
// model, never part of the model: editing never mutates history.
// ─────────────────────────────────────────────────────────────

import { fnv1a } from '../core/hash';

export type RunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

// the config snapshot is whatever the domain's sim needs —
// for the rocket, the resolved Params + stage list
export interface ExperimentRun {
  id: string;
  entityId?: string;            // model this ran against
  domain: string;               // 'rocket'
  configSnapshot: Record<string, unknown>;  // immutable — deep-copied at queue time
  configHash: string;           // hash of the snapshot ONLY — not the world
  stateHash: string;            // canonical world hash at queue time
  stateVersion: number;
  solver: string;               // method + assumptions, one line
  modelVersion: number;         // solver schema version
  status: RunStatus;
  queuedAt: number;
  startedAt?: number;
  finishedAt?: number;
  // outputs — written once, by the run itself
  points?: unknown[];           // time series
  metrics?: Record<string, number | string | boolean | null | undefined>;
  events?: { t: number; kind: string; detail: string }[];
  warnings?: string[];
  termination?: string;
  error?: string;
  // relationship bookkeeping — recomputed on read, never trusted stale
  matchesCurrent?: boolean;
}

export const EXPERIMENT_MODEL_VERSION = 2;

// stable, portable JSON: sort object keys, keep array order
const canon = (v: unknown): string => JSON.stringify(v, (_k, x) =>
  x && typeof x === 'object' && !Array.isArray(x)
    ? Object.keys(x as object).sort().reduce((o: Record<string, unknown>, k) => (o[k] = (x as Record<string, unknown>)[k], o), {})
    : x);

export function configHashOf(config: Record<string, unknown>): string {
  return fnv1a(canon(config));
}

// a run's relationship to the current model — derive, don't store
export function runRelation(run: ExperimentRun, currentConfig: Record<string, unknown>): 'matches-current' | 'earlier-revision' {
  return run.configHash === configHashOf(currentConfig) ? 'matches-current' : 'earlier-revision';
}
