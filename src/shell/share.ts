// Share payload — compressed world in a URL fragment, no backend.
// v1 carries {t, w}; v1+ optionally carries the idea doc `d` (full
// revision graph so a remix forks real lineage) and `by` (the
// sharer's display name — remix credit is a person, not an id).
import { deflate, inflate } from 'pako';
import type { WorldState } from '../core/types';
import type { IdeaDoc } from '../idea/apply';
import { migrateWorld } from '../core/migrate';

export interface SharePayload {
  v: 1;
  t: string;               // title
  w: WorldState;           // the shared world snapshot
  d?: IdeaDoc;             // idea doc (revision graph) when the world is an idea
  by?: string;             // sharer's display name — remix credit label
}

const b64u = {
  enc: (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)),
};

export function encodeShare(title: string, w: WorldState, opts: { doc?: IdeaDoc; by?: string } = {}): string {
  const p: SharePayload = { v: 1, t: title, w };
  if (opts.doc) p.d = opts.doc;
  if (opts.by) p.by = opts.by;
  return b64u.enc(deflate(JSON.stringify(p)));
}

export function decodeShare(s: string): SharePayload | null {
  try {
    const p = JSON.parse(new TextDecoder().decode(inflate(b64u.dec(s)))) as SharePayload;
    if (!(p.v === 1 && p.w && typeof p.w === 'object')) return null;
    p.w = migrateWorld(p.w);
    // a malformed doc field must never break the world payload
    if (p.d && !(Array.isArray((p.d as IdeaDoc).revisions) && (p.d as IdeaDoc).revisions.length)) delete p.d;
    return p;
  } catch { return null; }
}
