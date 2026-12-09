# Master Phase 4 — Realize: exports-from-state and the purchase, in test mode

Gate (directive §13): **the Purchase bar** — every reachable Makeable design
shows a price and a date, and the amount charged equals the amount quoted —
**every money path completing in test mode**, and **exports matching the
frozen state hash**. All three are proven by an automated check that runs in
`npm run verify` (`scripts/phase4-tests.mts`, 47 assertions) plus an
end-to-end browser journey (`scripts/probe/phase4.mts`, 14 checks, 8
screenshots).

## 1. What changed

**New layer `realize`** (`src/realize/`) — purchases, exports and provenance.
Registered in `scripts/boundaries.mts` as
`realize: ['core','idea','space','accuracy','data']` (downward only; `shell`
gains `realize` in its import list — ADR-0004-style note inline).

- **`src/data/makers.ts`** (new) — plans, fees, the deposit fraction, the
  payout grace window, and the maker price book as *configuration, not code*
  (§10: "Plans and fees are configuration"). One maker ships:
  `someday-fab-01` covering the six appliance templates within a 600 mm
  envelope; bench fee, per-part labor, per-liter material rates, lead times
  by category, queue days. `PLANS.starter`: free, 8% per order —
  exactly the directive's Starter plan. `DEPOSIT_PCT = 0.3`,
  `PAYOUT_GRACE_DAYS = 7`.
- **`src/realize/quote.ts`** (new) — `quoteFor(idea, world, {now?})`: pure and
  deterministic — same state + same instant → same quote, `now` injectable
  for tests. Lines name where each number came from (bench fee, parts ×N,
  materials at liters of bounding volume — stated as bounding volume, an
  honest billing unit). Ship-by = now + queueDays + leadDays, derived never
  guessed. Returns `null` when no configured maker can build the template —
  the honest "not orderable" answer (a motorcycle has no maker today).
- **`src/realize/orders.ts`** (new) — the order ledger. `createOrder` freezes
  revision + stateHash + the **full IdeaState snapshot** — an order is a
  revision (contract 4). `advance` is a strict reducer: out-of-order events
  refuse, and **any payment whose amount ≠ the quoted amount is refused**
  with the numbers in the error. `payoutDue` = buyer-confirmed delivery
  immediately, or carrier-marked + 7 days, whichever first (§10 verbatim).
  Device-local store `someday.orders.v1` — same honesty contract as the idea
  store; no backend is claimed.
- **`src/realize/exports.ts`** (new) — spec sheet (markdown: params with
  bounds, variants, parts, setting, design language), parts list (CSV with
  measured per-part dims from the compiled world), dimensioned drawing (SVG —
  three orthographic silhouettes of the **real compiled geometry** via the
  same `worldTriangles`/`trisMask` measurement path as the accuracy harness,
  overall extents called out in mm), state JSON (the revision itself), and
  `exportBundle` for all five. Every artifact's filename and content carries
  `r<revision>-<stateHash>`; `noteExport`/`exportsFor` keep a per-idea
  manifest so an artifact from an older revision is filed under its own hash
  and never presented as current (contract 2). `silhouetteOf(world)` is the
  proof check's ghost source.
- **`src/realize/gltf.ts`** (new) — real glTF 2.0 JSON: one mesh per compiled
  part through the same `geometryOf` mesh factory the live view uses,
  world-space positions + flat normals, PBR materials from each part's own
  material spec (sRGB→linear), embedded base64 buffer — self-contained,
  works offline, and `asset.copyright` carries the revision stamp.
- **`src/realize/pay-server.ts`** (new) — the payment boundary, following the
  `cinematic-server.ts` pattern (pure `{status, body}` handlers, env +
  injectable Stripe client, credential redaction). Provider resolution:
  `sk_test_*` → `stripe-test` (real Stripe test-mode API, intents created
  with `pm_card_visa`, Connect transfers for payouts); unset →
  `simulated-test` (deterministic `pi_sim_*`/`tr_sim_*` ids, clearly labeled,
  amounts echo the request verbatim); `sk_live_*` → **loud 503 on every
  endpoint** — this build never touches live mode (rule 9). Webhook path is
  real: Stripe events are signature-verified via `constructEvent` when a
  `STRIPE_WEBHOOK_SECRET` is set; simulated events must reference an intent
  the server actually created — an unknown event is a hard 404.
- **`src/realize/pay.ts`** (new) — the browser half. Talks only to
  `/api/imagine/pay/*`; the credential never reaches the page. `chargeKind`
  asserts the returned intent's amount equals the quoted amount **before**
  reconciling through the webhook path (falling back to a direct status
  read), so charged === quoted is enforced client-side *and* ledger-side.
- **`src/realize/delivered.ts`** (new) — the provenance link. The payload
  carries the **frozen IdeaState itself** plus the order's recorded hash
  (pako deflate + base64url, same wire format as share links). `decodeDelivered`
  re-verifies `stateHash(state) === recorded hash` — a tampered payload
  fails honestly. `qrSvg` renders a **real, scannable QR** (`uqr`, EC M).

**Shell** — `src/shell/RealizePanel.tsx` (new): the Make sheet —
provider chip (stripe-test / simulated-test, always labeled "no real
money"), itemized quote + PriceBlock + Guarantee, `btn commitment` approval
that freezes the revision and takes the deposit, the five-stage
OrderTracker, the proof check (maker's uploaded **real photo** +
`BeforeAfter` comparator laying the frozen design's silhouette over it as a
ghost, with scale alignment), balance charge on proof approval, ship /
confirm-delivery / carrier-simulate controls, payout release, the
provenance card + QR + `/d/` link, and the expandable ledger (every event
with amount, ref and note). `src/shell/DeliveredView.tsx` (new) + `/d/<payload>`
route — what the card's QR opens: the frozen design recompiled and rendered
live, hash re-verified on open, order id / maker / price / ship-by on the
badge. `Workspace.tsx`: the Purchase bar chip
**"Make it — $444.64 · ships Jan 10"** rides the next-ops row for every
Makeable design (price + date *on the affordance*, computed through
`quoteFor`); voice/command hook ("order it" opens the sheet; non-Makeable
labels answer honestly why not); share popover gains the five-artifact
Make-exports button for builds and glTF + drawing buttons for any world
with geometry. The panel is mounted for all idea worlds (exports stay
available) but the quote/order section is gated on
`accuracyLabel === 'makeable'` passed in by the caller — the panel never
asserts orderability itself.

**Config/deps** — `stripe@23.2.0` (the >7-day pin: 23.3.0 was published the
same day as this work and was rejected), `uqr@0.1.3`, `@types/pako` dev dep.
`.env.example` documents `STRIPE_SECRET_KEY` / `STRIPE_PUBLISHABLE_KEY` /
`STRIPE_WEBHOOK_SECRET` / `STRIPE_MAKER_ACCOUNT` with the test-mode-only
contract. `vite.config.ts` mounts `/api/imagine/pay/{config,intent,status,
webhook,payout}`. `AGENTS.md` gains the Realize architecture row + the gate
command. `scripts/firstlight.mts` allowlist extended with `.delivered-card` —
the finished piece's reveal is the directive's second First Light surface
(the order's commitment buttons already ride `.btn.commitment`).

**Checks** — `scripts/phase4-tests.mts` (new, runs inside `npm run verify`)
and `scripts/probe/phase4.mts` (new, browser journey).

## 2. Bars and scenarios

| Bar / gate item | Bar | Result | Pass? | Δ |
|---|---|---|---|---|
| Purchase — price + date on every reachable Makeable design | §12 | `$444.64 · ships Jan 10` on the affordance for the kettle build; motorcycle (no maker) gets no quote, honestly | **pass** | new |
| Purchase — charged == quoted | §12 | enforced client-side (intent echo asserted before reconcile) **and** ledger-side (`advance` refuses a 1¢-off payment); proven end-to-end across deposit → balance → payout | **pass** | new |
| Money paths complete in test mode | §13 gate | deposit → proof → balance → ship → deliver → payout runs to `payout_released` on the simulated-test provider; `sk_live_*` refuses on every endpoint | **pass** | new |
| Exports match frozen state hash | §13 gate | all five artifacts stamped `r<rev>-<hash>` in name *and* content; state JSON round-trips to the same hash; older-revision artifacts filed under their own hash | **pass** | new |
| Proof check is real | rule 10 | the photo is a real uploaded image (mime-enforced); the ghost is the frozen design's measured silhouette; no fabricated delivered photos anywhere | **pass** | new |
| Honest accuracy | §12 | only `makeable` shows a price — the panel re-gates on the label, it never asserts it | **pass** | unchanged |
| verify | rule 7 | **green** — boundaries (24 layers), smoke, acceptance, phase4, build, lint, copylint, contrast, firstlight | **pass** | phase4 step added |
| eval:quick | rule 7 | **152 pass · 0 fail** · 2 not_measurable · 20 not_run (unchanged render-layer judge items) | **pass** | unchanged |

## 3. Screenshots

`docs/screens/phase4/` — captured by the probe against a real browser:

1. `01-purchase-bar.png` — price + date on the affordance (`makeable` chip beside it)
2. `02-quote.png` — the Make sheet: provider chip, itemized quote, guarantee, commitment CTA
3. `03-making.png` — tracker advanced, revision frozen readback
4. `04-proof-check.png` — photo + frozen-design ghost comparator, balance CTA
5. `05-balance-paid.png` — balance captured, ship control
6. `06-provenance.png` — Design, Delivered card + real QR + `/d/` link + ledger
7. `07-delivered-view.png` — `/d/` view: frozen design recompiled, hash verified badge
8. `08-exports.png` — share popover with the five-artifact export button

## 4. Top failures, ranked

1. **Build caught two type errors in first pass** — a `T.Vector3` namespace
   reference in `gltf.ts` (should be `InstanceType<T3['Vector3']>`) and the
   `advance` switch's missing fallthrough return. Both fixed; build green.
2. **Probe false-negative ×2** — the ledger assertion read `innerText` of a
   collapsed `<details>` and the share button selector drifted. Fixed by
   reading `textContent` (and rendering the ledger `note`, which also
   improved the UI) and targeting the real `aria-label`.
3. **`maskPath` destructuring bug** (found before first run) — `maxU` was
   never bound; the drawing would have thrown at scale time.
4. **`drawingSvg` assumed an idea doc** — non-idea worlds with geometry
   (rockets, assemblies) now draw with a generic title block instead of
   crashing on `idea.template`.

## 5. Model calls per lane

**Zero.** Nothing in this phase calls a model — the quote is pure function
of state through the price book, exports are generated from state, the proof
ghost is measured geometry, and payments talk to Stripe test-mode or the
labeled simulated provider. No LLM lane was touched.

## 6. Decisions made, and why

- **Simulated-test provider rather than shipping a key**: the dev machine has
  no `sk_test_` configured, so the default developer experience is the
  deterministic simulated path — clearly labeled "simulated test provider —
  no Stripe key set, no real money" in the sheet. Setting `STRIPE_SECRET_KEY`
  to `sk_test_*` upgrades the same code path to real Stripe test-mode calls
  without a flag flip. An `sk_live_` key is refused loudly rather than
  downgraded silently (rule 9).
- **charged === quoted enforced twice**: the client asserts the intent's
  echoed amount before reconciling, and the ledger re-verifies on `advance` —
  a tampered or drifted amount refuses with the numbers shown. The Purchase
  bar can't be satisfied by one side lying.
- **Proof = real photo + measured ghost, buyer-approved**: the ghost is the
  frozen design's front silhouette from `worldTriangles`/`trisMask` — the
  same measurement path the accuracy gate uses — laid over the maker's real
  uploaded photo. No fabricated delivered imagery (rule 10). The check is
  human-by-design (a silhouette IoU on an arbitrary bench photo would be
  unreliable); the scale slider is explicit about that honesty.
- **Order = full frozen state snapshot**, not a pointer: exports, the ghost
  and the provenance card all derive from the frozen doc so the live idea
  can move on without corrupting the order. The panel says so ("frozen at
  revision 1 · b378dce0 — the idea moved to r2").
- **QR carries the design, not a database key**: there is no backend, so the
  card's link embeds the frozen IdeaState + hash; the `/d/` view recompiles
  and re-verifies. QR density is the trade-off — payload stays under EC-M at
  idea-state sizes.
- **One maker, honest bounds**: `someday-fab-01` covers the six appliance
  templates; the motorcycle is **not orderable** — no maker claims it. Adding
  a vehicle maker is a data change, not a code change (see questions).
- **First Light allowlist amendment** `.delivered-card`: §10 assigns the
  accent to "when a design becomes an order" (`.btn.commitment` on
  approve/approve-proof) "and when a finished piece is revealed" (the
  provenance card). Documented inline in `firstlight.mts`.
- **Stripe pin**: `23.2.0` — `23.3.0` was published the day this work ran,
  inside the dependency-age rule; the previous minor was taken instead.

## 7. Questions for the founder

1. **Provider proposal (required at the Phase 3 STOP per §10)**: keep
   **Stripe** as the payment provider — `paymentIntents` for
   deposit/balance, **Connect Express** accounts for maker payout
   destinations (`STRIPE_MAKER_ACCOUNT`). The seam already isolates the
   provider (`pay-server.ts` `StripeLike` interface + `PayProvider`
   resolution), so an alternative (e.g. Adyen platforms / manual payouts)
   drops in without touching the ledger. Approve Connect Express, or pick
   another?
2. Should a **vehicle maker** be added to the book so motorcycles are
   orderable (rates, envelope, lead times), or should the motorcycle stay a
   non-orderable template for now?
3. Plans: only **Starter (free, 8%)** exists per §10. Are additional plan
   tiers wanted now, or is Starter sufficient through the pilot?
4. Do you want a real `sk_test_` key in `.env` to exercise the Stripe sandbox
   path before anyone else tries the flow? (Everything works labeled-simulated
   without it.)
5. The provenance link embeds the whole frozen design — it is long (~1–2 KB
   URL). Acceptable for the card (a QR scans it fine), or should a hosted
   short-link service exist later?

## 8. Proposed next step

**Phase 5 — Architecture and interiors** (§13): Scenario 1 — walls, floors,
ceilings, openings, rooms, furniture, fixtures, materials and lighting;
dimension changes propagating to placement and circulation; alternative
layouts as branches; first-person walk-through. Gate: Scenario 1 + the
Identity bar on 5 room sequences of 10 edits. Before building, propose the
room/interior domain adapter and its acceptance tests for approval.

---

### Verification trail (this run)

- `npx tsx scripts/phase4-tests.mts` — **47/47 pass** (purchase-bar quoting +
  gating, money path charged===quoted incl. refusals, export hash matching,
  provenance self-verification + tamper failure, live-key refusal, webhook
  reconciliation, payout timing)
- `npx tsx scripts/probe/phase4.mts` — **14/14 pass** in a real browser
- `npm run verify` — **green** (boundaries · smoke · acceptance · phase4 ·
  build · lint · copylint · contrast · firstlight)
- `npm run eval:quick` — **152 pass · 0 fail** (2 not_measurable, 20 not_run —
  unchanged baseline)
- Changes are uncommitted in the working tree, per the standing rule
  (no commits without instruction).
