# Spaces — Phase 1 (S1: Unblock)

**Date:** 2025-12-08 · **Scope:** `src/core/spaceSpec.ts` (new), `src/space/spaces.ts` (new), interpreter/world/ops/accuracy/engine wiring, `src/space/scene.ts` + `render.ts` generated-shell support, `scripts/spaces-s1.mts` scorer.

## 1. What shipped

Every natural-language space ask now runs through a real pipeline — `spaceDraftFromText` (rules interpreter) → `validateSpace` (deterministic solver: footprint, openings, furnishing zones, clearance) → `buildSpaceScene` (shell with segmented walls, real door/window openings, furnishing from the existing catalog, materials from Design DNA). The silent 6×6×3.2 m legacy-room fallback is gated off whenever a `SpaceSpec` exists, and every spec carries an honest `buildState` (`built` / `approximation` / `needs_input`) with a `buildNotes` log of what was dropped and why. Asks the single-room builder cannot honor — multi-room programs, buildings, whole worlds — produce `needs_input` specs that name the missing phase instead of a fake render.

## 2. Screenshots

Interior snapshots of the built prompts live in `eval/spaces/screens/` (`01.png`–`15.png` for the pass-bar set, `17.png`/`18.png`/`21.png` for built multi-category asks). Captured with `npx tsx scripts/spaces-shots.mts` — real `renderSceneSnapshot` output, not mocks. Highlights: prompt 1 reads as a reading room (bookshelves, lamp, rug, beamed ceiling), prompt 9 as a luxury bathroom (vanity, mirror, sconces, tub), prompt 4 as a kitchen (counter run, island, stools, pendants).

## 3. Results against the S1 bar

| Bar | Method | Result |
|---|---|---|
| Distinctness on prompts 1–15 | `scripts/spaces-s1.mts` — canonicalJSON signature of `{shell, furnishing positions+yaws, dna}` per built spec; duplicates flagged | **PASS** — 15/15 distinct signatures |
| Zero legacy-room results | scene.room without `openings` at exactly 6×3.2 m is flagged | **PASS** — 0/30 |
| Plausibility asserts (§10.5) | `spaceProblems` — door clear width ≥0.8 m, door corridor ≥0.9 m clear, no furnishing interpenetration, all items inside footprint, openings on walls | **PASS** — 0 problems on prompts 1–15 |
| All 1–15 produce a spec | buildState ∈ {built, approximation} | **PASS** — 15/15 (13 approximation, 2 built) |
| 16–30 honest, never crashed | buildState ∈ {built, approximation, needs_input} | **PASS** — 8 needs_input, 7 approximation; each needs_input names the missing capability ("multi-room solving is S4", "world generation is S6") |
| General gates | `npm run verify`: boundaries (23 layers) ✓ · smoke ✓ · acceptance (0 fails) ✓ · `tsc -b && vite build` ✓ · lint (0 errors, 3 pre-existing warnings) · `eval:quick` 152/0 | **PASS** |

Determinism: each prompt's `buildScene` was built twice and compared byte-for-byte via `canonicalJSON` — all deterministic.

Per-prompt outcomes (from `eval/spaces/s1.json`):

- **1–10 (named rooms):** all build real shells — reading 4.3×3.5 m, speakeasy bar 7.3×4.7 m, Scandinavian bedroom 4.3×3.5 m, chef's kitchen 4.4×3.2 m, spa 3.5×3.4 m, home office 3.3×3 m, conversation pit 4.6×3.9 m, Kyoto tea room 3.3×3 m, hotel bathroom 3.3×3 m, record shop 6.8×4.1 m.
- **11–15 (vibe-only):** all build as `approximation` with the note "no room type named — built as a lounge-scale room on the stated vibe", each with a different DNA blend.
- **16–30:** multi-room asks (`two-bedroom`, `ten rooms`, `connected rooms`, `house`) and world asks (`village`, `oasis`, `archipelago`, `coastal town`, `forest`, `city`, `canyon`) are honest `needs_input` records with a clarifying question; asks that fold into one room plus zones (`boutique hotel lobby with a bar and a library`, `café with a back patio`, `mountain cabin with a loft`, `restaurant with an open kitchen`) build as `approximation` and record the unbuilt second space.

## 4. Deviations from the directive

- **Named `with`-items are real entities, not just program.** "A café with a fireplace and a piano" produces a space spec AND `fireplace`/`piano` objects, because referents, moves, resizes, and removals only work on entities ("remove the fireplace" must keep working). The scene builder's named-wins rule (`NAMED_ALIAS` in `spaces.ts`) drops the duplicate placement so nothing renders twice. Cost: a named item renders at the generic entity position instead of its solved anchor spot.
- **Business nouns keep their subject kind.** `restaurant`/`café`/`bar`/`shop`/`lobby` asks map to `kind: 'business'` while still producing a `SpaceSpec` — the subject ("small italian restaurant", "tiny italian café") stays the venture the user named, and follow-up object utterances (`there's a marble bar`, `move the bar outside`) behave exactly as before. `"i want to open a 30-room boutique hotel"` still lands on the hotel sim — the space recognizer emits a `needs_input` spec alongside, not instead.
- **Existential openings stay object claims.** "There's a marble bar" is an `add-object`, never a space ask — otherwise mid-story furnishing got swallowed into room specs.
- **Vibe-only asks build, labeled.** "Moody, warm, expensive." produces an `approximation` lounge-scale room rather than a question — the vibe words are enough to guess at, and the guess is disclosed in `buildNotes`.
- **Counter-run stretch is verified.** Counter runs extend along their wall up to 80% of its span but trim back to the collision-checked size if the stretch would hit the door corridor or a neighbor — the stretch happens after placement, so it re-verifies.
- **Camera:** `aerial` is the only exterior shot; `wide`/`establishing` read the room from the doorway. A room has no exterior story in S1.

## 5. Open risks and costs

- **Small rooms honestly lose program.** A 3.3×3 m tea room can't fit four tatami + cushions; those items land in `buildNotes` as dropped-for-clearance and the state stays `approximation`. Right behavior, but prompts with dense programs in small shells may read sparse. S3's furnishing solver is the fix.
- **Furnishing catalog is ~20 concepts**, not the 60 of S3 — uncommon wants fall through to the generic drop note.
- **Vibe→DNA is a 10-entry anchor table**, not the 40-entry S2 library — the S1 screenshots show the blend already differentiating warmth/material/ceiling, but subtle vibes collapse to neighbors.
- **Placements don't back-propagate to entities.** Solver positions belong to placements; a named object that displaces a placement does not inherit the solved position. Worth revisiting in S3 when objects and furnishing unify.
- **Dev-machine disk pressure:** the screenshot pass hit transient ENOSPC on 3 of 18 captures (host at 99% disk); rerunning the ids recovered them.

## 6. Proposal for S2 (Vibe)

Per the directive: the 40-entry vibe library with interpolation across the DNA blend axes (replacing the anchor table), the material library beyond the current wall/floor/accent pick, real lighting rigs (window-driven daylight, fixture pools per room type), reference extraction for material words, and four distinct directions per ask. Pass bar: the vibe-match and directions-differ metrics. `SpaceDNA` already carries every axis S2 needs — `vibeBlend`, `colorTempK`, `materialSet`, `windows`, `ceilingCharacter` — so S2 is a deepening of `dnaFromDraft` + `spaceLights`/`shellMaterials`, not new plumbing.
