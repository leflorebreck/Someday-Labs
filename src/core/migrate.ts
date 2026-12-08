// ─────────────────────────────────────────────────────────────
// MIGRATE — every load boundary (projects, history, share links)
// passes worlds through here. Old projects gain a schemaVersion
// and meta; world sections appear only when the world is
// generated — an old object-scale idea stays an object-scale idea
// until it grows a site (no phantom terrain underneath it).
// ─────────────────────────────────────────────────────────────

import { SCHEMA_VERSION, type WorldMeta } from './worldmodel';
import { seedDNA } from './dna';
import type { ImaginationState } from './types';
import { hashString } from './prng';
import { legacyDisplayScale, spatialProblems } from './formLayout';
import { groundingProblem } from './grounding';

let counter = 0;
const newId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}_${(counter++).toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

export function migrateWorld(w: ImaginationState): ImaginationState {
  if (w.grounding) {
    const error = groundingProblem(w.grounding);
    if (error) throw new Error(error);
  }
  if (w.schemaVersion && w.schemaVersion > SCHEMA_VERSION) throw new Error('This project uses a newer schema.');
  const problems = spatialProblems(w);
  if (problems.length) throw new Error(problems[0]);
  if (w.schemaVersion === SCHEMA_VERSION && w.meta)
    return w.designDNA ? w : { ...w, designDNA: seedDNA(w, { prompt: w.meta.originalIntent }) };
  // A migration must be deterministic, including old files without metadata.
  const now = 0;
  const meta: WorldMeta = w.meta ?? {
    id: w.subjectId ?? `w_${hashString(w.subject ?? 'untitled').toString(36)}_${w.seed}`,
    title: w.subject ?? 'untitled',
    originalIntent: w.subject ?? '',
    createdAt: now,
    updatedAt: now,
    packs: [],
  };
  const oldScale = legacyDisplayScale(w);
  const objects = w.objects.map((o) => {
    if (o.spatial) return o;
    if (!o.form) return { ...o, spatial: { version: 1 as const, units: 'legacy-display' as const } };
    const convert = (v: [number, number, number]) => v.map((x) => x / oldScale) as [number, number, number];
    return { ...o, spatial: { version: 1 as const, units: 'm' as const, migratedDisplayScale: oldScale },
      ...(o.offset ? { offset: convert(o.offset) } : {}),
      ...(o.attachOffset ? { attachOffset: convert(o.attachOffset) } : {}) };
  });
  const migrated = { ...w, schemaVersion: SCHEMA_VERSION, meta, objects };
  // v3 — every world carries a Design DNA; intent fields seed from
  // what the old file already knows, structural fields derive
  migrated.designDNA = w.designDNA ?? seedDNA(migrated, { prompt: meta.originalIntent });
  return migrated;
}

/** mint a fresh entity/delta id — world deltas and pack entities
    need ids that survive serialization without a counter file. */
export const mintId = (prefix: string) => newId(prefix);
