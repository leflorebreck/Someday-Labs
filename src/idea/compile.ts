// IDEA → WORLD — compile an IdeaState into the canonical world so the
// existing spatial channel renders it. One WorldObject per visible
// part, stable `idea-<part>` ids, deterministic ComponentForm geometry
// sized from the mm params (world geometry is metric — ADR-0006).
// Variant-driven shapes live here; the semantic contract (part ids,
// param bounds, variant options) lives in templates.ts.

import type { WorldState, WorldObject, ComponentForm, ShotType } from '../core/types.ts';
import type { IdeaState, Part } from './types.ts';
import { MATERIALS, SURFACES, BACKDROPS } from './types.ts';
import { TEMPLATES, moveParamFor } from './templates.ts';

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
      add('drip_tray', { shape: 'box', size: [0.74 * W, 0.045 * H, 0.5 * D], pos: [0, 0.05 * H, 0.32 * D], bevel: 0.004 });
      // the tank reads — it rises past the body top and behind the back
      // face, frosted so the water level is suggested, not invented
      add('water_tank', { shape: 'box', size: [0.68 * W, 0.52 * H, 0.16 * D], pos: [0, 0.64 * H, -0.4 * D], bevel: 0.01 });
      add('gauge', { shape: 'cylinder', size: [0.14 * W, 0.025 * H, 0.14 * W], pos: [-0.16 * W, 0.8 * H, 0.355 * D], rotate: FACE });
      const knobShape = v.knob === 'square' ? 'box' : 'cylinder';
      add('knob', knobShape === 'cylinder'
        ? { shape: 'cylinder', size: [0.08 * W, 0.035 * H, 0.08 * W], pos: [0.16 * W, 0.8 * H, 0.355 * D], rotate: FACE }
        : { shape: 'box', size: [0.08 * W, 0.08 * W, 0.035 * D], pos: [0.16 * W, 0.8 * H, 0.355 * D], bevel: 0.004 });
      add('steam_wand', { shape: 'tube', size: [0.024, 0.024, 0.024], pos: [0, 0, 0], path: [
        [0.42 * W, 0.62 * H, 0.3 * D], [0.5 * W, 0.4 * H, 0.4 * D], [0.52 * W, 0.18 * H, 0.36 * D],
      ] });
      gx.forEach((x, i) => {
        const suf = i === 0 ? '' : `-${i + 1}`;
        const gh = idea.parts.find((p) => p.id === 'group_head')!;
        const pf = idea.parts.find((p) => p.id === 'portafilter')!;
        const ph = idea.parts.find((p) => p.id === 'portafilter_handle')!;
        // group head: a chrome block on the front face — the thing the
        // portafilter locks into. It protrudes past the face so the
        // silhouette reads, and the portafilter hangs just beneath it.
        const headSpec: Spec = { shape: 'box', size: [0.2 * W, 0.11 * H, 0.14 * D], pos: [x, 0.56 * H, 0.36 * D], bevel: 0.006 };
        const pfSpec: Spec = { shape: 'cylinder', size: [0.17 * W, 0.04 * H, 0.17 * W], pos: [x, 0.465 * H, 0.38 * D] };
        const handleSpec: Spec = { shape: 'tube', size: [0.03, 0.03, 0.03], pos: [x, 0.465 * H, 0.38 * D], path: [
          [0.02 * W, 0, 0.06 * W], [0.06 * W, -0.03 * W, 0.2 * W], [0.12 * W, -0.06 * W, 0.34 * W],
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
        add('spout', { shape: 'tube', size: [0.016, 0.016, 0.016], pos: [0, 0, 0], path: [
          [0.3 * W, 0.14 * H, 0], [0.52 * W, 0.18 * H, 0], [0.66 * W, 0.45 * H, 0],
          [0.66 * W, 0.8 * H, 0], [0.55 * W, 0.97 * H, 0], [0.42 * W, 1.0 * H, 0], [0.38 * W, 0.92 * H, 0],
        ] });
      else
        add('spout', { shape: 'lathe', pos: [0.5 * W, 0.48 * H, 0], rotate: [0, 0, -0.95], profile: [
          [0.14 * W, 0], [0.14 * W, 0.02 * H], [0.08 * W, 0.26 * H], [0.035 * W, 0.36 * H], [0.025 * W, 0.4 * H],
        ] });
      { const lidPart = idea.parts.find((q) => q.id === 'lid');
        if (lidPart) extra('lid-knob', lidPart.role, lidPart, 'lid', { shape: 'sphere', size: [0.07 * W, 0.05 * H, 0.07 * W], pos: [0, 0.965 * H, 0] }); }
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
      const bodyPart = idea.parts.find((p) => p.id === 'body')!;
      for (let i = 0; i < slots; i++) {
        const x = (i - (slots - 1) / 2) * (0.8 * W / slots);
        const sw = (0.8 * W / slots) - 0.03 * W;
        // a metal collar around each dark slot — the rim reads as the
        // rolled edge of the opening, the dark plate reads as depth
        extra(`slot-rim${i === 0 ? '' : `-${i + 1}`}`, 'slot', bodyPart, undefined,
          { shape: 'box', size: [sw + 0.03 * W, 0.012 * H, slotZ + 0.04 * D], pos: [x, 0.786 * H, 0], bevel: 0.006 });
        const spec: Spec = { shape: 'box', size: [sw, 0.03 * H, slotZ], pos: [x, 0.793 * H, 0], bevel: 0.004 };
        n.push({ id: i === 0 ? 'slot' : `slot-${i + 1}`, role: slotPart.role, part: slotPart, spec });
      }
      const side = v.controls === 'side';
      if (!side) {
        // the slide channel the lever rides in — a lever with no track
        // reads as a blob; the recess makes the mechanism legible
        const leverPart = idea.parts.find((p) => p.id === 'lever')!;
        extra('lever-track', 'lever', leverPart, 'lever', { shape: 'box', size: [0.03 * W, 0.22 * H, 0.02 * D], pos: [0.25 * W, 0.45 * H, 0.45 * D], bevel: 0.004 });
      }
      add('lever', side
        ? { shape: 'box', size: [0.07 * W, 0.17 * H, 0.07 * D], pos: [0.5 * W, 0.42 * H, 0.1 * D], bevel: 0.006 }
        : { shape: 'box', size: [0.06 * W, 0.16 * H, 0.06 * D], pos: [0.25 * W, 0.45 * H, 0.48 * D], bevel: 0.006 });
      add('dial', side
        ? { shape: 'cylinder', size: [0.16 * W, 0.045 * H, 0.16 * W], pos: [0.5 * W, 0.4 * H, -0.18 * D], rotate: SIDE }
        : { shape: 'cylinder', size: [0.16 * W, 0.045 * H, 0.16 * W], pos: [-0.25 * W, 0.42 * H, 0.46 * D], rotate: FACE });
      add('crumb_tray', { shape: 'box', size: [0.8 * W, 0.035 * H, 0.78 * D], pos: [0, 0.03 * H, 0.1 * D], bevel: 0.003 });
      break;
    }
    case 'blender': {
      add('base', { shape: 'loft', pos: [0, 0, 0], sections: [
        [0, 0.9 * W, 0.85 * D], [0.28 * H, 0.72 * W, 0.68 * D],
      ] });
      if (v.jar_shape === 'square') {
        // an honestly square jar — two rounded boxes, narrow at the
        // blade, wider at the shoulder. (The loft hull is elliptical —
        // it can't draw a square, so it doesn't pretend to.)
        add('jar', { shape: 'box', size: [0.52 * W, 0.34 * H, 0.52 * W], pos: [0, 0.45 * H, 0], bevel: 0.025 });
        const jarPart = idea.parts.find((p) => p.id === 'jar')!;
        extra('jar-shoulder', 'jar', jarPart, 'jar', { shape: 'box', size: [0.62 * W, 0.3 * H, 0.62 * W], pos: [0, 0.75 * H, 0], bevel: 0.03 });
      }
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
      if (lift) {
        // the bowl-lift mechanism reads: a platform under the bowl and
        // the two rails it rides on, flanking the bowl
        const colPart = idea.parts.find((p) => p.id === 'column')!;
        extra('lift-platform', 'column', colPart, 'column', { shape: 'box', size: [0.5 * W, 0.03 * H, 0.5 * D], pos: [0.05 * W, 0.125 * H, 0.12 * D], bevel: 0.008 });
        for (const s of [1, -1])
          extra(`lift-arm-${s > 0 ? 'l' : 'r'}`, 'column', colPart, 'column', { shape: 'box', size: [0.34 * W, 0.05 * H, 0.04 * D], pos: [-0.05 * W, 0.15 * H, 0.12 * D + s * 0.3 * W], bevel: 0.006 });
      }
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
      // on the head's right flank — the side the camera sees
      add('speed_lever', { shape: 'box', size: [0.05 * W, 0.18 * H, 0.05 * D], pos: [0.24 * W, 0.72 * H, 0.1 * D], bevel: 0.006 });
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
      add('portafilter_holder', { shape: 'box', size: [0.34 * W, 0.05 * H, 0.16 * D], pos: [0, 0.28 * H, 0.42 * D], bevel: 0.006 });
      { const holder = idea.parts.find((p) => p.id === 'portafilter_holder');
        if (holder && partVisible(idea, holder)) {
          // the fork prongs + the grounds chute above them — a holder
          // is a fork, not a shelf
          for (const s of [1, -1])
            extra(`holder-prong-${s > 0 ? 'l' : 'r'}`, 'portafilter_holder', holder, 'portafilter_holder',
              { shape: 'box', size: [0.06 * W, 0.035 * H, 0.16 * D], pos: [s * 0.14 * W, 0.23 * H, 0.44 * D], bevel: 0.005 });
          extra('holder-chute', 'portafilter_holder', holder, 'portafilter_holder',
            { shape: 'cylinder', size: [0.1 * W, 0.08 * H, 0.1 * W], pos: [0, 0.38 * H, 0.4 * D] });
        } }
      break;
    }
    case 'motorcycle': {
      // The bike runs along +x (front), z is its width, y is up.
      // Every landmark is derived from the params — nothing is placed
      // freehand, so a wheelbase/seat-height/diameter edit moves the
      // whole assembly and keeps every relationship intact.
      const p = idea.params;
      const WB = p.wheelbase_mm / 1000, WD = p.wheel_diameter_mm / 1000;
      const SH = p.seat_height_mm / 1000;
      const R = WD / 2;
      const FR = ((p.front_wheel_mm ?? p.wheel_diameter_mm) / 1000) / 2;  // front wheel radius
      const Fx = WB / 2, Rx = -WB / 2;                  // axle x positions
      const rake = 0.52;                                // steering slope dx/dy
      const hy = 0.86 * H;                              // steering-head height
      const hx = Fx - (hy - FR) * rake;                 // steering-head x
      const pivX = Rx + 0.14 * WB, pivY = R * 1.0;      // swingarm pivot
      const overhang = Math.max(0, (D - WB) / 2);       // body length beyond the axles
      const zf = 0.055;                                 // fork/swingarm half-spread

      // ── wheels: tire lathe (axis z) + disc/spoked rim + hub, all
      //    parented to the wheel so a wheelbase edit carries them ──
      const wheel = (id: string, cx: number, tw: number, r: number) => {
        const part = idea.parts.find((q) => q.id === id)!;
        const pos: [number, number, number] = [cx, r, 0];
        add(id, { shape: 'lathe', pos, rotate: FACE, profile: [
          [0.72 * r, -tw / 2], [0.9 * r, -tw * 0.55], [r, 0],
          [0.9 * r, tw * 0.55], [0.72 * r, tw / 2],
        ] });
        if (v.wheels === 'spoked') {
          extra(`${id}-rim`, part.role, part, id, { shape: 'ring', size: [1.32 * r, tw * 0.45, 1.32 * r], pos, rotate: FACE });
          for (let i = 0; i < 3; i++)
            extra(`${id}-spoke-${i + 1}`, part.role, part, id, {
              shape: 'box', size: [0.018, 1.3 * r, tw * 0.4], pos, rotate: [0, 0, i * Math.PI / 3],
            });
        } else {
          extra(`${id}-rim`, part.role, part, id, { shape: 'cylinder', size: [1.3 * r, tw * 0.5, 1.3 * r], pos, rotate: FACE });
        }
        extra(`${id}-brake`, part.role, { ...part, material: 'painted_metal', finish: 'gloss' }, id, { shape: 'cylinder', size: [0.92 * r, tw * 0.95, 0.92 * r], pos: [cx, r, tw * 0.3], rotate: FACE });
        extra(`${id}-hub`, part.role, part, id, { shape: 'cylinder', size: [0.16, tw * 0.85, 0.16], pos, rotate: FACE });
      };
      wheel('front_wheel', Fx, 0.095, FR);
      wheel('rear_wheel', Rx, 0.12, R);

      // ── front fork: legs from each axle up to the steering head ──
      add('front_fork', { shape: 'tube', size: [0.024, 0.024, 0.024], pos: [0, 0, 0], path: [
        [Fx, FR * 0.95, zf], [hx, hy, zf * 0.8],
      ] });
      const forkPart = idea.parts.find((q) => q.id === 'front_fork')!;
      extra('front_fork-r', forkPart.role, forkPart, 'front_fork', { shape: 'tube', size: [0.024, 0.024, 0.024], pos: [0, 0, 0], path: [
        [Fx, FR * 0.95, -zf], [hx, hy, -zf * 0.8],
      ] });
      extra('front_fork-clamp', forkPart.role, forkPart, 'front_fork', { shape: 'box', size: [0.05, 0.035, 2 * zf + 0.05], pos: [hx, hy, 0], bevel: 0.006 });

      // ── swingarm: pivot → rear axle, both sides ──
      add('swingarm', { shape: 'tube', size: [0.022, 0.022, 0.022], pos: [0, 0, 0], path: [
        [pivX, pivY + 0.03, zf], [Rx + 0.02, R, zf],
      ] });
      const saPart = idea.parts.find((q) => q.id === 'swingarm')!;
      extra('swingarm-r', saPart.role, saPart, 'swingarm', { shape: 'tube', size: [0.022, 0.022, 0.022], pos: [0, 0, 0], path: [
        [pivX, pivY + 0.03, -zf], [Rx + 0.02, R, -zf],
      ] });

      // ── frame: spine / trellis / minimal + the exposed tail subframe ──
      const framePart = idea.parts.find((q) => q.id === 'frame')!;
      const tailX = Rx + 0.12 + overhang * 0.3;
      if (v.frame === 'trellis') {
        add('frame', { shape: 'tube', size: [0.03, 0.03, 0.03], pos: [0, 0, 0], path: [
          [hx, hy - 0.02, 0], [pivX + 0.06, pivY + 0.12, 0],
        ] });
        extra('frame-down', framePart.role, framePart, 'frame', { shape: 'tube', size: [0.028, 0.028, 0.028], pos: [0, 0, 0], path: [
          [hx - 0.04, hy - 0.06, 0], [pivX - 0.02, pivY, 0],
        ] });
        for (const s of [1, -1]) {
          extra(`frame-web-${s > 0 ? 'l' : 'r'}`, framePart.role, framePart, 'frame', { shape: 'tube', size: [0.018, 0.018, 0.018], pos: [0, 0, 0], path: [
            [hx - 0.02, hy - 0.1, s * 0.05], [pivX + 0.02, pivY + 0.14, s * 0.05],
          ] });
          extra(`frame-web2-${s > 0 ? 'l' : 'r'}`, framePart.role, framePart, 'frame', { shape: 'tube', size: [0.018, 0.018, 0.018], pos: [0, 0, 0], path: [
            [hx + 0.02, hy - 0.24, s * 0.05], [pivX - 0.04, pivY + 0.02, s * 0.05],
          ] });
        }
      } else {
        const fat = v.frame === 'spine';
        add('frame', { shape: 'tube', size: [fat ? 0.06 : 0.035, 0.06, 0.06], pos: [0, 0, 0], path: [
          [hx, hy - 0.03, 0], [(hx + pivX) / 2, hy * 0.82, 0], [pivX + 0.04, pivY + 0.1, 0],
        ] });
        if (!fat) extra('frame-down', framePart.role, framePart, 'frame', { shape: 'tube', size: [0.024, 0.024, 0.024], pos: [0, 0, 0], path: [
          [hx - 0.02, hy - 0.12, 0], [pivX - 0.02, pivY, 0],
        ] });
      }
      extra('frame-tail', framePart.role, framePart, 'frame', { shape: 'tube', size: [0.018, 0.018, 0.018], pos: [0, 0, 0], path: [
        [pivX, pivY + 0.06, 0], [tailX, SH - 0.04, 0],
      ] });

      // ── battery + motor: the exposed powertrain mass ──
      const bx = (hx + pivX) / 2 - 0.04;
      add('battery_pack', { shape: 'loft', pos: [bx, 0.3 * H, 0], sections: [
        [0, 0.4, 0.4], [0.1, 0.46, 0.44], [0.24, 0.44, 0.42], [0.34, 0.34, 0.34],
      ] });
      add('motor', { shape: 'cylinder', size: [0.22, 0.26, 0.22], pos: [pivX + 0.1, R * 0.95, 0], rotate: FACE });
      const motorPart = idea.parts.find((q) => q.id === 'motor')!;
      extra('motor-belt', motorPart.role, motorPart, 'motor', { shape: 'tube', size: [0.011, 0.011, 0.011], pos: [pivX + 0.1, R * 0.95, 0], path: [
        [0.1, 0.04, 0.07], [Rx - pivX - 0.1, R - R * 0.95 + 0.02, 0.07], [0.06, -0.09, 0.07],
      ] });

      // ── seat: sculpted loft from the tail forward to the nose ──
      const seatFront = 0.06;                              // nose x
      const seatBack = v.seat === 'two_up' ? Rx + 0.04 : tailX - 0.06;
      const seatLen = Math.max(seatFront - seatBack, 0.34);
      add('seat', { shape: 'loft', pos: [seatBack, SH - 0.05, 0], rotate: [0, 0, -Math.PI / 2], sections: [
        [0, 0.045, 0.16, -0.03], [0.08, 0.05, 0.24, -0.014], [0.18, 0.06, 0.26],
        [seatLen * 0.55, 0.055, 0.22], [seatLen, 0.038, 0.1],
      ] });

      // ── handlebar: riser + a wide bar with dropped grips ──
      add('handlebar', { shape: 'tube', size: [0.014, 0.014, 0.014], pos: [0, 0, 0], path: [
        [hx - 0.02, 0.96 * H, -0.45 * W], [hx + 0.02, 0.99 * H, -0.2 * W],
        [hx + 0.02, 0.99 * H, 0.2 * W], [hx - 0.02, 0.96 * H, 0.45 * W],
      ] });
      const hbPart = idea.parts.find((q) => q.id === 'handlebar')!;
      extra('handlebar-riser', hbPart.role, hbPart, 'handlebar', { shape: 'tube', size: [0.02, 0.02, 0.02], pos: [0, 0, 0], path: [
        [hx, hy, 0], [hx + 0.02, 0.98 * H, 0],
      ] });

      // ── headlight: glass lens ahead of the steering head + housing ──
      add('headlight', { shape: 'cylinder', size: [0.15, 0.1, 0.15], pos: [hx + 0.16, 0.8 * H, 0], rotate: SIDE });
      extra('headlight-housing', 'headlight', framePart, undefined, { shape: 'cylinder', size: [0.17, 0.07, 0.17], pos: [hx + 0.1, 0.8 * H, 0], rotate: SIDE });

      // ── fenders: thin arcs hugging each wheel ──
      const fender = (id: string, cx: number, a0: number, a1: number, r: number) => {
        const pts: [number, number, number][] = [];
        for (let i = 0; i <= 4; i++) {
          const a = (a0 + (a1 - a0) * i / 4) * Math.PI / 180;
          pts.push([cx + 1.12 * r * Math.cos(a), r + 1.12 * r * Math.sin(a), 0]);
        }
        add(id, { shape: 'tube', size: [0.035, 0.035, 0.035], pos: [0, 0, 0], path: pts });
      };
      fender('front_fender', Fx, 152, 34, FR);
      fender('rear_fender', Rx, 158, 78, R);
      break;
    }
  }
  return n;
}

// variants decide which declared parts exist in the view
function partVisible(idea: IdeaState, part: Part): boolean {
  if (idea.template === 'motorcycle') {
    if (idea.variants.fenders === 'none' && part.id.endsWith('fender')) return false;
  }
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
      // stamp the param that owns this part's position — the pointer's
      // ground-slide commits it as a set_param; unstamped parts refuse
      moveParam: moveParamFor(idea.template, nd.id.split('-')[0])?.param,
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
  // photo→twin provenance + remix lineage ride the compiled world —
  // the accuracy label and library cards read them from here
  if (idea.twin) w.twin = { ...idea.twin };
  if (idea.origin) w.remix = { by: idea.origin.by, label: idea.origin.label, ideaId: idea.origin.ideaId };
  return w;
}
