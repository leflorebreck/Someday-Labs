// ─────────────────────────────────────────────────────────────
// DELIVERED — the provenance link. A physical piece ships with a
// card whose QR opens the FROZEN design: the payload carries the
// frozen IdeaState itself (the doc, not a picture of it) plus the
// order's recorded hash. The viewer recompiles the design and
// verifies the hash — a tampered payload can't pass.
//
// Payload is intentionally slim (the IdeaState, not the world or
// the revision graph) so the URL fits a real QR code.
// ─────────────────────────────────────────────────────────────

import { deflate, inflate } from 'pako';
import { renderSVG } from 'uqr';
import type { IdeaState } from '../idea/types.ts';
import { stateHash } from '../idea/apply.ts';
import type { OrderRecord } from './orders.ts';

const b64u = {
  enc: (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)),
};

export interface DeliveredMeta {
  orderId: string; maker: string; deliveredAt: string; shipBy: string;
  priceCents: number; currency: string;
}
export interface DeliveredPayload {
  v: 1; t: string;
  m: DeliveredMeta;
  s: IdeaState;                 // the frozen design itself
  h: string;                    // its state hash — verified on open
}

export function encodeDelivered(order: OrderRecord, title: string): string {
  const p: DeliveredPayload = {
    v: 1, t: title,
    m: {
      orderId: order.orderId, maker: order.quote.maker,
      deliveredAt: order.deliveredAt ?? order.updatedAt, shipBy: order.quote.shipBy,
      priceCents: order.quote.totalCents, currency: order.quote.currency,
    },
    s: order.state,
    h: order.stateHash,
  };
  return b64u.enc(deflate(JSON.stringify(p)));
}

export interface DecodedDelivered { ok: boolean; reason?: string; payload?: DeliveredPayload; hashOk?: boolean }
export function decodeDelivered(s: string): DecodedDelivered {
  let p: DeliveredPayload;
  try { p = JSON.parse(new TextDecoder().decode(inflate(b64u.dec(s)))) as DeliveredPayload; }
  catch { return { ok: false, reason: 'the link is truncated or corrupt' }; }
  if (p.v !== 1 || !p.s || typeof p.s !== 'object' || !p.m?.orderId)
    return { ok: false, reason: 'not a provenance payload' };
  // verify the frozen design against the hash the order recorded —
  // a hand-edited payload fails here, honestly
  const hashOk = stateHash(p.s) === p.h;
  return { ok: true, payload: p, hashOk };
}

/** the card's QR — a real scannable code (uqr, EC level M for print). */
export function qrSvg(url: string): { svg?: string; error?: string } {
  try {
    return {
      svg: renderSVG(url, { ecc: 'M', border: 2, pixelSize: 4, blackColor: '#0B0B0D', whiteColor: '#F6F4EF' }),
    };
  } catch (e) {
    return { error: `link too long for a QR — ${(e as Error).message}` };
  }
}
