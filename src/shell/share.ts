// Share payload — compressed world in a URL fragment, no backend.
import { deflate, inflate } from 'pako';
import type { WorldState } from '../core/types';

export interface SharePayload { v: 1; t: string; w: WorldState }

const b64u = {
  enc: (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)),
};

export function encodeShare(title: string, w: WorldState): string {
  const p: SharePayload = { v: 1, t: title, w };
  return b64u.enc(deflate(JSON.stringify(p)));
}

export function decodeShare(s: string): SharePayload | null {
  try {
    const p = JSON.parse(new TextDecoder().decode(inflate(b64u.dec(s)))) as SharePayload;
    return p.v === 1 && p.w && typeof p.w === 'object' ? p : null;
  } catch { return null; }
}
