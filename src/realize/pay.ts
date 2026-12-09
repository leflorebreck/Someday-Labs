// ─────────────────────────────────────────────────────────────
// PAYMENTS — the browser half. Talks only to /api/imagine/pay/*;
// no credential ever reaches the page. Every charge goes through
// chargeKind → the returned intent must carry the QUOTED amount
// or the caller refuses it (the Purchase bar: charged === quoted).
// ─────────────────────────────────────────────────────────────

import type { OrderRecord, PaymentRef } from './orders.ts';

export interface PayConfig {
  mode: 'test';
  provider: 'stripe-test' | 'simulated-test';
  publishableKey: string | null;
  simulated: boolean;
}

async function post(path: string, body: unknown): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  try {
    const r = await fetch(path, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });
    const data = await r.json().catch(() => ({})) as Record<string, unknown>;
    return { ok: r.ok, status: r.status, data };
  } catch (e) {
    return { ok: false, status: 0, data: { error: `payment service unreachable — ${(e as Error).message}` } };
  }
}

export async function payConfig(): Promise<PayConfig | null> {
  try {
    const r = await fetch('/api/imagine/pay/config', { signal: AbortSignal.timeout(10000) });
    if (!r.ok) return null;
    const d = await r.json() as PayConfig;
    return d.mode === 'test' ? d : null;
  } catch { return null; }
}

/** create + confirm a test-mode intent, then reconcile through the
    webhook path (a real code path — simulated events are validated
    server-side; Stripe events are signature-verified). */
export async function chargeKind(order: OrderRecord, kind: 'deposit' | 'balance'): Promise<{ payment?: PaymentRef; error?: string }> {
  const amountCents = kind === 'deposit' ? order.quote.depositCents : order.quote.balanceCents;
  const r = await post('/api/imagine/pay/intent', {
    orderId: order.orderId, kind, amountCents, currency: order.quote.currency,
    frozenHash: order.stateHash,
    description: `someday ${kind} — ${order.label} r${order.revision}`,
  });
  if (!r.ok) return { error: String(r.data.error ?? `HTTP ${r.status}`) };
  const id = String(r.data.id ?? ''), status = String(r.data.status ?? '');
  const charged = Number(r.data.amount);
  if (!id || charged !== amountCents)
    return { error: `charge mismatched the quote — ${charged}¢ vs ${amountCents}¢` };

  // webhook reconciliation — the event is the confirmation path;
  // an event the server doesn't know is a hard failure
  const w = await post('/api/imagine/pay/webhook', {
    type: 'payment_intent.succeeded',
    data: { object: { id, amount: amountCents } },
  });
  if (w.ok && w.data.received && (w.data.event as { amount?: number })?.amount === amountCents) {
    return { payment: { id, amountCents, status: 'succeeded', provider: String(r.data.provider ?? 'test') } };
  }
  // webhook path unavailable → verify directly against the intent
  const s = await post('/api/imagine/pay/status', { id });
  if (s.ok && s.data.status === 'succeeded' && Number(s.data.amount) === amountCents)
    return { payment: { id, amountCents, status: 'succeeded', provider: String(r.data.provider ?? 'test') } };
  return { error: `charge ${id} is "${status}" — not captured` };
}

/** maker payout — a Connect transfer when configured; a 503 (no
    account) still lets the caller record the payout on the ledger,
    honestly without a transfer ref. */
export async function releaseMakerPayout(order: OrderRecord): Promise<{ payment?: PaymentRef; ledgerOnly?: boolean; error?: string }> {
  const r = await post('/api/imagine/pay/payout', {
    orderId: order.orderId, amountCents: order.quote.subtotalCents, makerId: order.quote.makerId,
  });
  if (r.ok && typeof r.data.id === 'string')
    return { payment: { id: String(r.data.id), amountCents: Number(r.data.amount), status: 'paid', provider: String(r.data.provider ?? 'test') } };
  if (r.status === 503) return { ledgerOnly: true };
  return { error: String(r.data.error ?? `HTTP ${r.status}`) };
}
