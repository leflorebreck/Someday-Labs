const store = new Map();
(globalThis as any).localStorage = { getItem:(k:string)=>store.get(k)??null, setItem:(k:string,v:string)=>void store.set(k,v), removeItem:(k:string)=>void store.delete(k) };
(globalThis as any).window = globalThis;
const { interpret } = await import('../src/core/interpreter');
const { applyIntents, emptyWorld } = await import('../src/core/world');
const say = (w:any,t:string)=>{ const {intents,scope}=interpret(t,{mode:w.mode,hasSubject:!!w.subject,world:w}); return {w:applyIntents(w,intents,scope),intents}; };
let w = emptyWorld(90);
({w} = say(w,'imagine a small café with a marble bar and a round table'));
console.log('objects:', w.objects.map((o:any)=>o.name));
for (const t of ['turn the table 45 degrees','put the table on the bar','another table','shift the table 2 meters left']) {
  const r = interpret(t,{mode:w.mode,hasSubject:true,world:w});
  console.log(t, '→', JSON.stringify(r.intents));
}
