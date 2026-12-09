// ─────────────────────────────────────────────────────────────
// EXPORTS — every artifact is generated from state and carries
// its source revision + state hash (contract 2). An export for an
// older revision is filed under that revision in the manifest and
// never presented as current.
//
//   spec sheet  · parts list · dimensioned drawing · glTF · state JSON
// ─────────────────────────────────────────────────────────────

import type { WorldState } from '../core/types.ts';
import type { IdeaState } from '../idea/types.ts';
import { MATERIALS, SURFACES, BACKDROPS } from '../idea/types.ts';
import { TEMPLATES } from '../idea/templates.ts';
import { stateHash } from '../idea/apply.ts';
import { gltfFromWorld } from './gltf.ts';
import { three } from '../space/render.ts';
import { buildScene } from '../space/scene.ts';
import { worldTriangles, trisMask, type View } from '../accuracy/mask.ts';

export interface ExportSource { revision: number; stateHash: string; ideaId?: string }
export interface ExportFile { kind: string; name: string; mime: string; text: string }

const src = (idea: IdeaState, world?: WorldState): ExportSource => ({
  revision: idea.revision,
  stateHash: world?.idea?.stateHash ?? stateHash(idea),
  ideaId: idea.ideaId,
});

const fileName = (s: ExportSource, stem: string, ext: string) =>
  `${stem}-r${s.revision}-${s.stateHash}.${ext}`;

// ── spec sheet — markdown ────────────────────────────────────
export function specSheet(idea: IdeaState, world: WorldState): string {
  const s = src(idea, world);
  const t = TEMPLATES[idea.template];
  const L: string[] = [
    `# ${t.label} — spec sheet`, '',
    `revision ${s.revision} · state hash \`${s.stateHash}\` · exported ${new Date().toISOString()}`, '',
    '## parameters (mm)', '',
    '| parameter | value | bounds |', '|---|---:|---|',
    ...t.params.map((p) => `| ${p.id.replace(/_mm$/, '').replace(/_/g, ' ')} | ${idea.params[p.id] ?? p.initial} | ${p.min}–${p.max} |`),
    '', '## variants', '',
    ...t.variants.map((v) => `- **${v.id.replace(/_/g, ' ')}** — ${(idea.variants[v.id] ?? v.options[0]).replace(/_/g, ' ')}`),
    '', '## parts', '',
    '| part | role | material | finish | color |', '|---|---|---|---|---|',
    ...idea.parts.map((p) => `| ${p.id.replace(/_/g, ' ')} | ${p.role.replace(/_/g, ' ')} | ${MATERIALS[p.material].label} | ${p.finish} | ${p.color ?? '—'} |`),
    '', '## setting', '',
    `- surface — ${SURFACES[idea.setting.surface]?.prompt ?? idea.setting.surface}`,
    `- backdrop — ${BACKDROPS[idea.setting.backdrop]?.prompt ?? idea.setting.backdrop}`,
    `- lighting — ${idea.setting.lighting.replace(/_/g, ' ')}`,
    ...(idea.style?.length ? ['', '## design language', '', ...idea.style.map((w) => `- ${w}`)] : []),
    '', '---', `Generated from state — Someday Realize · ${s.ideaId ?? ''}`,
  ];
  return L.join('\n');
}

// ── parts list — CSV ─────────────────────────────────────────
export function partsCsv(idea: IdeaState, world: WorldState): string {
  const t = TEMPLATES[idea.template];
  const rows = ['part_id,role,material,finish,color,dims_mm,bounds_mm'];
  for (const p of idea.parts) {
    const node = world.objects.find((o) => o.id === `idea-${p.id}`);
    const dims = node?.form?.size?.map((v) => Math.round(v * 1000)).join('x') ?? '';
    const def = t.params.map((d) => `${d.min}-${d.max}`).join('/');
    rows.push([p.id, p.role, MATERIALS[p.material].label, p.finish, p.color ?? '', dims, def].join(','));
  }
  rows.push(`# revision,${src(idea, world).revision},state_hash,${src(idea, world).stateHash}`);
  return rows.join('\n');
}

// ── dimensioned drawing — SVG, three orthographic views ──────
/** silhouette → filled path (per-row spans at the mask resolution).
    Mask row 0 is the shape's bottom edge (v = minV); SVG y grows
    downward, so the row's top maps to maxV − (minV + (y+1)·sv). */
function maskPath(px: Uint8Array, res: number, frame: [number, number, number, number]): string {
  const [minU, maxU, minV, maxV] = frame;
  const su = (maxU - minU) / res, sv = (maxV - minV) / res;
  let d = '';
  for (let y = 0; y < res; y++) {
    let x = 0;
    while (x < res) {
      while (x < res && !px[y * res + x]) x++;
      if (x >= res) break;
      const x0 = x;
      while (x < res && px[y * res + x]) x++;
      const ux = (minU + x0 * su) * 1000;                       // m → mm
      const uy = (maxV - minV - (y + 1) * sv) * 1000;           // SVG y down
      d += `M${ux.toFixed(1)} ${uy.toFixed(1)}h${((x - x0) * su * 1000).toFixed(1)}v${(sv * 1000).toFixed(1)}h${((x0 - x) * su * 1000).toFixed(1)}z`;
    }
  }
  return d;
}

const dimLine = (x0: number, y0: number, x1: number, y1: number, label: string, lx: number, ly: number) =>
  `<g class="dim"><line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}"/>` +
  `<line x1="${x0 - 3}" y1="${y0 - 3}" x2="${x0 + 3}" y2="${y0 + 3}"/><line x1="${x1 - 3}" y1="${y1 - 3}" x2="${x1 + 3}" y2="${y1 + 3}"/>` +
  `<text x="${lx}" y="${ly}">${label}</text></g>`;

/** one view's silhouette path + its mm extent — the proof check's
    ghost is the frozen design laid over the maker's photo */
export async function silhouetteOf(world: WorldState, view: View = 'front'): Promise<{ d: string; wMm: number; hMm: number } | null> {
  const T = await three();
  const scene = buildScene(world);
  const tris = worldTriangles(T, scene.nodes.filter((n) => !n.inferred));
  if (!tris.length) return null;
  const res = 260;
  const m = trisMask(tris, view, res);
  return {
    d: maskPath(m.px, res, m.frame),
    wMm: (m.frame[1] - m.frame[0]) * 1000,
    hMm: (m.frame[3] - m.frame[2]) * 1000,
  };
}

/** the dimensioned drawing — orthographic silhouettes of the REAL
    compiled geometry (same makeMesh as the live view) with overall
    extents called out in mm. */
export async function drawingSvg(idea: IdeaState | null, world: WorldState): Promise<string> {
  const s: ExportSource = idea ? src(idea, world) : { revision: 0, stateHash: world.idea?.stateHash ?? '-' };
  const T = await three();
  const scene = buildScene(world);
  const tris = worldTriangles(T, scene.nodes.filter((n) => !n.inferred));
  const res = 220;
  const views: { key: View; title: string; u: string; v: string }[] = [
    { key: 'side', title: 'SIDE — x·y', u: 'x', v: 'y' },
    { key: 'front', title: 'FRONT — z·y', u: 'z', v: 'y' },
    { key: 'top', title: 'TOP — x·z', u: 'x', v: 'z' },
  ];
  // shared mm extent so the three views sit on one sheet
  let W = 0, H = 0;
  const masks = views.map(({ key }) => {
    const m = trisMask(tris, key, res);
    const w = (m.frame[1] - m.frame[0]) * 1000, h = (m.frame[3] - m.frame[2]) * 1000;
    W = Math.max(W, w); H = Math.max(H, h);
    return m;
  });
  const scale = Math.min(220 / Math.max(W, 1), 200 / Math.max(H, 1));  // px per mm
  const colW = 280, rowH = 260;
  const cells = masks.map((m, i) => {
    const v = views[i];
    const w = (m.frame[1] - m.frame[0]) * 1000, h = (m.frame[3] - m.frame[2]) * 1000;
    const ox = 20 + i * colW + (colW - 60 - w * scale) / 2, oy = 40 + (rowH - 70 - h * scale) / 2;
    const path = maskPath(m.px, res, m.frame);
    return `<g transform="translate(${ox},${oy}) scale(${scale.toFixed(5)})">` +
      `<path class="solid" d="${path}"/><path class="edge" d="${path}"/></g>` +
      `<text class="vh" x="${20 + i * colW}" y="28">${v.title}</text>` +
      dimLine(ox, oy + h * scale + 16, ox + w * scale, oy + h * scale + 16, `${Math.round(w)} mm`, ox + w * scale / 2 - 18, oy + h * scale + 30) +
      dimLine(ox - 12, oy, ox - 12, oy + h * scale, `${Math.round(h)} mm`, ox - 10, oy - 6);
  }).join('');
  const Wd = 20 + views.length * colW;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Wd}" height="${rowH + 90}" viewBox="0 0 ${Wd} ${rowH + 90}" font-family="ui-monospace,monospace">` +
    `<style>.solid{fill:#c8ccd2;fill-opacity:.18}.edge{fill:none;stroke:#d9dbdf;stroke-width:4}.dim line{stroke:#8a8d93;stroke-width:1}.dim text,.vh{fill:#8a8d93;font-size:11px}.vh{fill:#d9dbdf;font-size:12px;font-weight:600}.tb{fill:#8a8d93;font-size:10px}.tb b{fill:#d9dbdf;font-size:12px}</style>` +
    `<rect width="100%" height="100%" fill="#0b0b0d"/>` + cells +
    `<g class="tb"><text x="20" y="${rowH + 52}"><b>${idea ? TEMPLATES[idea.template].label : (world.subject ?? 'design')} — dimensioned drawing</b></text>` +
    `<text x="20" y="${rowH + 68}">revision ${s.revision} · hash ${s.stateHash} · all dimensions in mm · silhouettes of the compiled geometry</text>` +
    `<text x="20" y="${rowH + 82}">someday · exported ${new Date().toISOString().slice(0, 10)}</text></g></svg>`;
}

// ── state JSON — the revision itself ─────────────────────────
export function stateJson(idea: IdeaState, world: WorldState): string {
  const s = src(idea, world);
  return JSON.stringify({
    kind: 'imagine-realize-export', format: 1, exportedAt: new Date().toISOString(),
    source: s, idea,
  }, null, 2);
}

// ── the bundle — all five artifacts, stamped to one revision ──
export async function exportBundle(idea: IdeaState, world: WorldState): Promise<ExportFile[]> {
  const s = src(idea, world);
  return [
    { kind: 'spec', name: fileName(s, 'spec-sheet', 'md'), mime: 'text/markdown', text: specSheet(idea, world) },
    { kind: 'parts', name: fileName(s, 'parts-list', 'csv'), mime: 'text/csv', text: partsCsv(idea, world) },
    { kind: 'drawing', name: fileName(s, 'drawing', 'svg'), mime: 'image/svg+xml', text: await drawingSvg(idea, world) },
    { kind: 'gltf', name: fileName(s, 'model', 'gltf'), mime: 'model/gltf+json', text: await gltfFromWorld(world, s) },
    { kind: 'state', name: fileName(s, 'state', 'json'), mime: 'application/json', text: stateJson(idea, world) },
  ];
}

// ── manifest — exports are filed under the revision they were
//    made from; an older-revision artifact is never "current" ──
const KEY = 'someday.exports.v1';
interface ManifestEntry { stateHash: string; revision: number; kinds: string[]; at: string }

function readManifest(): Record<string, ManifestEntry[]> {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return o && typeof o === 'object' ? o : {};
  } catch { return {}; }
}

export function noteExport(ideaId: string, revision: number, hash: string, kinds: string[]) {
  try {
    const all = readManifest();
    const list = (all[ideaId] ?? []).filter((e) => e.stateHash !== hash);
    list.push({ stateHash: hash, revision, kinds, at: new Date().toISOString() });
    all[ideaId] = list.slice(-12);
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch { /* private mode */ }
}

export interface ExportHistory extends ManifestEntry { current: boolean }
export function exportsFor(ideaId: string, currentHash: string): ExportHistory[] {
  return (readManifest()[ideaId] ?? [])
    .map((e) => ({ ...e, current: e.stateHash === currentHash }))
    .sort((a, b) => b.revision - a.revision);
}
