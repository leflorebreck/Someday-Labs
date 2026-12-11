// ─────────────────────────────────────────────────────────────
// RESOLVE — how a /c/{slug} visit finds its creation.
//
// Order (honest, never invented):
//   1. RemoteStore when a backend is configured — GET the meta,
//      then the payload bytes over payloadUrl.
//   2. LocalStore — this device's own registry (a publish made
//      here resolves here, offline).
//   3. #p= fragment — the share-payload transport; a link that
//      carries the creation inside itself works on any device,
//      backend or not.
//
// The decoded world is always a fresh object — visitors get a
// read-only copy; the store's frozen record is never touched.
// ─────────────────────────────────────────────────────────────

import type { WorldState } from '../core/types';
import type { IdeaDoc } from '../idea/apply';
import type { Slug } from './store';
import { apiBase, RemoteStore, localStoreSingleton, readLocalBlob, type SnapshotMeta } from './store';
import { decodeShare } from '../shell/share';
import { migrateWorld } from '../core/migrate';
import { districtFor } from './publish';
import { stateHash } from '../core/hash';

export interface VisitMeta {
  slug: Slug;
  title: string;
  line: string;
  creator: string;
  district: District;
  parentSlug?: Slug;
  lineage: Slug[];
  stateHash: string;
  posterUrl?: string;
  /** which transport resolved — shown honestly when it matters */
  via: 'remote' | 'local' | 'fragment';
}
export type District = string;

export interface VisitResult {
  world: WorldState;
  meta: VisitMeta;
  /** the idea doc when the payload carries one — remix forks it */
  doc?: IdeaDoc;
  /** the share-payload transport string when the store is local or
      the fragment carried it — lets a copied link travel offline */
  payload?: string;
}

function resultFromMeta(meta: SnapshotMeta, w: WorldState, doc: IdeaDoc | undefined, via: VisitMeta['via'], payload?: string): VisitResult {
  return {
    world: w,
    doc,
    payload,
    meta: {
      slug: meta.slug, title: meta.title, line: meta.line, creator: meta.creator,
      district: meta.district, parentSlug: meta.parentSlug, lineage: meta.lineage,
      stateHash: meta.stateHash, posterUrl: meta.posterUrl, via,
    },
  };
}

/** the #p= fragment payload, if present */
export function fragmentPayload(hash = (typeof window !== 'undefined' ? window.location.hash : '')): string | null {
  const m = hash.match(/[#&]p=([^&]+)/);
  return m ? m[1]! : null;
}

export async function resolveVisit(slug: Slug): Promise<VisitResult | null> {
  // 1 — remote, when configured
  const base = apiBase();
  if (base) {
    const meta = await new RemoteStore(base).get(slug);
    if (meta?.payloadUrl) {
      const decoded = await fetch(meta.payloadUrl).then((r) => (r.ok ? r.text() : null)).catch(() => null);
      const p = decoded ? decodeShare(decoded) : null;
      if (p) return resultFromMeta(meta, p.w, p.d, 'remote', decoded ?? undefined);
    }
    // remote said nothing — fall through to the device stores
  }
  // 2 — local registry (this device published it)
  const local = localStoreSingleton();
  const meta = await local.get(slug);
  if (meta) {
    const body = readLocalBlob(meta.payloadUrl);
    const p = body ? decodeShare(body) : null;
    if (p) return resultFromMeta(meta, p.w, p.d, 'local', body ?? undefined);
  }
  // 3 — the fragment transport — the link carries the creation
  const frag = fragmentPayload();
  if (frag) {
    const p = decodeShare(frag);
    if (p) {
      const w = migrateWorld(p.w);
      return {
        world: w,
        doc: p.d,
        payload: frag,
        meta: {
          slug, title: p.t || 'a shared creation', line: '', creator: p.by ?? 'someone',
          district: districtFor(w), lineage: [], stateHash: stateHash(w), via: 'fragment',
        },
      };
    }
  }
  return null;
}

/** a renderable poster URL — remote URLs pass through, `local:`
    blob keys resolve to the stored dataURL */
export function posterUrlFor(meta: VisitMeta): string | null {
  const u = meta.posterUrl;
  if (!u) return null;
  if (u.startsWith('local:') || u.startsWith('someday.blob.')) {
    const body = readLocalBlob(u);
    return body && body.startsWith('data:') ? body : null;
  }
  return u;
}
