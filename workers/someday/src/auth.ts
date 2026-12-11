// ─────────────────────────────────────────────────────────────
// AUTH — passwordless magic links + signed session cookies.
//
//   POST /api/auth/magic   → token (purpose 'magic', 15 min)
//                            emailed as /api/auth/verify?token=
//   GET  /api/auth/verify  → upsert account, create session row,
//                            Set-Cookie: someday_session=id.sig
//   session check          → cookie → sig verify → D1 session row
//                            (revocable, expiring)
//
// HMAC domain separation: magic tokens sign 'magic:<body>',
// session cookies sign 'session:<id>' — one cannot be replayed
// as the other. AUTH_SECRET is the only key; rotation kills all
// outstanding tokens and cookies (sessions die with their rows).
// ─────────────────────────────────────────────────────────────

import { hmacSign, randomId, safeEqualHex, signToken, verifyToken } from './crypto';

export const MAGIC_TTL_MS = 15 * 60 * 1000;            // link lives 15 min
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // session lives 30 d
export const SESSION_COOKIE = 'someday_session';

export const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

export interface MagicToken {
  purpose: 'magic';
  email: string;
  exp: number;
  n: string; // nonce — keeps tokens unique for replay logging later
  [key: string]: unknown;
}

export function createMagicToken(email: string, secret: string, now = Date.now()): Promise<string> {
  return signToken({ purpose: 'magic', email: email.toLowerCase(), exp: now + MAGIC_TTL_MS, n: randomId(8) }, secret);
}

export async function verifyMagicToken(token: string, secret: string, now = Date.now()): Promise<{ email: string } | null> {
  const p = await verifyToken<MagicToken>(token, 'magic', secret, now);
  return p && EMAIL_RE.test(p.email) ? { email: p.email } : null;
}

// ── sessions ─────────────────────────────────────────────────

export function newSessionId(): string {
  return randomId(24);
}

export async function signSessionId(id: string, secret: string): Promise<string> {
  return hmacSign(secret, `session:${id}`);
}

/** Cookie value: `id.sig`. Signature proves the id was minted
    here; the D1 row proves it is still live. */
export async function sealSessionCookie(id: string, secret: string): Promise<string> {
  return `${id}.${await signSessionId(id, secret)}`;
}

export async function unsealSessionCookie(value: string, secret: string): Promise<string | null> {
  const dot = value.lastIndexOf('.');
  if (dot <= 0) return null;
  const id = value.slice(0, dot);
  const sig = value.slice(dot + 1);
  return safeEqualHex(sig, await signSessionId(id, secret)) ? id : null;
}

export function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

/** Set-Cookie header value. Secure+HttpOnly+SameSite=Lax. */
export function sessionSetCookie(sealed: string, maxAgeSec: number): string {
  return `${SESSION_COOKIE}=${sealed}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSec}`;
}

export function sessionClearCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}
