// ─────────────────────────────────────────────────────────────
// OG SHELL — the /c/:slug HTML response. One route serves both
// audiences: crawlers read the og:/twitter: meta and stop;
// visitors get the SPA boot script plus the snapshot meta as
// embedded JSON so the app can open the creation without a
// second fetch. Pure string rendering — fully testable.
// ─────────────────────────────────────────────────────────────

import type { SnapshotMeta } from '../contract';

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** JSON for embedding in a <script> block — `<` is escaped so a
    title like `</script><script>` cannot break out. */
export function embedJson(v: unknown): string {
  return JSON.stringify(v).replace(/</g, '\\u003c');
}

const BRAND = 'someday';

export function renderCreationShell(o: {
  meta: SnapshotMeta;
  origin: string;        // absolute site origin, e.g. https://someday.example.com
  spaEntry: string;      // Pages-hosted SPA bundle path, e.g. /assets/index.js
  posterUrl: string;
}): string {
  const { meta, origin, spaEntry, posterUrl } = o;
  const url = `${origin}/c/${meta.slug}`;
  const title = `${meta.title} — ${BRAND}`;
  // no poster → no image tags at all; a crawler preview with no
  // image is honest, a broken or fabricated one is not
  const imageTags = posterUrl
    ? `<meta property="og:image" content="${escapeHtml(posterUrl)}">
<meta name="twitter:image" content="${escapeHtml(posterUrl)}">
`
    : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<link rel="canonical" href="${escapeHtml(url)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${BRAND}">
<meta property="og:title" content="${escapeHtml(meta.title)}">
<meta property="og:description" content="${escapeHtml(meta.line)}">
<meta property="og:url" content="${escapeHtml(url)}">
${imageTags}<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(meta.title)}">
<meta name="twitter:description" content="${escapeHtml(meta.line)}">
</head>
<body>
<div id="root"></div>
<script id="someday-snapshot-meta" type="application/json">${embedJson(meta)}</script>
<script>window.__SOMEDAY_CREATION__=${embedJson({ slug: meta.slug, payloadUrl: meta.payloadUrl })};</script>
<script type="module" src="${escapeHtml(spaEntry)}"></script>
<noscript>
  <p>${escapeHtml(meta.title)} — a creation on ${BRAND}.</p>
  ${posterUrl ? `<p><img src="${escapeHtml(posterUrl)}" alt="${escapeHtml(meta.title)}" style="max-width:100%"></p>` : ''}
  <p>JavaScript is required to open the live creation.</p>
</noscript>
</body>
</html>`;
}

export function renderCreationGone(o: { slug: string; origin: string }): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>removed — ${BRAND}</title>
<meta name="robots" content="noindex">
</head>
<body>
<p>This creation was removed${''} and is no longer available.</p>
<p><a href="${escapeHtml(o.origin)}/">Back to ${BRAND}</a></p>
</body>
</html>`;
}

export function renderCreationNotFound(o: { origin: string }): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>not found — ${BRAND}</title>
<meta name="robots" content="noindex">
</head>
<body>
<p>Nothing lives at this address.</p>
<p><a href="${escapeHtml(o.origin)}/">Back to ${BRAND}</a></p>
</body>
</html>`;
}
