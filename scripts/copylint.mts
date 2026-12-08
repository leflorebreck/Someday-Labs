// COPY LINT — the copy bar: specific numbers, no superlatives.
// Scans customer-facing strings in src/**/*.tsx — JSX text nodes,
// aria-label / placeholder / alt / title attributes, strings inside
// JSX expression braces, and toast() copy — for the banned words.
// Comments, classnames, imports, fixtures and eval/ are excluded.
// Pragmatic by design; a false positive means reword or restructure.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'src';
const BANNED = ['best', 'amazing', 'revolutionary', 'seamless', 'world-class',
  'game-changing', 'effortless', 'cutting-edge', 'magic'];
const banned = new RegExp(`\\b(${BANNED.join('|')})\\b`, 'i');

const files: string[] = [];
const walk = (dir: string) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'eval' && e.name !== 'fixtures') walk(p); continue; }
    if (e.name.endsWith('.tsx') && !/\.(test|spec|fixture)\./.test(e.name)) files.push(p);
  }
};
walk(ROOT);

// strip comments without corrupting strings: blank out /* */ blocks
// and // runs — a string containing '://' survives because the //
// check only fires outside quotes (approximated by even quote count
// on the line prefix — pragmatic, not a parser).
function stripComments(src: string): string {
  let out = '';
  let i = 0, inStr: string | null = null;
  while (i < src.length) {
    const c = src[i]!, n = src[i + 1];
    if (inStr) {
      out += c;
      if (c === '\\') { out += n ?? ''; i += 2; continue; }
      if (c === inStr) inStr = null;
      i++; continue;
    }
    if (c === '/' && n === '*') {
      const end = src.indexOf('*/', i + 2);
      const chunk = src.slice(i, end < 0 ? src.length : end + 2);
      out += chunk.replace(/[^\n]/g, ' ');
      i = end < 0 ? src.length : end + 2;
      continue;
    }
    if (c === '/' && n === '/') {
      const end = src.indexOf('\n', i);
      out += ' '.repeat((end < 0 ? src.length : end) - i);
      i = end < 0 ? src.length : end;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') inStr = c;
    out += c; i++;
  }
  return out;
}

interface Hit { file: string; line: number; word: string; text: string }
const hits: Hit[] = [];

const lineOf = (src: string, at: number) => src.slice(0, at).split('\n').length;

function check(file: string, src: string, at: number, text: string) {
  const m = text.match(banned);
  if (!m) return;
  const word = m[1]!.toLowerCase();
  hits.push({ file, line: lineOf(src, at), word, text: text.trim().slice(0, 90) });
}

// attributes that are never customer copy
const SKIP_ATTR = /(?:className|class|style|key|to|href|type|role|id|data-[a-z-]+|aria-hidden|d|viewBox|target|rel|value|min|max|step|name)\s*=\s*$/;

for (const file of files) {
  const src = stripComments(readFileSync(file, 'utf8'));

  // JSX text nodes — between > and <
  for (const m of src.matchAll(/>([^<{}]*[a-zA-Z][^<{}]*)</g)) {
    check(file, src, m.index!, m[1]!);
  }

  // expression-brace string literals {'x'} {"x"} {`x`} —
  // excluded when the brace opens a class/style/etc. attribute
  for (const m of src.matchAll(/\{\s*('[^'\n]*'|"[^"\n]*"|`[^`]*`)\s*\}/g)) {
    const before = src.slice(Math.max(0, m.index! - 60), m.index!);
    if (SKIP_ATTR.test(before)) continue;
    check(file, src, m.index!, m[1]!);
  }

  // customer-facing attributes
  for (const m of src.matchAll(/\b(aria-label|placeholder|alt|title)\s*=\s*("[^"]*"|'[^']*'|\{\s*'[^']*'\s*\}|\{\s*"[^"]*"\s*\})/g)) {
    check(file, src, m.index!, m[2]!);
  }

  // toast copy — toast('...') / toast(`...`)
  for (const m of src.matchAll(/\btoast\(\s*('[^'\n]*'|"[^"\n]*"|`[^`]*`)/g)) {
    check(file, src, m.index!, m[1]!);
  }
}

if (hits.length) {
  console.error(`copylint: ${hits.length} banned word(s) in customer-facing copy`);
  for (const h of hits) console.error(`  ${h.file}:${h.line}  "${h.word}"  — ${h.text}`);
  process.exit(1);
}
console.log(`copylint: clean — ${files.length} tsx files scanned`);
