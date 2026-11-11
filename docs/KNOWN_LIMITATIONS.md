# Known limitations

Stated plainly, so nothing in the product implies more than it does.

## Rendering & imagery

- **Image providers are optional.** Gemini requires the `/api/imagine/*` proxy (dev/preview only, or a hosted equivalent via `VITE_IMAGINE_IMAGE_ENDPOINT`). Pollinations anonymous quota returned HTTP 403 during verification — availability is not guaranteed. Without a provider, the spatial channel (real geometry) and procedural sketches carry the idea honestly; photoreal "final" frames simply don't exist.
- **The spatial viewport needs WebGL2.** When it fails, the shell shows the latest snapshot frame + a typed notice rather than a dead stage.
- **Frames in history are renders of canonical state** — never pretend photographs.

## Simulation

- All solvers are bounded, deterministic approximations. Marble/chair/tower/launcher are rigid-body models; the rocket is an analytical staged-flight model. Run records carry a `warnings` list naming what is *not* modeled (air resistance, spin, scatter, block-to-block contacts, rim bounces, wind). The dock badge names the model kind.
- The tower topples as a rigid column — blocks do not scatter independently.
- Playback is presentation-only: scrubbing interpolates a recording and never re-solves or mutates canonical state.
- Physics "stale" marking is signature-based; it flags runs whose declared dependencies changed — it does not claim the new outcome would differ.

## Persistence & sharing

- **Device-local only.** Saved projects live in `localStorage` + IndexedDB thumbnails. There is no cloud sync; the UI says "Stored on this device", never "Synced".
- Share links encode the entire world inside the URL (deflate + base64url). No server stores anything; very large worlds may exceed practical URL lengths, and the export-JSON path is the fallback.
- Undo is session-scoped (in-memory stacks); the version graph persists.

## Collaboration

- Shared spaces sync over `BroadcastChannel` (same device, same origin) or a WebSocket LAN relay (`?relay=ws://host:port`, `scripts/relay.mts`). The relay is plain ws — **no TLS, no auth, no persistence**; anyone who can reach the port can join any space. There is no cloud; a space lives while a peer keeps it open.
- Canonical ops replicate verbatim (ADR-0005) — a peer applies the same op, not a re-parse. Concurrency is last-writer for overlapping fields; disjoint ops commute. Per-actor undo stays local.
- The Commons is a **remembered-spaces list on this device**, not a hosted directory. A space is live only while a peer keeps it open.

## World engine

- **The avatar is a kinematic capsule**, not rigid-body physics: gravity/contact on the heightfield, wall push-out on building shells, swim at sea level. It does not model momentum, step climbing, or object interaction.
- **R1/R2 path tracing is near-field only.** The tracer collects geometry inside ~400 m (R1) or ~1.2 km (R2) of the camera and substitutes an environment capture for the rest — the horizon is a rendered approximation, honestly labeled "bounded near-field". Water, cloud, and sky shader planes are excluded from the trace and appear only through the environment capture. R3 is named as a not-shipped tier, never silently downgraded; a failed capability probe falls back to R0 with a visible note.
- **In-world drops are one rigid body per placed assembly.** Rapier simulates the assembly as a single body on the heightfield (a rocket tumbles and settles honestly); it does not simulate component breakup, fluid, or soft bodies.
- **Challenges check recorded sim metrics only.** A challenge verdict reads the last run's measured apogee/duration/etc.; it is a goal check, not a certification.

## Developer platform

- **The REST bridge is unauthenticated and single-process** (`scripts/api-server.mts`). It is a local dev bridge over the SDK — no auth, no rate limiting, no isolation. Do not expose it to a network you do not trust.
- **The embed route is a view, not an editor.** `/e/<payload>` mounts the shared world read-only; mutations are not exposed.
- **Buildings are enterable shells** — walls with a real door gap, a floor slab, a roof. Interiors have no furnishings or windows yet.
- **Roads are surface ribbons**, not a navmesh — they follow the terrain and are for reading a town's structure, not for driving simulation.
- **Settlement placement is best-fit seeded search** — on mountains the "flattest" spot may still be a bench; lots flatten into pads so buildings sit true, but street slope is unconstrained.
- **Regions regen re-rolls the patch's terrain** blended at the bounds; it does not re-roll vegetation/structures inside it.

## Shell coverage

- The legacy app remains at `/legacy` and is covered by `scripts/browser.ts`.
- `scripts/dbg-*.mts`, `scripts/probe.mts`, `scripts/repro.mts` are development aids, not tests.
- Voice input needs the Web Speech API (Chrome-family); unsupported browsers fall back to typing with a visible hint.

## Grounded construction

- **Model-proposed geometry is assumed, not measured.** The component graph is a plausible reconstruction scaled/anchored to the grounded envelope; `verifyGrounding` gates the envelope, not part-level fidelity. Parts are editable but individually unverified.
- **The envelope normalizer can asymptote on strongly rotated parts** — a part whose world extent comes from a rotated long axis resists per-axis scaling (observed: golden retriever tail → width +32%). The build commits as a labeled `approximation` rather than converging; no per-part corrective exists yet.
- **Class-typical dims are guesses by design** — labeled `assumed` with 15% tolerance; user overrides mark `stated`.
- **Resolver/proposer/judge lanes share upstream quota unless `IMAGINE_*_KEY` env vars are set** — the free-tier daily cap produces honest 503s/`—` cells, never fabricated results.
- **Multi-generation parent articles surface value conflicts** — the top-ranked value builds; alternatives stay in evidence. Which generation "wins" is insertion order, not recency-aware.
