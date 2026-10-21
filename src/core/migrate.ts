// ─────────────────────────────────────────────────────────────
// MIGRATE — every load boundary (projects, history, share links)
// passes worlds through here. Old projects gain a schemaVersion
// and meta; world sections appear only when the world is
// generated — an old object-scale idea stays an object-scale idea
// until it grows a site (no phantom terrain underneath it).
// ─────────────────────────────────────────────────────────────

import { SCHEMA_VERSION, type WorldMeta } from './worldmodel';
import type { ImaginationState } from './types';
import { hashString } from './prng';

let counter = 0;
const newId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}_${(counter++).toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

export function migrateWorld(w: ImaginationState): ImaginationState {
  if (w.schemaVersion === SCHEMA_VERSION && w.meta) return w;
  const now = Date.now();
  const meta: WorldMeta = w.meta ?? {
    id: w.subjectId ?? `w_${hashString(w.subject ?? 'untitled').toString(36)}_${(now % 1e6).toString(36)}`,
    title: w.subject ?? 'untitled',
    originalIntent: w.subject ?? '',
    createdAt: now,
    updatedAt: now,
    packs: [],
  };
  return { ...w, schemaVersion: SCHEMA_VERSION, meta };
}

/** mint a fresh entity/delta id — world deltas and pack entities
    need ids that survive serialization without a counter file. */
export const mintId = (prefix: string) => newId(prefix);
