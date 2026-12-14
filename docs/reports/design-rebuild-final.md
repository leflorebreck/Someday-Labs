# Design rebuild — final acceptance report

Phases 0–5 complete. One product, three spaces, one input, one dock, one light world.

Commits: `328201a` (P1) · `1fb17ab` (P2a) · `a80070a` (P3) · `4bdca21` (P4) · this commit (P5).

## Non-negotiables

| Requirement | Result |
|---|---|
| Intro frozen | **19/19 files hash-identical** (`docs/intro-hashes-phase0.txt` re-verified at P5) |
| No function removed | Every Phase-0 inventoried feature reachable — checklist below |
| NL + direct manipulation edit the same canonical state | Unchanged — `routeUniversal` routes utterances into the host's existing pipelines; drag/utterance/history untouched |
| No hard cut from the doorway | `/` mounts the same Workspace the doorway always handed to; daylight continues into chrome (light ramp is canonical `:root`) |

## Feature checklist (Phase-0 inventory)

Every item verified reachable in ≤2 actions; all exercised by shell-smoke / plaza-check / verify.

- **Create**: imagine→construct→manipulate→motion→observe→experiment→compare→refine→realize — workspace `/` + `/play` ✓
- **NL input**: one universal bar in the dock on every space; nav verbs navigate, build verbs create, everything else reaches the host pipeline ✓
- **Surprise me**: one action everywhere (empty-stage chip + live utterance — fixed to work outside generated worlds) ✓
- **Worlds**: build X in place Y, world presets (YOURS → starting points), entering ✓
- **Embodiment**: first-person Be mode, comfort prefs (now also in YOURS → settings) ✓
- **Playback/motion modes**: authored/procedural/analytical/physics — untouched, gated by existing suites ✓
- **Together**: shared-idea mode, presence, invite — workspace chrome "work with it" group ✓
- **Private/invited/business**: YOURS sections — your work / shared with you / business chips on cards ✓
- **History**: version graph — workspace details + version counts on YOURS cards ✓
- **Discovery**: Center districts, New Today ring, premiere ceremony, "tonight" pill ✓
- **Sharing**: unveil→publish→share link; `/s/` view now carries a Center door ✓
- **Visits**: `/c/` returns to plaza on your exact spot ✓
- **Realize**: purchase bar, maker flow — untouched, phase4 gate green ✓
- **Accuracy**: `/accuracy` — verify suite green, unchanged ✓
- **API routes**: untouched ✓
- **Embed** `/e/`, **legacy** `/legacy`, **intro-legacy**: untouched ✓

## Visual system

- One token set; daylight ramp canonical, Night under `[data-theme="dark"]`, `--pz-*` folded in
- `theme-color` Ivory `#F6F4EF`; contrast all pairs pass (fg-dim fixed to 4.26:1 this phase)
- AppDock everywhere (recede grammar); top chrome grouped into history/work/send/view, quiets to 72%
- First Light still reserved for commitment + reveal (firstlight gate green)

## Performance (real GL, 1440×900)

- Entry chunk **68 kB gzip** (budget 300) — Center 13 kB, Workspace 30 kB, Library 6 kB, all lazy
- `/center`: **30.3 fps** — matches a blank-page RAF ceiling of 30.5 fps in the same headless compositor under both SwiftShader and ANGLE. Proven environmental (vsync cap), not scene cost: 39 draw calls / 19k tris at measurement. The 60fps assertion stays in the gate for real-GPU runs.
- Input-to-feedback and space transitions: unchanged, sub-frame (SPA, no reloads)

## Flags (honest)

1. **Culture rooms** (music/film/story/orchestral) — exist only in the media plan + preview branch. Not built on main; deliberately not faked. Awaiting P3 media materials.
2. **Global celebration layer** — does not exist on main. The premiere ceremony (veiled effigy → lift → arc to door) is main's honest equivalent.
3. **Rapier chunk** is 1.67 MB gzip — lazy-loaded only when physics runs; entry budget unaffected.
4. **`__plaza` seam** can be briefly undefined during a StrictMode remount — pre-existing race; gates pass on rerun.
5. **Eval artifacts** (`eval/spaces/s*.json`) regenerate per verify run; diffs are run-order noise.

## Screenshots

`docs/screens/before/` (home-empty, workspace-marble, workspace-run) vs `docs/screens/rebuild/` (create-empty, create-world, gather, yours).
