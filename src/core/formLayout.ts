import type { WorldObject, WorldState } from './types';

export type Vec3 = [number, number, number];
export interface FormTransform { position: Vec3; scale: Vec3; yaw: number }
export const scaleOf = (words: string[]) => words.reduce((s, w) => s
  * (/\b(tiny|little|small|smaller|miniature)\b/.test(w) ? 0.72 : 1)
  * (/\b(big|large|larger|grand|huge)\b/.test(w) ? 1.3 : 1), 1);
export const heightOf = (words: string[]) => words.reduce((s, w) => s
  * (/\b(short|shorter|squat|stubby|low|lower)\b/.test(w) ? 0.68 : 1)
  * (/\b(tall|taller|slim|slender)\b/.test(w) ? 1.22 : 1), 1);
export const widthOf = (words: string[]) => words.reduce((s, w) => s
  * (/\b(long|longer|wide|wider|broad)\b/.test(w) ? 1.35 : 1)
  * (/\b(narrow|narrower|thin|thinner)\b/.test(w) ? 0.7 : 1), 1);
export const rotateY = ([x, y, z]: Vec3, yaw: number): Vec3 =>
  [x * Math.cos(yaw) + z * Math.sin(yaw), y, -x * Math.sin(yaw) + z * Math.cos(yaw)];
export const isMetric = (o: WorldObject) => o.spatial?.units === 'm' || (!!o.form && o.spatial?.units !== 'legacy-display');

/** Shared, DOM-free authored layout. Legacy mode reproduces the old stage
 * normalization inputs ONLY for migration; runtime positions are meters. */
export function formTransforms(w: WorldState, legacy = false): Map<string, FormTransform> {
  const objects = w.objects.filter((o) => o.form);
  const transforms = new Map<string, FormTransform>();
  const rootScale: Vec3 = [widthOf(w.descriptors) * scaleOf(w.descriptors),
    heightOf(w.descriptors) * scaleOf(w.descriptors), scaleOf(w.descriptors)];
  const rocket = objects.some((o) => o.name === 'stage-1') && objects.some((o) => o.name === 'engine-1');
  const resolve = (o: WorldObject, seen = new Set<string>()): FormTransform => {
    const hit = transforms.get(o.id); if (hit) return hit;
    const f = o.form!;
    seen.add(o.id);
    const parent = objects.find((p) => p.id === o.parent && !seen.has(p.id));
    const pt = parent ? resolve(parent, seen) : { position: [0, 0, 0] as Vec3, scale: rootScale, yaw: 0 };
    const words = o.descriptors;
    const local = [widthOf(words), heightOf(words), /\bthinner\b/.test(words.join(' ')) ? 0.72 : 1].map((v) => v * scaleOf(words));
    const delta = f.position.map((v, i) => (v + (f.anchor?.[i] ?? 0) * (parent?.form?.size[i] ?? 0)) * pt.scale[i]) as Vec3;
    const rotated = legacy ? delta : rotateY(delta, pt.yaw);
    const position = rotated.map((v, i) => pt.position[i] + v) as Vec3;
    const result: FormTransform = { position, scale: local.map((v, i) => v * pt.scale[i]) as Vec3,
      yaw: legacy ? 0 : pt.yaw + (o.rotateY ?? 0) };
    // Reproduce historical face-snapping only while deriving migration scale.
    // Authored metric geometry is never moved to hide an invalid assembly.
    if (legacy && parent && f.shape !== 'tube' && !(rocket && /^(stage|engine|tank|interstage)-\d+$|^nose$|^fins$/.test(o.name))) {
      const [rx, ry, rz] = f.rotation ?? [0, 0, 0];
      const [cx, sx, cy, sy, cz, sz] = [Math.cos(rx), Math.sin(rx), Math.cos(ry), Math.sin(ry), Math.cos(rz), Math.sin(rz)];
      const rot = [[cy * cz, -cy * sz, sy], [cx * sz + sx * sy * cz, cx * cz - sx * sy * sz, -sx * cy],
        [sx * sz - cx * sy * cz, sx * cz + cx * sy * sz, cx * cy]];
      const half = [0, 1, 2].map((i) => rot[i].reduce((s, m, j) => s + Math.abs(m) * f.size[j] / 2, 0));
      const path = parent.form!.shape === 'tube' ? parent.form!.path : undefined;
      let pc = pt.position;
      let ph = parent.form!.size.map((v, i) => v / 2 * pt.scale[i]);
      if (path?.length) {
        const lo = [0, 1, 2].map((i) => Math.min(...path.map((p) => p[i])));
        const hi = [0, 1, 2].map((i) => Math.max(...path.map((p) => p[i])));
        const r = parent.form!.size[0] / 2;
        pc = [0, 1, 2].map((i) => pt.position[i] + (lo[i] + hi[i]) / 2 * pt.scale[i]) as Vec3;
        ph = [0, 1, 2].map((i) => ((hi[i] - lo[i]) / 2 + r) * pt.scale[i]);
      }
      const gap = [0, 1, 2].map((i) => Math.abs(position[i] - pc[i]) - ph[i] - half[i] * result.scale[i]);
      if (gap.filter((g) => g > 1e-4).length === 1) {
        const i = gap.findIndex((g) => g > 1e-4);
        position[i] += Math.sign(pc[i] - position[i]) * gap[i];
      }
    }
    if (o.location && parent) {
      if (/front/.test(o.location)) position[2] = pt.position[2] + (parent.form!.size[2] / 2 + f.size[2] / 2) * pt.scale[2];
      if (/back/.test(o.location)) position[2] = pt.position[2] - (parent.form!.size[2] / 2 + f.size[2] / 2) * pt.scale[2];
    }
    if (!legacy) {
      if (o.attachOffset && parent) {
        const local = o.attachOffset.map((v, i) => v * pt.scale[i]) as Vec3;
        result.position = rotateY(local, pt.yaw).map((v, i) => v + pt.position[i]) as Vec3;
      }
      if (o.spatial?.origin) result.position = [...o.spatial.origin];
      // offset is a world-axis gesture delta. It must not be rotated twice.
      if (o.offset) result.position = result.position.map((v, i) => v + o.offset![i]) as Vec3;
      result.scale = result.scale.map((v) => v * (o.sizeScale ?? 1)) as Vec3;
      const relation = o.spatial?.relation;
      if (relation) {
        const target = objects.find((x) => x.id === relation.targetId && !seen.has(x.id));
        if (target) {
          const reference = resolve(target, seen);
          const a = transformedBounds(f, result, reference.yaw);
          const b = transformedBounds(target.form!, reference, reference.yaw);
          const delta = [0, 1, 2].map((i) => (b.min[i] + b.max[i] - a.min[i] - a.max[i]) / 2) as Vec3;
          const { kind, gap } = relation;
          if (kind === 'on') delta[1] = b.max[1] + gap - a.min[1];
          else if (kind === 'under') delta[1] = b.min[1] - gap - a.max[1];
          else if (kind !== 'inside') {
            const axis = kind === 'left' || kind === 'right' ? 0 : 2;
            const positive = kind === 'right' || kind === 'front';
            delta[axis] = positive ? b.max[axis] + gap - a.min[axis] : b.min[axis] - gap - a.max[axis];
            delta[1] = b.min[1] - a.min[1];
          }
          const shift = rotateY(delta, reference.yaw);
          result.position = result.position.map((v, i) => v + shift[i]) as Vec3;
        }
      }
    }
    transforms.set(o.id, result); return result;
  };
  for (const o of objects) resolve(o);
  return transforms;
}

export interface Bounds { min: Vec3; max: Vec3 }
/** Conservative world-space bounds of authored geometry, in meters.
 * Curved forms use their profile/path envelope; this is not a mesh collider. */
export function formBounds(w: WorldState, id: string, transforms = formTransforms(w)): Bounds | null {
  const o = w.objects.find((x) => x.id === id);
  const n = transforms.get(id);
  if (!o?.form || !n) return null;
  return transformedBounds(o.form, n);
}

export function transformedBounds(f: NonNullable<WorldObject['form']>, n: FormTransform, frameYaw = 0): Bounds {
  const lo = f.size.map((v) => -v / 2) as Vec3, hi = f.size.map((v) => v / 2) as Vec3;
  if (f.shape === 'lathe' && f.profile?.length) {
    const r = Math.max(...f.profile.map(([x]) => x));
    lo[0] = lo[2] = -r; hi[0] = hi[2] = r;
    lo[1] = Math.min(...f.profile.map(([, y]) => y)); hi[1] = Math.max(...f.profile.map(([, y]) => y));
  }
  if (f.shape === 'tube' && f.path?.length) for (let i = 0; i < 3; i++) {
    lo[i] = Math.min(...f.path.map((p) => p[i])) - f.size[0] / 2;
    hi[i] = Math.max(...f.path.map((p) => p[i])) + f.size[0] / 2;
  }
  if (f.shape === 'loft' && f.sections?.length) {
    lo[1] = Math.min(...f.sections.map((s) => s[0])); hi[1] = Math.max(...f.sections.map((s) => s[0]));
    lo[0] = Math.min(...f.sections.map((s) => (s[3] ?? 0) - s[1] / 2)); hi[0] = Math.max(...f.sections.map((s) => (s[3] ?? 0) + s[1] / 2));
    lo[2] = Math.min(...f.sections.map((s) => (s[4] ?? 0) - s[2] / 2)); hi[2] = Math.max(...f.sections.map((s) => (s[4] ?? 0) + s[2] / 2));
  }
  const [rx, ry, rz] = f.rotation ?? [0, 0, 0];
  const points = [lo[0], hi[0]].flatMap((x0) => [lo[1], hi[1]].flatMap((y0) => [lo[2], hi[2]].map((z0) => {
    // Three's default XYZ Euler applies Z, then Y, then X to a vector.
    let x = x0 * Math.cos(rz) - y0 * Math.sin(rz), y = x0 * Math.sin(rz) + y0 * Math.cos(rz), z = z0;
    [x, z] = [x * Math.cos(ry) + z * Math.sin(ry), -x * Math.sin(ry) + z * Math.cos(ry)];
    [y, z] = [y * Math.cos(rx) - z * Math.sin(rx), y * Math.sin(rx) + z * Math.cos(rx)];
    const world = rotateY([x * n.scale[0], y * n.scale[1], z * n.scale[2]], n.yaw).map((v, i) => v + n.position[i]) as Vec3;
    return rotateY(world, -frameYaw);
  })));
  return { min: [0, 1, 2].map((i) => Math.min(...points.map((p) => p[i]))) as Vec3,
    max: [0, 1, 2].map((i) => Math.max(...points.map((p) => p[i]))) as Vec3 };
}

/** Relationship graph validation is shared by planning and import. */
export function spatialProblems(w: WorldState): string[] {
  const problems: string[] = [];
  const byId = new Map(w.objects.map((o) => [o.id, o]));
  const visiting = new Set<string>(), done = new Set<string>();
  const visit = (o: WorldObject) => {
    if (visiting.has(o.id)) { problems.push(`Spatial cycle at ${o.name}.`); return; }
    if (done.has(o.id)) return;
    visiting.add(o.id);
    const relation = o.spatial?.relation;
    if (relation) {
      if (o.spatial?.origin || o.placedOn || o.parent) problems.push(`${o.name} has multiple position owners.`);
      if (!Number.isFinite(relation.gap) || relation.gap < 0) problems.push(`${o.name} has an invalid gap.`);
      if (!['on', 'inside', 'left', 'right', 'front', 'behind', 'under'].includes(relation.kind))
        problems.push(`${o.name} has an unknown relationship.`);
    }
    for (const id of [relation?.targetId, o.placedOn, o.parent]) if (id && id !== w.subjectId) {
      const parent = byId.get(id);
      if (parent) visit(parent); else if (relation?.targetId === id) problems.push(`${o.name} has a missing spatial reference.`);
    }
    visiting.delete(o.id); done.add(o.id);
  };
  for (const o of w.objects) {
    if (o.spatial && (o.spatial.version !== 1 || !['m', 'legacy-display'].includes(o.spatial.units)))
      problems.push(`${o.name} has an unsupported spatial schema.`);
    if (o.spatial?.origin && (o.spatial.origin.length !== 3 || !o.spatial.origin.every(Number.isFinite)))
      problems.push(`${o.name} has invalid coordinates.`);
    if (o.spatial?.units === 'm' && o.form
      && (o.form.size.length !== 3 || !o.form.size.every((v) => Number.isFinite(v) && v > 0)
        || o.form.position.length !== 3 || !o.form.position.every(Number.isFinite)))
      problems.push(`${o.name} has invalid metric geometry.`);
    visit(o);
  }
  if (problems.length) return problems;
  if (!w.objects.some((x) => x.spatial?.relation?.kind === 'inside')) return problems;
  const transforms = formTransforms(w);
  for (const o of w.objects.filter((x) => x.spatial?.relation?.kind === 'inside')) {
    const t = byId.get(o.spatial!.relation!.targetId);
    if (!o.form || !t?.form) { problems.push(`${o.name} needs dimensioned geometry for containment.`); continue; }
    const frame = transforms.get(t.id)!;
    const child = transformedBounds(o.form, transforms.get(o.id)!, frame.yaw);
    const parent = transformedBounds(t.form, frame, frame.yaw);
    if ([0, 1, 2].some((i) => child.min[i] < parent.min[i] - 1e-6 || child.max[i] > parent.max[i] + 1e-6))
      problems.push(`${o.name} does not fit inside ${t.name}'s bounds.`);
  }
  return problems;
}

/** The exact historical scale used by assemblyNodes (schema 1). */
export function legacyDisplayScale(w: WorldState): number {
  const objects = w.objects.filter((o) => o.form);
  if (!objects.length) return 1;
  if (objects.some((o) => o.name === 'table') && objects.some((o) => o.name === 'ball')
    && objects.some((o) => /^(ramp|peg)-\d+$/.test(o.name))) return 1;
  const rocket = objects.some((o) => o.name === 'stage-1') && objects.some((o) => o.name === 'engine-1');
  const transforms = formTransforms(w, true);
  const corners = objects.flatMap((o) => {
    const f = o.form!, n = transforms.get(o.id)!;
    const [rx, ry, rz] = f.rotation ?? [0, 0, 0];
    const points = f.shape === 'tube' && f.path?.length ? f.path
      : [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((c) => [a * f.size[0] / 2, b * f.size[1] / 2, c * f.size[2] / 2])));
    return points.map((p) => {
      let [x, y, z] = p;
      [y, z] = [y * Math.cos(rx) - z * Math.sin(rx), y * Math.sin(rx) + z * Math.cos(rx)];
      [x, z] = [x * Math.cos(ry) + z * Math.sin(ry), -x * Math.sin(ry) + z * Math.cos(ry)];
      [x, y] = [x * Math.cos(rz) - y * Math.sin(rz), x * Math.sin(rz) + y * Math.cos(rz)];
      return [n.position[0] + x * n.scale[0], n.position[1] + y * n.scale[1], n.position[2] + z * n.scale[2]];
    });
  });
  const extent = Math.max(...[0, 1, 2].map((i) => Math.max(...corners.map((p) => p[i])) - Math.min(...corners.map((p) => p[i]))), 0.01);
  const span = Math.max(...objects.map((o) => {
    const f = o.form!;
    const reach = f.shape === 'tube' && f.path?.length
      ? Math.max(...[0, 1, 2].map((i) => Math.max(...f.path!.map((p) => p[i])) - Math.min(...f.path!.map((p) => p[i]))), f.size[0])
      : Math.max(...f.size);
    return reach + 2 * Math.max(...f.position.map(Math.abs));
  }), 0.01);
  return 1.8 / (rocket ? extent : span);
}
