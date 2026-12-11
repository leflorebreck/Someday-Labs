// ─────────────────────────────────────────────────────────────
// FEASIBILITY — a first-pass model is a way to think, not an
// answer. Each domain model: variables (tagged known / assumed /
// unknown), constraints (what the user asked for), a deterministic
// evaluate(), sensitivity by perturbation, and an honest verdict.
//
//   "Is there a plausible path under these assumptions?" — yes.
//   "Has this been demonstrated in the real world?" — never claimed.
//
// Fidelity labels are part of the output, not fine print.
// ─────────────────────────────────────────────────────────────

import type { WorldState, SimConstraint, SimOutcome, SimSensitivity, SimVariable, Simulation } from '../core/types';
import { genericModelFor } from './generic';
import { businessModel, COST_WORDS } from './business';
import { garmentModel } from './garment';
import { simulateLap, VEHICLE_WARNINGS } from './vehicle';
import { runDrive, groundFor, driveSpecFromParams } from '../world/drive';
import { simulateDrop } from './banana';
import { simulateRocket, ROCKET_DEFAULTS } from './rocket';
import { simulateFlight, TWO_STAGE_30KM } from './rocket2';
import { simulateTip } from './chairTip';
import { simulateMarble } from './marble';
import { simulateLaunch } from './launcher';
import { simulateMechanism, MECH_WARNINGS } from './mechanism';
import { MECH_SLIDE } from '../construct/mechanismAssembly';
import * as marble from '../construct/marbleAssembly';
import * as launcher from '../construct/launcherAssembly';
import { TOWER } from '../construct/towerAssembly';
import { paramsToConfig, defaultStage, MAX_STAGES } from '../construct/rocketAssembly';
import { configHashOf } from './experiment';
import { constructEnabled } from '../state/flags';
import { stateHash } from '../core/hash';

export interface Params { [k: string]: number }

export interface AssumptionSpec {
  candidates: string[];         // resolved against the live model's params
  label: string;
  op: 'set' | 'scale' | 'add';
  value: number;
  description: string;
  /** apply to EVERY candidate live in the params — "operating costs
      go up 10%" moves the whole ledger, not the first line found */
  all?: boolean;
  apply: (p: Params) => void;
}

export interface VarDef { key: string; label: string; unit?: string; infer: (w: WorldState) => number | null; wasStated?: (w: WorldState) => boolean; /** only live while the predicate holds — e.g. stage-3 params on a two-stage vehicle */ active?: (w: WorldState) => boolean }
export interface ReqDef { key: string; label: string; target: number; op: 'at_least' | 'at_most'; unit?: string; source: 'stated' | 'inferred' }
export interface EvalResult {
  metric: number; metricLabel: string; metricUnit?: string; outcomes: SimOutcome[]; actuals?: Record<string, number | undefined>;
  /** trajectory models attach the computed series + headline numbers */
  trajectory?: NonNullable<Simulation['trajectory']>;
  metrics?: Record<string, number | string | boolean | null | undefined>;
  solver?: string;
  modelVersion?: number;             // solver schema version — lands on the record
  status?: 'completed' | 'failed';
  events?: { t: number; kind: string; detail: string }[];
  warnings?: string[];
  /** the exact resolved inputs — immutable snapshot for experiment restore */
  configSnapshot?: Record<string, number>;
}

export interface FeasModel {
  id: string;
  match: (w: WorldState) => boolean;
  fidelity: string;
  uncertainty: string;
  variables: VarDef[];
  /** the world's own structure as parameters — an authored ledger's
      tiers and cost lines are variables; the count isn't fixed at
      authoring time, so the model grows the list from the world */
  extendVars?: (w: WorldState) => VarDef[];
  /** extra world state the model consumes beyond params and part
      transforms — the garment model reads the whole spec
      (silhouette, weave, color, details), so a spec change that
      touches no param still stales the run honestly */
  depExtra?: (w: WorldState) => unknown;
  requirements: (w: WorldState) => ReqDef[];
  evaluate: (p: Params, missing?: Set<string>, w?: WorldState) => EvalResult;
  nextTest: (dominant: string | undefined, unmet: string[]) => string;
}

const ideaText = (w: WorldState) =>
  `${w.subject ?? ''} ${w.descriptors.join(' ')} ${w.environment.location ?? ''} ${(w.requirements ?? []).join(' ')}`.toLowerCase();

const money = (n: number) => `$${Math.abs(Math.round(n)).toLocaleString()}`;
const signed = (n: number) => `${n < 0 ? '−' : ''}${money(n)}`;
const num = (n: number, d = 0) => n.toLocaleString(undefined, { maximumFractionDigits: d, minimumFractionDigits: d });
const F = (f: number) => `${num(f)}°F`;
const lb = (kg: number) => `${num(kg * 2.20462, 1)} lb`;

// number extraction from the user's own words — stated, not assumed
const qty = (t: string, re: RegExp): number | null => { const m = t.match(re); return m ? +m[1] : null; };
const pct = (t: string, re: RegExp): number | null => { const m = t.match(re); return m ? +m[1] / 100 : null; };

// ── business models ──────────────────────────────────────────

const restaurantModel: FeasModel = {
  id: 'restaurant',
  match: (w) => /restaurant|caf[ée]|coffee|pizzeria|diner|bistro|trattoria|eatery|bakery|bar\b|food/.test(ideaText(w)),
  fidelity: 'conceptual estimate — a way to think, not a projection',
  uncertainty: 'Demand, rent and staffing are the swinging variables; seasonality and competition aren’t modeled.',
  variables: [
    { key: 'seats', label: 'seats', infer: (w) => { const t = ideaText(w); const n = qty(t, /(\d+)[\s-]?(?:seat|cover)/); return n ?? (/tiny|intimate/.test(t) ? 18 : /small/.test(t) ? 30 : /large|big|grand/.test(t) ? 80 : 40); } },
    { key: 'ticket', label: 'average check', unit: '$', infer: (w) => { const t = ideaText(w); const n = qty(t, /\$(\d+)\s*(?:check|ticket|per head)/); return n ?? (/luxur|premium|fine dining|upscale|expensive/.test(t) ? 55 : /cheap|casual|fast/.test(t) ? 15 : 30); } },
    { key: 'rent', label: 'monthly rent', unit: '$', infer: (w) => { const t = ideaText(w); const n = qty(t, /\$(\d[\d,]*)\s*(?:rent|a month)/); return n ?? (/oxford|london|cambridge/.test(t) ? 3800 : /new york|san francisco|sf\b|chicago|la\b/.test(t) ? 6500 : 2400); } },
    { key: 'staff', label: 'monthly staff cost', unit: '$', infer: () => null }, // derived from seats below
    { key: 'turns', label: 'table turns a night', infer: () => 1.8 },
    { key: 'days', label: 'open days a week', infer: () => 6 },
    { key: 'foodPct', label: 'food cost share', infer: () => 0.32 },
    { key: 'demand', label: 'demand index', infer: () => 1 },
  ],
  requirements: (w) => { const t = ideaText(w); const r: ReqDef[] = []; const n = qty(t, /(\d+)[\s-]?seat/); if (n) r.push({ key: 'seats', label: `${n} seats`, target: n, op: 'at_least', source: 'stated' }); return r; },
  evaluate: (p) => {
    const seats = p.seats ?? 40;
    const staff = p.staff ?? Math.round(seats * 95);
    const covers = Math.round(seats * p.turns * p.demand);
    const revNight = covers * p.ticket;
    const revMonth = revNight * p.days * 4.3;
    const cost = p.rent + staff + revMonth * p.foodPct;
    const margin = revMonth - cost;
    return {
      metric: margin, metricLabel: 'margin a month', metricUnit: '$',
      actuals: { seats },
      outcomes: [
        { label: 'covers a night', value: `${covers}`, kind: 'derived', note: 'seats × turns × demand' },
        { label: 'revenue a night', value: money(revNight), kind: 'derived' },
        { label: 'revenue a month', value: `~${money(revMonth)}`, kind: 'estimate' },
        { label: 'cost a month', value: `~${money(cost)}`, kind: 'estimate', note: 'rent + staff + food at 32%' },
        { label: 'margin a month', value: `~${signed(margin)}`, kind: 'estimate' },
      ],
    };
  },
  nextTest: (d, unmet) => unmet.length ? `Stress ${unmet[0]} — the concept misses it under current assumptions.` : d === 'rent' ? 'Price the actual street, not the assumption.' : d === 'ticket' ? 'Test the check with a real menu draft.' : 'Talk to five people who would actually eat here.',
};

const hotelModel: FeasModel = {
  id: 'hotel',
  match: (w) => /hotel|motel|inn\b|lodge|resort|boutique stay|guest ?house/.test(ideaText(w)),
  fidelity: 'conceptual estimate — a way to think, not a projection',
  uncertainty: 'Occupancy and ADR dominate; seasonality is a single index, capital cost isn’t amortized.',
  variables: [
    { key: 'rooms', label: 'rooms', infer: (w) => qty(ideaText(w), /(\d+)[\s-]?room/) ?? (/tiny|boutique|small/.test(ideaText(w)) ? 18 : /large|big|grand/.test(ideaText(w)) ? 120 : 45) },
    { key: 'rate', label: 'nightly rate (ADR)', unit: '$', infer: (w) => qty(ideaText(w), /\$(\d+)\s*(?:a night|adr|rate)/) ?? (/luxur|premium|resort|boutique/.test(ideaText(w)) ? 220 : 140) },
    { key: 'occupancy', label: 'occupancy', infer: () => 0.68 },
    { key: 'fixed', label: 'fixed cost a month', unit: '$', infer: (w) => (qty(ideaText(w), /(\d+)[\s-]?room/) ?? 45) * 400 },
    { key: 'staff', label: 'staff cost a month', unit: '$', infer: (w) => (qty(ideaText(w), /(\d+)[\s-]?room/) ?? 45) * 250 },
    { key: 'varPct', label: 'variable cost share', infer: () => 0.22 },
    { key: 'demand', label: 'demand index', infer: () => 1 },
  ],
  requirements: (w) => { const t = ideaText(w); const r: ReqDef[] = []; const n = qty(t, /(\d+)[\s-]?room/); if (n) r.push({ key: 'rooms', label: `${n} rooms`, target: n, op: 'at_least', source: 'stated' }); return r; },
  evaluate: (p) => {
    const revMonth = p.rooms * p.rate * p.occupancy * 30 * p.demand;
    const cost = p.fixed + p.staff + revMonth * p.varPct;
    const margin = revMonth - cost;
    const revPar = p.rate * p.occupancy;
    return {
      metric: margin, metricLabel: 'margin a month', metricUnit: '$',
      actuals: { rooms: p.rooms, occupancy: p.occupancy },
      outcomes: [
        { label: 'RevPAR', value: money(revPar), kind: 'derived', note: 'rate × occupancy' },
        { label: 'revenue a month', value: `~${money(revMonth)}`, kind: 'estimate', note: 'rooms × rate × occupancy × 30' },
        { label: 'cost a month', value: `~${money(cost)}`, kind: 'estimate', note: 'fixed + staff + 22% variable' },
        { label: 'margin a month', value: `~${signed(margin)}`, kind: 'estimate' },
      ],
    };
  },
  nextTest: (d, unmet) => unmet.length ? `Stress ${unmet[0]} — it’s the stated requirement at risk.` : d === 'occupancy' ? 'Check comp-set occupancy for the actual town — the model rides on it.' : d === 'rate' ? 'Test the rate against real comps nearby.' : 'Walk the calendar — seasonality is a single number here.',
};

const beverageModel: FeasModel = {
  id: 'beverage',
  match: (w) => /water|beverage|drink|soda|seltzer|kombucha|juice|coffee brand|tea brand|bottle|aluminum can|packag/.test(ideaText(w)),
  fidelity: 'conceptual estimate — a way to think, not a forecast',
  uncertainty: 'Volume is a guess until there’s a channel conversation; unit cost swings with quantity.',
  variables: [
    { key: 'price', label: 'unit price', unit: '$', infer: (w) => qty(ideaText(w), /\$(\d+(?:\.\d+)?)\s*(?:a (?:bottle|can|unit)|each|price)/) ?? (/luxur|premium|upscale/.test(ideaText(w)) ? 4.5 : 2.5) },
    { key: 'cost', label: 'unit cost', unit: '$', infer: (w) => { const t = ideaText(w); const c = qty(t, /\$(\d+(?:\.\d+)?)\s*(?:to make|cost|each to manufacture)/); const pr = qty(t, /\$(\d+(?:\.\d+)?)\s*(?:a (?:bottle|can|unit)|each|price)/) ?? (/luxur|premium|upscale/.test(t) ? 4.5 : 2.5); return c ?? pr * 0.42; } },
    { key: 'volume', label: 'units a month', infer: (w) => qty(ideaText(w), /(\d[\d,]*)\s*(?:units|bottles|cans)\s*(?:a month|monthly)?/) ?? 8000 },
    { key: 'channel', label: 'channel margin share', infer: () => 0.3 },
    { key: 'demand', label: 'demand index', infer: () => 1 },
  ],
  requirements: () => [],
  evaluate: (p) => {
    const unit = (p.price - p.cost) * (1 - p.channel);
    const monthly = unit * p.volume * p.demand;
    return {
      metric: monthly, metricLabel: 'margin a month', metricUnit: '$',
      outcomes: [
        { label: 'margin a unit', value: money(unit), kind: 'derived', note: 'after 30% channel' },
        { label: 'units a month', value: Math.round(p.volume * p.demand).toLocaleString(), kind: 'estimate' },
        { label: 'margin a month', value: `~${signed(monthly)}`, kind: 'estimate' },
      ],
    };
  },
  nextTest: (d) => d === 'cost' ? 'Get one real co-packer quote — unit cost is carrying the answer.' : 'Test the price with ten strangers at a real shelf.',
};

// ── engineering models — first-pass relationships only ───────

const droneModel: FeasModel = {
  id: 'drone',
  match: (w) => /drone|quadrotor|quadcopter|multirotor|uav|vtol/.test(ideaText(w)),
  fidelity: 'exploratory model — requires engineering validation and physical testing',
  uncertainty: 'Hover-only first-pass: no wind, no maneuvering, constant efficiency. Real flight is worse than this number.',
  variables: [
    { key: 'payload', label: 'payload', unit: 'kg', infer: (w) => { const t = ideaText(w); const lbv = qty(t, /(\d+(?:\.\d+)?)[\s-]?(?:pound|lb)/); const kgv = qty(t, /(\d+(?:\.\d+)?)\s*kg/); return lbv != null ? lbv / 2.20462 : kgv ?? 5; } },
    { key: 'battFrac', label: 'battery mass share', infer: () => 0.35 },
    { key: 'structFrac', label: 'structure mass share', infer: () => 0.25 },
    { key: 'energyDensity', label: 'battery energy density', unit: 'Wh/kg', infer: () => 240 },
    { key: 'powerPerKg', label: 'hover power per kg', unit: 'W/kg', infer: () => 140 },
    { key: 'massFactor', label: 'mass growth factor', infer: () => 1 },
    { key: 'reserve', label: 'energy reserve', infer: () => 0.2 },
  ],
  requirements: (w) => {
    const t = ideaText(w); const r: ReqDef[] = [];
    const mins = qty(t, /(\d+)\s*min/); const hrs = qty(t, /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)/);
    const target = mins ?? (hrs != null ? hrs * 60 : null);
    if (target) r.push({ key: 'flightTime', label: `fly ${target} minutes`, target, op: 'at_least', unit: 'min', source: 'stated' });
    const plb = qty(t, /(\d+(?:\.\d+)?)[\s-]?(?:pound|lb)/); const pkg = qty(t, /(\d+(?:\.\d+)?)\s*kg/);
    if (plb != null || pkg != null) { const kg = plb != null ? plb / 2.20462 : pkg!; r.push({ key: 'payload', label: `carry ${num(kg, 1)} kg payload`, target: kg, op: 'at_least', unit: 'kg', source: 'stated' }); }
    return r;
  },
  evaluate: (p) => {
    // m = payload·massFactor + structure + battery; structure & battery are mass fractions
    const m = (p.payload * p.massFactor) / Math.max(0.05, 1 - p.structFrac - p.battFrac);
    const batt = m * p.battFrac;
    const power = m * p.powerPerKg;                    // hover watts
    const energy = batt * p.energyDensity * (1 - p.reserve); // usable Wh
    const minutes = (energy / power) * 60;
    return {
      metric: minutes, metricLabel: 'flight time', metricUnit: 'min',
      actuals: { flightTime: minutes, payload: p.payload },
      outcomes: [
        { label: 'total mass', value: `${num(m, 1)} kg (${lb(m)})`, kind: 'derived', note: 'payload + structure + battery' },
        { label: 'battery mass', value: `${num(batt, 1)} kg`, kind: 'derived' },
        { label: 'hover power', value: `${num(power)} W`, kind: 'derived' },
        { label: 'usable energy', value: `${num(energy)} Wh`, kind: 'derived' },
        { label: 'flight time', value: `${num(minutes)} min`, kind: 'estimate' },
      ],
    };
  },
  nextTest: (d, unmet) => unmet.some((u) => u.includes('fly'))
    ? d === 'energyDensity'
      ? 'Evaluate a higher-density battery architecture — energy density is the binding constraint.'
      : `Stress ${d ?? 'the binding variable'} — flight time misses under current assumptions.`
    : 'Prototype the heaviest variant first — mass assumptions are where this design lives or dies.',
};

const vesselModel: FeasModel = {
  id: 'thermal-vessel',
  match: (w) => /mug|thermos|flask|bottle|tumbler|vessel|container|cooler|lunchbox|insulat/.test(ideaText(w)) && /(?:coffee|tea|soup|hot|cold|warm|°|deg|temperature)/.test(ideaText(w)),
  fidelity: 'exploratory model — requires physical testing and qualified review',
  uncertainty: 'Lumped-capacity cooling, no evaporative losses, lid treated as negligible. Real retention is worse.',
  variables: [
    { key: 'volume', label: 'volume', unit: 'ml', infer: (w) => qty(ideaText(w), /(\d+)\s*(?:ml|millilit)/) ?? (qty(ideaText(w), /(\d+)\s*(?:oz|ounce)/) ?? 12) * 29.57 },
    { key: 'insulU', label: 'insulation U-value', unit: 'W/m²K', infer: (w) => { const t = ideaText(w); return /vacuum|thermos|travel/.test(t) ? 0.6 : /foam|insulat/.test(t) ? 2.2 : /double/.test(t) ? 4.5 : 12; } },
    { key: 'wallMm', label: 'shell thickness', unit: 'mm', infer: () => 0.8 },
    { key: 'density', label: 'shell density', unit: 'g/cm³', infer: (w) => { const t = ideaText(w); return /plastic|poly/.test(t) ? 1.1 : /titanium/.test(t) ? 4.5 : /glass/.test(t) ? 2.5 : 7.9; } },
    { key: 'costKg', label: 'material cost', unit: '$/kg', infer: (w) => /titanium/.test(ideaText(w)) ? 90 : /plastic|poly/.test(ideaText(w)) ? 6 : /glass/.test(ideaText(w)) ? 8 : 12 },
    { key: 'startF', label: 'starting temp', unit: '°F', infer: () => 195 },
    { key: 'ambientF', label: 'ambient temp', unit: '°F', infer: () => 70 },
  ],
  requirements: (w) => {
    const t = ideaText(w); const r: ReqDef[] = [];
    const temp = qty(t, /(?:above|over|at least|≥)\s*(\d+)\s*°?\s*f/);
    const hrs = qty(t, /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?)/);
    if (temp != null) r.push({ key: 'tempAfter', label: `stays above ${F(temp)}${hrs ? ` for ${num(hrs)}h` : ''}`, target: temp, op: 'at_least', unit: '°F', source: 'stated' });
    const grams = qty(t, /(?:under|below|less than|≤|max)\s*(\d+)\s*g(?:rams?)?\b/);
    if (grams != null) r.push({ key: 'mass', label: `weighs under ${num(grams)}g`, target: grams, op: 'at_most', unit: 'g', source: 'stated' });
    const cost = qty(t, /(?:under|below|less than|≤|max)\s*\$(\d+(?:\.\d+)?)/);
    if (cost != null) r.push({ key: 'cost', label: `costs under $${num(cost)} to make`, target: cost, op: 'at_most', unit: '$', source: 'stated' });
    return r;
  },
  evaluate: (p) => {
    // lumped-capacity Newton cooling through a cylinder wall
    const vL = p.volume / 1000;
    const r = Math.cbrt((p.volume / 1e6) / (Math.PI * 2.5)); // h≈2.5r, m
    const area = 2 * Math.PI * r * r + 2 * Math.PI * r * (2.5 * r); // m²
    const waterKg = vL;
    const hrs = 8;
    const k = (p.insulU * area) / (waterKg * 4186) * 3600; // per hour
    const tempAfter = p.ambientF + (p.startF - p.ambientF) * Math.exp(-k * hrs);
    const shellMass = area * (p.wallMm / 1000) * p.density * 1e6 + 55; // g — m³ × (g/cm³ → g/m³), incl. lid
    const cost = (shellMass / 1000) * p.costKg + 3.2; // + lid & assembly
    return {
      metric: tempAfter, metricLabel: 'temp after 8h', metricUnit: '°F',
      actuals: { tempAfter, mass: shellMass, cost },
      outcomes: [
        { label: 'temp after 8h', value: F(tempAfter), kind: 'derived', note: 'lumped cooling' },
        { label: 'shell mass', value: `${num(shellMass)} g`, kind: 'derived' },
        { label: 'unit cost', value: `~${money(cost)}`, kind: 'estimate', note: 'material + lid + assembly' },
      ],
    };
  },
  nextTest: (_d, unmet) => unmet.length ? `The binding requirement is ${unmet[0]} — try a better insulation class or a different geometry.` : 'Build a physical prototype — lumped cooling overstates real retention.',
};

// ── rocket — a trajectory model, not a static evaluator ──────
// evaluate() runs the actual integrator in ./rocket.ts. Numbers
// come out of the ODE, never from a lookup table.
const numSI = (t: string, re: RegExp, unit: 'kn' | 'mn' | 'kg' | 'km' | 'm' | 's'): number | null => {
  const m = t.match(re); if (!m) return null;
  let n = +m[1]; if (!Number.isFinite(n)) return null;
  const u = (m[2] ?? '').toLowerCase();
  if (/^mn/.test(u) || unit === 'mn' && /m/.test(u)) n *= 1e6;
  else if (/^kn/.test(u) || (unit === 'kn' && /k/.test(u))) n *= 1e3;
  else if (/^km|^kilometer/.test(u)) n *= 1e3;
  else if (/\btonne|\bt\b/.test(u) && unit === 'kg') n *= 1e3;
  return n;
};

const rocketModel: FeasModel = {
  id: 'rocket',
  match: (w) => /rocket|missile|launch(?:er| vehicle)|sounding|spacecraft|booster/.test(ideaText(w)),
  fidelity: 'simplified vertical-ascent model — exploratory, not a flight prediction, not orbital analysis',
  uncertainty: 'One-dimensional flight: constant thrust and Isp, no gravity turn, no staging, no wind, exponential atmosphere. Reaching an altitude is not reaching orbit. Requires engineering validation before it means anything physical.',
  variables: [
    { key: 'thrust', label: 'engine thrust', unit: 'N', infer: (w) => numSI(ideaText(w), /(?:thrust(?:\s*of)?|engines?\s*(?:produce|of|at)?)\s*(\d+(?:\.\d+)?)\s*(mn|kn|n)\b/i, 'kn') ?? ROCKET_DEFAULTS.thrust, wasStated: (w) => /\d+\s*(?:mn|kn|n)\b/i.test(ideaText(w)) && /thrust|engine/.test(ideaText(w)) },
    { key: 'isp', label: 'specific impulse', unit: 's', infer: (w) => numSI(ideaText(w), /(?:isp|specific impulse)\s*(?:of|is|=)?\s*(\d+(?:\.\d+)?)\s*(s|sec)?/i, 's') ?? ROCKET_DEFAULTS.isp, wasStated: (w) => /isp|specific impulse/.test(ideaText(w)) && /\d/.test(ideaText(w)) },
    { key: 'dryMass', label: 'dry mass', unit: 'kg', infer: (w) => numSI(ideaText(w), /(?:dry mass|empty mass|structure)\s*(?:of|is|=)?\s*(\d[\d,]*)\s*(kg|t|tonnes?)?/i, 'kg') ?? ROCKET_DEFAULTS.dryMass, wasStated: (w) => /dry mass|empty mass/.test(ideaText(w)) && /\d/.test(ideaText(w)) },
    { key: 'propMass', label: 'propellant mass', unit: 'kg', infer: (w) => numSI(ideaText(w), /(?:propellant|fuel)\s*(?:mass|load|of|is|=)?\s*(\d[\d,]*)\s*(kg|t|tonnes?)?/i, 'kg') ?? ROCKET_DEFAULTS.propMass, wasStated: (w) => /propellant|fuel/.test(ideaText(w)) && /\d/.test(ideaText(w)) },
    { key: 'diameter', label: 'body diameter', unit: 'm', infer: (w) => numSI(ideaText(w), /(\d+(?:\.\d+)?)\s*(m|meters?)\s*(?:in\s+)?diameter|diameter\s*(?:of|is|=)?\s*(\d+(?:\.\d+)?)/i, 'm') ?? ROCKET_DEFAULTS.diameter, wasStated: (w) => /diameter/.test(ideaText(w)) && /\d/.test(ideaText(w)) },
    { key: 'cd', label: 'drag coefficient', infer: (w) => { const m = ideaText(w).match(/(?:cd|drag coefficient)\s*(?:of|is|=)?\s*(\d+(?:\.\d+)?)/i); return m ? +m[1] : ROCKET_DEFAULTS.cd; }, wasStated: (w) => /cd|drag coefficient/.test(ideaText(w)) && /\d/.test(ideaText(w)) },
    { key: 'targetAlt', label: 'target altitude', unit: 'm', infer: (w) => numSI(ideaText(w), /(?:reach|target|hit|attain|aim for|fly to|get to)\s*(?:an?\s*)?(?:target\s+)?(?:altitude\s*(?:of|target)?\s*|about\s+)?\s*(\d[\d,]*)\s*(km|kilometers?|m)\b/i, 'km') ?? ROCKET_DEFAULTS.targetAlt, wasStated: (w) => /reach|target/.test(ideaText(w)) && /\d/.test(ideaText(w)) },
    { key: 'length', label: 'overall length', unit: 'm', infer: (w) => numSI(ideaText(w), /(\d+(?:\.\d+)?)\s*(m|meters?)\s*tall|length\s*(?:of|is|=)?\s*(\d+(?:\.\d+)?)/i, 'm') ?? ROCKET_DEFAULTS.length, wasStated: (w) => /tall|length/.test(ideaText(w)) && /\d/.test(ideaText(w)) },
    { key: 'stageCount', label: 'stages', infer: (w) => { const m = ideaText(w).match(/(\d+)[\s-]?stage/); return m ? +m[1] : ROCKET_DEFAULTS.stageCount; }, wasStated: (w) => /stage/.test(ideaText(w)) && /\d/.test(ideaText(w)) },
    { key: 'h0', label: 'initial altitude', unit: 'm', infer: () => ROCKET_DEFAULTS.h0 },
    { key: 'v0', label: 'initial velocity', unit: 'm/s', infer: () => ROCKET_DEFAULTS.v0 },
  ],
  requirements: (w) => {
    const t = ideaText(w); const r: ReqDef[] = [];
    // the target is stated three possible ways: in the idea text, as a
    // pending assumption ("target altitude → 15 km"), or already
    // persisted in simParams from an earlier run
    const fromDraft = (w.simDraft ?? [])
      .map((d) => parseAssumption(d.text ?? ''))
      .find((s) => s?.candidates.includes('targetAlt'))?.value;
    const n = fromDraft ?? numSI(t, /(?:reach|target|hit|attain|aim for|fly to|get to)\s*(?:an?\s*)?(?:target\s+)?(?:altitude\s*(?:of|target)?\s*|about\s+)?\s*(\d[\d,]*)\s*(km|kilometers?|m)\b/i, 'km') ?? w.simParams?.targetAlt;
    if (n != null) r.push({ key: 'apogee', label: `reach ${n >= 1000 ? `${n / 1000} km` : `${n} m`} altitude`, target: n, op: 'at_least', unit: 'm', source: 'stated' });
    else if (/reach|target altitude|altitude/.test(t)) r.push({ key: 'apogee', label: `reach ${ROCKET_DEFAULTS.targetAlt / 1000} km altitude`, target: ROCKET_DEFAULTS.targetAlt, op: 'at_least', unit: 'm', source: 'inferred' });
    return r;
  },
  evaluate: (p) => {
    const res = simulateRocket(p);
    const m = res.metrics;
    const km = (v: number) => `${(v / 1000).toFixed(1)} km`;
    const outcomes: SimOutcome[] = [
      { label: 'max altitude', value: km(m.apogee), kind: 'derived', note: `simulated · ${m.termination}` },
      { label: 'max velocity', value: `${Math.round(m.vmax)} m/s (Mach ${(m.vmax / 343).toFixed(1)})`, kind: 'estimate' },
      { label: 'max acceleration', value: `${(m.amax / 9.80665).toFixed(1)} g`, kind: 'estimate' },
      { label: 'burn time', value: m.tBurnout != null ? `${m.tBurnout.toFixed(0)} s` : 'engine never lit', kind: 'derived' },
      { label: 'propellant burned', value: `${Math.round(m.propUsed)} kg of ${Math.round(p.propMass)}`, kind: 'derived' },
      { label: 'flight duration', value: `${m.duration.toFixed(0)} s`, kind: 'derived' },
    ];
    if (!res.ok) outcomes.unshift({ label: 'cannot fly', value: res.issues.join('; '), kind: 'derived' });
    else if (!m.liftOff) outcomes.unshift({ label: 'did not lift', value: `T/W ${(p.thrust / ((p.dryMass + p.propMass) * 9.80665)).toFixed(2)} — needs > 1`, kind: 'derived' });
    else if (m.targetAlt > 0) outcomes.unshift({ label: m.targetMet ? 'target reached' : 'target missed', value: `${km(m.apogee)} vs ${km(m.targetAlt)}`, kind: 'derived', note: 'vertical apogee, not orbit' });
    return {
      metric: m.apogee, metricLabel: 'max altitude', metricUnit: 'm',
      actuals: { apogee: m.apogee, vmax: m.vmax, flightTime: m.duration },
      outcomes,
      trajectory: res.points,
      metrics: { ...m, targetAlt: m.targetAlt, solverNote: res.solver },
      solver: res.solver,
      status: res.ok ? 'completed' : 'failed',
    };
  },
  nextTest: (d, unmet) => unmet.length
    ? (d === 'thrust' || d === 'isp' || d === 'propMass'
      ? `Propulsion (${d}) is the binding constraint — stress it before trusting the altitude number.`
      : `Stress ${d ?? 'the dominant variable'} — the target misses under current parameters.`)
    : 'The trajectory closes under these assumptions — the next honest step is a wind/temperature dispersion case, not more altitude.',
};

// ── staged rocket — the construct-flagged trajectory model ────
// Same model id ('rocket') as the single-stage model: the flag
// swaps which solver owns the domain, not the domain. Params are
// flat canonical keys — s1.dryMass … sN.isp, plus vehicle-level
// cd/diameter/length/targetAlt — so simParams, comparisons and
// undo all keep working unchanged.
const stageNum = (w: WorldState): number => {
  const t = ideaText(w);
  const m = t.match(/(\d+)[\s-]?stage/) ?? t.match(/\b(two|three|single|one)[\s-]?stage/);
  const n = m ? (m[1] === 'two' ? 2 : m[1] === 'three' ? 3 : m[1] === 'single' || m[1] === 'one' ? 1 : +m[1]) : TWO_STAGE_30KM.stages.length;
  return Math.max(1, Math.min(MAX_STAGES, n));
};

const stagedVars: VarDef[] = [];
for (let i = 1; i <= MAX_STAGES; i++) {
  const d = defaultStage(i - 1);
  const live = (w: WorldState) => stageNum(w) >= i || (w.simParams?.[`s${i}.thrust`] ?? 0) > 0;
  const ordinal = ['', 'first', 'second', 'third'][i];
  const stageText = (w: WorldState, re: RegExp, unit: 'kn' | 'kg' | 's') => numSI(ideaText(w), re, unit);
  stagedVars.push(
    { key: `s${i}.dryMass`, label: `stage ${i} dry mass`, unit: 'kg', active: live,
      infer: (w) => stageText(w, new RegExp(`(?:stage ${i}|${ordinal}[- ]stage)[^\\d]{0,24}dry mass\\D*(\\d[\\d,]*)\\s*(kg|t|tonnes?)`, 'i'), 'kg') ?? d.dryMass },
    { key: `s${i}.propMass`, label: `stage ${i} propellant`, unit: 'kg', active: live,
      infer: (w) => stageText(w, new RegExp(`(?:stage ${i}|${ordinal}[- ]stage)[^\\d]{0,24}propellant\\D*(\\d[\\d,]*)\\s*(kg|t|tonnes?)`, 'i'), 'kg') ?? d.propMass },
    { key: `s${i}.thrust`, label: `stage ${i} thrust`, unit: 'N', active: live,
      infer: (w) => stageText(w, new RegExp(`(?:stage ${i}|${ordinal}[- ]stage)[^\\d]{0,24}thrust\\D*(\\d[\\d,]*)\\s*(kn|mn|n)\\b`, 'i'), 'kn') ?? d.thrust },
    { key: `s${i}.isp`, label: `stage ${i} specific impulse`, unit: 's', active: live,
      infer: (w) => stageText(w, new RegExp(`(?:stage ${i}|${ordinal}[- ]stage)[^\\d]{0,24}(?:isp|specific impulse)\\D*(\\d+(?:\\.\\d+)?)\\s*(s|sec)`, 'i'), 's') ?? d.isp },
    { key: `s${i}.coast`, label: `stage ${i} separation coast`, unit: 's', active: live,
      infer: () => d.coastAfter ?? 0 },
  );
}

const stagedRocketModel: FeasModel = {
  id: 'rocket',
  match: (w) => constructEnabled() && /rocket|missile|launch(?:er| vehicle)|sounding|spacecraft|booster/.test(ideaText(w)),
  fidelity: 'Exploratory vertical-flight analysis — staged 1-D ascent/descent, not a flight prediction, not orbital analysis',
  uncertainty: 'Vertical ascent only: constant thrust, Isp and Cd per stage, no gravity turn, wind or dispersion; altitude ≠ orbit. Constant-T/Isp/Cd are simplifying assumptions — Cd especially matters near Mach 1. Illustrative parameters, not a real vehicle.',
  variables: [
    ...stagedVars,
    { key: 'stageCount', label: 'stages', infer: stageNum, wasStated: (w) => /stage/.test(ideaText(w)) && /\d|two|three|single/.test(ideaText(w)) },
    { key: 'cd', label: 'drag coefficient', infer: (w) => { const m = ideaText(w).match(/(?:cd|drag coefficient)\s*(?:of|is|=)?\s*(\d+(?:\.\d+)?)/i); return m ? +m[1] : TWO_STAGE_30KM.cd; }, wasStated: (w) => /cd|drag coefficient/.test(ideaText(w)) && /\d/.test(ideaText(w)) },
    { key: 'diameter', label: 'body diameter', unit: 'm', infer: (w) => numSI(ideaText(w), /(\d+(?:\.\d+)?)\s*(m|meters?)\s*(?:in\s+)?diameter|diameter\s*(?:of|is|=)?\s*(\d+(?:\.\d+)?)/i, 'm') ?? TWO_STAGE_30KM.diameter ?? 0.85, wasStated: (w) => /diameter/.test(ideaText(w)) && /\d/.test(ideaText(w)) },
    { key: 'length', label: 'overall length', unit: 'm', infer: (w) => numSI(ideaText(w), /(\d+(?:\.\d+)?)\s*(m|meters?)\s*tall|length\s*(?:of|is|=)?\s*(\d+(?:\.\d+)?)/i, 'm') ?? 8, wasStated: (w) => /tall|length/.test(ideaText(w)) && /\d/.test(ideaText(w)) },
    { key: 'targetAlt', label: 'target altitude', unit: 'm', infer: (w) => numSI(ideaText(w), /(?:reach|target|hit|attain|aim for|fly to|get to)\s*(?:an?\s*)?(?:target\s+)?(?:altitude\s*(?:of|target)?\s*|about\s+)?\s*(\d[\d,]*)\s*(km|kilometers?|m)\b/i, 'km') ?? TWO_STAGE_30KM.targetAlt ?? 0, wasStated: (w) => /reach|target/.test(ideaText(w)) && /\d/.test(ideaText(w)) },
    { key: 'h0', label: 'initial altitude', unit: 'm', infer: () => 0 },
    { key: 'v0', label: 'initial velocity', unit: 'm/s', infer: () => 0 },
    // recovery — "reusable" is an inference to a single parachute on
    // the returning stack; the solver declares the simplification.
    { key: 'chuteArea', label: 'main chute area', unit: 'm²',
      infer: (w) => numSI(ideaText(w), /(?:chute|parachute|canopy)\s*(?:area\s*)?(?:of|is|=)?\s*(\d+(?:\.\d+)?)\s*(?:m2|m²|sq\s*m|square meters?)/i, 'm') ?? (/reusable|recover|parachute|\bchute\b|lands? (?:back|soft|gently)|touches? down/i.test(ideaText(w)) ? 6 : 0),
      wasStated: (w) => /(?:chute|parachute|canopy)\s*(?:area\s*)?(?:of|is|=)?\s*(\d+(?:\.\d+)?)\s*(?:m2|m²|sq\s*m|square meters?)/i.test(ideaText(w)) },
    { key: 'deployAlt', label: 'chute deploy altitude', unit: 'm',
      infer: (w) => numSI(ideaText(w), /deploy(?:s|ed|ment)?\s*(?:the chute\s*|at\s*)?(?:an? altitude of\s*)?(?:at\s+)?(\d[\d,]*)\s*(km|kilometers?|m)\b/i, 'km') ?? (/reusable|recover|parachute|\bchute\b/.test(ideaText(w)) ? 1200 : 0),
      wasStated: (w) => /deploy/.test(ideaText(w)) && /\d/.test(ideaText(w)) },
  ],
  requirements: rocketModel.requirements,
  evaluate: (p) => {
    const res = simulateFlight(paramsToConfig(p));
    const m = res.metrics;
    const km = (v: number) => `${(v / 1000).toFixed(1)} km`;
    const outcomes: SimOutcome[] = [
      { label: 'max altitude', value: km(m.apogee), kind: 'derived', note: `simulated · ${m.termination}` },
      { label: 'max velocity', value: `${Math.round(m.vmax)} m/s (Mach ${(m.vmax / 343).toFixed(1)})`, kind: 'estimate' },
      { label: 'max acceleration', value: `${(m.amax / 9.80665).toFixed(1)} g`, kind: 'estimate' },
      { label: 'max-Q', value: m.maxQ ? `${(m.maxQ / 1000).toFixed(1)} kPa at t=${m.tMaxQ.toFixed(0)} s` : 'n/a', kind: 'derived' },
      { label: 'burnouts', value: m.burnouts.length ? m.burnouts.map((t, i) => `stage ${i + 1} @ ${t.toFixed(0)} s`).join(' · ') : 'engine never lit', kind: 'derived' },
      { label: 'propellant burned', value: `${Math.round(m.propUsed)} kg of ${Math.round(p[`s1.propMass`] + (p[`s2.propMass`] ?? 0) + (p[`s3.propMass`] ?? 0))}`, kind: 'derived' },
      { label: 'flight duration', value: `${m.duration.toFixed(0)} s`, kind: 'derived' },
      ...(m.vImpact != null ? [{ label: 'touchdown', value: `${m.vImpact.toFixed(1)} m/s${m.tDeploy != null ? ' — under chute' : ' — ballistic'}`, kind: 'derived' as const, note: m.tDeploy != null ? `chute deployed at t=${m.tDeploy.toFixed(1)} s — survivability not modeled` : 'no recovery system modeled' }] : []),
    ];
    if (!res.ok) outcomes.unshift({ label: 'cannot fly', value: res.issues.join('; '), kind: 'derived' });
    else if (!m.liftOff) outcomes.unshift({ label: 'did not lift', value: `thrust never exceeded weight${m.termination === 'did-not-lift' ? ' — propellant exhausted on the pad' : ''}`, kind: 'derived' });
    else if (m.targetAlt > 0) outcomes.unshift({ label: m.targetMet ? 'target reached' : 'target missed', value: `${km(m.apogee)} vs ${km(m.targetAlt)}`, kind: 'derived', note: 'vertical apogee, not orbit' });
    return {
      metric: m.apogee, metricLabel: 'max altitude', metricUnit: 'm',
      actuals: { apogee: m.apogee, vmax: m.vmax, flightTime: m.duration },
      outcomes,
      trajectory: res.points,
      metrics: { ...m, burnouts: m.burnouts.join(' · '), separations: m.separations.join(' · '), solverNote: res.solver },
      solver: res.solver,
      modelVersion: res.modelVersion,
      status: res.ok ? 'completed' : 'failed',
      events: res.events,
      warnings: res.warnings,
      configSnapshot: { ...p },
    };
  },
  nextTest: rocketModel.nextTest,
};

// ── chair — a rigid body you can knock over ───────────────────
// The second motion domain. Analytical topple only — the solver
// (./chairTip.ts) declares what it does not model.
const chairTipModel: FeasModel = {
  id: 'chair',
  match: (w) => constructEnabled() && /\b(?:chairs?|stools?|armchair|barstool)\b/i.test(ideaText(w)),
  fidelity: 'illustrative simplified rigid body — not validated engineering analysis',
  uncertainty: 'Uniform block, fixed pivot, terminal contact: no sliding, no rebound, no rocking, no floor compliance. A real chair rocks and may slide.',
  variables: [
    { key: 'mass', label: 'mass', unit: 'kg', infer: (w) => qty(ideaText(w), /(\d+(?:\.\d+)?)\s*kg/) ?? 6.5, wasStated: (w) => /\d+\s*kg/.test(ideaText(w)) },
    { key: 'height', label: 'height', unit: 'm', infer: (w) => { const t = ideaText(w); const cm = qty(t, /(\d+)\s*cm\s*(?:tall|high)?/); const mm = qty(t, /(\d+(?:\.\d+)?)\s*m\s*(?:tall|high)?/); return (mm ?? (cm != null ? cm / 100 : null)) ?? 0.95; }, wasStated: (w) => /tall|high|height/.test(ideaText(w)) && /\d/.test(ideaText(w)) },
    { key: 'depth', label: 'base depth', unit: 'm', infer: (w) => qty(ideaText(w), /(\d+(?:\.\d+)?)\s*m\s*(?:deep|depth)/) ?? 0.46 },
    { key: 'width', label: 'width', unit: 'm', infer: (w) => qty(ideaText(w), /(\d+(?:\.\d+)?)\s*m\s*wide/) ?? 0.46 },
    { key: 'tilt', label: 'initial tilt', unit: '°', infer: (w) => qty(ideaText(w), /(?:tilt|lean)(?:ed|ing)?\s*(?:back|to)?\s*(\d+(?:\.\d+)?)\s*(?:degrees?|°)/) ?? 0, wasStated: (w) => /tilt|lean/.test(ideaText(w)) && /\d/.test(ideaText(w)) },
    { key: 'com', label: 'COM offset', unit: 'm', infer: () => 0, wasStated: (w) => /center of mass|centre of mass|\bcom\b|balance point/i.test(ideaText(w)) },
    { key: 'push', label: 'initial push', unit: 'rad/s', infer: (w) => /gentle|nudge|barely|light(?:ly)?/.test(ideaText(w)) ? 0.7 : /hard|shove|slam|violent/.test(ideaText(w)) ? 3.4 : /tip|topple|shove|push|knock/.test(ideaText(w)) ? 2.4 : 0 },
  ],
  requirements: () => [],
  evaluate: (p) => {
    const res = simulateTip({ mass: p.mass, height: p.height, depth: p.depth, width: p.width, push: p.push, tilt: p.tilt, com: p.com });
    const m = res.metrics;
    const fell = m.outcome === 'fell';
    const outcomes: SimOutcome[] = [
      { label: 'outcome', value: fell ? `fell over in ${num(m.tipT as number, 2)} s` : m.outcome === 'recovered' ? 'rocked back onto its feet' : 'still rocking', kind: 'derived', note: m.pushAuto ? `auto push — resolved to ${num(m.push as number, 2)} rad/s, just past the ${num(m.pushMin as number, 2)} threshold` : `push ${num(m.push as number, 2)} rad/s — needs ${num(m.pushMin as number, 2)}` },
      { label: 'balance angle', value: `${num(m.thetaStar as number, 1)}°`, kind: 'derived', note: 'the point of no return' },
      ...(fell ? [{ label: 'impact rate', value: `${num((m.omImpact as number) * 180 / Math.PI)} °/s · top edge ${num(m.vTopImpact as number, 1)} m/s`, kind: 'derived' as const }] : []),
      ...(m.tilt ? [{ label: 'initial tilt', value: `${num(m.tilt as number, 1)}°`, kind: 'derived' as const }] : []),
      ...(m.com ? [{ label: 'COM offset', value: `${num((m.com as number) * 100, 0)} cm forward`, kind: 'derived' as const }] : []),
      { label: 'geometry', value: `${num(p.height, 2)} m tall · ${num(p.depth, 2)} m deep · ${num(p.mass, 1)} kg`, kind: 'derived' },
    ];
    return {
      metric: fell ? 90 : +(res.metrics.thetaStar as number), metricLabel: fell ? 'tipped over' : 'peak angle', metricUnit: 'deg',
      actuals: { outcome: fell ? 1 : 0 },
      outcomes,
      trajectory: res.points,
      metrics: m,
      solver: res.solver,
      modelVersion: res.modelVersion,
      status: 'completed',
      events: res.events,
      warnings: res.warnings,
      configSnapshot: { ...p },
    };
  },
  nextTest: () => 'Measure the real chair — COM height and base depth decide the tipping threshold, not the block approximation.',
};

// ── marble — a tilted table you rearrange, then release a ball ──
// The playful domain: layout lives in entity transforms (drag/turn/
// resize stales the run through the dep signature), params own the
// physics. The solver (./marble.ts) declares what it does not model.
const marbleModel: FeasModel = {
  id: 'marble',
  match: (w) => constructEnabled() && /\b(?:marble\s*(?:run|table)|ball\s*run|plinko|pachinko|pinball|galton|chain[\s-]?reaction)\b/i.test(ideaText(w)),
  fidelity: 'illustrative planar rigid body — not a physics-grade simulation',
  uncertainty: 'Point-circle ball on a tilted plane; rails/pegs are footprints; one friction, one restitution; spin is derived, not torque. A real marble can hop, rattle, and jump a low rail.',
  variables: [
    { key: 'tilt', label: 'table tilt', unit: '°', infer: (w) => qty(ideaText(w), /(\d+(?:\.\d+)?)\s*(?:degrees?|°)\s*(?:tilt|incline|slope|angle)/) ?? 10, wasStated: (w) => /tilt|incline|slope|angle/.test(ideaText(w)) && /\d/.test(ideaText(w)) },
    { key: 'mu', label: 'rolling resistance', unit: '', infer: (w) => /slick|ice|polished|slippery/i.test(ideaText(w)) ? 0.005 : /rough|sticky|felt|carpet/i.test(ideaText(w)) ? 0.06 : 0.02, wasStated: (w) => /slick|ice|polished|slippery|rough|sticky|friction/i.test(ideaText(w)) },
    { key: 'restitution', label: 'restitution', unit: '', infer: () => 0.55, wasStated: (w) => /bounc|restitution|elastic/i.test(ideaText(w)) },
    { key: 'push', label: 'initial push', unit: 'm/s', infer: (w) => /flick|launch|throw|push/i.test(ideaText(w)) ? 1.2 : 0, wasStated: (w) => /flick|launch|throw|push/i.test(ideaText(w)) },
  ],
  requirements: () => [],
  evaluate: (p, _missing, w) => {
    const { marbleLayout } = marble;
    // a removed table or marble means there is honestly nothing to
    // run — say so rather than solving an invisible default table
    if (w && !w.objects.some((o) => o.name === 'table'))
      return { metric: 0, metricLabel: 'unresolved', outcomes: [{ label: 'issue', value: 'the table is gone — nothing to play on', kind: 'estimate' as const }], status: 'failed', warnings: [], solver: 'marble — no table', configSnapshot: { ...p } };
    if (w && !w.objects.some((o) => o.name === 'ball'))
      return { metric: 0, metricLabel: 'unresolved', outcomes: [{ label: 'issue', value: 'the marble is gone — there is nothing to release', kind: 'estimate' as const }], status: 'failed', warnings: [], solver: 'marble — no marble', configSnapshot: { ...p } };
    const layout = marbleLayout(w ?? null, p);
    const res = simulateMarble(layout, { tilt: (p.tilt ?? 10) * Math.PI / 180, push: p.push ?? 0, mu: p.mu ?? 0.02, restitution: p.restitution ?? 0.55 });
    if (!res.ok) return { metric: 0, metricLabel: 'unresolved', outcomes: res.issues.map((i) => ({ label: 'issue', value: i, kind: 'estimate' as const })), status: 'failed', warnings: res.warnings, solver: res.solver, modelVersion: res.modelVersion, configSnapshot: { ...p } };
    const m = res.metrics;
    const outcomes: SimOutcome[] = [
      { label: 'outcome', value: m.outcome === 'goal' ? `through the gate in ${num(m.flightT as number, 2)} s` : m.outcome === 'missed' ? `missed the gate by ${num(m.missBy as number, 2)} m` : m.outcome === 'settled' ? `settled on the table${m.missBy ? ` — ${num(m.missBy as number, 2)} m from the gate` : ''}` : 'still rolling at the horizon', kind: 'derived' },
      { label: 'path', value: `${num(m.pathL as number, 2)} m · ${m.hits} contacts`, kind: 'derived' },
      { label: 'max speed', value: `${num(m.maxSpeed as number, 2)} m/s`, kind: 'derived' },
      { label: 'setup', value: `${num(p.tilt, 1)}° tilt · ${layout.segs.length} rails/walls · ${layout.pegs.length} pegs`, kind: 'derived' },
    ];
    return {
      metric: m.progress as number, metricLabel: 'goal progress', metricUnit: '',
      actuals: { goal: m.goal ? 1 : 0 },
      outcomes,
      trajectory: res.points,
      metrics: m,
      solver: res.solver,
      modelVersion: res.modelVersion,
      status: 'completed',
      events: res.events,
      warnings: res.warnings,
      configSnapshot: { ...p },
    };
  },
  nextTest: () => 'Move a rail or re-aim it and run again — the answer is goal or miss, and by how much.',
};

// ── tower — a stack of blocks you can topple ──────────────────
// The column tips as one rigid body — the shared topple solver
// (./chairTip.ts) does the dynamics; the assembly supplies the
// geometry. Blocks are real entities — dragging one stales the run.
const towerModel: FeasModel = {
  id: 'tower',
  match: (w) => constructEnabled() && /\btowers?\b|stack(?:ed)?\s+of\s+blocks|block\s+(?:tower|stack)|jenga/i.test(ideaText(w)),
  fidelity: 'illustrative rigid column — not a physics-grade multi-body simulation',
  uncertainty: 'The stack tips as one rigid column — individual blocks do not shear, scatter, or bounce; an uneven stack still reads as a column.',
  variables: [
    { key: 'blocks', label: 'blocks', infer: (w) => qty(ideaText(w), /(\d+)\s*(?:blocks?|slabs?|stories|storeys?)/) ?? 7, wasStated: (w) => /\d+\s*(?:blocks?|slabs?)/.test(ideaText(w)) },
    { key: 'mass', label: 'mass a block', unit: 'kg', infer: (w) => qty(ideaText(w), /(\d+(?:\.\d+)?)\s*kg/) ?? 0.4, wasStated: (w) => /\d+\s*kg/.test(ideaText(w)) },
    { key: 'depth', label: 'footprint', unit: 'm', infer: (w) => qty(ideaText(w), /(\d+(?:\.\d+)?)\s*m\s*(?:wide|deep)/) ?? TOWER.blockW },
    { key: 'tilt', label: 'initial tilt', unit: '°', infer: (w) => qty(ideaText(w), /(?:tilt|lean)(?:ed|ing)?\s*(?:back|to)?\s*(\d+(?:\.\d+)?)\s*(?:degrees?|°)/) ?? 0, wasStated: (w) => /tilt|lean/.test(ideaText(w)) && /\d/.test(ideaText(w)) },
    { key: 'com', label: 'COM offset', unit: 'm', infer: () => 0, wasStated: (w) => /center of mass|centre of mass|\bcom\b|balance point/i.test(ideaText(w)) },
    { key: 'push', label: 'initial push', unit: 'rad/s', infer: (w) => /gentle|nudge|barely|light(?:ly)?/.test(ideaText(w)) ? 0.7 : /hard|slam|violent|demolish|smash/.test(ideaText(w)) ? 3.4 : /tip|topple|shove|push|knock/.test(ideaText(w)) ? 2.4 : 0 },
  ],
  requirements: () => [],
  evaluate: (p) => {
    const n = Math.max(TOWER.minBlocks, Math.min(TOWER.maxBlocks, Math.round(p.blocks ?? 7)));
    const res = simulateTip({ mass: (p.mass ?? 0.4) * n, height: TOWER.blockH * n, depth: p.depth ?? TOWER.blockW, width: TOWER.blockW, push: p.push, tilt: p.tilt, com: p.com });
    const m = res.metrics;
    const fell = m.outcome === 'fell';
    const outcomes: SimOutcome[] = [
      { label: 'outcome', value: fell ? `the tower came down in ${num(m.tipT as number, 2)} s` : m.outcome === 'recovered' ? 'rocked back upright' : 'still rocking', kind: 'derived', note: m.pushAuto ? `auto push — resolved to ${num(m.push as number, 2)} rad/s, just past the ${num(m.pushMin as number, 2)} threshold` : `push ${num(m.push as number, 2)} rad/s — needs ${num(m.pushMin as number, 2)}` },
      { label: 'balance angle', value: `${num(m.thetaStar as number, 1)}°`, kind: 'derived', note: 'the point of no return' },
      ...(fell ? [{ label: 'top edge at impact', value: `${num(m.vTopImpact as number, 1)} m/s`, kind: 'derived' as const }] : []),
      { label: 'stack', value: `${n} blocks · ${num(TOWER.blockH * n, 2)} m tall · ${num(p.depth ?? TOWER.blockW, 2)} m footprint`, kind: 'derived' },
    ];
    return {
      metric: fell ? 90 : +(res.metrics.thetaStar as number), metricLabel: fell ? 'toppled' : 'peak angle', metricUnit: 'deg',
      actuals: { outcome: fell ? 1 : 0 },
      outcomes,
      trajectory: res.points,
      metrics: m,
      solver: res.solver,
      modelVersion: res.modelVersion,
      status: 'completed',
      events: res.events,
      warnings: [
        'the stack is one rigid column — individual blocks do not shear, slide off, or scatter',
        'pivot is fixed — no floor compliance, no rebound, no rocking oscillation',
        'an uneven stack still reads as a straight column — block positions are the arrangement, not the dynamics',
      ],
      configSnapshot: { ...p },
    };
  },
  nextTest: () => 'Change the stack — more blocks, a narrower base, an off-center load — and run again; height and footprint decide the threshold.',
};

// ── launcher — a projectile into a basket ─────────────────────
// Params own the shot (speed, elevation); the basket's transform
// owns the target — move it and the shot honestly changes.
const launcherModel: FeasModel = {
  id: 'launcher',
  match: (w) => constructEnabled() && /launch(?:es|er|ing)?[^.]*\bball|ball[^.]*\b(?:basket|hoop)|catapult|basketball|\bhoop\b|free[\s-]?throw/i.test(ideaText(w)),
  fidelity: 'illustrative projectile — vacuum ballistics, not a physics-grade flight model',
  uncertainty: 'No air resistance or spin; a rim graze drops the ball; the shot stays on the vertical plane. A real shot hooks, drifts, and bounces off the ring.',
  variables: [
    { key: 'speed', label: 'launch speed', unit: 'm/s', infer: (w) => qty(ideaText(w), /(\d+(?:\.\d+)?)\s*m\/s/) ?? (/hard|powerful|fast|strong/.test(ideaText(w)) ? 5 : /gentle|soft|lob/.test(ideaText(w)) ? 2.4 : 3.2), wasStated: (w) => /\d+\s*m\/s|hard|soft|gentle|powerful/.test(ideaText(w)) },
    { key: 'angle', label: 'launch angle', unit: '°', infer: (w) => qty(ideaText(w), /(\d+(?:\.\d+)?)\s*(?:degrees?|°)/) ?? 55, wasStated: (w) => /\d+\s*(?:degrees?|°)/.test(ideaText(w)) },
  ],
  requirements: () => [],
  evaluate: (p, _missing, w) => {
    const L = launcher.launcherLayout(w ?? null, p);
    if (w && !w.objects.some((o) => o.name === 'launcher'))
      return { metric: 0, metricLabel: 'unresolved', outcomes: [{ label: 'issue', value: 'the launcher is gone — nothing to fire', kind: 'estimate' as const }], status: 'failed', warnings: [], solver: 'launcher — no tube', configSnapshot: { ...p } };
    if (w && !w.objects.some((o) => o.name === 'ball'))
      return { metric: 0, metricLabel: 'unresolved', outcomes: [{ label: 'issue', value: 'the ball is gone — there is nothing to launch', kind: 'estimate' as const }], status: 'failed', warnings: [], solver: 'launcher — no ball', configSnapshot: { ...p } };
    if (w && !L.hasBasket)
      return { metric: 0, metricLabel: 'unresolved', outcomes: [{ label: 'issue', value: 'the basket is gone — there is nothing to aim at', kind: 'estimate' as const }], status: 'failed', warnings: [], solver: 'launcher — no basket', configSnapshot: { ...p } };
    const res = simulateLaunch({ speed: p.speed ?? 3.2, angle: L.angle, h0: L.release.y, ballR: L.ballR, dist: L.basket.dist, lat: L.basket.lat, rimH: L.basket.rimH, rimR: L.basket.rimR });
    if (!res.ok) return { metric: 0, metricLabel: 'unresolved', outcomes: res.issues.map((i) => ({ label: 'issue', value: i, kind: 'estimate' as const })), status: 'failed', warnings: res.warnings, solver: res.solver, modelVersion: res.modelVersion, configSnapshot: { ...p } };
    const m = res.metrics;
    const outcomes: SimOutcome[] = [
      { label: 'outcome', value: m.outcome === 'scored' ? `scored in ${num(m.flightT as number, 2)} s — ${num(m.offCenter as number, 2)} m off-center` : m.outcome === 'rimmed out' ? 'hit the ring and dropped' : `missed by ${num(m.missBy as number, 2)} m`, kind: 'derived' },
      { label: 'apex', value: `${num(m.apexH as number, 2)} m at ${num(m.apexT as number, 2)} s`, kind: 'derived' },
      { label: 'release', value: `${num(m.releaseSpeed as number, 1)} m/s · ${num(m.releaseAngle as number, 0)}°`, kind: 'derived' },
      { label: 'target', value: `${num(L.basket.dist, 2)} m out · ring ${num(L.basket.rimH, 2)} m up · opening ${num(L.basket.rimR * 2, 2)} m`, kind: 'derived' },
    ];
    return {
      metric: m.progress as number, metricLabel: 'shot progress', metricUnit: '',
      actuals: { scored: m.scored ? 1 : 0 },
      outcomes,
      trajectory: res.points,
      metrics: m,
      solver: res.solver,
      modelVersion: res.modelVersion,
      status: 'completed',
      events: res.events,
      warnings: res.warnings,
      configSnapshot: { ...p },
    };
  },
  nextTest: () => 'Change the shot — speed or elevation — or drag the basket, and run again; the answer is scored or missed, and by how much.',
};

// ── ground vehicle — Phase B pack: lap the test circuit ────────
// Point-mass lap on a fixed oval (sim/vehicle.ts). Tunables are
// the same canonical simParams a rocket param edit uses — "more
// downforce" reruns the same recorded lap path.
const vehicleModel: FeasModel = {
  id: 'vehicle',
  match: (w) => /\b(?:cars?|coupe|sedan|roadster|ferrari|lamborghini|porsche|racer|go[\s-]?kart|formula)\b/i.test(ideaText(w)),
  fidelity: 'illustrative point-mass lap on a fixed oval — comparative tuning, not vehicle dynamics',
  uncertainty: 'No slip angle, load sensitivity, gearing, driver or aero balance. Corner speed is a clean μ(1+kv²/mg) bound.',
  variables: [
    { key: 'power', label: 'power', unit: 'kW', infer: (w) => qty(ideaText(w), /(\d+(?:\.\d+)?)\s*(?:kw|hp|bhp)/) ? qty(ideaText(w), /(\d+(?:\.\d+)?)\s*kw/) ?? +(qty(ideaText(w), /(\d+(?:\.\d+)?)\s*(?:hp|bhp)/)! * 0.7457).toFixed(1) : /electric|tesla|ferrari|lamborghini|formula|race/.test(ideaText(w)) ? 450 : 220, wasStated: (w) => /\d+\s*(?:kw|hp|bhp)/.test(ideaText(w)) },
    { key: 'mass', label: 'mass', unit: 'kg', infer: (w) => qty(ideaText(w), /(\d[\d,]*)\s*kg/) ?? (/lightweight|caterham|kart|formula/.test(ideaText(w)) ? 800 : 1400), wasStated: (w) => /\d[\d,]*\s*kg/.test(ideaText(w)) },
    { key: 'grip', label: 'tire grip', unit: 'μ', infer: (w) => qty(ideaText(w), /(?:grip|tires?|tyres?)\s*(?:of|at|=)?\s*(\d+(?:\.\d+)?)\s*(?:μ|g\b|coefficient)?/) ?? (/slick|race|track/.test(ideaText(w)) ? 1.25 : 0.95), wasStated: (w) => /slick|street tire|track tire|grip/.test(ideaText(w)) },
    { key: 'downforce', label: 'downforce @ 50 m/s', unit: 'N', infer: (w) => qty(ideaText(w), /downforce\s*(?:of|at|=)?\s*(\d[\d,]*)/) ?? (/wing|aero|formula|gt3|race/.test(ideaText(w)) ? 2200 : 400), wasStated: (w) => /downforce|wing|aero/.test(ideaText(w)) },
    { key: 'drag', label: 'drag area', unit: 'CdA m²', infer: (w) => qty(ideaText(w), /(?:cda|drag)\s*(?:of|at|=)?\s*(\d+(?:\.\d+)?)/) ?? (/wing|formula|open.?wheel/.test(ideaText(w)) ? 1.15 : 0.72) },
  ],
  requirements: () => [],
  evaluate: (p, _missing, w) => {
    if (w && !w.objects.some((o) => /car|coupe|sedan|roadster|vehicle|automobile|racer|kart/.test(o.name ?? '')))
      return { metric: 0, metricLabel: 'unresolved', outcomes: [{ label: 'issue', value: 'the car is gone — nothing to lap', kind: 'estimate' as const }], status: 'failed', warnings: VEHICLE_WARNINGS, solver: 'vehicle — no car', configSnapshot: { ...p } };
    const res = simulateLap({ power: (p.power ?? 220) * 1000, mass: p.mass ?? 1400, grip: p.grip ?? 0.95, downforce: p.downforce ?? 400, drag: p.drag ?? 0.72 });
    if (!res.ok) return { metric: 0, metricLabel: 'unresolved', outcomes: res.issues.map((i) => ({ label: 'issue', value: i, kind: 'estimate' as const })), status: 'failed', warnings: res.warnings, solver: res.solver, modelVersion: res.modelVersion, configSnapshot: { ...p } };
    const m = res.metrics;
    const outcomes: SimOutcome[] = [
      { label: 'lap time', value: `${num(m.lapTime as number, 2)} s`, kind: 'derived' },
      { label: 'top speed', value: `${num(m.vmax as number, 1)} km/h`, kind: 'derived' },
      { label: 'corner speed', value: `${num(m.cornerSpeed as number, 1)} km/h`, kind: 'derived', note: 'grip + aero bound' },
      { label: 'car', value: `${num(p.power ?? 0, 0)} kW · ${num(p.mass ?? 0, 0)} kg · μ ${num(p.grip ?? 0, 2)} · ${num(p.downforce ?? 0, 0)} N downforce`, kind: 'derived' },
      { label: 'circuit', value: `fixed oval · ${num(m.circuitLength as number, 0)} m`, kind: 'derived' },
    ];
    return {
      metric: m.lapTime as number, metricLabel: 'lap time', metricUnit: 's',
      outcomes,
      trajectory: res.points,
      metrics: m,
      solver: res.solver,
      modelVersion: res.modelVersion,
      status: 'completed',
      events: res.events,
      warnings: res.warnings,
      configSnapshot: { ...p },
    };
  },
  nextTest: () => 'Tune it and lap again — downforce buys corner speed, power buys the straights; the comparison table measures the trade.',
};

// ── drive — Phase 12: a vehicle on the real heightfield ────────
// The live drive records the driver's inputs; a run replays THAT
// log through the solver — same hands, current tune, current
// terrain. world/drive.ts owns the physics (sim may read it —
// ADR-0004 note); the params are the vehicle pack's tunables.
const driveModel: FeasModel = {
  id: 'drive',
  match: (w) => !!w.generation?.spec && !!w.drive && !!w.placements?.[w.drive.rootId],
  fidelity: 'exploratory kinematic drive on real terrain — recorded inputs replayed; not vehicle dynamics',
  uncertainty: 'No suspension dynamics, weight transfer, slip angle, gearing or collisions. Grade, roughness, aero load and water are real; the rest is declared outside.',
  variables: [
    { key: 'power', label: 'power', unit: 'kW', infer: (w) => qty(ideaText(w), /(\d+(?:\.\d+)?)\s*(?:kw|hp|bhp)/) ? qty(ideaText(w), /(\d+(?:\.\d+)?)\s*kw/) ?? +(qty(ideaText(w), /(\d+(?:\.\d+)?)\s*(?:hp|bhp)/)! * 0.7457).toFixed(1) : /electric|tesla|ferrari|lamborghini|formula|race/.test(ideaText(w)) ? 450 : 220, wasStated: (w) => /\d+\s*(?:kw|hp|bhp)/.test(ideaText(w)) || w.simParams?.power !== undefined },
    { key: 'mass', label: 'mass', unit: 'kg', infer: (w) => qty(ideaText(w), /(\d[\d,]*)\s*kg/) ?? (/lightweight|caterham|kart|formula/.test(ideaText(w)) ? 800 : 1400), wasStated: (w) => /\d[\d,]*\s*kg/.test(ideaText(w)) },
    { key: 'grip', label: 'tire grip', unit: 'μ', infer: (w) => qty(ideaText(w), /(?:grip|tires?|tyres?)\s*(?:of|at|=)?\s*(\d+(?:\.\d+)?)\s*(?:μ|g\b|coefficient)?/) ?? (/slick|race|track/.test(ideaText(w)) ? 1.25 : 0.95), wasStated: (w) => /slick|street tire|track tire|grip/.test(ideaText(w)) },
    { key: 'downforce', label: 'downforce @ 50 m/s', unit: 'N', infer: (w) => qty(ideaText(w), /downforce\s*(?:of|at|=)?\s*(\d[\d,]*)/) ?? (/wing|aero|formula|gt3|race/.test(ideaText(w)) ? 2200 : 400), wasStated: (w) => /downforce|wing|aero/.test(ideaText(w)) },
    { key: 'drag', label: 'drag area', unit: 'CdA m²', infer: (w) => qty(ideaText(w), /(?:cda|drag)\s*(?:of|at|=)?\s*(\d+(?:\.\d+)?)/) ?? (/wing|formula|open.?wheel/.test(ideaText(w)) ? 1.15 : 0.72) },
    { key: 'suspension', label: 'suspension travel', unit: 'm', infer: (w) => qty(ideaText(w), /(?:suspension|travel|damping)\s*(?:of|at|=)?\s*(\d+(?:\.\d+)?)\s*(?:m|cm)?/) ?? (/rally|off[\s-]?road|dirt|baja/.test(ideaText(w)) ? 0.28 : /race|formula|track|gt3/.test(ideaText(w)) ? 0.06 : 0.12), wasStated: (w) => /suspension|damping|travel|rally|off[\s-]?road/.test(ideaText(w)) },
  ],
  // the run consumes the recorded input log AND the terrain it was
  // driven on — a re-drive or a resculpted hill stales the record
  depExtra: (w) => ({ seed: w.generation?.seed, terrain: w.deltas?.terrain, drive: w.drive }),
  requirements: () => [],
  evaluate: (p, _missing, w) => {
    const d = w?.drive;
    const ground = w ? groundFor(w) : null;
    if (!d || !ground || !w?.generation?.spec)
      return { metric: 0, metricLabel: 'unresolved', outcomes: [{ label: 'issue', value: 'no recorded drive in this world — drive the vehicle first', kind: 'estimate' as const }], status: 'failed', warnings: DRIVE_WARNINGS_LIKE, solver: 'drive — no log', configSnapshot: { ...p } };
    const res = runDrive(driveSpecFromParams(p), d, ground, {
      sea: w.laws?.seaLevel ?? -Infinity,
      gravity: w.laws?.gravity ?? 9.81,
      bounds: w.generation.extents?.sizeMeters ?? 2048,
    });
    if (!res.ok) return { metric: 0, metricLabel: 'unresolved', outcomes: res.issues.map((i) => ({ label: 'issue', value: i, kind: 'estimate' as const })), status: 'failed', warnings: res.warnings, solver: res.solver, modelVersion: res.modelVersion, configSnapshot: { ...p } };
    const m = res.metrics;
    const outcomes: SimOutcome[] = [
      { label: 'the drive', value: `${num(m.distance as number, 0)} m in ${num(m.duration as number, 1)} s`, kind: 'derived' },
      { label: 'top speed', value: `${num(m.vmax as number, 1)} km/h`, kind: 'derived' },
      { label: 'average speed', value: `${num(m.vavg as number, 1)} km/h`, kind: 'derived' },
      { label: 'car', value: `${num(p.power ?? 0, 0)} kW · ${num(p.mass ?? 0, 0)} kg · μ ${num(p.grip ?? 0, 2)} · ${num(p.downforce ?? 0, 0)} N downforce · ${num(p.suspension ?? 0, 2)} m travel`, kind: 'derived' },
      { label: 'inputs', value: `${num(m.inputs as number, 0)} recorded change-events replayed verbatim`, kind: 'known' },
    ];
    return {
      metric: m.distance as number, metricLabel: 'distance covered', metricUnit: 'm',
      outcomes,
      trajectory: res.points,
      metrics: m,
      solver: res.solver,
      modelVersion: res.modelVersion,
      status: 'completed',
      events: res.events,
      warnings: res.warnings,
      configSnapshot: { ...p },
    };
  },
  nextTest: () => 'Change the tune and drive again — downforce buys corner speed on the fast sections, travel holds the rough ones; the comparison table measures the trade on the same hands.',
};

// warnings shared by the failed path — declared once so the
// honest-failure record carries the same limits as a real run
const DRIVE_WARNINGS_LIKE = [
  'kinematic point-mass — no suspension dynamics, weight transfer, slip angle or gearing',
  'terrain heightfield is the only collider — structures, trees and water edges are not avoided',
  'driver inputs replay verbatim — a rerun measures the tune, not new driving',
];

// ── banana — Phase B pack: ripen it, peel it, drop it ──────────
// The physics is a ballistic drop; the rest is stateful material
// truth — ripeness and peeled live in simParams like every other
// canonical parameter and drive the part builder in scene.ts.
const bananaModel: FeasModel = {
  id: 'banana',
  match: (w) => constructEnabled() && /\bbanana|plantain\b/i.test(ideaText(w)),
  fidelity: 'ballistic drop + qualitative ripeness outcome — not a deformation sim',
  uncertainty: 'No air drag, tumble physics or squashing. The split/bruise outcome is a ripeness × height threshold, honestly labeled.',
  variables: [
    { key: 'height', label: 'release height', unit: 'm', infer: (w) => qty(ideaText(w), /(?:from|at|drop)\s*(\d+(?:\.\d+)?)\s*(?:m|meters?)\b/) ?? 1.1, wasStated: (w) => /\d+(?:\.\d+)?\s*(?:m|meters?)\b/.test(ideaText(w)) },
    { key: 'ripeness', label: 'ripeness', unit: '0–1', infer: (w) => w.simParams?.ripeness ?? (/green|unripe|firm/.test(ideaText(w)) ? 0.2 : /overripe|brown|spotty/.test(ideaText(w)) ? 0.85 : 0.55), wasStated: (w) => w.simParams?.ripeness !== undefined || /green|unripe|ripe|overripe|brown|spotty/.test(ideaText(w)) },
    { key: 'peeled', label: 'peeled', unit: '0/1', infer: (w) => w.simParams?.peeled ?? 0 },
  ],
  requirements: () => [],
  evaluate: (p, _missing, w) => {
    if (w && !w.objects.some((o) => /banana|plantain/.test(o.name ?? '')))
      return { metric: 0, metricLabel: 'unresolved', outcomes: [{ label: 'issue', value: 'the banana is gone — nothing to drop', kind: 'estimate' as const }], status: 'failed', warnings: WARNINGS_B, solver: 'banana — no fruit', configSnapshot: { ...p } };
    const res = simulateDrop({ height: p.height ?? 1.1, ripeness: Math.max(0, Math.min(1, p.ripeness ?? 0.55)) });
    if (!res.ok) return { metric: 0, metricLabel: 'unresolved', outcomes: res.issues.map((i) => ({ label: 'issue', value: i, kind: 'estimate' as const })), status: 'failed', warnings: res.warnings, solver: res.solver, modelVersion: res.modelVersion, configSnapshot: { ...p } };
    const m = res.metrics;
    const outcomes: SimOutcome[] = [
      { label: 'outcome', value: m.outcome === 'split open' ? `split open on impact — ${num(m.impactSpeed as number, 1)} km/h` : m.outcome === 'bruised' ? `landed with a bruise — ${num(m.impactSpeed as number, 1)} km/h` : `held together — ${num(m.impactSpeed as number, 1)} km/h`, kind: 'derived' },
      { label: 'fall', value: `${num(m.fallTime as number, 2)} s from ${num(m.dropHeight as number, 2)} m`, kind: 'derived' },
      { label: 'state', value: `ripeness ${num(p.ripeness ?? 0, 2)} · ${p.peeled ? 'peeled' : 'unpeeled'}`, kind: 'derived' },
    ];
    return {
      metric: m.impactSpeed as number, metricLabel: 'impact speed', metricUnit: 'km/h',
      actuals: { intact: m.outcome === 'intact' ? 1 : 0 },
      outcomes,
      trajectory: res.points,
      metrics: m,
      solver: res.solver,
      modelVersion: res.modelVersion,
      status: 'completed',
      events: res.events,
      warnings: res.warnings,
      configSnapshot: { ...p },
    };
  },
  nextTest: () => 'Ripen it and drop it again — ripeness is canonical state, so the comparison table measures the difference.',
};
const WARNINGS_B = [
  'ballistic drop — no air drag, no tumble physics, no restitution detail',
  'the landing outcome is a qualitative threshold, not a deformation sim',
];

// ── mechanism — rotational input → linear output ───────────────
// The engineering domain: a parametric Scotch yoke (the assembly
// IS the geometry) plus closed-form kinematics on the shared
// clock. Stroke drives crank radius; rpm drives input speed.
// Motion only — the honest label says no forces were computed.
const mechanismModel: FeasModel = {
  id: 'mechanism',
  match: (w) => constructEnabled() && /scotch[\s-]?yoke|slider[\s-]?crank|crank[\s-]?slider|\bmechanisms?\b|\blinkages?\b|\brotational\b|rotary\s+motion|linear\s+(?:motion|movement)|motion\s+into|\bpistons?\b|\bflywheel|\bmechanical\s+(?:system|device|assembly|machine)|converts?(?:ing)?\s+(?:rotational?|rotary)\w*\s+(?:motion\s+)?into/i.test(ideaText(w)),
  fidelity: 'exploratory kinematic model — ideal Scotch-yoke geometry; requires engineering validation',
  uncertainty: 'Constant input speed, rigid members, zero clearance and friction. Force, torque, inertia and wear are not modeled — this is motion, not stress.',
  variables: [
    { key: 'stroke', label: 'linear stroke', unit: 'm', infer: (w) => { const t = ideaText(w); const s = qty(t, /(\d+(?:\.\d+)?)\s*(?:mm|cm|m)\s*(?:of\s+)?(?:linear\s+)?(?:stroke|travel|throw|movement|displacement)/); if (s != null) return s; const r = qty(t, /(?:crank|wheel)?\s*(?:radius|throw)\s*(?:of|=|is)?\s*(\d+(?:\.\d+)?)\s*(?:mm|cm|m)/); return r != null ? r * 2 : 0.14; }, wasStated: (w) => /stroke|travel|throw|radius|displacement/.test(ideaText(w)) && /\d/.test(ideaText(w)) },
    { key: 'radius', label: 'crank radius', unit: 'm', infer: (w) => { const t = ideaText(w); const r = qty(t, /(?:crank|wheel)?\s*(?:radius|throw)\s*(?:of|=|is)?\s*(\d+(?:\.\d+)?)\s*(?:mm|cm|m)/); if (r != null) return r; if (w.simParams?.stroke != null) return w.simParams.stroke / 2; const s = qty(t, /(\d+(?:\.\d+)?)\s*(?:mm|cm|m)\s*(?:of\s+)?(?:linear\s+)?(?:stroke|travel|movement)/); return s != null ? s / 2 : 0.07; }, wasStated: (w) => /radius|throw/.test(ideaText(w)) && /\d/.test(ideaText(w)) },
    { key: 'rpm', label: 'crank speed', unit: 'rpm', infer: (w) => { const t = ideaText(w); const n = qty(t, /(\d+(?:\.\d+)?)\s*(?:rpm|revolutions? per minute|r\.p\.m)/); if (n != null) return n; const hz = qty(t, /(\d+(?:\.\d+)?)\s*(?:hz|hertz|revolutions? per second|turns? per second)/); if (hz != null) return hz * 60; return /slow|gentle|leisurel/.test(t) ? 20 : /fast|quick|rapid|high[\s-]?speed/.test(t) ? 180 : 60; }, wasStated: (w) => /rpm|hertz|revolutions|turns per|\bslow|\bfast/.test(ideaText(w)) },
  ],
  requirements: (w) => {
    // "20 cm of linear travel" is a constraint on the stroke, stated
    const s = qty(ideaText(w), /(\d+(?:\.\d+)?)\s*mm\s*(?:of\s+)?(?:linear\s+)?(?:stroke|travel|movement)/);
    const sm = qty(ideaText(w), /(\d+(?:\.\d+)?)\s*(?:cm|m)\s*(?:of\s+)?(?:linear\s+)?(?:stroke|travel|movement)/);
    const target = s != null ? s / 1000 : sm != null ? (/(?:\d)\s*cm/.test(ideaText(w)) ? sm / 100 : sm) : null;
    return target ? [{ key: 'stroke', label: `linear travel ≥ ${num(target * 1000)} mm`, target, op: 'at_least' as const, unit: 'm', source: 'stated' as const }] : [];
  },
  evaluate: (p, _missing, w) => {
    if (w && !w.objects.some((o) => o.name === 'wheel'))
      return { metric: 0, metricLabel: 'unresolved', outcomes: [{ label: 'issue', value: 'the crank wheel is gone — nothing to drive the yoke', kind: 'estimate' as const }], status: 'failed', warnings: MECH_WARNINGS, solver: 'mechanism — no wheel', configSnapshot: { ...p } };
    if (w && !w.objects.some((o) => MECH_SLIDE.test(o.name ?? '')))
      return { metric: 0, metricLabel: 'unresolved', outcomes: [{ label: 'issue', value: 'the yoke is gone — nothing to translate', kind: 'estimate' as const }], status: 'failed', warnings: MECH_WARNINGS, solver: 'mechanism — no yoke', configSnapshot: { ...p } };
    const res = simulateMechanism({ stroke: p.stroke ?? 0.14, rpm: p.rpm ?? 60 });
    if (!res.ok) return { metric: 0, metricLabel: 'unresolved', outcomes: res.issues.map((i) => ({ label: 'issue', value: i, kind: 'estimate' as const })), status: 'failed', warnings: res.warnings, solver: res.solver, modelVersion: res.modelVersion, configSnapshot: { ...p } };
    const m = res.metrics;
    const outcomes: SimOutcome[] = [
      { label: 'mechanism', value: 'Scotch yoke — crank pin in a slotted yoke; rotation becomes translation', kind: 'known' },
      { label: 'stroke', value: `${num(m.stroke as number, 3)} m (crank radius ${num(m.crankRadius as number, 3)} m)`, kind: 'derived' },
      { label: 'peak slider speed', value: `${num(m.vMax as number, 3)} m/s`, kind: 'derived', note: 'mid-stroke — v = rω' },
      { label: 'peak slider acceleration', value: `${num(m.aMax as number, 2)} m/s²`, kind: 'derived', note: 'at the dead centers — a = rω²' },
      { label: 'input', value: `${num(p.rpm, 0)} rpm · one revolution in ${num(m.period as number, 2)} s`, kind: 'derived' },
    ];
    return {
      metric: m.vMax as number, metricLabel: 'peak slider speed', metricUnit: 'm/s',
      actuals: { stroke: m.stroke as number },
      outcomes,
      trajectory: res.points,
      metrics: m,
      solver: res.solver,
      modelVersion: res.modelVersion,
      status: 'completed',
      events: res.events,
      warnings: res.warnings,
      configSnapshot: { ...p },
    };
  },
  nextTest: () => 'State the working load — motion is solved; whether the slider can push what it must is the next model.',
};

const MODELS: FeasModel[] = [businessModel, garmentModel, rocketModel, chairTipModel, marbleModel, towerModel, launcherModel, driveModel, vehicleModel, bananaModel, mechanismModel, droneModel, vesselModel, hotelModel, restaurantModel, beverageModel];

// capabilities — what kind of analysis each registered model
// provides; providers register by capability (Master Directive §6)
export const SIM_CAPABILITIES: Record<string, string[]> = {
  rocket: ['vertical-flight', 'trajectory', 'optimization'],
  chair: ['topple', 'rigid-body'],
  marble: ['marble-run', 'planar-dynamics'],
  tower: ['topple', 'rigid-body'],
  launcher: ['projectile'],
  vehicle: ['lap', 'point-mass'],
  drive: ['terrain-drive', 'kinematic-replay'],
  banana: ['drop', 'ballistic'],
  mechanism: ['kinematics', 'rotation-to-translation'],
  drone: ['energy-endurance'],
  vessel: ['displacement-power'],
  hotel: ['unit-economics'],
  restaurant: ['unit-economics'],
  beverage: ['unit-economics', 'volume-margin'],
  business: ['unit-economics', 'tiered-pricing', 'cost-structure'],
  garment: ['drape-read', 'fit-estimate'],
};

// per-model limitations used when the model's evaluate() did not
// declare warnings — the registry enforces the field, the text
// stays honest about what that model leaves out
const MODEL_LIMITS: Record<string, string[]> = {
  rocket: ['a 1-D ascent — no steering, no gravity-turn detail, no structural or thermal margins'],
  drone: ['energy budget only — aerodynamics, wind, and control margins are outside'],
  vessel: ['power/speed scaling only — sea state, hull form and propeller details are outside'],
  hotel: ['unit economics only — demand, seasonality and staffing reality are coarse swings, not a forecast'],
  restaurant: ['unit economics only — demand, rent and staffing are coarse swings, not a forecast'],
  business: ['a ledger, not a forecast — demand, mix and seasonality are single numbers; staffing, waste, taxes and competition are outside the model'],
  beverage: ['volume and cost arithmetic only — formulation, shelf life and channel reality are outside'],
  garment: ['illustrative drape only — weight, weave and cut are single numbers; hand, finish, lining and body shape are outside the read'],
};

// the canonical entities each model's geometry depends on — a run's
// dependency signature covers these entities' transform fields
// (offset/sizeScale/rotateY/placedOn) so dragging one stales the run,
// while dragging an unrelated object does not.
const MODEL_PARTS: Record<string, RegExp> = {
  rocket: /^stage-\d+$|^engine-\d+$|^tank-\d+$|^interstage-\d+$|^nose$|^fins$/,
  chair: /^seat$|^back$|^leg-\d+$/,
  // every formed object can land on the table — the run consumes all
  // transforms, not just the assembly's own parts
  marble: /.*/,
  tower: /^block-\d+$|^plinth$/,
  // the shot consumes the tube's aim + the basket's placement
  launcher: /^launcher$|^ball$|^basket$|^stand$|^base$/,
  vehicle: /car|coupe|sedan|roadster|vehicle|automobile|racer|kart/i,
  banana: /banana|plantain/i,
  mechanism: /^(base|pedestal|post-[lr]|rail-[tb]|wheel|shaft|crank-web|crank-pin|yoke-[lrtb]|rod|output)$/,
};

/** the transform fields a model actually consumes on its own entities —
    undefined fields are dropped so the hash only sees what exists */
function partTransforms(w: WorldState, modelId: string): unknown[] {
  const names = MODEL_PARTS[modelId];
  if (!names) return [];
  return w.objects.filter((o) => names.test(o.name ?? '') && (modelId !== 'marble' || !!o.form))
    .map((o) => {
      const e: Record<string, unknown> = { n: o.name };
      if (o.offset) e.off = o.offset;
      if (o.sizeScale !== undefined) e.ss = o.sizeScale;
      if (o.rotateY !== undefined) e.ry = o.rotateY;
      if (o.placedOn) e.on = o.placedOn;
      return e;
    })
    .filter((e) => Object.keys(e).length > 1);
}

/** dependency signature over the exact inputs a run consumed:
    the resolved params + its model's entity transforms */
function depSigOf(p: Params, w: WorldState, modelId: string): string {
  const m = modelId === stagedRocketModel.id ? stagedRocketModel : MODELS.find((x) => x.id === modelId);
  return configHashOf({ p, e: partTransforms(w, modelId), x: m?.depExtra?.(w) });
}

// the hierarchy: specialized model → generic relationship model →
// qualitative honesty. The highest fidelity that can be supported.
function pickModel(w: WorldState): FeasModel | null {
  // construct flag ON + rocket idea → the staged solver owns the
  // domain; OFF → the original single-stage model, untouched
  if (stagedRocketModel.match(w)) return stagedRocketModel;
  return MODELS.find((m) => m.match(w)) ?? genericModelFor(w);
}

export function hasModel(w: WorldState): boolean { return pickModel(w) !== null; }
/** which domain model owns this world — drives experiment behavior */
export function activeModelId(w: WorldState): string | null { return pickModel(w)?.id ?? null; }

/** does the active model produce a time trajectory — the models
    whose stated-param edits auto-rerun through the batch pipeline */
export function isMotionModel(w: WorldState): boolean {
  const id = activeModelId(w);
  return id === 'rocket' || id === 'chair' || id === 'marble' || id === 'tower' || id === 'launcher' || id === 'vehicle' || id === 'drive' || id === 'banana' || id === 'mechanism';
}

/** stated params are canonical overrides that rerun immediately —
    every motion model plus the business ledger and the garment
    spec. An edit with no rerun would sit unmeasured, which is the
    thing the design says never happens. */
export function autoRerunParams(w: WorldState): boolean {
  return isMotionModel(w) || activeModelId(w) === 'business' || activeModelId(w) === 'garment';
}

// ── persistent stated parameters — the experiment model ──────
// "increase thrust 15%" on a trajectory model is a MODEL CHANGE,
// not a one-off assumption: it persists in w.simParams (canonical,
// hashed) until reverted, and every run applies the full set.
export function persistedParamSpecs(w: WorldState): AssumptionSpec[] {
  return Object.entries(w.simParams ?? {}).map(([k, v]) => spec([k], `${k} → ${v}`, 'set', v));
}

/** the effective parameter set — inferred values + stated overrides */
export function effectiveParams(w: WorldState): Params {
  const model = pickModel(w);
  if (!model) return {};
  return buildVariables(model, w, persistedParamSpecs(w)).p;
}

/** resolve a stated spec to absolute overrides on the live model.
    scale/add ops compute against the CURRENT effective value so
    "+15%" twice actually compounds.
    scope ('s2' from a selected stage component) binds the edit to
    that stage's keys. Unscoped on a staged model, a stage-level
    param applies to EVERY active stage — "reduce the dry mass" on
    the vehicle scales all stages, and the run comparison lists
    them all. Returns the canonical keys written, null when nothing
    binds. */
export function applyParamOverride(w: WorldState, s: AssumptionSpec, scope?: string | null): { keys: string[]; value: number } | null {
  const p = effectiveParams(w);
  let keys: string[] = [];
  // a whole-ledger ask ("operating costs go up 10%") moves every
  // candidate line that exists — checked before single-binding
  if (s.all) keys = s.candidates.filter((c) => c in p);
  if (!keys.length && scope) {
    const hit = s.candidates.map((c) => `${scope}.${c}`).find((k) => k in p);
    if (hit) keys = [hit];
  }
  if (!keys.length) {
    const direct = s.candidates.find((c) => c in p);
    if (direct) keys = [direct];
    else {
      // staged expansion — 'dryMass' isn't itself a key on a staged
      // vehicle; s1.dryMass/s2.dryMass are. Apply across live stages.
      const n = Math.max(1, Math.min(MAX_STAGES, Math.round(p.stageCount ?? 2)));
      keys = s.candidates.flatMap((c) =>
        Array.from({ length: n }, (_, i) => `s${i + 1}.${c}`).filter((k) => k in p));
      if (!keys.length) {
        // tier expansion — the ledger's rows are t1.price .. tN.volume;
        // "the price goes up 10%" with no other binding touches every tier
        keys = s.candidates.flatMap((c) =>
          Array.from({ length: 8 }, (_, i) => `t${i + 1}.${c}`).filter((k) => k in p));
      }
    }
  }
  if (!keys.length) return null;
  const simParams = { ...(w.simParams ?? {}) };
  const values: number[] = [];
  for (const k of keys) {
    const v = s.op === 'set' ? s.value : s.op === 'scale' ? p[k] * s.value : p[k] + s.value;
    simParams[k] = Math.round(v * 1e6) / 1e6;   // scale arithmetic keeps no fp dust
    values.push(simParams[k]);
  }
  w.simParams = simParams;
  return { keys, value: values[0] };
}

// ── stated assumptions — "rent up 15%", "20 more seats", ─────
// "battery density +20%", "football weekend". Keys resolve
// against the live model's params at run time.
const PARAM_ALIAS: [RegExp, string[]][] = [
  // rocket params first — narrow fragments only; aliasKeys resolves
  // candidates against the live model, so these never bind elsewhere
  [/thrust|engine power/, ['thrust']],
  [/specific impulse|\bisp\b|exhaust velocity/, ['isp']],
  [/propellant|fuel (?:mass|load)|fuel/, ['propMass']],
  [/dry mass|empty mass|structural mass/, ['dryMass']],
  [/drag coefficient|\bcd\b|drag/, ['cd']],
  [/body diameter|diameter/, ['diameter']],
  // 'deploy' precedes generic 'altitude' and 'parachute' — first match
  // wins, so "deploy the chute at 1.2 km" is deployAlt, not targetAlt
  // or chuteArea. Only reachable when a rocket model is live.
  [/deploy/, ['deployAlt']],
  [/target altitude|altitude target|altitude/, ['targetAlt']],
  [/parachute|chute|canopy/, ['chuteArea']],
  [/stages?|stage count/, ['stageCount']],
  [/overall length|vehicle length|rocket length|\blength\b|\bheight\b/, ['length', 'height']],
  [/seat depth|\bdepth\b/, ['depth']],
  [/push|shove|nudge|tip(?:ping)? force/, ['push']],
  [/\btilt\b|\blean(?:ing|ed)?\s+back\b|incline|slope|table angle/, ['tilt']],
  [/center of (?:mass|gravity)|centre of (?:mass|gravity)|\bcom\b|balance point|weight distribution/, ['com']],
  // marble table — resolves only when the marble model is live
  [/rolling resistance|friction|rough surface|slick surface/, ['mu']],
  [/bounc\w*|restitution|elasticity|springy/, ['restitution']],
  [/flick|launch speed|initial speed|give it a push/, ['push', 'speed']],
  // launcher — the shot's knobs; tower — the stack's count
  [/launch angle|elevation|arc\b|aim higher|aim lower/, ['angle']],
  [/how (?:hard|fast)|heave|throw harder/, ['speed']],
  // Phase B packs — vehicle + banana. Candidates resolve against
  // the live model's params, so these never bind on other domains.
  [/horsepower|\bhp\b|\bbhp\b|\bpower\b|engine/, ['power', 'powerPerKg', 'powerDraw']],
  [/tire grip|tyre grip|\bgrip\b|tires?|tyres?|slicks?/, ['grip', 'mu']],
  [/downforce|aero load|\bwing\b|spoiler/, ['downforce']],
  [/drag area|\bcda\b/, ['drag']],
  [/suspension|wheel travel|damping|ride (?:soft|stiff)ness/, ['suspension']],
  [/ripeness|ripen|unripe|overripe|ripe\b/, ['ripeness']],
  [/peeled|\bpeel\b/, ['peeled']],
  [/drop height|release height|drop it from/, ['height']],
  [/blocks?|slabs?|stack height/, ['blocks']],
  // mechanism — the Scotch yoke's knobs; candidates bind only when
  // the mechanism model is live ('stroke'/'rpm' aren't other params)
  [/stroke|linear travel|displacement|crank throw/, ['stroke']],
  [/crank radius|throw radius|wheel radius/, ['radius']],
  [/\brpm\b|revolutions? per minute|crank speed|spin (?:speed|rate)|rotation speed/, ['rpm']],
  [/seats?|covers?/, ['seats']],
  [/rooms?/, ['rooms']],
  [/occupancy/, ['occupancy']],
  [/adr|nightly rate|room rate/, ['rate']],
  [/rent/, ['rent']],
  [/staff|labor|payroll/, ['staff']],
  // business ledger lines — each candidate is a real cost id on the
  // model; an unmatched word falls through to the generic models
  [/utilities|utility\b|electric|power bill|water bill/, ['utilities']],
  [/marketing|advertising|promotion/, ['marketing']],
  [/delivery|shipping|logistics/, ['delivery']],
  [/insurance/, ['insurance']],
  [/supplies|ingredients?|materials cost/, ['supplies']],
  [/demand|traffic|crowd|customers?/, ['demand']],
  [/average check|check|ticket/, ['ticket']],
  [/unit price|price/, ['price', 'ticket', 'rate']],
  [/unit cost|cost|expenses?/, ['cost', 'foodPct', 'fixed', 'staff', 'varPct', 'unitCost', 'fixed']],
  [/volume|capacity/, ['volume', 'target']],
  [/channel|retail|margin share/, ['channel']],
  [/payload|load/, ['payload', 'load']],
  [/battery (?:energy )?density|energy density/, ['energyDensity']],
  [/battery(?:\s+mass)?|batteries/, ['battFrac', 'battShare']],
  [/structure|frame|airframe/, ['structFrac', 'structureMass']],
  [/power draw|draws?|consumes?|watts?/, ['powerDraw', 'powerPerKg']],
  [/total mass|mass|weight/, ['mass', 'massFactor', 'massBudget', 'structureMass']],
  [/propulsion|efficiency|power/, ['powerPerKg', 'powerDraw']],
  [/throughput|flow rate|rate per|per hour|speed/, ['ratePerHour', 'rate']],
  [/stations?|lanes?|servers?|exits?|doors?|desks?|workers?|units|instances?/, ['stations', 'volume']],
  [/duration|runtime|endurance|battery life/, ['durationH']],
  [/reserve/, ['reserve']],
  [/insulation|insulat/, ['insulU']],
  [/wall|thickness|shell/, ['wallMm']],
  [/ambient|outside temp/, ['ambientF']],
  [/turns?/, ['turns']],
  [/days? open/, ['days']],
  [/food cost/, ['foodPct']],
];

export function aliasKeys(fragment: string): string[] | null {
  for (const [re, keys] of PARAM_ALIAS) { re.lastIndex = 0; if (re.test(fragment)) return keys; }
  return null;
}

// stage-qualified phrasing — "first-stage thrust", "the second
// stage's dry mass". The qualifier becomes an s{N}. prefix; the
// base key stays as a fallback for single-stage models.
const STAGE_WORDS: [RegExp, string][] = [
  [/\b(?:first|1st|lower)[\s-]?stage\b|\bstage\s*(?:1|one)\b|\bbooster\b/i, 's1'],
  [/\b(?:second|2nd|upper)[\s-]?stage\b|\bstage\s*(?:2|two)\b/i, 's2'],
  [/\b(?:third|3rd)[\s-]?stage\b|\bstage\s*(?:3|three)\b/i, 's3'],
  // ledger tiers — "the first tier's price", "tier two volume"
  [/\b(?:first|1st|cheapest|entry|basic)[\s-]?tier\b|\btier\s*(?:1|one)\b/i, 't1'],
  [/\b(?:second|2nd|middle)[\s-]?tier\b|\btier\s*(?:2|two)\b/i, 't2'],
  [/\b(?:third|3rd|top|premium)[\s-]?tier\b|\btier\s*(?:3|three)\b/i, 't3'],
  [/\b(?:fourth|4th)[\s-]?tier\b|\btier\s*(?:4|four)\b/i, 't4'],
];
export function stageScopeOf(frag: string): string | null {
  for (const [re, s] of STAGE_WORDS) if (re.test(frag)) return s;
  return null;
}
function scopedKeys(fragment: string): string[] | null {
  const s = stageScopeOf(fragment);
  if (!s) return aliasKeys(fragment);
  const cleaned = fragment
    .replace(/\b(?:first|1st|second|2nd|third|3rd|fourth|4th|upper|lower|cheapest|entry|basic|middle|top|premium)[\s-]?(?:stages?|tiers?)\b|\b(?:stages?|tiers?)\s*(?:1|2|3|4|one|two|three|four)\b|\bbooster\b/gi, ' ')
    .replace(/\s{2,}/g, ' ').trim();
  const base = aliasKeys(cleaned);
  if (!base) return null;
  // never let "first-stage thrust" collapse into 'stageCount'
  return [...base.filter((k) => k !== 'stageCount').map((k) => `${s}.${k}`), ...base.filter((k) => k !== 'stageCount')];
}

function applyToParams(p: Params, candidates: string[], op: AssumptionSpec['op'], value: number) {
  const k = candidates.find((c) => c in p);
  if (!k) return;
  if (op === 'set') p[k] = value;
  else if (op === 'scale') p[k] *= value;
  else p[k] += value;
}

export function parseAssumption(t: string): AssumptionSpec | null {
  const m = (re: RegExp) => t.match(re);
  // the business ledger's whole-cost asks — "operating costs go up
  // 20%", "raise the overhead 10%", "expenses fall 5%". `all` marks
  // the spec so apply moves EVERY live cost line, not the first.
  const COST_RE = '(operating (?:costs?|expenses?)|overhead|fixed costs?|monthly (?:costs?|expenses?)|expenses)';
  let b = m(new RegExp(`(?:increase|raise|boost|grow|up)\\s+(?:the\\s+|our\\s+|its\\s+)?${COST_RE}\\s+(?:by\\s+)?(\\d+(?:\\.\\d+)?)\\s*%`));
  if (!b) b = m(new RegExp(`${COST_RE}\\s+(?:go(?:es)? up|rise|rises|increase|increases|grow|grows)\\s*(?:by\\s+)?(\\d+(?:\\.\\d+)?)\\s*%`));
  if (b) {
    const n = +b[2];
    return { candidates: COST_WORDS, label: `${b[1]} +${n}%`, op: 'scale', value: 1 + n / 100, description: 'every fixed cost line', all: true, apply: (p) => { for (const c of COST_WORDS) applyToParams(p, [c], 'scale', 1 + n / 100); } };
  }
  b = m(new RegExp(`(?:reduce|decrease|cut|lower|drop|shrink|down)\\s+(?:the\\s+|our\\s+|its\\s+)?${COST_RE}\\s+(?:by\\s+)?(\\d+(?:\\.\\d+)?)\\s*%`));
  if (!b) b = m(new RegExp(`${COST_RE}\\s+(?:fall|falls|drop|drops|decline|declines|decrease|decreases|go down|goes down)\\s*(?:by\\s+)?(\\d+(?:\\.\\d+)?)\\s*%`));
  if (b) {
    const n = +b[2];
    return { candidates: COST_WORDS, label: `${b[1]} −${n}%`, op: 'scale', value: 1 - n / 100, description: 'every fixed cost line', all: true, apply: (p) => { for (const c of COST_WORDS) applyToParams(p, [c], 'scale', 1 - n / 100); } };
  }
  // imperative engineering — "increase the thrust by 15%",
  // "reduce dry mass 10%", "set the target altitude to 30 km"
  let y = m(/(?:increase|raise|boost|grow|up)\s+(?:the\s+|its\s+)?([a-z0-9][a-z0-9'\- ]{0,28}?)\s+(?:by\s+)?(\d+(?:\.\d+)?)\s*%/);
  if (y) { const keys = scopedKeys(y[1]); if (keys) { const n = +y[2]; return spec(keys, `${y[1].trim()} +${n}%`, 'scale', 1 + n / 100); } }
  y = m(/(?:reduce|decrease|cut|lower|drop|shrink|down)\s+(?:the\s+|its\s+)?([a-z0-9][a-z0-9'\- ]{0,28}?)\s+(?:by\s+)?(\d+(?:\.\d+)?)\s*%/);
  if (y) { const keys = scopedKeys(y[1]); if (keys) { const n = +y[2]; return spec(keys, `${y[1].trim()} −${n}%`, 'scale', 1 - n / 100); } }
  y = m(/(?:increase|raise|set|make|change|reduce|decrease|lower|drop)\s+(?:the\s+|its\s+)?([a-z0-9][a-z0-9'\- ]{0,28}?)\s+(?:to\s+|is\s+|of\s+|=\s*)?(\d[\d,]*(?:\.\d+)?)\s*(mn|kn|n|km|kilometers?|kg|t|tonnes?|meters?|m|s|%|percent|kw|kilowatts?|hp|bhp)\b/i);
  if (y) {
    const keys = scopedKeys(y[1]);
    if (keys) {
      let n = +y[2].replace(/,/g, ''); const u = y[3].toLowerCase();
      if (/^mn/.test(u)) n *= 1e6; else if (/^kn/.test(u)) n *= 1e3;
      else if (/^km|^kilometer/.test(u)) n *= 1e3;
      else if (/^t$|^tonne/.test(u)) n *= 1e3;
      else if (u === '%' || u === 'percent') n /= 100;
      else if (/^hp|^bhp/.test(u)) n *= 0.7457;
      return spec(keys, `${y[1].trim()} → ${y[2]} ${y[3]}`, 'set', n);
    }
  }
  // dimensional adjectives — "make it 20% taller", "make the second
  // stage 10% lighter". The adjective maps to a model parameter; an
  // optional named object ("stage 2") scopes it via scopedKeys.
  y = m(/(?:make|set|grow)\s+(?:(it|this|the\s+(?:\w[\w-]*\s*){0,3}?)\s+)?(\d+(?:\.\d+)?)\s*%\s*(taller|longer|wider|heavier|shorter|lighter|smaller|narrower)\b/i);
  if (y) {
    const adj = y[3].toLowerCase();
    const noun = { taller: 'length', longer: 'length', wider: 'diameter', narrower: 'diameter', heavier: 'dry mass', lighter: 'dry mass', shorter: 'length', smaller: 'length' }[adj]!;
    const down = /shorter|lighter|smaller|narrower/.test(adj);
    const keys = scopedKeys(`${(y[1] ?? '').replace(/^it|this$/i, '')} ${noun}`.trim());
    if (keys) { const n = +y[2]; return spec(keys, `${(y[1] ?? 'it').trim()} ${n}% ${adj}`, 'scale', 1 + (down ? -1 : 1) * n / 100); }
  }
  // "designed to reach an altitude of 15 km" — a stated target, not
  // a mutation: clean label, correct unit conversion
  y = m(/(?:reach|attain|hit|fly to|get to)\s*(?:an?\s*)?(?:target\s+)?altitude\s*(?:of)?\s*(\d[\d,]*)\s*(km|kilometers?|m)\b/i);
  if (y) { const keys = scopedKeys('target altitude'); if (keys) { const n = +y[1].replace(/,/g, '') * (/^k/i.test(y[2]) ? 1000 : 1); return spec(keys, `target altitude → ${y[1]} ${y[2]}`, 'set', n); } }
  // named-variable math: "battery energy density increases 20%", "ADR falls $40", "add 20 seats"
  let x = m(/([a-z0-9][a-z0-9'\- ]{0,28}?)\s*(?:increases?|goes up|up|grows?|rises?)\s*(?:by\s*)?(\d+(?:\.\d+)?)\s*%/);
  if (x) { const keys = scopedKeys(x[1]); if (keys) { const n = +x[2]; return spec(keys, `${x[1].trim()} +${n}%`, 'scale', 1 + n / 100); } }
  x = m(/([a-z0-9][a-z0-9'\- ]{0,28}?)\s*(?:falls?|drops?|decreases?|down|declines?)\s*(?:by\s*)?\$?(\d+(?:\.\d+)?)\s*(%?)/);
  if (x) { const keys = scopedKeys(x[1]); if (keys) { const n = +x[2]; return x[3] ? spec(keys, `${x[1].trim()} −${n}%`, 'scale', 1 - n / 100) : spec(keys, `${x[1].trim()} −${n}`, 'add', -n); } }
  x = m(/([a-z0-9][a-z0-9'\- ]{0,28}?)\s*(?:reaches?|hits?|at|to|of|=|is(?:\s+now|\s+currently|\s+only|\s+about)?|are)\s*\$?(\d[\d,]*(?:\.\d+)?)\s*(%|percent|kg|pounds?|lbs?|rooms?|seats?|units?|mn|kn|n|km|kilometers?|m)?\b/i);
  if (x) { const keys = scopedKeys(x[1]); if (keys) { let n = +x[2].replace(/,/g, ''); const u = (x[3] ?? '').toLowerCase(); if (u === '%' || u === 'percent') n /= 100; if (/pounds?|lbs?/.test(u)) n /= 2.20462; if (/^mn/.test(u)) n *= 1e6; if (/^kn/.test(u)) n *= 1e3; if (/^km|^kilometer/.test(u)) n *= 1e3; return spec(keys, `${x[1].trim()} → ${x[2]}${x[3] ?? ''}`, 'set', n); } }
  // stated draws, rates, parallel units — the numbers a generic
  // model asks for: "it draws 40 watts", "each courier does 40
  // a day", "4 exits", "a 10 kWh battery"
  x = m(/(?:draws?|uses?|consumes?|needs?|requires?)\s*(?:about\s+|roughly\s+|around\s+|~)?\s*(\d+(?:\.\d+)?)\s*(kw|kilowatts?|watts?|w)\b/);
  if (x) { let n = +x[1]; if (/^k/i.test(x[2])) n *= 1000; return spec(['powerDraw', 'powerPerKg'], `draws ${num(n)} W`, 'set', n); }
  x = m(/\b(?:a|of|about|roughly|around)\s+(\d+(?:\.\d+)?)\s*(kw|kilowatts?|watts?|w)\b(?:\s+draw)?/);
  if (x) { let n = +x[1]; if (/^k/i.test(x[2])) n *= 1000; return spec(['powerDraw', 'powerPerKg'], `draws ${num(n)} W`, 'set', n); }
  x = m(/(\d+(?:\.\d+)?)\s*(kwh|wh)\b/);
  if (x) { const n = +x[1] * (x[2] === 'kwh' ? 1000 : 1); return spec(['energyKwh', 'energyDensity'], `${num(n)} Wh stored`, 'set', n); }
  x = m(/(?:each|per)\s+(\w[\w ]{0,24}?)\s+(?:handles?|serves?|processes?|clears?|does|makes?|delivers?|completes?|covers?|turns?)\s*(\d+(?:\.\d+)?)\s*(?:\w+\s+)?(?:per|a|an)?\s*(second|minute|hour|day|week)?/);
  if (x) { const n = +x[2] * (x[3] === 'second' ? 3600 : x[3] === 'minute' ? 60 : x[3] === 'day' ? 1 / 8 : x[3] === 'week' ? 1 / 48 : 1); return spec(['ratePerHour', 'rate'], `${x[1].trim()} — ${x[2]}/${x[3] ?? 'hour'}`, 'set', n); }
  x = m(/(\d+)\s*(exits?|doors?|lanes?|stations?|servers?|desks?|registers?|checkouts?|cooks?|baristas?|drivers?|couriers?|workers?|machines?|docks?|trucks?|vehicles|instances?)\b/);
  if (x) { const n = +x[1]; return spec(['stations'], `${n} ${x[2]}`, 'set', n); }
  x = m(/(\d+)\s*(?:more\s+|extra\s+|additional\s+)?seats?\b/) ?? m(/add\s+(\d+)\s+seats?/);
  if (x) { const n = +x[1]; return spec(['seats'], `${n} more seats`, 'add', n); }
  x = m(/(\d+)\s*(?:more\s+|extra\s+|additional\s+)?rooms?\b/) ?? m(/add\s+(\d+)\s+rooms?/);
  if (x) { const n = +x[1]; return spec(['rooms'], `${n} more rooms`, 'add', n); }
  // the tower's count — "stack 9 blocks", "use 5 slabs", "make it
  // 4 blocks" — binds only where 'blocks' is a live param
  x = m(/(\d+)\s*(?:blocks?|slabs?)\b/) ?? m(/\b(?:use|stack|make it)\s*(\d+)\s*(?:blocks?|slabs?)\b/);
  if (x) { const n = +x[1]; return spec(['blocks'], `${n} blocks`, 'set', n); }
  // "until it falls" — ask the solver for just past the threshold,
  // not a guessed impulse. push < 0 = auto-resolve (see chairTip).
  x = m(/\b(?:tip|tilt|knock|push|shove|topple|lean)\b[\w ]{0,26}\buntil it (?:falls|tips|goes)(?:\s+over)?\b|\bfar enough to fall\b|\b(?:tip|knock|topple|push)\s+(?:it|this|that|the\s+\w+)\s+all the way over\b|\bmake\s+(?:it|the\s+\w+|this)\s+fall\b/);
  if (x) return spec(['push'], 'just enough to fall', 'set', -1);
  // initial lean — "tilt it back 12 degrees" is an initial
  // condition on the motion model, not a scene rotation
  x = m(/\btilt\s+(?:it|this|that|the\s+\w+)\s+(?:back|backward|to|by)\s*(\d+(?:\.\d+)?)\s*(?:degrees?|°)\b/)
    ?? m(/\b(?:tilt|lean)\s+(?:back|backward)\s*(\d+(?:\.\d+)?)\s*(?:degrees?|°)\b/)
    ?? m(/\btilt\s+(\d+(?:\.\d+)?)\s*(?:degrees?|°)\b/);
  if (x) return spec(['tilt'], `tilt → ${x[1]}°`, 'set', +x[1]);
  // center of mass — "move the center of mass forward", "com 5 cm back"
  x = m(/\b(?:move|moves|shift|shifts|slide|slides|nudge|bring)\s+(?:the\s+|its\s+)?(?:center of (?:mass|gravity)|centre of (?:mass|gravity)|\bcom\b|balance point|weight distribution)\s*(?:(\d+(?:\.\d+)?)\s*(cm|mm|m)\s*)?(forward|back(?:ward)?|toward the front|toward the rear)\b/)
    ?? m(/\b(?:center of (?:mass|gravity)|centre of (?:mass|gravity)|\bcom\b|balance point|weight distribution)\s*(?:moves?|shifts?|slides?|goes|is moved|gets moved)\s*(?:(\d+(?:\.\d+)?)\s*(cm|mm|m)\s*)?(forward|back(?:ward)?|toward the front|toward the rear)\b/);
  if (x) {
    const fwd = /forward|front/.test(x[3]);
    const n = x[1] ? +x[1] * (x[2] === 'cm' ? 0.01 : x[2] === 'mm' ? 0.001 : 1) : 0.08;
    return spec(['com'], `center of mass ${fwd ? 'forward' : 'back'}${x[1] ? ` ${x[1]} ${x[2]}` : ''}`, 'add', fwd ? n : -n);
  }
  // push intensity — a tip utterance IS the motion model's stated
  // impulse. Binds only where 'push' is a live param (the chair);
  // the gentle words need a target so "softer lighting" stays visual.
  x = m(/\b(?:nudge|tap|barely|gently|lightly|softly)\b[\w ]{0,14}\b(?:it|this|that|over|backward|down)\b|\b(?:nudge|tap)\s+(?:it|this|that)\b/);
  if (x) return spec(['push'], 'a gentle nudge', 'set', 0.7);
  x = m(/\b(?:tip|knock|topple|shove|slam|push)\b[\w ]{0,20}\b(?:over|backward|down|hard|violently)\b|\bfalls?\s+over\b|\bmake\s+(?:it|the\s+\w+|this)\s+(?:fall|topple)\b|\b(?:tip|knock|topple|shove|push|slam)\s+(?:it|this|that|the\s+\w+)\b/);
  if (x) return spec(['push'], 'a shove', 'set', 2.4);
  // scenario textures
  if (/(football|game|match|race|concert|festival|big)\s*(day|night|weekend)|graduation|homecoming|parents'? weekend|95%/.test(t)) {
    const occ = pct(t, /(\d+)%\s*occupancy/);
    if (occ) return spec(['occupancy'], `${num(occ * 100)}% occupancy`, 'set', occ);
    return spec(['demand'], 'an event weekend', 'scale', 1.6);
  }
  if (/slow week|quiet week|dead week|off[\s-]?season/.test(t)) return spec(['demand'], 'a slow stretch', 'scale', 0.65);
  x = m(/(?:target|aim(?:ed)? at|go for|serve|cater to)\s+(?:the\s+)?(luxury|premium|upscale|high[\s-]?end|mass|budget|student)s?\s*(market|stores?|shops?|crowd|segment)?/);
  if (x) {
    const seg = x[1].replace(/[\s-]/g, ' ');
    const premium = /luxury|premium|upscale|high end/.test(seg);
    return premium
      ? { candidates: ['ticket', 'price', 'rate'], label: `target ${seg}`, op: 'scale', value: 1.45, description: 'luxury segment — higher price', apply: (p) => { applyToParams(p, ['ticket', 'price', 'rate'], 'scale', 1.45); applyToParams(p, ['demand'], 'scale', 0.75); } }
      : { candidates: ['demand'], label: `target ${seg}`, op: 'scale', value: 1.2, description: `target ${seg} — demand +20%`, apply: (p) => applyToParams(p, ['demand'], 'scale', 1.2) };
  }
  return null;
}

function spec(candidates: string[], label: string, op: AssumptionSpec['op'], value: number): AssumptionSpec {
  return { candidates, label, op, value, description: label, apply: (p) => applyToParams(p, candidates, op, value) };
}

// ── run ──────────────────────────────────────────────────────

// a model's full variable list — static declarations plus the ones
// the world itself provides (the ledger's tiers and cost lines)
function allVars(model: FeasModel, w: WorldState): VarDef[] {
  return model.extendVars ? [...model.variables, ...model.extendVars(w)] : model.variables;
}

function buildVariables(model: FeasModel, w: WorldState, stated: AssumptionSpec[]): { p: Params; vars: SimVariable[]; missing: Set<string> } {
  const p: Params = {};
  const vars: SimVariable[] = [];
  const missing = new Set<string>();
  for (const v of allVars(model, w)) {
    if (v.active && !v.active(w)) continue;   // e.g. s3.* on a two-stage vehicle
    const value = v.infer(w);
    p[v.key] = value ?? 0;
    // stated-in-the-idea → known; heuristic default → assumed; nothing → unknown
    const wasStated = value != null && (v.wasStated?.(w) ?? false);
    vars.push({ key: v.key, label: v.label, value, unit: v.unit, source: value == null ? 'unknown' : wasStated ? 'known' : 'assumed' });
    if (value == null) missing.add(v.key);
  }
  // derived defaults — e.g. staff follows seats when nobody stated it
  if (model.id === 'restaurant' && !p.staff) { p.staff = Math.round(p.seats * 95); missing.delete('staff'); }
  // stated overrides get tagged known — an `all` spec touches every
  // live candidate ("operating costs +10%" → the whole cost block)
  for (const s of stated) {
    const targets = s.all ? s.candidates.filter((c) => c in p) : s.candidates.filter((c) => c in p).slice(0, 1);
    for (const k of targets) { applyToParams(p, [k], s.op, s.value); const v = vars.find((x) => x.key === k); if (v) { v.value = p[k]; v.source = 'known'; } missing.delete(k); }
  }
  return { p, vars, missing };
}

function checkConstraints(model: FeasModel, w: WorldState, ev: EvalResult): SimConstraint[] {
  return model.requirements(w).map((r) => {
    const actual = ev.actuals?.[r.key];
    if (actual === undefined) return { ...r, met: 'unresolved' as const };
    const gap = r.op === 'at_least' ? actual - r.target : r.target - actual;
    // exact hits count as met — "30 rooms" stated and modeled is held, not thin
    const met: SimConstraint['met'] = gap >= 0 ? (gap === 0 ? 'met' : gap <= r.target * 0.05 ? 'marginal' : 'met') : 'unmet';
    return { ...r, actual, met };
  });
}

function sensitivities(model: FeasModel, base: Params, metric: number, unit?: string, w?: WorldState): SimSensitivity[] {
  const out: SimSensitivity[] = [];
  const defs = w ? allVars(model, w) : model.variables;
  for (const v of defs) {
    const bv = base[v.key];
    if (bv === undefined || bv === 0) continue;
    const hi = model.evaluate({ ...base, [v.key]: bv * 1.1 }, undefined, w).metric;
    const lo = model.evaluate({ ...base, [v.key]: bv * 0.9 }, undefined, w).metric;
    const denom = Math.abs(metric) || 1e-9;
    const impact = Math.max(Math.abs((hi - metric) / denom), Math.abs((lo - metric) / denom));
    // impact ranks; value/lo are the recorded outcomes so the UI
    // shows the actual numbers both perturbations produced, not a bar
    if (impact > 0.001) out.push({ key: v.key, label: v.label, impact, value: hi, delta: hi - metric, lo, loDelta: lo - metric, unit });
  }
  return out.sort((a, b) => b.impact - a.impact);
}

export function runScenario(w: WorldState, stated: AssumptionSpec[] = [], name?: string): Simulation {
  const model = pickModel(w);
  const sim: Simulation = {
    id: `sim_${Date.now().toString(36)}`,
    name: name ?? (stated.length ? stated.map((s) => s.label).join(' + ') : 'baseline'),
    assumptions: [],
    outcomes: [],
    verdict: '',
    ranAt: Date.now(),
    // provenance — a run is data *about* an exact world state,
    // never silently part of it
    entityId: w.subjectId,
    stateVersion: w.stateVersion,
    stateHash: stateHash(w),
  };
  for (const s of stated) sim.assumptions.push({ key: s.candidates[0] ?? 'note', label: s.label, value: s.label, source: 'stated' });

  if (!model) {
    // no domain model — still honest structure: the stated requirements
    // and assumptions are the shape of what would have to be true.
    // The five result fields + the label are enforced even here:
    // inputs = stated specs, outputs = the honest 'structure only'
    // status, uncertainty + limitations name what was NOT computed.
    sim.fidelity = 'requirements on record — no first-pass model for this kind of idea yet';
    sim.uncertainty = 'No domain model owns this idea — stated structure is on record; physics and economics are not computed.';
    sim.warnings = ['no model ran — this result records stated structure, not computed consequences'];
    const reqs = w.requirements ?? [];
    if (reqs.length) {
      sim.requirements = [...reqs];
      sim.constraints = reqs.map((r) => ({ key: 'req', label: r, target: 0, op: 'at_least' as const, met: 'unresolved' as const, source: 'stated' as const }));
    }
    // inputs — the stated specs themselves, or the honest empty set
    sim.variables = stated.length
      ? stated.map((s) => ({ key: s.candidates[0] ?? 'spec', label: s.label, value: s.value, source: 'known' as const }))
      : reqs.map((r, i) => ({ key: `req-${i}`, label: r, value: null, source: 'unknown' as const }));
    if (!sim.variables.length) sim.variables = [{ key: 'scope', label: 'no inputs stated yet', value: null, source: 'unknown' as const }];
    if (!sim.assumptions.length) sim.assumptions = [{ key: 'structure', label: 'no stated overrides — everything on record is structural', value: 'on record', source: 'inferred' }];
    sim.outcomes = [{ label: 'status', value: 'structure on record — nothing computed', kind: 'known' }];
    sim.verdict = reqs.length
      ? 'What would have to be true is on record — no first-pass model can evaluate it yet.'
      : 'No first-pass model for this kind of idea yet — the assumptions are on record; the numbers stay honest.';
    sim.nextTest = 'Find the two or three numbers that decide whether this works — then this becomes a model.';
    return sim;
  }
  sim.model = model.id;
  sim.fidelity = model.fidelity;
  sim.uncertainty = model.uncertainty;
  const { p, vars, missing } = buildVariables(model, w, stated);
  sim.variables = vars;
  // requirements echo what the user asked for
  const reqs = model.requirements(w);
  sim.requirements = reqs.map((r) => r.label);
  const fmtVar = (v: SimVariable) => v.unit === '$' ? money(v.value ?? 0)
    : `${num(v.value ?? 0, Math.abs(v.value ?? 0) < 10 ? 2 : 0).replace(/\.?0+$/, '')}${v.unit ?? ''}`;
  sim.assumptions.push(...vars.filter((v) => v.source === 'assumed' && reqs.every((r) => r.key !== v.key)).slice(0, 5).map((v) => ({ key: v.key, label: v.label, value: fmtVar(v), source: 'inferred' as const })));

  const ev = model.evaluate(p, missing, w);
  sim.outcomes = ev.outcomes;
  if (ev.trajectory) { sim.trajectory = ev.trajectory; sim.motion = { mode: 'computed' }; }
  if (ev.metrics) sim.metrics = ev.metrics;
  if (ev.solver) sim.solver = ev.solver;
  if (ev.modelVersion !== undefined) sim.modelVersion = ev.modelVersion;
  if (ev.status) sim.status = ev.status;
  if (ev.events) sim.events = ev.events;
  // limitations — the fifth field. Every model either declares its
  // own warnings or gets the honest default for its result class;
  // a result without limitations is a registry bug, not coverage.
  if (ev.warnings?.length) sim.warnings = ev.warnings;
  else sim.warnings = MODEL_LIMITS[model.id] ?? ['a first-pass relationship — inputs were inferred or missing; the numbers are a way to think, not a verified answer'];
  // the other fields are enforced too: assumptions below the floor
  // get an honest record entry rather than silently omitting the field
  if (!sim.assumptions.length) sim.assumptions.push({ key: 'defaults', label: 'inferred model inputs — everything below is a default', value: 'on record', source: 'inferred' });
  if (!sim.outcomes.length) sim.outcomes.push({ label: 'status', value: 'ran — no reportable outcomes', kind: 'derived' });
  // immutable experiment snapshot — the exact inputs this run
  // used; restore = writing these back as canonical overrides
  if (ev.configSnapshot) {
    sim.configSnapshot = ev.configSnapshot;
    sim.configHash = configHashOf(ev.configSnapshot);
  }
  // dependency signature — the run is stale iff the inputs it consumed
  // change; unrelated edits (other objects, camera, speech) never match
  sim.depSignature = depSigOf(p, w, model.id);
  // marble layout lives in transforms, not params — the run records
  // them so "keep that version" restores the actual arrangement,
  // not just the physics knobs
  // drive runs stay self-contained — the input log the run replayed
  // rides on the record, so a pose/comparison never reads live state
  if (model.id === 'drive' && w?.drive) sim.drive = JSON.parse(JSON.stringify(w.drive));
  if (model.id === 'marble' || model.id === 'tower' || model.id === 'launcher') {
    sim.entitySnapshot = {};
    for (const o of w.objects) {
      if (!o.form || !o.name) continue;
      const e: NonNullable<Simulation['entitySnapshot']>[string] = {};
      if (o.offset) e.offset = [...o.offset];
      if (o.rotateY !== undefined) e.rotateY = o.rotateY;
      if (o.sizeScale !== undefined) e.sizeScale = o.sizeScale;
      sim.entitySnapshot[o.name] = e;
    }
  }
  sim.constraints = checkConstraints(model, w, ev);
  const sens = sensitivities(model, p, ev.metric, ev.metricUnit, w);
  sim.sensitivities = sens.slice(0, 4);
  sim.dominant = sens[0]?.label;

  const unmet = sim.constraints.filter((c) => c.met === 'unmet').map((c) => c.label);
  const marginal = sim.constraints.filter((c) => c.met === 'marginal').map((c) => c.label);
  sim.nextTest = model.nextTest(sim.dominant, unmet);
  sim.verdict = verdictFor(sim, ev, unmet, marginal, missing, vars);
  return sim;
}

function verdictFor(sim: Simulation, ev: EvalResult, unmet: string[], marginal: string[], missing: Set<string>, vars: SimVariable[]): string {
  const dom = sim.dominant ? ` ${sim.dominant} is the dominant constraint.` : '';
  // inputs missing → the honest verdict is the shape of the question,
  // not a feigned answer
  const need = vars.filter((v) => missing.has(v.key)).map((v) => v.label);
  const evaluable = (sim.constraints ?? []).some((c) => c.met !== 'unresolved');
  if (!evaluable && need.length)
    return `I think the key question is whether the concept meets its requirements under these relationships — but ${need.slice(0, 3).join(', ')} ${need.length > 1 ? 'are' : 'is'} missing, so nothing is evaluated yet. State ${need.length > 1 ? 'one' : 'it'} and the model runs.`;
  if (need.length)
    return `Partially evaluated — ${need.slice(0, 3).join(', ')} ${need.length > 1 ? 'are' : 'is'} still missing.${dom}`;
  if (unmet.length)
    return `Under these assumptions the concept misses ${unmet.join(' and ')}.${dom}`;
  if (marginal.length)
    return `Conceptually feasible but thin — ${marginal.join(' and ')} barely clears.${dom}`;
  const metricText = `${ev.metricLabel} lands at ${ev.metricUnit === '$' ? signed(ev.metric) : num(ev.metric, 1) + (ev.metricUnit ? ` ${ev.metricUnit}` : '')}`;
  return `Under these assumptions the concept appears conceptually feasible — ${metricText}.${dom}`;
}

/** does this run reflect the CURRENT configuration or an earlier
    revision? resolved params are hashed on the same axes the solver
    consumed; solver settings (dt/maxT) are excluded — they aren't
    the design being measured */
export function simRelation(sim: Simulation, w: WorldState): 'matches-current' | 'earlier-revision' {
  if (!sim.configHash || sim.status === 'failed') return 'matches-current';
  const { dt: _d, maxT: _m, ...design } = effectiveParams(w);
  return configHashOf(design) === sim.configHash ? 'matches-current' : 'earlier-revision';
}

/** the signature of the current design on this model's axes — the value
    a new run would record. Exported for tests and the stale badge. */
export function designSignature(w: WorldState): string | null {
  const model = pickModel(w);
  return model ? depSigOf(effectiveParams(w), w, model.id) : null;
}

/** is this recorded run stale against the CURRENT design? Recomputes the
    signature — the stored record is never rewritten. Failed runs can't
    go stale: they measured nothing. Old records without a signature fall
    back to the param-only relation. */
export function runStale(sim: Simulation, w: WorldState): boolean {
  if (sim.status === 'failed' || !sim.model) return false;
  if (!sim.depSignature) return simRelation(sim, w) === 'earlier-revision';
  return depSigOf(effectiveParams(w), w, sim.model) !== sim.depSignature;
}

// ── optimize — "optimize for cost" / "make the numbers better" ──
// One honest step: find the lever that most improves the metric in
// the goal's direction, apply it as a stated assumption, rerun.
export function optimizeFor(w: WorldState, goal: string | undefined, stated: AssumptionSpec[] = []): Simulation | null {
  const model = pickModel(w);
  if (!model) return null;
  const { p } = buildVariables(model, w, stated);
  const base = model.evaluate(p);
  // "optimize for cost" → lean on the cost levers; without a goal word
  // any lever will do. Direction is discovered by trial — whichever
  // way moves the headline metric up.
  const goalKeys = goal ? aliasKeys(goal) ?? [] : [];
  const vars = allVars(model, w);
  const preferred = vars.filter((v) => goalKeys.includes(v.key));
  const pools = preferred.length ? [preferred, vars] : [vars];
  const best = bestLever(model, p, base.metric, pools);
  if (!best) return runScenario(w, stated, 'optimize — no lever found');
  const v = vars.find((x) => x.key === best.key)!;
  const step = spec([best.key], `optimizing — ${v.label} ${best.dir > 0 ? '+12%' : '−12%'}`, 'scale', 1 + best.dir * 0.12);
  const sim = runScenario(w, [...stated, step], `optimized for ${goal ?? 'the metric'}`);
  sim.verdict = `${sim.verdict} The strongest honest lever here is ${v.label} — nudged ${best.dir > 0 ? 'up' : 'down'} 12%.`;
  return sim;
}

function bestLever(model: FeasModel, p: Params, metric: number, pools: VarDef[][]): { key: string; dir: 1 | -1; gain: number } | null {
  let best: { key: string; dir: 1 | -1; gain: number } | null = null;
  for (const pool of pools) {
    for (const v of pool) {
      const bv = p[v.key];
      if (bv === undefined || bv === 0) continue;
      for (const dir of [1, -1] as const) {
        const gain = model.evaluate({ ...p, [v.key]: bv * (1 + dir * 0.12) }).metric - metric;
        if (gain > (best?.gain ?? 0)) best = { key: v.key, dir, gain };
      }
    }
    if (best) break; // the goal's levers win when any of them helps
  }
  return best;
}

// ── solve — "what occupancy breaks even" ─────────────────────
export function solveFor(w: WorldState, paramFragment: string, stated: AssumptionSpec[] = []): Simulation | null {
  const model = pickModel(w);
  if (!model) return null;
  const keys = aliasKeys(paramFragment);
  if (!keys) return null;
  const { p, vars } = buildVariables(model, w, stated);
  const key = keys.find((k) => k in p) ?? keys[0];
  const base = model.evaluate(p).metric;
  // bisection: find where the metric crosses zero
  const lo = 0, hi = key === 'occupancy' ? 1.5 : Math.max(1, p[key] * 4 || 1);
  const f = (x: number) => model.evaluate({ ...p, [key]: x }).metric;
  if (f(lo) > 0 && f(hi) > 0) return null; // can't cross — honest
  let a = lo, b = hi;
  if (f(a) > 0) [a, b] = [b, a];
  for (let i = 0; i < 60; i++) { const mid = (a + b) / 2; if (f(mid) >= 0 === f(a) >= 0) a = mid; else b = mid; }
  const root = (a + b) / 2;
  const sim = runScenario(w, stated, `solve — ${paramFragment}`);
  const v = vars.find((x) => x.key === key);
  sim.outcomes.unshift({ label: `break-even ${v?.label ?? key}`, value: key === 'occupancy' ? `${num(root * 100)}%` : num(root, 1) + (v?.unit ? ` ${v.unit}` : ''), kind: 'derived', note: 'metric = 0 by bisection' });
  sim.verdict = `Under these assumptions, ${v?.label ?? key} needs to be about ${key === 'occupancy' ? `${num(root * 100)}%` : num(root, 1)} for the idea to break even — ${base >= 0 ? 'you are past it' : 'you are short of it'} today.`;
  sim.nextTest = `The break-even is only as good as the assumptions — stress ${sim.dominant ?? 'the dominant variable'} first.`;
  return sim;
}
