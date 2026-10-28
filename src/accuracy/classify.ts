// Vision classification for reference imagery — one structured verdict
// per image, schema-validated, cached by content hash, low temperature,
// retried once on invalid output. The classifier itself is injected:
// production wires the configured model proxy; tests inject fakes.
import { hashOf, type KV } from './store';

export type ViewType = 'side' | 'front' | 'top' | 'three-quarter' | 'other';
export interface RefClassification {
  viewType: ViewType;
  kind: 'drawing' | 'photo';
  hasCleanBackground: boolean;
  containsEntity: boolean;
  confidence: number;               // 0..1
}

const VIEWS = new Set(['side', 'front', 'top', 'three-quarter', 'other']);
const KINDS = new Set(['drawing', 'photo']);

export function validClassification(v: unknown): v is RefClassification {
  if (!v || typeof v !== 'object') return false;
  const c = v as Record<string, unknown>;
  return VIEWS.has(c.viewType as string)
    && KINDS.has(c.kind as string)
    && typeof c.hasCleanBackground === 'boolean'
    && typeof c.containsEntity === 'boolean'
    && typeof c.confidence === 'number' && c.confidence >= 0 && c.confidence <= 1;
}

/** The prompt the vision model answers. Structured JSON only — the
    validator is the contract, retries don't widen it. */
export function classifyPrompt(entityLabel: string): string {
  return [
    `You are classifying a reference image of "${entityLabel}" for a 3D reconstruction system.`,
    'Reply with JSON only, no prose:',
    '{ "viewType": "side|front|top|three-quarter|other",',
    '  "kind": "drawing|photo",',
    '  "hasCleanBackground": true|false,',
    '  "containsEntity": true|false,',
    '  "confidence": 0.0-1.0 }',
    '"viewType" is the camera elevation/plan: side = pure profile, front = head-on,',
    'top = plan/bird view, three-quarter = angled perspective, other = unusable.',
    '"kind" is drawing for line art/blueprints/diagrams, photo for photographs.',
    '"hasCleanBackground" is true only if the subject stands on a plain backdrop.',
    '"containsEntity" is false if the image does not actually show the subject.',
  ].join('\n');
}

export type ImageClassifier = (req: { prompt: string; image: Uint8Array; mediaType: string }) => Promise<unknown>;

/**
 * Classify one image — hash-keyed cache first, then the model with one
 * retry on schema-invalid output. Returns null on persistent failure;
 * callers rank what classified, never guess.
 */
export async function classifyImage(
  image: Uint8Array, mediaType: string, entityLabel: string,
  classify: ImageClassifier, cache: KV,
): Promise<RefClassification | null> {
  const key = `cls-${hashOf(image)}`;
  const hit = cache.get(key);
  if (hit) {
    try { const v = JSON.parse(hit); if (validClassification(v)) return v; } catch { /* fall through */ }
  }
  const prompt = classifyPrompt(entityLabel);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const out = await classify({ prompt, image, mediaType });
      const v = typeof out === 'string' ? JSON.parse(stripFence(out)) : out;
      if (!validClassification(v)) continue;
      cache.set(key, JSON.stringify(v));
      return v;
    } catch { /* invalid JSON or classifier failure — retry once */ }
  }
  return null;
}

/** Model occasionally wraps JSON in ```json fences — strip, never reinterpret. */
function stripFence(s: string): string {
  const m = /```(?:json)?\s*([\s\S]*?)```/.exec(s);
  return m ? m[1] : s;
}
