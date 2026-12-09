// ─────────────────────────────────────────────────────────────
// PAYMENTS — server side of the purchase flow (Master Phase 4
// §10, rule 9: test mode only — never a live key, never a real
// charge).
//
//   provider resolution (env only):
//     STRIPE_SECRET_KEY = sk_test_*  → 'stripe-test'   real Stripe
//                                                    test-mode API
//     STRIPE_SECRET_KEY = sk_live_*  → refused loudly — never live
//     unset                          → 'simulated-test' — a
//       deterministic, clearly-labeled simulated charge so every
//       money path still completes end to end in test mode.
//
// The browser talks to /api/imagine/pay/*; the credential never
// reaches the page. Handlers are pure (env + injectable Stripe
// client) — vite.config mounts thin wrappers and tests drive them
// directly. Amounts always echo the request back so the client
// can assert charge === quote.
// ─────────────────────────────────────────────────────────────

export interface PayEnv {
  STRIPE_SECRET_KEY?: string;
  STRIPE_PUBLISHABLE_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_MAKER_ACCOUNT?: string;      // acct_* destination for payouts (test)
}
export interface Reply { status: number; body: unknown }

export type PayProvider = 'stripe-test' | 'simulated-test' | 'refused-live' | 'none';

export function payProvider(env: PayEnv): PayProvider {
  const k = env.STRIPE_SECRET_KEY ?? '';
  if (k.startsWith('sk_live_')) return 'refused-live';
  if (k.startsWith('sk_test_')) return 'stripe-test';
  return 'simulated-test';
}

const fnv = (s: string) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
};

interface IntentBody {
  orderId?: string; kind?: string; amountCents?: number; currency?: string;
  frozenHash?: string; description?: string;
}
interface PayoutBody { orderId?: string; amountCents?: number; makerId?: string; connectAccount?: string }

/** minimal surface of the Stripe client the handlers use — lets
    tests inject a fake without touching the network */
export interface StripeLike {
  paymentIntents: {
    create(a: Record<string, unknown>): Promise<{ id: string; status: string; amount: number }>;
    retrieve(id: string): Promise<{ id: string; status: string; amount: number }>;
  };
  transfers: {
    create(a: Record<string, unknown>): Promise<{ id: string; amount: number }>;
  };
  webhooks: {
    constructEvent(raw: string, sig: string, secret: string): { type: string; data: { object: { id?: string; amount?: number } } };
  };
}

export function createPayHandlers(env: PayEnv, deps: { stripe?: StripeLike } = {}) {
  const provider = payProvider(env);
  let stripe: StripeLike | null = deps.stripe ?? null;
  const getStripe = async (): Promise<StripeLike> => {
    if (!stripe) {
      const { default: Stripe } = await import('stripe');
      stripe = new Stripe(env.STRIPE_SECRET_KEY!) as unknown as StripeLike;
    }
    return stripe;
  };
  // simulated intents/transfers — deterministic ids, clearly sim_,
  // in-memory for the server session (test mode, not a ledger)
  const simIntents = new Map<string, { id: string; status: string; amount: number; metadata: Record<string, string> }>();
  const simTransfers = new Map<string, { id: string; amount: number }>();
  const secret = () => env.STRIPE_SECRET_KEY ?? '';
  const redact = (s: string) => s.replaceAll(secret(), '[redacted]');
  const liveRefusal = (): Reply => ({
    status: 503,
    body: { error: 'a live Stripe key is configured — this build never touches live mode. Set an sk_test_ key or remove it.' },
  });

  const config = async (): Promise<Reply> => {
    if (provider === 'refused-live') return liveRefusal();
    const publishable = env.STRIPE_PUBLISHABLE_KEY ?? '';
    return {
      status: 200,
      body: {
        mode: 'test',
        provider,
        configured: provider === 'stripe-test' || provider === 'simulated-test',
        publishableKey: publishable.startsWith('pk_test_') ? publishable : null,
        simulated: provider === 'simulated-test',
      },
    };
  };

  const intent = async (body: IntentBody): Promise<Reply> => {
    if (provider === 'refused-live') return liveRefusal();
    if (typeof body.orderId !== 'string' || !/^[\w-]{4,64}$/.test(body.orderId))
      return { status: 400, body: { error: 'orderId required' } };
    if (body.kind !== 'deposit' && body.kind !== 'balance')
      return { status: 400, body: { error: 'kind must be deposit or balance' } };
    const amount = body.amountCents;
    if (!Number.isInteger(amount) || (amount as number) <= 0 || (amount as number) > 1e9)
      return { status: 400, body: { error: 'amountCents must be a positive integer' } };
    const currency = body.currency === 'usd' ? 'usd' : null;
    if (!currency) return { status: 400, body: { error: 'currency usd only' } };
    const idem = `${body.orderId}:${body.kind}`;
    const metadata = {
      orderId: body.orderId, kind: body.kind, frozenHash: String(body.frozenHash ?? ''),
      mode: 'test',
    };

    if (provider === 'simulated-test') {
      // a simulated test charge — deterministic id, always succeeds,
      // honestly labeled; the amount echoes the request verbatim so
      // charge === quote is checkable
      const existing = simIntents.get(idem);
      if (existing) return { status: 200, body: { ...existing, provider, simulated: true } };
      const intent = {
        id: `pi_sim_${fnv(`${idem}:${amount}:${metadata.frozenHash}`)}`,
        status: 'succeeded', amount: amount as number, metadata,
      };
      simIntents.set(idem, intent);
      return { status: 200, body: { ...intent, provider, simulated: true } };
    }

    try {
      const s = await getStripe();
      const pi = await s.paymentIntents.create({
        amount, currency, confirm: true,
        payment_method: 'pm_card_visa',            // Stripe test-mode payment method
        payment_method_types: ['card'],
        description: body.description?.slice(0, 200) ?? `someday ${body.kind} ${body.orderId}`,
        metadata,
      });
      return { status: 200, body: { id: pi.id, status: pi.status, amount: pi.amount, provider } };
    } catch (e) {
      return { status: 502, body: { error: redact(`payment service — ${(e as Error).message}`) } };
    }
  };

  const status = async (id: string): Promise<Reply> => {
    if (provider === 'refused-live') return liveRefusal();
    if (!/^[\w-]{6,80}$/.test(id)) return { status: 400, body: { error: 'invalid payment id' } };
    if (provider === 'simulated-test') {
      const hit = [...simIntents.values()].find((p) => p.id === id);
      return hit
        ? { status: 200, body: { ...hit, provider, simulated: true } }
        : { status: 404, body: { error: 'unknown simulated payment intent' } };
    }
    try {
      const s = await getStripe();
      const pi = await s.paymentIntents.retrieve(id);
      return { status: 200, body: { id: pi.id, status: pi.status, amount: pi.amount, provider } };
    } catch (e) {
      return { status: 502, body: { error: redact(`payment service — ${(e as Error).message}`) } };
    }
  };

  /** a real webhook path: Stripe events are signature-verified when
      the SDK is active; in simulated mode the JSON event itself is
      validated — same shape, honest about who sent it. */
  const webhook = async (raw: string, signature?: string): Promise<Reply> => {
    if (provider === 'refused-live') return liveRefusal();
    if (provider === 'stripe-test') {
      const secret = env.STRIPE_WEBHOOK_SECRET;
      if (!secret || !signature) return { status: 400, body: { error: 'webhook requires a signature + STRIPE_WEBHOOK_SECRET' } };
      try {
        const s = await getStripe();
        const ev = s.webhooks.constructEvent(raw, signature, secret);
        return {
          status: 200,
          body: {
            received: true, provider,
            event: { type: ev.type, paymentIntentId: ev.data?.object?.id ?? null, amount: ev.data?.object?.amount ?? null },
          },
        };
      } catch (e) {
        return { status: 400, body: { error: redact(`webhook signature failed — ${(e as Error).message}`) } };
      }
    }
    let ev: { type?: string; data?: { object?: { id?: string; amount?: number } } };
    try { ev = JSON.parse(raw) } catch { return { status: 400, body: { error: 'invalid webhook body' } }; }
    if (ev.type !== 'payment_intent.succeeded' || typeof ev.data?.object?.id !== 'string')
      return { status: 400, body: { error: 'expected a payment_intent.succeeded event' } };
    const known = [...simIntents.values()].find((p) => p.id === ev.data!.object!.id);
    if (!known) return { status: 404, body: { error: 'event for an intent this server never created' } };
    return {
      status: 200,
      body: {
        received: true, provider, simulated: true,
        event: { type: ev.type, paymentIntentId: known.id, amount: known.amount },
      },
    };
  };

  /** maker payout — a Stripe Connect transfer when a test account is
      configured; otherwise an honest refusal so the caller records
      the payout on the ledger without a transfer ref. */
  const payout = async (body: PayoutBody): Promise<Reply> => {
    if (provider === 'refused-live') return liveRefusal();
    if (typeof body.orderId !== 'string' || !/^[\w-]{4,64}$/.test(body.orderId))
      return { status: 400, body: { error: 'orderId required' } };
    const amount = body.amountCents;
    if (!Number.isInteger(amount) || (amount as number) <= 0 || (amount as number) > 1e9)
      return { status: 400, body: { error: 'amountCents must be a positive integer' } };

    if (provider === 'simulated-test') {
      const existing = simTransfers.get(body.orderId);
      if (existing) return { status: 200, body: { ...existing, provider, simulated: true } };
      const tr = { id: `tr_sim_${fnv(`${body.orderId}:${amount}`)}`, amount: amount as number };
      simTransfers.set(body.orderId, tr);
      return { status: 200, body: { ...tr, provider, simulated: true } };
    }
    const dest = env.STRIPE_MAKER_ACCOUNT || body.connectAccount;
    if (!dest || !/^acct_/.test(dest))
      return { status: 503, body: { error: 'no maker Connect account configured — record the payout on the ledger only' } };
    try {
      const s = await getStripe();
      const tr = await s.transfers.create({
        amount, currency: 'usd', destination: dest,
        metadata: { orderId: body.orderId, maker: String(body.makerId ?? ''), mode: 'test' },
      });
      return { status: 200, body: { id: tr.id, amount: tr.amount, provider } };
    } catch (e) {
      return { status: 502, body: { error: redact(`payout service — ${(e as Error).message}`) } };
    }
  };

  return { config, intent, status, webhook, payout };
}
