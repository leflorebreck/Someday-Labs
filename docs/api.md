# Imagine Developer Platform

Three surfaces, one canonical engine. Every mutation a client makes
flows through the same intent → world → diff path the shell uses —
there is no second, narrower world model for developers.

## SDK — `src/sdk`

```ts
import { createImagine } from 'imagine/sdk';   // src/sdk/index.ts

const im = createImagine();

im.say('a red chair');                        // natural language → interpreter → canonical intents
im.command('make it night');                  // deterministic world command → ops → diff
im.apply({ kind: 'world-generate', spec, seed });  // typed canonical ops — undoable, broadcast-aware
im.preview(op);                               // dry-run: the diff, without touching state
im.subscribe((snap) => render(snap.world));   // every change, in order
im.world();                                   // cloned canonical state — read-only
im.exportProject('mesa');                     // v2 .imagine.json — world + full version graph
im.importProject(fileText);                   // resume a file — returns the project id
im.joinSpace('abc123');                       // join a shared space (same-device today)
```

Headless (node): stub `localStorage`, `document.createElement`, and
`fetch` before importing — see `scripts/api-server.mts` for the exact
stubs. `scripts/acceptance.ts` exercises the whole SDK surface in node.

## Local REST bridge — `scripts/api-server.mts`

```
npx tsx scripts/api-server.mts     # → http://localhost:8799
```

| Route | Method | Body → Response |
|---|---|---|
| `/api/health` | GET | `{ok, subject}` |
| `/api/world` | GET | canonical `ImaginationState` |
| `/api/say` | POST | `{text}` → `{changed, subject}` (waits for the interpret commit, ≤6 s) |
| `/api/command` | POST | `{text}` → `{caption, changed, diff}` — 404 if not a world command |
| `/api/apply` | POST | `{ops, label}` → `{changed, diff, caption}` |
| `/api/world/generate` | POST | `{spec?, seed?, label?}` → diff — `defaultSpec` fills missing fields |
| `/api/import` | POST | raw `.imagine.json` text → `{projectId}` — 422 on junk |
| `/api/export` | GET | `?name=` → `{name, file}` — the v2 project file |
| `/api/trace` | GET | the engine's observability log |

Single-process, unauthenticated — a **local dev bridge**, not a
service. Do not expose it publicly; there is no auth, rate limiting,
or isolation. A real hosted API lands behind the same SDK surface.

## Embeddable viewer — `/e/<payload>`

Any share link `/s/<payload>` has a chrome-free twin: swap `/s/` for
`/e/`. It mounts the live world (streaming terrain for generated
worlds, the spatial stage for object scenes) read-only in an iframe,
with a small badge linking back to the full view.

```html
<iframe src="https://your-host/e/N4IgLg…" width="800" height="500"></iframe>
```

The payload is the deflate+base64 share format (`src/shell/share.ts`)
— the world travels inside the URL, no backend required. The embed is
a view, not an editor: mutations are not exposed.

## Packaged viewer — `imagine-embed.js`

`npm run build:embed` emits `dist-embed/` — a standalone viewer bundle
that mounts a live world on any static page, no app shell required:

```html
<script type="module" src="/embed/imagine-embed.js"></script>
<div data-imagine="preset:desert-mesa"></div>
<div data-imagine="<share-payload>" data-imagine-open="https://your-host/s/<payload>"></div>
```

Every `[data-imagine]` element gets a canvas + badge. `preset:<id>`
generates a fresh world from a built-in preset; a share payload shows
the exact world it carried. Serve the whole `dist-embed/` directory —
the entry file lazy-loads its chunk/worker siblings from the same
path. Read-only, no chrome, no mutation surface.

## What is *not* here yet (honest scope)

- Hosted multi-tenant API / accounts — no backend exists; the storage
  adapter seam (`src/state/storage.ts`) is where one lands.
- Internet collab — shared spaces sync same-device (BroadcastChannel)
  or over a LAN relay (`scripts/relay.mts`, plain ws, no auth);
  nothing crosses the open internet yet.
- WebSocket streaming of live ops — `broadcastOps` is the seam; the
  REST bridge is request/response only.
