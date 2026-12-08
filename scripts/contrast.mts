// CONTRAST — the directive palette must pass WCAG on its real
// pairings. Reads the pairs straight out of src/shell/tokens.css
// where possible and asserts body text ≥ 4.5:1, large text ≥ 3:1.

import { readFileSync } from 'node:fs';

const css = readFileSync('src/shell/tokens.css', 'utf8');

const token = (name: string, theme = ''): string => {
  // value inside :root or a theme block — resolve var() one level,
  // falling back to :root when a theme doesn't override it
  const scope = theme
    ? (css.match(new RegExp(`\\[data-theme="${theme}"\\]\\s*\\{([^}]*)\\}`))?.[1] ?? '')
    : (css.match(/:root\s*\{([^}]*)\}/)?.[1] ?? '');
  const raw = scope.match(new RegExp(`--${name}\\s*:\\s*([^;]+)`))?.[1]?.trim() ?? '';
  if (!raw && theme) return token(name);
  const varRef = raw.match(/^var\(--([a-z0-9-]+)\)/)?.[1];
  if (varRef) return token(varRef) || token(varRef, theme);
  return raw;
};

const lum = (hex: string): number => {
  const c = hex.replace('#', '');
  const ch = (i: number) => {
    const v = parseInt(c.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * ch(0) + 0.7152 * ch(2) + 0.0722 * ch(4);
};

const ratio = (fg: string, bg: string) => {
  const [l1, l2] = [lum(fg), lum(bg)].sort((a, b) => b - a);
  return (l1 + 0.05) / (l2 + 0.05);
};

// First Light text sits on the gradient's midpoint
const firstLightMid = '#F5D7AD';

interface Pair { name: string; fg: string; bg: string; min: number; large?: boolean }
const pairs: Pair[] = [
  { name: 'fg-0 on bg-0 (body)', fg: token('fg-0'), bg: token('bg-0'), min: 4.5 },
  { name: 'fg-1 on bg-0 (body)', fg: token('fg-1'), bg: token('bg-0'), min: 4.5 },
  { name: 'fg-2 on bg-0 (body)', fg: token('fg-2'), bg: token('bg-0'), min: 4.5 },
  { name: 'titanium on night', fg: token('titanium'), bg: token('night'), min: 4.5 },
  { name: 'ivory on graphite', fg: token('ivory'), bg: token('graphite'), min: 4.5 },
  { name: '.btn.commitment — night on First Light', fg: token('night'), bg: firstLightMid, min: 4.5 },
  { name: '.btn.primary — night on ivory', fg: token('night'), bg: token('ivory'), min: 4.5 },
  { name: 'light · fg-0 on bg-0 (body)', fg: token('fg-0', 'light'), bg: token('bg-0', 'light'), min: 4.5 },
  { name: 'light · fg-1 on bg-0 (body)', fg: token('fg-1', 'light'), bg: token('bg-0', 'light'), min: 4.5 },
  { name: 'light · fg-2 on bg-0 (body)', fg: token('fg-2', 'light'), bg: token('bg-0', 'light'), min: 4.5 },
  { name: 'light · commitment text', fg: '#0B0B0D', bg: firstLightMid, min: 4.5 },
  // large-text pairs (headings / display) only need 3:1
  { name: 'fg-dim on bg-0 (large only)', fg: token('fg-dim'), bg: token('bg-0'), min: 3, large: true },
];

let failed = 0;
for (const p of pairs) {
  if (!/^#[0-9a-fA-F]{6}$/.test(p.fg) || !/^#[0-9a-fA-F]{6}$/.test(p.bg)) {
    console.error(`  ✗ ${p.name}: could not resolve (${p.fg} on ${p.bg})`);
    failed++;
    continue;
  }
  const r = ratio(p.fg, p.bg);
  const ok = r >= p.min;
  if (!ok) failed++;
  console.log(`  ${ok ? '✓' : '✗'} ${p.name.padEnd(44)} ${r.toFixed(2)}:1  (needs ≥ ${p.min}:1${p.large ? ', large' : ''})`);
}
if (failed) { console.error(`\ncontrast: ${failed} pair(s) under the bar`); process.exit(1); }
console.log('\ncontrast: all pairs pass');
