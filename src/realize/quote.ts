// ─────────────────────────────────────────────────────────────
// QUOTE — the price is a function of state through the maker's
// price book; the ship-by date comes from the maker's lead times
// (Master Phase 4 §10). Pure and deterministic: same state → same
// quote. Every line names where its number came from.
// ─────────────────────────────────────────────────────────────

import type { IdeaState, MaterialId } from '../idea/types.ts';
import { TEMPLATES } from '../idea/templates.ts';
import type { WorldState } from '../core/types.ts';
import { DEPOSIT_PCT, makersFor, PLANS, type Maker, type Plan } from '../data/makers.ts';

export interface QuoteLine { label: string; cents: number }
export interface Quote {
  makerId: string;
  maker: string;
  planId: string;
  currency: 'usd';
  lines: QuoteLine[];          // priced components (maker's book)
  subtotalCents: number;       // what the maker earns
  feePct: number;
  feeCents: number;            // platform fee — plan configuration
  totalCents: number;          // subtotal + fee — what the buyer pays
  depositCents: number;        // DEPOSIT_PCT of total, on approval
  balanceCents: number;        // total − deposit, on proof approval
  shipBy: string;              // ISO date — queue + lead time from now
  leadDays: number;
  queueDays: number;
  /** the frozen-design fingerprint this quote was computed from */
  revision: number;
  stateHash: string;
}

const LITERS = 1e6; // mm³ per liter — bounding volume pricing unit

/** material volume of one compiled node in liters (bounding box of
    its form — honest "bounding volume" billing, stated on the line) */
function nodeLiters(size?: [number, number, number]): number {
  if (!size) return 0.01; // tiny unmeasured piece — minimum billable volume
  return Math.max(0.005, (size[0] * 1000 * size[1] * 1000 * size[2] * 1000) / LITERS);
}

/** price a Makeable idea through a maker's price book. `now` is
    injectable so quotes are testable; shipBy is derived, not guessed.
    Returns null when no configured maker can build it — the honest
    "not orderable" answer. */
export function quoteFor(idea: IdeaState, world: WorldState, opts: {
  makerId?: string; planId?: string; now?: Date;
} = {}): Quote | null {
  const plan: Plan = PLANS[opts.planId ?? 'starter'] ?? PLANS.starter;
  const dims = { w: idea.params.width_mm, h: idea.params.height_mm, d: idea.params.depth_mm };
  const makers = makersFor(idea.template, dims);
  const maker: Maker | undefined = (opts.makerId ? makers.find((m) => m.id === opts.makerId) : undefined) ?? makers[0];
  if (!maker) return null;

  const t = TEMPLATES[idea.template];
  const lines: QuoteLine[] = [{ label: `bench fee — ${maker.label}`, cents: maker.baseCents }];

  // parts: the compiled world carries exactly the parts the variant
  // selection produces — count and material volume come from geometry
  const nodes = world.objects.filter((o) => o.id.startsWith('idea-'));
  lines.push({ label: `parts ×${nodes.length}`, cents: nodes.length * maker.perPartCents });

  let materialCents = 0;
  let liters = 0;
  for (const o of nodes) {
    // node ids are `idea-<part>` plus `-suffix` for variant extras —
    // match the longest declared part id that owns the node
    const nodeId = o.id.slice(5);
    const part = idea.parts.filter((p) => nodeId === p.id || nodeId.startsWith(p.id + '-'))
      .sort((a, b) => b.id.length - a.id.length)[0] ?? idea.parts[0];
    const rate = maker.materialRatePerLiter[part.material as MaterialId] ?? 0;
    const v = nodeLiters(o.form?.size);
    liters += v;
    materialCents += rate * v;
  }
  lines.push({ label: `materials — ${liters.toFixed(1)} L bounding volume`, cents: Math.round(materialCents) });

  const subtotalCents = lines.reduce((s, l) => s + l.cents, 0);
  const feeCents = Math.round(subtotalCents * plan.feePct / 100);
  const totalCents = subtotalCents + feeCents;
  const depositCents = Math.round(totalCents * DEPOSIT_PCT);
  const lead = maker.leadDays[t.category ?? 'default'] ?? maker.leadDays.default;
  const ship = new Date((opts.now ?? new Date()).getTime() + (maker.queueDays + lead) * 86400e3);

  return {
    makerId: maker.id, maker: maker.label, planId: plan.id, currency: 'usd',
    lines, subtotalCents, feePct: plan.feePct, feeCents, totalCents,
    depositCents, balanceCents: totalCents - depositCents,
    shipBy: ship.toISOString().slice(0, 10), leadDays: lead, queueDays: maker.queueDays,
    revision: idea.revision, stateHash: world.idea?.stateHash ?? '',
  };
}

export const money = (cents: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);

export const fmtDate = (iso: string) =>
  new Date(iso + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
