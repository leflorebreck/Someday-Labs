// BENCHMARK REPORT — reads eval/benchmark.json (from benchmark.mts) and
// emits docs/accuracy/benchmark.md: per-prompt table, per-category
// averages, the 3 worst categories with dominant failure mode.
// Honesty: fit-to-input vs held-out is labeled; only held-out counts as
// accuracy; cells that were never measured print "—", never 0.
// Usage: npx tsx scripts/benchmark-report.mts

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

interface Cell { mean: number; spread: number }
interface Row {
  id: string; prompt: string; cat: string; rung: string;
  objects: number; subject: string | null;
  ground?: {
    dimsSource?: string | null; dimsFrom?: string | null;
    comps?: number; verification?: { key: string; passed: boolean; detail: string }[];
    buildStatus?: string | null; buildReason?: string | null;
    entity?: string | null; status?: string | null;
  } | null;
  iou: { fitToInput: number | null; heldOut: number | null };
  vlm: Record<string, Cell> | null;
  files: string[]; note: string;
}
const data = JSON.parse(readFileSync('eval/benchmark.json', 'utf8')) as { at: string; vlm: string; rows: Row[] };
const rows = data.rows;

const AXES = ['recognizability', 'proportions', 'features', 'materials', 'artifacts'] as const;
const f = (v: number | null | undefined) => v === null || v === undefined || Number.isNaN(v) ? '—' : v.toFixed(2);
const cell = (r: Row, axis: string) => {
  const c = r.vlm?.[axis];
  return c ? `${f(c.mean)}±${f(c.spread)}` : '—';
};

// per-prompt table
const dimsLabel = (r: Row) => {
  const g = r.ground;
  if (!g) return '—';
  if (g.dimsSource === 'parent' && g.dimsFrom) return `parent ← ${g.dimsFrom}`;
  return g.dimsSource ?? '—';
};
const verifyLabel = (r: Row) => {
  const vs = r.ground?.verification;
  if (!vs?.length) return '—';
  const pass = vs.filter((v) => v.passed).length;
  return `${pass}/${vs.length}`;
};

let md = `# Build benchmark — Phase 1 baseline

Generated ${data.at} · judge: ${data.vlm} · deterministic renders, 4 fixed views/prompt (front/side/top/¾)

**Scoring.** Silhouette IoU is fit-to-input where a single reference view exists (car photo, 747/Eiffel drawings) — labeled, **not** accuracy. No held-out reference views exist for any prompt, so the held-out accuracy column is honestly empty. VLM scores are 1–5 means over 3 samples per render across the 4 views (± = max spread within a view); they grade the build against the *prompt*, not a reference.

| # | prompt | category | rung | parts | dims | verify | fit-to-input IoU | held-out | recog | prop | feat | mat | art | note |
|---|--------|----------|------|-------|------|--------|------------------|----------|-------|------|------|-----|-----|------|
`;
rows.forEach((r, i) => {
  const note = r.rung === 'approximation'
    ? 'assemble unavailable or spec rejected — generic single-part fallback'
    : (r.note || '');
  md += `| ${i + 1} | ${r.prompt} | ${r.cat} | ${r.rung} | ${r.objects || '—'} | ${dimsLabel(r)} | ${verifyLabel(r)} | ${f(r.iou.fitToInput)} | ${f(r.iou.heldOut)} | ${AXES.map((a) => cell(r, a)).join(' | ')} | ${note.replace(/\|/g, '/')} |\n`;
});

// grounded-build provenance section — dims source, component graph size,
// verification detail, and the honest build outcome per named prompt
const grounded = rows.filter((r) => r.ground);
if (grounded.length) {
  md += `\n## Grounded builds — provenance and verification\n\n| prompt | entity | dims | parts (proposed) | build | verification |\n|---|---|---|---|---|---|\n`;
  for (const r of grounded) {
    const g = r.ground!;
    const ver = (g.verification ?? []).map((v) => `${v.key} ${v.passed ? '✓' : '✗'}`).join(', ') || '—';
    const build = g.buildStatus ? `${g.buildStatus}${g.buildReason ? ` — ${g.buildReason}` : ''}` : (g.status ?? '—');
    md += `| ${r.prompt} | ${g.entity ?? '—'} | ${dimsLabel(r)} | ${g.comps ?? '—'} | ${build.replace(/\|/g, '/')} | ${ver} |\n`;
  }
}

// per-category averages
const cats = [...new Set(rows.map((r) => r.cat))];
const avg = (rs: Row[], axis: (typeof AXES)[number]) => {
  const vs = rs.map((r) => r.vlm?.[axis]?.mean).filter((v): v is number => v !== undefined && Number.isFinite(v));
  return vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : NaN;
};
const overall = (rs: Row[]) => {
  const vs = rs.flatMap((r) => AXES.map((a) => r.vlm?.[a]?.mean)).filter((v): v is number => v !== undefined && Number.isFinite(v));
  return vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : NaN;
};

md += `\n## Per-category averages (VLM 1–5)\n\n| category | n | recog | prop | feat | mat | art | overall |\n|---|---|---|---|---|---|---|---|\n`;
const catRows = cats.map((c) => {
  const rs = rows.filter((r) => r.cat === c);
  return { c, rs, means: AXES.map((a) => avg(rs, a)), overall: overall(rs) };
});
for (const cr of catRows) md += `| ${cr.c} | ${cr.rs.length} | ${cr.means.map(f).join(' | ')} | ${f(cr.overall)} |\n`;

// 3 worst categories + dominant failure mode (lowest-scoring axis)
const worst = [...catRows].sort((a, b) => (Number.isNaN(a.overall) ? 1 : Number.isNaN(b.overall) ? -1 : a.overall - b.overall)).slice(0, 3);
md += `\n## Three worst categories\n\n`;
for (const w of worst) {
  const idx = w.means.indexOf(Math.min(...w.means.filter(Number.isFinite)));
  const axis = idx >= 0 ? AXES[idx] : undefined;
  md += `- **${w.c}** (overall ${f(w.overall)}) — dominant failure mode: **${axis ?? 'unmeasured'}** (${axis ? f(w.means[idx]) + '/5' : 'no scores'}).`;
  if (axis) {
    const lows = w.rs.filter((r) => (r.vlm?.[axis]?.mean ?? 5) <= 3).map((r) => r.id);
    md += ` Weakest builds: ${lows.join(', ') || '—'}.`;
  }
  md += '\n';
}

md += `\n## What this does not measure\n\n- **Held-out silhouette accuracy** — no second reference views exist; fit-to-input IoU is reported only for the 3 harness builds and is not accuracy.\n- **Unscored axes** print "—" (VLM returned null, e.g. materials on untextured engineering meshes, or a failed sample set — check the run log for reduced sample counts). This run exhausted the judge model's **daily** free-tier quota (500 req/day, shared with \`/api/imagine/assemble\`) partway through the named-entity prompts — rows 21–32 carry build/rung/render evidence but mostly unscored VLM cells; rerun \`--only\` when quota resets to backfill.\n- **Image-refinement quality** — the hybrid path is provider-gated; the live drift-gate check is reported separately (image models are free-tier limit-0 on the configured key).\n- **Fit-to-input vs accuracy** — the fit column describes how closely a build follows its own input view; it says nothing about correctness elsewhere.\n- **Stale-canvas renders** — a 0-object build leaves the previous world in place, so its four "renders" show prior state, not the requested entity. The parts column is the honest signal there.\n`;

mkdirSync('docs/accuracy', { recursive: true });
writeFileSync('docs/accuracy/benchmark.md', md);
console.log(`→ docs/accuracy/benchmark.md (${rows.length} prompts, ${catRows.length} categories)`);
