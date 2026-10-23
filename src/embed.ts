// PACKAGED EMBED — a script-tag viewer. One file (plus its emitted
// asset siblings) mounts a live world or object view anywhere:
//
//   <script src="imagine-embed.js" defer></script>
//   <div data-imagine="<share-payload>"></div>
//   <div data-imagine="preset:alpine-lake"></div>
//
// Honest scope: read-only, live WebGL, no chrome. The badge links to
// the source app when data-imagine-open provides a URL — there is no
// hosted Imagine to point at otherwise.
import { decodeShare } from './shell/share';
import { presetById } from './world/presets';
import { defaultSpec } from './core/worldmodel';
import { applyIntents, emptyWorld } from './core/world';
import type { WorldState } from './core/types';

function worldFor(spec: string): { w: WorldState; title: string } | null {
  if (spec.startsWith('preset:')) {
    const p = presetById(spec.slice(7)) ?? null;
    const s = p?.spec ?? defaultSpec('an open world');
    const title = p?.label ?? 'an open world';
    const w = applyIntents(emptyWorld(), [{ type: 'world-generate', spec: s, seed: Math.floor(Math.random() * 1e9) }], []);
    return w.generation ? { w, title } : null;
  }
  const data = decodeShare(spec);
  return data ? { w: data.w, title: data.t } : null;
}

async function mount(el: HTMLElement) {
  const spec = el.getAttribute('data-imagine');
  if (!spec) return;
  const found = worldFor(spec);
  if (!found) { el.textContent = 'That imagine payload did not decode.'; return; }
  el.style.cssText += ';position:relative;display:block;min-height:320px;background:#04070f;border-radius:10px;overflow:hidden';
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
  el.appendChild(canvas);
  const badge = document.createElement('div');
  badge.style.cssText = 'position:absolute;left:10px;bottom:10px;z-index:2;font:12px/1.4 system-ui,sans-serif;color:#cdd7e4;background:rgba(10,14,22,.72);padding:5px 10px;border-radius:7px;backdrop-filter:blur(6px)';
  badge.textContent = found.title;
  const open = el.getAttribute('data-imagine-open');
  if (open) {
    const a = document.createElement('a');
    a.href = open; a.textContent = ' · open in imagine';
    a.style.cssText = 'color:#7ec3ff;text-decoration:none';
    badge.appendChild(a);
  }
  el.appendChild(badge);
  try {
    const want = found.w.generation ? 'world' : 'spatial';
    const m = want === 'world' ? await import('./world/view') : await import('./space/render');
    const view = want === 'world'
      ? new (m as typeof import('./world/view')).WorldView(canvas, found.w)
      : (m as typeof import('./space/render')).createSpatialView(canvas, found.w) as unknown as { dispose(): void };
    (el as HTMLElement & { _imagineView?: unknown })._imagineView = view;
  } catch {
    badge.textContent = `${found.title} — live view needs WebGL on this device`;
  }
}

export function mountAll(root: ParentNode = document) {
  for (const el of root.querySelectorAll<HTMLElement>('[data-imagine]')) {
    if (!(el as HTMLElement & { _imagineView?: unknown })._imagineView) void mount(el);
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mountAll());
  else mountAll();
}
