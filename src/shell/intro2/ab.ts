// A/B FRAMEWORK — §2A rule 10. Built, OFF until launch:
// AB_ENABLED is the single switch and stays false until the
// founder turns the first test on. One test at a time, one metric
// (prompts submitted per visitor). Assignment is 50/50, sticky per
// visitor via localStorage. When off, every lookup resolves to the
// control arm ('A') and nothing is recorded — the scaffold must
// compile and stay silent.

export const AB_ENABLED = false;

const KEY = 'someday.ab';

export interface AbTest { id: string; metric: 'prompts_submitted'; variants: { A: string; B: string } }

// the two spec tests (§2A rule 10) — copy verbatim from the directive
export const AB_TESTS = {
  openingLine: {
    id: 'opening-line', metric: 'prompts_submitted',
    variants: {
      A: "Every building you've ever walked into was once a sentence.",
      B: 'Describe anything. Someday builds it in 3D.',
    },
  },
  ctaLabel: {
    id: 'cta-label', metric: 'prompts_submitted',
    variants: { A: 'Make it', B: 'Build it' },
  },
} as const satisfies Record<string, AbTest>;

export type AbTestId = keyof typeof AB_TESTS;
export type Arm = 'A' | 'B';

/** sticky 50/50 assignment per visitor; 'A' while the framework is off */
export function abVariant(test: AbTestId): Arm {
  if (!AB_ENABLED) return 'A';
  const id = `${KEY}.${AB_TESTS[test].id}`;
  try {
    const cur = localStorage.getItem(id);
    if (cur === 'A' || cur === 'B') return cur;
    const arm: Arm = Math.random() < 0.5 ? 'A' : 'B';
    localStorage.setItem(id, arm);
    return arm;
  } catch { return 'A'; } // private mode — control arm, no record
}

/** the variant's copy — resolves to the control arm while off */
export const abLine = (test: AbTestId): string => AB_TESTS[test].variants[abVariant(test)];
