(globalThis as any).__IMAGINE_CONSTRUCT = '1';
(globalThis as any).localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {}, clear: () => {} };
(globalThis as any).document = { createElement: () => ({ getContext: () => null, style: {} }), createElementNS: () => ({ style: {} }) };
(globalThis as any).window = globalThis;
const { applyIntents, emptyWorld } = await import('../src/core/world');
const { interpret } = await import('../src/core/interpreter');
const { activeModelId } = await import('../src/sim/run');

const say = (w: any, t: string) => {
  const { intents, scope } = interpret(t, { mode: w.mode, hasSubject: !!w.subject, world: w });
  console.log(`  "${t}" →`, JSON.stringify(intents.map((i: any) => i.type)));
  return { w: applyIntents(w, intents, scope), intents };
};

console.log('— tower —');
let w = emptyWorld(131);
({ w } = say(w, 'build me a block tower I can knock down'));
console.log('  subject:', JSON.stringify(w.subject), '| model:', activeModelId(w), '| objects:', w.objects.map((o: any) => o.name).join(','));
console.log('  sims:', w.simulations?.map((s: any) => `${s.model}:${s.status}:${s.trajectory?.length}:${s.metrics?.outcome}`));
({ w } = say(w, 'stack 9 blocks'));
console.log('  blocks:', w.objects.filter((o: any) => /^block-\d+$/.test(o.name)).length, '| simParams:', JSON.stringify(w.simParams));
({ w } = say(w, 'knock it over'));
console.log('  sims:', w.simulations?.map((s: any) => `${s.model}:${s.status}:${s.trajectory?.length}:${s.metrics?.outcome}`));

console.log('— chair regression —');
let c = emptyWorld(81);
({ w: c } = say(c, 'imagine a wooden dining chair 90 cm tall'));
({ w: c } = say(c, 'shove the chair'));
console.log('  sims:', c.simulations?.map((s: any) => `${s.model}:${s.status}:${s.trajectory?.length} push=${s.configSnapshot?.push}`));

console.log('— launcher —');
let l = emptyWorld(173);
({ w: l } = say(l, 'a machine that launches a ball into a basket'));
console.log('  subject:', JSON.stringify(l.subject), '| model:', activeModelId(l), '| objects:', l.objects.map((o: any) => o.name).join(','));
console.log('  narrative:', l.narrative?.events?.slice(-2));
({ w: l } = say(l, 'take the shot'));
console.log('  sims:', l.simulations?.map((s: any) => `${s.model}:${s.status}:${s.trajectory?.length}:${s.metrics?.outcome}`));
({ w: l } = say(l, 'set launch speed to 8 m/s'));
console.log('  sims:', l.simulations?.map((s: any) => `${s.model}:${s.status}:${s.trajectory?.length}:${s.metrics?.outcome}`), '| simParams:', JSON.stringify(l.simParams));

console.log('— seed check —');
for (const s of ['Create a tower that I can knock down.', 'Build a machine that launches a ball into a basket.', 'a marble run', 'build me a chair I can knock over']) {
  let x = emptyWorld(1);
  const { intents } = interpret(s, { mode: x.mode, hasSubject: false, world: x });
  x = applyIntents(x, intents);
  console.log(`  "${s}" →`, JSON.stringify(intents.map((i: any) => i.type)), '| model:', activeModelId(x));
}
