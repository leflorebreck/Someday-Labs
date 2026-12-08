# Master Phase 3b — Reach: photo→twin, "build X in Y", share/remix, MeshProvider, 100 starting points

The reach half of the product-vertical phase: taking the idea engine
out of the studio — a real photo seeds a twin, an idea lands in a
named setting, a link carries a remixable doc, and the mesh-provider
seam finally has a real registration contract with an honest floor.

## 1. What changed

### Photo → twin (the vision lane)

- `src/idea/twinSchema.ts` (new, self-contained — importable by
  `vite.config.ts`'s nodenext program): `TwinExtraction` wire schema,
  `TWIN_INSTRUCTION` (names all seven real templates), `validateTwin`
  — the only gate from model output into idea state. Garbage → null →
  honest refusal, never a fabricated twin.
- `src/idea/twin.ts` (new): `ideaFromExtraction` maps a validated
  extraction onto a template — dims → `set_param` (absolute mm only;
  proportions never invent scale), materials → `set_material` through
  the declared part graph, absent components → `swap_part: none` where
  a variant declares it. Everything goes through `applyEdit`, so only
  template-honest values land; rejects surface in `notes`. Unknown
  objects return `{ open: true }` → the MeshProvider ladder.
- `vite.config.ts` — `POST /api/imagine/twin`: data-URL photo in →
  `llmText` with `images[]` on the EVAL lane → validated `{extraction}`
  out. 24MB body cap, 14MB image cap, 20-call session budget,
  content-hash cache, one retry. 503 when no credential, 502 when the
  extraction fails validation (raw dump at `/tmp/twin-fail.json`).
- `src/accuracy/idea-silhouette.ts` (new): the verification gate —
  DOM-free front/side silhouettes of the twin's OWN compiled geometry
  through the same `worldTriangles`/`trisMask` machinery the accuracy
  harness uses; normalized (content-crop → square-pad → resample)
  masks so framing can't lie; `maskFromRGBA` handles transparent
  renders AND ordinary photos (Otsu + border polarity). The gate:
  both available views ≥ 0.9 IoU → verified.
- `engine.twinFromPhoto(dataUrl)` — fetch → validate → seed a doc via
  `docFromState` (twin provenance stamped) → decode the photo in the
  browser → silhouette gate → `landIdea`. Every failure is an honest
  hint (service unreachable / can't twin this object / gate scores
  reported). `measured` is earned, never assumed.
- Wired into both pointer pipelines: `Workspace.tsx` (drop on
  viewport or camera toolbar button → file picker) and `App.tsx`
  (drop anywhere + ◈ button beside the orb).

### Accuracy honesty

`accuracyLabel` (core/accuracy.ts): an idea world is `measured` ONLY
when `w.twin.photo` AND front+side overlap ≥ 0.9 — a real photo that
passed the gate. Photo without verification → `grounded`; extraction
without photo bytes → `grounded` even with perfect overlap (there was
no real reference); ordinary ideas stay `makeable`. `w.twin` /
`w.remix` stamped on the compiled world (`compile.ts`) from
`IdeaState.twin` / `IdeaState.origin`.

### "Build X in Y" placement

- `interpret.ts`: `BACKDROP_WORDS` += garage / workshop / outdoor
  (backdrop ids extended in `types.ts` with real prompt strings);
  `settingEditsFor(place)` — a place phrase → typed `set_setting`
  edits (surface / backdrop / lighting); `placementIn(text)` splits
  verb and bare forms ("put my kettle in a garage", "a blender in a
  workshop") into `{thing, place, verb}`.
- `engine.placeIdea` — runs BEFORE `sayToIdea` in the ladder so an
  utterance naming a different doc isn't swallowed as an edit on the
  open idea: named saved doc → `applyEdits` on THAT doc (falls back
  to `sayToIdea` when it names the open idea); named template →
  create + place in one commit; unknown place or thing → fall through
  honestly. `findIdeaDoc` shares resolveIdeaReference's matching.
- `scene.ts groundFor` reads backdrops too — garage/workshop → wood
  floor, outdoor → street, so "a kettle in a garage" doesn't sit on a
  studio sweep.

### Share + remix lineage

- `share.ts` payload v1+ carries the idea doc `d` (full revision
  graph) and the sharer's name `by`; a malformed doc field can never
  break the world payload.
- `apply.ts` — `remixDoc(src, newId, by)`: fresh doc id, revision-1
  head via `docFromState`, `origin = {ideaId, branchId, revision, by,
  label}` pointing back at the source head. `docFromState(state,
  sourceText, readback)` seeds pre-built state (twin and remix lanes)
  with a hash-stamped revision 1 — no prompt re-parsing.
- `ShareView.tsx` — two honest actions: **Open a copy** (snapshot as
  shared) vs **Remix** (fork the doc with lineage credit, `w.remix`
  stamped, "— credit: Kai" in the readback, lands in your library).
- `Workspace.share()` embeds the live doc + `identity().name`;
  `Library.tsx` cards show `remix of {by}` and `photo twin` chips.

### MeshProvider registration + procedural fallback

`src/space/assets.ts` rewritten around the registration contract:
`registerSpatialAssetProvider(p)` (dedupe by id) → `pickMeshProvider()`
prefers a registered + availability-probed provider and always falls
back to `proceduralFallbackProvider` — composes real catalog
primitives via `catalogConceptFor` (new loose matcher in
`core/catalog.ts`), always `sketch` accuracy, always a labeled
stand-in note, `null` for concepts the catalog doesn't cover. No
external calls; `pickSpatialAssetProvider()` still returns `null`
honestly when nothing is registered.

### Starting points

`src/data/starting-points.ts` — exactly **100** `{id, label, prompt,
domains[]}` entries across products (14, every one hitting a real
template — all seven reachable), objects (catalog), play (construct
domains), spaces, worlds, vehicles, reach ("X in Y" + new backdrops).
`Home.tsx` gains an "A hundred starting points" lane with a domain
filter; every prompt runs the actual pipeline.

### Boundary amendments (ADR-0004)

- `accuracy` +`idea` — the twin comparator measures an idea's
  compiled world (direction stays downward).
- `state` +`accuracy` — the engine runs the gate inline.
- `data` layer added (static curated content); `shell` +`data`.

## 2. Verification

- `scripts/phase3b-tests.mts` (new, **87 checks, all pass**) —
  silhouette math (normalization, IoU, the 0.9 gate incl. one-view-
  verifies-but-can't-pass), extraction schema + template mapping,
  accuracy labels (grounded/measured honesty), docFromState + remix
  lineage + storage round-trip, placement parse → doc edit → compiled
  backdrop → engine routing (different-doc edit does NOT touch the
  open idea; creation-in-place), provider registration/ladder/
  labeling, share payload round-trip, 100-starting-points contract
  (count, unique ids, ≥10 template hits, every prompt routes to a
  real lane), end-to-end twin→doc→world→silhouette.
- `npm run verify` — **green**: boundaries (23 layers), smoke,
  acceptance, build (tsc + vite), lint, copylint, contrast, firstlight.
- `npm run eval:quick` — **152 pass · 0 fail** (2 not_measurable,
  20 not_run — unchanged baseline, all render-layer judge items).

## 3. Honest gaps

- **The vision lane is unverified against a real photo.** One Gemini
  probe (single call, per constraint): the credential is authorized —
  the 402 quota block is gone — but the API rejected the probe's
  synthetic 8×8 test image (`HTTP 400 Unable to process input
  image`), so no real extraction was observed. Everything downstream
  of `validateTwin` is fixture-verified (the same code path the
  endpoint feeds), but the model's actual output format on real
  photos should be confirmed once quota/verification budget allows —
  the wire is prompt → `llmText(images)` → `validateTwin`, and the
  validator is the honest gate either way.
- The silhouette gate runs in-browser (canvas decode) and only scores
  views the photo supports — a single front-view photo verifies but
  cannot pass the 0.9 both-views gate, by design.
- Disk was 100% full during verification (user's machine, not the
  repo) — cleared only tsx/node caches; if probes or evals write
  `/tmp` artifacts, expect sporadic ENOSPC until space is freed.
