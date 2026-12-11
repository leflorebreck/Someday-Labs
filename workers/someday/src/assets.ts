// ─────────────────────────────────────────────────────────────
// ASSETS — signed, expiring URLs for R2 blobs.
//
//   POST /api/assets/sign {key, ttlMs?} → {key, url, expiresAt}
//   GET  /api/assets/:key?token=<body.sig> → the R2 stream
//
// The token is the same `b64u(json).hex-hmac` shape as auth.ts,
// purpose-separated as 'asset' so a magic link or session id can
// never be replayed as one. The signed payload BINDS the key —
// a token for payloads/a.json reads nothing else. TTL is capped
// at ASSET_URL_TTL_MS (15 min); clients mint per view.
//
// Access lives in index.ts (it needs the DB): signing and
// streaming both gate on the referencing snapshot's visibility
// via the assets/snapshots tables. This file is pure + crypto —
// every function runs in node tests.
// ─────────────────────────────────────────────────────────────

import { ASSET_URL_TTL_MS, type AssetGrant, type R2Key, type SnapshotMeta } from '../contract';
import { signToken, verifyToken, type SignedTokenPayload } from './crypto';
import { toMeta, type SnapshotRow } from './store';

export interface AssetTokenPayload extends SignedTokenPayload {
  purpose: 'asset';
  /** The ONLY key this token may read — bound into the HMAC. */
  key: string;
}

/** Request path segment for a key — '/' is the key separator so
    it's preserved; every segment is still percent-encoded. */
export function assetPath(key: string): string {
  return `/api/assets/${key.split('/').map(encodeURIComponent).join('/')}`;
}

/** Mint `key`'s signed grant. ttlMs is a request — clamped to
    (0, ASSET_URL_TTL_MS]; garbage falls back to the max. */
export async function createAssetGrant(
  origin: string, key: R2Key, secret: string,
  now = Date.now(), ttlMs?: number,
): Promise<AssetGrant> {
  const req = typeof ttlMs === 'number' && Number.isFinite(ttlMs) ? ttlMs : ASSET_URL_TTL_MS;
  const ttl = Math.max(1, Math.min(req, ASSET_URL_TTL_MS));
  const exp = now + ttl;
  const token = await signToken({ purpose: 'asset', key, exp }, secret);
  return { key, url: `${origin}${assetPath(key)}?token=${encodeURIComponent(token)}`, expiresAt: exp };
}

/** Verify `?token=` for a GET on `key`. Null on bad signature,
    wrong key, wrong purpose, or expiry — the handler answers
    401 for all of them alike. */
export async function verifyAssetToken(
  token: string, key: string, secret: string, now = Date.now(),
): Promise<AssetTokenPayload | null> {
  const p = await verifyToken<AssetTokenPayload>(token, 'asset', secret, now);
  return p && p.key === key ? p : null;
}

/** SnapshotMeta with freshly minted asset URLs. Without a
    secret there is no way to mint — URLs come back unsigned so
    they fail closed (401) rather than pretending to work. */
export async function metaWithAssets(
  row: SnapshotRow, origin: string, secret: string | undefined, now = Date.now(),
): Promise<SnapshotMeta> {
  const urls = new Map<string, string>();
  if (secret) {
    for (const k of [row.payload_r2_key, row.poster_r2_key]) {
      if (k) urls.set(k, (await createAssetGrant(origin, k, secret, now)).url);
    }
  }
  return toMeta(row, (k) => urls.get(k) ?? `${origin}${assetPath(k)}`);
}
