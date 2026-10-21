// ─────────────────────────────────────────────────────────────
// OBSIDIAN KIT — small accessible components for the new shell.
// Tooltip is CSS-only via data-tip (+ optional data-key for the
// shortcut hint). Every control has hover/active/focus-visible/
// disabled states via shell.css.
// ─────────────────────────────────────────────────────────────

import { useEffect, useRef, useState, type ReactNode, type CSSProperties, type KeyboardEvent } from 'react';
import { subscribeToasts, type ToastMsg } from './toast';

// ── Button ───────────────────────────────────────────────────
export function Btn({ children, variant = 'ghost', tip, kbd, onClick, disabled, loading, active, className = '', aria, type }: {
  children: ReactNode; variant?: 'primary' | 'secondary' | 'ghost' | 'icon';
  tip?: string; kbd?: string; onClick?: (e: React.MouseEvent) => void; disabled?: boolean;
  loading?: boolean; active?: boolean; className?: string; aria?: string; type?: 'button' | 'submit';
}) {
  return (
    <button type={type ?? 'button'} aria-label={aria} aria-pressed={active || undefined}
      className={`btn ${variant} ${active ? 'active' : ''} ${loading ? 'loading' : ''} ${className}`}
      data-tip={tip} data-kbd={kbd} onClick={onClick} disabled={disabled || loading}>
      {loading ? <span className="spin" aria-hidden /> : children}
    </button>
  );
}

// ── Segmented ────────────────────────────────────────────────
export function Segmented<T extends string>({ options, value, onChange, aria }: {
  options: { value: T; label: ReactNode; disabled?: boolean; title?: string }[];
  value: T; onChange: (v: T) => void; aria?: string;
}) {
  return (
    <div className="seg" role="tablist" aria-label={aria}>
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={value === o.value} disabled={o.disabled}
          title={o.title} aria-disabled={o.disabled || undefined}
          className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

// ── Slider (with numeric field) ──────────────────────────────
export function Slider({ value, min, max, step = 0.01, onChange, label, unit, digits = 2 }: {
  value: number; min: number; max: number; step?: number; onChange: (v: number) => void;
  label?: string; unit?: string; digits?: number;
}) {
  return (
    <label className="slider">
      {label && <span className="slider-label">{label}</span>}
      <input type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(+e.target.value)} aria-label={label} />
      <input className="slider-num" type="number" min={min} max={max} step={step} value={+value.toFixed(digits)}
        onChange={(e) => { const v = +e.target.value; if (Number.isFinite(v)) onChange(Math.min(max, Math.max(min, v))); }}
        aria-label={`${label ?? 'value'} numeric`} />
      {unit && <span className="slider-unit">{unit}</span>}
    </label>
  );
}

// ── Scrubber — drag the label horizontally to change ─────────
export function Scrubber({ label, value, onChange, step = 0.01, digits = 2, min, max, unit }: {
  label: string; value: number; onChange: (v: number) => void;
  step?: number; digits?: number; min?: number; max?: number; unit?: string;
}) {
  const drag = useRef<{ x: number; v: number } | null>(null);
  const [editing, setEditing] = useState(false);
  const clamp = (v: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));
  return (
    <div className="scrub" data-editing={editing || undefined}>
      <span className="scrub-label" role="spinbutton" aria-label={label} aria-valuenow={value} tabIndex={0}
        onPointerDown={(e) => { drag.current = { x: e.clientX, v: value }; (e.target as HTMLElement).setPointerCapture(e.pointerId); }}
        onPointerMove={(e) => { if (drag.current) onChange(clamp(+(drag.current.v + (e.clientX - drag.current.x) * step).toFixed(4))); }}
        onPointerUp={() => { if (drag.current && Math.abs((drag.current.x ?? 0) - 0) === 0) setEditing(true); drag.current = null; }}
        onKeyDown={(e: KeyboardEvent) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { onChange(clamp(+(value + step).toFixed(4))); e.preventDefault(); }
          if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { onChange(clamp(+(value - step).toFixed(4))); e.preventDefault(); }
          if (e.key === 'Enter') setEditing(true);
        }}>{label}</span>
      {editing
        ? <input autoFocus className="scrub-num" defaultValue={+value.toFixed(digits)}
            onBlur={(e) => { const v = +e.target.value; if (Number.isFinite(v)) onChange(clamp(v)); setEditing(false); }}
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setEditing(false); }} />
        : <span className="scrub-value">{value.toFixed(digits)}{unit}</span>}
    </div>
  );
}

// ── Toggle ───────────────────────────────────────────────────
export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button role="switch" aria-checked={checked} className={`toggle ${checked ? 'on' : ''}`}
      onClick={() => onChange(!checked)} aria-label={label}>
      <span className="knob" />{label && <span className="toggle-label">{label}</span>}
    </button>
  );
}

// ── Chip ─────────────────────────────────────────────────────
export function Chip({ children, onClick, tone = 'default', title }: {
  children: ReactNode; onClick?: () => void; tone?: 'default' | 'spark' | 'warn' | 'ok' | 'err'; title?: string;
}) {
  const cls = `chip ${tone}`;
  return onClick
    ? <button className={`${cls} actionable`} onClick={onClick} title={title}>{children}</button>
    : <span className={cls} title={title}>{children}</span>;
}

// ── Drawer ───────────────────────────────────────────────────
export function Drawer({ open, side = 'right', title, onClose, children, wide }: {
  open: boolean; side?: 'right' | 'bottom'; title?: ReactNode; onClose: () => void; children: ReactNode; wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const esc = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <aside className={`drawer ${side} ${wide ? 'wide' : ''}`} role="dialog" aria-label={typeof title === 'string' ? title : 'panel'}>
      <header className="drawer-head">
        <strong>{title}</strong>
        <Btn variant="icon" tip="Close" kbd="Esc" onClick={onClose} aria="Close panel">✕</Btn>
      </header>
      <div className="drawer-body">{children}</div>
    </aside>
  );
}

// ── Toasts (with Undo) ───────────────────────────────────────
export function ToastHost() {
  const [items, setItems] = useState<ToastMsg[]>([]);
  useEffect(() => subscribeToasts((t) => {
    setItems((xs) => [...xs.slice(-3), t]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== t.id)), 5200);
  }), []);
  return (
    <div className="toast-host" role="status" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={`toast ${t.tone ?? ''}`} style={{ '--i': items.indexOf(t) } as CSSProperties}>
          <span>{t.text}</span>
          {t.action && <button className="toast-act" onClick={() => { t.action!.run(); setItems((xs) => xs.filter((x) => x.id !== t.id)); }}>{t.action.label}</button>}
          <button className="toast-x" aria-label="dismiss" onClick={() => setItems((xs) => xs.filter((x) => x.id !== t.id))}>✕</button>
        </div>
      ))}
    </div>
  );
}

// ── Skeleton + Empty ─────────────────────────────────────────
export const Skeleton = ({ h = 14, w = '100%' }: { h?: number; w?: number | string }) =>
  <div className="skel" style={{ height: h, width: w }} aria-hidden />;

export function Empty({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {hint && <p>{hint}</p>}
      {action}
    </div>
  );
}
