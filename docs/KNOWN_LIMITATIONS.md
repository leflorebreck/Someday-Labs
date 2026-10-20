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

- Shared spaces sync over `BroadcastChannel` — **same device, same origin only**. Two windows on one machine are real peers; remote transport is future work and the UI says so.

## Shell coverage

- The legacy app remains at `/legacy` and is covered by `scripts/browser.ts`.
- `scripts/dbg-*.mts`, `scripts/probe.mts`, `scripts/repro.mts` are development aids, not tests.
- Voice input needs the Web Speech API (Chrome-family); unsupported browsers fall back to typing with a visible hint.
