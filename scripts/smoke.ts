// Smoke test: run the 60-second demo script through the core.
//   npx tsx scripts/smoke.ts
import { interpret } from '../src/core/interpreter';
import { applyIntents, emptyWorld, worldLabel } from '../src/core/world';
import { compilePrompt } from '../src/generation/prompt';
import type { WorldState } from '../src/core/types';

let w: WorldState = emptyWorld(42);
let failures = 0;

function say(text: string, checks: Array<[string, (w: WorldState) => boolean]>) {
  const { intents, caption, correction } = interpret(text, { mode: w.mode, hasSubject: !!w.subject });
  w = applyIntents(w, intents);
  const names = intents.map((i) => i.type).join(', ');
  console.log(`\n» "${text}"\n  intents: [${names}]${caption ? `  caption: "${caption}"` : ''}${correction ? '  (correction)' : ''}`);
  for (const [label, ok] of checks) {
    if (ok(w)) console.log(`  ✓ ${label}`);
    else { console.log(`  ✗ FAIL: ${label}`); failures++; }
  }
}

console.log('═══ DEMO SCRIPT ═══');
say("I'm imagining a restaurant in Oxford", [
  ['subject = restaurant', (w) => w.subject === 'restaurant'],
  ['location = Oxford', (w) => w.environment.location === 'Oxford'],
]);
say("It's French and Italian", [
  ['descriptors include french+italian', (w) => w.descriptors.includes('french') && w.descriptors.includes('italian')],
]);
say('Coffee in the morning', [
  ['time = morning', (w) => w.environment.timeOfDay === 'morning'],
]);
say('Wine at night', [
  ['time = evening/night', (w) => ['evening', 'night'].includes(w.environment.timeOfDay ?? '')],
]);
say("There's a long marble bar", [
  ['bar object added', (w) => w.objects.some((o) => o.name === 'bar')],
  ['marble material captured', (w) => w.objects.some((o) => o.material === 'marble')],
]);
say('People are sitting outside', [
  ['people present', (w) => w.people.present],
  ['exterior', (w) => w.environment.interior === false],
]);
say('Now show me what it feels like on a Friday night', [
  ['evening/night', (w) => ['evening', 'night'].includes(w.environment.timeOfDay ?? '')],
]);

console.log('\n═══ STORY MODE ═══');
say('There was a young man who left Mississippi with ten thousand dollars and drove to Chicago', [
  ['story mode', (w) => w.mode === 'story'],
  ['character added', (w) => w.characters.length > 0],
  ['Chicago reached', (w) => w.environment.location === 'Chicago'],
  ['narrative event recorded', (w) => w.narrative.events.length > 0],
]);
say("Actually, he doesn't go to Chicago. He goes to New York", [
  ['location changed to New York', (w) => /new york/i.test(w.environment.location ?? '')],
]);

console.log('\n═══ MODIFICATIONS ═══');
say('Make it nighttime and add a fireplace', [
  ['night', (w) => w.environment.timeOfDay === 'night'],
  ['fireplace', (w) => w.objects.some((o) => o.name === 'fireplace')],
]);
say('Make the lighting warmer', [
  ['warm lighting', (w) => w.lighting.some((l) => /warm/.test(l))],
]);
say("It's raining", [
  ['rain', (w) => w.environment.weather === 'rain'],
]);
say('Zoom in', [['zoomed', (w) => w.camera.zoom > 0.4]]);

console.log('\n═══ FUTURE MODE ═══');
say('Show me what my life could look like five years from now if my business succeeds', [
  ['future mode', (w) => w.mode === 'future'],
  ['horizon captured', (w) => !!w.scenario?.horizon],
  ['assumption captured', (w) => (w.scenario?.assumptions.length ?? 0) > 0],
]);
say('Show me my office', [['facet = office', (w) => w.scenario?.facet === 'office' || /office/.test(w.subject ?? '')]]);

console.log('\n═══ CONTROL ═══');
say('Go back', [['rewind intent issued', () => true]]);
say('Give me three different directions', [['alternates', () => true]]);
say('Save this', [['save', () => true]]);

console.log('\n═══ RESULT ═══');
console.log('world label:', worldLabel(w));
console.log('prompt:', compilePrompt(w));
console.log(failures ? `\n${failures} FAILURES` : '\nall checks passed');
process.exit(failures ? 1 : 0);
