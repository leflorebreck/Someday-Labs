// ─────────────────────────────────────────────────────────────
// UNIVERSAL FEASIBILITY — underneath the domain models.
//
//   "Do we have a model for this?" → "Can we construct a
//   transparent exploratory model from what we know?"
//
// The pipeline: natural specs → normalized constraints → the
// smallest defensible relationship (energy budget, throughput,
// mass budget, unit margin) → a synthesized FeasModel. Nothing
// is invented: when a required input is missing the variable is
// `unknown`, the constraint stays `unresolved`, and nextTest
// names the one number worth asking for.
// ─────────────────────────────────────────────────────────────

import type { WorldState, SimOutcome } from '../core/types';
import type { FeasModel, ReqDef, EvalResult, Params, VarDef } from './run';

const ideaText = (w: WorldState) =>
  `${w.subject ?? ''} ${w.descriptors.join(' ')} ${w.environment.location ?? ''} ${(w.requirements ?? []).join(' ')} ${w.objects.map((o) => o.name).join(' ')}`.toLowerCase();

const num = (n: number, d = 0) => n.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
const money = (n: number) => `$${Math.abs(Math.round(n)).toLocaleString()}`;
const signed = (n: number) => `${n < 0 ? '−' : ''}${money(n)}`;
const lbOf = (kg: number) => `${num(kg * 2.20462, 1)} lb`;

// ── natural specifications → normalized constraints ──────────
// Every spec keeps the user's own phrasing as `text`. Normalized
// units: kg, min, $, count, L, km, °F, m, W.
export interface Spec {
  kind: 'mass' | 'load' | 'duration' | 'cost' | 'count' | 'volume' | 'distance' | 'temperature' | 'dimension' | 'power' | 'rate';
  op: 'at_least' | 'at_most';
  value: number;
  unit: string;
  text: string;
}

const N = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`;
const UNDER = /(?:under|below|less than|fewer than|≤|max(?:imum)?|no more than|within|in)\s*/;
const KG: Record<string, number> = { lb: 1 / 2.20462, lbs: 1 / 2.20462, pound: 1 / 2.20462, pounds: 1 / 2.20462, kg: 1, kilogram: 1, kilograms: 1, g: 0.001, gram: 0.001, grams: 0.001, oz: 0.0283495, ounce: 0.0283495, ounces: 0.0283495 };
const MIN: Record<string, number> = { second: 1 / 60, seconds: 1 / 60, sec: 1 / 60, secs: 1 / 60, s: 1 / 60, minute: 1, minutes: 1, min: 1, mins: 1, hour: 60, hours: 60, hr: 60, hrs: 60, h: 60, day: 1440, days: 1440 };
const M: Record<string, number> = { inch: 0.0254, inches: 0.0254, in: 0.0254, foot: 0.3048, feet: 0.3048, ft: 0.3048, cm: 0.01, mm: 0.001, m: 1, meter: 1, meters: 1 };
const KM: Record<string, number> = { mile: 1.60934, miles: 1.60934, mi: 1.60934, km: 1, kilometer: 1, kilometers: 1, m: 0.001, meter: 0.001, meters: 0.001, ft: 0.0003048, feet: 0.0003048 };
const L: Record<string, number> = { liter: 1, liters: 1, litre: 1, litres: 1, l: 1, ml: 0.001, gallon: 3.78541, gallons: 3.78541, oz: 0.0295735, cup: 0.236588, cups: 0.236588 };
const HOUR: Record<string, number> = { second: 3600, seconds: 3600, minute: 60, minutes: 60, hour: 1, hours: 1, day: 1 / 8, days: 1 / 8, week: 1 / 48, weeks: 1 / 48 };

export function extractSpecs(text: string): Spec[] {
  const specs: Spec[] = [];
  const seen = new Set<string>();
  const push = (s: Spec) => { const k = `${s.kind}${s.op}${Math.round(s.value * 1e4)}`; if (!seen.has(k)) { seen.add(k); specs.push(s); } };
  let m: RegExpMatchArray | null;

  // mass budget — "under 50 pounds", "weighs less than 300g", "max 10 lb"
  const massRe = new RegExp(`(?:weighs?|weighing|mass(?:es)? of|heavier than)?\\s*${UNDER.source}(${N})\\s*(lbs?|pounds?|kgs?|kilograms?|grams?|g\\b|oz|ounces?)`, 'g');
  while ((m = massRe.exec(text))) {
    const v = +m[1] * (KG[m[2].replace(/s$/, 's')] ?? KG[m[2].replace(/s$/, '')] ?? KG[m[2]] ?? 1);
    push({ kind: 'mass', op: 'at_most', value: v, unit: 'kg', text: `weighs under ${m[0].replace(/^\D+/, '')}` });
  }
  // payload / supported load — "carry 20 lb", "supports a 250-pound rider"
  const loadRe = new RegExp(`(?:carry|carries|support(?:s|ing)?|holds?|lift(?:s|ing)?|bears?|payload(?: of)?|rider(?: of)?)\\s+(?:a\\s+|an\\s+)?(?:up to\\s+|at least\\s+)?(${N})[\\s-]?(lbs?|pounds?|kgs?|kilograms?|g\\b|grams?)`, 'g');
  while ((m = loadRe.exec(text)))
    push({ kind: 'load', op: 'at_least', value: +m[1].replace(/,/g, '') * (KG[m[2].replace(/s$/, 's')] ?? KG[m[2].replace(/s$/, '')] ?? KG[m[2]] ?? 1), unit: 'kg', text: m[0].replace(/^\D+/, '') });
  // duration — "for 8 hours" (at_least), "in under 3 seconds" (at_most)
  const durAtLeast = new RegExp(`(?:for|last(?:ing|s)?|run(?:ning)?|operat(?:e|ing)|work(?:ing)?|fly|fly for|stay|hold|keep|endure|survive|power)\\W{0,24}?(?:at least\\s+|over\\s+|more than\\s+|up to\\s+)?(${N})\\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?)\\b`, 'g');
  while ((m = durAtLeast.exec(text)))
    push({ kind: 'duration', op: 'at_least', value: +m[1].replace(/,/g, '') * (MIN[m[2]] ?? 1), unit: 'min', text: m[0].replace(/^\D+/, '') });
  const durAtMost = new RegExp(`(?:in|within|under|less than|faster than|no more than)\\s+(${N})\\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?)\\b`, 'g');
  while ((m = durAtMost.exec(text))) {
    // "operate for 8 hours" also hits /under 8/? no — 'in'/'within' only
    if (/(?:for|operat\w+|run\w*|work\w*)\s+[^.]{0,12}$/.test(text.slice(0, m.index))) continue;
    push({ kind: 'duration', op: 'at_most', value: +m[1].replace(/,/g, '') * (MIN[m[2]] ?? 1), unit: 'min', text: m[0] });
  }
  // cost — "under $500", "cost less than $15", "$100 max"
  const costRe = new RegExp(`(?:cost(?:s|ing)?|spend|budget(?:ed)?|price[d]?)?\\s*${UNDER.source}\\$(${N})`, 'g');
  while ((m = costRe.exec(text))) push({ kind: 'cost', op: 'at_most', value: +m[1].replace(/,/g, ''), unit: '$', text: m[0].replace(/^\D+/, '') });
  if ((m = text.match(new RegExp(`\\$(${N})\\s*(?:max|budget|cap|each|per unit|to make|to manufacture)`))))
    push({ kind: 'cost', op: 'at_most', value: +m[1].replace(/,/g, ''), unit: '$', text: m[0] });
  // capacity — "serve 200 people", "support 10,000 users", "seat 500"
  const capRe = new RegExp(`(?:serve|serves|seat|seats|support(?:s|ing)?|handle|handles|accommodate|hosts?|feed|process|deliver|clear(?:ing)?|fit|hold)\\s+(?:up to\\s+|at least\\s+|over\\s+|more than\\s+|the\\s+)?(${N})\\s*(?:(?:concurrent|simultaneous)\\s+)?(people|persons?|users?|orders?|customers?|guests?|riders?|passengers?|requests?|items|units|diners|patrons|calls|jobs|tasks|vehicles|audience|members|subscribers|seats)`, 'g');
  while ((m = capRe.exec(text)))
    push({ kind: 'count', op: 'at_least', value: +m[1].replace(/,/g, '').replace(/,/g, ''), unit: m[2], text: `${m[0]}` });
  // also noun-led: "100,000 concurrent users", "capacity of 500 seats"
  const capRe2 = new RegExp(`(${N})\\s+(?:(?:concurrent|simultaneous|daily|weekly|hourly|monthly)\\s+)?(users?|orders?|customers?|guests?|requests?|people|seats|subscribers|members|units\\s+of\\s+weekly\\s+capacity|units)`, 'g');
  while ((m = capRe2.exec(text))) {
    const idx = m.index ?? 0;
    if (text.slice(Math.max(0, idx - 9), idx).trim() && !/(?:to|of|for|a|an|,|with)\s*$/i.test(text.slice(0, idx))) continue;
    push({ kind: 'count', op: 'at_least', value: +m[1].replace(/,/g, ''), unit: m[2], text: m[0] });
  }
  // throughput — "500 orders a day", "1000 units per week"
  const rateRe = new RegExp(`([\\d,]+(?:\\.\\d+)?)\\s*(orders?|units|deliveries|requests?|jobs|tasks|meals|covers|cups|calls)\\s*(?:a|per|each)\\s*(second|minute|hour|day|week|month)`, 'g');
  while ((m = rateRe.exec(text)))
    push({ kind: 'rate', op: 'at_least', value: +m[1].replace(/,/g, '').replace(/,/g, '') * (HOUR[m[3]] ?? 1), unit: `${m[2]}/hr`, text: m[0] });
  // volume — "hold 2 liters"
  const volRe = new RegExp(`(?:hold|contain|carry|fit|store)s?\\s+(?:up to\\s+|at least\\s+)?(${N})\\s*(liters?|litres?|l\\b|ml|gallons?|cups?|oz)`, 'g');
  while ((m = volRe.exec(text))) push({ kind: 'volume', op: 'at_least', value: +m[1].replace(/,/g, '') * (L[m[2]] ?? 1), unit: 'L', text: m[0].replace(/^\D+/, '') });
  // distance — "travel at least 100 miles", "range of 50 km"
  const distRe = new RegExp(`(?:travel|range(?: of)?|go|fly|drive|cover|reach|commute)(?:s|ing)?\\s+(?:up to\\s+|at least\\s+|over\\s+|more than\\s+)?(${N})\\s*(miles?|mi\\b|km|kilometers?|meters?|m\\b|feet|ft)`, 'g');
  while ((m = distRe.exec(text))) push({ kind: 'distance', op: 'at_least', value: +m[1].replace(/,/g, '') * (KM[m[2]] ?? 1), unit: 'km', text: m[0].replace(/^\D+/, '') });
  // temperature — "above 140°F", "keeps over 60C"
  const tempRe = new RegExp(`(?:above|over|at least|≥|keep\\s+\\w+\\s+(?:above|over))\\s*(${N})\\s*°?\\s*([fc])\\b`, 'g');
  while ((m = tempRe.exec(text))) push({ kind: 'temperature', op: 'at_least', value: m[2] === 'c' ? +m[1] * 1.8 + 32 : +m[1], unit: '°F', text: m[0].replace(/^\D+/, '') });
  // enclosure — "fit inside a 2-foot enclosure", "under 30 cm"
  const dimRe = new RegExp(`(?:fit (?:in|inside|within)|smaller than|under|less than)\\s+(?:a\\s+)?(${N})[\\s-]?(feet|foot|ft|inches?|in\\b|cm|mm|meters?|m\\b)`, 'g');
  while ((m = dimRe.exec(text))) push({ kind: 'dimension', op: 'at_most', value: +m[1].replace(/,/g, '') * (M[m[2]] ?? 1), unit: 'm', text: m[0] });
  // stated power draw — "draws 40W", "uses 2 kW" (a variable, not a constraint)
  const powRe = new RegExp(`(?:draws?|uses?|consumes?|needs?|requires?)\\s+(?:about\\s+|roughly\\s+|around\\s+|~\\s*)?(${N})\\s*(kw|kilowatts?|watts?|w\\b)`, 'g');
  while ((m = powRe.exec(text))) push({ kind: 'power', op: 'at_least', value: +m[1].replace(/,/g, '') * (/^k/i.test(m[2]) ? 1000 : 1), unit: 'W', text: m[0] });

  return specs;
}

const specOf = (specs: Spec[], kind: Spec['kind'], op?: Spec['op']) => specs.find((s) => s.kind === kind && (!op || s.op === op));

// a variable whose value comes from a spec → 'known', from a
// heuristic → 'assumed', from nothing → 'unknown'
interface GenVar { key: string; label: string; unit?: string; get: (t: string) => { value: number | null; stated: boolean } }
const stated = (value: number | null) => ({ value, stated: value != null });
const assumed = (value: number | null) => ({ value, stated: false });

// ── relationship archetypes — the smallest defensible models ──

interface Archetype {
  id: string;
  score: (t: string, specs: Spec[]) => number;
  question: string;
  vars: GenVar[];
  evaluate: (p: Params, missing: Set<string>, ctx: { t: string; specs: Spec[] }) => EvalResult;
  constraintKeys: Record<Spec['kind'], string | undefined>;
  nextTest: (missing: string[], unmet: string[], t: string) => string;
}

const energyArchetype: Archetype = {
  id: 'energy-endurance',
  question: 'whether the required energy fits inside the mass budget',
  score: (t, s) =>
    (specOf(s, 'duration') ? 3 : 0) +
    (specOf(s, 'mass') ? 2 : 0) +
    (/battery|batteries|solar|charge|powered|energy|off[\s-]?grid|electric|cordless|power supply/.test(t) ? 3 : 0) +
    (/device|gadget|tool|sensor|appliance|lamp|pump|irrigation|monitor|wearable|beacon|robot|machine|system|drone|light/.test(t) ? 2 : 0),
  vars: [
    { key: 'durationH', label: 'operating duration', unit: 'h', get: (t) => { const d = specOf(extractSpecs(t), 'duration'); return stated(d ? d.value / 60 : null); } },
    { key: 'massBudget', label: 'mass budget', unit: 'kg', get: (t) => stated(specOf(extractSpecs(t), 'mass')?.value ?? null) },
    { key: 'battShare', label: 'battery share of mass', get: () => assumed(0.35) },
    { key: 'powerDraw', label: 'average power draw', unit: 'W', get: (t) => stated(specOf(extractSpecs(t), 'power')?.value ?? null) },
    { key: 'energyDensity', label: 'battery energy density', unit: 'Wh/kg', get: (t) => assumed(/lead|car battery/.test(t) ? 40 : /alkaline/.test(t) ? 110 : /sodium/.test(t) ? 130 : 240) },
    { key: 'usable', label: 'usable energy fraction', get: () => assumed(0.8) },
  ],
  constraintKeys: { mass: 'mass', load: undefined, duration: 'duration', cost: 'cost', count: undefined, volume: undefined, distance: undefined, temperature: undefined, dimension: undefined, power: undefined, rate: undefined },
  evaluate: (p, missing, ctx) => {
    const durH = p.durationH || (specOf(ctx.specs, 'duration')?.value ?? 0) / 60;
    const budgetKg = p.massBudget || 0;
    const battKg = budgetKg ? budgetKg * p.battShare : 0;
    const supplyWh = battKg * p.energyDensity * p.usable;
    const hasPower = !missing.has('powerDraw') && p.powerDraw > 0;
    const demandWh = hasPower ? p.powerDraw * durH : 0;
    const enduranceH = hasPower && supplyWh ? supplyWh / p.powerDraw : 0;
    const requiredBattKg = hasPower && durH ? demandWh / (p.energyDensity * p.usable) : 0;
    const requiredTotalKg = p.battShare ? requiredBattKg / p.battShare : 0;
    const outcomes: SimOutcome[] = [];
    if (battKg) outcomes.push({ label: 'usable stored energy', value: `${num(supplyWh)} Wh`, kind: 'derived', note: 'battery share × density × usable' });
    if (hasPower) outcomes.push({ label: 'energy the mission needs', value: `${num(demandWh)} Wh`, kind: 'derived', note: 'power draw × duration' });
    if (enduranceH) outcomes.push({ label: 'endurance on that battery', value: `${num(enduranceH, 1)} h`, kind: 'estimate' });
    if (requiredBattKg) outcomes.push({ label: 'battery mass the mission requires', value: `${num(requiredBattKg, 2)} kg (${lbOf(requiredBattKg)})`, kind: 'estimate' });
    if (!hasPower) outcomes.push({ label: 'cannot compute', value: 'power draw unknown', kind: 'known', note: 'the missing input' });
    return {
      metric: requiredBattKg || enduranceH, metricLabel: 'required battery mass', metricUnit: 'kg',
      actuals: { duration: enduranceH * 60 || undefined, mass: requiredTotalKg || undefined, cost: undefined },
      outcomes,
    };
  },
  nextTest: (missing, unmet) =>
    missing.includes('average power draw')
      ? 'One number unlocks the model: the average power draw in watts. Estimate it, measure a similar device, or state it — "it draws 40 watts".'
      : unmet.length
        ? `The energy the mission needs outweighs the budget (${unmet[0]}) — test a lower-power architecture or a higher-density cell.`
        : 'Prototype the hungriest component first — power draw is what this trade-off is really about.',
};

const throughputArchetype: Archetype = {
  id: 'throughput-capacity',
  question: 'whether the required throughput fits the units that provide it',
  score: (t, s) =>
    (specOf(s, 'rate') ? 4 : 0) +
    (specOf(s, 'count') ? 3 : 0) +
    (/serve|serves|support|handle|seat|seats|process|deliver|clear|evacuate|concurrent|users|orders|requests|audience|theater|theatre/.test(t) ? 3 : 0) +
    (/service|store|shop|website|app\b|api|platform|restaurant|café|kitchen|theater|theatre|venue|warehouse|delivery|logistics/.test(t) ? 2 : 0),
  vars: [
    { key: 'target', label: 'throughput required', unit: '/period', get: (t) => { const s = extractSpecs(t); const r = specOf(s, 'rate'); const c = specOf(s, 'count'); return stated(r?.value ?? c?.value ?? null); } },
    { key: 'stations', label: 'parallel units (exits, staff, servers)', get: (t) => { const m = t.match(/(\d+)\s*(exits?|doors?|lanes?|stations?|servers?|desks?|registers?|checkouts?|cooks?|baristas?|drivers?|couriers?|workers?|machines?|docks?|kitchens?)/); return m ? stated(+m[1]) : assumed(1); } },
    { key: 'ratePerHour', label: 'rate per unit', unit: '/hr', get: (t) => { const m = t.match(/(?:each|per)\s+\w[\w ]{0,20}?\s(?:handles?|serves?|processes?|clears?|does|makes?|delivers?|completes?|seats?)\s*(\d+(?:\.\d+)?)/); return stated(m ? +m[1] : null); } },
    { key: 'hours', label: 'window', unit: 'h', get: (t) => { const d = specOf(extractSpecs(t), 'duration'); return d ? stated(d.value / 60) : assumed(8); } },
  ],
  constraintKeys: { mass: undefined, load: undefined, duration: 'clearTime', cost: 'cost', count: 'capacity', volume: undefined, distance: undefined, temperature: undefined, dimension: undefined, power: undefined, rate: 'capacity' },
  evaluate: (p, missing) => {
    const perStation = p.target && p.stations ? p.target / p.stations : 0;
    const perHour = p.target && p.stations && p.hours ? p.target / (p.stations * p.hours) : 0;
    const hasRate = !missing.has('ratePerHour') && p.ratePerHour > 0;
    const capacity = hasRate ? p.stations * p.ratePerHour * p.hours : 0;
    const requiredStations = hasRate && p.hours ? p.target / (p.ratePerHour * p.hours) : 0;
    const outcomes: SimOutcome[] = [
      { label: 'required per unit', value: `${num(perHour, 1)}/hr${perStation ? ` (${num(perStation)} in the window)` : ''}`, kind: 'derived', note: 'target ÷ units ÷ window' },
    ];
    if (capacity) outcomes.push({ label: 'capacity at that rate', value: `${num(capacity)} per period`, kind: 'estimate' });
    if (requiredStations) outcomes.push({ label: 'units needed', value: `${num(requiredStations, 1)}`, kind: 'derived', note: 'target ÷ rate ÷ window' });
    if (!hasRate) outcomes.push({ label: 'cannot compute', value: 'per-unit rate unknown', kind: 'known', note: 'the missing input' });
    return {
      metric: requiredStations || perHour, metricLabel: 'units required', metricUnit: '',
      actuals: { capacity: capacity || undefined, clearTime: hasRate && p.stations && p.ratePerHour ? p.target / (p.stations * p.ratePerHour) * 60 : undefined },
      outcomes,
    };
  },
  nextTest: (missing) =>
    missing.includes('rate per unit')
      ? 'The number that decides this is what one unit can sustain — an exit, a server, a cook, a courier. Time one real unit, or state it: "each courier does 40 a day".'
      : 'Stress the window — the answer rides on how long the peak actually lasts.',
};

const massArchetype: Archetype = {
  id: 'mass-budget',
  question: 'whether the structure can meet its mass budget while carrying its load',
  score: (t, s) =>
    (specOf(s, 'mass') ? 3 : 0) +
    (specOf(s, 'load') ? 4 : 0) +
    (/desk|chair|bike|bicycle|shelf|bridge|frame|table|bench|structure|ladder|platform|trailer|deck|stage/.test(t) ? 3 : 0),
  vars: [
    { key: 'massBudget', label: 'mass budget', unit: 'kg', get: (t) => stated(specOf(extractSpecs(t), 'mass')?.value ?? null) },
    { key: 'load', label: 'load to carry', unit: 'kg', get: (t) => stated(specOf(extractSpecs(t), 'load')?.value ?? null) },
    { key: 'structureMass', label: 'structure mass', unit: 'kg', get: () => stated(null) },
    { key: 'material', label: 'primary material', unit: '', get: () => stated(null) },
  ],
  constraintKeys: { mass: 'mass', load: 'load', duration: undefined, cost: 'cost', count: undefined, volume: undefined, distance: undefined, temperature: undefined, dimension: undefined, power: undefined, rate: undefined },
  evaluate: (p) => {
    const ratio = p.load && p.massBudget ? p.load / p.massBudget : 0;
    const outcomes: SimOutcome[] = [];
    if (ratio) outcomes.push({
      label: 'load-to-mass ratio demanded',
      value: `${num(ratio, 1)} : 1`,
      kind: 'derived',
      note: ratio < 5 ? 'modest — common furniture structures' : ratio < 12 ? 'demanding — engineered frame territory' : 'severe — composite / engineered territory',
    });
    if (!missing0(p, 'structureMass')) outcomes.push({ label: 'structure mass', value: `${num(p.structureMass, 1)} kg`, kind: 'known' });
    outcomes.push({ label: 'cannot compute', value: 'structure + material unknown', kind: 'known', note: 'a bill of materials is the missing input' });
    return {
      metric: ratio, metricLabel: 'load-to-mass ratio demanded', metricUnit: ':1',
      actuals: {},
      outcomes,
    };
  },
  nextTest: () =>
    'List the main members with rough masses — the budget check is arithmetic once they are named, and the ratio says how exotic the structure must be.',
};
const missing0 = (p: Params, k: string) => !p[k];

const marginArchetype: Archetype = {
  id: 'cost-margin',
  question: 'whether unit economics can clear the stated costs',
  score: (t, s) =>
    (specOf(s, 'cost') ? 3 : 0) +
    (/sell|sales|subscri|saas|price|revenue|margin|retail|store|shop|marketplace|service|deliver/.test(t) ? 3 : 0) +
    (/\$\d/.test(t) ? 1 : 0),
  vars: [
    { key: 'price', label: 'price per unit', unit: '$', get: (t) => { const m = t.match(/\$(\d+(?:\.\d+)?)\s*(?:each|per|a (?:unit|month|bottle|can|order|ticket|user|customer)|price|sale)/); return stated(m ? +m[1] : null); } },
    { key: 'unitCost', label: 'unit cost', unit: '$', get: (t) => { const s = extractSpecs(t); const c = specOf(s, 'cost'); return c ? stated(c.value) : assumed(null); } },
    { key: 'volume', label: 'units a month', get: (t) => { const m = t.match(/(\d[\d,]*)\s*(?:units|orders|sales|customers|users|subscribers)\s*(?:a|per)\s*(?:month|week|day)/); return stated(m ? +m[1].replace(/,/g, '') * (/week/.test(m[0]) ? 4.3 : /day/.test(m[0]) ? 30 : 1) : null); } },
    { key: 'fixed', label: 'fixed cost a month', unit: '$', get: (t) => { const m = t.match(/\$(\d[\d,]*)\s*(?:a month|monthly|rent|fixed|overhead)/); return stated(m ? +m[1].replace(/,/g, '') : null); } },
  ],
  constraintKeys: { mass: undefined, load: undefined, duration: undefined, cost: 'cost', count: 'capacity', volume: undefined, distance: undefined, temperature: undefined, dimension: undefined, power: undefined, rate: 'capacity' },
  evaluate: (p, missing) => {
    const hasPrice = !missing.has('price') && p.price > 0;
    const hasCost = !missing.has('unitCost');
    const unit = hasPrice && hasCost ? p.price - p.unitCost : 0;
    const monthly = unit && p.volume ? unit * p.volume - (p.fixed || 0) : 0;
    const breakEven = unit && p.fixed ? p.fixed / unit : 0;
    const outcomes: SimOutcome[] = [];
    if (unit) outcomes.push({ label: 'margin a unit', value: signed(unit), kind: 'derived' });
    if (monthly) outcomes.push({ label: 'margin a month', value: `~${signed(monthly)}`, kind: 'estimate' });
    if (breakEven) outcomes.push({ label: 'break-even volume', value: `${num(Math.ceil(breakEven))} units/mo`, kind: 'derived', note: 'fixed ÷ unit margin' });
    if (!hasPrice || !hasCost) outcomes.push({ label: 'cannot compute', value: !hasPrice ? 'price unknown' : 'unit cost unknown', kind: 'known', note: 'the missing input' });
    return {
      metric: monthly, metricLabel: 'margin a month', metricUnit: '$',
      actuals: { cost: hasCost ? p.unitCost : undefined, capacity: p.volume || undefined },
      outcomes,
    };
  },
  nextTest: (missing, _u, t) =>
    missing.includes('price per unit')
      ? 'State a price — even a rough one — and the margin math becomes real.'
      : missing.includes('units a month')
        ? 'A channel guess turns this into a forecast: how many units could plausibly move in a month?'
        : /cost/.test(t) ? 'Get one real supplier quote — the unit cost is carrying the answer.' : 'Test the price with real buyers before trusting the margin.',
};

const ARCHETYPES: Archetype[] = [energyArchetype, throughputArchetype, massArchetype, marginArchetype];

// ── synthesis: specs + archetype → a working FeasModel ───────

function reqLabel(s: Spec): string {
  switch (s.kind) {
    case 'mass': return `weighs under ${num(s.value * 2.20462, s.value * 2.2 < 10 ? 1 : 0)} lb`;
    case 'load': return `carries ${num(s.value * 2.20462, 1)} lb`;
    case 'duration': return s.op === 'at_least' ? `runs at least ${s.value >= 60 ? `${num(s.value / 60, 1)} h` : `${num(s.value)} min`}` : `finishes in under ${num(s.value)} min`;
    case 'cost': return `costs under ${money(s.value)}`;
    case 'count': return `handles ${num(s.value)} ${s.unit}`;
    case 'rate': return `throughput of ${num(s.value, 1)}/hr`;
    case 'volume': return `holds ${num(s.value, 1)} L`;
    case 'distance': return `travels ${num(s.value, 1)} km`;
    case 'temperature': return `stays above ${num(s.value)}°F`;
    case 'dimension': return `fits inside ${num(s.value, 2)} m`;
    case 'power': return `draws ${num(s.value)} W`;
  }
}

export function genericModelFor(w: WorldState): FeasModel | null {
  const t = ideaText(w);
  const specs = extractSpecs(t);
  if (!specs.length) return null;
  let best: { a: Archetype; score: number } | null = null;
  for (const a of ARCHETYPES) {
    const score = a.score(t, specs);
    if (score >= 5 && score > (best?.score ?? 0)) best = { a, score };
  }
  if (!best) return null;
  const a = best.a;

  // constraints: every spec becomes a requirement; only the kinds
  // this archetype can compute get an actual — the rest stay open
  const requirements = (ww: WorldState): ReqDef[] =>
    extractSpecs(ideaText(ww)).filter((s) => s.kind !== 'power').map((s) => ({
      key: a.constraintKeys[s.kind] ?? s.kind,
      label: reqLabel(s),
      target: s.value,
      op: s.op,
      unit: s.unit,
      source: 'stated' as const,
    }));

  const variables: VarDef[] = a.vars.map((v) => ({
    key: v.key, label: v.label, unit: v.unit || undefined,
    infer: (ww) => v.get(ideaText(ww)).value,
    wasStated: (ww) => v.get(ideaText(ww)).stated,
  }));

  const missing = (ww: WorldState) => new Set(a.vars.filter((v) => v.get(ideaText(ww)).value == null).map((v) => v.key));

  return {
    id: `generic:${a.id}`,
    match: () => true,
    fidelity: `first-pass feasibility model — ${a.question}; generic relationships, not a domain solver`,
    uncertainty: 'Generic relationships only — the assumptions are yours to correct, and the missing inputs are listed rather than invented.',
    variables,
    requirements,
    evaluate: (p, miss) => a.evaluate(p, miss ?? missing(w), { t, specs }),
    nextTest: (_d, unmet) => a.nextTest(a.vars.filter((v) => v.get(t).value == null).map((v) => v.label), unmet, t),
  };
}
