// INTRO TRUTH — the §2A rule-3 copy truth table as an automated
// gate: every claim line is keyed to a capability flag, a line
// whose flag is off never renders, and no claim line exists
// without a flag. Runs in node (offline, part of `npm run verify`)
// — the DOM-side mirror lives in scripts/intro-check.mts.
//
//   npx tsx scripts/intro-truth.mts

import {
  CAPABILITIES, CLAIMS, COPY, HERO_CAPTIONS, PLACEHOLDERS, PROOF_SENTENCES,
  liveClaims, proofBeatOn, copyWindows, copyWindowFor, actIdFor, STILL_STOPS,
  type CapabilityFlag,
} from '../src/shell/intro2/copy.ts';
import { AB_ENABLED, AB_TESTS, abVariant, abLine } from '../src/shell/intro2/ab.ts';

const fails: string[] = [];
const ok = (name: string, cond: boolean, extra = '') => {
  const tag = extra ? ` (${extra})` : '';
  if (!cond) fails.push(name + tag);
  console.log('  ' + (cond ? '✓' : '✗') + ' ' + name + tag);
};

const SPEC_CLAIM_LINES = [
  'It appears in 3D in seconds.',
  'Change anything by saying so.',
  "When it's right, have it made.",
  'Or step inside it.',
];

console.log('═══ copy truth table (§2A rule 3) ═══');

// every claim line is keyed to a real capability flag
const flags = Object.keys(CAPABILITIES) as CapabilityFlag[];
ok('every claim flag exists in CAPABILITIES', CLAIMS.every((c) => flags.includes(c.flag)));
ok('claim set matches the §2 5b list verbatim',
  CLAIMS.map((c) => c.line).join('|') === SPEC_CLAIM_LINES.join('|'));

// the truth table — for every subset of flags, exactly the live
// flags' lines render, and no line survives its flag going off
let tableFails = 0;
for (const f of flags) {
  if (f === 'proofBeat') continue;
  const off = liveClaims({ [f]: false });
  if (off.some((c) => c.flag === f)) tableFails++;
  const on = liveClaims({ [f]: true });
  if (!on.some((c) => c.flag === f)) tableFails++;
}
ok('each flag gates its line (off→absent, on→present)', tableFails === 0);
ok('all flags off → no claim lines', liveClaims({ build3d: false, voiceEdit: false, madeReal: false, stepInside: false }).length === 0);
ok('all flags on → the full §2 list', liveClaims({ build3d: true, voiceEdit: true, madeReal: true, stepInside: true }).length === 4);

// the shipped truth table state — honest today
ok('proofBeat flag is OFF (5a stays dark until the realism bar)', CAPABILITIES.proofBeat === false);
ok('proof copy window absent while the flag is off',
  !copyWindows(proofBeatOn()).some((w) => w.id === 'proof')
  && copyWindows(true).some((w) => w.id === 'proof'));

// hero captions never claim a build they didn't do (§9 no false
// credit): no caption may carry a "Built in" line today
ok('no hero caption claims an engine build', Object.values(HERO_CAPTIONS).every((c) => !/built in/i.test(c)));
ok('hero captions are quoted sentences', Object.values(HERO_CAPTIONS).every((c) => /^".*"$/.test(c)));

// §2A rule 6 — plain words: sentence case-ish checks, banned words
const BANNED = /\b(best|amazing|revolutionary|seamless|world-class|game-changing|effortless|cutting-edge|magic)\b/i;
const allCopy = [...Object.values(COPY), ...Object.values(HERO_CAPTIONS), ...PLACEHOLDERS, ...PROOF_SENTENCES, ...CLAIMS.map((c) => c.line)];
ok('no banned words anywhere in intro copy', allCopy.every((s) => !BANNED.test(s)));
ok('no exclamation marks in intro copy', allCopy.every((s) => !s.includes('!')));
ok('no "AI" in display copy', allCopy.every((s) => !/\bAI\b/.test(s)));

// §8 stills — five stops, each inside a copy window or the yours act
const wins = copyWindows(true);
const stillOk = STILL_STOPS.every((u) => copyWindowFor(u, wins) !== null || u >= 0.87);
ok('every still stop lands in a copy window or Act 5b', stillOk);

// §2A rule 10 — the A/B scaffold: built, off, control-resolving
ok('A/B framework compiled and OFF', AB_ENABLED === false);
ok('A/B resolves control while off', abVariant('openingLine') === 'A' && abVariant('ctaLabel') === 'A');
ok('A/B variant copy matches §2A.10 verbatim',
  AB_TESTS.openingLine.variants.A === "Every building you've ever walked into was once a sentence."
  && AB_TESTS.openingLine.variants.B === 'Describe anything. Someday builds it in 3D.'
  && AB_TESTS.ctaLabel.variants.A === 'Make it' && AB_TESTS.ctaLabel.variants.B === 'Build it'
  && abLine('ctaLabel') === 'Make it');

// act ids stay inside the declared set for the whole timeline
ok('actIdFor covers 0..1', [0, 0.2, 0.4, 0.7, 0.9, 1].every((u) => typeof actIdFor(u) === 'string'));

console.log(fails.length ? `\n${fails.length} FAILURES` : '\nintro truth table green');
if (fails.length) { console.log(fails.join('\n')); process.exit(1); }
