// Self-contained: this file is imported by vite.config.ts (nodenext
// program) AND src (bundler program) — it must not import from src or
// it drags the whole tree into the config's typecheck. The types below
// are structurally identical to ComponentForm / WorldObject in types.ts.

export interface FormSpec {
  shape: 'box' | 'cylinder' | 'sphere' | 'lathe' | 'tube' | 'ring' | 'loft';
  size: [number, number, number];
  position: [number, number, number];
  rotation?: [number, number, number];
  profile?: [number, number][];
  path?: [number, number, number][];
  /** 'loft' — ellipse rings bottom→top: [y, w, d, x?, z?]; w/d are the
      ring axes, x/z shift the ring center for swept/bent bodies */
  sections?: number[][];
  bevel?: number;
  anchor?: [number, number, number];
}

export interface AssemblyComponent {
  kind: 'component';
  name: string;
  descriptors: string[];
  material?: string;
  role?: 'shell' | 'structure' | 'surface' | 'detail' | 'soft' | 'transparent' | 'contents';
  form?: FormSpec;
  parent?: string;
  inferred?: boolean;
}

const shapes = new Set(['box', 'cylinder', 'sphere', 'lathe', 'tube', 'ring', 'loft']);
const roles = new Set(['shell', 'structure', 'surface', 'detail', 'soft', 'transparent', 'contents']);
const vector = (v: unknown, positive = false, maxDim = 20): v is [number, number, number] =>
  Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= maxDim && (!positive || n > 0));

export function validForm(raw: unknown, maxDim = 20): raw is FormSpec {
  if (!raw || typeof raw !== 'object') return false;
  const f = raw as FormSpec;
  return shapes.has(f.shape) && vector(f.size, true, maxDim) && vector(f.position, false, maxDim)
    && (f.rotation === undefined || vector(f.rotation)) && (f.anchor === undefined || vector(f.anchor))
    && (f.bevel === undefined || Number.isFinite(f.bevel) && f.bevel >= 0 && f.bevel <= Math.min(...f.size) / 2)
    && (f.shape !== 'lathe' || Array.isArray(f.profile) && f.profile.length >= 3)
    && (f.profile === undefined || Array.isArray(f.profile) && f.profile.length <= 64 && f.profile.every((p) => Array.isArray(p) && p.length === 2 && p.every((n) => Number.isFinite(n) && Math.abs(n) <= maxDim) && p[0] >= 0))
    && (f.shape !== 'tube' || Array.isArray(f.path) && f.path.length >= 2)
    && (f.path === undefined || Array.isArray(f.path) && f.path.length <= 32 && f.path.every((p) => vector(p, false, maxDim)))
    && (f.shape !== 'loft' || Array.isArray(f.sections) && f.sections.length >= 2)
    && (f.sections === undefined || Array.isArray(f.sections) && f.sections.length <= 48 && f.sections.every((s) =>
      Array.isArray(s) && s.length >= 3 && s.length <= 5 && s.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= maxDim)
      && (s[1] ?? 0) > 0 && (s[2] ?? 0) > 0));
}

export function parseAssembly(raw: unknown, maxDim = 20): AssemblyComponent[] | null {
  if (!raw || typeof raw !== 'object') return null;
  const list = (raw as { components?: unknown[] }).components;
  if (!Array.isArray(list) || list.length < 2 || list.length > 48) return null;
  const names = new Set<string>();
  const out: AssemblyComponent[] = [];
  for (const value of list) {
    if (!value || typeof value !== 'object') return null;
    const c = value as AssemblyComponent;
    // model deviations we can repair honestly: a torus is a ring;
    // a two-axis size is [diameter, height] — depth mirrors width
    const f = c.form as unknown as Record<string, unknown> | undefined;
    if (f && (f as { shape?: string }).shape === 'torus') {
      (f as { shape: string }).shape = 'ring';
      // ring reads bevel as wall thickness — must stay under half
      // the smallest dimension to satisfy validForm
      if (f.bevel === undefined && Array.isArray(f.size) && f.size.every((n) => typeof n === 'number')) {
        f.bevel = Math.min((f.size[1] ?? f.size[0] * 0.25) / 2, Math.min(...f.size) / 2);
      }
    }
    if (f && Array.isArray(f.size) && f.size.length === 2 && f.size.every((n) => typeof n === 'number'))
      f.size = [f.size[0], f.size[1], f.size[0]];
    // a tube without a path is a straight segment along its Y span —
    // the model uses size + rotation to orient it
    if (f && f.shape === 'tube' && !Array.isArray(f.path) && Array.isArray(f.size) && typeof f.size[1] === 'number')
      f.path = [[0, -f.size[1] / 2, 0], [0, f.size[1] / 2, 0]];
    // tubes carry a diameter, not a box — a zero on another axis is the
    // model forgetting the schema, not a flat rope
    if (f && f.shape === 'tube' && Array.isArray(f.size) && f.size.length === 3
      && typeof f.size[0] === 'number' && f.size[0] > 0) {
      const d = f.size[0] as number;
      f.size = (f.size as unknown[]).map((v) => typeof v === 'number' && v > 0 ? v : d);
    }
    // an omitted position is the parent origin — place it, don't reject it
    if (f && !Array.isArray(f.position)) f.position = [0, 0, 0];
    // a loft tip ring at zero radius is a point (spire, roof cap) — the
    // mesh needs a positive epsilon, so repair rather than reject
    if (f && f.shape === 'loft' && Array.isArray(f.sections))
      for (const s of f.sections as number[][])
        if (Array.isArray(s) && s.length >= 3) { if (!(s[1] > 0)) s[1] = 0.01; if (!(s[2] > 0)) s[2] = 0.01; }
    const name = typeof c.name === 'string' ? c.name.trim().toLowerCase().replace(/[\s_]+/g, '-') : '';
    const parent = typeof c.parent === 'string' ? c.parent.trim().toLowerCase().replace(/[\s_]+/g, '-') : undefined;
    if (!/^[a-z][a-z0-9-]{0,59}$/.test(name) || names.has(name)
      || !validForm(c.form, maxDim) || !roles.has(c.role ?? '') || typeof c.material !== 'string' || c.material.length > 80
      || !Array.isArray(c.descriptors) || c.descriptors.length > 8 || !c.descriptors.every((d) => typeof d === 'string' && d.length <= 80)
      || (parent !== undefined && parent !== 'subject' && !names.has(parent))) return null;
    names.add(name);
    out.push({ kind: 'component', name, descriptors: c.descriptors, material: c.material,
      role: c.role, form: c.form, parent: parent ?? 'subject', inferred: true });
  }
  // symmetric products: a left-* / right-* pair sharing an identical
  // position is stacked geometry — mirror it about X honestly
  for (const o of out) {
    const m = o.name.match(/^(left|right)[- ](.+)$/);
    if (!m) continue;
    const twin = out.find((t) => t.name === `${m[1] === 'left' ? 'right' : 'left'}-${m[2]}` || t.name === `${m[1] === 'left' ? 'right' : 'left'} ${m[2]}`);
    if (twin && o.form && twin.form && o.parent === twin.parent
      && o.form.position.every((v, i) => Math.abs(v - twin.form!.position[i]) < 1e-6)
      && Math.abs(o.form.position[0]) < 1e-6) {
      const off = Math.max(o.form.size[0] / 2 + 0.005, 0.04);
      o.form.position = [m[1] === 'left' ? -off : off, o.form.position[1], o.form.position[2]];
      twin.form.position = [m[1] === 'left' ? off : -off, twin.form.position[1], twin.form.position[2]];
    }
  }
  return out;
}

export const ASSEMBLY_INSTRUCTION = `You are an industrial designer constructing one coherent physical product, not a scene or a set of objects. Infer a restrained, plausible design from the user's idea. Return JSON only: {"components":[...]}. No code, no URLs. Use 12–36 components, maximum 48. Each component has name (unique lowercase words), role (shell, structure, surface, detail, soft, transparent, contents), material (plain language including finish and color), descriptors (short array), parent ("subject" or an EARLIER component name), form.
form: {shape: box|cylinder|sphere|lathe|tube|ring|loft, size:[width,height,depth], position:[x,y,z], rotation?:[rx,ry,rz], bevel?:number, anchor?:[x,y,z], profile?:[[radius,y],...], path?:[[x,y,z],...], sections?:[[y,w,d,x?,z?],...]}.
All dimensions in METERS; radians for rotation; Y up, +Z front. Geometry is centered at its position. Position is local to the parent's center. Children inherit parent proportion changes. anchor optionally adds a fraction of the parent's unrotated size to position (e.g. [0,0.5,0] on top). Keep parent rotations zero when children attach; rotate leaf geometry instead. Root components rest on Y=0. Center product about X=Z=0. Use realistic overall physical size.
box: rounded panels and cushions, bevel <= half smallest size. cylinder and ring: vertical Y axis, size X/Z diameter, Y height. ring makes an OPEN hollow cylinder with wall thickness from bevel (required). sphere scales to size. lathe: profile uses actual meters relative to component center; include INNER return wall so glass has thickness; no self intersections. tube: path in local meters and size X is tube diameter. Use tubes for bent supports, wires, handles, no disconnected segments. loft: 2+ ellipse rings bottom→top as sections [y,width,depth,x,z] — x/z shift the ring center for bent hulls, fuselages and torsos.
Include functional component interfaces, seams, small controls, contact feet, and characteristic details. Avoid floating parts or major intersections. Give meaningful addressable names such as body, controls, upholstery, back, liquid, strap, not mesh1. Related details attach to the component they belong to. Form an intentional recognizable silhouette, not just boxes. Transparent shell encloses contents with clear margins. Use neutral studio presentation with no floor, room, props, text labels or display stand unless integral. Infer material-specific finishes: brushed metal, walnut grain, matte rubber, woven fabric, leather, smoked glass, paper. Premium is proportion and restraint, not gold. These are model-inferred concept dimensions, not engineering specifications.
Readable faces must be VISIBLE: a dial sits just above the case surface it belongs to, a display on the panel face, a label flush on the front face — never buried inside a solid part. The shell does not cover them.
Compose organic silhouettes from several rotated parts rather than one upright box: a reclined chair back is a rotated box, an angled armrest is a rotated box, a sloped hood is tilted. Use rotation to express posture and ergonomic intent.
Symmetric products: name mirrored parts left-* and right-* and place them mirrored about X=0 — never two parts at the same coordinates.`;

/** Entity reconstruction variant — a KNOWN thing with a real envelope.
    The envelope is factual; the decomposition is assumed and must put
    the union of parts inside it. */
export const PROPOSE_INSTRUCTION = `You are reconstructing one specific real-world entity as a component graph of primitive forms — a structural reconstruction, not a scene. The request names the entity, its class, and its REAL overall envelope in meters. Return JSON only: {"components":[...]}. No code, no URLs. Use 10–40 components, maximum 48.
Each component has name (unique lowercase words), role (shell, structure, surface, detail, soft, transparent, contents), material (plain language including finish and color), descriptors (short array), parent ("subject" or an EARLIER component name), form.
form: {shape: box|cylinder|sphere|lathe|tube|ring|loft, size:[width,height,depth], position:[x,y,z], rotation?:[rx,ry,rz], bevel?:number, anchor?:[x,y,z], profile?:[[radius,y],...], path?:[[x,y,z],...], sections?:[[y,w,d,x?,z?],...]}.
All dimensions in METERS; radians for rotation; Y up, +Z front. Geometry is centered at its position. Position is local to the parent's center. anchor optionally adds a fraction of the parent's unrotated size to position. Root components rest on Y=0. The overall X span MUST equal the given length, Y span the height, Z span the width — the envelope is factual; the part decomposition is your reconstruction and must fit inside it.
Spend the component budget on what makes THIS entity recognizable: its characteristic silhouette and signature parts — a trebuchet's frame, throwing arm, counterweight and sling; a cathedral's nave, towers and spire; a cactus's ribs and arms; an animal's torso, head, legs and tail. Use loft for hulls, fuselages, torsos and curved bodies; lathe for turned or radially symmetric parts; tube for limbs, masts, rigging and bent supports.
box: rounded panels, bevel <= half smallest size. cylinder and ring: vertical Y axis, size X/Z diameter, Y height. ring is an OPEN hollow cylinder, bevel is wall thickness (required). lathe: profile in meters relative to component center, include inner return walls. tube: path in local meters, size X is diameter. loft: 2+ ellipse rings bottom→top, sections [y,width,depth,x,z], x/z shift the ring center for bends.
Give meaningful addressable names. Symmetric parts: left-* and right-*, mirrored about X=0, never stacked at the same coordinates. Compose organic silhouettes from several rotated parts. Real material finishes: oak, iron, hemp rope, fur, stone, canvas. No floor, props, stands or text. NEVER reproduce trademarks, logos or brand marks as geometry.`;
