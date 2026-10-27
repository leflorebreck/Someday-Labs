const store = new Map<string,string>();
(globalThis as any).localStorage = { getItem:(k:string)=>store.get(k)??null, setItem:(k:string,v:string)=>void store.set(k,v), removeItem:(k:string)=>void store.delete(k) };
(globalThis as any).window = { addEventListener(){}, matchMedia:()=>({matches:false}) };
(globalThis as any).document = { createElement:()=>({ getContext:()=>null, toDataURL:()=>'' }) };
(globalThis as any).__IMAGINE_CONSTRUCT = true;
const { interpret } = await import('../src/core/interpreter');
const { applyIntents, emptyWorld } = await import('../src/core/world');
for (const t of ['a luxury perfume bottle', 'a mechanical wristwatch', 'a wooden dining chair']) {
  const w = emptyWorld(1);
  const r = interpret(t, { mode: 'idea', hasSubject: false, world: w });
  console.log('»', t, '→', JSON.stringify(r.intents.map(i=>i.type)));
  const w2 = applyIntents(w, r.intents.filter(i=>!['undo','redo'].includes(i.type)), r.scope);
  console.log('   subject:', w2.subject, '| objects:', w2.objects.map(o=>o.name).join(','));
}

for (const t of ['a perfume bottle', 'perfume bottle', 'luxury perfume', 'a luxury watch', 'a red bicycle']) {
  const w = emptyWorld(1);
  const r = interpret(t, { mode: 'idea', hasSubject: false, world: w });
  console.log('»', t, '→', JSON.stringify(r.intents.map(i=>i.type)));
}
