// FIRST LIGHT — the warm accent appears in exactly two places:
// the commitment action (.btn.commitment) and the intro's reveal
// (.intro-horizon). This lint fails if --first-light or its hexes
// show up anywhere else in shipped styles/markup.
//
// Allowlist (selector-scoped):
//   tokens.css   — the --first-light token definition itself
//   shell.css    — .btn.commitment (background), .swatch-fill.firstlight (design-page specimen)
//   intro.css    — .intro-horizon (the reveal)
//   this file    — the rule

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const HEX = /#F3C98B|#F7E6CF/i;
const VAR = /--first-light/;

interface Allow { file: RegExp; selectors: RegExp[] }
const ALLOW: Allow[] = [
  { file: /tokens\.css$/, selectors: [/^--first-light$/] },
  { file: /shell\.css$/, selectors: [/^\.btn\.commitment$/, /^\.swatch-fill\.firstlight$/, /^\.delivered-card$/] },  // +.delivered-card (Phase 4): the finished piece's reveal — the directive's second First Light surface
  { file: /intro\.css$/, selectors: [/^\.intro-horizon$/] },
  // the I2 journey (intro2.css): .journey-hair is the Act-2 boot
  // reveal (the same surface .intro-horizon served); the committing
  // pill is the moment of commitment per §6.1
  { file: /intro2\.css$/, selectors: [/^\.journey-hair$/, /^\.journey-form\.committing \.journey-pill$/] },
  // the /design token sheet documents the token itself — not a product use
  { file: /DesignPage\.tsx$/, selectors: [/.*/] },
  { file: /firstlight\.mts$/, selectors: [/.*/] },
];

const files: string[] = [];
const walk = (dir: string) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'eval' && e.name !== 'dist') walk(p); continue; }
    if (/\.(css|tsx?|html)$/.test(e.name)) files.push(p);
  }
};
walk('src');
walk('scripts');

let failed = 0;
for (const file of files) {
  const src = readFileSync(file, 'utf8');
  if (!VAR.test(src) && !HEX.test(src)) continue;
  const allow = ALLOW.find((a) => a.file.test(file));
  const lines = src.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!VAR.test(line) && !HEX.test(line)) continue;
    if (/^\s*(\/\/|\/\*|\*)/.test(line)) continue; // comments may name it
    if (allow) {
      // whole-file allowance (the lint itself, the /design token sheet)
      if (allow.selectors.some((rx) => rx.source === '.*')) continue;
      // the token definition line, or a rule for an allowed selector
      if (/--first-light\s*:/.test(line) && /tokens\.css$/.test(file)) continue;
      // find the selector this declaration belongs to — walk back
      // to the line containing '{' (handles one-line rules too)
      let sel = '';
      for (let j = i; j >= 0; j--) {
        const s = lines[j]!;
        const brace = s.indexOf('{');
        if (brace >= 0) { sel = s.slice(0, brace).trim(); break; }
        if (s.includes('}')) break;
      }
      const sels = sel.split(',').map((x) => x.trim()).filter(Boolean);
      if (allow.selectors.some((rx) => sels.some((s) => rx.test(s)))) continue;
    }
    console.error(`  ${file}:${i + 1}  ${line.trim().slice(0, 100)}`);
    failed++;
  }
}
if (failed) {
  console.error(`\nfirstlight: ${failed} use(s) outside the two allowed surfaces`);
  console.error('  allowed: .btn.commitment (shell.css), .intro-horizon (intro.css), token def (tokens.css)');
  process.exit(1);
}
console.log('firstlight: only the commitment action and the reveal use it');
