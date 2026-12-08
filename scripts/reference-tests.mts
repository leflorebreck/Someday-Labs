// Reference extraction tests (Master Phase 2 §References) — part of `npm test`.
//   npx tsx scripts/reference-tests.mts
//
// The pointers a creation prompt carries — "inspired by X", "must
// have X", "maybe X", "no X", "keep the X" — are extracted as typed
// records, recorded on the canonical world, and shape what lands:
// avoid-words never become attributes.

// ── browser stubs (must precede engine import) ──────────────
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
const fakeCtx = new Proxy({}, {
  get: (_t, prop) => {
    if (prop === 'createLinearGradient' || prop === 'createRadialGradient')
      return () => ({ addColorStop: () => {} });
    if (prop === 'getImageData') return () => ({ data: new Uint8ClampedArray(16) });
    return () => {};
  },
});
(globalThis as any).document = {
  createElement: () => ({
    width: 0, height: 0,
    getContext: () => fakeCtx,
    toDataURL: () => 'data:image/jpeg;base64,stub',
  }),
};
(globalThis as any).window = globalThis;
globalThis.fetch = async () => new Response('{}', { status: 403, headers: { 'content-type': 'application/json' } });

const { referencesOf, mergeReferences, avoidWords } = await import('../src/core/references');
const { ImagineEngine } = await import('../src/state/engine');

let fails = 0, n = 0;
const ok = (label: string, c: boolean, why = '') => { n++; console.log(`  ${c ? '✓' : '✗ FAIL'} ${label}${c ? '' : ` — ${why}`}`); if (!c) fails++; };
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const kinds = (text: string) => referencesOf(text).map((r) => `${r.kind}:${r.text.toLowerCase()}`);
const has = (text: string, want: string) => kinds(text).some((k) => k.startsWith(want));

console.log('═══ REFERENCES — 10 extraction phrases ═══');
// 1 inspiration — "inspired by"
ok('"inspired by mid-century design" → inspiration', has('an espresso machine inspired by mid-century design', 'inspiration:mid-century design'), kinds('an espresso machine inspired by mid-century design').join(', '));
// 2 inspiration — "like my X"
ok('"like my kettle" → inspiration pointing at a thing', has('a toaster like my kettle', 'inspiration:kettle'), kinds('a toaster like my kettle').join(', '));
// 3 avoid — "no X"
ok('"no plastic" → avoid', has('a chair with no plastic', 'avoid:plastic'), kinds('a chair with no plastic').join(', '));
// 4 avoid wins over "like" — negative comparison is not inspiration
{ const ks = kinds("don't make it like a toaster");
  ok('"don\'t make it like a toaster" → avoid, not inspiration', ks.some((k) => k.startsWith('avoid:')) && !ks.some((k) => k.startsWith('inspiration:toaster')), ks.join(', ')); }
// 5 required — "must have"
ok('"must have a gauge" → required', has('a clock must have a gauge', 'required:'), kinds('a clock must have a gauge').join(', '));
// 6 optional — "maybe"
ok('"maybe copper accents" → optional', has('a speaker, maybe copper accents', 'optional:copper accents'), kinds('a speaker, maybe copper accents').join(', '));
// 7 preserve — "keep the X"
ok('"keep the handle" → preserve', has('keep the handle but widen the body', 'preserve:handle'), kinds('keep the handle but widen the body').join(', '));
// 8 inspiration — "in the style of"
ok('"in the style of a classic Leica" → inspiration', has('a camera in the style of a classic Leica', 'inspiration:'), kinds('a camera in the style of a classic Leica').join(', '));
// 9 avoid — "without"
ok('"without any plastic panels" → avoid', has('a scooter without any plastic panels', 'avoid:'), kinds('a scooter without any plastic panels').join(', '));
// 10 avoid words ban the named attribute
{ const refs = referencesOf('a lamp no chrome');
  ok('avoidWords("no chrome") bans chrome', avoidWords(refs).has('chrome'), [...avoidWords(refs)].join(', ')); }

console.log('═══ REFERENCES — landing on the canonical world ═══');
{
  const eng = new ImagineEngine();
  let snap: any; eng.subscribe((s) => (snap = s));
  await eng.type('a lamp with no chrome');
  await tick(1200);
  const refs = snap.world.references ?? [];
  ok('world.references records the avoid pointer', refs.some((r: any) => r.kind === 'avoid' && /chrome/.test(r.text)), JSON.stringify(refs));
  const attrs = JSON.stringify([snap.world.descriptors, snap.world.style, snap.world.objects.map((o: any) => o.material)]).toLowerCase();
  ok('avoid-word never lands as an attribute', !/\bchrome\b/.test(attrs), attrs);
}
{
  const eng = new ImagineEngine();
  let snap: any; eng.subscribe((s) => (snap = s));
  await eng.type('a coffee grinder inspired by mid-century design');
  await tick(1200);
  const refs = snap.world.references ?? [];
  ok('inspiration reference lands on the world', refs.some((r: any) => r.kind === 'inspiration' && /mid-century/.test(r.text)), JSON.stringify(refs));
}
{
  // merge: newest information wins, dedupes, never drops kinds
  const a = mergeReferences(undefined, referencesOf('a lamp inspired by Dieter Rams'));
  const b = mergeReferences(a, referencesOf('a lamp inspired by Dieter Rams'));
  ok('mergeReferences dedupes kind+text', b.length === a.length, `${a.length} → ${b.length}`);
}

console.log(`\n${n - fails}/${n} reference tests`);
if (fails) process.exit(1);
