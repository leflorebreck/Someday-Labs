# Master Phase 9 — Play behavior, cross-domain space, world versions, entry

Gate (directive §13): sentence-authored play behavior lands as a
typed `PlaySpec` on canonical `ImaginationState` — triggers,
conditions, actions and declared variables, canonical + hashed +
branch-preserved, and playing mutates **only** variables, never
the design. Scenario 5: "a mountain hotel with a restaurant,
custom furniture, and a distinctive architectural identity"
resolves to **one** coherent multi-room space spec with stable
furniture entities and a recorded style intent — not a pile of
fragments. "A version where it's winter" / "another version with
no village" fork a canonical **branch** where only the stated
field changed. Ten unrelated edits leave a generated world's
terrain, biomes, settlements and water byte-identical. And
"let me enter" / "walk in" reach first-person Be mode.
Proven by `scripts/phase9-tests.mts` (node identity harness,
76 checks) and `scripts/phase9-check.mts` (browser journey,
providers down) inside a green `npm run verify` + `eval:quick`.

## 0. Proposed acceptance tests

`scripts/phase9-tests.mts` — six sections over the real
`interpret` → `applyIntents` path:

1. **Typed behavior** — "when you touch the door it opens" →
   `play-add` + `Behavior{trigger:{touch,door}, actions:[open]}`;
   "when the timer hits zero the lights go red" → timer trigger +
   material action; "a coin that gives you a point when you walk
   over it" → zone trigger + `add-var score +1` + a declared
   `score` variable (`stated`) + a real `coin` entity; "every 10
   seconds the lights blink" → cadence timer; reversed form "the
   gate closes when you step on it" works too. Behavior ids are
   stable (`b1…`), provenance `text` kept, `describeBehavior`
   reads them back. A comma-split clause ("when you touch the
   door, it opens") merges into one rule. Zero drift: behavior
   clauses emit only `play-add`/`add-object`. `stateHash` moves
   when a rule lands; the spec survives a `canonicalJSON`
   round-trip. "forget the rule about the door" removes exactly
   that rule; "what are the rules" is a `play-list` inspect op;
   "the score starts at 5" declares an initial value.
2. **Play mutates only variables** — `stepPlay(spec, vars, ev)`
   is pure and never receives the world: a start + touch + touch
   + tick session fires the `open` action twice, moves no state;
   `stateHash` before == after. Same inputs → byte-identical
   result. The coin journey increments `score` — the only delta
   is the vars object.
3. **Scenario 5** — the hotel utterance emits **one**
   `imagine`+`space` intent: `buildState='built'`, 7 program
   rooms (`restaurant(serve)` + `lobby` + `upper corridor` +
   four `guest room` bedrooms upstairs — the hotel-program
   enrichment), 88 furnishing placements, three `custom`
   furniture entities with stable ids, and `distinctive` in
   `w.style`/`designDNA.designLanguage`. Vibe keeps `mountain`.
   A non-space ask ("a red bicycle") gains no `space`.
4. **World versions** — "show me a version where it is winter"
   emits `world-variant`; `applyWorldVariant` produces a world
   with `spec.climate.season='winter'`, `weather.state='snow'`,
   `time.season='winter'` — while terrain/biomes/settlements/
   water/latitude stay identical and the source world hash is
   untouched. Committed as `H.commit(..., {branch, forkFromId})`
   it lands a second branch; main keeps summer. "another
   version with no village" → `settlements:[]`, everything else
   kept. A field-less "another version" still takes the old
   alternates path; a no-op version (summer on summer) falls
   back rather than forking noise.
5. **Environmental continuity** — on a coastal world, ten edits
   (evening, rain, storm, warmer light, a play rule, midnight,
   clear skies, autumn, morning mist, a lake) each land intents
   and each leave `terrain`/`biomes`/`settlements`/`water`
   `JSON.stringify`-identical.
6. **First-person entry** — `ENTER_WORLD_RE` covers
   enter/let me enter/walk in/walk inside/enter the world/
   step inside/take me in; `LEAVE_WORLD_RE` covers leave;
   `ENTER_ROOM_RE` covers walk in/walk through/step inside/
   enter/enter the room; the block list still vetoes "walk in
   and edit the door". The interpreter does not claim "let me
   enter" as a world-op.

`scripts/phase9-check.mts` — the same journey in a real browser
(dev server :5199, `/play`, providers mocked 503): alpine world →
"winter version" forks a real `main·1` branch while main keeps
summer → "walk in" selects the Be tab → "leave" steps out →
play rules land on `world.play` with the coin entity → the
hotel builds (7 rooms, custom furniture, identity) → "walk in"
opens the real walkthrough (`view().walkthroughActive()`).
Screenshots → `docs/screens/phase9/`.

## 1. What changed

### New files

- **`src/core/play.ts`** — the canonical model, sentence parser
  and pure runtime. `PlaySpec{seq, variables, behaviors, scenes}`
  on `world.play`. `Behavior{id, text, trigger, conditions?,
  actions}`; triggers: `touch` / `zone` / `timer` / `variable` /
  `start`; actions: `open|close|toggle|move|rotate|animate|
  show|hide|speak|sound|material|spawn|add-var|set-var`.
  `playFromText` parses the surface forms: `when <trigger>
  <action>`, `whenever`, `as soon as`, `<action> when <trigger>`,
  `every|after N seconds <action>`, `a <noun> that <action> when
  <trigger>` (declares the noun as an entity), `a N-second timer
  that…`, `a scene called <name>`. `actionOnlyFromText` reads a
  bare action clause so "when you touch the door, it opens"
  merges one rule across the clause split. `initialPlayVars`,
  `stepPlay` — the pure tick: in → vars + event, out →
  `{vars, fired:[{behavior, actions}]}`; it takes no world
  argument, so play **cannot** mutate the design — 'open the
  door' is *reported* for the presentation layer, never applied.
  `describeBehavior` renders "touch door → open door" for the
  rules readback. `PLAY_LIMITS` caps the spec.
- **`src/core/variant.ts`** — `worldVariantFromText(t, spec)`:
  turns a version ask into `{intents, label}` — a `spec-update`
  patch (preserving stated latitude — `specPatchFromText` writes
  a default) plus the field's own projections (a winter season
  also turns the clock and brings snow; nothing else moves),
  and removals ("no village" → `settlements:[]`, "no rivers/
  lakes/ocean" → `water`). Returns null on a no-op so the
  caller falls back to the ordinary alternates path.
  `applyWorldVariant(source, intents, label)` clones + applies +
  stamps `direction`.
- **`src/shell/enterPhrases.ts`** — the first-person entry
  phrases as exported constants (`ENTER_WORLD_RE`,
  `LEAVE_WORLD_RE`, `ENTER_ROOM_RE`, `ENTER_ROOM_BLOCK_RE`) so
  the node gate asserts them directly.
- **`scripts/phase9-tests.mts`** — the 76-check node gate.
- **`scripts/phase9-check.mts`** — the browser journey.

### Modified

- **`src/core/types.ts`** — `play?: import('./play').PlaySpec`
  on `ImaginationState`; five intents: `play-add` (behavior +
  declared variables + optional scene), `play-remove` (by id or
  text match), `play-var` (declare an initial value),
  `play-list` (inspect), `world-variant` (the fork payload).
- **`src/core/operations.ts`** — exhaustive `operationOf`
  switch: `play-add` → `create`, `play-var` → `modify`,
  `play-list` → `inspect`, `play-remove` → `delete`,
  `world-variant` → `branch`.
- **`src/core/world.ts`** — `play-add` reducer: `w.play ??=`
  then the behavior lands with a `b{N}` id (from `seq`, stable
  across removals), variables merge by name (`stated` wins),
  scenes dedupe, caps enforced with honest "limit" events;
  `play-remove` by id or text/target match; `play-var` declares;
  `play-list`/`world-variant` are no-ops in the reducer (the
  engine owns them).
- **`src/core/interpreter.ts`** — two additions **after** the
  existing claims, per the slice rules:
  - the world-variant rule sits **ahead** of the generic
    `alternate` rule, gated on `w.generation?.spec` + version
    phrasing — a world-variant *is* an alternate and must not be
    eaten by it. Field-less asks still fall through to
    `alternate`.
  - the play + cross-domain block after the space-draft claim,
    gated on `!spaceClaimed && !garmentClaimed` for rules
    (`playFromText` → `play-add` [+ `add-object` for the declared
    noun] → early return; pending-action merge; remove/list/var
    housekeeping), while the enrichment runs when an
    `imagine`+`space` intent exists: a hospitality building
    (`hotel|inn|resort|motel|lodge`) gets `extraRooms:['lobby']`
    and `counts.room=4` injected into the draft — the existing
    `programFromDraft` corridor logic (≥4 rooms → real corridor,
    upstairs for hotels) does the rest; "custom furniture"
    materializes the pieces as `add-object` entities that bind
    to the room solver's placements; "distinctive architectural
    identity" lands `restyle{style:'distinctive',language:true}`
    + `describe{['distinctive']}` — the recorded style intent.
- **`src/state/engine.ts`** — `CONTROL` gains `play-list` and
  `world-variant`; `runControl` cases: `play-list` flashes the
  readable rules; `world-variant` flushes the pending commit,
  forks `H.fork` off head, `applyWorldVariant`s the clone, and
  `H.commit`s with `{branch, forkFromId, operation:{kind:
  'world-variant'}}` — the same commit shape `alternate` uses —
  then swaps `working` to the variant (undo-capable).
- **`src/shell/Workspace.tsx`** — two things: the entry regexes
  now read from `enterPhrases.ts` (adding `walk in`, `let me
  enter`, `step in(side)`, `take me in(side)`, `enter the world`,
  room-side `let me in`/`enter`); and the world-command lane now
  routes around two asks — a *version ask* (must reach the
  interpreter to fork a branch — previously `interpretWorldCommand`
  applied the season change **in place**, no branch) and a
  *design ask* (`spaceDraftFromText` resolves a building scope —
  previously swallowed by the world-command lane as a
  terrain/settlement op or a `needsPoint` toast).

## 2. How the pieces fit

- **Play is canonical, playing is volatile.** `w.play` is
  ordinary state — `stateHash` covers it, commits preserve it,
  branches fork it. The runtime `stepPlay` is a pure function
  over `(spec, vars, event)`; `vars` lives outside the world, so
  a play session can never write the design — asserted by
  `stateHash` equality across a full session.
- **Versions are branches.** The variant is computed as intents
  applied to a clone and committed with `forkFromId` — the same
  mechanism as `alternate`/`combine`, so rewind/choose/persist
  all just work.
- **The hotel is one ask.** The interpreter emits a single
  `imagine`+`space` intent whose draft is enriched in place —
  `validateSpace`/`programFromDraft` (owned by the space lane)
  receive the full program: stated restaurant + implied lobby +
  guest-room wing through a real corridor upstairs. The 'custom'
  descriptor rides the ordinary entity path, so placements,
  ids and edits stay stable.

## 3. Gate results

- `npx tsx scripts/phase9-tests.mts` — **76/76 checks pass**.
- `npx tsx scripts/phase9-check.mts` — **all sections pass** on
  dev server :5199 (Chrome, `--enable-unsafe-swiftshader`,
  providers 503). Screenshots: `world-build`, `world-winter`,
  `world-be`, `rules-readback`, `hotel`, `hotel-inside` in
  `docs/screens/phase9/`.
- `npm run smoke` — all checks passed.
- `npx tsx scripts/acceptance.ts` — green end to end (the
  launcher regression a first draft caused — a noun-form regex
  claiming "a machine that launches a ball" — was fixed by
  requiring a `when` clause for declared-noun rules).
- `npm run eval:quick` — 152 pass · 0 fail.
- `npx tsx scripts/boundaries.mts` — clean (all new modules are
  core→core / shell→shell edges).
- `npx tsc -b` — no errors in Phase 9 files; remaining errors
  are in `src/shell/intro2/*` and `src/core/spaceSpec.ts`, the
  concurrent agent's in-progress work.

## 4. Known edges + flags

- The enrichment injects `extraRooms`/`counts` on the pushed
  intent's `space` draft rather than touching `spaceSpec.ts`
  (the concurrent agent's file) — flagged in the handoff; a
  future pass could move the hospitality default into the draft
  parser itself.
- `conditions` on behaviors exist in the type + runtime
  (`condMet`) but only variable-*trigger* conditions parse from
  sentences; "… if the score is above 5" as a trailing
  qualifier is future scope.
- `scenes` are declared-only (name + id); scene switching is
  future scope.
- `walk in` on a generated world opens Be mode; on a built room
  it opens the walkthrough — the shell picks by what's visible.
