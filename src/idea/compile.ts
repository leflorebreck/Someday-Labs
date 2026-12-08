// IDEA → WORLD — compile an IdeaState into the canonical world so the
// existing spatial channel renders it. One WorldObject per visible
// part, stable `idea-<part>` ids, deterministic ComponentForm geometry
// sized from the mm params (world geometry is metric — ADR-0006).
// Variant-driven shapes live here; the semantic contract (part ids,
// param bounds, variant options) lives in templates.ts.

import type { WorldState, WorldObject, ComponentForm, ShotType } from '../core/types.ts';
import type { IdeaState, Part } from './types.ts';
import { MATERIALS, SURFACES, BACKDROPS } from './types.ts';
import { TEMPLATES } from './templates.ts';

// pos: center of the part in meters (lathe: profile base; tube: node origin)
interface Spec {
  shape: ComponentForm['shape'];
  size?: [number, number, number];
  pos: [number, number, number];
  profile?: [number, number][];
  path?: [number, number, number][];
  sections?: number[][];
  rotate?: [number, number, number];
  bevel?: number;
}

interface Node { id: string; role: string; parentId?: string; part?: Part; spec: Spec }

const FACE: [number, number, number] = [Math.PI / 2, 0, 0]; // cylinder face toward +z
const SIDE: [number, number, number] = [0, 0, Math.PI / 2]; // cylinder face toward +x

/** per-template form builders. `role`/`parent` stay from templates.ts;
    extra nodes (second group pair, extra slots) get `id` suffixed. */
function buildNodes(idea: IdeaState, W: number, H: number, D: number): Node[] {
  const v = idea.variants;
  const n: Node[] = [];
  const add = (id: string, spec: Spec) => {
    const part = idea.parts.find((p) => p.id === id);
    if (!part) return;
    if (!partVisible(idea, part)) return;
    n.push({ id, role: part.role, parentId: part.parentId, part, spec });
  };
  const extra = (id: string, role: string, part: Part, parentId: string | undefined, spec: Spec) =>
    n.push({ id, role, parentId, part, spec });

  switch (idea.template) {
    case 'espresso_machine': {
      const gx = v.groups === '2' ? [-0.21 * W, 0.21 * W] : [0];
      add('body', { shape: 'box', size: [0.9 * W, 0.84 * H, 0.78 * D], pos: [0, 0.44 * H, -0.04 * D], bevel: 0.018 });
      add('cup_tray', { shape: 'box', size: [0.82 * W, 0.025 * H, 0.66 * D], pos: [0, 0.875 * H, -0.04 * D], bevel: 0.006 });
      add('drip_tray', { shape: 'box', size: [0.72 * W, 0.035 * H, 0.42 * D], pos: [0, 0.04 * H, 0.3 * D], bevel: 0.004 });
      add('water_tank', { shape: 'box', size: [0.76 * W, 0.4 * H, 0.14 * D], pos: [0, 0.6 * H, -0.39 * D], bevel: 0.008 });
      add('gauge', { shape: 'cylinder', size: [0.12 * W, 0.02 * H, 0.12 * W], pos: [-0.16 * W, 0.78 * H, 0.365 * D], rotate: FACE });
      const knobShape = v.knob === 'square' ? 'box' : 'cylinder';
      add('knob', knobShape === 'cylinder'
        ? { shape: 'cylinder', size: [0.07 * W, 0.03 * H, 0.07 * W], pos: [0.16 * W, 0.78 * H, 0.365 * D], rotate: FACE }
        : { shape: 'box', size: [0.07 * W, 0.07 * W, 0.03 * D], pos: [0.16 * W, 0.78 * H, 0.365 * D], bevel: 0.004 });
      add('steam_wand', { shape: 'tube', size: [0.018, 0.018, 0.018], pos: [0, 0, 0], path: [
        [0.4 * W, 0.68 * H, 0.28 * D], [0.46 * W, 0.45 * H, 0.36 * D], [0.49 * W, 0.22 * H, 0.32 * D],
      ] });
      gx.forEach((x, i) => {
        const suf = i === 0 ? '' : `-${i + 1}`;
        const gh = idea.parts.find((p) => p.id === 'group_head')!;
        const pf = idea.parts.find((p) => p.id === 'portafilter')!;
        const ph = idea.parts.find((p) => p.id === 'portafilter_handle')!;
        const headSpec: Spec = { shape: 'cylinder', size: [0.18 * W, 0.08 * H, 0.18 * W], pos: [x, 0.4 * H, 0.4 * D] };
        const pfSpec: Spec = { shape: 'cylinder', size: [0.15 * W, 0.035 * H, 0.15 * W], pos: [x, 0.315 * H, 0.46 * D] };
        const handleSpec: Spec = { shape: 'tube', size: [0.032, 0.032, 0.032], pos: [0, 0, 0], path: [
          [0.02 * W, 0, 0.07 * W], [0.05 * W, -0.03 * W, 0.22 * W], [0.1 * W, -0.08 * W, 0.38 * W],
        ] };
        if (i === 0) {
          if (partVisible(idea, gh)) n.push({ id: 'group_head', role: gh.role, part: gh, spec: headSpec });
          if (partVisible(idea, pf)) n.push({ id: 'portafilter', role: pf.role, part: pf, spec: pfSpec });
          if (partVisible(idea, ph)) n.push({ id: 'portafilter_handle', role: ph.role, parentId: 'portafilter', part: ph, spec: handleSpec });
        } else {
          extra(`group_head${suf}`, gh.role, gh, undefined, headSpec);
          extra(`portafilter${suf}`, pf.role, pf, undefined, pfSpec);
          extra(`portafilter_handle${suf}`, ph.role, ph, `portafilter${suf}`, handleSpec);
        }
      });
      break;
    }
    case 'kettle': {
      const tall = v.shape === 'tall';
      const bodyProfile: [number, number][] = tall
        ? [[0.4 * W, 0], [0.42 * W, 0.12 * H], [0.41 * W, 0.6 * H], [0.34 * W, 0.86 * H], [0.28 * W, 0.9 * H], [0, 0.92 * H]]
        : [[0.46 * W, 0], [0.48 * W, 0.1 * H], [0.46 * W, 0.5 * H], [0.38 * W, 0.78 * H], [0.28 * W, 0.9 * H], [0, 0.93 * H]];
      add('base', { shape: 'cylinder', size: [0.95 * W, 0.08 * H, 0.95 * W], pos: [0, 0.04 * H, 0] });
      add('body', { shape: 'lathe', pos: [0, 0.07 * H, 0], profile: bodyProfile });
      add('lid', { shape: 'lathe', pos: [0, 0.9 * H, 0], profile: [
        [0.28 * W, 0], [0.29 * W, 0.01 * H], [0.22 * W, 0.035 * H], [0.1 * W, 0.05 * H], [0, 0.055 * H],
      ] });
      add('handle', { shape: 'tube', size: [0.024, 0.024, 0.024], pos: [0, 0, 0], path: [
        [-0.36 * W, 0.85 * H, 0], [-0.5 * W, 0.8 * H, 0], [-0.55 * W, 0.55 * H, 0], [-0.55 * W, 0.32 * H, 0], [-0.4 * W, 0.22 * H, 0],
      ] });
      if (v.spout === 'gooseneck')
        add('spout', { shape: 'tube', size: [0.018, 0.018, 0.018], pos: [0, 0, 0], path: [
          [0.36 * W, 0.18 * H, 0], [0.5 * W, 0.22 * H, 0], [0.56 * W, 0.42 * H, 0], [0.53 * W, 0.62 * H, 0], [0.44 * W, 0.72 * H, 0],
        ] });
      else
        add('spout', { shape: 'lathe', pos: [0.55 * W, 0.35 * H, 0], rotate: [0, 0, -0.9], profile: [
          [0.09 * W, 0], [0.1 * W, 0.02 * H], [0.05 * W, 0.2 * H], [0.02 * W, 0.24 * H],
        ] });
      add('window', { shape: 'box', size: [0.07 * W, 0.38 * H, 0.015 * W], pos: [0.1 * W, 0.5 * H, 0.43 * W] });
      add('indicator', { shape: 'sphere', size: [0.04 * W, 0.04 * W, 0.04 * W], pos: [0.3 * W, 0.06 * H, 0.4 * W] });
      break;
    }
    case 'toaster': {
      const rounded = v.edges === 'rounded';
      add('body', { shape: 'box', size: [0.95 * W, 0.72 * H, 0.88 * D], pos: [0, 0.42 * H, 0], bevel: rounded ? 0.03 : 0.008 });
      const wide = v.slot_width === 'wide';
      const slots = v.slots === '4' ? 4 : 2;
      const slotZ = wide ? 0.2 * D : 0.13 * D;
      const slotPart = idea.parts.find((p) => p.id === 'slot')!;
      for (let i = 0; i < slots; i++) {
        const x = (i - (slots - 1) / 2) * (0.8 * W / slots);
        const spec: Spec = { shape: 'box', size: [(0.8 * W / slots) - 0.03 * W, 0.04 * H, slotZ], pos: [x, 0.79 * H, 0], bevel: 0.004 };
        n.push({ id: i === 0 ? 'slot' : `slot-${i + 1}`, role: slotPart.role, part: slotPart, spec });
      }
      const side = v.controls === 'side';
      add('lever', side
        ? { shape: 'box', size: [0.06 * W, 0.14 * H, 0.06 * D], pos: [0.5 * W, 0.42 * H, 0.1 * D], bevel: 0.004 }
        : { shape: 'box', size: [0.05 * W, 0.14 * H, 0.05 * D], pos: [0.25 * W, 0.45 * H, 0.46 * D], bevel: 0.004 });
      add('dial', side
        ? { shape: 'cylinder', size: [0.13 * W, 0.03 * H, 0.13 * W], pos: [0.5 * W, 0.4 * H, -0.18 * D], rotate: SIDE }
        : { shape: 'cylinder', size: [0.13 * W, 0.03 * H, 0.13 * W], pos: [-0.25 * W, 0.42 * H, 0.45 * D], rotate: FACE });
      add('crumb_tray', { shape: 'box', size: [0.8 * W, 0.035 * H, 0.78 * D], pos: [0, 0.03 * H, 0.1 * D], bevel: 0.003 });
      break;
    }
    case 'blender': {
      add('base', { shape: 'loft', pos: [0, 0, 0], sections: [
        [0, 0.9 * W, 0.85 * D], [0.28 * H, 0.72 * W, 0.68 * D],
      ] });
      if (v.jar_shape === 'square')
        add('jar', { shape: 'loft', pos: [0, 0.28 * H, 0], sections: [
          [0, 0.55 * W, 0.55 * W], [0.6 * H, 0.68 * W, 0.68 * W],
        ] });
      else
        add('jar', { shape: 'lathe', pos: [0, 0.28 * H, 0], profile: [
          [0.3 * W, 0], [0.36 * W, 0.08 * H], [0.4 * W, 0.5 * H], [0.4 * W, 0.58 * H], [0.34 * W, 0.6 * H],
        ] });
      add('lid', { shape: 'cylinder', size: [0.42 * W, 0.03 * H, 0.42 * W], pos: [0, 0.9 * H, 0] });
      add('dial', { shape: 'cylinder', size: [0.14 * W, 0.03 * H, 0.14 * W], pos: [-0.15 * W, 0.13 * H, 0.38 * D], rotate: FACE });
      add('buttons', { shape: 'box', size: [0.4 * W, 0.07 * H, 0.02 * D], pos: [0.12 * W, 0.13 * H, 0.39 * D], bevel: 0.004 });
      add('tamper', { shape: 'cylinder', size: [0.05 * W, 0.4 * H, 0.05 * W], pos: [0.45 * W, 0.5 * H, 0.15 * D] });
      break;
    }
    case 'stand_mixer': {
      const lift = v.lift === 'bowl_lift';
      add('base', { shape: 'box', size: [0.72 * W, 0.14 * H, 0.88 * D], pos: [0, 0.07 * H, 0], bevel: 0.02 });
      add('column', { shape: 'box', size: [(lift ? 0.15 : 0.18) * W, (lift ? 0.62 : 0.55) * H, 0.26 * D], pos: [-0.25 * W, (lift ? 0.47 : 0.44) * H, -0.12 * D], bevel: 0.015 });
      add('head', { shape: 'box', size: [0.55 * W, 0.18 * H, 0.55 * D], pos: [-0.05 * W, 0.78 * H, 0.06 * D], bevel: 0.045 });
      add('bowl', { shape: 'lathe', pos: [0.05 * W, 0.14 * H, 0.12 * D], profile: [
        [0.08 * W, 0], [0.3 * W, 0.02 * H], [0.4 * W, 0.1 * H], [0.42 * W, 0.2 * H], [0.4 * W, 0.22 * H],
      ] });
      const ax = 0.05 * W, az = 0.12 * D;
      if (v.attachment === 'dough_hook')
        add('attachment', { shape: 'tube', size: [0.024, 0.024, 0.024], pos: [ax, 0.45 * H, az], path: [
          [0, 0.2 * H, 0], [0, 0.06 * H, 0], [0.04 * W, 0.01 * H, 0], [0.08 * W, 0.06 * H, 0],
        ] });
      else if (v.attachment === 'whisk')
        add('attachment', { shape: 'lathe', pos: [ax, 0.44 * H, az], profile: [
          [0.02 * W, 0], [0.05 * W, 0.02 * H], [0.08 * W, 0.08 * H], [0.06 * W, 0.14 * H], [0.01 * W, 0.2 * H],
        ] });
      else
        add('attachment', { shape: 'lathe', pos: [ax, 0.44 * H, az], profile: [
          [0.02 * W, 0], [0.12 * W, 0.04 * H], [0.14 * W, 0.12 * H], [0.08 * W, 0.18 * H], [0.02 * W, 0.2 * H],
        ] });
      add('speed_lever', { shape: 'box', size: [0.05 * W, 0.14 * H, 0.06 * D], pos: [-0.38 * W, 0.55 * H, -0.16 * D], bevel: 0.004 });
      break;
    }
    case 'coffee_grinder': {
      add('base', { shape: 'box', size: [0.75 * W, 0.07 * H, 0.72 * D], pos: [0, 0.035 * H, 0], bevel: 0.008 });
      add('body', { shape: 'box', size: [0.68 * W, 0.48 * H, 0.65 * D], pos: [0, 0.32 * H, 0], bevel: 0.015 });
      add('hopper', { shape: 'lathe', pos: [0, 0.55 * H, 0], profile: [
        [0.1 * W, 0], [0.28 * W, 0.04 * H], [0.31 * W, 0.26 * H], [0.28 * W, 0.3 * H],
      ] });
      add('lid', { shape: 'cylinder', size: [0.3 * W, 0.025 * H, 0.3 * W], pos: [0, 0.88 * H, 0] });
      add('dial', { shape: 'cylinder', size: [0.24 * W, 0.04 * H, 0.24 * W], pos: [0, 0.3 * H, 0.33 * D], rotate: FACE });
      add('catch_cup', { shape: 'cylinder', size: [0.28 * W, 0.16 * H, 0.28 * W], pos: [0, 0.09 * H, 0.32 * D] });
      add('portafilter_holder', { shape: 'box', size: [0.3 * W, 0.05 * H, 0.18 * D], pos: [0, 0.3 * H, 0.38 * D], bevel: 0.006 });
      break;
    }
  }
  return n;
}

// variants decide which declared parts exist in the view
function partVisible(idea: IdeaState, part: Part): boolean {
  if (idea.template === 'coffee_grinder') {
    if (idea.variants.hopper === 'none' && (part.id === 'hopper' || part.id === 'lid')) return false;
    if (idea.variants.output === 'portafilter_holder') return part.id !== 'catch_cup';
    return part.id !== 'portafilter_holder';
  }
  return true;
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
  w.style = [...(idea.style ?? [])];   // design-language words ride through to the world → DNA

  const nodes = buildNodes(idea, W, H, D);
  const byId = new Map(nodes.map((nd) => [nd.id, nd]));
  w.objects = nodes.map((nd): WorldObject => {
    const s = nd.spec;
    const parentId = nd.parentId ? `idea-${nd.parentId}` : undefined;
    const pa = nd.parentId ? byId.get(nd.parentId) : undefined;
    // a parented part's form position is a delta from its parent's center
    const position: [number, number, number] = pa ? s.pos.map((v, i) => v - pa.spec.pos[i]) as [number, number, number] : s.pos;
    return {
      id: `idea-${nd.id}`,
      kind: 'object',
      name: nd.role.replace(/_/g, ' '),
      descriptors: [],
      parent: parentId,
      spatial: { version: 1, units: 'm' },
      material: nd.part ? materialPhrase(nd.part) : 'plastic',
      form: {
        shape: s.shape,
        size: s.size ?? (() => {
          // lathe/loft/tube: size = bounding envelope for pick/bounds
          if (s.profile?.length) {
            const r = Math.max(...s.profile.map(([x]) => x));
            const ys = s.profile.map(([, y]) => y);
            return [r * 2, Math.max(...ys) - Math.min(...ys), r * 2] as [number, number, number];
          }
          if (s.path?.length) {
            const lo = [0, 1, 2].map((i) => Math.min(...s.path!.map((p) => p[i])) - (s.size?.[0] ?? 0.02) / 2);
            const hi = [0, 1, 2].map((i) => Math.max(...s.path!.map((p) => p[i])) + (s.size?.[0] ?? 0.02) / 2);
            return hi.map((v, i) => v - lo[i]) as [number, number, number];
          }
          if (s.sections?.length) {
            const wMax = Math.max(...s.sections.map((r) => r[1]));
            const dMax = Math.max(...s.sections.map((r) => r[2]));
            return [wMax, s.sections.at(-1)![0] - s.sections[0][0], dMax] as [number, number, number];
          }
          return [0.05, 0.05, 0.05] as [number, number, number];
        })(),
        position,
        ...(s.rotate ? { rotation: s.rotate } : {}),
        ...(s.bevel !== undefined ? { bevel: s.bevel } : {}),
        ...(s.profile ? { profile: s.profile } : {}),
        ...(s.path ? { path: s.path } : {}),
        ...(s.sections ? { sections: s.sections } : {}),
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
