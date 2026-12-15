# Someday | What has to survive

Design review baseline: `2977054`, main. Source audit, not a regression certificate. No component retired. [Interaction ledger](doorway-controls.md) lists 597 source entries, including 105 intent variants and 14 operation kinds, with line numbers. Templates expand at runtime. [Freeze](doorway-baseline.sha256) includes 20 intro sources (including capitalized Intro.tsx), four assets and ten lookdev files. Preserve the boot gate, prewarm, shared styles, imports and prompt/environment handoff too. Compare the built intro dependency graph before release; source checksums alone cannot prove bundle parity.

## Routes and proposed homes

| Current path or entry | What stays and where it goes |
|---|---|
| Fresh `/`, `/intro`, `/intro-legacy`, `/lookdev` | Gate, threshold, seat/seal/boot/arrive, sky, scrolling, replay, fallback, sound, doorways and harness unchanged. Start the new UI only on the receiving side. |
| Returning `/`, `/play`, `/play/:projectId` | Create. Preserve `idea`, `world`, `home`, `space`, relay and project links. Resume by ID; separate a new blank project from returning home. |
| `/library` | Yours. Direct link opens the same project shelf the project name opens over Create. Work, shared spaces, settings, catalog. |
| `/center` | Gather. Keep plaza pose, districts, premiere queue, arrival, approach, doors, local demos and clearing. Add an equivalent keyboard list of actual works. |
| `/c/:slug` incl. offline fragment | Visit, enter again, join where allowed, build a credited private copy, copy link, report spam/unsafe/copied, leave to Gather, missing work recovery. |
| `/s/:payload` | Read-only share, open a copy, credited remix, Center door, invalid link recovery. Never silently join or publish. |
| `/d/:payload`, `/e/:payload` | Delivery, render and revision verification; embed and open link. Preserve host isolation. Replace in-app embed error reload where possible; explicit exits from frames remain links. |
| `/legacy` | Retain until all unique surfaces have parity. Direct command results for memory, captures, thought, development and other classic tools. |
| `/accuracy`, `/design`, `/perf`, `?perf=1` | Preserve QA flag, design specimens and performance overlay; no change to production exposure. Unknown paths retain home fallback. |

## Capability map

The ledger is the line-level companion to these groups. Keep the current action handlers as the authority. A destination is a proposal, not proof that the action works.

| Current group | Proposed entry and contents |
|---|---|
| AppDock, commands, voice, shortcuts | One input: speak, type, search projects, open places, find actions. `/` focuses; Cmd/Ctrl K finds any eligible action. Preserve local grammars, interim preview, correction, alternatives, explanations, camera requests and speech errors. |
| Workspace title, saves, Details, directions | Project name opens Yours: new, resume, rename, saved status, versions, fork, rewind, alternates, combine, compare, discard direction. Undo/redo stay direct. Present and shortcut guide move to Tools. |
| Library, Catalog, commons | Open, branch, delete with recovery where supported, version counts, remix/twin/business, joined spaces, identity, comfort, audio. Starting points: home portals, presets, machines, products, architecture, filtered prompts and Surprise me. Keep all template data. |
| Construction, reference, twin, hybrid | Add photo/drop, concept catalog, interpreted plans, reference acquisition, sources, identity alternatives, missing values, assumptions, overrides, rebuild, refresh and free interpretation. Keep visual provenance, retries, cached images, spatial state and protected facets separate. |
| Tool rail, outline, selection, inspector | Select or choose by name. Focus, fly, reset camera, drag/position, rotate, duplicate, attach/detach, scale, color/material, labels, descriptors, constraints, parameter edits, reset and remove. Numeric keyboard equivalents for gestures. Preserve IDs, parent transforms, unit semantics and locks. |
| WorldBar, world views and HUDs | Tools or in-scene actions: build in a place, seed, variants, setting, light/time, weather, time controls, terrain up/down/water/regions, evolve, challenge, photo, stats, places, sites, portals, spawn, enter/exit rooms, first-person walk and drive/stop/record. Comfort FOV/bob/vignette, sound/volume, identity and presence. |
| Dock, charts, simulations | Try action changes with the work. Preserve authored, procedural, analytical and physics motion, play/pause/reset, speed, scrub, event seek, trajectories, measures, assumptions, sensitivity, uncertainty, stale runs, rerun, overlays, deltas and explicit keep. Playback, selection and camera are view-only; only an explicit edit or restore commits. |
| Business, fashion, development, Realize | Tools: tiers, costs, ledger, garment adjustments, illustrative results, optimization, requirements, blockers, draft actions, maker, frozen quote/date, deposit, proof, approval, balance, delivery and payout status. Preserve explicit transaction consent and test-provider labels. |
| Together, Visit, shared idea | Invite: access, scope, link, copy, peers, leave, join and permission failures. Preserve shared operations, scenario decisions, participants and talk log. Distinguish device, LAN and configured remote access. No invented cursors or people. |
| Share, Unveil | Share: read-only link, PNG, JSON, portable import, model, drawing and five make exports. Publish a named revision with description, district and credit; skip/replay existing ceremony where supported, copy address, visit or see in Gather. Keep private cancellation. |
| Plaza | Gather: return to center, private/shared doors, glide/search, New Today, stage, approach, lift, reveal, flight, seen history, demo seed/clear. Retain reduced motion. |
| Classic-only paths | Keep express/orb, memory, thought utilities, capture strip, word/entity controls, possibility sheet, walkthrough, rehearsals, focus, named directions, branching futures, scenarios, development, simulations and shared sheets accessible on `/legacy` until explicitly verified in the new homes. |

## Service boundary

No redesign of protocols, access, provider flags or server behavior. Preserve method, body, errors and response for each family:

- Local bridge `scripts/api-server.mts` under `/api`: GET health, world, export, trace; POST say, command, apply, world/generate, import.
- Vite middleware `/api/imagine`: assemble, resolve, propose, twin, status, ground, represent, cinematic, cinematic/status, cinematic/task, pay/config, pay/intent, pay/status, pay/webhook, pay/payout.
- Worker `workers/someday/src/index.ts`: `/c/:slug`, `/api/health`, auth/{magic,verify,session,signout}, snapshots (feed/publish), snapshots/:slug, uploads/:kind, assets/sign, assets/*, objects/*, entries, reports, spaces/:id/access, admin/reports, presence/:slug. Preserve optional relay and provider adapters.

## Friction ranked by consequence

1. **A fresh start can cost work.** `input.ts` routes typed “start over” to `/`, not necessarily a reset. Engine `clear` resets persisted history and both undo stacks. Workspace preset, idea and handoff paths can call `startFresh`. A stored session is not a named project. Flush, checkpoint privately and verify storage before switching; on failure stay put and offer export. Never copy a restricted shared session into private storage without authorization.
2. **The first frame contradicts itself.** “Nothing here yet” sits over furniture; “what to change” precedes any creation. Stage only actual content. Preserve a carried prompt and offer one concrete action if none arrived.
3. **A project and a place look like the same command.** Short phrases containing “center” can trigger navigation. A failed project search in Library can start an idea. Show Open vs Build choices before ambiguous dispatch; a failed search must leave the current project alone.
4. **Saving, inviting and publishing look interchangeable.** Unveil also saves; a copied link need not work off-device. Separate project continuity, edit access, read-only access and publication. Name the audience on the action.
5. **Tools crowd out the evidence.** Rail, inspector and selection repeat controls. Playback and world strips compete with input. Put the next useful verb by the input; keep expert commands directly searchable. Never hide a live recording or a stale result.
6. **Keyboard paths break.** Workspace consumes Tab for Present and Space for playback outside text fields, including focused buttons. Restore native traversal and activation; give Present a separate shortcut. Preserve mode-specific movement and Escape, with a visible exit and focus return.
7. **Failure can mean a blank page or raw detail.** Suspense null, failure toasts, unavailable GL, broken links and gated providers need persistent, specific recovery tied to the work. Keep diagnostics available separately.
8. **Coverage gaps.** No standalone global celebration or playable music, film, story and orchestral rooms found on this main baseline. The local premiere is not global presence. Business models and joined spaces do not prove managed family or business permissions. Reserve Gather destinations and preserve any existing external entry points; no fake rooms, public audience or permissions. Verify deployment and branch parity before claiming coverage.
