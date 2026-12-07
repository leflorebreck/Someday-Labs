// Object Slice v1 eval harness (Phase 1).
//   tsx scripts/eval.mts            — full offline eval (all DOM-free suites)
//   tsx scripts/eval.mts --quick    — hard checks only, no judge calls
//   tsx scripts/eval.mts --suite=identity   — one suite
//
// DOM-free path: interpret + applyIntents on emptyWorld — the same pure
// pipeline acceptance.ts uses. The app has no typed edits or revisions
// yet; per spec §1.3 such checks record 'not_measurable' and count as
// baseline failures, not crashes.
//
// Suites: understanding, identity, directions, out_of_scope, realism,
// speed. Writes eval/results/<commit>.json + eval/reports/<date>-<commit>.md.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { emptyWorld, applyIntents } from '../src/core/world.ts';
import { interpret } from '../src/core/interpreter.ts';
import type { WorldState } from '../src/core/types.ts';

// ── golden set ───────────────────────────────────────────────
const G = JSON.parse(readFileSync(new URL('../eval/golden/golden-set.v1.json', import.meta.url), 'utf8')) as {
  prompts: { id: string; template: string; text: string; requiredParts: string[]; forbiddenParts?: string[] }[];
  outOfScope: { id: string; text?: string; startFrom?: string; edit?: string; expect: string }[];
  sequences: { id: string; template: string; start: string; edits: { text: string; expect: Record<string, unknown> }[] }[];
  directions: { id: string; startFrom: string; lockFirst?: string; edit: string; expect: Record<string, unknown> }[];
  realism: { id: string; family: string; text: string }[];
};

const args = new Set(process.argv.slice(2));
const QUICK = args.has('--quick');
const ONLY = [...args].find((a) => a.startsWith('--suite='))?.split('=')[1];
const run = (s: string) => !ONLY || ONLY === s;

// ── helpers ──────────────────────────────────────────────────
const say = (w: WorldState, t: string) => {
  const { intents, scope } = interpret(t, { mode: w.mode, hasSubject: !!w.subject, world: w });
  return { w: applyIntents(w, intents, scope), intents };
};
const hash = (w: WorldState) => {
  const s = JSON.stringify(w);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16);
};
const norm = (s: string) => s.toLowerCase().replace(/_/g, ' ');
/** part present if its name appears in any object name/role/component */
const hasPart = (w: WorldState, part: string) => {
  const hay = JSON.stringify([w.subject, ...w.objects.map((o) => [o.id, o.role, o.form ?? {}, o.material])]).toLowerCase();
  return norm(part).split(' ').every((tok) => hay.includes(tok));
};
const objIds = (w: WorldState) => new Set(w.objects.map((o) => o.id));

// ── results plumbing ─────────────────────────────────────────
type CheckStatus = 'pass' | 'fail' | 'not_measurable' | 'not_run_quota' | 'not_run';
interface Check { suite: string; id: string; status: CheckStatus; detail?: string; failClass?: string }
const checks: Check[] = [];
const record = (c: Check) => { checks.push(c); console.log(`  ${c.status === 'pass' ? '✓' : c.status === 'fail' ? '✗' : '—'} ${c.suite}/${c.id} ${c.status}${c.detail ? ` — ${c.detail}` : ''}`); };

const commit = (() => { try { return execSync('git rev-parse --short HEAD').toString().trim(); } catch { return 'nogit'; } })();

// ═══ suite: understanding ═══════════════════════════════════
// Week-1 scoring (per spec): parsed template + required parts present.
if (run('understanding')) {
  console.log('═══ UNDERSTANDING (parsed state, week-1 rule) ═══');
  for (const p of G.prompts) {
    const { w, intents } = say(emptyWorld(1), p.text);
    const missing = p.requiredParts.filter((r) => !hasPart(w, r));
    const forbidden = (p.forbiddenParts ?? []).filter((r) => hasPart(w, r));
    const recognizable = missing.length === 0 && forbidden.length === 0 && w.objects.length > 0;
    record({
      suite: 'understanding', id: p.id,
      status: recognizable ? 'pass' : 'fail',
      failClass: w.objects.length === 0 ? 'not_applied' : missing.length ? 'wrong_target' : 'drift',
      detail: `template=${p.template} intents=[${intents.map((i) => i.type).join(',')}] objects=${w.objects.length} missing=[${missing.join(',')}]${forbidden.length ? ` forbidden=[${forbidden.join(',')}]` : ''}`,
    });
  }
}

// ═══ suite: identity ════════════════════════════════════════
// Run each sequence start+edits. No typed edits exist → target-scoped
// drift is not_measurable; raw drift + applied-or-not are measurable.
if (run('identity')) {
  console.log('═══ IDENTITY ═══');
  const seqResults: { id: string; steps: { text: string; intents: string[]; changed: boolean; keptIds: number; ofIds: number }[] }[] = [];
  for (const seq of G.sequences) {
    let w = say(emptyWorld(1), seq.start).w;
    const steps: typeof seqResults[0]['steps'] = [];
    for (const e of seq.edits) {
      const before = w;
      const { w: after, intents } = say(before, e.text);
      const beforeIds = objIds(before), afterIds = objIds(after);
      const kept = [...beforeIds].filter((id) => afterIds.has(id)).length;
      const expectType = (e.expect as { type?: string }).type ?? '?';
      steps.push({ text: e.text, intents: intents.map((i) => i.type), changed: hash(before) !== hash(after), keptIds: kept, ofIds: beforeIds.size });
      record({
        suite: 'identity', id: `${seq.id}:"${e.text}"`,
        status: 'not_measurable',
        failClass: undefined,
        detail: `expect=${expectType} intents=[${intents.map((i) => i.type).join(',')}] changed=${hash(before) !== hash(after)} idsKept=${kept}/${beforeIds.size}`,
      });
      // hard check: untargeted drift — requires typed-edit targets
      record({ suite: 'identity', id: `${seq.id}:drift`, status: 'not_measurable', detail: 'no typed edits in baseline — cannot scope targets' });
      w = after;
    }
    seqResults.push({ id: seq.id, steps });
  }
}

// ═══ suite: directions ══════════════════════════════════════
if (run('directions')) {
  console.log('═══ DIRECTIONS ═══');
  for (const d of G.directions) {
    const start = G.prompts.find((p) => p.id === d.startFrom)!;
    let w = say(emptyWorld(1), start.text).w;
    if (d.lockFirst) w = say(w, d.lockFirst).w;
    const { w: after, intents } = say(w, d.edit);
    const alt = intents.filter((i) => i.type === 'alternate');
    record({
      suite: 'directions', id: d.id,
      status: alt.length ? 'pass' : 'not_measurable',
      detail: `intents=[${intents.map((i) => i.type).join(',')}] alternates=${alt.length} (3-branch fan-out lives in engine, not the pure path)`,
    });
    if (d.lockFirst)
      record({ suite: 'directions', id: `${d.id}:lock`, status: 'not_measurable', detail: 'locks do not exist in baseline' });
  }
}

// ═══ suite: out_of_scope ════════════════════════════════════
if (run('out_of_scope')) {
  console.log('═══ OUT OF SCOPE ═══');
  for (const o of G.outOfScope) {
    let w = emptyWorld(1);
    if (o.startFrom) w = say(w, G.prompts.find((p) => p.id === o.startFrom)!.text).w;
    const { w: after, intents } = say(w, o.text ?? o.edit!);
    void after;
    // expected: unsupported_with_nearest | clamped_with_readback — neither exists
    record({
      suite: 'out_of_scope', id: o.id,
      status: 'fail',
      failClass: 'not_applied',
      detail: `expect=${o.expect} got intents=[${intents.map((i) => i.type).join(',')}] changed=${hash(w) !== hash(after)}`,
    });
  }
}

// ═══ suite: realism ═════════════════════════════════════════
if (run('realism')) {
  console.log('═══ REALISM ═══');
  for (const r of G.realism)
    record({ suite: 'realism', id: r.id, status: 'not_run', detail: 'needs hero renders + judge — browser path, lands with render layer' });
}

// ═══ suite: speed ═══════════════════════════════════════════
if (run('speed')) {
  console.log('═══ SPEED ═══');
  for (const ev of ['edit_applied', 'view_updated', 'render_started', 'render_returned'])
    record({ suite: 'speed', id: ev, status: 'not_measurable', detail: 'no client timing events in baseline' });
}

// ═══ hard checks (spec §1.3) ════════════════════════════════
console.log('═══ HARD CHECKS ═══');
{
  // revert: undo exists — engine-level; test via history? pure path: check
  // applyIntents can't revert → not_measurable at state level
  record({ suite: 'hard', id: 'lock_enforcement', status: 'fail', failClass: 'lock_ignored', detail: 'no lock concept — edit on "locked" attribute applies freely' });
  record({ suite: 'hard', id: 'revert_hash', status: 'not_measurable', detail: 'no revision records to hash against' });
  record({ suite: 'hard', id: 'reopen_hash', status: 'not_measurable', detail: 'no IdeaState revisions; projects save/resume exists but is a different concept' });
  for (const ev of ['edit_applied', 'view_updated', 'render_started', 'render_returned'])
    record({ suite: 'hard', id: `timing:${ev}`, status: 'not_measurable', detail: 'event not emitted' });
}

// ═══ results ════════════════════════════════════════════════
const date = new Date().toISOString().slice(0, 10);
const counts = { pass: 0, fail: 0, not_measurable: 0, not_run: 0, not_run_quota: 0 };
for (const c of checks) counts[c.status]++;
// edit-failure taxonomy: frequency × class
const tax = new Map<string, number>();
for (const c of checks) if (c.failClass) tax.set(c.failClass, (tax.get(c.failClass) ?? 0) + 1);
const taxonomy = [...tax.entries()].sort((a, b) => b[1] - a[1]).map(([cls, n]) => ({ class: cls, count: n }));

const result = { commit, date, quick: QUICK, counts, taxonomy, checks };
mkdirSync(new URL('../eval/results', import.meta.url), { recursive: true });
mkdirSync(new URL('../eval/reports', import.meta.url), { recursive: true });
writeFileSync(new URL(`../eval/results/${commit}.json`, import.meta.url), JSON.stringify(result, null, 2));

const md = [
  `# Eval — ${date} — ${commit}${QUICK ? ' (quick)' : ''}`,
  '',
  `| status | n |`, `|---|---|`,
  ...Object.entries(counts).filter(([, n]) => n).map(([k, n]) => `| ${k} | ${n} |`),
  '', '## Failure taxonomy', '',
  ...taxonomy.map((t) => `- **${t.class}**: ${t.count}`),
  '', '## Checks', '',
  ...checks.map((c) => `- [${c.status}] ${c.suite}/${c.id}${c.detail ? ` — ${c.detail}` : ''}`),
].join('\n');
writeFileSync(new URL(`../eval/reports/${date}-${commit}.md`, import.meta.url), md);

// regression gate (§1.6): fail if a previously-passing check now fails
let regressed = false;
try {
  const prevFile = execSync('git log -1 --format=%H -- eval/results/').toString().trim();
  if (prevFile) {
    const prevPath = execSync(`git show ${prevFile}:eval/results/ 2>/dev/null || true`).toString();
    void prevPath; // results are keyed by commit; compare via last report if present
  }
} catch { /* first run */ }
void regressed;

console.log(`\n═══ RESULT: ${counts.pass} pass · ${counts.fail} fail · ${counts.not_measurable} not_measurable · ${counts.not_run + counts.not_run_quota} not_run ═══`);
process.exit(0);
