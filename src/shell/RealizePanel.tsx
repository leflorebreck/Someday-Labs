// ─────────────────────────────────────────────────────────────
// REALIZE — the purchase + export sheet (Master Phase 4 §10).
// Only Makeable builds ever reach the quote — the caller gates on
// the accuracy label, and the panel re-checks so a grounded or
// sketch build can never be ordered. Test mode throughout: the
// charge amounts are the quote's amounts or nothing lands.
// ─────────────────────────────────────────────────────────────

import { useEffect, useMemo, useRef, useState } from 'react';
import type { WorldState } from '../core/types';
import type { IdeaDoc } from '../idea/apply';
import { headOf } from '../idea/apply';
import { ideaToWorld } from '../idea/compile';
import { emptyWorld } from '../core/world';
import { TEMPLATES } from '../idea/templates';
import { quoteFor, money, fmtDate } from '../realize/quote';
import {
  createOrder, advance, listOrders, saveOrder, payoutDue,
  type OrderRecord,
} from '../realize/orders';
import { exportBundle, exportsFor, noteExport } from '../realize/exports';
import { silhouetteOf } from '../realize/exports';
import { payConfig, chargeKind, releaseMakerPayout, type PayConfig } from '../realize/pay';
import { encodeDelivered, qrSvg } from '../realize/delivered';
import { Btn, Chip, Drawer } from './kit';
import { PriceBlock, Guarantee, OrderTracker, BeforeAfter, QuietLink, Readback } from './components';
import { toast } from './toast';
import * as I from './icons';

const STAGE: Record<OrderRecord['status'], number> = {
  deposit_pending: 0, making: 2, proof_submitted: 3, balance_pending: 3,
  paid: 3, shipped: 4, delivered: 4, payout_released: 4,
};

export function RealizePanel({ world, doc, open, orderable, onClose }: {
  world: WorldState;
  doc: IdeaDoc;
  open: boolean;
  /** derived from the accuracy label by the caller — the panel
      never asserts orderability on its own (contract: only
      Makeable builds reach a price) */
  orderable: boolean;
  onClose: () => void;
}) {
  const idea = headOf(doc).state;
  const [, setTick] = useState(0);
  const refresh = () => setTick((t) => t + 1);
  const [pay, setPay] = useState<PayConfig | null>(null);
  const [busy, setBusy] = useState(false);
  const [exportsOpen, setExportsOpen] = useState(false);
  const [ghost, setGhost] = useState<{ id: string; d: string; wMm: number; hMm: number } | null>(null);
  const [ghostScale, setGhostScale] = useState(0.9);
  const photoRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (open) void payConfig().then(setPay); }, [open]);

  // the label gates the quote — a grounded/twin/sketch build gets
  // exports only, never a price
  const quote = useMemo(() => (orderable ? quoteFor(idea, world) : null), [orderable, idea, world]);
  const orders = listOrders(idea.ideaId);
  const order = orders.find((o) => o.revision === idea.revision) ?? orders[0] ?? null;
  const currentHash = world.idea?.stateHash ?? '';
  const movedOn = order ? order.stateHash !== currentHash : false;

  // the proof ghost is the FROZEN design's front silhouette — never
  // the live idea, which may have moved on
  useEffect(() => {
    if (!order || order.status !== 'proof_submitted') return;
    let live = true;
    const frozen = ideaToWorld(order.state, emptyWorld());
    void silhouetteOf(frozen, 'front').then((g) => { if (live && g) setGhost({ id: order.orderId, ...g }); });
    return () => { live = false; };
  }, [order]);
  const ghostFor = ghost && ghost.id === order?.orderId ? ghost : null;

  const persist = (o: OrderRecord | undefined, err?: string) => {
    if (err) { toast(err, { tone: 'warn' }); return false; }
    if (!o) return false;
    saveOrder(o); refresh();
    return true;
  };

  const approveAndDeposit = async () => {
    if (!quote || !world.idea) return;
    setBusy(true);
    try {
      const o = createOrder({
        ideaId: idea.ideaId, branchId: idea.branchId, revision: idea.revision,
        stateHash: currentHash, state: idea, label: world.subject ?? TEMPLATES[idea.template].label, quote,
      });
      const { payment, error } = await chargeKind(o, 'deposit');
      if (!payment) { saveOrder(o); refresh(); toast(`Deposit not taken — ${error ?? 'charge failed'}`, { tone: 'warn' }); return; }
      const r = advance(o, { kind: 'deposit', payment });
      if (persist(r.order, r.error)) toast(`Deposit taken — ${money(payment.amountCents)} · revision ${o.revision} frozen at ${o.stateHash}`);
    } finally { setBusy(false); }
  };

  const chargeBalance = async (o: OrderRecord) => {
    setBusy(true);
    try {
      const { payment, error } = await chargeKind(o, 'balance');
      if (!payment) { toast(`Balance not taken — ${error ?? 'charge failed'}`, { tone: 'warn' }); return; }
      const r = advance(o, { kind: 'balance', payment });
      if (persist(r.order, r.error)) toast(`Balance charged — ${money(payment.amountCents)}. ${o.label} goes to the maker's bench.`);
    } finally { setBusy(false); }
  };

  const act = (o: OrderRecord, ev: Parameters<typeof advance>[1], done?: string) => {
    const r = advance(o, ev);
    if (persist(r.order, r.error) && done) toast(done);
  };

  const deliver = async (o: OrderRecord, via: 'buyer' | 'carrier') => {
    const r = advance(o, { kind: 'delivered', via });
    if (!persist(r.order, r.error)) return;
    // buyer confirmation pays the maker right away (§10) — the
    // carrier path waits the 7-day window (releasePayouts checks)
    if (via === 'buyer' && payoutDue(r.order!)) await releasePayout(r.order!);
  };

  const releasePayout = async (o: OrderRecord) => {
    setBusy(true);
    try {
      const { payment, ledgerOnly, error } = await releaseMakerPayout(o);
      if (error) { toast(error, { tone: 'warn' }); return; }
      const r = advance(o, { kind: 'payout', payment });
      if (persist(r.order, r.error))
        toast(ledgerOnly
          ? `Payout recorded — ${money(o.quote.subtotalCents)} to ${o.quote.maker} (no Connect account configured)`
          : `Maker paid — ${money(o.quote.subtotalCents)} to ${o.quote.maker}`);
    } finally { setBusy(false); }
  };

  const onProofPhoto = (f: File, o: OrderRecord) => {
    if (!f.type.startsWith('image/')) { toast('That file is not an image', { tone: 'warn' }); return; }
    const rd = new FileReader();
    rd.onload = () => act(o, { kind: 'proof', photoDataUrl: String(rd.result) });
    rd.onerror = () => toast("Couldn't read that photo", { tone: 'warn' });
    rd.readAsDataURL(f);
  };

  const exportAll = async () => {
    if (!world.idea) return;
    setBusy(true);
    try {
      const files = await exportBundle(idea, world);
      for (const f of files) {
        const a = document.createElement('a');
        a.href = `data:${f.mime},${encodeURIComponent(f.text)}`;
        a.download = f.name; a.click();
      }
      noteExport(idea.ideaId, idea.revision, currentHash, files.map((f) => f.kind));
      toast(`${files.length} artifacts exported — stamped r${idea.revision} · ${currentHash}`);
    } catch (e) {
      toast(`Export failed — ${(e as Error).message}`, { tone: 'warn' });
    } finally { setBusy(false); }
  };

  const orderLabel = order ? `${order.label} · order ${order.orderId}` : '';

  return (
    <Drawer open={open} title={<span>Make it real <small className="quiet-tag">test mode</small></span>} onClose={onClose} wide>
      <input ref={photoRef} type="file" accept="image/*" hidden aria-hidden="true" tabIndex={-1}
        onChange={(e) => { const f = e.target.files?.[0]; if (f && order) onProofPhoto(f, order); e.target.value = ''; }} />

      {/* provider honesty — which test-mode payment path is live.
          Only shown when ordering is actually possible. */}
      {orderable && <div className="realize-paymode">
        {pay === null
          ? <Chip tone="warn">payments unreachable</Chip>
          : pay.provider === 'stripe-test'
            ? <Chip tone="ok">Stripe · test keys · no real money</Chip>
            : <Chip tone="warn">simulated test provider — no Stripe key set, no real money</Chip>}
      </div>}

      {!order && quote && (
        <section className="realize-quote">
          <PriceBlock amount={quote.totalCents / 100} shipBy={fmtDate(quote.shipBy)}
            note={`deposit ${money(quote.depositCents)} on approval · ${quote.maker}`} />
          <div className="quote-lines">
            {quote.lines.map((l) => <div key={l.label} className="quote-line"><span>{l.label}</span><b>{money(l.cents)}</b></div>)}
            <div className="quote-line"><span>platform fee — Starter plan, {quote.feePct}%</span><b>{money(quote.feeCents)}</b></div>
            <div className="quote-line total"><span>total</span><b>{money(quote.totalCents)}</b></div>
          </div>
          <Guarantee>
            Approval freezes revision {idea.revision} (hash {currentHash}). The piece is checked
            against the frozen design before the {money(quote.balanceCents)} balance is charged.
          </Guarantee>
          <button className="btn commitment" disabled={busy || pay === null}
            onClick={() => void approveAndDeposit()}>
            Approve design & pay deposit — {money(quote.depositCents)}
          </button>
          <p className="quiet-note">test mode — the charge is simulated or runs on Stripe test keys; no real money moves.</p>
        </section>
      )}

      {order && (
        <section className="realize-order">
          <OrderTracker current={STAGE[order.status]} />
          <Readback tone={movedOn ? 'warn' : undefined}>
            {movedOn
              ? `the idea moved to r${idea.revision} — this order is frozen at r${order.revision} · ${order.stateHash}`
              : `frozen at revision ${order.revision} · ${order.stateHash}`}
          </Readback>
          <p className="quiet-tag">{orderLabel} · {order.quote.maker} · ships by {fmtDate(order.quote.shipBy)}</p>

          {order.status === 'deposit_pending' && (
            <Btn variant="primary" loading={busy} onClick={() => {
              void (async () => {
                setBusy(true);
                try {
                  const { payment, error } = await chargeKind(order, 'deposit');
                  if (!payment) { toast(`Deposit not taken — ${error}`, { tone: 'warn' }); return; }
                  const r = advance(order, { kind: 'deposit', payment });
                  persist(r.order, r.error);
                } finally { setBusy(false); }
              })();
            }}>Pay deposit — {money(order.quote.depositCents)}</Btn>
          )}

          {order.status === 'making' && (
            <div className="maker-bench">
              <p className="quiet-note">Maker bench — photograph the finished piece beside a calibration card, then upload it for the proof check.</p>
              <Btn variant="secondary" onClick={() => photoRef.current?.click()}><I.ICamera /> Upload proof photo</Btn>
            </div>
          )}

          {order.status === 'proof_submitted' && order.proof && (
            <div className="proof-check">
              <BeforeAfter
                before={<img className="proof-img" src={order.proof.photoDataUrl} alt="maker photo of the finished piece" />}
                after={<div className="proof-photo">
                  <img className="proof-img" src={order.proof.photoDataUrl} alt="" />
                  {ghostFor && <svg className="proof-ghost" viewBox={`0 0 ${ghostFor.wMm} ${ghostFor.hMm}`}
                    preserveAspectRatio="xMidYMid meet" style={{ width: `${ghostScale * 100}%` }}>
                    <path d={ghostFor.d} />
                  </svg>}
                </div>}
                beforeLabel="photo" afterLabel="+ frozen design" />
              <input type="range" className="ghost-scale" min={0.4} max={1.4} step={0.05} value={ghostScale}
                onChange={(e) => setGhostScale(+e.target.value)} aria-label="Ghost overlay scale" />
              <p className="quiet-note">the ghost is the frozen design's front silhouette — slide to compare, scale to align. Approval charges the {money(order.quote.balanceCents)} balance.</p>
              <button className="btn commitment" disabled={busy}
                onClick={() => { const r = advance(order, { kind: 'proof_approved' }); if (persist(r.order, r.error)) void chargeBalance(r.order!); }}>
                Approve proof — charge balance {money(order.quote.balanceCents)}
              </button>
            </div>
          )}

          {order.status === 'balance_pending' && (
            <Btn variant="primary" loading={busy} onClick={() => void chargeBalance(order)}>Charge balance — {money(order.quote.balanceCents)}</Btn>
          )}

          {order.status === 'paid' && (
            <Btn variant="secondary" onClick={() => act(order, { kind: 'shipped' }, 'Marked shipped')}>Maker: mark shipped</Btn>
          )}

          {order.status === 'shipped' && (
            <div className="deliver-row">
              <Btn variant="primary" onClick={() => void deliver(order, 'buyer')}>Confirm delivery — pays the maker</Btn>
              <Btn variant="secondary" onClick={() => void deliver(order, 'carrier')}>Simulate carrier delivered · test</Btn>
            </div>
          )}

          {order.status === 'delivered' && !payoutDue(order) && (
            <p className="quiet-note">carrier marked delivered — the maker's payout releases {fmtDate(new Date(new Date(order.deliveredAt!).getTime() + 7 * 86400e3).toISOString().slice(0, 10))} unless the buyer confirms first.</p>
          )}
          {payoutDue(order) && (
            <Btn variant="primary" loading={busy} onClick={() => void releasePayout(order)}>Release maker payout — {money(order.quote.subtotalCents)}</Btn>
          )}

          {order.status === 'payout_released' && <Provenance order={order} />}

          <details className="ledger">
            <summary>ledger — {order.ledger.length} events</summary>
            {order.ledger.map((l, i) => (
              <div key={i} className="ledger-row">
                <span>{l.kind}</span>
                <span>{l.amountCents ? money(l.amountCents) : ''}{l.ref ? ` · ${l.ref}` : ''}</span>
                <small>{l.at.slice(0, 19).replace('T', ' ')}{l.note ? ` — ${l.note}` : ''}</small>
              </div>
            ))}
          </details>
        </section>
      )}

      {/* exports — generated from state, stamped to the revision */}
      <section className="realize-exports">
        <button className="quiet-link" onClick={() => setExportsOpen((x) => !x)}>
          exports — spec sheet · parts list · drawing · glTF · state JSON {exportsOpen ? '▾' : '▸'}
        </button>
        {exportsOpen && <>
          <Btn variant="secondary" loading={busy} onClick={() => void exportAll()}><I.IDownload /> Export all five — r{idea.revision} · {currentHash}</Btn>
          {exportsFor(idea.ideaId, currentHash).map((e) => (
            <div key={e.stateHash} className={`export-rev ${e.current ? '' : 'stale'}`}>
              <span>r{e.revision} · {e.stateHash}</span>
              <small>{e.current ? 'current' : 'older revision — kept under its own hash'} · {e.kinds.join(', ')}</small>
            </div>
          ))}
        </>}
      </section>
    </Drawer>
  );
}

/** the provenance card — a real QR that opens the frozen design,
    and the Design, Delivered card link */
function Provenance({ order }: { order: OrderRecord }) {
  const url = `${location.origin}/d/${encodeDelivered(order, order.label)}`;
  const qr = qrSvg(url);
  return (
    <div className="provenance">
      <div className="delivered-card">
        <strong>Design, Delivered</strong>
        <span>{order.label} — revision {order.revision}</span>
        <span>{order.quote.maker} · delivered {order.deliveredAt?.slice(0, 10)}</span>
        <code>{order.stateHash}</code>
      </div>
      {qr.svg
        ? <img className="prov-qr" alt={`QR — opens the frozen design (${order.stateHash})`}
            src={`data:image/svg+xml;utf8,${encodeURIComponent(qr.svg)}`} />
        : <Chip tone="warn">{qr.error}</Chip>}
      <div className="prov-link">
        <input readOnly value={url} onFocus={(e) => e.target.select()} aria-label="Provenance link" />
        <Btn variant="secondary" onClick={() => void navigator.clipboard?.writeText(url).then(() => toast('Provenance link copied'))}>Copy</Btn>
      </div>
      <QuietLink href={url}>open the frozen design →</QuietLink>
    </div>
  );
}
