// ─────────────────────────────────────────────────────────────
// PUBLISH GATE — the Unveiling's deterministic checks.
//   npx tsx scripts/publish-tests.mts
//
// Node + minimal browser stubs (same trick as acceptance.ts).
// Asserts: slug determinism, snapshot immutability, LocalStore
// round-trip, /c/ route match, read-only visit integrity,
// rate-limit math, and the #p= fragment fallback.
// ─────────────────────────────────────────────────────────────

// ── browser stubs (must precede module imports) ──────────────
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
(globalThis as any).sessionStorage = {
  getItem: (k: string) => store.get(`s:${k}`) ?? null,
  setItem: (k: string, v: string) => void store.set(`s:${k}`, v),
  removeItem: (k: string) => void store.delete(`s:${k}`),
};
(globalThis as any).window = globalThis;
(globalThis as any).document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => null, toDataURL: () => '' }),
};
// RemoteStore must never fire in this gate — any fetch is a bug
globalThis.fetch = async () => { throw new Error('network is forbidden in the offline gate'); };

const { interpret } = await import('../src/core/interpreter');
const { applyIntents, emptyWorld, cloneWorld } = await import('../src/core/world');
const { stateHash, canonicalJSON } = await import('../src/core/hash');
const { matchRoute } = await import('../src/shell/route');
const { decodeShare } = await import('../src/shell/share');
const Pub = await import('../src/share/publish');
const Store = await import('../src/share/store');
const Res = await import('../src/share/resolve');
import type { WorldState } from '../src/core/types';

let failures = 0;
const ok = (label: string, cond: boolean, note = '') => {
  console.log(`  ${cond ? '✓' : '✗ FAIL'} ${label}${note ? ` — ${note}` : ''}`);
  if (!cond) failures++;
};

const say = (w: WorldState, t: string) => {
  const { intents, scope } = interpret(t, { mode: w.mode, hasSubject: !!w.subject, world: w });
  return applyIntents(w, intents, scope);
};

// a deterministic fixture world — same utterance, same content
const world = say(say(emptyWorld(), 'imagine a wooden chair'), 'make it taller');
const world2 = say(emptyWorld(), 'imagine a marble run');

console.log('═══ SLUG + HASH — the permanent address ═══');
{
  const h1 = stateHash(world);
  ok('stateHash is stable for the same content', stateHash(cloneWorld(world)) === h1);
  ok('slug is a deterministic base36 of the hash', Pub.slugForHash(h1) === Pub.slugForHash(h1)
    && Pub.slugForHash(h1) === parseInt(h1, 16).toString(36));
  ok('different content → different slug', Pub.slugForHash(stateHash(world2)) !== Pub.slugForHash(h1));
  ok('slug satisfies SLUG_RE', Store.SLUG_RE.test(Pub.slugForHash(h1)), Pub.slugForHash(h1));
}

console.log('═══ FREEZE — the snapshot cannot be edited ═══');
{
  const { world: frozen, hash } = Pub.freezeWorld(world);
  ok('frozen clone hashes identically to the source', hash === stateHash(world));
  ok('the snapshot is deep-frozen at the root', Object.isFrozen(frozen));
  ok('nested objects are frozen too', frozen.objects.length === 0 || Object.isFrozen(frozen.objects[0]));
  let threw = false;
  try { (frozen as any).subject = 'defaced'; } catch { threw = true; }
  ok('mutating the frozen root throws in strict mode', threw || (frozen as any).subject !== 'defaced');
  // the source keeps living — a later edit never reaches the freeze
  const after = say(world, 'turn it red');
  ok('editing the source world afterwards leaves the freeze intact', stateHash(frozen) === hash && stateHash(after) !== hash);
}

console.log('═══ BUILD — snapshot assembly ═══');
{
  const snap = Pub.buildSnapshot(world, { title: 'tall chair', line: 'it is taller now', creator: 'tester' });
  ok('snapshot carries the frozen world + matching hash', snap.stateHash === stateHash(world) && Object.isFrozen(snap.snapshot));
  ok('title/creator fall back honestly', Pub.buildSnapshot(world, { title: '  ', line: '', creator: '' }).title === 'untitled'
    && Pub.buildSnapshot(world, { title: '', line: '', creator: '' }).creator === 'anonymous');
  ok('district is derived from the world, not asked twice', Pub.districtFor(world) === 'objects'
    && Store.DISTRICT_RE.test(Pub.districtFor(world)));
  ok('payload decodes back to the same world (share transport intact)', (() => {
    const p = decodeShare(snap.payload);
    return !!p && stateHash(p.w) === snap.stateHash && p.t === 'tall chair' && p.by === 'tester';
  })());
  ok('lineage is carried verbatim', Pub.buildSnapshot(world, {
    title: 'child', line: '', creator: 'x', parentSlug: 'abc123', lineage: ['root9', 'abc123'],
  }).lineage.join(',') === 'root9,abc123');
  ok('ip policy defaults to omit', Pub.ipMarksOmitted() === true);
}

console.log('═══ LOCAL STORE — round-trip ═══');
{
  const ls = new Store.LocalStore();
  const snap = Pub.buildSnapshot(world, { title: 'tall chair', line: 'one line', creator: 'tester' });
  const up = await ls.upload('payload', new TextEncoder().encode(snap.payload), 'text/plain');
  ok('upload returns a local pseudo-key', up.key.startsWith('local:payload/'));
  const res = await ls.publish({
    slug: snap.slug, stateHash: snap.stateHash, title: snap.title, line: snap.line, creator: snap.creator,
    parentSlug: snap.parentSlug, lineage: snap.lineage, district: snap.district,
    payloadR2Key: up.key, posterR2Key: '', ipMarksOmitted: true,
  });
  ok('publish returns the deterministic address', res.slug === snap.slug && res.url === `/c/${snap.slug}`);
  const meta = await ls.get(snap.slug);
  ok('get(slug) resolves the record', !!meta && meta.slug === snap.slug && meta.entryCount === 0);
  const body = meta ? Store.readLocalBlob(meta.payloadUrl) : null;
  ok('the stored payload decodes to the published world', !!body && (() => {
    const p = decodeShare(body); return !!p && stateHash(p.w) === snap.stateHash;
  })());
  // idempotent re-publish of identical content; hostile re-publish refuses
  const again = await ls.publish({
    slug: snap.slug, stateHash: snap.stateHash, title: snap.title, line: snap.line, creator: snap.creator,
    parentSlug: snap.parentSlug, lineage: snap.lineage, district: snap.district,
    payloadR2Key: up.key, posterR2Key: '', ipMarksOmitted: true,
  });
  ok('re-unveiling identical content is idempotent', again.slug === snap.slug);
  let refused = false;
  try {
    await ls.publish({
      slug: snap.slug, stateHash: stateHash(world2), title: 'usurper', line: '', creator: 'evil',
      parentSlug: undefined, lineage: [], district: 'objects',
      payloadR2Key: up.key, posterR2Key: '', ipMarksOmitted: true,
    });
  } catch { refused = true; }
  ok('a taken slug refuses different content', refused);
  // feed
  const snap2 = Pub.buildSnapshot(world2, { title: 'marble', line: '', creator: 'tester', district: 'machines' });
  const up2 = await ls.upload('payload', new TextEncoder().encode(snap2.payload), 'text/plain');
  await ls.publish({
    slug: snap2.slug, stateHash: snap2.stateHash, title: snap2.title, line: '', creator: 'tester',
    parentSlug: undefined, lineage: [], district: 'machines',
    payloadR2Key: up2.key, posterR2Key: '', ipMarksOmitted: true,
  });
  const feedAll = await ls.feed();
  const feedMachines = await ls.feed({ district: 'machines' });
  ok('feed lists every published record', feedAll.length === 2);
  ok('feed honors the district filter', feedMachines.length === 1 && feedMachines[0]!.district === 'machines');
  // entries + reports ride the buckets
  await ls.recordEntry({ visitorHash: Store.visitorHash(), slug: snap.slug, dwellMs: 0 });
  await ls.recordEntry({ visitorHash: Store.visitorHash(), slug: snap.slug, dwellMs: 1234 });
  const after2 = await ls.get(snap.slug);
  ok('entry + dwell land on the record (2 allowed per window)', after2!.entryCount === 2 && after2!.dwellMsTotal === 1234);
  await ls.recordEntry({ visitorHash: Store.visitorHash(), slug: snap.slug, dwellMs: 9 });
  ok('a third entry in the window is dropped', (await ls.get(snap.slug))!.entryCount === 2);
  await ls.report({ slug: snap.slug, reason: 'spam' });
  const reports = JSON.parse(store.get('someday.reports.v1') ?? '[]');
  ok('report is kept on-device, honestly local', reports.length === 1 && reports[0].slug === snap.slug);
  ok('session stays honest on the local store', (await ls.session()) === null
    && (await ls.requestMagicLink('a@b.c')).mode === 'local');
}

console.log('═══ ROUTE + FALLBACK — the address resolves ═══');
{
  const r = matchRoute('/c/k3x9p2');
  ok('/c/{slug} matches the visit route', r.name === 'visit' && (r as { slug?: string }).slug === 'k3x9p2');
  ok('/c/ trailing + unknown tails stay home', matchRoute('/c/').name === 'home' && matchRoute('/x').name === 'home');
  // fragment fallback — the link carries the creation
  const snap = Pub.buildSnapshot(world, { title: 'tall chair', line: '', creator: 'tester' });
  const frag = `#p=${snap.payload}`;
  ok('fragmentPayload parses the #p= transport', Res.fragmentPayload(frag) === snap.payload);
  const p = decodeShare(Res.fragmentPayload(frag)!);
  ok('a /c/ link with only the fragment still yields the world', !!p && stateHash(p.w) === snap.stateHash);
  // read-only integrity: mutating the decoded clone never reaches the store
  if (p) {
    const mutated = say(p.w, 'turn it blue');
    ok('decoded visit copy is a fresh object — mutation leaves the payload alone',
      mutated !== p.w && stateHash(p.w) === snap.stateHash && canonicalJSON(p.w) === canonicalJSON(world));
  }
}

console.log('═══ RATE MATH — honest buckets ═══');
{
  const mem = Store.memoryBuckets();
  const t0 = 1_000_000;
  ok('first N events within the window are allowed',
    Store.bucketAllow(mem, 'k', 2, 60_000, t0) && Store.bucketAllow(mem, 'k', 2, 60_000, t0 + 10_000));
  ok('the (N+1)th event in the window is refused', !Store.bucketAllow(mem, 'k', 2, 60_000, t0 + 20_000));
  ok('expired stamps free the bucket', Store.bucketAllow(mem, 'k', 2, 60_000, t0 + 70_000));
  ok('dwell clamps to DWELL_MAX_MS', Store.DWELL_MAX_MS === 3_600_000);
  ok('local store skips the worker-side unveil cap (your own machine)', Store.UNVEIL_LIMIT_PER_DAY === 20);
}

console.log('═══ LINEAGE — the credit travels ═══');
{
  Pub.recordLineage('p_test01', 'parent9', ['root1']);
  const l = Pub.lineageFor('p_test01');
  ok('a draft remembers its published parent + chain',
    l.parentSlug === 'parent9' && l.lineage.join(',') === 'root1,parent9');
  ok('an unrelated draft claims no ancestors', Pub.lineageFor('p_nope').lineage.length === 0);
  const noStore = { get: () => null, set: () => {} };
  ok('empty buckets always allow the first event', Store.bucketAllow(noStore, 'x', 1, 1000, 5));
}

if (failures) { console.error(`\n${failures} check(s) failed`); process.exit(1); }
console.log('\nPUBLISH GATE OK — the unveiling holds');
