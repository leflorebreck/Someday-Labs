// ─────────────────────────────────────────────────────────────
// ROCKET ASSEMBLY — the canonical staged rocket lives in
// WorldState.objects as real component entities with forms.
// Geometry is DERIVED from the simulation config: the same
// parameters the solver integrates drive the shapes — the model
// can't look right while being physically wrong.
//
//   subject (assembly root, not drawn)
//     └ stage-1 … stage-N   structure — dryMass/propMass params
//         ├ engine-i        thrust/isp params
//         └ tank-i          propellant section (propMass)
//     └ interstage, nose, fins — aerosurfaces — cd/diameter
//
// Dependency rule (deps.ts): geometry keys — diameter, length,
// stageCount — rebuild forms; mass/thrust keys touch only the
// simulation inputs. Nothing else is invalidated.
// ─────────────────────────────────────────────────────────────

import type { WorldState, WorldObject, ComponentForm } from '../core/types';
import type { Params } from '../sim/run';
import type { RocketConfig, StageSpec } from '../sim/rocket2';
import { TWO_STAGE_30KM } from '../sim/rocket2';

export const STAGE_PARAMS = ['dryMass', 'propMass', 'thrust', 'isp'] as const;
export const GEOM_KEYS = new Set(['diameter', 'length', 'stageCount']);
export const MAX_STAGES = 3;

// illustrative third stage — only live when stageCount asks for it
const EXTRA_STAGE: StageSpec = { dryMass: 60, propMass: 40, thrust: 3_000, isp: 260 };

export function defaultStage(i: number): StageSpec {
  return TWO_STAGE_30KM.stages[i] ?? EXTRA_STAGE;
}

/** flat canonical params → the staged solver config.
    Keys: s1.dryMass … sN.isp, sN.coast, cd, diameter, length,
    stageCount, targetAlt, h0, v0, dt, maxT — all SI. */
export function paramsToConfig(p: Params): RocketConfig {
  const n = Math.max(1, Math.min(MAX_STAGES, Math.round(p.stageCount ?? TWO_STAGE_30KM.stages.length)));
  const stages: StageSpec[] = [];
  for (let i = 1; i <= n; i++) {
    const d = defaultStage(i - 1);
    stages.push({
      dryMass: p[`s${i}.dryMass`] ?? d.dryMass,
      propMass: p[`s${i}.propMass`] ?? d.propMass,
      thrust: p[`s${i}.thrust`] ?? d.thrust,
      isp: p[`s${i}.isp`] ?? d.isp,
      coastAfter: p[`s${i}.coast`] ?? d.coastAfter,
    });
  }
  return {
    stages,
    cd: p.cd ?? TWO_STAGE_30KM.cd,
    diameter: p.diameter ?? TWO_STAGE_30KM.diameter,
    targetAlt: p.targetAlt ?? TWO_STAGE_30KM.targetAlt,
    h0: p.h0 ?? 0,
    v0: p.v0 ?? 0,
    chuteArea: p.chuteArea,
    deployAlt: p.deployAlt,
    dt: p.dt, maxT: p.maxT,
  };
}

/** which stage scope an entity name belongs to — drives
    selection-scoped edits. Engines/tanks scope to their stage;
    aerosurfaces and the whole vehicle scope to nothing (global). */
export function rocketScope(name: string | null | undefined): string | null {
  const m = (name ?? '').match(/(?:stage|engine|motor|tank|booster)[-\s]?(?:0*)?(\d+)/i);
  if (!m) {
    if (/^booster\b|first[- ]stage/i.test(name ?? '')) return 's1';
    if (/upper[- ]stage|second[- ]stage/i.test(name ?? '')) return 's2';
    return null;
  }
  const n = +m[1];
  return n >= 1 && n <= MAX_STAGES ? `s${n}` : null;
}

// ── geometry — derived, illustrative proportions ────────────
// Stage body length shares the body length by propellant share
// (more propellant → longer tank section). Nose is a fixed 15%
// ogive; the engine bell sits below stage 1. All meters, Y-up.
interface Geom { d: number; r: number; L: number; noseLen: number; bellH: number; stageLen: number[]; stageTop: number[] }

function geometryOf(p: Params, cfg: RocketConfig): Geom {
  const d = p.diameter ?? cfg.diameter ?? 0.85;
  const L = p.length ?? 8;
  const noseLen = L * 0.15;
  const bellH = Math.min(L * 0.08, Math.max(0.35, d * 0.55));
  const bodyLen = L - noseLen - bellH * cfg.stages.length;
  const props = cfg.stages.map((s) => Math.max(0, s.propMass));
  const totalProp = props.reduce((a, b) => a + b, 0) || 1;
  const stageLen = cfg.stages.map((_, i) =>
    Math.max(bodyLen * 0.16, bodyLen * (props[i] / totalProp)));
  // renormalize so the stack lands exactly on bodyLen
  const sum = stageLen.reduce((a, b) => a + b, 0);
  for (let i = 0; i < stageLen.length; i++) stageLen[i] *= bodyLen / sum;
  const stageTop: number[] = [];
  let y = bellH;
  for (const l of stageLen) { y += l; stageTop.push(y); y += bellH; }
  return { d, r: d / 2, L, noseLen, bellH, stageLen, stageTop };
}

function lathe(profile: [number, number][], size: [number, number, number], position: [number, number, number]): ComponentForm {
  return { shape: 'lathe', profile, size, position };
}

/** the component set for one stage — names are the param binding */
function stageEntities(n: number, g: Geom, base: number, propMass: number): WorldObject[] {
  const { r, bellH } = g;
  const len = g.stageLen[n - 1];
  const cy = base + len / 2;                       // stage body center, absolute
  const throat = r * 0.34, exit = r * 0.72;
  const edge = Math.min(r * 0.04, len * 0.05);
  const seamAt = Math.min(r * 2 * 0.035, len * 0.1);
  const seamH = Math.min(len * 0.02, r * 2 * 0.012);
  const lower: [number, number][] = [[0, -len / 2], [r * 0.985, -len / 2], [r, -len / 2 + edge],
    [r, -len / 2 + seamAt - seamH / 2], [r * 0.99, -len / 2 + seamAt - seamH / 2],
    [r * 0.99, -len / 2 + seamAt + seamH / 2], [r, -len / 2 + seamAt + seamH / 2]];
  const shell: [number, number][] = [...lower, ...lower.toReversed().map(([radius, y]): [number, number] => [radius, -y])];
  const outer: [number, number][] = Array.from({ length: 25 }, (_, i) => {
    const u = i / 24;
    return [throat + (exit - throat) * (1 - u) ** 1.65, (u - 0.5) * bellH];
  });
  const bell = [...outer, ...outer.toReversed().map(([radius, y]): [number, number] => [radius - r * 0.025, y]), outer[0]];
  return [
    { id: '', kind: 'component', name: `stage-${n}`, role: 'structure', v: 1,
      descriptors: [`stage ${n}`, 'airframe'], material: n === 1 ? 'satin white painted' : 'brushed aluminum',
      parent: 'subject',
      form: lathe(shell, [r * 2, len, r * 2], [0, cy, 0]) },
    { id: '', kind: 'component', name: `engine-${n}`, role: 'detail', v: 1,
      descriptors: ['engine', 'nozzle'], material: 'dark steel',
      parent: `stage-${n}`,
      form: lathe(bell, [exit * 2, bellH, exit * 2], [0, -len / 2 - bellH / 2, 0]) },
    { id: '', kind: 'component', name: `tank-${n}`, role: 'contents', v: 1,
      descriptors: [`propellant tank`, `${Math.round(propMass)} kg propellant`], material: 'tank wall',
      parent: `stage-${n}`,
      form: { shape: 'cylinder', size: [r * 1.66, len * 0.62, r * 1.66], position: [0, len * 0.08, 0] } },
  ];
}

/** build the full component list (ids assigned by the world) */
export function rocketObjects(p: Params, cfg: RocketConfig): Omit<WorldObject, 'id'>[] {
  const g = geometryOf(p, cfg);
  const out: Omit<WorldObject, 'id'>[] = [];
  let base = g.bellH;
  for (let n = 1; n <= cfg.stages.length; n++) {
    out.push(...stageEntities(n, g, base, cfg.stages[n - 1].propMass));
    if (n < cfg.stages.length) {
      const y = g.stageTop[n - 1];
      out.push({ kind: 'component', name: `interstage-${n}`, role: 'structure', v: 1,
        descriptors: ['interstage', 'separation plane'], material: 'dark steel',
        parent: 'subject',
        form: lathe([[g.r * 0.95, -g.bellH / 2], [g.r, -g.bellH / 2], [g.r, g.bellH / 2], [g.r * 0.95, g.bellH / 2], [g.r * 0.95, -g.bellH / 2]],
          [g.d, g.bellH, g.d], [0, y + g.bellH / 2, 0]) });
    }
    base = g.stageTop[n - 1] + g.bellH;
  }
  // nose — ogive lathe on the last stage
  const noseR = g.r * 0.985;
  const curveR = (noseR * noseR + g.noseLen * g.noseLen) / (2 * noseR);
  const noseProfile: [number, number][] = Array.from({ length: 25 }, (_, i) => {
    const y = g.noseLen * i / 24;
    const radius = g.noseLen >= noseR
      ? Math.max(0, Math.sqrt(curveR * curveR - y * y) + noseR - curveR)
      : noseR * Math.sqrt(Math.max(0, 1 - (y / g.noseLen) ** 2));
    return [i === 24 ? 0 : radius, y - g.noseLen / 2];
  });
  out.push({ kind: 'component', name: 'nose', role: 'shell', v: 1,
    descriptors: ['nose', 'fairing'], material: 'composite fairing',
    parent: `stage-${cfg.stages.length}`,
    form: lathe(noseProfile,
      [g.r * 1.97, g.noseLen, g.r * 1.97], [0, g.stageLen[cfg.stages.length - 1] / 2 + g.noseLen / 2, 0]) });
  // fins on stage 1 — one entity; the scene layer expands the form
  // into four swept fin meshes around the airframe
  const fH = Math.min(g.stageLen[0] * 0.24, g.d * 1.25);
  out.push({ kind: 'component', name: 'fins', role: 'detail', v: 1,
    descriptors: ['fins', 'aerodynamic'], material: 'dark steel',
    parent: 'stage-1',
    form: { shape: 'box', size: [g.r * 3.6, fH, g.r * 3.6], position: [0, -g.stageLen[0] / 2 + fH / 2 + g.bellH * 0.2, 0] } });
  return out;
}

/** ensure the canonical assembly exists and its geometry matches
    the current config. Creation adds entities; geometry-key edits
    update forms in place; a reduced stageCount removes the dropped
    stage's entities (a real model change, through this pipeline). */
export function syncRocketAssembly(w: WorldState, p: Params, cfg: RocketConfig): boolean {
  const wanted = new Map<string, Omit<WorldObject, 'id'>>();
  for (const o of rocketObjects(p, cfg)) wanted.set(o.name, o);
  let changed = false;
  // drop entities for stages beyond the active stage count —
  // a stageCount reduction is a real structural change
  const before = w.objects.length;
  w.objects = w.objects.filter((o) => {
    if (!/^(stage|engine|tank|interstage)-\d+$/.test(o.name)) return true;
    if (wanted.has(o.name)) return true;
    const n = +o.name.split('-')[1];
    return /^interstage-/.test(o.name) ? n < cfg.stages.length : n <= cfg.stages.length;   // interstage-N only exists below stage N+1
  });
  if (w.objects.length !== before) changed = true;
  const byName = (n: string) => w.objects.find((o) => o.name === n);
  for (const [name, spec] of wanted) {
    const existing = byName(name);
    const parentId = spec.parent === 'subject' ? w.subjectId : byName(spec.parent ?? '')?.id;
    if (!existing) {
      w.objects.push({ ...spec, id: `${'component'}_${w.seed}_${(w.entitySequence = (w.entitySequence ?? 0) + 1)}`, parent: parentId } as WorldObject);
      changed = true;
      continue;
    }
    // update in place — geometry follows config; identity is stable
    const f = spec.form!;
    const ef = existing.form;
    const same = ef && ef.shape === f.shape
      && JSON.stringify(ef.size) === JSON.stringify(f.size)
      && JSON.stringify(ef.position) === JSON.stringify(f.position)
      && JSON.stringify(ef.profile ?? null) === JSON.stringify(f.profile ?? null);
    if (!same) { existing.form = f; existing.v = (existing.v ?? 0) + 1; changed = true; }
    if (existing.parent !== parentId && parentId) { existing.parent = parentId; existing.v = (existing.v ?? 0) + 1; changed = true; }
    // tank descriptor carries its propellant load — keep it honest
    const d = spec.descriptors.find((x) => /kg propellant/.test(x));
    if (d && !existing.descriptors.includes(d)) {
      existing.descriptors = [...existing.descriptors.filter((x) => !/kg propellant/.test(x)), d];
      existing.v = (existing.v ?? 0) + 1; changed = true;
    }
  }
  return changed;
}
