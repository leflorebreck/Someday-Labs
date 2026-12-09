# Master Phase 7 — Business systems: the ledger as first-class state

Gate (directive §13): **Scenario 4** — "Create a café business
model with three pricing tiers and let me adjust operating costs"
lands a typed `BusinessModel` on canonical world state — tiers,
cost lines, provenance on every number — runs a deterministic
closed-form ledger on the same run/stale/compare machinery the
rocket and chair already hold, and lets every utterance edit
(rent, whole-ledger cost scaling, tier add/remove) auto-rerun
with the first record honestly staled. Proven by
`scripts/phase7-tests.mts` (**113 checks, 0 failures** in node)
and `scripts/phase7-check.mts` (the full browser journey, run
ledger visible, providers down) inside a green `npm run verify`
+ `eval:quick` (**152 pass, 0 fail**).

## 1. What changed

### The business domain

- **`src/core/types.ts`** — `BusinessModel` (`kind`, `tiers[]`,
  `costs[]`, `demand`, `daysOpen`), `BusinessTier`
  (`price`/`unitCost`/`volume`/`source`) and `CostLine`
  (`amount`/`kind`/`source`) — every number carries
  `'stated' | 'assumed'` provenance. `ImaginationState.business?`
  is canonical: hashed, persisted, branched. Five new intents:
  `business-model` (carries `declared` — the stated structure in
  digit form the requirement miner can evaluate), `biz-tier-add`
  `{price, name}`, `biz-tier-remove` `{match}`, `biz-cost-add`,
  `biz-cost-remove`.
- **`src/core/operations.ts`** — `business-model` → `create`,
  the four structural edits → `modify`.
- **`src/sim/business.ts`** (new) —
  `businessModelFromText` authors the ledger: business-phrase
  gate ("café" alone stays a room — only explicit business-model
  asks route here), question-vs-ask discrimination ("how does
  this business work" is not an authoring verb), template
  selection (café / restaurant / generic — **all template
  numbers `assumed`**), stated tier counts in words or digits,
  stated tier prices, stated cost lines, declared-requirement
  export. `computeBusiness(b, p)` is the one ledger function —
  the solver AND the panel both read it, so the numbers can
  never disagree: per-tier revenue + unit margin + mix share,
  fixed/variable split, blended contribution, break-even units
  and per-day. `nextTierFor`/`resolveTierIndex` serve the
  structural edits (template pool first, name-or-ordinal
  resolution, "the last tier stays").
- **`src/sim/run.ts`** — `FeasModel` gained `extendVars(w)` so a
  model can declare **dynamic variables**: the ledger's own rows
  are its parameter names (`t2.price`, `staff`, `marketing`),
  not lookups in a side table. `AssumptionSpec` gained
  `all?/apply?` for whole-ledger ops. `businessModel` registered
  in `MODELS`, `SIM_CAPABILITIES` (`unit-economics`,
  `tiered-pricing`, `cost-structure`), `MODEL_LIMITS`.
  `PARAM_ALIAS` learned the ledger words (rent/staff/utilities/
  marketing/delivery/insurance/supplies/demand/check/price/
  volume…); `STAGE_WORDS` learned tier scopes so "the second
  tier's price" binds `t2.price` exactly like "the second
  stage's dry mass" binds `s2.dryMass`. `parseAssumption` reads
  "operating costs go up 10%" as a scale op over every live
  fixed line (`COST_WORDS` resolved against the ledger — only
  real lines move) and "rent is now $4,200" as a canonical set.
  `applyParamOverride` rounds floating-point noise before it
  lands in `simParams`.
- **`src/sim/compare.ts`** — `METRIC_LABELS` for the ledger
  (revenue/cost/margin per month, margin share, break-even
  units, units, tier count) + `tierMetric` (`t3Rev` → "tier 3
  revenue") so deltas read in the person's words. **`changed`
  rows now name both sides of a renumbered slot** — "signature
  price → tea price 9 → 18", never a fictitious "tea price
  changed".
- **`src/core/interpreter.ts`** — business-model detection ahead
  of `spaceDraftFromText` (a "café business model" must never
  become a room; subject strips ordered so 'café business
  business model' can't happen); structural tier/cost ops before
  the removal block ("add a fourth tier at $18", "remove the
  third tier", "a delivery cost line of $800").
- **`src/core/world.ts`** — reducers: the ledger lands whole
  (`w.business`, `mode:'business'`, `subjectKind:'business'`,
  `representation:'concept'` — the view is data, honest about
  what a frame can show); declared structure copies onto
  `w.requirements`; every business edit pushes the auto-rerun
  path (`rerunRocket` → `recordSim`). **Tier removal remaps
  `simParams`** — t{n} keys are positional; the gone slot's
  overrides die, higher keys shift down, so a stale `t4.price`
  can never silently bind a future fourth tier.
- **`src/shell/BusinessPanel.tsx`** (new) + CSS — the ledger as
  the view: tiers with volume @ price and unit margin, cost
  lines, totals (revenue / cost / margin / break-even), a
  `stated`/`assumed` chip on every row, and a **run strip that
  marks stale records** — the same honesty the flight chips
  carry, now on trajectory-less models. Rendered in the legacy
  mount (`App.tsx`) and the world workspace (`Workspace.tsx`).

### Cross-cutting

- `w.mode = 'business'` joins the mode vocabulary;
  `representationChannel` returns `'image'` for it (no spatial
  assembly, no render claimed) — the panel IS the view.
- The five fields + label are enforced by the registry contract
  Phase 6 added — every business run carries inputs /
  assumptions / outputs / uncertainty / limitations +
  `fidelity: 'ledger estimate — … not a forecast'`.

## 2. Bars and scenarios

**`scripts/phase7-tests.mts` (113/113, node):**
scenario 4 → typed ledger on state, three tiers + four cost
lines, no room spec, baseline run recorded; the solver — revenue
= Σ price·volume, margin = revenue − cost, per-tier metrics,
break-even on blended contribution, stated tier-count
requirement met, sensitivity ranks real levers; **the gate** —
`stateHash` / `stateVersion` / `designSignature` byte-identical
across recalculation, same input → byte-identical record;
utterance edits — "rent is now $4200" → `simParams.rent=4200`,
margin moved exactly −$1000, run 1 stale; "operating costs go up
10%" → every fixed line scaled (rent compounded on its
override); "add a fourth tier at $18" / "remove the third tier"
structural with reruns; **the remap** — a stated `t4.price`
override rides the renumber to `t3` and dies with its slot;
comparison — labeled run-over-run deltas, "compare it to the
two-tier version" resolves `sim-analyze`; preservation —
commit/rewind restores the ledger + overrides + run history
hash-exact; registry audit — every recorded run carries the five
fields; **a plain café is still a room.**

**`scripts/phase7-check.mts` (browser):**
prompt → `.biz-panel` visible, 3 tier rows, margin/break-even/
assumed marks; "rent is now $4200" → second run, margin
$1,668→$668, `stated` chip, **run 1 flagged stale in the
panel's run strip**; "operating costs go up 10%" → staff
5600→6160, utilities 800→880, rent 4200→4620; "add a fourth
tier at $18" → 4 rows, run 4 recorded; "remove the third tier"
→ 3 rows; "compare the runs" → `vs` deltas on record, rename-
honest labels; reload → ledger + 5 runs + overrides restored.
Providers mocked 503 throughout, zero page errors.

## 3. Screenshots

`docs/screens/phase7/`:

- `ledger.png` — the panel at baseline: drip $4.50 / espresso
  $6.25 / signature $9, four `assumed` cost lines, margin
  ~$1,668/mo, break-even on blended contribution
- `rent-edit.png` — after "rent is now $4200": the line flips
  `stated`, run 2 recorded, run 1 flagged stale
- `four-tiers.png` — tea @ $18 joins the ledger, four run chips
- `compare.png` — the compare view with labeled deltas
  ("signature price → tea price 9 → 18")

## 4. Top failures, ranked

1. **"three pricing tiers" isn't a digit** — the requirements
   miner only keeps digit-bearing utterances, so the stated
   tier count never became a requirement. Fixed by carrying
   `declared` (digit form) on the `business-model` intent →
   `w.requirements` — the constraint evaluates the ask, not a
   regex over prose.
2. **"café business model" became a café room** — the
   space-draft claim ran first. The business claim now precedes
   it, and the subject strip is ordered so the phrase list
   can't half-strip into 'café business business model'.
3. **Zombie param on tier removal** — `simParams` keys are
   positional (`t4.price`); splicing a tier left the dead slot's
   overrides bound to nothing and the next `t4` silently
   inheriting them. Fixed with an explicit remap on remove —
   overrides die with their slot or shift down with their tier.
4. **Misleading compare labels** — a renumbered slot's delta
   read "tea price 9 → 18" as if tea had changed price; the
   label now names both occupants ("signature price → tea
   price").
5. **"operating costs go up 10%" bound one line** — the alias
   path picks the first matching key. `all:true` + a custom
   `apply` scales every live fixed line; rent compounds on its
   own override.
6. **No stale surface for trajectory-less runs** — the run
   chips live inside `FlightPanel` which needs a trajectory.
   The panel gained a run strip with the same stale convention
   rather than pretending the mechanism generalizes.

## 5. Model calls per lane

Zero — the ledger is closed-form arithmetic, the parser is
rules, the browser probe stubs providers to 503 and still logs
the opportunistic hero attempts.

## 6. Decisions made, and why

- **The ledger's rows are its variables.** A business model has
  no fixed param set — "the second tier's price" is only a
  parameter because the second tier exists. `extendVars` lets a
  model declare its variable set per world; param aliases,
  scope words, stale detection and the run ledger all follow
  automatically — one mechanism, new domain.
- **Whole-ledger ops scale cost lines, not one.** "operating
  costs up 10%" is a portfolio statement; `all:true` moves every
  live `COST_WORDS` line and says so in the assumption's
  description ("every fixed cost line").
- **`representation:'concept'`, not a render.** A business
  model's honest view is its own numbers — the panel reads the
  same `computeBusiness` the solver records, so the UI can
  never drift from the run ledger.
- **Renumber, don't tombstone.** Positional `t{n}` ids keep
  param binding cheap and the slot vocabulary stable ("the
  third tier" always means slot 3); the remap makes overrides
  follow the *tier*, not the *key*.
- **Templates carry `assumed` provenance.** A café template's
  rent is world knowledge, honestly labeled — it yields the
  moment the person states a number ("rent is now $4200" flips
  the line to `stated`).
- **Never financial advice.** Fidelity says "ledger estimate —
  not a forecast"; warnings name what's outside the model
  (staffing reality, waste, taxes, competition); nextTest
  suggests the informative stress, never a recommendation.

## 7. Questions for the founder

- Tier volume is `assumed` from the template unless stated —
  should "add a fourth tier at $18" prompt for volume once, or
  is pool-default-until-stated the right depth?
- `mode:'business'` is new vocabulary; should the panel also
  appear for a space that HAS a business (a café room with a
  ledger attached), or is business-model-or-room the right
  either/or?
- The compare is slot-keyed — after a renumber it names both
  occupants, but should deltas also *group* by identity ("tea —
  moved from slot 4 to slot 3")?

## 8. Proposed next step

Phase 8 candidates per the directive: a second business template
family beyond food (saas tiers — MRR/churn variables, same
extendVars path); **scenarios over the ledger** ("what if rent
doubles AND volume halves" — a two-axis stress table the solver
already supports); or the export lane — the ledger as a
shareable artifact (the portable-export path is already
canonical-state-driven).

---

### Verification trail (this run)

- `npx tsx scripts/phase7-tests.mts` — **113/113 pass**
- `npx tsx scripts/phase7-check.mts` — full browser journey
  green, providers down, 0 page errors → `docs/screens/phase7/`
  (4 frames)
- `npm run verify` — **green** (boundaries · smoke · acceptance
  · phase4 · phase6 · **phase7** · build · lint · copylint ·
  contrast · firstlight) — phase7 registered in
  `scripts/verify.mts`
- `npx tsc -b` — clean
- `npm run eval:quick` — **152 pass · 0 fail** (2 not_measurable,
  20 not_run — unchanged baseline)
- Changes are uncommitted in the working tree, per the standing
  rule (no commits without instruction).
