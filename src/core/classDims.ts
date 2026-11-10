// Class-typical dimensions — DATA, not constructors. The last rung of the
// dims fallback ladder: when an entity's identity is confirmed but no
// published or parent dimensions exist, these provide assumed envelopes
// so the build proceeds honestly labeled. Matching runs against the
// entity label and candidate descriptions, not the raw utterance.
// Values are medians for the class, never engineering specs.

export interface ClassDims { l: number; w: number; h: number; label: string }

export const CLASS_DIMS: [RegExp, ClassDims][] = [
  [/cathedral|basilica|abbey|minster|church/i, { l: 110, w: 48, h: 62, label: 'cathedral' }],
  [/saguaro/i, { l: 0.8, w: 0.8, h: 12, label: 'saguaro cactus' }],
  [/cactus/i, { l: 0.6, w: 0.6, h: 2.4, label: 'cactus' }],
  [/trebuchet|catapult|siege/i, { l: 18, w: 9, h: 15, label: 'siege engine' }],
  [/longship|viking ship|galley|galleon/i, { l: 24, w: 5.5, h: 8, label: 'longship' }],
  [/biplane/i, { l: 6.2, w: 8.5, h: 3, label: 'biplane' }],
  [/aircraft|airplane|aeroplane|fighter|jet\b/i, { l: 14, w: 11, h: 4.5, label: 'aircraft' }],
  [/moai/i, { l: 1.9, w: 1.5, h: 9, label: 'moai statue' }],
  [/statue|monument|sculpture/i, { l: 1.8, w: 1.4, h: 4, label: 'statue' }],
  [/stratocaster|telecaster|les paul|electric guitar/i, { l: 1.0, w: 0.34, h: 0.09, label: 'electric guitar' }],
  [/guitar/i, { l: 1.02, w: 0.38, h: 0.11, label: 'guitar' }],
  [/air jordan|sneaker|trainer|basketball shoe/i, { l: 0.33, w: 0.12, h: 0.18, label: 'sneaker' }],
  [/shoe|boot|footwear/i, { l: 0.31, w: 0.11, h: 0.12, label: 'shoe' }],
  [/suv|crossover|cayenne|x5\b|q7\b/i, { l: 4.9, w: 1.95, h: 1.7, label: 'SUV' }],
  [/coupe\b/i, { l: 4.8, w: 1.92, h: 1.62, label: 'coupé' }],
  [/sedan|saloon|hatchback|wagon|car\b|automobile/i, { l: 4.7, w: 1.85, h: 1.45, label: 'car' }],
  [/golden retriever|labrador|alsatian|german shepherd/i, { l: 0.95, w: 0.26, h: 0.58, label: 'large dog' }],
  [/dog|hound|terrier|puppy/i, { l: 0.6, w: 0.2, h: 0.4, label: 'dog' }],
  [/cat\b|kitten/i, { l: 0.46, w: 0.14, h: 0.25, label: 'cat' }],
  [/horse|mare|stallion/i, { l: 2.4, w: 0.55, h: 1.7, label: 'horse' }],
  [/tree|oak|pine|birch/i, { l: 9, w: 9, h: 14, label: 'tree' }],
  [/tower|spire|skyscraper/i, { l: 30, w: 30, h: 180, label: 'tower' }],
  [/chair|rocking|armchair/i, { l: 0.62, w: 0.6, h: 1.05, label: 'chair' }],
  [/ship|boat|vessel|sail/i, { l: 18, w: 5, h: 7, label: 'ship' }],
  [/animal|creature|beast/i, { l: 1.2, w: 0.4, h: 0.7, label: 'animal' }],
];

export function classDimsFor(text: string): ClassDims | null {
  for (const [re, d] of CLASS_DIMS) if (re.test(text)) return d;
  return null;
}
