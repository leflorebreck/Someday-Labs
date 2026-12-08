// ─────────────────────────────────────────────────────────────
// SOMEDAY COMPONENTS — the reusable commerce-era kit on the new
// tokens: glass panels, the Ivory pill and the First-Light
// commitment action, quiet links, readbacks, price blocks,
// guarantees, the order tracker, a before/after comparator and
// toasts. All motion runs through the token springs, so
// prefers-reduced-motion collapses it to crossfades.
// ─────────────────────────────────────────────────────────────

import { useState, type ReactNode } from 'react';

// ── Glass panel ──────────────────────────────────────────────
export function GlassPanel({ children, className = '', pad = true }: {
  children: ReactNode; className?: string; pad?: boolean;
}) {
  return <div className={`glass-panel ${pad ? 'pad' : ''} ${className}`}>{children}</div>;
}

// ── Quiet link — a destination, not an action ────────────────
export function QuietLink({ children, onClick, href }: {
  children: ReactNode; onClick?: () => void; href?: string;
}) {
  if (href) return <a className="quiet-link" href={href}>{children}</a>;
  return <button className="quiet-link" onClick={onClick}>{children}</button>;
}

// ── Readback — the engine's voice: one specific fact ─────────
export function Readback({ children, tone }: { children: ReactNode; tone?: 'ok' | 'warn' | 'err' }) {
  return <div className={`readback ${tone ?? ''}`} role="status">{children}</div>;
}

// ── Price block — money is always specific ───────────────────
export function PriceBlock({ amount, currency = 'USD', shipBy, note }: {
  amount: number; currency?: string; shipBy?: string; note?: string;
}) {
  return (
    <div className="priceblock">
      <div className="priceblock-amount">
        {new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount)}
      </div>
      {shipBy && <div className="priceblock-row"><span>ships by</span><b>{shipBy}</b></div>}
      {note && <div className="priceblock-note">{note}</div>}
    </div>
  );
}

// ── Guarantee — one honest line, never marketing ─────────────
export function Guarantee({ children }: { children: ReactNode }) {
  return <p className="guarantee">{children}</p>;
}

// ── Order tracker — exactly the five real stages ─────────────
const ORDER_STEPS = ['placed', 'approved', 'making', 'proof', 'delivered'] as const;

export function OrderTracker({ current }: { current: number }) {
  return (
    <ol className="tracker" aria-label="Order progress">
      {ORDER_STEPS.map((s, i) => (
        <li key={s} className={i < current ? 'done' : i === current ? 'now' : ''}
          aria-current={i === current ? 'step' : undefined}>
          <span className="tracker-dot" aria-hidden />
          <span className="tracker-label">{s}</span>
        </li>
      ))}
    </ol>
  );
}

// ── Before/After — the proof comparator. A native range drives
//    the reveal so it's keyboard- and touch-operable; reduced
//    motion just snaps (transitions already collapse via tokens).
export function BeforeAfter({ before, after, beforeLabel = 'design', afterLabel = 'made' }: {
  before: ReactNode; after: ReactNode; beforeLabel?: string; afterLabel?: string;
}) {
  const [v, setV] = useState(50);
  return (
    <div className="ba">
      <div className="ba-layer">{before}</div>
      <div className="ba-layer ba-top" style={{ clipPath: `inset(0 ${100 - v}% 0 0)` }}>{after}</div>
      <div className="ba-line" style={{ left: `${v}%` }} aria-hidden />
      <span className="ba-tag left">{beforeLabel}</span>
      <span className="ba-tag right">{afterLabel}</span>
      <input className="ba-range" type="range" min={0} max={100} value={v}
        aria-label="Compare before and after" onChange={(e) => setV(+e.target.value)} />
    </div>
  );
}

// ── Toast — the in-page specimen (live toasts come from toast.ts) ──
export function ToastView({ children, tone, action }: {
  children: ReactNode; tone?: 'ok' | 'warn' | 'err'; action?: { label: string; run: () => void };
}) {
  return (
    <div className={`toast ${tone ?? ''}`} role="status">
      <span>{children}</span>
      {action && <button className="toast-act" onClick={action.run}>{action.label}</button>}
      <button className="toast-x" aria-label="dismiss">✕</button>
    </div>
  );
}
