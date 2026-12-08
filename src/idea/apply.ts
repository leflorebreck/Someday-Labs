// IDEA APPLY — deterministic validation + application of typed edits.
// Contract 1: an edit is validated against the template before it
// applies; invalid → rejected with a reason, never half-applied.
// Every applied edit appends an immutable RevisionRecord.

import type { Edit, EditOutcome, IdeaState, MaterialId, RevisionRecord } from './types.ts';
import type { OperationKind } from '../core/operations.ts';
import { MATERIALS, SURFACES, BACKDROPS, LIGHTING } from './types.ts';
import { TEMPLATES, lockedByParent } from './templates.ts';
import { interpretEdit, INTERPRETER_VERSION, aliasClause, creationEdits, clauseKnown } from './interpret.ts';
import { referencesOf } from '../core/references.ts';

const STEP = { bit: 0.05, default: 0.10, much: 0.25, max: 10 } as const;

/** canonical JSON (sorted keys) so equal states hash equal */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object')
    return `{${Object.keys(v).filter((k) => (v as Record<string, unknown>)[k] !== undefined).sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(v);
}
/** content hash — excludes revision bookkeeping so revert is hash-exact */
export function stateHash(s: IdeaState): string {
  const { revision: _r, parentRevision: _p, ...content } = s;
  const str = canonical(content);
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const clone = (s: IdeaState): IdeaState => JSON.parse(JSON.stringify(s));
const isLocked = (s: IdeaState, target: string) => s.locks.some((l) => l.target === target);

/** validate + apply ONE edit. Pure: returns a new state or a rejection. */
export function applyEdit(s: IdeaState, e: Edit): { state?: IdeaState; outcome: EditOutcome } {
  const t = TEMPLATES[s.template];
  const reject = (why: string): { outcome: EditOutcome } => ({ outcome: { ok: false, readback: `Not changed — ${why}`, confidence: 1, rejected: why, edit: e } });
  const n = clone(s);
  switch (e.type) {
    case 'scale_param': {
      const def = t.params.find((p) => p.id === e.param);
      if (!def) return reject(`${e.param} is not a ${t.label} parameter`);
      if (isLocked(s, `param:${e.param}`)) return reject(`${e.param.replace('_mm', '')} is locked`);
      const step = STEP[e.amount];
      const raw = s.params[e.param] * (e.dir === 'up' ? 1 + step : Math.max(0.01, 1 - step));
      const v = Math.round(Math.min(def.max, Math.max(def.min, raw)));
      const clamped = v !== Math.round(raw);
      if (v === s.params[e.param]) return reject(`${e.param.replace('_mm', '')} is already at its ${e.dir === 'up' ? 'maximum' : 'minimum'} (${v} mm)`);
      n.params[e.param] = v;
      const word = { width_mm: e.dir === 'up' ? 'Wider' : 'Narrower', height_mm: e.dir === 'up' ? 'Taller' : 'Shorter', depth_mm: e.dir === 'up' ? 'Deeper' : 'Shallower' }[e.param] ?? e.param;
      const pct = Math.round(Math.abs(v - s.params[e.param]) / s.params[e.param] * 100);
      return { state: n, outcome: { ok: true, edit: e, confidence: 0.9, clamped,
        readback: `${word} by ${pct}%, now ${v} mm${clamped ? ` (clamped to the ${t.label}'s ${e.dir === 'up' ? 'max' : 'min'})` : ''}` } };
    }
    case 'set_param': {
      const def = t.params.find((p) => p.id === e.param);
      if (!def) return reject(`${e.param} is not a ${t.label} parameter`);
      if (isLocked(s, `param:${e.param}`)) return reject(`${e.param.replace('_mm', '')} is locked`);
      const v = Math.round(Math.min(def.max, Math.max(def.min, e.value)));
      const clamped = v !== Math.round(e.value);
      if (v === s.params[e.param]) return reject(`${e.param.replace(/_mm$/, '').replace(/_/g, ' ')} is already ${v} mm`);
      n.params[e.param] = v;
      const name = e.param.replace(/_mm$/, '').replace(/_/g, ' ');
      return { state: n, outcome: { ok: true, edit: e, confidence: 0.95, clamped,
        readback: `${name[0].toUpperCase()}${name.slice(1)} ${s.params[e.param]} → ${v} mm${clamped ? ` (clamped to the ${t.label}'s ${e.value > v ? 'max' : 'min'})` : ''}` } };
    }
    case 'set_material': {
      const id = e.target.replace(/^(part|group):/, '');
      const ids = t.groups[id] ?? [id];
      for (const pid of ids) {
        if (!n.parts.find((p) => p.id === pid)) return reject(`no part "${pid}" on a ${t.label}`);
        if (lockedByParent(s, t, pid)) return reject(`${pid.replace(/_/g, ' ')} is locked`);
        if (e.color && isLocked(s, `part:${pid}.color`)) return reject(`${pid.replace(/_/g, ' ')} color is locked`);
        if (e.material && !MATERIALS[e.material]) return reject(`${e.material} is not in the material library`);
      }
      for (const pid of ids) {
        const p = n.parts.find((x) => x.id === pid)!;
        if (e.material) { p.material = e.material; p.finish = e.finish ?? MATERIALS[e.material].finish; }
        if (e.finish) p.finish = e.finish;
        if (e.color) p.color = e.color;
      }
      const label = e.material ? MATERIALS[e.material].label : '';
      const what = [e.color, e.finish && !label.startsWith(e.finish) ? e.finish : '', label].filter(Boolean).join(' ');
      return { state: n, outcome: { ok: true, edit: e, confidence: 0.9, readback: `${what[0]?.toUpperCase()}${what.slice(1)} ${id.replace(/_/g, ' ')}` } };
    }
    case 'set_setting': {
      const lib = { surface: SURFACES, backdrop: BACKDROPS, lighting: LIGHTING }[e.field];
      if (!(e.value in lib)) return reject(`${e.value} is not in the ${e.field} library`);
      (n.setting as Record<string, string>)[e.field] = e.value;
      return { state: n, outcome: { ok: true, edit: e, confidence: 0.9, readback: `${e.field[0].toUpperCase()}${e.field.slice(1)}: ${e.value.replace(/_/g, ' ')}` } };
    }
    case 'set_camera':
      if (isLocked(s, 'camera')) return reject('camera is locked');
      n.camera = e.preset;
      return { state: n, outcome: { ok: true, edit: e, confidence: 0.95, readback: `${e.preset.replace('_', '-')} view` } };
    case 'swap_part': {
      const v = t.variants.find((x) => x.id === e.variant);
      if (!v) return reject(`a ${t.label} has no "${e.variant}" variant`);
      if (!v.options.includes(e.value)) return reject(`"${e.value}" is not a ${e.variant} option (${v.options.join(', ')})`);
      if (isLocked(s, `variant:${e.variant}`)) return reject(`${e.variant} is locked`);
      n.variants[e.variant] = e.value;
      const linked = v.linked?.find((l) => l.option === e.value);
      let extra = '';
      if (linked && !isLocked(s, `param:${linked.param}`)) {
        const def = t.params.find((p) => p.id === linked.param)!;
        const to = Math.min(def.max, Math.max(def.min, Math.max(n.params[linked.param], linked.to)));
        if (to !== n.params[linked.param]) { extra = `; ${linked.param.replace('_mm', '')} ${n.params[linked.param]} → ${to} mm to fit`; n.params[linked.param] = to; }
      }
      return { state: n, outcome: { ok: true, edit: e, confidence: 0.85, readback: `${e.variant.replace(/_/g, ' ')}: ${e.value.replace(/_/g, ' ')}${extra}` } };
    }
    case 'lock':
      if (isLocked(s, e.target)) return reject(`${e.target} is already locked`);
      n.locks.push({ target: e.target, setBy: 'author' });
      return { state: n, outcome: { ok: true, edit: e, confidence: 0.9, readback: `Locked ${e.target.replace(/^part:/, '').replace(/[._]/g, ' ')}` } };
    case 'unlock': {
      const l = s.locks.find((x) => x.target === e.target);
      if (!l) return reject(`${e.target} is not locked`);
      if (l.setBy === 'owner') return reject(`${e.target} was locked by the owner`);
      n.locks = n.locks.filter((x) => x.target !== e.target);
      return { state: n, outcome: { ok: true, edit: e, confidence: 0.9, readback: `Unlocked ${e.target.replace(/^part:/, '')}` } };
    }
    case 'set_style': {
      const word = e.word.trim();
      if (!word) return reject('no style word given');
      const cur = n.style ?? [];
      if (e.on === cur.includes(word))
        return reject(`design language ${e.on ? 'already has' : 'does not have'} "${word}"`);
      n.style = e.on ? [...cur, word] : cur.filter((w) => w !== word);
      return { state: n, outcome: { ok: true, edit: e, confidence: 0.85,
        readback: `design language ${e.on ? '+' : '−'}${word}` } };
    }
    default:
      return reject(`${e.type} is handled by the idea store`);
  }
}

// ── store: branches, revisions, revert, fork, persistence ────
export interface IdeaDoc {
  ideaId: string;
  head: Record<string, number>;          // branchId → head revision
  current: string;                       // active branchId
  revisions: RevisionRecord[];           // immutable, append-only
}

const now = () => new Date().toISOString();

/** creation hints — things the prompt carries that aren't clause
    attributes: a referenced idea's hero material ("like my kettle")
    seeds the hero part only when the prompt didn't state a material. */
export interface SeedHints { inspiredMaterial?: MaterialId }

/** the creation prompt's attributes ("glossy red", "no hopper",
    "four slots", "a cream body, chrome accents") seed revision 1 —
    the person's words are in state from the first revision. Clauses
    split on , ; "and" "with" "that" so each part can take its own
    material. Reference clauses ("no chrome", "inspired by X") are
    understood, never reported unsupported — avoids land as material
    substitutions inside interpretEdit. Rejections are skipped, not
    fatal; unrepresentable clauses come back as unsupported so the
    readback can say so. */
export function seedFromPrompt(s: IdeaState, text: string, hints: SeedHints = {}): { state: IdeaState; unsupported: { requested: string; nearest: string }[] } {
  const tmpl = TEMPLATES[s.template];
  const unsupported: { requested: string; nearest: string }[] = [];
  const clauses = text.split(/\s*(?:,|;|\band\b|\bwith\b|\bthat\b)\s*/i).map((c) => c.trim()).filter(Boolean);
  const seen = new Set<string>();
  for (const raw of clauses) {
    const clause = aliasClause(s.template, raw);
    const it = interpretEdit(clause, s);
    const edits = [...it.edits, ...creationEdits(clause, tmpl, s)].filter((e) => {
      const k = JSON.stringify(e);
      if (seen.has(k)) return false;
      seen.add(k);
      return e.type !== 'set_camera' && e.type !== 'revert' && e.type !== 'fork_directions' && e.type !== 'lock';
    });
    for (const e of edits) {
      const r = applyEdit(s, e);
      if (r.state) s = r.state;
    }
    if (it.unsupported) unsupported.push(it.unsupported);
    // a clause that's entirely a reference ("no chrome", "inspired by
    // mid-century design") is understood — never unsupported
    else if (!edits.length && !clauseKnown(clause, tmpl) && !referencesOf(raw).length)
      unsupported.push({ requested: raw.replace(/^(?:a|an|the|also|with|and|that|its)\s+/i, '').trim(), nearest: 'swap_part on a declared variant' });
  }
  // "inspired by my kettle" — the referenced hero material lands on
  // this hero only when the prompt didn't state a material for it
  if (hints.inspiredMaterial && hints.inspiredMaterial !== s.parts[0].material
    && s.parts[0].material === tmpl.parts[0].material) {
    const r = applyEdit(s, { type: 'set_material', target: `part:${tmpl.parts[0].id}`, material: hints.inspiredMaterial });
    if (r.state) s = r.state;
  }
  return { state: s, unsupported };
}

export function createIdea(initial: IdeaState, sourceText: string, hints: SeedHints = {}): IdeaDoc {
  const { state: seeded, unsupported } = seedFromPrompt(clone(initial), sourceText, hints);
  const state = { ...seeded, revision: 1, parentRevision: null };
  const readback = `New ${TEMPLATES[state.template].label}` +
    (unsupported.length ? ` — not supported: ${unsupported.map((u) => `${u.requested} (nearest: ${u.nearest})`).join('; ')}` : '');
  const rec: RevisionRecord = { revision: 1, branchId: state.branchId, edit: { type: 'revert', to: 'create' }, sourceText,
    readback, unsupported: unsupported.length ? unsupported : undefined, interpreterVersion: INTERPRETER_VERSION, state, stateHash: stateHash(state), createdAt: now() };
  return { ideaId: state.ideaId, head: { [state.branchId]: 1 }, current: state.branchId, revisions: [rec] };
}

/** doc whose revision 1 carries a pre-seeded state — the photo→twin
    lane (extraction already applied through applyEdit) and the remix
    lane (forked state with origin stamped). No prompt re-parsing:
    the state is already the truth; sourceText + readback record
    where it came from. */
export function docFromState(state: IdeaState, sourceText: string, readback?: string): IdeaDoc {
  const st = { ...clone(state), revision: 1, parentRevision: null };
  const rec: RevisionRecord = { revision: 1, branchId: st.branchId, edit: { type: 'revert', to: 'create' }, sourceText,
    readback: readback ?? `New ${TEMPLATES[st.template].label}`,
    interpreterVersion: INTERPRETER_VERSION, state: st, stateHash: stateHash(st), createdAt: now() };
  return { ideaId: st.ideaId, head: { [st.branchId]: 1 }, current: st.branchId, revisions: [rec] };
}

/** fork a doc into a NEW idea with remix lineage — origin points back
    to the source doc's head revision and carries the sharer's label.
    Everything else (params, parts, branches) is cloned verbatim. */
export function remixDoc(src: IdeaDoc, newIdeaId: string, by?: string): IdeaDoc {
  const head = headOf(src);
  const st = clone(head.state);
  st.ideaId = newIdeaId;
  st.branchId = 'main';
  st.origin = { ideaId: src.ideaId, branchId: head.branchId, revision: head.revision,
    by, label: TEMPLATES[src.revisions[0]?.state.template ?? st.template]?.label };
  return docFromState(st, `remixed from ${src.ideaId}`, `Remixed ${TEMPLATES[st.template].label}${by ? ` — credit: ${by}` : ''}`);
}

export const headOf = (d: IdeaDoc, branch = d.current) =>
  d.revisions.find((r) => r.branchId === branch && r.revision === d.head[branch])!;

function append(d: IdeaDoc, state: IdeaState, edit: Edit, sourceText: string, readback: string): RevisionRecord {
  const prev = headOf(d, state.branchId);
  const revision = Math.max(...d.revisions.filter((r) => r.branchId === state.branchId).map((r) => r.revision)) + 1;
  const st = { ...state, revision, parentRevision: prev.revision };
  const rec: RevisionRecord = { revision, branchId: st.branchId, edit, sourceText, readback, interpreterVersion: INTERPRETER_VERSION, state: st, stateHash: stateHash(st), createdAt: now() };
  d.revisions.push(rec);
  d.head[st.branchId] = revision;
  return rec;
}

export interface SayResult { outcomes: EditOutcome[]; readback: string; confidence: number; records: RevisionRecord[]; unsupported?: { requested: string; nearest: string }; alternate?: string }

/** sentence → typed edits → validated, atomic apply. All-or-nothing:
    if any edit in the sentence is rejected, none land. */
export function sayIdea(d: IdeaDoc, text: string): SayResult {
  const head = headOf(d);
  const it = interpretEdit(text, head.state);
  if (it.unsupported && !it.edits.length)
    return { outcomes: [], records: [], confidence: it.confidence, unsupported: it.unsupported,
      readback: `Not supported: ${it.unsupported.requested}. Nearest: ${it.unsupported.nearest}` };
  if (!it.edits.length) return { outcomes: [], records: [], confidence: it.confidence, readback: 'No change — I did not find an edit in that' };

  const reverts = it.edits.filter((e) => e.type === 'revert');
  if (reverts.length) {
    const rec = revertTo(d, reverts[0].to, text);
    return rec ? { outcomes: [{ ok: true, edit: reverts[0], confidence: it.confidence, readback: rec.readback }], records: [rec], readback: rec.readback, confidence: it.confidence }
      : { outcomes: [{ ok: false, readback: 'Nothing to go back to', confidence: 1, rejected: 'no earlier revision' }], records: [], readback: 'Nothing to go back to', confidence: 1 };
  }
  if (it.edits.some((e) => e.type === 'fork_directions')) {
    const recs = forkDirections(d, text);
    return { outcomes: [{ ok: true, confidence: 0.85, readback: `${recs.length} directions` }], records: recs, readback: `${recs.length === 4 ? 'Four' : recs.length === 3 ? 'Three' : 'Two'} directions: ${recs.map((r) => r.readback).join(' · ')}`, confidence: 0.85 };
  }

  let s = head.state;
  const outcomes: EditOutcome[] = [];
  for (const e of it.edits) {
    const r = applyEdit(s, e);
    outcomes.push(r.outcome);
    if (!r.state) return { outcomes, records: [], readback: r.outcome.readback, confidence: it.confidence };   // atomic: nothing lands
    s = r.state;
  }
  const readback = outcomes.map((o) => o.readback).join('; ');
  const edit = it.edits.length === 1 ? it.edits[0] : it.edits[0];
  const rec = append(d, s, edit, text, readback);
  if (it.edits.length > 1) (rec as RevisionRecord & { edits?: Edit[] }).edits = it.edits;
  return { outcomes, records: [rec], readback: it.alternate ? `${readback} · or: ${it.alternate}` : readback, confidence: it.confidence, unsupported: it.unsupported, alternate: it.alternate };
}

/** pre-typed edits → validated, atomic apply + one revision record.
    The gesture path: a released drag carries typed set_param edits, no
    text to re-parse. Same validation, same record contract as sayIdea. */
export function applyEdits(d: IdeaDoc, edits: Edit[], sourceText: string, label?: string): SayResult {
  let s = headOf(d).state;
  const outcomes: EditOutcome[] = [];
  for (const e of edits) {
    const r = applyEdit(s, e);
    outcomes.push(r.outcome);
    if (!r.state) return { outcomes, records: [], readback: r.outcome.readback, confidence: 1 };
    s = r.state;
  }
  const readback = label ?? outcomes.map((o) => o.readback).join('; ');
  const rec = append(d, s, edits[0], sourceText, readback);
  if (edits.length > 1) (rec as RevisionRecord & { edits?: Edit[] }).edits = edits;
  return { outcomes, records: [rec], readback, confidence: 0.95 };
}

/** revert: new revision whose content equals the target (hash-exact).
    `to`: revision number | 'before' (one back) | a word matched
    against earlier readbacks ("the glossy one"). */
export function revertTo(d: IdeaDoc, to: number | string | undefined, sourceText: string): RevisionRecord | null {
  const branch = d.revisions.filter((r) => r.branchId === d.current && r.revision <= d.head[d.current]);
  const head = headOf(d);
  let target: RevisionRecord | undefined;
  if (typeof to === 'number') target = branch.find((r) => r.revision === to);
  else if (!to || to === 'before') {
    // a revert revision's content came from an earlier one — undo steps
    // back from that source, so "undo, undo" keeps walking back
    let src = head;
    for (let guard = 0; guard < 1000 && src.revision > 1 && src.edit.type === 'revert' && typeof src.edit.to === 'number'; guard++) {
      const k = src.edit.to as number;
      const nx = branch.find((r) => r.revision === k);
      if (!nx) break;
      src = nx;
    }
    target = branch.find((r) => r.revision === src.state.parentRevision);
  }
  else target = [...branch].reverse().find((r) => r.revision < head.revision && (r.readback.toLowerCase().includes(String(to)) || canonical(r.state.parts).includes(`"${to}"`)) &&
    !canonical(head.state.parts).includes(`"${to}"`)) ?? [...branch].reverse().find((r) => r.revision < head.revision && canonical(r.state.parts).includes(`"${to}"`));
  if (!target) return null;
  // revision before the change that removed `to`: the latest revision still holding it
  return append(d, { ...clone(target.state), branchId: d.current }, { type: 'revert', to: target.revision }, sourceText, `Back to revision ${target.revision}`);
}

/** branch from any revision — new branchId, parentRevision = source */
export function branchFrom(d: IdeaDoc, revision: number, branchId: string, branch = d.current): RevisionRecord {
  const src = d.revisions.find((r) => r.branchId === branch && r.revision === revision);
  if (!src) throw new Error(`no revision ${revision} on ${branch}`);
  const st = { ...clone(src.state), branchId, revision: 1, parentRevision: revision };
  const rec: RevisionRecord = { revision: 1, branchId, edit: { type: 'revert', to: revision }, sourceText: `branch from ${branch}@${revision}`,
    readback: `Branched from revision ${revision}`, interpreterVersion: INTERPRETER_VERSION, state: st, stateHash: stateHash(st), createdAt: now() };
  d.revisions.push(rec);
  d.head[branchId] = 1;
  return rec;
}

/** the named directions reinterpret/alternate pick from — kept
    small on purpose; each is a genuinely different reading on a
    declared axis: proportion / material family / finish / size */
function directionRecipes(head: RevisionRecord): { name: string; edits: Edit[] }[] {
  const t = TEMPLATES[head.state.template];
  const hero = t.parts[0].id;
  return [
    { name: 'proportion', edits: [{ type: 'scale_param', param: 'height_mm', dir: 'up', amount: 'much' }, { type: 'scale_param', param: 'width_mm', dir: 'down', amount: 'default' }] },
    { name: 'material', edits: [{ type: 'set_material', target: `part:${hero}`, material: head.state.parts[0].material === 'walnut' ? 'brushed_steel' : 'walnut' }] },
    { name: 'finish', edits: [{ type: 'set_material', target: `part:${hero}`, finish: head.state.parts[0].finish === 'gloss' ? 'matte' : 'gloss', color: head.state.parts[0].color === 'black' ? 'cream' : 'black' }] },
    { name: 'size', edits: [{ type: 'scale_param', param: 'width_mm', dir: 'up', amount: 'default' }, { type: 'scale_param', param: 'depth_mm', dir: 'up', amount: 'default' }, { type: 'scale_param', param: 'height_mm', dir: 'down', amount: 'default' }] },
  ];
}

/** how many readings a directions request wants — four by default,
    a stated number wins ("give me three directions" → three) */
export function directionCount(text: string): number {
  return /\bfour\b/.test(text) ? 4 : /\bthree\b/.test(text) ? 3 : /\btwo\b/.test(text) ? 2 : 4;
}

/** child branches differing on proportion / material family /
    finish / size; locks hold (edits on locked targets are skipped). */
export function forkDirections(d: IdeaDoc, sourceText: string, count = directionCount(sourceText)): RevisionRecord[] {
  const head = headOf(d);
  const recipes = directionRecipes(head).slice(0, Math.max(1, count));
  const recs: RevisionRecord[] = [];
  const base = d.current;
  recipes.forEach((rc, i) => {
    const bid = `${base}.dir${i + 1}-${Date.now().toString(36)}`;
    branchFrom(d, head.revision, bid, base);
    let s = headOf(d, bid).state;
    const reads: string[] = [];
    for (const e of rc.edits) { const r = applyEdit(s, e); if (r.state) { s = r.state; reads.push(r.outcome.readback); } }
    if (!reads.length) { recs.push(headOf(d, bid)); return; }
    recs.push(append(d, s, rc.edits[0], sourceText, `${rc.name}: ${reads.join('; ')}`));
  });
  d.current = base;
  return recs;
}

// ── persistence (device-local, v1) ───────────────────────────
export const serialize = (d: IdeaDoc) => JSON.stringify(d);
export function reopen(raw: string): IdeaDoc | null {
  try {
    const d = JSON.parse(raw) as IdeaDoc;
    for (const r of d.revisions) if (stateHash(r.state) !== r.stateHash) return null;   // must hash-match
    return d;
  } catch { return null; }
}

/** reinterpret — fork a new branch off the creation revision and
    rebuild a different reading of the same text. The original branch
    is untouched; successive reinterprets rotate the direction recipes. */
export function reinterpretIdea(d: IdeaDoc, sourceText: string): RevisionRecord {
  const rev1 = d.revisions.find((r) => r.revision === 1 && r.branchId === 'main') ?? d.revisions[0];
  const prior = d.revisions.filter((r) => /reinterp/.test(r.branchId)).length;
  const bid = `${rev1.branchId}.reinterp${prior + 1}-${Date.now().toString(36)}`;
  branchFrom(d, rev1.revision, bid, rev1.branchId);
  let s = headOf(d, bid).state;
  const recipe = directionRecipes(rev1)[prior % directionRecipes(rev1).length];
  const reads: string[] = [];
  for (const e of recipe.edits) { const r = applyEdit(s, e); if (r.state) { s = r.state; reads.push(r.outcome.readback); } }
  const rec = append(d, s, recipe.edits[0], sourceText,
    `A different interpretation — ${recipe.name}${reads.length ? ` (${reads.join('; ')})` : ''}`);
  d.current = bid;
  return rec;
}

/** idea Edit → OperationKind — the engine records this on commits
    so every operation class is attributable. Exhaustive: adding an
    Edit type without a mapping fails tsc. */
export function operationOfEdit(e: Edit): OperationKind {
  switch (e.type) {
    case 'scale_param': case 'set_param': return 'resize';
    case 'set_material': case 'set_setting': case 'set_style': case 'lock': case 'unlock': return 'modify';
    case 'set_camera': return 'inspect';
    case 'swap_part': return 'replace';
    case 'fork_directions': case 'revert': return 'branch';
    default: { const _x: never = e; throw new Error(`unmapped edit ${(_x as Edit).type}`); }
  }
}
