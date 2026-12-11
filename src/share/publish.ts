// ─────────────────────────────────────────────────────────────
// PUBLISH PIPELINE — freeze the canonical world → immutable
// PublishedSnapshot → store.publish → a permanent address.
//
//   freezeWorld()     — deep-clone + deep-freeze; the snapshot
//                       CANNOT be edited afterwards (a published
//                       creation is a fact, not a draft).
//   buildSnapshot()   — slug, hash, payload, lineage assembled.
//   publishTo()       — upload poster+payload, then publish.
//
// The frozen world IS the state — nothing outside it mutates a
// published snapshot. Canonical state shape is untouched; this
// type is additive.
// ─────────────────────────────────────────────────────────────

import type { WorldState } from '../core/types';
import type { IdeaDoc } from '../idea/apply';
import { stateHash } from '../core/hash';
import { encodeShare } from '../shell/share';
import type { ShareStore, PublishResult, Slug, District } from './store';

// ── PublishedSnapshot — the immutable artifact ───────────────
export interface PublishedSnapshot {
  slug: Slug;
  stateHash: string;
  /** the frozen canonical world — deep-frozen at unveil time */
  snapshot: WorldState;
  title: string;
  line: string;
  creator: string;
  parentSlug?: Slug;
  lineage: Slug[];
  district: District;
  /** the share-payload string — the offline transport (the URL
      fragment carries it so the link travels without a backend) */
  payload: string;
  /** poster frame (dataURL) when the device could render one */
  poster?: string;
  /** a recorded clip reference — reserved, unset today */
  clipRef?: string;
  publishedAt: number;
}

// ── freeze ───────────────────────────────────────────────────
function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
}

/** clone the canonical world into an immutable snapshot. Returns
    the frozen world and its content hash (hashes equal content —
    the hash is computed on the clone, which is identical). */
export function freezeWorld(w: WorldState): { world: WorldState; hash: string } {
  const snapshot = deepFreeze(JSON.parse(JSON.stringify(w)) as WorldState);
  return { world: snapshot, hash: stateHash(snapshot) };
}

/** short base36 of the state hash — the deterministic slug.
    Same content, same address, always. */
export function slugForHash(hash: string): string {
  return parseInt(hash, 16).toString(36);
}

/** the district an unveil lands in — derived from what the
    creation IS, never asked twice */
export function districtFor(w: WorldState): District {
  if (w.generation) return 'worlds';
  if (w.space?.shell) return 'spaces';
  if (w.simParams || w.simulations?.length) return 'machines';
  return 'objects';
}

/** §4A IP policy — the build omits trademarked marks unless the
    owner flips the data flag. Publish asserts the policy held. */
export function ipMarksOmitted(): boolean {
  try { return (localStorage.getItem('imagine.ip.marks') ?? 'omit') === 'omit'; }
  catch { return true; }
}

// ── lineage — which published snapshot a private draft grew
//    from. A small side table, never canonical state. ──────────
const LINEAGE_KEY = 'someday.lineage.v1';

interface LineageRow { parentSlug: Slug; lineage: Slug[] }

function lineageTable(): Record<string, LineageRow> {
  try {
    const o = JSON.parse(localStorage.getItem(LINEAGE_KEY) ?? '{}');
    return o && typeof o === 'object' ? o as Record<string, LineageRow> : {};
  } catch { return {}; }
}

/** remember that a draft project descends from a published snapshot */
export function recordLineage(projectId: string, parentSlug: Slug, parentLineage: Slug[] = []) {
  try {
    const t = lineageTable();
    t[projectId] = { parentSlug, lineage: [...parentLineage, parentSlug] };
    localStorage.setItem(LINEAGE_KEY, JSON.stringify(t));
  } catch { /* private mode — lineage is best-effort locally */ }
}

/** the lineage a draft project carries — undefined when it isn't
    descended from a published snapshot */
export function lineageFor(projectId?: string): { parentSlug?: Slug; lineage: Slug[] } {
  if (!projectId) return { lineage: [] };
  const row = lineageTable()[projectId];
  return row ? { parentSlug: row.parentSlug, lineage: [...row.lineage] } : { lineage: [] };
}

// ── assemble ─────────────────────────────────────────────────
export interface SnapshotMetaIn {
  title: string;
  line: string;
  creator: string;
  district?: District;
  parentSlug?: Slug;
  lineage?: Slug[];
  /** an idea doc rides the payload — the receiver's remix forks
      real lineage, same as the /s/ share path */
  doc?: IdeaDoc;
  poster?: string;
}

/** freeze the world and assemble the immutable snapshot record.
    Deterministic: same world + same meta → same slug + hash. */
export function buildSnapshot(world: WorldState, meta: SnapshotMetaIn): PublishedSnapshot {
  const { world: snapshot, hash } = freezeWorld(world);
  const slug = slugForHash(hash);
  const title = meta.title.trim() || 'untitled';
  const creator = meta.creator.trim() || 'anonymous';
  return {
    slug,
    stateHash: hash,
    snapshot,
    title,
    line: meta.line.trim(),
    creator,
    parentSlug: meta.parentSlug,
    lineage: meta.lineage ?? (meta.parentSlug ? [meta.parentSlug] : []),
    district: meta.district ?? districtFor(world),
    payload: encodeShare(title, snapshot, { doc: meta.doc, by: creator }),
    poster: meta.poster,
    publishedAt: Date.now(),
  };
}

// ── publish ──────────────────────────────────────────────────
const enc = new TextEncoder();

/** the full pipeline — upload the bytes, register the record.
    Throws on a hard failure; the caller surfaces it honestly. */
export async function publishTo(store: ShareStore, snap: PublishedSnapshot): Promise<PublishResult> {
  const payloadUpload = await store.upload('payload', enc.encode(snap.payload), 'text/plain');
  const posterUpload = snap.poster
    ? await store.upload('poster', enc.encode(snap.poster), 'image/jpeg')
    : { key: '' };
  return store.publish({
    slug: snap.slug,
    stateHash: snap.stateHash,
    title: snap.title,
    line: snap.line,
    creator: snap.creator,
    parentSlug: snap.parentSlug,
    lineage: snap.lineage,
    district: snap.district,
    payloadR2Key: payloadUpload.key,
    posterR2Key: posterUpload.key,
    ipMarksOmitted: ipMarksOmitted(),
  });
}

/** the URL a visitor actually opens — the permanent address, plus
    the payload fragment for local publishes so the link itself
    carries the creation across devices without a backend */
export function visitUrl(snap: PublishedSnapshot, result: PublishResult, storeKind: 'local' | 'remote'): string {
  return storeKind === 'local' ? `${result.url}#p=${snap.payload}` : result.url;
}
