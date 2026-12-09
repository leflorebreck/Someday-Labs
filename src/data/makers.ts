// ─────────────────────────────────────────────────────────────
// MAKERS + PLANS — configuration, not code (Master Phase 4 §10).
// The maker's price book and lead times, the plan fee schedule,
// and the deposit fraction all live here so a pricing change is
// a data change, never a behavior change. Every cent a quote or
// a charge shows is derived from these tables and the design's
// own state — no invented numbers.
// ─────────────────────────────────────────────────────────────

import type { MaterialId, TemplateId } from '../idea/types.ts';

/** a subscription plan — its fee rides every order on it */
export interface Plan {
  id: string;
  label: string;
  monthlyCents: number;
  /** platform take, percent of the order total */
  feePct: number;
}

export const PLANS: Record<string, Plan> = {
  starter: { id: 'starter', label: 'Starter', monthlyCents: 0, feePct: 8 },
};
export const DEFAULT_PLAN = 'starter';

/** the deposit fraction taken when the buyer approves the frozen
    revision — the balance is charged on proof approval */
export const DEPOSIT_PCT = 0.3;

/** days after a carrier-marked delivery when payout auto-releases */
export const PAYOUT_GRACE_DAYS = 7;

/** what a maker charges and how long they need. Rates are per
    finished part; size factor scales them by the design's real
    envelope so a bigger kettle honestly costs more. */
export interface Maker {
  id: string;
  label: string;
  /** Stripe Connect destination (test mode) — absent = payout is
      recorded on the ledger only, honestly labeled */
  connectAccount?: string;
  /** templates this maker can build — a Makeable design outside
      these bounds is not orderable through this maker */
  templates: TemplateId[];
  /** largest envelope (mm) the shop accepts */
  bounds_mm: { w: number; h: number; d: number };
  /** flat bench fee per order, cents */
  baseCents: number;
  /** labor per declared part, cents */
  perPartCents: number;
  /** material rate, cents per liter of bounding volume, by material */
  materialRatePerLiter: Record<MaterialId, number>;
  /** lead time by category — ordered-on date + this = ship-by */
  leadDays: Record<string, number>;
  /** jobs ahead of this one, in days */
  queueDays: number;
}

export const MAKERS: Maker[] = [
  {
    id: 'someday-fab-01',
    label: 'Someday Fabrication',
    templates: ['espresso_machine', 'kettle', 'toaster', 'blender', 'stand_mixer', 'coffee_grinder'],
    bounds_mm: { w: 600, h: 600, d: 600 },
    baseCents: 14500,
    perPartCents: 2200,
    materialRatePerLiter: {
      brushed_steel: 1900, polished_chrome: 2400, copper: 2600, brass: 2200,
      painted_metal: 1500, plastic: 900, walnut: 1700, oak: 1500,
      clear_glass: 2100, frosted_glass: 2300, ceramic: 1800,
      rubber: 800, linen: 700, leather: 1900, aluminum: 1600, carbon_fiber: 4200,
    },
    leadDays: { small_appliance: 21, vehicle: 45, default: 28 },
    queueDays: 4,
  },
];

/** makers that can build this template and envelope, in config order */
export function makersFor(template: TemplateId, dims_mm: { w: number; h: number; d: number }): Maker[] {
  return MAKERS.filter((m) =>
    m.templates.includes(template)
    && dims_mm.w <= m.bounds_mm.w && dims_mm.h <= m.bounds_mm.h && dims_mm.d <= m.bounds_mm.d);
}
