// IDEA → WORLD — compile an IdeaState into the canonical world so the
// existing spatial channel renders it. One WorldObject per visible
// part, stable `idea-<part>` ids, coarse deterministic primitives
// sized from the mm params (world geometry is metric — ADR-0006).
// Phase 3 replaces this layout with real geometry; for now it only
// has to be recognizable-ish and deterministic.

import type { WorldState, WorldObject, ComponentForm, ShotType } from '../core/types.ts';
import type { IdeaState, TemplateId, Part } from './types.ts';
import { MATERIALS, SURFACES, BACKDROPS } from './types.ts';
import { TEMPLATES } from './templates.ts';

// fractions of the W/H/D envelope. pos: x/z signed fraction of W/D
// centered on 0, y = center height as a fraction of H.
interface Layout {
  size: [number, number, number];
  pos: [number, number, number];
  shape?: ComponentForm['shape'];
  rotate?: [number, number, number];
}

const FACE: [number, number, number] = [Math.PI / 2, 0, 0]; // cylinder stood on its face (dials, gauges)

const LAYOUT: Record<TemplateId, Record<string, Layout>> = {
  espresso_machine: {
    body:               { size: [.92, .90, .82], pos: [0, .46, -.05] },
    group_head:         { size: [.20, .09, .20], pos: [0, .40, .42], shape: 'cylinder' },
    portafilter:        { size: [.16, .05, .22], pos: [0, .32, .50], shape: 'cylinder' },
    portafilter_handle: { size: [.045, .20, .045], pos: [0, .30, .66], shape: 'cylinder', rotate: FACE },
    drip_tray:          { size: [.70, .05, .40], pos: [0, .06, .30] },
    water_tank:         { size: [.72, .40, .15], pos: [0, .62, -.40] },
    steam_wand:         { size: [.03, .34, .03], pos: [.42, .30, .32], shape: 'cylinder', rotate: [.35, 0, -.4] },
    gauge:              { size: [.13, .13, .04], pos: [-.18, .80, .37], shape: 'cylinder', rotate: FACE },
    knob:               { size: [.08, .08, .05], pos: [.25, .80, .37], shape: 'cylinder', rotate: FACE },
    cup_tray:           { size: [.80, .04, .66], pos: [0, .96, -.05] },
  },
  kettle: {
    body:      { size: [.78, .70, .78], pos: [0, .46, 0], shape: 'cylinder' },
    spout:     { size: [.14, .55, .14], pos: [-.40, .50, .05], shape: 'cylinder', rotate: [0, 0, .5] },
    handle:    { size: [.07, .50, .10], pos: [.40, .55, -.15] },
    lid:       { size: [.45, .05, .45], pos: [0, .84, 0], shape: 'cylinder' },
    base:      { size: [.90, .10, .90], pos: [0, .05, 0], shape: 'cylinder' },
    window:    { size: [.10, .35, .02], pos: [-.15, .45, .40] },
    indicator: { size: [.04, .04, .04], pos: [.30, .30, .38], shape: 'sphere' },
  },
  toaster: {
    body:       { size: [.95, .80, .90], pos: [0, .42, 0] },
    slot:       { size: [.70, .03, .28], pos: [0, .83, 0] },
    lever:      { size: [.06, .18, .05], pos: [.49, .40, 0] },
    dial:       { size: [.12, .12, .04], pos: [.22, .35, .46], shape: 'cylinder', rotate: FACE },
    crumb_tray: { size: [.75, .05, .70], pos: [0, .03, .15] },
  },
  blender: {
    base:    { size: [.85, .30, .85], pos: [0, .15, 0] },
    jar:     { size: [.55, .55, .55], pos: [0, .60, 0], shape: 'cylinder' },
    lid:     { size: [.58, .04, .58], pos: [0, .90, 0], shape: 'cylinder' },
    dial:    { size: [.13, .13, .05], pos: [0, .14, .44], shape: 'cylinder', rotate: FACE },
    buttons: { size: [.35, .10, .03], pos: [0, .30, .44] },
    tamper:  { size: [.05, .28, .05], pos: [.45, .55, .15], shape: 'cylinder' },
  },
  stand_mixer: {
    base:        { size: [.75, .15, .90], pos: [0, .08, 0] },
    column:      { size: [.20, .65, .30], pos: [-.32, .45, -.30] },
    head:        { size: [.60, .18, .55], pos: [-.02, .82, -.05] },
    bowl:        { size: [.50, .20, .50], pos: [.05, .25, .12], shape: 'cylinder' },
    attachment:  { size: [.08, .18, .08], pos: [.05, .70, .12], shape: 'cylinder' },
    speed_lever: { size: [.05, .14, .05], pos: [-.43, .55, -.28] },
  },
  coffee_grinder: {
    body:               { size: [.70, .62, .70], pos: [0, .33, 0] },
    hopper:             { size: [.55, .32, .55], pos: [0, .78, 0], shape: 'cylinder' },
    lid:                { size: [.58, .04, .58], pos: [0, .95, 0], shape: 'cylinder' },
    dial:               { size: [.11, .11, .04], pos: [0, .30, .36], shape: 'cylinder', rotate: FACE },
    catch_cup:          { size: [.30, .18, .30], pos: [0, .10, .30], shape: 'cylinder' },
    portafilter_holder: { size: [.22, .12, .16], pos: [0, .32, .38] },
    base:               { size: [.78, .08, .78], pos: [0, .04, 0] },
  },
};

// variants decide which declared parts exist in the view
function partVisible(idea: IdeaState, part: Part): boolean {
  if (idea.template === 'coffee_grinder') {
    if (idea.variants.hopper === 'none' && (part.id === 'hopper' || part.id === 'lid')) return false;
    if (idea.variants.output === 'portafilter_holder') return part.id !== 'catch_cup';
    return part.id !== 'portafilter_holder';
  }
  return true;
}

// variants adjust the coarse shape without changing identity
function layoutFor(idea: IdeaState, part: Part): Layout {
  const l = LAYOUT[idea.template][part.id];
  const out: Layout = { ...l, size: [...l.size], pos: [...l.pos] };
  if (idea.template === 'toaster' && part.id === 'slot') {
    if (idea.variants.slots === '4') out.size[0] *= 1.3;
    if (idea.variants.slot_width === 'wide') out.size[2] *= 1.3;
  }
  if (idea.template === 'blender' && part.id === 'jar' && idea.variants.jar_shape === 'square') out.shape = 'box';
  if (idea.template === 'espresso_machine' && part.id === 'knob' && idea.variants.knob === 'square') out.shape = 'box';
  return out;
}

function materialPhrase(part: Part): string {
  const entry = MATERIALS[part.material];
  const finish = entry.label.includes(part.finish) ? '' : part.finish;
  return [part.color, finish, entry.scene].filter(Boolean).join(' ');
}

const SHOT: Record<IdeaState['camera'], ShotType> = {
  front: 'medium', three_quarter: 'medium', custom: 'medium',
  back: 'back', side: 'side', top: 'aerial',
};
const TIME: Record<string, WorldState['environment']['timeOfDay']> = {
  soft_morning: 'morning', golden_hour: 'golden-hour', bright_daylight: 'midday',
};

export function ideaToWorld(idea: IdeaState, base: WorldState): WorldState {
  const w = JSON.parse(JSON.stringify(base)) as WorldState;
  const t = TEMPLATES[idea.template];
  const [W, H, D] = [idea.params.width_mm / 1000, idea.params.height_mm / 1000, idea.params.depth_mm / 1000];

  w.subject = t.label;
  w.subjectId = `idea-${idea.ideaId}`;
  w.subjectKind = 'object';
  w.representation = 'object';
  w.descriptors = [];          // descriptor words scale the whole assembly — params own the geometry
  w.lighting = [];
  w.style = [];

  const abs = new Map<string, [number, number, number]>();
  for (const p of idea.parts) {
    if (!partVisible(idea, p)) continue;
    const l = layoutFor(idea, p);
    abs.set(p.id, [l.pos[0] * W, l.pos[1] * H, l.pos[2] * D]);
  }
  w.objects = idea.parts.filter((p) => partVisible(idea, p)).map((p): WorldObject => {
    const l = layoutFor(idea, p);
    const parentId = p.parentId ? `idea-${p.parentId}` : undefined;
    const a = abs.get(p.id)!;
    const pa = p.parentId ? abs.get(p.parentId) : undefined;
    // a parented part's form position is a delta from its parent's center
    const position: [number, number, number] = pa ? [a[0] - pa[0], a[1] - pa[1], a[2] - pa[2]] : a;
    return {
      id: `idea-${p.id}`,
      kind: 'object',
      name: p.role.replace(/_/g, ' '),
      descriptors: [],
      parent: parentId,
      spatial: { version: 1, units: 'm' },
      material: materialPhrase(p),
      form: {
        shape: l.shape ?? 'box',
        size: [l.size[0] * W, l.size[1] * H, l.size[2] * D],
        position,
        ...(l.rotate ? { rotation: l.rotate } : {}),
        ...((l.shape ?? 'box') === 'box' ? { bevel: 0.012 } : {}),
      },
    };
  });

  w.camera = { shot: SHOT[idea.camera] ?? 'medium', zoom: 0.4 };
  w.environment = {
    ...w.environment,
    location: SURFACES[idea.setting.surface]?.prompt,
    backdrop: BACKDROPS[idea.setting.backdrop]?.prompt,
    timeOfDay: TIME[idea.setting.lighting],
  };
  return w;
}
