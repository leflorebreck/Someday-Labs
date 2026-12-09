// ─────────────────────────────────────────────────────────────
// ORDERS — an order is a revision (contract 4). Approval freezes
// the revision (state hash + full state snapshot), the deposit is
// taken, and every later step is a ledger event against that
// frozen fingerprint. The reducer is pure; the store is
// device-local like the idea store — no backend is claimed.
// ─────────────────────────────────────────────────────────────

import type { IdeaState } from '../idea/types.ts';
import type { Quote } from './quote.ts';
import { PAYOUT_GRACE_DAYS } from '../data/makers.ts';

export type OrderStatus =
  | 'deposit_pending'     // approved, charge outstanding
  | 'making'              // deposit captured — the maker builds to the hash
  | 'proof_submitted'     // maker photo uploaded; buyer reviews the overlay
  | 'balance_pending'     // proof approved, balance charge outstanding
  | 'paid'                // balance captured — ready to ship
  | 'shipped'             // maker marked it shipped
  | 'delivered'           // buyer confirmed, or carrier marked delivered
  | 'payout_released';    // maker paid — terminal

export interface LedgerEvent {
  at: string;                    // ISO timestamp
  kind: OrderStatus | 'quoted';
  amountCents?: number;
  ref?: string;                  // payment intent / transfer id
  note?: string;
}

export interface PaymentRef { id: string; amountCents: number; status: string; provider: string }

export interface OrderRecord {
  orderId: string;
  ideaId: string; branchId: string;
  /** the frozen revision — the maker builds to this state hash.
      The live idea can move on; the order cannot (contract 4). */
  revision: number;
  stateHash: string;
  template: string;
  label: string;
  /** the full frozen design — exports, the proof ghost and the
      provenance card all derive from this snapshot */
  state: IdeaState;
  quote: Quote;
  status: OrderStatus;
  ledger: LedgerEvent[];
  payment: { deposit?: PaymentRef; balance?: PaymentRef; payout?: PaymentRef };
  proof?: { photoDataUrl: string; submittedAt: string };
  deliveredAt?: string;          // set when status hits delivered
  deliveredVia?: 'buyer' | 'carrier';
  createdAt: string;
  updatedAt: string;
}

const now = () => new Date().toISOString();

export function createOrder(args: {
  ideaId: string; branchId: string; revision: number; stateHash: string;
  state: IdeaState; label: string; quote: Quote;
}): OrderRecord {
  const at = now();
  return {
    orderId: `ord_${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`,
    ideaId: args.ideaId, branchId: args.branchId,
    revision: args.revision, stateHash: args.stateHash,
    template: args.state.template, label: args.label,
    state: JSON.parse(JSON.stringify(args.state)) as IdeaState,
    quote: args.quote,
    status: 'deposit_pending',
    ledger: [{ at, kind: 'quoted', amountCents: args.quote.totalCents, note: `revision ${args.revision} frozen — ${args.stateHash}` }],
    payment: {},
    createdAt: at, updatedAt: at,
  };
}

/** strict ledger transitions — an event that doesn't belong is
    rejected, never half-applied (same contract as edits). Amounts
    must equal the quote: charge ≠ quote refuses. */
export function advance(o: OrderRecord, ev: {
  kind: 'deposit' | 'making' | 'proof' | 'proof_approved' | 'balance' | 'shipped' | 'delivered' | 'payout';
  payment?: PaymentRef; photoDataUrl?: string; via?: 'buyer' | 'carrier';
}, at?: string): { order?: OrderRecord; error?: string } {
  const t = at ?? now();
  const push = (status: OrderStatus, note?: string): OrderRecord => ({
    ...o, status, updatedAt: t,
    ledger: [...o.ledger, { at: t, kind: status, amountCents: ev.payment?.amountCents, ref: ev.payment?.id, note }],
  });
  switch (ev.kind) {
    case 'deposit': {
      if (o.status !== 'deposit_pending') return { error: `deposit doesn't belong at "${o.status}"` };
      if (!ev.payment || ev.payment.status !== 'succeeded') return { error: 'deposit charge did not succeed' };
      if (ev.payment.amountCents !== o.quote.depositCents)
        return { error: `charged ${ev.payment.amountCents}¢ ≠ quoted deposit ${o.quote.depositCents}¢ — refusing` };
      const next = push('making', `deposit ${ev.payment.id}`);
      next.payment.deposit = ev.payment;
      return { order: next };
    }
    case 'proof': {
      if (o.status !== 'making') return { error: `proof doesn't belong at "${o.status}"` };
      if (!ev.photoDataUrl?.startsWith('data:image/')) return { error: 'a real photo file is required' };
      const next = push('proof_submitted', 'maker photo submitted for the proof check');
      next.proof = { photoDataUrl: ev.photoDataUrl, submittedAt: t };
      return { order: next };
    }
    case 'proof_approved': {
      if (o.status !== 'proof_submitted') return { error: `approval doesn't belong at "${o.status}"` };
      return { order: push('balance_pending', 'buyer approved the proof') };
    }
    case 'balance': {
      if (o.status !== 'balance_pending') return { error: `balance doesn't belong at "${o.status}"` };
      if (!ev.payment || ev.payment.status !== 'succeeded') return { error: 'balance charge did not succeed' };
      if (ev.payment.amountCents !== o.quote.balanceCents)
        return { error: `charged ${ev.payment.amountCents}¢ ≠ quoted balance ${o.quote.balanceCents}¢ — refusing` };
      const next = push('paid', `balance ${ev.payment.id}`);
      next.payment.balance = ev.payment;
      return { order: next };
    }
    case 'shipped': {
      if (o.status !== 'paid') return { error: `shipping doesn't belong at "${o.status}"` };
      return { order: push('shipped', 'maker marked the piece shipped') };
    }
    case 'delivered': {
      if (o.status !== 'shipped') return { error: `delivery doesn't belong at "${o.status}"` };
      const next = push('delivered', ev.via === 'carrier' ? 'carrier marked delivered' : 'buyer confirmed delivery');
      next.deliveredAt = t;
      next.deliveredVia = ev.via ?? 'buyer';
      return { order: next };
    }
    case 'payout': {
      if (o.status !== 'delivered' && o.status !== 'payout_released') return { error: `payout doesn't belong at "${o.status}"` };
      if (o.status === 'payout_released') return { order: o };
      if (!payoutDue(o, new Date(t))) return { error: 'payout is not due — delivery confirmed or carrier-delivered +7 days first' };
      const next = push('payout_released', `maker payout${ev.payment?.id ? ` ${ev.payment.id}` : ''} — ${o.quote.subtotalCents}¢ to ${o.quote.maker}`);
      if (ev.payment) next.payment.payout = ev.payment;
      return { order: next };
    }
  }
  return { error: 'unknown ledger event' };
}

/** "the maker is paid when delivery is confirmed or 7 days after
    the carrier marks it delivered, whichever comes first" */
export function payoutDue(o: OrderRecord, nowDate = new Date()): boolean {
  if (o.status !== 'delivered') return false;
  if (o.deliveredVia === 'buyer') return true;
  if (o.deliveredVia === 'carrier' && o.deliveredAt)
    return nowDate.getTime() >= new Date(o.deliveredAt).getTime() + PAYOUT_GRACE_DAYS * 86400e3;
  return false;
}

// ── device-local store — same honesty contract as the idea store ──
const KEY = 'someday.orders.v1';

function readAll(): OrderRecord[] {
  try {
    const raw = localStorage.getItem(KEY);
    const o = raw ? JSON.parse(raw) : [];
    return Array.isArray(o) ? o : [];
  } catch { return []; }
}

export function listOrders(ideaId?: string): OrderRecord[] {
  const all = readAll();
  return ideaId ? all.filter((o) => o.ideaId === ideaId) : all;
}

export function loadOrder(orderId: string): OrderRecord | null {
  return readAll().find((o) => o.orderId === orderId) ?? null;
}

export function saveOrder(order: OrderRecord): boolean {
  try {
    const all = readAll().filter((o) => o.orderId !== order.orderId);
    all.push(order);
    localStorage.setItem(KEY, JSON.stringify(all));
    return true;
  } catch { return false; }
}

/** the order covering a design revision — used to keep the frozen
    fingerprint straight when the live idea has moved on */
export function orderForRevision(ideaId: string, revision: number): OrderRecord | null {
  return listOrders(ideaId).find((o) => o.revision === revision) ?? null;
}
