// INTRO COPY — every word is verbatim from docs/product/entry.md
// §2/§2A. Never invent copy here; propose changes in the phase
// report instead (§12.8). The copy truth table (§2A rule 3): each
// claim line is keyed to a capability flag — a line whose flag is
// off never renders, and no line exists without a flag.

// ── the truth table ───────────────────────────────────────────
// capability flags reflect what ships TODAY. Flip only when the
// capability is real and passing its Master Directive bar.
export const CAPABILITIES = {
  /** the engine builds a spatial object from a sentence — shipped */
  build3d: true,
  /** speech edits the same object in place — shipped */
  voiceEdit: true,
  /** realize flow: exports + purchase — shipped (test mode, Phase 4) */
  madeReal: true,
  /** walk inside generated worlds (avatar/spawn) — shipped */
  stepInside: true,
  /** Act 5a proof beat — OFF: the engine doesn't hit the realism
      bar on Medium yet. Stays behind ?proof=1 until it does. */
  proofBeat: false,
} as const;

export type CapabilityFlag = keyof typeof CAPABILITIES;

export interface Claim { line: string; flag: Exclude<CapabilityFlag, 'proofBeat'> }

// §2 Act 5b — the Titanium capability lines, each gated on its flag
export const CLAIMS: Claim[] = [
  { line: 'It appears in 3D in seconds.', flag: 'build3d' },
  { line: 'Change anything by saying so.', flag: 'voiceEdit' },
  { line: "When it's right, have it made.", flag: 'madeReal' },
  { line: 'Or step inside it.', flag: 'stepInside' },
];

/** claims whose capability flag is live — the only lines that may render */
export const liveClaims = () => CLAIMS.filter((c) => CAPABILITIES[c.flag]);

// ── act copy (§2 verbatim) ────────────────────────────────────
export const COPY = {
  act1a: "Every building you've ever walked into was once a sentence.",
  act1b: 'Most never leave the notebook.',
  seal: 'Close your eyes.',
  wordmark: 'SOMEDAY',
  promise: 'Describe anything. See it in 3D.',
  act3: 'Now open them.',
  act4: 'Everything here began as a sentence.',
  proofLine: 'Say it. See it. Change it.',
  yours: "This one's yours.",
  fieldLabel: 'Describe what you want to make.',
  makeIt: 'Make it',
  speakInstead: 'Speak instead',
  signature: 'Speak it into existence. Literally.',
  explore: 'Explore first',
  skip: 'Skip',
  enter: 'Enter',
  sound: 'Sound',
} as const;

// §2 Act 4 hero captions — the quoted sentence a person would say.
// The second caption line (measured build time) renders ONLY when a
// real engine build produced the object — today none are, so none
// carry it (§9 no false credit).
export const HERO_CAPTIONS: Record<string, string> = {
  house: '"A glass house on the cliff, facing east."',
  hotel: '"A hotel above the weather. Every window lit."',
  cafe: '"A café at the top of the lift."',
  moto: '"An electric motorcycle for mountain roads."',
  machine: '"A machine that turns a circle into a line."',
};

// §2 Act 5b — the three cycling placeholders, 4 s each
export const PLACEHOLDERS = [
  'A cabin with a reading nook facing the mountains.',
  'A camera bag that fits a 70–200 lens.',
  'A lodge bar with the fireplace in the middle.',
] as const;

// §2 Act 5a — the proof-beat sentences (flagged off)
export const PROOF_SENTENCES = [
  'A reading chair by the window, oak and linen.',
  'Lower the back.',
] as const;

// ── the copy schedule: progress windows → lines ───────────────
// One line on screen at a time (§5 "one thing at a time"). Windows
// never overlap; captions hold only while their hero is in focus.
export interface CopyWindow {
  id: string;
  /** timeline range [a,b) in 0..1 */
  a: number; b: number;
  text: string;
  /** lower third or dead center — never both (§5) */
  place: 'lower' | 'center';
}

export const COPY_SCHEDULE: CopyWindow[] = [
  { id: 'act1a', a: 0.012, b: 0.068, text: COPY.act1a, place: 'lower' },
  { id: 'act1b', a: 0.076, b: 0.135, text: COPY.act1b, place: 'lower' },
  { id: 'seal', a: 0.150, b: 0.225, text: COPY.seal, place: 'center' },
  // 0.225–0.30: seal → black → boot overlay carries the frame
  { id: 'act3', a: 0.345, b: 0.435, text: COPY.act3, place: 'lower' },
  // Act 4 hero captions ride focus windows (see journey.ts HEROS)
  { id: 'act4', a: 0.455, b: 0.505, text: COPY.act4, place: 'lower' },
  { id: 'proof', a: 0.855, b: 0.925, text: COPY.proofLine, place: 'lower' },
  // Act 5b carries its own block (headline + field) — no line here
];

/** the line on screen at progress u — hero captions injected by the caller */
export function copyAt(u: number, captions: CopyWindow[]): string | null {
  for (const w of captions) if (u >= w.a && u < w.b) return w.text;
  return null;
}
