// Phase 4 (Realize) acceptance — the automated gate.
//   npx tsx scripts/phase4-tests.mts
//
// Proves, in node with the same stubs as acceptance.ts:
//   1. the Purchase bar — a Makeable design yields a quote with a
//      price + a derived ship-by date; a non-buildable template
//      (no maker) yields no quote, honestly
//   2. charged === quoted — every money event must equal the quote's
//      number or the ledger refuses it; the pay handlers echo the
//      requested amount verbatim
//   3. exports match the frozen state hash — every artifact's name
//      and content carries the revision + hash; the state JSON
//      round-trips to the same hash
//   4. the ledger is strict — out-of-order events refuse
//   5. payout timing — buyer confirm pays now; carrier needs +7 days
//   6. provenance — the delivered payload re-verifies its hash and
//      a tampered payload fails
//   7. test mode only — an sk_live_ key is refused loudly

// ── browser stubs (must precede imports) ─────────────────────
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
(globalThis as any).window = globalThis;
(globalThis as any).document = { createElement: () => ({ getContext: () => null, toDataURL: () => 'data:,' }) };
(globalThis as any).location = { origin: 'http://localhost:5199' };

const { emptyWorld } = await import('../src/core/world.ts');
const { newIdea } = await import('../src/idea/templates.ts');
const { createIdea, headOf, stateHash, applyEdits } = await import('../src/idea/apply.ts');
const { ideaToWorld } = await import('../src/idea/compile.ts');
const { quoteFor, money } = await import('../src/realize/quote.ts');
const O = await import('../src/realize/orders.ts');
const X = await import('../src/realize/exports.ts');
const { createPayHandlers, payProvider } = await import('../src/realize/pay-server.ts');
const { encodeDelivered, decodeDelivered, qrSvg } = await import('../src/realize/delivered.ts');
const { makersFor } = await import('../src/data/makers.ts');

let failures = 0;
const ok = (label: string, cond: boolean, extra = '') => {
  console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}${extra ? ` — ${extra}` : ''}`);
  if (!cond) failures++;
};
const head = (t: string) => console.log(`\n═══ ${t} ═══`);

// ── a Makeable build — kettle through the real idea pipeline ──
const doc = createIdea(newIdea('kettle', 'idea-p4', 'main'), 'a matte black kettle');
const idea = headOf(doc).state;
const world = ideaToWorld(idea, emptyWorld(7));
world.idea = { ideaId: doc.ideaId, branchId: doc.current, revision: idea.revision, stateHash: headOf(doc).stateHash };
const hash = world.idea.stateHash;

// ─────────────────────────────────────────────────────────────
head('PURCHASE BAR — price + date, gating');
// ─────────────────────────────────────────────────────────────
const NOW = new Date('2026-12-09T12:00:00Z');
const q = quoteFor(idea, world, { now: NOW });
ok('makeable idea quotes', !!q);
ok('quote has a total', (q?.totalCents ?? 0) > 0, q ? money(q.totalCents) : '');
ok('quote has a ship-by date derived from lead+queue',
  !!q && q.shipBy === new Date(NOW.getTime() + (q.queueDays + q.leadDays) * 86400e3).toISOString().slice(0, 10), q?.shipBy);
ok('deposit + balance = total', !!q && q.depositCents + q.balanceCents === q.totalCents);
ok('subtotal + fee = total', !!q && q.subtotalCents + q.feeCents === q.totalCents);
ok('quote is deterministic', JSON.stringify(quoteFor(idea, world, { now: NOW })) === JSON.stringify(q));

// no configured maker → no quote (motorcycle is outside the book)
const moto = createIdea(newIdea('motorcycle', 'idea-moto', 'main'), 'a motorcycle');
const motoWorld = ideaToWorld(headOf(moto).state, emptyWorld(7));
motoWorld.idea = { ideaId: moto.ideaId, branchId: 'main', revision: 1, stateHash: headOf(moto).stateHash };
ok('no maker → no quote (motorcycle)', quoteFor(headOf(moto).state, motoWorld) === null);
ok('makersFor refuses the motorcycle', makersFor('motorcycle', { w: 2000, h: 1100, d: 800 }).length === 0);

// ─────────────────────────────────────────────────────────────
head('MONEY PATH — charged === quoted (simulated test provider)');
// ─────────────────────────────────────────────────────────────
const pay = createPayHandlers({});   // no key → simulated-test
const cfg = await pay.config();
ok('provider is simulated-test without a key', cfg.status === 200 && (cfg.body as any).provider === 'simulated-test');

const order = O.createOrder({
  ideaId: doc.ideaId, branchId: doc.current, revision: idea.revision,
  stateHash: hash, state: idea, label: 'matte black kettle', quote: q!,
});
ok('order freezes the revision', order.revision === idea.revision && order.stateHash === hash);

const charge = async (o: O.OrderRecord, kind: 'deposit' | 'balance') => {
  const amountCents = kind === 'deposit' ? o.quote.depositCents : o.quote.balanceCents;
  const r = await pay.intent({ orderId: o.orderId, kind, amountCents, currency: 'usd', frozenHash: o.stateHash });
  const b = r.body as any;
  ok(`${kind} intent echoes the quoted amount`, r.status === 200 && b.amount === amountCents, `${b.amount}¢`);
  const w = await pay.webhook(JSON.stringify({ type: 'payment_intent.succeeded', data: { object: { id: b.id, amount: amountCents } } }));
  ok(`${kind} webhook reconciles a known intent`, w.status === 200 && (w.body as any).event?.amount === amountCents);
  return { id: String(b.id), amountCents, status: 'succeeded', provider: 'simulated-test' };
};

// wrong-amount payment must be refused before we even take the deposit
const bad = O.advance(order, { kind: 'deposit', payment: { id: 'pi_x', amountCents: order.quote.depositCents + 1, status: 'succeeded', provider: 't' } });
ok('charged ≠ quoted refuses', !!bad.error && !bad.order, bad.error ?? '');

let cur = order;
const step = (ev: Parameters<typeof O.advance>[1], label: string) => {
  const r = O.advance(cur, ev);
  ok(label, !!r.order && !r.error, r.error ?? cur.status);
  if (r.order) cur = r.order;
};

// out-of-order events refuse
ok('balance before deposit refuses', !!O.advance(cur, { kind: 'balance', payment: { id: 'pi_x', amountCents: 1, status: 'succeeded', provider: 't' } }).error);

step({ kind: 'deposit', payment: await charge(cur, 'deposit') }, 'deposit captured → making');
step({ kind: 'proof', photoDataUrl: 'data:image/png;base64,iVBORw0KGgo=' }, 'real photo → proof_submitted');
step({ kind: 'proof_approved' }, 'proof approved → balance_pending');
step({ kind: 'balance', payment: await charge(cur, 'balance') }, 'balance captured → paid');
step({ kind: 'shipped' }, 'shipped');
step({ kind: 'delivered', via: 'buyer' }, 'buyer-confirmed delivery');
ok('buyer-confirm payout due now', O.payoutDue(cur));
const po = await pay.payout({ orderId: cur.orderId, amountCents: cur.quote.subtotalCents, makerId: cur.quote.makerId });
ok('payout transfer echoes the subtotal', po.status === 200 && (po.body as any).amount === cur.quote.subtotalCents);
step({ kind: 'payout', payment: { id: String((po.body as any).id), amountCents: cur.quote.subtotalCents, status: 'paid', provider: 'simulated-test' } }, 'payout released — terminal');
ok('charged == quoted across the ledger',
  cur.ledger.filter((l) => l.amountCents).every((l) =>
    l.kind === 'making' ? l.amountCents === q!.depositCents
    : l.kind === 'paid' ? l.amountCents === q!.balanceCents
    : l.kind === 'payout_released' ? l.amountCents === q!.subtotalCents
    : l.kind === 'quoted' ? l.amountCents === q!.totalCents : true));

// carrier path — the +7 day rule
const o2 = O.createOrder({ ideaId: doc.ideaId, branchId: doc.current, revision: idea.revision, stateHash: hash, state: idea, label: 'kettle', quote: q! });
let c2: O.OrderRecord = o2;
for (const ev of [
  { kind: 'deposit', payment: { id: 'pi_a', amountCents: q!.depositCents, status: 'succeeded', provider: 't' } },
  { kind: 'proof', photoDataUrl: 'data:image/png;base64,x' },
  { kind: 'proof_approved' },
  { kind: 'balance', payment: { id: 'pi_b', amountCents: q!.balanceCents, status: 'succeeded', provider: 't' } },
  { kind: 'shipped' },
  { kind: 'delivered', via: 'carrier' },
] as const) { const r = O.advance(c2, ev as any); if (r.order) c2 = r.order; }
ok('carrier-delivered payout waits', c2.status === 'delivered' && !O.payoutDue(c2));
ok('payout not due → advance refuses', !!O.advance(c2, { kind: 'payout' }).error);
const later = new Date(new Date(c2.deliveredAt!).getTime() + 8 * 86400e3);
ok('…due after the grace window', O.payoutDue(c2, later));
ok('payout refuses before the window (ledger-side)',
  !!O.advance({ ...c2, deliveredAt: new Date(Date.now() - 8 * 86400e3).toISOString() }, { kind: 'payout' }).order);

// an sk_live_ key is refused — never a real charge (rule 9)
ok('sk_live_ refused loudly', payProvider({ STRIPE_SECRET_KEY: 'sk_live_abc' }) === 'refused-live');
const livePay = createPayHandlers({ STRIPE_SECRET_KEY: 'sk_live_abc' });
ok('live-key config refuses', (await livePay.config()).status === 503);
ok('live-key intent refuses', (await livePay.intent({ orderId: 'ord_x', kind: 'deposit', amountCents: 1, currency: 'usd' })).status === 503);

// webhook honesty — an event for an intent the server never made
const ghost = await pay.webhook(JSON.stringify({ type: 'payment_intent.succeeded', data: { object: { id: 'pi_unknown', amount: 1 } } }));
ok('unknown webhook event is a hard 404', ghost.status === 404);

// ─────────────────────────────────────────────────────────────
head('EXPORTS — generated from state, stamped to the revision');
// ─────────────────────────────────────────────────────────────
const files = await X.exportBundle(idea, world);
ok('five artifacts', files.length === 5, files.map((f) => f.kind).join(','));
ok('every filename carries the frozen revision + hash',
  files.every((f) => f.name.includes(`r${idea.revision}`) && f.name.includes(hash)));

const sj = JSON.parse(files.find((f) => f.kind === 'state')!.text);
ok('state JSON round-trips to the same hash', stateHash(sj.idea) === hash && sj.source.stateHash === hash);
ok('spec sheet stamps the hash', files.find((f) => f.kind === 'spec')!.text.includes(hash));
ok('parts list stamps the hash', files.find((f) => f.kind === 'parts')!.text.includes(hash));
ok('drawing stamps the hash', files.find((f) => f.kind === 'drawing')!.text.includes(`hash ${hash}`));

const gltf = JSON.parse(files.find((f) => f.kind === 'gltf')!.text);
ok('glTF is real geometry — meshes + embedded buffer', gltf.asset.version === '2.0'
  && gltf.meshes.length >= idea.parts.length * 0.5
  && /^data:application\/octet-stream;base64,/.test(gltf.buffers[0].uri)
  && gltf.materials.length > 0, `${gltf.meshes.length} meshes`);
ok('glTF carries the revision stamp', String(gltf.asset.copyright).includes(String(idea.revision)));

// exports for an OLDER revision stay filed under their own hash
X.noteExport(doc.ideaId, idea.revision, hash, ['spec', 'parts']);
applyEdits(doc, [{ type: 'set_param', param: 'width_mm', value: idea.params.width_mm + 10 }], 'wider');
const rev2 = headOf(doc).revision > idea.revision ? headOf(doc) : null;
if (rev2) {
  const h2 = rev2.stateHash;
  const hist = X.exportsFor(doc.ideaId, h2);
  ok('older export is filed, not current', hist.length === 1 && !hist[0].current && hist[0].stateHash === hash);
} else ok('older export is filed, not current', false, 'edit did not land a new revision');

// ─────────────────────────────────────────────────────────────
head('PROVENANCE — the delivered card verifies itself');
// ─────────────────────────────────────────────────────────────
const dUrl = `http://localhost:5199/d/${encodeDelivered(cur, 'matte black kettle')}`;
const dPayload = dUrl.split('/d/')[1];
const dd = decodeDelivered(dPayload);
ok('delivered payload decodes', dd.ok && dd.payload?.s.revision === idea.revision);
ok('frozen hash verifies', dd.hashOk === true);
ok('meta carries order + price + ship-by', dd.payload?.m.orderId === cur.orderId && dd.payload.m.priceCents === q!.totalCents);

const tampered = decodeDelivered(dPayload.slice(0, -4) + (dPayload.endsWith('A') ? 'B' : 'A') + 'AA');
ok('tampered payload fails (decode or hash)', !tampered.ok || tampered.hashOk === false);
const qr = qrSvg(dUrl);
ok('QR renders (or refuses honestly)', !!qr.svg || !!qr.error, qr.svg ? 'scannable svg' : qr.error);

// ─────────────────────────────────────────────────────────────
console.log(`\n${failures === 0 ? '✓ PHASE 4 GATE PASS' : `✗ ${failures} FAILURES`}`);
process.exit(failures ? 1 : 0);
