// ─────────────────────────────────────────────────────────────
// CRYPTO — base64url + HMAC-SHA256 token signing. Web Crypto
// only (crypto.subtle), so the same code runs in the worker and
// in plain-node tests. Tokens are `b64u(json).b64u(sig)` — the
// signature binds a purpose prefix so a magic-link token can
// never be replayed as a session id.
// ─────────────────────────────────────────────────────────────

const te = new TextEncoder();
const td = new TextDecoder();

export function b64uEncode(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64uDecode(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', te.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}

/** Hex HMAC-SHA256 of `data` under `secret`. */
export async function hmacSign(secret: string, data: string): Promise<string> {
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), te.encode(data));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Constant-time-ish compare: same length required, XOR fold. */
export function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export interface SignedTokenPayload {
  /** Domain separator — 'magic' | 'session'. Signatures are
      computed over `purpose:` + body, so tokens can't cross lanes. */
  purpose: string;
  exp: number;                    // epoch ms
  [key: string]: unknown;
}

export async function signToken(p: SignedTokenPayload, secret: string): Promise<string> {
  const body = b64uEncode(te.encode(JSON.stringify(p)));
  const sig = await hmacSign(secret, `${p.purpose}:${body}`);
  return `${body}.${sig}`;
}

/** Verify a `body.sig` token for `purpose`. Returns the payload
    or null on bad signature / bad shape / expiry. `now` is
    injectable for tests. */
export async function verifyToken<T extends SignedTokenPayload>(
  token: string, purpose: string, secret: string, now: number = Date.now(),
): Promise<T | null> {
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = await hmacSign(secret, `${purpose}:${body}`);
  if (!safeEqualHex(sig, expected)) return null;
  try {
    const p = JSON.parse(td.decode(b64uDecode(body))) as T;
    if (p.purpose !== purpose || typeof p.exp !== 'number' || p.exp <= now) return null;
    return p;
  } catch { return null; }
}

export function randomId(bytes = 16): string {
  const b = new Uint8Array(bytes);
  crypto.getRandomValues(b);
  return b64uEncode(b);
}
