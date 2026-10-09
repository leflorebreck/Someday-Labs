// ─────────────────────────────────────────────────────────────
// STATE IDENTITY — deterministic content addressing for worlds.
//
//   stateHash(world) → same visual truth, same hash.
//
// Canonical JSON: keys sorted at every level, volatile fields
// dropped. Volatile = anything about *when* or *how derived*, not
// *what the idea is* — timestamps, provenance logs, counters,
// analysis output. The hash is the cache key for render jobs and
// the drift check for returned images.
// ─────────────────────────────────────────────────────────────

import type { WorldState } from './types';
import { dependentsOf } from '../construct/deps';

// keys stripped at any depth — content-independent bookkeeping
const VOLATILE = new Set([
  'v',                // entity edit counters
  'stateVersion',     // world edit counter
  'entitySequence',   // id allocator position
  'representations',  // provenance log — timestamps inside
  'simulations',      // analysis output — ranAt inside
  'optRuns',          // optimization sessions — ranAt inside
  'simDraft',
  'decisions',        // decision log — timestamps inside
  'development',      // derived analysis — ISO timestamps inside
  'corrections',      // utterance log
  'participants',     // who's imagining — not what it looks like
  'taste',            // learned preference — not visual state
  'requirements',     // raw utterances — mined for models
  'events', 'timeline', 'referents', // narrative bookkeeping
]);

/** Stable stringify — sorted keys, no undefined, no volatile fields. */
export function canonicalJSON(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJSON).join(',')}]`;
  const o = value as Record<string, unknown>;
  const keys = Object.keys(o).filter((k) => !VOLATILE.has(k) && o[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJSON(o[k])}`).join(',')}}`;
}

/** FNV-1a 32-bit — deterministic, dependency-free. */
export function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** The state's visual identity — equal content hashes equal, always. */
export function stateHash(w: WorldState): string {
  return fnv1a(canonicalJSON(w));
}

// dependency-aware appearance identity — deps.ts decides which
// canonical params feed visuals. A dry-mass or thrust edit changes
// the world (stateHash moves, version bumps, sims rerun) but the
// rocket LOOKS the same, so appearance must not go stale.
export function appearanceHash(w: WorldState): string {
  const sp = w.simParams;
  if (!sp || !Object.keys(sp).length) return stateHash(w);
  const visual = Object.fromEntries(Object.entries(sp)
    .filter(([k]) => dependentsOf(k.replace(/^s\d+\./, '')).includes('appearance')));
  // {} vs absent serialize differently — normalize so a world that
  // never had simParams and one stripped to nothing hash identically
  return stateHash({ ...w, simParams: Object.keys(visual).length ? visual : undefined });
}
