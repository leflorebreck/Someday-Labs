// ─────────────────────────────────────────────────────────────
// BUSINESS PANEL — the authored ledger, readable (Master Phase 7).
// Tiers, costs, and the same computed totals the solver reports —
// one function (computeBusiness) feeds both so they never disagree.
// Every number carries its provenance: 'stated' came from the
// person's words, 'assumed' is a template fill-in. Read-only view;
// edits go through the utterance path like everything else.
// ─────────────────────────────────────────────────────────────

import type { WorldState } from '../core/types';
import { effectiveParams, runStale } from '../sim/run';
import { computeBusiness } from '../sim/business';

const money = (n: number) => `$${Math.abs(Math.round(n)).toLocaleString()}`;
const signed = (n: number) => `${n < 0 ? '−' : ''}${money(n)}`;
const num = (n: number, d = 0) => n.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });

export function BusinessPanel({ world }: { world: WorldState }) {
  const b = world.business;
  if (!b) return null;
  const p = effectiveParams(world);
  const t = computeBusiness(b, p);
  const overridden = (k: string) => world.simParams?.[k] !== undefined;
  // the run ledger, marked honestly — stored records are never
  // rewritten; staleness is recomputed against the current ledger
  const runs = (world.simulations ?? []).filter((s) => s.model === 'business');
  return (
    <aside className="biz-panel" aria-label="Business model">
      <header>
        <div><p className="eyebrow">{world.subject ?? 'business model'}</p><strong>the ledger</strong></div>
        <small>{b.kind}</small>
      </header>

      <ul className="biz-lines" aria-label="Pricing tiers">
        {t.tiers.map((x, i) => (
          <li key={x.id} className="biz-tier">
            <span>{x.name}<small className="biz-src">{b.tiers[i]?.source === 'stated' || overridden(`${x.id}.price`) ? 'stated' : 'assumed'}</small></span>
            <em>{num(x.volume)}/mo @ {money(x.price)}</em>
            <strong>{money(x.rev)}<small>{x.unitMargin < 0 ? '−' : ''}{money(x.unitMargin)} a unit</small></strong>
          </li>
        ))}
      </ul>

      <ul className="biz-lines biz-costs" aria-label="Cost lines">
        {b.costs.map((c) => (
          <li key={c.id}>
            <span>{c.name}<small className="biz-src">{c.source === 'stated' || overridden(c.id) ? 'stated' : 'assumed'}</small></span>
            <em />
            <strong>{money(p[c.id] ?? c.amount)}<small>a month</small></strong>
          </li>
        ))}
      </ul>

      <ul className="sim-outcomes biz-totals">
        <li><span>revenue a month</span><strong>~{money(t.revenue)}</strong></li>
        <li><span>cost a month<small>{money(t.fixed)} fixed · {money(t.variableCost)} variable</small></span><strong>~{money(t.cost)}</strong></li>
        <li className={t.margin < 0 ? 'biz-loss' : ''}><span>margin a month{t.marginPct != null ? <small>{num(t.marginPct)}% of revenue</small> : null}</span><strong>~{signed(t.margin)}</strong></li>
        <li><span>break-even<small>blended contribution {money(t.contributionPerUnit)} a unit</small></span>
          <strong>{t.breakEvenUnits != null ? `${num(Math.ceil(t.breakEvenUnits))} units/mo` : 'never'}</strong>
          {t.breakEvenDaily != null && <small>~{num(t.breakEvenDaily, 1)} a day · {t.days} days open</small>}
        </li>
      </ul>

      {runs.length > 0 && (
        <div className="biz-runs" aria-label="Run ledger">
          {runs.map((r, i) => {
            const stale = runStale(r, world);
            return <span key={r.id} className={`biz-run ${stale ? 'stale' : ''}`}>run {i + 1}<small>{r.name}</small>{stale && <em className="chip-stale">stale</em>}</span>;
          })}
        </div>
      )}

      <p className="biz-note">assumed figures marked — say “rent is now $4200” or “add a fourth tier at $18” to make them yours. A ledger, not a forecast.</p>
    </aside>
  );
}
