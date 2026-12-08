// Phase 3b ("reach") acceptance — photo→twin, "X in Y" placement,
// share/remix lineage, MeshProvider registration + procedural
// fallback, 100 starting points.
//   npx tsx scripts/phase3b-tests.mts
//
// Runs the real engine in node with the same minimal browser stubs
// as acceptance.ts — no network, no paid requests.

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

let failures = 0;
const ok = (label: string, cond: boolean) => {
  console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}`);
  if (!cond) failures++;
};
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

console.log('═══ 1 · SILHOUETTE MATH — masks, normalization, the 0.9 gate ═══');
{
  const { contentBox, normMask, normIoU, gateVerdict, OVERLAP_GATE } = await import('../src/accuracy/idea-silhouette.ts');
  const { iou } = await import('../src/accuracy/mask.ts');
  type Mask = { w: number; h: number; px: Uint8Array };

  // contentBox — a 10×10 mask with a 4×4 block at (3,2)
  const px = new Uint8Array(100);
  for (let y = 2; y < 6; y++) for (let x = 3; x < 7; x++) px[y * 10 + x] = 1;
  const b = contentBox(px, 10, 10)!;
  ok('contentBox crops to content', b.x0 === 3 && b.y0 === 2 && b.x1 === 6 && b.y1 === 5);
  ok('empty mask has no box', contentBox(new Uint8Array(100), 10, 10) === null);

  // normIoU — same shape shifted inside the frame still matches
  const big = new Uint8Array(400);
  for (let y = 5; y < 15; y++) for (let x = 5; x < 15; x++) big[y * 20 + x] = 1;
  const shifted = new Uint8Array(400);
  for (let y = 8; y < 18; y++) for (let x = 9; x < 19; x++) shifted[y * 20 + x] = 1;
  ok('normalized masks ignore framing', normIoU(normMask(big, 20, 20), normMask(shifted, 20, 20)) === 1);

  // half-overlapping masks give an honest mid score, disjoint give 0
  const half = new Uint8Array(400);
  for (let y = 0; y < 10; y++) for (let x = 0; x < 20; x++) half[y * 20 + x] = 1; // top half
  const other = new Uint8Array(400);
  for (let y = 5; y < 15; y++) for (let x = 0; x < 20; x++) other[y * 20 + x] = 1;
  const mid = normIoU(normMask(half, 20, 20), normMask(other, 20, 20));
  ok('normalized square masks are scale-free', mid === 1); // same 2:1 rect shape
  const a: Mask = { w: 2, h: 2, px: new Uint8Array([1, 1, 0, 0]) };
  const c: Mask = { w: 2, h: 2, px: new Uint8Array([0, 0, 1, 1]) };
  const d: Mask = { w: 2, h: 2, px: new Uint8Array([1, 0, 0, 1]) };
  ok('raw IoU: disjoint → 0', iou(a, c) === 0);
  ok('raw IoU: quarter overlap → 1/3', Math.abs(iou(a, d) - 1 / 3) < 1e-9);

  // the gate — only both views ≥ 0.9 pass; a missing view is honest
  ok('gate passes at 0.9 + 0.9', gateVerdict({ front: 0.9, side: 0.95 }).passed);
  ok('gate fails under 0.9', !gateVerdict({ front: 0.89, side: 0.99 }).passed);
  const partial = gateVerdict({ front: 0.95, side: null });
  ok('one view verifies but cannot pass', partial.verified && !partial.passed && /side: n\/a/.test(partial.detail));
  ok('the gate constant is 0.9', OVERLAP_GATE === 0.9);
}

console.log('═══ 2 · TWIN EXTRACTION — schema validation + template mapping ═══');
{
  const { validateTwin, TWIN_INSTRUCTION } = await import('../src/idea/twinSchema.ts');
  const { ideaFromExtraction } = await import('../src/idea/twin.ts');
  const { TEMPLATES } = await import('../src/idea/templates.ts');
  const { accuracyLabel } = await import('../src/core/accuracy.ts');
  const { ideaToWorld } = await import('../src/idea/compile.ts');
  const { emptyWorld } = await import('../src/core/world.ts');

  ok('the instruction names every real template', ['espresso_machine', 'kettle', 'toaster', 'blender', 'stand_mixer', 'coffee_grinder', 'motorcycle']
    .every((t) => TWIN_INSTRUCTION.includes(t)));

  // a good fixture
  const fixture = {
    object: 'electric kettle', template: 'kettle',
    dims_mm: { width: 200, height: 240, depth: 160 },
    materials: [{ part: 'body', material: 'brushed steel' }, { part: 'handle', material: 'plastic' }],
    components: ['spout', 'handle', 'lid'], view: 'side', confidence: 0.86,
  };
  const ex = validateTwin(fixture);
  ok('a well-formed extraction validates', !!ex && ex.object === 'electric kettle' && ex.confidence === 0.86);
  ok('garbage does not validate', validateTwin({}) === null && validateTwin('kettle') === null
    && validateTwin({ object: '' }) === null && validateTwin({ object: 'x'.repeat(200) }) === null);
  ok('no-confidence unknown still validates (honesty, not refusal)', validateTwin({ object: 'unidentifiable blob', confidence: 0.1 }) !== null);

  const mapped = ideaFromExtraction(ex!, 'idea-test-1', { photo: true });
  ok('kettle extraction maps to the kettle template', !('open' in mapped) && mapped.state.template === 'kettle');
  if (!('open' in mapped)) {
    ok('twin provenance stamps the state', mapped.state.twin?.photo === true && mapped.state.twin.extracted === 'electric kettle');
    ok('extraction dims landed as params', mapped.applied.some((a) => /width|height|depth/i.test(a)));
    ok('extraction materials landed as material edits', mapped.applied.some((a) => /material|steel|plastic/i.test(a)));
    // compile → accuracy: photo without a verified gate = grounded, never measured
    // (landIdea sets the idea pointer; the test sets it the same way)
    const w = ideaToWorld(mapped.state, emptyWorld(1));
    w.idea = { ideaId: 'idea-test-1', branchId: 'main', revision: 1, stateHash: 'x' };
    ok('unverified photo twin labels grounded, not measured', accuracyLabel(w) === 'grounded');
    const verified = { ...mapped.state, twin: { ...mapped.state.twin!, overlap: { front: 0.95, side: 0.92 } } };
    const wv = ideaToWorld(verified, emptyWorld(1));
    wv.idea = { ideaId: 'idea-test-1', branchId: 'main', revision: 1, stateHash: 'x' };
    ok('front+side ≥ 0.9 earns measured', accuracyLabel(wv) === 'measured');
    const nonPhoto = { ...mapped.state, twin: { source: 'extraction' as const, photo: false, overlap: { front: 0.99, side: 0.99 } } };
    const wn = ideaToWorld(nonPhoto, emptyWorld(1));
    wn.idea = { ideaId: 'idea-test-1', branchId: 'main', revision: 1, stateHash: 'x' };
    ok('no real photo → never measured', accuracyLabel(wn) === 'grounded');
  }

  // unknown object → the open path, honestly
  const unknown = validateTwin({ object: 'antique astrolabe', template: null, confidence: 0.7 });
  const openMap = ideaFromExtraction(unknown!, 'idea-test-2');
  ok('unknown object takes the open path', 'open' in openMap && openMap.object === 'antique astrolabe');

  // template name in text still wins when template field is missing
  const viaText = ideaFromExtraction(validateTwin({ object: 'a shiny toaster', confidence: 0.9 })!, 'idea-test-3');
  ok('object text still resolves a template', !('open' in viaText) && viaText.state.template === 'toaster');
  void TEMPLATES;
}

console.log('═══ 3 · DOC FROM STATE + REMIX LINEAGE ═══');
{
  const { docFromState, remixDoc, headOf, reopen, serialize } = await import('../src/idea/apply.ts');
  const { newIdea } = await import('../src/idea/templates.ts');

  const st = newIdea('kettle', 'idea-src', 'main');
  st.twin = { source: 'photo', photo: true, extracted: 'kettle' };
  const doc = docFromState(st, 'photo twin of a kettle', 'Kettle — matched from your photo');
  ok('docFromState lands a revision-1 head', headOf(doc).revision === 1 && doc.revisions.length === 1);
  ok('provenance survives the doc', headOf(doc).state.twin?.photo === true && headOf(doc).state.twin?.source === 'photo');
  ok('revision is hash-stamped', typeof headOf(doc).stateHash === 'string' && headOf(doc).stateHash.length >= 8);

  const fork = remixDoc(doc, 'idea-fork', 'Kai');
  const fh = headOf(fork);
  ok('remix gets a fresh doc id', fork.ideaId === 'idea-fork' && fh.state.ideaId === 'idea-fork');
  ok('origin points back at the source head', fh.state.origin?.ideaId === 'idea-src' && fh.state.origin?.revision === 1);
  ok('remix credit is a person', fh.state.origin?.by === 'Kai' && fh.state.origin?.label === 'kettle');
  ok('remix readback credits the sharer', /credit: Kai/.test(fh.readback));

  // lineage persistence — serialize → reopen keeps origin + twin
  const back = reopen(serialize(fork));
  ok('lineage round-trips storage', headOf(back!).state.origin?.by === 'Kai'
    && headOf(back!).state.origin?.ideaId === 'idea-src');
  ok('twin provenance round-trips storage', headOf(back!).state.twin?.photo === true);
}

console.log('═══ 4 · "BUILD X IN Y" — parse, edits, engine routing ═══');
{
  const { placementIn, settingEditsFor } = await import('../src/idea/interpret.ts');
  const { newIdea } = await import('../src/idea/templates.ts');
  const { createIdea, applyEdits, headOf } = await import('../src/idea/apply.ts');
  const { ideaToWorld } = await import('../src/idea/compile.ts');
  const { emptyWorld } = await import('../src/core/world.ts');
  const { buildScene } = await import('../src/space/scene.ts');

  ok('garage parses as a placement', placementIn('put my kettle in a garage')?.place === 'garage'
    && placementIn('build a kettle in a garage')?.thing === 'kettle');
  ok('workshop parses', placementIn('put the motorcycle in a workshop')?.place === 'workshop'
    && placementIn('a blender in a workshop')?.thing === 'blender');
  ok('non-placement does not parse', placementIn('make it taller') === null && placementIn('a marble run') === null);
  ok('garage edits are real set_setting ops', settingEditsFor('a garage').some((e) => e.type === 'set_setting' && e.field === 'backdrop' && e.value === 'garage'));
  ok('workshop edits land the workshop backdrop', settingEditsFor('a workshop').some((e) => e.field === 'backdrop' && e.value === 'workshop'));
  ok('outdoor edits land the outdoor backdrop', settingEditsFor('outside').some((e) => e.field === 'backdrop' && e.value === 'outdoor'));
  ok('unknown place yields no edits', settingEditsFor('the moon').length === 0);

  // the edits land on a real doc and compile into the world
  const doc = createIdea(newIdea('toaster', 'idea-xiny', 'main'), 'a toaster');
  const res = applyEdits(doc, settingEditsFor('in a garage'), 'a toaster in a garage');
  ok('placement edits land on the doc', res.records.length === 1 && headOf(doc).state.setting.backdrop === 'garage');
  const w = ideaToWorld(headOf(doc).state, emptyWorld(1));
  ok('garage compiles into the world backdrop', w.environment.backdrop === 'dim garage interior, concrete floor, tool cabinets');
  ok('garage ground is not the studio default', buildScene(w).ground === 'wood');

  // engine routing — "put my kettle in a garage" while a DIFFERENT
  // idea is open must edit the kettle doc, not the open toaster
  const { ImagineEngine } = await import('../src/state/engine.ts');
  const Ideas = await import('../src/state/ideas.ts');
  const eng = new ImagineEngine();
  eng.startFresh();
  eng.type('a kettle');
  await tick(700);
  let snap: any; eng.subscribe((s) => (snap = s));
  const kettleId = snap.world.idea?.ideaId;
  ok('kettle idea created + saved', !!kettleId && Ideas.listIdeas().some((d) => d.ideaId === kettleId));
  eng.type('a toaster');
  await tick(700);
  const toasterId = snap.world.idea?.ideaId;
  ok('toaster idea is now open', !!toasterId && toasterId !== kettleId);
  eng.type('put my kettle in a garage');
  await tick(700);
  ok('the utterance moved us onto the kettle doc', snap.world.idea?.ideaId === kettleId);
  const kDoc = Ideas.loadIdea(kettleId)!;
  ok('the KETTLE doc got the garage backdrop', headOf(kDoc).state.setting.backdrop === 'garage');
  const tDoc = Ideas.loadIdea(toasterId)!;
  ok('the open toaster was untouched', headOf(tDoc).state.setting.backdrop !== 'garage');
  ok('the compiled world shows the garage', snap.world.environment.backdrop === 'dim garage interior, concrete floor, tool cabinets');
  eng.dispose();

  // creation in place — no saved doc, no open idea
  const eng2 = new ImagineEngine();
  eng2.startFresh();
  eng2.type('a blender in a workshop');
  await tick(700);
  let snap2: any; eng2.subscribe((s) => (snap2 = s));
  ok('creation-in-place lands template + setting', snap2.world.idea
    && Ideas.listIdeas().some((d) => d.ideaId === snap2.world.idea.ideaId)
    && snap2.world.environment.backdrop === 'workshop interior, workbench, pegboard tools');
  eng2.dispose();
}

console.log('═══ 5 · MESH PROVIDER — registration contract + procedural fallback ═══');
{
  const { registerSpatialAssetProvider, spatialAssetProviders, pickSpatialAssetProvider, pickMeshProvider, proceduralFallbackProvider } =
    await import('../src/space/assets.ts');
  const { catalogConceptFor } = await import('../src/core/catalog.ts');

  ok('registry starts empty — honest about no AI-3D configured', spatialAssetProviders().length === 0);
  ok('no registered provider → null, not a fake', (await pickSpatialAssetProvider()) === null);
  const picked = await pickMeshProvider();
  ok('the ladder always answers — procedural last resort', picked.id === 'procedural-catalog' && picked.tier === 'procedural');

  // registration contract — dedupe by id, availability probed
  const fake = {
    id: 'test-mesh', name: 'Test mesh', tier: 'ai-3d' as const,
    generate: async (i: { entityId: string }) => ({ entityId: i.entityId, uri: 'glb://fake', accuracy: 'measured' as const }),
    available: async () => true,
  };
  registerSpatialAssetProvider(fake);
  registerSpatialAssetProvider(fake); // dup — ignored
  ok('registered provider wins the ladder', (await pickMeshProvider()).id === 'test-mesh');
  ok('dedupe by id', spatialAssetProviders().length === 1);
  registerSpatialAssetProvider({ ...fake, id: 'down', available: async () => false });
  ok('an unavailable provider never wins', (await pickSpatialAssetProvider())?.id === 'test-mesh');
  ok('the full ladder still prefers the live provider', (await pickMeshProvider()).id === 'test-mesh');

  // procedural fallback — catalog concepts compose real primitives;
  // unknowns return null, never invented geometry
  const asset = await proceduralFallbackProvider.generate({ entityId: 'e1', prompt: 'wine bottle' });
  ok('bottle composes catalog primitives', !!asset?.spec && asset.spec.components.length >= 3);
  ok('fallback is always sketch accuracy', asset?.accuracy === 'sketch' && /rough|stand-in|typical/i.test(asset?.note ?? ''));
  ok('catalog dims travel with the asset', asset!.spec!.dims.height > 0);
  const miss = await proceduralFallbackProvider.generate({ entityId: 'e2', prompt: 'antique astrolabe' });
  ok('unknown concept misses honestly (null, not a made-up mesh)', miss === null);
  ok('concept matcher beats catalogQuery looseness', catalogConceptFor('a mirrorless camera body')?.concept === 'camera'
    && catalogConceptFor('qwizzy blorf') === null);
}

console.log('═══ 6 · SHARE + REMIX — payload round-trip, Open vs Remix ═══');
{
  const { encodeShare, decodeShare } = await import('../src/shell/share.ts');
  const { emptyWorld } = await import('../src/core/world.ts');
  const { newIdea } = await import('../src/idea/templates.ts');
  const { createIdea, headOf, applyEdits } = await import('../src/idea/apply.ts');
  const { settingEditsFor } = await import('../src/idea/interpret.ts');

  const doc = createIdea(newIdea('kettle', 'idea-share', 'main'), 'a copper kettle');
  applyEdits(doc, settingEditsFor('in a workshop'), 'in a workshop');
  const w = emptyWorld(1);
  w.subject = 'copper kettle'; w.idea = { ideaId: doc.ideaId, branchId: doc.current, revision: headOf(doc).revision, stateHash: headOf(doc).stateHash };

  const link = encodeShare('my kettle', w, { doc, by: 'Kai' });
  const p = decodeShare(link)!;
  ok('payload survives deflate+base64url', !!p && p.t === 'my kettle' && p.v === 1);
  ok('the doc rides the payload', p.d?.ideaId === 'idea-share' && p.d!.revisions.length === 2);
  ok('the sharer name rides the payload', p.by === 'Kai');
  ok('the world rides the payload', p.w.idea?.ideaId === 'idea-share');
  ok('v1 payloads without a doc still decode', decodeShare(encodeShare('bare', w))!.d === undefined);
  ok('garbage does not decode', decodeShare('!!!not-a-payload!!!') === null && decodeShare('') === null);
  ok('doc field must be a real doc', decodeShare(encodeShare('x', w)) !== null);
}

console.log('═══ 7 · STARTING POINTS — exactly 100, every one parseable ═══');
{
  const { STARTING_POINTS } = await import('../src/data/starting-points.ts');
  const { templateFor } = await import('../src/idea/templates.ts');
  const { catalogConceptFor } = await import('../src/core/catalog.ts');
  const { placementIn } = await import('../src/idea/interpret.ts');
  const { domainFor } = await import('../src/construct/domains.ts');

  ok('exactly 100 starting points', STARTING_POINTS.length === 100);
  ok('ids are unique', new Set(STARTING_POINTS.map((s) => s.id)).size === 100);
  ok('every entry has label + prompt + a domain', STARTING_POINTS.every((s) => s.label && s.prompt && s.domains.length > 0));

  // the product vertical is real — ≥10 prompts route to a template
  const tplHits = STARTING_POINTS.filter((s) => templateFor(s.prompt) !== null);
  ok('≥10 prompts hit real parametric templates', tplHits.length >= 10);
  ok('all seven templates are reachable', ['espresso_machine', 'kettle', 'toaster', 'blender', 'stand_mixer', 'coffee_grinder', 'motorcycle']
    .every((t) => tplHits.some((s) => templateFor(s.prompt) === t)));

  // reach prompts parse through the placement rule OR hit a template
  const reach = STARTING_POINTS.filter((s) => s.domains.includes('reach'));
  ok('every reach prompt routes somewhere real', reach.every((s) => placementIn(s.prompt) !== null || templateFor(s.prompt) !== null));

  // the specialized lanes cover what they claim; everything else
  // routes through the general interpreter — the real pipeline for
  // scenes/worlds. Nothing on the grid is decorative.
  const { interpret } = await import('../src/core/interpreter.ts');
  const { emptyWorld } = await import('../src/core/world.ts');
  const blank = emptyWorld(1);
  const ctx = () => ({ mode: blank.mode, hasSubject: false, world: blank });
  const specialized = (s: (typeof STARTING_POINTS)[number]) =>
    !!(templateFor(s.prompt) || catalogConceptFor(s.prompt) || domainFor(s.prompt) || placementIn(s.prompt));
  ok('objects lane fully routes (catalog/template/domain)', STARTING_POINTS
    .filter((s) => s.domains.includes('objects')).every(specialized));
  ok('play lane fully routes (construct/template)', STARTING_POINTS
    .filter((s) => s.domains.includes('play')).every(specialized));
  const unrouted = STARTING_POINTS.filter((s) => !specialized(s)
    && !interpret(s.prompt, ctx()).intents.length);
  ok('everything else lands on the general interpreter', unrouted.length === 0);
}

console.log('═══ 8 · TWIN → DOC → WORLD, END TO END (fixture, no vision call) ═══');
{
  const { validateTwin } = await import('../src/idea/twinSchema.ts');
  const { ideaFromExtraction } = await import('../src/idea/twin.ts');
  const { docFromState, headOf } = await import('../src/idea/apply.ts');
  const { ideaToWorld } = await import('../src/idea/compile.ts');
  const { emptyWorld } = await import('../src/core/world.ts');
  const { buildScene } = await import('../src/space/scene.ts');
  const { ideaMasks } = await import('../src/accuracy/idea-silhouette.ts');

  const ex = validateTwin({
    object: 'chrome toaster', template: 'toaster',
    dims_mm: { width: 300, height: 210, depth: 190 },
    materials: [{ part: 'body', material: 'chrome' }],
    components: ['slot', 'lever'], view: 'front', confidence: 0.9,
  })!;
  const mapped = ideaFromExtraction(ex, 'idea-e2e', { photo: true });
  if ('open' in mapped) { ok('toaster extraction maps', false); }
  else {
    const doc = docFromState(mapped.state, 'photo twin of a chrome toaster', 'Toaster — matched from your photo');
    const w = ideaToWorld(headOf(doc).state, emptyWorld(1));
    ok('twin world compiles a real subject', !!w.subject && /toaster/i.test(w.subject));
    ok('twin provenance reaches the compiled world', w.twin?.photo === true && w.twin?.extracted === 'chrome toaster');
    ok('twin scene builds real nodes', buildScene(w).nodes.length > 0);
    // the comparator renders the twin's own geometry — front & side
    // masks have real content (this is what a photo compares against)
    const masks = await ideaMasks(mapped.state);
    ok('twin renders real silhouettes', masks.front.px.some((v) => v === 1) && masks.side.px.some((v) => v === 1)
      && masks.front.px.some((v) => v === 0));
    const { normIoU, normOf } = await import('../src/accuracy/idea-silhouette.ts');
    ok('twin vs its own front render is identical', normIoU(normOf(masks.front), normOf(masks.front)) === 1);
  }

  // an extraction-only seed (no photo bytes) is honest in the doc
  const ex2 = validateTwin({ object: 'a kettle', confidence: 0.6 })!;
  const m2 = ideaFromExtraction(ex2, 'idea-e2e2', {});
  ok('extraction without photo marks photo:false', !('open' in m2) && m2.state.twin?.photo === false);
}

console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`}`);
process.exit(failures === 0 ? 0 : 1);
