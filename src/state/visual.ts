// ─────────────────────────────────────────────────────────────
// HYBRID VISUAL STATE — one representation, two layers.
//
//   spatial truth   ← the canonical world (geometry, camera, ids)
//   AI appearance   ← a validated visual realization of that truth
//
// The generated appearance is never authoritative — it is data
// *about* a specific state hash, shown only while the world still
// is that hash. `hero` remains as the display projection of this
// state; new code should reason in terms of HybridVisualState.
// ─────────────────────────────────────────────────────────────

import type { WorldState, Camera, Environment } from '../core/types';
import { appearanceHash } from '../core/hash';
import type { ImageJob, JobResult } from './jobs';

export interface HybridVisualState {
  entityId: string;
  stateHash: string;
  entityVersion: number;        // world stateVersion — covers the subject

  spatial: {
    camera: Camera;
    environment: Environment;
    /** present once passes have run for a job — the structural record */
    passMeta?: { stateVersion: number; stateHash: string; idMap: Record<string, string> };
  };

  appearance: {
    status: 'none' | 'pending' | 'draft' | 'rendering' | 'validating' | 'ready' | 'stale' | 'unavailable';
    url?: string;
    providerId?: string;
    /** hash of everything the appearance was generated from */
    appearanceHash?: string;
    tier?: 'draft' | 'final';
    /** idMask decoded for pick — pixel → entity */
    pickable?: boolean;
  };

  validation: {
    status: 'none' | 'pending' | 'pass' | 'fail' | 'unavailable';
    iou?: number;
    reason?: string;
  };
}

/** Derive the unified visual state from world + job artifacts.
    `result` is the newest landed image; `job` the newest live job. */
export function hybridStateOf(
  w: WorldState,
  result: JobResult | null,
  job: ImageJob | null,
): HybridVisualState | null {
  const entityId = w.subjectId;
  if (!entityId) return null;
  const hash = appearanceHash(w);   // visual identity — physics-only
                                    // param edits never stale imagery
  const v: HybridVisualState = {
    entityId,
    stateHash: hash,
    entityVersion: w.stateVersion ?? 0,
    spatial: {
      camera: { ...w.camera },
      environment: structuredClone(w.environment),
      passMeta: result?.idMap ? { stateVersion: result.job.stateVersion, stateHash: result.job.stateHash, idMap: result.idMap } : undefined,
    },
    appearance: { status: 'none' },
    validation: { status: 'none' },
  };
  if (result && result.job.entityId === entityId) {
    const current = result.job.stateHash === hash;
    v.appearance = {
      status: current ? 'ready' : 'stale',
      url: result.url,
      providerId: result.providerId,
      appearanceHash: result.job.stateHash,
      tier: result.job.tier,
      pickable: !!result.mask,
    };
    if (result.job.iou !== undefined || result.job.status === 'ready_with_warning' || result.job.status === 'ready') {
      v.validation = {
        status: result.job.status === 'ready_with_warning' ? 'fail' : result.job.iou !== undefined ? 'pass' : 'unavailable',
        iou: result.job.iou,
        reason: result.job.error,
      };
    }
  }
  if (job && job.entityId === entityId) {
    const live = job.status === 'pending' ? 'pending'
      : job.status === 'unavailable' || job.status === 'failed' ? 'unavailable'
      : job.status === 'passes' || job.status === 'rendering' ? 'rendering'
      : job.status === 'validating' ? 'validating' : 'draft';
    // a landed result owns the status; an in-flight job is noted so the
    // viewer can say "improving" next to a stale realization
    if (!result) v.appearance.status = live;
    else if (/pending|rendering|validating|draft/.test(live)) v.appearance.status = result.job.stateHash === hash ? 'ready' : 'stale';
    (v.appearance as { inFlight?: string }).inFlight = live;
  }
  return v;
}
