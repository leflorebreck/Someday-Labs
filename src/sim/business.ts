// ─────────────────────────────────────────────────────────────
// BUSINESS — the typed financial model of an idea (Master Phase 7).
//
// A business model is first-class state: it lands whole from an
// utterance ("a café business model with three pricing tiers"),
// carries provenance on every number, and the solver computes the
// same totals the panel shows. Tiers and cost lines ARE the
// variables — "rent is now $4200" is a stated override through
// the canonical simParams path, exactly like a rocket's thrust.
//
// The numbers are a way to think, never a forecast.
// ─────────────────────────────────────────────────────────────

import type { BusinessModel, BusinessTier, CostLine, SimOutcome } from '../core/types';
import type { EvalResult, FeasModel, Params, ReqDef, VarDef } from './run';

const money = (n: number) => `$${Math.abs(Math.round(n)).toLocaleString()}`;
const signed = (n: number) => `${n < 0 ? '−' : ''}${money(n)}`;
const num = (n: number, d = 0) => n.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
const round = (n: number, d = 2) => { const f = 10 ** d; return Math.round(n * f) / f; };

const MAX_TIERS = 8;
const WORD_N: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };

// ── templates — a stated kind authors honest defaults ─────────
// Every template number is 'assumed' unless the person said it.

interface BizTemplate {
  tiers: { name: string; price: number; unitCost: number; volume: number }[];
  extra: { name: string; price: number; unitCost: number; volume: number }[]; // pool for counts past the template's three
  costs: { id: string; name: string; amount: number }[];
  demand: number;
  daysOpen: number;
}

const TEMPLATES: { re: RegExp; kind: string; t: BizTemplate }[] = [
  {
    re: /caf[ée]|coffee|espresso|bakery|bistro|tea\b|juice|pastry|brunch|donut|doughnut/,
    kind: 'cafe',
    t: {
      tiers: [
        { name: 'drip', price: 4.5, unitCost: 1.4, volume: 1600 },
        { name: 'espresso', price: 6.25, unitCost: 1.95, volume: 1100 },
        { name: 'signature', price: 9, unitCost: 3.1, volume: 420 },
      ],
      extra: [
        { name: 'tea', price: 5, unitCost: 1.5, volume: 380 },
        { name: 'beans bag', price: 16, unitCost: 8.5, volume: 120 },
        { name: 'pastry', price: 4, unitCost: 1.6, volume: 420 },
      ],
      costs: [
        { id: 'rent', name: 'rent', amount: 3200 },
        { id: 'staff', name: 'staff', amount: 5600 },
        { id: 'utilities', name: 'utilities', amount: 800 },
        { id: 'other', name: 'other costs', amount: 900 },
      ],
      demand: 1,
      daysOpen: 6,
    },
  },
  {
    re: /restaurant|pizzeria|diner|trattoria|eatery|bar\b|food|taco|ramen|sushi|kitchen/,
    kind: 'restaurant',
    t: {
      tiers: [
        { name: 'small plates', price: 14, unitCost: 5.5, volume: 520 },
        { name: 'mains', price: 26, unitCost: 9.5, volume: 780 },
        { name: 'tasting', price: 68, unitCost: 24, volume: 120 },
      ],
      extra: [
        { name: 'dessert', price: 9, unitCost: 3, volume: 260 },
        { name: 'wine pairing', price: 34, unitCost: 12, volume: 140 },
        { name: 'family meal', price: 48, unitCost: 19, volume: 80 },
      ],
      costs: [
        { id: 'rent', name: 'rent', amount: 5200 },
        { id: 'staff', name: 'staff', amount: 14200 },
        { id: 'utilities', name: 'utilities', amount: 1400 },
        { id: 'other', name: 'other costs', amount: 1800 },
      ],
      demand: 1,
      daysOpen: 6,
    },
  },
];

const GENERIC: BizTemplate = {
  tiers: [
    { name: 'core', price: 12, unitCost: 4.5, volume: 420 },
    { name: 'plus', price: 29, unitCost: 9, volume: 240 },
    { name: 'premium', price: 69, unitCost: 18, volume: 90 },
  ],
  extra: [
    { name: 'add-on', price: 8, unitCost: 2.5, volume: 150 },
    { name: 'bundle', price: 99, unitCost: 30, volume: 40 },
    { name: 'enterprise', price: 249, unitCost: 60, volume: 15 },
  ],
  costs: [
    { id: 'rent', name: 'rent', amount: 2500 },
    { id: 'staff', name: 'staff', amount: 6000 },
    { id: 'other', name: 'other costs', amount: 900 },
  ],
  demand: 1,
  daysOpen: 6,
};

// cost ids an "operating costs" edit can bind — resolved against
// the live ledger, so only real lines move
export const COST_WORDS = ['rent', 'staff', 'utilities', 'supplies', 'marketing', 'delivery', 'insurance', 'licensing', 'payroll', 'other'];

// ── authoring — "a café business model with three tiers" ──────
// Returns the subject + a complete ledger, or null when the
// utterance is not a business-model ask — an ordinary "café"
// stays a room.

export function businessModelFromText(t: string): { subject: string; model: BusinessModel; declared: string[] } | null {
  if (!/\bbusiness\s+(?:model|plan|case)\b|\bunit[\s-]economics\b|\bfinancial\s+model\b|\brevenue\s+model\b|\bpricing\s+(?:model|structure|tiers?)\b/.test(t)) return null;
  // "how does this business work" / "explain the model" is a
  // question about one, not an authoring ask — no creation verb
  if (/\b(?:how does|what does|what is|explain|show me|walk me through|describe)\b/.test(t) && !/\b(?:create|build|make|imagine|draft|start|give me|work up|draw up|new|adjust|change|add)\b/.test(t)) return null;

  const tmpl = TEMPLATES.find((x) => x.re.test(t))?.t ?? GENERIC;
  const kind = TEMPLATES.find((x) => x.re.test(t))?.kind ?? 'business';

  // the subject is the business, not the ask — "create a café
  // business model" → subject 'café business model'. The phrase
  // strip runs FIRST so the verb list never halves it.
  const core = t
    .replace(/\b(?:business\s+(?:model|plan|case)|unit[\s-]economics|financial\s+model|revenue\s+model|pricing\s+(?:model|structure|tiers?))\b/g, ' ')
    .replace(/\b(?:please\s+)?(?:can you\s+|could you\s+)?(?:create|build|make|imagine|draft|start|give me|work up|draw up|design)\b/g, ' ')
    .replace(/\b(?:a|an|the|my|our|your|new|for)\b/g, ' ')
    .replace(/\b(?:with|and|so|let me|i want|i'd like|for me)\b[\w' $\d,.-]*$/g, ' ')
    .replace(/\s{2,}/g, ' ').trim();
  const subject = `${core ? core + ' ' : ''}business model`;

  // stated tier count — "three pricing tiers", "4 tiers"
  const countM = t.match(/\b(one|two|three|four|five|six|seven|eight|\d+)\s+(?:pricing\s+|price\s+)?tiers?\b/);
  let count = countM ? (WORD_N[countM[1]] ?? +countM[1]) : 3;

  // stated prices — "tiers at $4, $8 and $15" / "priced at $4, $8"
  const priceAsk = t.match(/(?:tiers?|priced?)\s+(?:at|of|around|for)\s+((?:\$\s*)?[\d.,\s]+(?:and\s+\$?\s*[\d.]+)?)/);
  const prices = priceAsk ? [...priceAsk[1].matchAll(/\$?\s*(\d+(?:\.\d+)?)/g)].map((mm) => +mm[1]) : [];
  if (prices.length > count) count = prices.length;
  count = Math.max(1, Math.min(MAX_TIERS, count));

  const tiers: BusinessTier[] = [];
  const pool = [...tmpl.tiers, ...tmpl.extra];
  for (let i = 0; i < count; i++) {
    const src = pool[i] ?? pool[pool.length - 1];
    const price = prices[i] ?? src.price;
    tiers.push({
      id: `t${i + 1}`, name: i < pool.length ? src.name : `tier ${i + 1}`,
      price, unitCost: src.unitCost, volume: src.volume,
      source: prices[i] !== undefined ? 'stated' : 'assumed',
    });
  }

  // stated cost lines — "rent at $4200", "$3200 rent", "staff $6000"
  const costs: CostLine[] = tmpl.costs.map((c) => {
    const stated = t.match(new RegExp(`\\$\\s*([\\d,]+)\\s*(?:a month |per month |monthly )?(?:for )?${c.id}\\b`))
      ?? t.match(new RegExp(`${c.id}\\s+(?:of |is |at |=\\s*)?\\$?\\s*([\\d,]+)\\b`));
    const amount = stated ? +stated[1].replace(/,/g, '') : c.amount;
    return { ...c, amount, kind: 'fixed' as const, source: (stated ? 'stated' : 'assumed') as CostLine['source'] };
  });

  // a stated demand index — "at 80% demand", "half the traffic"
  const demandM = t.match(/\b(\d+(?:\.\d+)?)\s*%\s*demand\b/);
  const daysM = t.match(/\b(\d)\s*days?\s*(?:a week|open)\b/);
  // declared structure lands as canonical requirements — "three
  // pricing tiers" is a word-count, so the requirement travels
  // with the intent in digits the constraint miner can evaluate
  const declared = countM ? [`${count} pricing tiers`] : [];
  return {
    subject,
    declared,
    model: {
      kind, tiers, costs,
      demand: demandM ? +demandM[1] / 100 : tmpl.demand,
      daysOpen: daysM ? Math.min(7, +daysM[1]) : tmpl.daysOpen,
    },
  };
}

/** the structure the panel and the solver both read — no w? the
    params alone carry the shape (solve/optimize evaluate without w) */
export function bizFromParams(p: Params): BusinessModel {
  const tiers: BusinessTier[] = [];
  for (let i = 1; i <= MAX_TIERS; i++) {
    if (p[`t${i}.price`] === undefined) continue;
    tiers.push({ id: `t${i}`, name: `tier ${i}`, price: p[`t${i}.price`], unitCost: p[`t${i}.unitCost`] ?? 0, volume: p[`t${i}.volume`] ?? 0, source: 'assumed' });
  }
  const costs: CostLine[] = Object.keys(p)
    .filter((k) => !/^t\d+\./.test(k) && k !== 'demand' && k !== 'days')
    .map((k) => ({ id: k, name: k, amount: p[k], kind: 'fixed' as const, source: 'assumed' as const }));
  return { kind: 'business', tiers, costs, demand: p.demand ?? 1, daysOpen: p.days ?? 6 };
}

// ── the ledger — one function, read by the solver AND the panel
// so the numbers always agree. p = effective params (stated
// overrides already applied); b = the authored structure.

export interface BizTierLine {
  id: string; name: string; price: number; unitCost: number; volume: number;
  rev: number; margin: number; unitMargin: number; share: number;
}
export interface BizTotals {
  tiers: BizTierLine[];
  revenue: number; variableCost: number; fixed: number; cost: number;
  margin: number; marginPct: number | null;
  units: number; contributionPerUnit: number;
  breakEvenUnits: number | null; breakEvenDaily: number | null;
  days: number;
}

export function computeBusiness(b: BusinessModel, p: Params): BizTotals {
  const demand = p.demand ?? b.demand;
  const days = p.days ?? b.daysOpen;
  const tiers: BizTierLine[] = b.tiers.map((tier, i) => {
    const k = `t${i + 1}`;
    const price = p[`${k}.price`] ?? tier.price;
    const unitCost = p[`${k}.unitCost`] ?? tier.unitCost;
    const volume = Math.round((p[`${k}.volume`] ?? tier.volume) * demand);
    const unitMargin = price - unitCost;
    const rev = price * volume;
    return { id: k, name: tier.name, price, unitCost, volume, rev, margin: unitMargin * volume, unitMargin, share: 0 };
  });
  const revenue = tiers.reduce((s, x) => s + x.rev, 0);
  const units = tiers.reduce((s, x) => s + x.volume, 0);
  for (const x of tiers) x.share = revenue > 0 ? x.rev / revenue : 0;
  const variableCost = tiers.reduce((s, x) => s + x.unitCost * x.volume, 0);
  const fixed = b.costs.reduce((s, c) => s + (p[c.id] ?? c.amount), 0);
  const cost = variableCost + fixed;
  const margin = revenue - cost;
  const marginPct = revenue > 0 ? (margin / revenue) * 100 : null;
  // blended contribution — break-even on the current mix
  const contributionPerUnit = units > 0 ? tiers.reduce((s, x) => s + x.unitMargin * x.volume, 0) / units : 0;
  const breakEvenUnits = contributionPerUnit > 0 && fixed > 0 ? fixed / contributionPerUnit : null;
  const daysMonth = Math.max(1, days * 4.33);
  return {
    tiers, revenue, variableCost, fixed, cost, margin, marginPct, units, contributionPerUnit,
    breakEvenUnits, breakEvenDaily: breakEvenUnits != null ? breakEvenUnits / daysMonth : null, days,
  };
}

// ── structural edits — the world's copy of a template's extras ─

/** next tier for "add a fourth tier at $18" — pool default where a
    template has one, else the last tier's shape at the stated price */
export function nextTierFor(b: BusinessModel, price?: number, name?: string): BusinessTier {
  const i = b.tiers.length;
  const pool = TEMPLATES.find((x) => x.kind === b.kind)?.t;
  const src = (pool && i < pool.tiers.length + pool.extra.length ? [...pool.tiers, ...pool.extra][i] : undefined) ?? b.tiers[b.tiers.length - 1];
  const p = price ?? src.price;
  return { id: `t${i + 1}`, name: name?.trim() || src.name, price: p, unitCost: src.unitCost, volume: src.volume, source: price !== undefined ? 'stated' : 'assumed' };
}

const ORDINAL: Record<string, number> = { first: 0, second: 1, third: 2, fourth: 3, fifth: 4, sixth: 5, seventh: 6, eighth: 7, '1st': 0, '2nd': 1, '3rd': 2, '4th': 3, '5th': 4 };

/** "the third tier" → 2; "the signature tier" → name match; -1 none */
export function resolveTierIndex(b: BusinessModel, word: string): number {
  const clean = word.toLowerCase().replace(/^(?:the\s+|a\s+|an\s+)/, '').replace(/\s+tier.*$/, '').trim();
  if (/^(?:last|highest|premium|top)$/.test(clean)) return b.tiers.length - 1;
  if (/^(?:lowest|cheapest|entry)$/.test(clean)) return 0;
  if (ORDINAL[clean] !== undefined) return ORDINAL[clean] < b.tiers.length ? ORDINAL[clean] : -1;
  const idx = b.tiers.findIndex((x) => x.name.toLowerCase().includes(clean) || clean.includes(x.name.toLowerCase()));
  return idx;
}

// ── the solver ────────────────────────────────────────────────
// The ledger's variables are its tiers and cost lines — authored
// structure is the variable set, so "the third tier's price" is a
// real parameter name, not a lookup.

function tierVars(b: BusinessModel): VarDef[] {
  return b.tiers.flatMap((tier, i) => {
    const k = `t${i + 1}`;
    return [
      { key: `${k}.price`, label: `${tier.name} price`, unit: '$', infer: () => tier.price, wasStated: (w) => tier.source === 'stated' || w.simParams?.[`${k}.price`] !== undefined },
      { key: `${k}.unitCost`, label: `${tier.name} unit cost`, unit: '$', infer: () => tier.unitCost, wasStated: (w) => tier.source === 'stated' || w.simParams?.[`${k}.unitCost`] !== undefined },
      { key: `${k}.volume`, label: `${tier.name} volume`, infer: () => tier.volume, wasStated: (w) => w.simParams?.[`${k}.volume`] !== undefined },
    ];
  });
}

function costVars(b: BusinessModel): VarDef[] {
  return b.costs.map((c) => ({
    key: c.id, label: c.name, unit: '$',
    infer: () => c.amount,
    wasStated: (w) => c.source === 'stated' || w.simParams?.[c.id] !== undefined,
  }));
}

export const businessModel: FeasModel = {
  id: 'business',
  match: (w) => !!w.business,
  fidelity: 'ledger estimate — unit economics under stated assumptions, not a forecast',
  uncertainty: 'Demand, mix and seasonality are single numbers; staffing reality, waste and competition are outside the ledger.',
  variables: [
    { key: 'demand', label: 'demand index', infer: (w) => w.business?.demand ?? 1, wasStated: (w) => w.simParams?.demand !== undefined },
    { key: 'days', label: 'days open a week', infer: (w) => w.business?.daysOpen ?? 6, wasStated: (w) => w.simParams?.days !== undefined },
  ],
  /** the ledger's own rows are parameters — tier prices, unit costs,
      volumes, and every fixed cost line by its own id */
  extendVars: (w) => {
    const b = w.business;
    if (!b) return [];
    return [...tierVars(b), ...costVars(b)];
  },
  requirements: (w) => {
    const t = `${w.subject ?? ''} ${(w.requirements ?? []).join(' ')}`.toLowerCase();
    const r: ReqDef[] = [];
    const m = t.match(/\b(one|two|three|four|five|six|seven|eight|\d+)\s+(?:pricing\s+|price\s+)?tiers?\b/);
    const n = m ? (WORD_N[m[1]] ?? +m[1]) : 0;
    if (m && n) r.push({ key: 'tiers', label: `${m[1]} pricing tiers`, target: n, op: 'at_least', source: 'stated' });
    return r;
  },
  evaluate: (p, _missing, w): EvalResult => {
    const b = w?.business ?? bizFromParams(p);
    const t = computeBusiness(b, p);
    const metrics: Record<string, number | undefined> = {
      revMonth: round(t.revenue), costMonth: round(t.cost), marginMonth: round(t.margin),
      unitsMonth: t.units, breakEvenUnits: t.breakEvenUnits != null ? round(t.breakEvenUnits, 1) : undefined,
      marginPct: t.marginPct != null ? round(t.marginPct, 1) : undefined,
      tiers: t.tiers.length,
    };
    for (const x of t.tiers) { metrics[`${x.id}Rev`] = round(x.rev); metrics[`${x.id}Margin`] = round(x.margin); }
    const outcomes: SimOutcome[] = [
      ...t.tiers.map((x) => ({
        label: `${x.name} — ${num(x.volume)}/mo @ ${money(x.price)}`,
        value: `${money(x.rev)}/mo · ${x.unitMargin < 0 ? '−' : ''}${money(x.unitMargin)} a unit`,
        kind: 'derived' as const,
        note: x.unitMargin < 0 ? 'sells below unit cost' : `${num(x.share * 100)}% of revenue`,
      })),
      { label: 'revenue a month', value: `~${money(t.revenue)}`, kind: 'derived', note: `${t.tiers.length} tier${t.tiers.length === 1 ? '' : 's'}` },
      { label: 'cost a month', value: `~${money(t.cost)}`, kind: 'estimate', note: `${money(t.fixed)} fixed · ${money(t.variableCost)} variable` },
      { label: 'margin a month', value: `~${signed(t.margin)}`, kind: 'estimate', note: t.marginPct != null ? `${num(t.marginPct)}% of revenue` : 'no revenue yet' },
      {
        label: 'break-even',
        value: t.breakEvenUnits != null ? `${num(Math.ceil(t.breakEvenUnits))} units a month · ~${num(t.breakEvenDaily ?? 0, 1)} a day` : 'never clears the fixed costs at this mix',
        kind: 'derived', note: `blended contribution ${money(t.contributionPerUnit)} a unit`,
      },
    ];
    return {
      metric: t.margin, metricLabel: 'margin a month', metricUnit: '$',
      outcomes, metrics,
      actuals: { tiers: t.tiers.length, marginMonth: round(t.margin) },
      configSnapshot: { ...p },
      solver: 'unit-economics ledger — closed form; per-tier revenue and contribution, break-even on the blended margin',
      modelVersion: 1,
      warnings: [
        'a ledger, not a forecast — demand, mix and seasonality are single numbers',
        'staffing, waste, taxes and competition are outside the model',
      ],
    };
  },
  nextTest: (dominant, unmet) => unmet.length
    ? `Stress ${unmet[0]} — the stated requirement is at risk under current assumptions.`
    : dominant && /rent|staff|cost/.test(dominant) ? 'Price the actual street — the fixed lines are carrying the break-even.' : 'Test the mix — which tier customers actually pick decides the margin.',
};
