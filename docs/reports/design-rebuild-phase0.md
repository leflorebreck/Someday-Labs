# Design Rebuild — Phase 0 Audit

Status: **awaiting founder approval before Phase 1.**
Baseline: `a4eb37c` on main. Intro hashes recorded → `docs/intro-hashes-phase0.txt` (19 files: `src/shell/intro2/*`, `intro2.css`, `JourneyPage.tsx`, `intro-gate.ts`, `intro-fallback.ts`, legacy `Intro.tsx`/`intro.css`/`intro-sound.ts`/`intro-world.ts`). Frozen for the whole rebuild; hashes re-verified at the end.

---

## 1. Inventory

### Routes (main)

| Route | Surface | What lives there |
|---|---|---|
| `/` | `Home.tsx` | Command form, prompt chips, Surprise me, continue card, 6 lanes of ~140 prompt cards (Other worlds / Your worlds / machines / products / architecture / 100 starting points + domain filter), top links (the Center, library, classic view →) |
| `/play`, `/play/:id` | `Workspace.tsx` | The create canvas — full inventory below |
| `/library` | `Library.tsx` | Project card grid, empty state |
| `/center` | `Center.tsx` | The plaza: walkable Center, Main Stage + premiere, New Today ring, districts, approach cards, enter→`/c/`, dock w/ universal input, see-it-alive seed, demo clear |
| `/c/:slug` | `VisitView.tsx` | First-person visit, HUD (Build on this / Copy link / Report / Leave→Center), missing-address state, collab join path |
| `/s/:payload` | `ShareView.tsx` | Shared-payload view → routes into visit/play |
| `/d/:payload` | `DeliveredView.tsx` | Order delivery card, live render, hash-mismatch state |
| `/e/:payload` | `EmbedView.tsx` | Embeddable live frame + badge |
| `/legacy` | `App.tsx` | The entire pre-shell app — separate full UI (below) |
| `/intro`, `/intro-legacy` | `JourneyPage`, `Intro.tsx` | **FROZEN** |
| `/accuracy`, `/design`, `/perf`, `/lookdev` | dev/QA | Flagged dev routes |
| `/preview` | branch only | Design exploration (`design-preview`), unmerged — see §4 |
| `/api/*` | `scripts/api-server.mts` | Dev REST bridge :8799, unauthenticated |
| workers | `workers/someday/` | Cloudflare D1/R2/DO scaffold: snapshots, signed asset URLs, rate limits, access |

### Workspace (`/play`) — every control today

- **Top-left**: wordmark · title · save state
- **Top-right**: undo/redo · Library · **Unveil** (primary) · photo→twin · share&export card (Copy / PNG / JSON / Make exports ×5 / glTF / Drawing) · Together (invite lockbar, leave-space) · Details (inspector drawer) · Present
- **Mode tabs**: Build ↔ Be ↔ Drive; per-mode HUDs (inside-room, drive km/h, walk pos) each with own key legends + Leave
- **Be HUD drawers**: Places (spawn/regions/sites teleport), Comfort prefs, You (identity), Set spawn
- **Tool rail**: select/rotate/duplicate (+ world brushes: raise/lower/lake/region), reset view, object list
- **Regions strip** · **selection bar** (focus/rotate/dup/reset/detach/delete) · **object list outline** (objects, sims/runs, versions, branches) · **inspector** (duplicate/reset/delete + atmosphere ops) · **world bar** (setting, seed, time-of-day slider, run/pause, weather ops) · **command bar** (voice mic, / ⌘K, assumed-defaults line, next-op chips, accuracy chip, make-CTA) · **alttray** (choose-a-direction dialog) · **keysheet** dialog · **sim Dock** (measurements + runs) · **sim charts** (mini/overlay) · **compare view** (ghost + delta table) · **GroundingPanel** · **RealizePanel** drawer (quote → deposit → proof → balance → payout) · **Unveil overlay** (arc → naming card → /c/ address) · **DevPanel/materialize** · presence avatars · motion vignette · onboarding nudge · world-stats/challenge chip
- **Legacy-only surfaces** (`App.tsx`): express bar, begin chips + surprise, surfaces (library/memory/thought/together sheets), captures strip, possibility sheet, entity-words, thought-utilities, undo line, walkthrough mode, DevPanel, BusinessPanel

### Cross-cutting

- Command bars exist in **4 places** with different behavior: Home form, Workspace command bar, legacy express bar, plaza dock input
- Stores: LocalStore (localStorage snapshots/posters/payloads), projects (drafts), RemoteStore (worker, behind config)
- Persistence: autosave via history commits; Unveil = save + publish; legacy "Remember this"

---

## 2. Friction map

| # | Friction | Evidence |
|---|---|---|
| F1 | **Two parallel products**: `/play` Workspace and `/legacy` App each have their own canvas, input, library, together mode, undo UI | App.tsx lines ~419–511 vs Workspace chrome |
| F2 | **Four different command bars** with different grammars | Home form → `/play?idea`; Workspace bus; legacy express; plaza `routeInput` |
| F3 | **Naming sprawl**: Library / "Remembered thoughts" / "Your worlds" / "Your Spaces" doors; Save / Unveil / Publish / Share / Together / "Come look at this" | Home lanes, Library, legacy sheets, dock doors |
| F4 | **No persistent navigation** — wordmark + ad-hoc links; `/center` was URL-only until today | route.ts; Home links |
| F5 | **Home is a scroll of ~140 cards** — browsing before doing; Surprise me is one chip among many | Home.tsx lanes |
| F6 | **>2-action reaches**: comfort prefs (Be→Comfort), places teleport (Be→Places), set-spawn (Be→You-adjacent), make exports (Share→×5), keysheet (? key only), inspector edits (select→Details), terrain brushes (world→rail→brush), grounding values | Workspace inventory |
| F7 | **Wizard-adjacent flows**: Realize drawer stages, DevPanel question loop, alttray dialog, Sheet modals (legacy) | RealizePanel, DevPanel, `.sheet[aria-modal]` |
| F8 | **Dead ends**: missing `/c/` → home only; DeliveredView hash-mismatch card; empty library/center states | VisitView:192, DeliveredView:58 |
| F9 | **Two competing embodiment models**: Build/Be/Drive tabs + inside-room mode + plaza walk — different HUDs and key legends | Workspace:960–1015 |
| F10 | **Two design languages**: Night/Graphite shell vs daylight plaza/intro (`--pz-*` is a parallel light system) | tokens.css vs shell.css:783 |
| F11 | **Duplicate controls**: object list in rail AND outline; undo in topbar AND toast AND legacy undo-line; duplicate in selbar AND inspector AND tool | Workspace:1089–1200 |
| F12 | **Save model split**: autosave commits + explicit Unveil=save+publish + legacy "Remember this" — three save verbs | engine, Unveil.tsx, App.tsx:509 |
| F13 | Preview branch is designing the target outside the product — divergence risk | design-preview@8f03eea |

---

## 3. Proposed IA — nothing orphaned

**One product, three spaces, one input.** `/` opens straight into CREATE (Spiegel): canvas-first, the universal bar centered, starting points inside the input's suggestion layer — the gallery scroll is retired into YOURS and input suggestions.

### CREATE — the canvas (was: `/play`, `/legacy` App, Home's create half)

| Feature | Home in CREATE |
|---|---|
| Imagine/interpret/apply intents | Universal bar (same interpreter, everywhere) |
| Direct manipulation | Tool rail — contextual, appears on selection |
| Construction intelligence, grounding, catalog, hybrid visual state | Inspector + GroundingPanel, regrouped as one "how it's built" surface |
| Motion modes + playback + sim runs/charts/compare/stale | Sim dock above the bar (existing pattern, kept) |
| Embodiment (walk/fly/drive/inside) | One "Step in" — the world offers the right mode; one HUD grammar |
| Worlds: time/weather/regions/brushes/spawn/comfort | Contextual world tools (in-context, not a second toolbar row) |
| Experiment/refine/version graph/branches | Outline → versions (reaches via selection + bar) |
| Realize (quote/exports/purchase) | Realize surface, staged inline not wizard |
| Develop/materialize decisions | DevPanel → "make it real" lane |
| Photo→twin, share/export/capture | Share surface |
| Together/presence/invite | Native canvas presence + invite from bar/`@` |
| Surprise me, undo/redo, autosave, details, present, keysheet, onboarding | Always ≤1 action or in bar |

### GATHER — the shared world (was: `/center`, `/c/`, `/s/`, `/e/` + preview places)

| Feature | Home in GATHER |
|---|---|
| The Center: placements, approach, enter, premiere hour | `/center` as today |
| New Today / districts → **culture rooms** (music, film, story, orchestral per media plan) | Districts become rooms as P3 lands |
| Discovery/feed/moments/memes | Drift + The Now (P6, preview-proven) |
| Published addresses `/c/`, share links `/s/`, embeds `/e/` | Unchanged — GATHER surfaces |
| Unveiling Hour live + presence | P4+ — the stage premiere is already real |

### YOURS — private (was: `/library`, Home's "Your worlds"/continue, private spaces)

| Feature | Home in YOURS |
|---|---|
| Private drafts/projects | Library grid → doors |
| Invited spaces (friends/family) | Doors marked shared |
| Business workspaces, orders (`/d/`), price book | Business lane |
| History (project-level) | Library/history lane |
| Settings: identity, comfort defaults | You surface |
| Captures/"Remembered" | Absorbed into projects |

### THE INPUT — one bar, four grammars collapsed to one

`routeInput` (already the universal router: build/glide/open) becomes the app-wide interpreter: build · navigate · open · search · invite. Same component, same behavior, in CREATE, GATHER dock, YOURS, and the `/` empty state.

### Persistent dock (the only top-level nav)

`[ CREATE — input — GATHER — YOURS ]` bottom-center, receding on movement (the plaza dock already proves this). Wordmark only on `/`.

### Route mapping

`/`→CREATE · `/play*`→CREATE · `/center`→GATHER · `/c/*,/s/*,/e/*`→GATHER surfaces · `/library`→YOURS · `/d/*`→YOURS order · `/legacy`→kept, unlinked (like /intro-legacy) · dev routes unchanged.

---

## 4. Design system proposal

**The seam to resolve**: shell is Night/Graphite; the world (intro, plaza, preview) is warm daylight. The mandate — "starts where the doorways leave off" — says the product is a **light world**. Proposal: promote the existing `[data-theme="light"]` ramp + fold `--pz-*` into `tokens.css` as the canonical product theme; Night survives only where a surface is genuinely a dark room (legacy kept dark internally if desired — it's parked).

- **Palette**: Ivory field, warm-stone depth, titanium ink, First Light reserved for commitment (already enforced by `scripts/firstlight.mts`). Sky-city horizon tint for atmosphere glass.
- **Type**: one family (system stack / bundled Inter), 2 weights; New York serif for editorial moments only.
- **Components**: one library (`src/shell/components.tsx`): Btn, GlassPanel, Chip, Card, Drawer, Seg, Slider, Toast, Label-card, Dock. Legacy bespoke buttons/sheets migrate call-site by call-site; delete only after zero references.
- **Motion**: existing curves; shared-element dock/label transitions; ≤400ms space changes; full reduced-motion.
- **A11y**: AA contrast (light theme already tuned `fg-2` #5F6268), focus ring, labels on all controls, keyboard paths.

### Wireframe 1 — CREATE

```
┌──────────────────────────────────────────────────────────┐
│ · untitled — saved                          undo  Unveil   │   ← hairline chrome, recedes
│                                                          │
│                     [  the canvas  ]                     │   ← creation is the hero
│                                                          │
│                                          ┌───┐           │   ← tool rail: only when a
│                                          │sel│           │     selection exists
│                              ┌──selbar───┤rot│           │
│                              └───────────┤dup│           │
│                                          └───┘           │
│   presence ··        ┌──────────── sim dock ─────────┐   │   ← only when runs exist
│   [●][○]             │  CREATE │  say it…      │ GATHER │ YOURS │  ← THE DOCK
└──────────────────────────────────────────────────────────┘
```

### Wireframe 2 — GATHER (the Center — already ~80% there)

```
┌──────────────────────────────────────────────────────────┐
│                                                          │
│              colonnade      ___stage___                   │
│            arcs        ___(  veil  )___                  │
│       · · · ring of New Today · · ·                      │
│                                                          │
│   ┌──────────────────┐                                   │
│   │ the cabin        │  ← approach card, fades in/out    │
│   │ a retreat · by j │                                   │
│   │ Enter ↵          │                                   │
│   └──────────────────┘                                   │
│                                                          │
│        │ CREATE │  where to? make what? │  GATHER │ YOURS │
└──────────────────────────────────────────────────────────┘
```

### Wireframe 3 — YOURS

```
┌──────────────────────────────────────────────────────────┐
│                                                          │
│        continue where you left off                       │
│        ┌──────────────────────────────────┐              │
│        │ ▓ the reading nook           →   │              │
│        └──────────────────────────────────┘              │
│                                                          │
│   your spaces            invited           business      │
│   ┌────┐ ┌────┐ ┌────┐   ┌────┐          ┌────┐         │
│   │    │ │    │ │ +  │   │mom │          │café│         │
│   └────┘ └────┘ └────┘   └────┘          └────┘         │
│                                                          │
│        │ CREATE │   say it…    │ GATHER │  YOURS │       │
└──────────────────────────────────────────────────────────┘
```

---

## 5. Risks / flags

- `/legacy` App.tsx is a full second product — migration means moving every unique surface (captures, possibility sheet, thought utilities, DevPanel, BusinessPanel, express flow) or deciding it stays parked permanently. Biggest single risk; flagged, not assumed.
- Culture rooms/moments exist only as plan + preview — mapped into GATHER but unbuildable until P3/P6 lands.
- Collab "shared-idea mode" lives in legacy today; CREATE presence is native but the invite/scenario surfaces need porting.
- "Every feature ≤2 actions" requires the universal bar to learn open/search/invite verbs — interpreter extension, additive.
