// Compile a WorldState into a single descriptive prompt.
// Kept deliberately plain-language — providers may add their own
// style suffixes, but the semantics live here.

import type { WorldState } from '../core/types';

export function represent(w: WorldState) {
  return {
    kind: w.representation,
    subject: w.subject ? { id: w.subjectId, name: w.subject, kind: w.subjectKind, attributes: [...w.descriptors] } : null,
    entities: structuredClone([...w.objects, ...w.characters]),
    environment: structuredClone(w.environment),
    camera: { ...w.camera },
    context: { mode: w.mode, facet: w.facet, direction: w.direction, scene: w.narrative.currentScene, scenario: structuredClone(w.scenario), perspective: w.perspective },
    prompt: compilePrompt(w),
  };
}

export type VisualRepresentation = ReturnType<typeof represent>;

const REPRESENTATION_STYLE: Record<string, string> = {
  scene: 'photorealistic cinematic photograph, natural realistic lighting, physically accurate materials and shadows, believable depth and perspective, editorial photography, sharp detail',
  object: 'professional studio product photograph, physically accurate materials, realistic reflections and shadows, clean lighting, sharp focus, commercial photography',
  character: 'photorealistic cinematic portrait photograph, natural skin and fabric textures, realistic lighting, shallow depth of field',
  diagram: 'minimal clean infographic diagram, flat vector style, labeled elements, elegant layout, muted palette',
  brand: 'brand identity presentation board, logo design, typography specimens, color palette swatches, premium minimal layout',
  concept: 'photorealistic minimal composition, atmospheric light, realistic textures, high detail',
};

// explicit artistic styles override realism — user intent wins
const ARTISTIC = /\b(paint|watercolor|illustration|illustrated|sketch|cartoon|anime|oil|concept art|pixel|impressionist|impressionism|storybook|fantasy|stylized|drawn|art nouveau|pop art|comic|gouache|charcoal|pastel|noir|cel[- ]shad|ink|line art)\b/i;

const FACET_HINTS: Record<string, string> = {
  menu: 'menu design, typography, food and drink items',
  branding: 'logo, signage, packaging, visual identity',
  'customer experience': 'people arriving, ordering, being served, enjoying',
  operations: 'staff working, kitchen workflow, service flow',
  workflow: 'process steps, staff movement, service sequence',
  layout: 'floor plan view, spatial arrangement, seating zones',
  floorplan: 'architectural floor plan, rooms labeled',
  exterior: 'street view, facade, entrance',
  interior: 'interior space, furniture, atmosphere',
};

export function compilePrompt(w: WorldState): string {
  const parts: string[] = [];
  const env = w.environment;
  if (!w.subject && !w.characters.length && !w.objects.length) return '';

  // subject first
  if (w.subject) {
    const d = w.descriptors.length ? `${w.descriptors.join(' ')} ` : '';
    parts.push(`${d}${w.subject}`);
  } else if (w.characters.length) {
    parts.push(w.characters.map((c) => [...c.descriptors, c.name].join(' ')).join(', '));
  } else {
    parts.push(w.objects.map((o) => o.name).join(', '));
  }

  // facet — "the menu", "how it works", "the branding"
  if (w.facet) parts.push(FACET_HINTS[w.facet] ?? w.facet);

  if (env.location) parts.push(`setting: ${env.location.replace(/^A\s+/, 'a ')}; keep ${w.subject ?? 'the subject'} as the visual focus`);
  if (env.interior === true) parts.push('interior view');
  if (env.interior === false) parts.push('exterior view from the street');

  // objects & architecture
  const objs = w.objects.map((o) => {
    const core = [...new Set([...o.descriptors, o.material, o.name].filter(Boolean) as string[])].join(' ');
    const parent = o.parent === w.subjectId ? w.subject : w.objects.find((p) => p.id === o.parent)?.name;
    return `${core}${parent ? ` belonging to ${parent}` : ''}${o.location ? ` at ${o.location}` : ''}`;
  });
  if (objs.length) parts.push(`with ${objs.join(', ')}`);
  if (w.mode === 'story' && w.narrative.currentScene) parts.push(`current action: ${w.narrative.currentScene}`);

  // people
  if (w.people.present && (!w.characters.length || w.people.activity || w.people.density)) {
    const d = w.people.density === 'crowded' ? 'a lively crowd of people' : w.people.density === 'few' ? 'a few people' : 'people';
    parts.push(`${d}${w.people.activity ? ` ${w.people.activity}` : ''}`);
  }
  if (w.characters.length) {
    parts.push(w.characters.map((c) => `${c.descriptors.join(' ')} ${c.name}`.trim()).join(' and '));
  }

  // light / time / weather / era
  if (w.lighting.length) parts.push(`${w.lighting.join(' ')} lighting`);
  if (env.timeOfDay) parts.push(`at ${env.timeOfDay.replace('-', ' ')}`);
  if (env.weather && env.weather !== 'clear') parts.push(`${env.weather} weather`);
  if (env.era) parts.push(env.era);
  if (env.atmosphere?.length) parts.push(`${env.atmosphere.join(', ')} atmosphere`);

  // camera
  const shots: Record<string, string> = {
    wide: 'wide cinematic shot', establishing: 'establishing shot', medium: 'medium shot',
    close: 'close-up shot', detail: 'macro detail shot', aerial: 'aerial view',
    interior: 'interior shot', exterior: 'exterior shot',
    back: 'view from behind', side: 'profile side view',
  };
  parts.push(shots[w.camera.shot] ?? 'wide cinematic shot');

  // whose eyes — perspective is part of the representation, not the subject
  if (w.perspective && w.perspective !== 'observer') {
    const eyes: Record<string, string> = {
      customer: 'seen from a customer’s point of view', owner: 'seen through the owner’s eyes',
      architect: 'architect’s viewpoint, spatial clarity', character: 'seen from within the story, a character’s point of view',
      investor: 'an evaluator’s critical view', employee: 'the staff’s working viewpoint',
      'future-self': 'imagined by a future self, looking back',
    };
    parts.push(eyes[w.perspective] ?? `${w.perspective}’s perspective`);
  }

  // scenario framing for future mode
  if (w.scenario) {
    const s = w.scenario;
    parts.unshift(s.facet ? `a possible future: ${s.facet}` : 'a possible future');
    if (s.horizon) parts.push(s.horizon);
  }

  // style tail — representation-appropriate realism by default.
  // If the user asked for an artistic style, it wins outright.
  const artistic = ARTISTIC.test(w.style.join(' '));
  const base = w.representation === 'scene' && (w.subjectKind === 'business' || w.subjectKind === 'place') && w.mode !== 'story'
    ? 'photorealistic architectural and interior photography, cinematic framing, realistic spatial proportions, natural material textures, accurate perspective and lighting'
    : w.mode === 'story' ? 'live-action cinematic photograph, natural human appearance, realistic environments, physically believable lighting and depth'
    : REPRESENTATION_STYLE[w.representation] ?? REPRESENTATION_STYLE.scene;
  if (artistic) {
    parts.push(w.style.join(', '));
  } else {
    if (w.style.length) parts.push(w.style.join(', '));
    parts.push(base);
    // photographic reps get an explicit anti-illustration anchor
    if (w.representation === 'scene' || w.representation === 'object' || w.representation === 'character')
      parts.push('a real photograph, not an illustration');
  }

  return parts.filter(Boolean).join(', ');
}
