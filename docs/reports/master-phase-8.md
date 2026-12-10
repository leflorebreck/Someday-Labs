# Master Phase 8 — Fashion and apparel: the garment as canonical spec

Gate (directive §13): a garment ask — "imagine a linen summer
dress" — lands a typed `GarmentSpec` on canonical world state:
fabric (fiber, weave, weight, stretch), fit measurements and
silhouette, every number carrying `'stated' | 'assumed'`
provenance. The garment renders in the live spatial view as real
loft/lathe geometry derived from the spec. Utterance edits are
typed (`garment-edit` intents through `applyIntents`); an edit
that can't land rejects with a reason and changes nothing. An
honest illustrative drape model rides the run/stale machinery —
stated-param edits auto-rerun and mark the prior record stale.
Proven by `scripts/phase8-tests.mts` (node identity harness) and
`scripts/phase8-check.mts` (browser journey, providers down)
inside a green `npm run verify` + `eval:quick`.

## 0. Proposed acceptance tests

`scripts/phase8-tests.mts` — five garment journeys, each an
opening utterance plus ten edits, all through the real
`interpret` → `applyIntents` path:

1. **The spec lands** — "imagine a linen summer dress" →
   `w.garment` set: `kind='dress'`, `fabric.fiber='linen'`
   (`stated`), gsm/stretch `assumed`, every fit measurement
   `assumed`; `subjectKind='object'`, `representation='object'`,
   `mode` stays `'idea'`; a baseline `sim.model==='garment'`
   run is recorded.
2. **Typed edits, not decoration** — the ten edits emit
   `garment-edit` intents: color, length (named + numeric +
   longer/shorter), fit (tighter/looser/stated cm), fabric
   (fiber swap, weight scale), silhouette. Each lands on
   `w.garment` fields with correct provenance flips.
3. **Zero drift** — `stateHash` / `stateVersion` /
   `designSignature` byte-identical across recalculation and
   replay; garment-edit clauses emit **no** `set-color`,
   `modify-entity`, `use-material`, `add-component`,
   `add-object`, `describe` or `sim-assume` intents — garment
   nouns can never spawn entities or descriptors.
4. **Honest rejections** — "longer sleeves" on a sleeveless
   dress, "tighter at the shoulders" on trousers: a narrative
   rejection event, `hash(w)` unchanged, zero intents landed.
5. **Runs + stale** — each landed edit records a new garment
   run and marks the previous one stale; `effectiveParams`
   reflect the spec (provenance flows into the run record).
6. **Preservation** — commit → further utterances → rewind
   restores the garment spec byte-identical.
7. **Cross-kind coverage** — dress, peacoat, trousers, knit
   sweater, evening gown: distinct silhouettes, sleeved vs
   sleeveless regions, inseam vs hem.
8. **No regression claims** — café/rocket/bottle journeys keep
   `w.garment` undefined and emit zero garment intents.

`scripts/phase8-check.mts` — the same core journey in a real
browser (dev server :5199, `/legacy`, providers mocked 503):
utterance → garment visible on the spatial canvas → edits → run
chips → reload persistence; screenshots to
`docs/screens/phase8/`.

## 1. What changed

### New files

- **`src/core/garmentSpec.ts`** (~690 lines) — the canonical
  model and its utterance surface. `GarmentSpec`: `kind`
  (19-kind `KINDS` table — dress/gown/coat/peacoat/trench/
  jacket/blazer/suit/shirt/blouse/top/sweater/cardigan/hoodie/
  skirt/pants/jeans/shorts/kimono/jumpsuit/vest — each with a
  default silhouette, sleeve presence and a size-M measurement
  base), `fabric` (fiber, weave, gsm, stretch %, sheen, named-
  cloth provenance), `fit` (per-region `{cm, source}` measures),
  `color`, `details` (collar/hood/buttons/train…), `notes`
  carrying the honesty lines. `garmentDraftFromText` parses an
  opening ask into a full spec — guards refuse "a boutique with
  dresses" (a shop) and "a dress shop" (a store). `FABRICS`
  (~30 named cloths with real gsm/weave/stretch ranges),
  `WEIGHT_WORDS`, `LENGTH_NAMES`, `SILHOUETTES`, `REGION_WORDS`,
  `REGION_BOUNDS` clamps. `garmentEditsFromText` produces the
  seven typed `GarmentEdit`s — length / sleeve / fit / fabric /
  color / detail / silhouette (with `garmentKind` for "turn it
  into a pencil skirt"). `applyGarmentEdit` returns
  `{spec}|{error}` — clamps to `REGION_BOUNDS`, and rejects
  honestly ("a sleeveless gown has no sleeves — say 'add
  sleeves' first"). `drapeOf` derives the 0–1 drape index from
  gsm, weave, stretch and silhouette → four classes
  (structured/crisp/fluid/flowing).
- **`src/sim/garment.ts`** — the `garment` FeasModel. The spec
  IS the parameter set: `extendVars` maps gsm, stretch and
  every fit region to vars with `wasStated` provenance, so the
  run record's assumption column carries spec honesty for free.
  `evaluate` records the drape index + class, a movement line,
  an estimated cloth mass (mean circumference × length × gsm),
  ease at waist against an assumed size-M body, and sleeve
  length. Fidelity: `illustrative drape read — an approximation
  from fabric weight, weave and silhouette, not a fit check`.
- **`src/space/garment.ts`** — `garmentParts`/`garmentMaterial`:
  the spec → loft/lathe parts. A torso loft reads
  shoulder/chest/waist/hip; the skirt loft flares to the hem
  sweep and lifts off the floor by the stated length; sleeves
  become tube lofts when the kind carries them; a collar stand
  bases the form. `texture:'fabric'` material from the cloth's
  sheen; `spec.color` tints it. `scene.ts` (committed with the
  S4 merge) routes the subject node to this builder when
  `w.garment` exists.
- **`scripts/phase8-tests.mts`** — the 551-check node gate
  (below).
- **`scripts/phase8-check.mts`** — the browser journey.

### Modified

- **`src/core/types.ts`** — `garment?: GarmentSpec` on
  `ImaginationState`; `'garment'` + `'garment-edit'` intents
  (the latter carries the typed `GarmentEdit`).
- **`src/core/operations.ts`** — `garment` → `create`,
  `garment-edit` → `modify` (exhaustive switch).
- **`src/core/world.ts`** — `FACET` entries; `garment` reducer:
  baseline `recordSim(runScenario(w, persistedParamSpecs(w),
  'baseline'))`, sets `mode`/`representation`, narrative event;
  `garment-edit` reducer: `applyGarmentEdit` → the note drives
  the shared auto-rerun path; a reject pushes a narrative event
  and changes nothing; subject swap clears `w.garment`; the
  `garment` modelId joins the allowlist.
- **`src/core/interpreter.ts`** — a `garmentEditKinds` claim
  block early (mirrors `spaceEditKinds`): when `w.garment`
  exists, `garmentEditsFromText` runs first and every claimed
  kind stands the generic rules down — so "tighter at the
  waist" emits `garment-edit` only, never `set-location` or
  `describe`. Creation claim sits after the business block,
  gated on `!spaceEditKinds.size && !spaceClaimed &&
  !garmentEditKinds.size`; the filler `add-object` path skips
  garment nouns (`GARMENT_TAIL`).
- **`src/sim/run.ts`** — `garmentModel` registered in `MODELS`,
  `SIM_CAPABILITIES` (`drape-read`, `fit-estimate`),
  `MODEL_LIMITS` (illustrative-only warning),
  `autoRerunParams`. **New `FeasModel.depExtra` hook**: the
  dependency signature now covers `params + part transforms +
  model-declared extras`. The garment model declares the whole
  spec — silhouette, weave, sheen, color and details move the
  answer without touching a param, and a run that still matched
  its old signature after such an edit would be lying.
- **`src/sim/compare.ts`** — `METRIC_LABELS` for the garment
  read: drape index, cloth mass, ease at waist, hem/length/
  sleeve cm, gsm, stretch — so `vs.deltas` and `compareRows`
  label garment runs in the person's units.
- **`src/domains/registry.ts`** — `fashion_apparel` simulations
  `['generic']` → `['garment', 'generic']`.
- **`scripts/verify.mts`** — `phase8` step registered.

## 2. Bars and scenarios

| Bar | Result | Evidence |
|---|---|---|
| Garment ask → typed spec, not a room/envelope | ✓ | `design a linen summer dress` → `w.garment`, `kind:'dress'`, `subjectKind:'object'`, `space` unset; browser run confirms |
| Every number carries stated/assumed provenance | ✓ | fabric `stated` when named; derived gsm/stretch `assumed`; all fit regions `assumed` until stated — 551-check harness asserts per field |
| Typed edits via `applyIntents`, zero drift | ✓ | 50 edits across 5 journeys — every one `garment-edit`-only; no `set-color`/`modify-entity`/`add-object`/`describe`/`sim-assume`/`set-location` |
| Honest rejections change nothing | ✓ | "longer sleeves" on a sleeveless dress/gown, "tighter at the shoulders" on trousers — rejection event, hash unchanged, no run |
| Edit → auto-rerun → stale record | ✓ | `depExtra` makes the spec a model input; every landed edit records a run and stales the prior depSignature |
| Run records carry the five fields + label | ✓ | inputs/assumptions/outputs/uncertainty/limitations + `fidelity:'illustrative…'` asserted on every run |
| Determinism / hash stability | ✓ | same input → byte-identical run; `stateHash`/`stateVersion`/`designSignature` stable across recalc + JSON round-trip |
| Preservation | ✓ | commit → edits → rewind restores the spec hash-exact |
| Non-garment worlds unaffected | ✓ | café / rocket / "a boutique with dresses" gain no `w.garment` |

**`scripts/phase8-tests.mts` (551/551, node).** Five journeys:
linen dress, heavyweight wool peacoat, tailored wool trousers,
chunky knit sweater, silk evening gown — 10 edits each covering
every edit kind: named lengths ("make it floor length",
"make it tea length"), relative ops ("tighter at the waist",
"looser through the hips", "a fuller skirt", "slimmer legs",
"make the hem tighter"), stated numbers ("the waist is 80cm",
"the inseam is 80cm", "the hem sweep is 240cm"), fabric swaps
("switch to silk/cashmere/stretch cotton/merino wool/chiffon"),
weight scales ("make the fabric heavier", "lighter knit",
"more fluid", "more structured"), color, silhouette
("make it oversized", "crop it"), details ("give it a hood /
train", "remove the hood"), sleeve add/remove/length with
rejects where the kind has none. Scene checks assert real loft
geometry per kind (sleeve lofts only where the spec carries
them; hems above the floor). Cross-cutting: silk reads more
fluid than heavy wool (1.0 vs 0.40 index).

**`scripts/phase8-check.mts` (browser, providers mocked 503).**
`design a linen summer dress` → spec lands (drape `flowing
0.92`); `make the skirt longer` → length 100→110cm, run 2,
run-1 depSignature differs; `switch to wool crepe` → fiber +
gsm move; `tighter at the waist` → 82→78; `the waist is 80cm`
→ 80 `stated`, run 5, ease +4cm; `longer sleeves` → honest
rejection, zero mutation, no run; `compare the runs` → `vs`
deltas on record naming real metrics ("waist 78 cm → 80 cm
changed"); reload → crepe dress + 5 runs restored. Zero page
errors, zero provider requests.

## 3. Screenshots

`docs/screens/phase8/` — `dress.png` (the lofted linen dress on
its stand + the drape card), `longer.png`, `crepe.png`,
`waist.png`, `compare.png`, `reloaded.png`.

## 4. Top failures, ranked

1. **`depSignature` didn't cover the spec (fixed).** Params +
   part transforms were the whole signature — a color,
   silhouette or detail edit changed the spec (and for
   silhouette, the drape answer itself) while the prior run
   stayed "current". Fixed with `FeasModel.depExtra`: the
   garment model declares the whole spec an input.
2. **Ungrouped alternation in the fit-set regex (fixed).**
   `(?:the\s+)?hips?|seat\s*is…` — the `|` split outside the
   number group, so "the hip is 104cm" bound `cm:null` and
   applied `NaN` to the spec. Grouped; the harness now asserts
   the stated number lands.
3. **"make it oversized" emitted `describe` (fixed).** The
   silhouette guard's `/size/` matched inside "over**size**d"
   and suppressed the whole edit. Now `\bsize\b`.
4. **Bare "coat" fell back to 'dress' (fixed).** `KIND_ALIASES`
   had the compounds but not the noun itself — a heavy wool
   coat became an a-line dress and read 'fluid'. Alias added
   (generic entries first so 'trench coat' still wins); the
   crisp band widened to 0.55 so a 300 gsm tailored blazer
   reads 'crisp', not 'fluid'.
5. **"tighter at the waist" leaked `set-location` (fixed).**
   `extractLocation` claimed 'waist' as a place — gated behind
   `!garmentEditKinds.size`.
6. **Named-fabric numbers looked stated (fixed).** "switch to
   silk" marked the table-derived gsm/stretch `stated`. The
   fabric edit now carries `gsmSource`/`stretchSource` — the
   fiber is stated, the table figures stay `assumed`.
7. **Remaining gaps (not fixed, scoped):**
   - The `.cmp` compare view pairs **trajectory** runs only —
     garment runs carry the honest `vs` record but have no
     visible compare surface. The BusinessPanel solved this
     for the ledger; the garment wants the same treatment.
   - "how heavy is it" emits zero intents — there's no
     question lane for garment attributes (the mass estimate
     exists in the run's outcomes, unreachable by voice).
   - **Pre-existing working-tree regression (not this
     phase):** the uncommitted `src/core/worldmodel.ts` hunk
     adds `cit(?:y|ies)` to `WORLD_ANCHOR`, so the world lane
     claims "a city in 2100" as a settlement ask and the
     `set-era` never lands — acceptance's `city becomes the
     subject` fails (verified: passes at `d636e2b`'s
     interpreter). Owned by the S4/world-lane slice; left
     untouched per the boundary.

## 5. Model calls per lane

Zero — drape is a closed-form illustrative read, the parser is
rules, the browser probe stubs providers to 503.

## 6. Decisions made, and why

- **Drape is illustrative, never verified tailoring.** The
  drape read is an approximation from fabric weight, weave and
  silhouette — the model's fidelity line says so, and the spec
  carries approximation notes. Measurements default `assumed`
  on a size-M base; the moment the person states a number it
  flips `stated`.
- **The spec is a model input, not a side-channel.** Params
  alone can't express what a silhouette or color change does
  to the read, so `depExtra` puts the entire spec inside the
  dependency signature. An edit that changes the spec stales
  the run — always, no exceptions.
- **Rejects are loud and free.** An edit that can't land
  (sleeves on a sleeveless kind, a region the kind doesn't
  carry) returns a named reason + a suggested fix ("say 'add
  sleeves' first") and changes nothing — hash-identical, no
  run recorded.
- **The renderer is a display-stand form, not a body.** The
  scene draws the garment's own geometry — bodice loft, skirt
  loft at the hem sweep, sleeve tubes, collar stand — not a
  mannequin silhouette. Provenance shows in geometry: assumed
  vs stated measures both shape the same loft, the spec is the
  only source.
- **Named cloth carries its own honesty split.** The fiber is
  stated ("switch to silk"), the gsm/stretch pulled from the
  fabric table is `assumed` — `gsmSource`/`stretchSource`
  fields keep the two provenances apart inside one edit.
- **Garment claims yield to space and business.** Creation is
  gated behind `spaceClaimed` and the biz lane; "a boutique
  with dresses" stays a shop, "a dress shop" stays a store —
  the guards sit in `garmentDraftFromText`, not the
  interpreter, so the rule travels with the parser.

## 7. Questions for the founder

1. **Drape-plausibility sign-off.** The read is a four-class
   illustrative index (structured/crisp/fluid/flowing) off gsm
   + weave + stretch + silhouette — silk gown 1.0 flowing,
   heavy wool coat 0.40 crisp. Every record says
   "illustrative, not a fit check". Is that honesty bar
   sufficient for this phase, or do we want a swatch-calibrated
   read before shipping the number?
2. **Panel or no panel?** The ledger got `BusinessPanel`
   (tiers, costs, run strip with stale marks). The garment
   today shows the generic `SimCard` — the run strip and
   compare view are trajectory-only, so a garment's run ledger
   is canonical but not visible. A `GarmentPanel` (measurement
   table with provenance chips + run strip) is the missing
   surface — build it?
3. **Display-stand or worn?** The render is a dressmaker-form
   loft — no body, no motion drape. Is that the intent for the
   garment phase, or does a later phase put it on a figure?

## 8. Proposed next step

**A `GarmentPanel` + question lane.** The spec and run ledger
are canonical but under-surfaced: a measurements table with
stated/assumed chips, the drape read, a run strip with stale
marks (the BusinessPanel pattern), and a voice lane for
"how heavy is it" / "how does it hang" that answers from the
recorded outcomes. That's the difference between the garment
being *true* and being *visible*.
