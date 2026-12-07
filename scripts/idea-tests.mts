// 60 phrase→edit unit tests (script §2 acceptance). Run on every change
// to the interpreter, schema or templates — part of `npm test`.
//   50: every golden sequence edit, in order, against the idea engine
//   10: clamping, ambiguity, unsupported (listed in docs/reports/phase-2.md)
import { readFileSync } from 'node:fs';
import { newIdea } from '../src/idea/templates.ts';
import { createIdea, sayIdea, headOf } from '../src/idea/apply.ts';
import type { TemplateId } from '../src/idea/types.ts';

let fails = 0, n = 0;
const ok = (label: string, c: boolean, why = '') => { n++; console.log(`  ${c ? '✓' : '✗ FAIL'} ${label}${c ? '' : ` — ${why}`}`); if (!c) fails++; };

const G = JSON.parse(readFileSync(new URL('../eval/golden/golden-set.v1.json', import.meta.url), 'utf8'));
console.log('═══ IDEA EDIT GRAMMAR — 50 golden phrases ═══');
for (const seq of G.sequences) {
  const d = createIdea(newIdea(seq.template as TemplateId, seq.id, 'main'), seq.start);
  for (const e of seq.edits) {
    const r = sayIdea(d, e.text);
    const want = e.expect.type as string;
    const got = r.records[0]?.edit.type ?? (r.outcomes.some((o) => o.rejected) ? 'rejected' : 'none');
    const tgt = (r.records[0]?.edit ?? r.outcomes[0]?.edit) as Record<string, string> | undefined;
    const tgtStr = tgt ? `${tgt.param ? 'param:' + tgt.param : ''}${tgt.target ?? ''}${tgt.field ? 'setting:' + tgt.field : ''}${tgt.variant ? 'variant:' + tgt.variant : ''}${tgt.preset ? 'camera' : ''}` : '';
    const wantTargets: string[] = e.expect.targets ?? [];
    const targetOk = !wantTargets.length || wantTargets.some((w) => tgtStr.includes(w.replace(/^lock:/, '')));
    ok(`${seq.id} "${e.text}" → ${want}`, got === want && targetOk, `got ${got} ${tgtStr} (${r.readback})`);
  }
}

console.log('═══ IDEA EDIT GRAMMAR — 10 validation phrases ═══');
const fresh = (tpl: TemplateId, prompt = '') => createIdea(newIdea(tpl, 't', 'main'), prompt);
{ // 1 clamp at max with readback
  const d = fresh('blender'); const r = sayIdea(d, 'make it the size of a car');
  ok('clamp: "size of a car" clamps + says so', /clamped/.test(r.readback) && headOf(d).state.params.width_mm === 240, r.readback); }
{ // 2 clamp at min, repeated narrowing
  const d = fresh('kettle'); for (let i = 0; i < 12; i++) sayIdea(d, 'much narrower');
  ok('clamp: repeated "much narrower" stops at min 160', headOf(d).state.params.width_mm === 160, String(headOf(d).state.params.width_mm)); }
{ // 3 at bound → rejected, no new revision
  const d = fresh('kettle'); for (let i = 0; i < 12; i++) sayIdea(d, 'much narrower');
  const rev = headOf(d).revision; const r = sayIdea(d, 'narrower');
  ok('clamp: edit at bound rejected without a revision', headOf(d).revision === rev && /minimum/.test(r.readback), r.readback); }
{ // 4 ambiguity: untargeted material → hero part + alternative offered
  const d = fresh('toaster'); const r = sayIdea(d, 'make it walnut');
  ok('ambiguity: "make it walnut" applies to body + offers alternative', headOf(d).state.parts.find((p) => p.id === 'body')!.material === 'walnut' && !!r.alternate, r.readback); }
{ // 5 ambiguity: "bigger" → width, alternative taller
  const d = fresh('toaster'); const r = sayIdea(d, 'bigger');
  ok('ambiguity: "bigger" widens + offers "taller instead"', r.records[0]?.edit.type === 'scale_param' && /taller/.test(r.alternate ?? ''), r.readback); }
{ // 6 unsupported creation-time feature
  const d = fresh('espresso_machine'); const h = headOf(d).stateHash; const r = sayIdea(d, 'add a built-in milk fridge');
  ok('unsupported: "add a built-in milk fridge" → nearest, no change', !!r.unsupported && headOf(d).stateHash === h, r.readback); }
{ // 7 unsupported material
  const d = fresh('kettle'); const h = headOf(d).stateHash; const r = sayIdea(d, 'make it out of ice');
  ok('unsupported: "out of ice" → nearest library material, no change', !!r.unsupported && headOf(d).stateHash === h, r.readback); }
{ // 8 unknown variant option rejected
  const d = fresh('toaster'); const h = headOf(d).stateHash; const r = sayIdea(d, 'use six slots');
  ok('unsupported: "use six slots" changes nothing', headOf(d).stateHash === h, r.readback); }
{ // 9 parent lock covers child
  const d = fresh('espresso_machine'); sayIdea(d, 'keep the portafilter as it is'); const h = headOf(d).stateHash;
  const r = sayIdea(d, 'walnut portafilter handle');
  ok('lock: parent lock covers child part', headOf(d).stateHash === h && /locked/.test(r.readback), r.readback); }
{ // 10 atomic: one rejected edit in a sentence lands nothing
  const d = fresh('toaster'); sayIdea(d, 'keep the body color'); const h = headOf(d).stateHash;
  const r = sayIdea(d, 'make it blue and wider');
  ok('atomic: rejected edit blocks the whole sentence', headOf(d).stateHash === h, r.readback); }

{ // regression (not one of the 60): "undo, undo" keeps walking back
  const d = fresh('kettle'); const h1 = headOf(d).stateHash; sayIdea(d, 'wider'); sayIdea(d, 'taller');
  sayIdea(d, 'undo'); sayIdea(d, 'undo');
  const ok2 = headOf(d).stateHash === h1; console.log(`  ${ok2 ? '✓' : '✗ FAIL'} undo twice returns to the creation revision`); if (!ok2) fails++; }

console.log(`\n${n - fails}/${n} idea grammar tests`);
if (fails) process.exit(1);
