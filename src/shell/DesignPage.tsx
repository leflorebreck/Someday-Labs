// /design — the token sheet. Every token visible, with the
// numbers that matter: hex, contrast ratios, the type scale,
// spacing, radii, motion — and the component kit in both themes.

import { GlassPanel, QuietLink, Readback, PriceBlock, Guarantee, OrderTracker, BeforeAfter, ToastView } from './components';
import { Link } from './router';

// sRGB → relative luminance → WCAG contrast ratio
function lum(hex: string): number {
  const c = hex.replace('#', '');
  const ch = (i: number) => {
    const v = parseInt(c.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * ch(0) + 0.7152 * ch(2) + 0.0722 * ch(4);
}
const ratio = (a: string, b: string) => {
  const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
};
const fmt = (n: number) => n.toFixed(1) + ':1';

const COLORS: { name: string; hex: string; use: string; on?: string }[] = [
  { name: 'Night', hex: '#0B0B0D', use: 'canvas', on: '#F6F4EF' },
  { name: 'Graphite', hex: '#1C1C1F', use: 'panels', on: '#F6F4EF' },
  { name: 'Titanium', hex: '#8A8D93', use: 'secondary text · hairlines', on: '#0B0B0D' },
  { name: 'Silver', hex: '#D9DBDF', use: 'borders · light', on: '#0B0B0D' },
  { name: 'Ivory', hex: '#F6F4EF', use: 'documents · primary text', on: '#0B0B0D' },
];

const TYPE = [
  { name: 'display', cls: 'dt-display', spec: '56 / 60 · −1% track', text: 'Make it real.' },
  { name: 'title', cls: 'dt-title', spec: '32 / 38', text: 'A coastal mountain café' },
  { name: 'body', cls: 'dt-body', spec: '17 / 26', text: 'Describe a place and watch it form — then change it with your hands.' },
  { name: 'caption', cls: 'dt-caption', spec: '13 / 18', text: 'Narrower by 10% — now 210 mm' },
];

const SPACING = [4, 8, 12, 16, 20, 24, 32, 40, 48];
const RADII = [{ n: 'controls · 12', v: 'var(--r-12)' }, { n: 'panels · 20', v: 'var(--r-20)' }, { n: 'pills · full', v: 'var(--r-pill)' }];
const MOTION = [
  { n: 'ui spring', v: '250–350ms · cubic-bezier(.34,1.35,.44,1)' },
  { n: 'hero', v: '600–900ms · cubic-bezier(.22,.9,.26,1)' },
  { n: 'reduced', v: 'crossfades only' },
];

function Kit({ theme }: { theme: 'dark' | 'light' }) {
  return (
    <section className="design-kit" data-theme={theme}>
      <div className="design-row">
        <GlassPanel><span className="dt-caption">glass panel — Graphite 72%, blur 24, 8% hairline</span></GlassPanel>
        <div className="design-col">
          <button className="btn primary">Start creating</button>
          <button className="btn commitment">Approve — $4,120</button>
          <QuietLink>view provenance →</QuietLink>
        </div>
      </div>
      <div className="design-row">
        <Readback>Narrower by 10% — now 210 mm</Readback>
        <PriceBlock amount={4120} shipBy="Apr 18" note="deposit 30% on approval" />
        <Guarantee>The piece is checked against the frozen design before the balance is charged.</Guarantee>
      </div>
      <div className="design-row">
        <OrderTracker current={2} />
        <BeforeAfter
          before={<div className="ba-demo before">design</div>}
          after={<div className="ba-demo after">made</div>} />
      </div>
      <div className="design-row">
        <ToastView action={{ label: 'Undo', run: () => {} }}>Moved 120 mm to the left</ToastView>
      </div>
    </section>
  );
}

export function DesignPage() {
  return (
    <div className="design-page">
      <header className="design-head">
        <Link to="/" className="wordmark">someday<span className="wordmark-dot">.</span></Link>
        <span className="dt-caption">tokens + kit — the directive palette</span>
      </header>

      <h2 className="design-h">Color</h2>
      <div className="design-swatches">
        {COLORS.map((c) => (
          <div className="swatch" key={c.name}>
            <div className="swatch-fill" style={{ background: c.hex }} />
            <b>{c.name}</b><code>{c.hex}</code><span>{c.use}</span>
            {c.on && <span className="swatch-ratio">text contrast {fmt(ratio(c.on, c.hex))}</span>}
          </div>
        ))}
        <div className="swatch">
          <div className="swatch-fill firstlight" />
          <b>First Light</b><code>#F3C98B → #F7E6CF</code>
          <span>commitment + the reveal only</span>
          <span className="swatch-ratio">Night on it {fmt(ratio('#0B0B0D', '#F5D7AD'))}</span>
        </div>
      </div>

      <h2 className="design-h">Type</h2>
      <div className="design-type">
        {TYPE.map((t) => (
          <div className="type-row" key={t.name}>
            <span className="dt-caption type-name">{t.name} · {t.spec}</span>
            <p className={t.cls}>{t.text}</p>
          </div>
        ))}
      </div>

      <h2 className="design-h">Space · radius · motion</h2>
      <div className="design-row tokens-misc">
        <div>
          <div className="dt-caption">spacing — 8pt grid</div>
          <div className="space-row">
            {SPACING.map((s) => <span key={s} className="space-cell" style={{ width: s, height: s }} title={`${s}px`} />)}
          </div>
          <div className="dt-caption space-nums">{SPACING.join(' · ')}</div>
        </div>
        <div>
          <div className="dt-caption">radius</div>
          {RADII.map((r) => (
            <div className="radius-row" key={r.n}>
              <span className="radius-cell" style={{ borderRadius: r.v }} />
              <span className="dt-caption">{r.n}</span>
            </div>
          ))}
        </div>
        <div>
          <div className="dt-caption">motion</div>
          {MOTION.map((m) => <div className="radius-row" key={m.n}><span className="dt-body">{m.n}</span><span className="dt-caption">{m.v}</span></div>)}
        </div>
      </div>

      <h2 className="design-h">Kit — dark</h2>
      <Kit theme="dark" />
      <h2 className="design-h">Kit — light</h2>
      <Kit theme="light" />
    </div>
  );
}
