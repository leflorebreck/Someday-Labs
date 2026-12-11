# Milestone P1 — The Unveiling, /c/{slug}, SnapshotStore

## What ships

**`src/share/` is a new layer.** Store contract types are copied from
`workers/someday/contract.ts` (that file is the source of truth; the
app side keeps its own copy so `src/` never imports outside itself).
`SnapshotStore` is the brief's alias for the contract's `ShareStore`.

| Piece | File | What it does |
|---|---|---|
| Store | `src/share/store.ts` | `ShareStore` interface + `LocalStore` + `RemoteStore` + `storeFor()` selection. Remote activates only when a base URL exists (`localStorage someday.api.base` → `__SOMEDAY_API` → `VITE_SOMEDAY_API`). Visitor hash is a deterministic fnv1a pseudonym, never raw identity. `bucketAllow` is the injectable-clock rate limiter. |
| Pipeline | `src/share/publish.ts` | `freezeWorld` (deep-clone + deep-freeze + stateHash), `slugForHash` (short base36 of hash → deterministic address), `districtFor`, `ipMarksOmitted` (reads `imagine.ip.marks`, default `omit` per §4A), `buildSnapshot` → `PublishedSnapshot` (additive type, canonical state untouched), `publishTo` (upload bytes → publish record), `visitUrl`, lineage side-table `someday.lineage.v1`. |
| Resolve | `src/share/resolve.ts` | `resolveVisit(slug)`: remote meta+payload → LocalStore registry → `#p=` fragment (`decodeShare`). Always returns a fresh decoded world — the store's frozen copy is never handed out. `posterUrlFor` resolves `local:` blob keys to dataURLs. |
| Unveil | `src/share/unveil/Unveil.tsx` | Overlay on save completion: letterbox bars → live camera arc (4.8s, view-driven, read-only) → card (Name it / One line / Credited / Lands in → Unveil / Not yet) → success shows `/c/{slug}` + copy + Visit. `pointer-events: none` root — the film never jails the room; reduced motion skips the arc. |
| Visit | `src/share/unveil/VisitView.tsx` | `/c/{slug}` mounts first-person only: `WorldView.enter` (Be) for worlds, `SpatialView.enterWalkthrough` (walk.ts) for rooms, poster/renderSceneSnapshot still for objects with no inside — never third person. Entry + dwell beacons, report popover, copy-link, "Build on this" → private draft + lineage record. Esc-or-exit closes rather than revealing orbit. |
| View APIs | `src/space/render.ts`, `src/world/view.ts` | Additive `unveilArc(durationMs, onDone)` on both views. Spatial sweeps ~153° around `spec.framing` bounds via the existing tween machinery; WorldView arcs around the terrain heart in a new tick branch. Presentation only. |
| Route | `src/shell/route.ts`, `Shell.tsx` | `visit` route `{name:'visit', slug}`, `^/c/([^/?#]+)` matcher, lazy-mounted keyed by slug. |
| Wiring | `src/shell/Workspace.tsx` | `save()` unchanged (still `aria-label="Save"`, still writes the library entry + 'Saved locally' status) — then opens the Unveil. `posterFor` uses live `capturePhoto` for worlds, `renderSceneSnapshot` for object scenes. `lineageFor(projectId)` feeds parentSlug. |
| Gate | `scripts/publish-tests.mts` | 40 deterministic checks in node (same stub pattern as acceptance). Registered in `verify.mts`. Boundaries: `share` layer added, `shell→share` edge added. |

## What works end-to-end (verified)

- `tsc -b` clean · `npm test` green (boundaries/smoke/idea/domain/reference/acceptance) · lint 0 errors, 0 new warnings · build clean · `publish-tests.mts` 40/40.
- **Unveil → address → visit on LocalStore**, fully offline: publish produces `/c/{slug}#p={payload}`; `matchRoute` matches `/c/{slug}`; the `#p=` fragment decodes back to a world whose `stateHash` equals the published hash — the link itself carries the creation, so it works on any device with no backend.
- **Immutability**: published snapshot is deep-frozen; strict-mode mutation throws; editing the source world afterwards leaves the freeze + hash intact; a taken slug refuses different content, identical content republishes idempotently.
- **Determinism**: same world → same `stateHash` → same base36 slug → same `/c/` address.
- **Read-only visit**: decoded visit copy is a fresh object; mutating it never reaches the stored payload (`canonicalJSON` equality asserted).
- **Rate math**: sliding-window buckets — 2 entries/slug/30min (entry + dwell update), 1 report/slug/day, dwell clamped to `DWELL_MAX_MS`; empty-bucket edge caught and fixed (`''` → `['']` → `Number('')===0` poisoning).
- **Lineage**: `someday.lineage.v1` maps draft project → `{parentSlug, lineage}`; "Build on this" clones world + remixes the idea doc (same pattern as `/s/`), records the parent; the draft's later Unveil carries `parentSlug` + chain.
- **No regressions**: share.ts encoding untouched, `/s/` untouched, canonical state shape untouched (PublishedSnapshot is additive), intro files untouched, `.btn.commitment` remains the only new-adjacent First Light surface (allowlisted selector, no new `--first-light` usage). The overlay's `pointer-events: none` root keeps every existing chrome control reachable while it plays.

## Stubbed / untested — honest list

- **RemoteStore is untested.** The worker hasn't deployed; contract-conformant fetch paths exist (PUT uploads, POST snapshots/entries/reports, GET snapshot/feed/session) but zero live calls have run. First contact will surface real drift — say so when it happens.
- **The camera arc's feel is unverified.** `unveilArc` is implemented on both views but no browser journey has watched it yet — sweep angle/radius are tuned by eye, not measured.
- **Poster coverage**: `renderSceneSnapshot` covers object scenes; worlds fall back to live `capturePhoto`; both can return null (no WebGL) — publish proceeds without a poster, honestly.
- **LocalStore is localStorage-bounded.** Payload strings live in the registry's blob keys; posters are best-effort under quota pressure. Heavy worlds can hit the ~5MB cap — the publish lands, the poster drops. No IndexedDB tier yet (contract suggested it; not implemented).
- **Dwell delivery**: beacons fire on unmount/pagehide; a crashed tab loses the dwell report. Entry itself is recorded at resolve time, so a visit is never invisible.
- **feed() is implemented but unused in-app** — no plaza surface renders it yet.

## Measured vs assumed

| | Measured | Assumed |
|---|---|---|
| slug/hash determinism | ✓ gate | — |
| freeze immutability | ✓ gate | — |
| LocalStore round-trip / idempotence / collision | ✓ gate | — |
| route match + fragment fallback | ✓ gate | — |
| rate-limit math | ✓ gate | — |
| Remote wire shape | — | contract-conformant, zero live calls |
| arc duration/cinematics | — | 4.8s sweep, unviewed |
| localStorage headroom for payloads | — | deflated worlds are small; posters are the risk |
| visit feel (Be/walkthrough on a stranger's world) | — | reuses proven view paths |
