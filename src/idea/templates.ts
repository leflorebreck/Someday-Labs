// TEMPLATES — six appliance templates per Appendix B.
// Each declares: part roles + stable ids + parent links, param bounds
// (mm), linked constraints, variants, named groups, default materials.
// Geometry (param → components) lands in Phase 3; this file is the
// semantic contract the edit engine validates against.

import type { IdeaState, MaterialId, Finish, TemplateId, Part } from './types.ts';

export interface ParamDef { id: string; min: number; max: number; initial: number }
export interface VariantDef {
  id: string;                       // variant family, e.g. 'knob', 'slots', 'spout'
  options: string[];
  /** linked constraint: choosing this option may adjust a param within
      bounds; the readback must say so (spec: linkedAllowed) */
  linked?: { option: string; param: string; to: number }[];
}
export interface TemplateDef {
  id: TemplateId;
  label: string;
  category?: 'small_appliance' | 'vehicle';  // defaults to small_appliance
  /** parts: stable ids, roles, optional parent, default material */
  parts: { id: string; role: string; parentId?: string; material: MaterialId; finish?: Finish }[];
  params: ParamDef[];               // always width_mm/height_mm/depth_mm per spec
  variants: VariantDef[];
  groups: Record<string, string[]>; // named groups → part ids
}

const WHD = (w: [number, number, number], h: [number, number, number], d: [number, number, number]): ParamDef[] => [
  { id: 'width_mm', min: w[0], max: w[1], initial: w[2] },
  { id: 'height_mm', min: h[0], max: h[1], initial: h[2] },
  { id: 'depth_mm', min: d[0], max: d[1], initial: d[2] },
];

export const TEMPLATES: Record<TemplateId, TemplateDef> = {
  espresso_machine: {
    id: 'espresso_machine', label: 'espresso machine',
    parts: [
      { id: 'body', role: 'body', material: 'brushed_steel' },
      { id: 'group_head', role: 'group_head', material: 'polished_chrome' },
      { id: 'portafilter', role: 'portafilter', material: 'polished_chrome' },
      { id: 'portafilter_handle', role: 'portafilter_handle', parentId: 'portafilter', material: 'plastic' },
      { id: 'drip_tray', role: 'drip_tray', material: 'brushed_steel' },
      { id: 'water_tank', role: 'water_tank', material: 'frosted_glass' },
      { id: 'steam_wand', role: 'steam_wand', material: 'polished_chrome' },
      { id: 'gauge', role: 'gauge', material: 'polished_chrome' },
      { id: 'knob', role: 'knob', material: 'plastic' },
      { id: 'cup_tray', role: 'cup_tray', material: 'brushed_steel' },
    ],
    params: WHD([260, 460, 340], [300, 460, 380], [280, 420, 340]),
    variants: [
      { id: 'groups', options: ['1', '2'], linked: [{ option: '2', param: 'width_mm', to: 420 }] },
      { id: 'knob', options: ['round', 'square'] },
    ],
    groups: {},
  },
  kettle: {
    id: 'kettle', label: 'kettle',
    parts: [
      { id: 'body', role: 'body', material: 'plastic' },
      { id: 'spout', role: 'spout', material: 'brushed_steel' },
      { id: 'handle', role: 'handle', material: 'plastic' },
      { id: 'lid', role: 'lid', material: 'plastic' },
      { id: 'base', role: 'base', material: 'plastic' },
      { id: 'window', role: 'window', material: 'clear_glass' },
      { id: 'indicator', role: 'indicator', material: 'plastic' },
    ],
    params: WHD([160, 260, 210], [190, 320, 240], [160, 260, 210]),
    variants: [
      { id: 'spout', options: ['gooseneck', 'standard'] },
      { id: 'shape', options: ['round', 'tall'], linked: [{ option: 'tall', param: 'height_mm', to: 290 }, { option: 'round', param: 'height_mm', to: 220 }] },
    ],
    groups: {},
  },
  toaster: {
    id: 'toaster', label: 'toaster',
    parts: [
      { id: 'body', role: 'body', material: 'brushed_steel' },
      { id: 'slot', role: 'slot', material: 'plastic' },
      { id: 'lever', role: 'lever', material: 'plastic' },
      { id: 'dial', role: 'dial', material: 'plastic' },
      { id: 'crumb_tray', role: 'crumb_tray', material: 'brushed_steel' },
    ],
    params: WHD([200, 420, 280], [170, 240, 200], [150, 240, 190]),
    variants: [
      { id: 'slots', options: ['2', '4'], linked: [{ option: '4', param: 'width_mm', to: 380 }] },
      { id: 'slot_width', options: ['standard', 'wide'], linked: [{ option: 'wide', param: 'width_mm', to: 340 }] },
      { id: 'edges', options: ['square', 'rounded'] },
      { id: 'controls', options: ['front', 'side'] },
    ],
    groups: {},
  },
  blender: {
    id: 'blender', label: 'blender',
    parts: [
      { id: 'base', role: 'base', material: 'plastic' },
      { id: 'jar', role: 'jar', material: 'clear_glass' },
      { id: 'lid', role: 'lid', material: 'plastic' },
      { id: 'dial', role: 'dial', material: 'plastic' },
      { id: 'buttons', role: 'buttons', material: 'plastic' },
      { id: 'tamper', role: 'tamper', material: 'walnut' },
    ],
    params: WHD([140, 240, 190], [300, 520, 430], [140, 240, 190]),
    variants: [
      { id: 'jar', options: ['full', 'personal'], linked: [{ option: 'personal', param: 'height_mm', to: 330 }] },
      { id: 'jar_shape', options: ['round', 'square'] },
    ],
    groups: {},
  },
  stand_mixer: {
    id: 'stand_mixer', label: 'stand mixer',
    parts: [
      { id: 'base', role: 'base', material: 'painted_metal' },
      { id: 'column', role: 'column', material: 'painted_metal' },
      { id: 'head', role: 'head', material: 'painted_metal' },
      { id: 'bowl', role: 'bowl', material: 'brushed_steel' },
      { id: 'attachment', role: 'attachment', material: 'brushed_steel' },
      { id: 'speed_lever', role: 'speed_lever', material: 'plastic' },
    ],
    params: WHD([200, 340, 270], [300, 420, 360], [300, 400, 350]),
    variants: [
      { id: 'lift', options: ['tilt_head', 'bowl_lift'] },
      { id: 'attachment', options: ['beater', 'whisk', 'dough_hook'] },
    ],
    groups: { body: ['base', 'column', 'head'] },
  },
  coffee_grinder: {
    id: 'coffee_grinder', label: 'coffee grinder',
    parts: [
      { id: 'body', role: 'body', material: 'plastic' },
      { id: 'hopper', role: 'hopper', material: 'clear_glass' },
      { id: 'lid', role: 'lid', material: 'plastic' },
      { id: 'dial', role: 'dial', material: 'plastic' },
      { id: 'catch_cup', role: 'catch_cup', material: 'clear_glass' },
      { id: 'portafilter_holder', role: 'portafilter_holder', material: 'brushed_steel' },
      { id: 'base', role: 'base', material: 'plastic' },
    ],
    params: WHD([120, 220, 170], [240, 450, 340], [140, 260, 200]),
    variants: [
      { id: 'hopper', options: ['standard', 'none'], linked: [{ option: 'none', param: 'height_mm', to: 250 }] },
      { id: 'output', options: ['catch_cup', 'portafilter_holder'] },
    ],
    groups: {},
  },
  // PRODUCT VERTICAL 2 — a parametric vehicle. Every position on the
  // bike is derived from the params at compile time: wheelbase spreads
  // the axles, wheel_diameter lifts them to the ground, seat_height
  // sets the saddle, the frame/fork/swingarm connect the derived points.
  // Nothing is stored — change a param and the assembly moves together.
  motorcycle: {
    id: 'motorcycle', label: 'motorcycle', category: 'vehicle',
    parts: [
      { id: 'frame', role: 'frame', material: 'aluminum' },
      { id: 'front_wheel', role: 'front_wheel', material: 'rubber' },
      { id: 'rear_wheel', role: 'rear_wheel', material: 'rubber' },
      { id: 'front_fork', role: 'front_fork', material: 'painted_metal' },
      { id: 'swingarm', role: 'swingarm', material: 'painted_metal' },
      { id: 'seat', role: 'seat', material: 'plastic' },
      { id: 'handlebar', role: 'handlebar', material: 'painted_metal' },
      { id: 'headlight', role: 'headlight', material: 'clear_glass' },
      { id: 'battery_pack', role: 'battery_pack', material: 'painted_metal' },
      { id: 'motor', role: 'motor', material: 'painted_metal' },
      { id: 'front_fender', role: 'front_fender', material: 'painted_metal' },
      { id: 'rear_fender', role: 'rear_fender', material: 'painted_metal' },
    ],
    // width_mm → bar/shoulder width (z); depth_mm → overall length (x);
    // height_mm → top of the bars (y). wheelbase/wheel diameter/seat
    // height are the chassis params a rider would name.
    params: [
      ...WHD([480, 780, 620], [880, 1280, 1060], [1750, 2550, 2150]),
      { id: 'wheelbase_mm', min: 1180, max: 1750, initial: 1470 },
      { id: 'wheel_diameter_mm', min: 430, max: 690, initial: 560 },
      { id: 'front_wheel_mm', min: 430, max: 780, initial: 560 },
      { id: 'seat_height_mm', min: 700, max: 940, initial: 810 },
    ],
    variants: [
      { id: 'frame', options: ['spine', 'trellis', 'minimal'] },
      { id: 'wheels', options: ['disc', 'spoked'] },
      { id: 'seat', options: ['solo', 'two_up'] },
      { id: 'fenders', options: ['fitted', 'none'] },
    ],
    groups: {
      wheels: ['front_wheel', 'rear_wheel'],
      fenders: ['front_fender', 'rear_fender'],
      chassis: ['frame', 'front_fork', 'swingarm'],
    },
  },
};

export const TEMPLATE_IDS = Object.keys(TEMPLATES) as TemplateId[];

export function newIdea(template: TemplateId, ideaId: string, branchId: string): IdeaState {
  const t = TEMPLATES[template];
  const params: Record<string, number> = {};
  for (const p of t.params) params[p.id] = p.initial;
  const variants: Record<string, string> = {};
  for (const v of t.variants) variants[v.id] = v.options[0];
  return {
    ideaId, branchId, revision: 0, parentRevision: null,
    category: t.category ?? 'small_appliance', template,
    variants, params,
    parts: t.parts.map((p): Part => ({ id: p.id, role: p.role, parentId: p.parentId, material: p.material, finish: p.finish ?? 'satin' })),
    setting: { surface: t.category === 'vehicle' ? 'white_studio' : 'marble', backdrop: 'studio', lighting: 'studio' },
    camera: 'three_quarter',
    locks: [],
  };
}

/** resolve a part-or-group name to part ids (part, role, or named group) */
export function resolveTarget(t: TemplateDef, name: string): string[] | null {
  const n = name.toLowerCase().replace(/[\s-]+/g, '_');
  if (t.groups[n]) return t.groups[n];
  const part = t.parts.find((p) => p.id === n || p.role === n);
  if (part) return [part.id];
  // fuzzy: singular/plural, suffix
  const hit = t.parts.find((p) => n === p.id || n === p.id + 's' || p.id === n + 's' || p.id.endsWith('_' + n) || n.endsWith('_' + p.id));
  return hit ? [hit.id] : null;
}

/** is `lock.target` covered by a part id (incl. descendants)? */
export function lockedByParent(idea: IdeaState, t: TemplateDef, partId: string): boolean {
  const covered = new Set<string>();
  for (const l of idea.locks) {
    if (!l.target.startsWith('part:') || l.target.includes('.')) continue;   // field locks cover only their field
    covered.add(l.target.slice(5));
    let changed = true;
    while (changed) {
      changed = false;
      for (const p of t.parts) if (p.parentId && covered.has(p.parentId) && !covered.has(p.id)) { covered.add(p.id); changed = true; }
    }
  }
  return covered.has(partId);
}

/** utterance → appliance template. Word-boundary keyword routing —
    used by the engine's creation ladder; a template hit wins over
    the generic catalog. */
const TEMPLATE_WORDS: [RegExp, TemplateId][] = [
  [/\bespresso\s+machine|espresso\s+maker|espresso\b/, 'espresso_machine'],
  [/\bkettle\b/, 'kettle'],
  [/\btoaster\b/, 'toaster'],
  [/\bblender\b/, 'blender'],
  [/\bstand\s+mixer|mixer\b/, 'stand_mixer'],
  [/\bcoffee\s+grinder|burr\s+grinder|grinder\b/, 'coffee_grinder'],
  [/\bmotorcycles?\b|\bmotorbikes?\b|\bmotor\s+bikes?\b|\be-?bike\b/, 'motorcycle'],
];
export function templateFor(text: string): TemplateId | null {
  const t = ' ' + text.toLowerCase() + ' ';
  for (const [re, id] of TEMPLATE_WORDS) if (re.test(t)) return id;
  return null;
}

/** accent parts — "chrome accents" in a creation prompt paints these.
    Kept out of TemplateDef.groups: groups are founder-visible edit targets. */
export const ACCENTS: Record<string, string[]> = {
  espresso_machine: ['gauge', 'steam_wand', 'portafilter'],
  kettle: ['lid', 'spout'],
  toaster: ['lever', 'dial'],
  blender: ['dial', 'lid'],
  stand_mixer: ['speed_lever'],
  coffee_grinder: ['dial', 'lid'],
  motorcycle: ['front_fender', 'handlebar', 'headlight'],
};

/** which param owns a part's SIZE — the mapping the scale handle and
    creation clauses ("a big front wheel") share. A part's size is never
    freehand: it resolves to the param that drives it, so voice and hand
    agree. Unlisted parts resolve to the hero axis (width). */
const SCALE_PARAM: Record<string, Record<string, string>> = {
  espresso_machine: { body: 'width_mm', water_tank: 'depth_mm', steam_wand: 'height_mm', cup_tray: 'width_mm', drip_tray: 'width_mm' },
  kettle: { body: 'width_mm', spout: 'height_mm', handle: 'height_mm', base: 'width_mm' },
  toaster: { body: 'width_mm', slot: 'width_mm', crumb_tray: 'depth_mm' },
  blender: { base: 'width_mm', jar: 'height_mm', tamper: 'height_mm' },
  stand_mixer: { base: 'width_mm', column: 'height_mm', head: 'height_mm', bowl: 'width_mm', attachment: 'height_mm' },
  coffee_grinder: { body: 'width_mm', hopper: 'height_mm', catch_cup: 'height_mm', base: 'width_mm', portafilter_holder: 'width_mm' },
  motorcycle: {
    front_wheel: 'front_wheel_mm', rear_wheel: 'wheel_diameter_mm',
    seat: 'seat_height_mm', frame: 'height_mm', front_fork: 'height_mm',
    swingarm: 'wheelbase_mm', handlebar: 'width_mm', headlight: 'height_mm',
    battery_pack: 'depth_mm', motor: 'depth_mm',
    front_fender: 'wheel_diameter_mm', rear_fender: 'wheel_diameter_mm',
  },
};
export function scaleParamFor(template: TemplateId, partId: string): string {
  return SCALE_PARAM[template]?.[partId] ?? 'width_mm';
}

/** which param a ground-drag on a part honestly edits. A part's position
    is derived at compile time, so moves refuse by default — only parts
    whose position a param owns are draggable (the motorcycle's wheels:
    sliding one along the ground is a wheelbase edit). */
const MOVE_PARAM: Record<string, Record<string, { param: string; axis: 0 | 2; sign: 1 | -1 }>> = {
  motorcycle: {
    // +x drags the front wheel forward → longer wheelbase;
    // −x drags the rear wheel back → longer wheelbase
    front_wheel: { param: 'wheelbase_mm', axis: 0, sign: 1 },
    rear_wheel: { param: 'wheelbase_mm', axis: 0, sign: -1 },
  },
};
export function moveParamFor(template: TemplateId, partId: string): { param: string; axis: 0 | 2; sign: 1 | -1 } | null {
  return MOVE_PARAM[template]?.[partId] ?? null;
}
