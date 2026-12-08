// domain-tests.mts — DomainRegistry identification harness.
// 20 authored prompts (5 multi-domain) → selectDomains.
// Pass per prompt: top-scored domain == expected[0]; for multi-domain
// prompts every expected id must appear in the selection.
// DOM-free, deterministic, no model calls.
import { selectDomains, type DomainId } from '../src/domains/registry';

const cases: { text: string; expected: DomainId[] }[] = [
  // single-domain
  { text: 'a walnut espresso machine with chrome accents', expected: ['product_industrial'] },
  { text: 'a minimalist kettle with a gooseneck spout', expected: ['product_industrial'] },
  { text: 'a cozy reading nook with a bookshelf and a floor lamp', expected: ['architecture_interiors'] },
  { text: 'a sunlit loft apartment with a mezzanine bedroom', expected: ['architecture_interiors'] },
  { text: 'a two-stage rocket with a recovery parachute', expected: ['mechanical'] },
  { text: 'a scissor-lift mechanism for a workshop table', expected: ['mechanical'] },
  { text: 'a bluetooth soil sensor with a solar trickle charger', expected: ['electronics_hardware'] },
  { text: 'a rugged laptop for field engineers', expected: ['electronics_hardware'] },
  { text: 'a lightweight gravel bike with a steel frame', expected: ['automotive_transport'] },
  { text: 'a compact electric delivery van for narrow streets', expected: ['automotive_transport'] },
  { text: 'a bias-cut silk slip dress with a cowl neckline', expected: ['fashion_apparel'] },
  { text: 'a modular capsule wardrobe for business travel', expected: ['fashion_apparel'] },
  { text: 'a subscription meal-prep delivery service for busy nurses', expected: ['business_operations'] },
  { text: 'a pollinator-friendly front yard with native grasses', expected: ['landscape_environment'] },
  { text: 'a cozy fantasy tavern for a tabletop rpg campaign', expected: ['worldbuilding_entertainment'] },
  // multi-domain
  { text: 'a restaurant that sells its own branded hot sauce',
    expected: ['architecture_interiors', 'business_operations'] },
  { text: 'a boutique hotel lobby with a small retail corner',
    expected: ['architecture_interiors', 'business_operations'] },
  { text: 'a food truck that parks at construction sites',
    expected: ['automotive_transport', 'business_operations'] },
  { text: 'a smart greenhouse with a wifi irrigation controller',
    expected: ['landscape_environment', 'electronics_hardware'] },
  { text: 'a hotel rooftop bar with container gardening',
    expected: ['architecture_interiors', 'landscape_environment'] },
];

let pass = 0;
const rows: string[] = [];
for (const c of cases) {
  const sel = selectDomains(c.text);
  const topOk = sel[0]?.id === c.expected[0];
  const allOk = c.expected.every((e) => sel.some((s) => s.id === e));
  const ok = topOk && allOk;
  if (ok) pass++;
  rows.push(`  ${ok ? 'ok ' : 'FAIL'} "${c.text}"\n      want ${c.expected.join(' + ')}` +
    `\n      got  ${sel.map((s) => `${s.id}@${s.score}`).join(', ') || '(none)'}`);
}
console.log('DOMAIN SELECTION — 20 prompts\n' + rows.join('\n'));
console.log(`\nRESULT: ${pass}/20`);
process.exit(pass >= 18 ? 0 : 1);
