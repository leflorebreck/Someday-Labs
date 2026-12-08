// CATALOG — model knowledge for ordinary concepts, expressed as data.
//
// A "wooden chair" never earns a retrieval round-trip — but it is not
// dimensionless either. Real objects have typical sizes, components
// and materials that any builder knows. The catalog encodes that
// knowledge honestly: every value is `origin: 'assumed'` — typical,
// not measured — and every component is labeled so edits land on the
// right part. Named real entities still go through retrieval first
// (groundingQuery wins); the catalog only sees ordinary concepts.
//
// The output is the SAME structured spec retrieval produces — a
// Grounding record — so construction, verification, overrides and the
// panel all work identically whether knowledge came from the
// catalog or from published sources.

import type { ComponentForm, WorldObject } from './types';
import { groundId, blankGrounding, type Grounding, type GroundProperty } from './grounding';

export interface CatalogComponent {
  name: string;
  shape: ComponentForm['shape'];
  /** absolute meters — wins over sizeFrac */
  size?: [number, number, number];
  /** fraction of the concept's [length, height, width] envelope */
  sizeFrac?: [number, number, number];
  /** center as a fraction of the envelope: x∈[-.5,.5]·L, y∈[0,1]·H, z∈[-.5,.5]·W */
  positionFrac: [number, number, number];
  rotation?: [number, number, number];
  /** lathe profile as fractions — [radiusFrac of width, yFrac of height] */
  profile?: [number, number][];
  /** tube path as fractions of [length, height, width] */
  pathFrac?: [number, number, number][];
  /** edge softening, meters — upholstery and finished surfaces are never sharp */
  bevel?: number;
  material: string;
  note?: string;
}

export interface CatalogSpec {
  concept: string;
  /** alternate phrasings that mean the same entry — 'bike' → bicycle */
  aliases?: string[];
  label: string;
  /** typical real-world envelope, meters — origin 'assumed' */
  dims: { length: number; width: number; height: number };
  components: CatalogComponent[];
  /** what the catalog knows beyond shape — style, era, construction */
  notes: string[];
}

/** Leg sized as fractions so it rescales with stated dims — `top` is
    the height fraction it reaches, `rFrac` its thickness vs length. */
const leg = (name: string, x: number, z: number, top: number, rFrac: number, material = 'wood'): CatalogComponent =>
  ({ name, shape: 'cylinder', sizeFrac: [rFrac, top, rFrac], positionFrac: [x, top / 2, z], material });

// NOTE — 'chair' is deliberately absent: src/construct/chairAssembly.ts
// already owns it (canonical seat/back/leg-N parts + the tipping sim
// domain). Cataloging it here would fork the representation into a
// static assembly and break 'tip it'. Same for rocket/tower/marble/
// launcher — the construct layer is their home.
export const CATALOG: CatalogSpec[] = [
  {
    concept: 'table', label: 'dining table',
    dims: { length: 1.6, width: 0.9, height: 0.75 },
    notes: ['top height ≈0.74 m — pairs with 0.45 m seating', 'legs inset ~6% of length from the corners'],
    components: [
      { name: 'top', shape: 'box', sizeFrac: [1, 0.05, 1], positionFrac: [0, 0.975, 0], material: 'wood', note: 'the working surface' },
      { name: 'apron', shape: 'box', sizeFrac: [0.9, 0.1, 0.85], positionFrac: [0, 0.9, 0], material: 'wood' },
      { name: 'leg front-left', shape: 'lathe', profile: [[0.031, 0], [0.028, 0.3], [0.033, 0.7], [0.039, 0.85]], positionFrac: [-0.44, 0, -0.4], material: 'wood' },
      { name: 'leg front-right', shape: 'lathe', profile: [[0.031, 0], [0.028, 0.3], [0.033, 0.7], [0.039, 0.85]], positionFrac: [-0.44, 0, 0.4], material: 'wood' },
      { name: 'leg rear-left', shape: 'lathe', profile: [[0.031, 0], [0.028, 0.3], [0.033, 0.7], [0.039, 0.85]], positionFrac: [0.44, 0, -0.4], material: 'wood' },
      { name: 'leg rear-right', shape: 'lathe', profile: [[0.031, 0], [0.028, 0.3], [0.033, 0.7], [0.039, 0.85]], positionFrac: [0.44, 0, 0.4], material: 'wood' },
    ],
  },
  {
    concept: 'desk lamp', label: 'desk lamp',
    dims: { length: 0.3, width: 0.18, height: 0.55 },
    notes: ['two-arm articulation — base, lower arm, upper arm, shade', 'shade throws light downward at the work surface'],
    components: [
      { name: 'base', shape: 'cylinder', sizeFrac: [0.6, 0.045, 1], positionFrac: [0.2, 0.023, 0], material: 'black steel', note: 'weighted' },
      { name: 'lower arm', shape: 'cylinder', size: [0.014, 0.3, 0.014], positionFrac: [0.02, 0.3, 0], rotation: [0, 0, -0.3], material: 'brushed steel' },
      { name: 'upper arm', shape: 'cylinder', size: [0.014, 0.26, 0.014], positionFrac: [-0.12, 0.62, 0], rotation: [0, 0, 0.9], material: 'brushed steel' },
      { name: 'joint', shape: 'sphere', size: [0.03, 0.03, 0.03], positionFrac: [-0.08, 0.45, 0], material: 'black plastic' },
      { name: 'shade', shape: 'lathe', profile: [[0.22, 0], [0.25, 0.02], [0.13, 0.15], [0.10, 0.19]], positionFrac: [-0.19, 0.793, 0], rotation: [0, 0, 0.55], material: 'brushed steel', note: 'open end down' },
      { name: 'bulb', shape: 'sphere', size: [0.04, 0.04, 0.04], positionFrac: [-0.167, 0.78, 0], material: 'glowing frosted glass' },
    ],
  },
  {
    concept: 'wine bottle', label: 'wine bottle',
    dims: { length: 0.092, width: 0.092, height: 0.31 },
    notes: ['bordeaux profile — cylindrical body, steep shoulder, cork neck', 'label band sits at ~55% height'],
    components: [
      { name: 'body', shape: 'lathe', profile: [[0.485, 0], [0.485, 0.62], [0.44, 0.68], [0.17, 0.8], [0.16, 0.97], [0.19, 0.98], [0.17, 1.0]], positionFrac: [0, 0, 0], material: 'bottle glass' },
      // thin paper shell wrapped proud of the glass — a solid cylinder at
      // body radius z-fights and reads as transparency
      { name: 'label', shape: 'lathe', profile: [[0.47, 0.38], [0.5, 0.38], [0.5, 0.6], [0.47, 0.6], [0.47, 0.38]], positionFrac: [0, 0, 0], material: 'cream paper' },
      { name: 'capsule', shape: 'cylinder', size: [0.034, 0.05, 0.034], positionFrac: [0, 0.9, 0], material: 'silver foil' },
      { name: 'punt', shape: 'cylinder', sizeFrac: [0.55, 0.02, 0.55], positionFrac: [0, 0.01, 0], material: 'bottle glass', note: 'the dimple in the base' },
    ],
  },
  {
    concept: 'mug', label: 'mug',
    dims: { length: 0.11, width: 0.082, height: 0.1 },
    notes: ['capacity ≈350 ml at these dimensions', 'handle is sized for two fingers'],
    components: [
      { name: 'cup', shape: 'cylinder', sizeFrac: [0.73, 1.0, 1], positionFrac: [-0.135, 0.5, 0], material: 'glazed ceramic' },
      { name: 'coffee', shape: 'cylinder', sizeFrac: [0.62, 0.01, 0.85], positionFrac: [-0.135, 0.9, 0], material: 'dark brown liquid', note: 'contents surface' },
      { name: 'handle', shape: 'tube', size: [0.01, 0.01, 0.01], pathFrac: [[0.218, 0.7, 0], [0.39, 0.68, 0], [0.45, 0.5, 0], [0.39, 0.32, 0], [0.218, 0.3, 0]], positionFrac: [0, 0, 0], material: 'glazed ceramic' },
    ],
  },
  {
    concept: 'bookshelf', label: 'bookshelf',
    dims: { length: 0.9, width: 0.32, height: 1.8 },
    notes: ['five-bay layout — shelves ~0.4 m apart fits hardcovers upright', 'a back panel keeps it rigid'],
    components: [
      { name: 'side left', shape: 'box', sizeFrac: [0.035, 1, 1], positionFrac: [-0.483, 0.5, 0], material: 'wood' },
      { name: 'side right', shape: 'box', sizeFrac: [0.035, 1, 1], positionFrac: [0.483, 0.5, 0], material: 'wood' },
      { name: 'back', shape: 'box', sizeFrac: [0.93, 0.98, 0.04], positionFrac: [0, 0.5, 0.47], material: 'wood' },
      { name: 'top', shape: 'box', sizeFrac: [0.94, 0.015, 0.95], positionFrac: [0, 0.985, 0], material: 'wood' },
      { name: 'shelf 1', shape: 'box', sizeFrac: [0.93, 0.014, 0.9], positionFrac: [0, 0.24, 0], material: 'wood' },
      { name: 'shelf 2', shape: 'box', sizeFrac: [0.93, 0.014, 0.9], positionFrac: [0, 0.47, 0], material: 'wood' },
      { name: 'shelf 3', shape: 'box', sizeFrac: [0.93, 0.014, 0.9], positionFrac: [0, 0.7, 0], material: 'wood' },
      { name: 'shelf 4', shape: 'box', sizeFrac: [0.93, 0.014, 0.9], positionFrac: [0, 0.93, 0], material: 'wood' },
    ],
  },
  {
    concept: 'sofa', label: 'two-seat sofa',
    dims: { length: 2.0, width: 0.9, height: 0.85 },
    notes: ['seat height ≈0.45 m like a chair; cushions rest on the frame', 'arms ~55% of total height'],
    components: [
      { name: 'frame', shape: 'box', sizeFrac: [0.9, 0.35, 0.9], positionFrac: [0, 0.24, 0], bevel: 0.03, material: 'black fabric', note: 'the structure under the cushions' },
      { name: 'back', shape: 'box', sizeFrac: [0.9, 0.65, 0.22], positionFrac: [0, 0.675, 0.39], bevel: 0.05, material: 'grey fabric' },
      { name: 'arm left', shape: 'box', sizeFrac: [0.09, 0.6, 1], positionFrac: [-0.455, 0.42, 0], bevel: 0.045, material: 'grey fabric' },
      { name: 'arm right', shape: 'box', sizeFrac: [0.09, 0.6, 1], positionFrac: [0.455, 0.42, 0], bevel: 0.045, material: 'grey fabric' },
      { name: 'cushion left', shape: 'box', sizeFrac: [0.4, 0.16, 0.72], positionFrac: [-0.21, 0.47, -0.06], bevel: 0.05, material: 'grey fabric', note: 'seat' },
      { name: 'cushion right', shape: 'box', sizeFrac: [0.4, 0.16, 0.72], positionFrac: [0.21, 0.47, -0.06], bevel: 0.05, material: 'grey fabric', note: 'seat' },
      { name: 'back cushion left', shape: 'box', sizeFrac: [0.4, 0.3, 0.14], positionFrac: [-0.21, 0.68, 0.28], rotation: [0.15, 0, 0], bevel: 0.05, material: 'grey fabric' },
      { name: 'back cushion right', shape: 'box', sizeFrac: [0.4, 0.3, 0.14], positionFrac: [0.21, 0.68, 0.28], rotation: [0.15, 0, 0], bevel: 0.05, material: 'grey fabric' },
      leg('foot front-left', -0.44, -0.38, 0.07, 0.02, 'dark wood'),
      leg('foot front-right', -0.44, 0.38, 0.07, 0.02, 'dark wood'),
      leg('foot rear-left', 0.44, -0.38, 0.07, 0.02, 'dark wood'),
      leg('foot rear-right', 0.44, 0.38, 0.07, 0.02, 'dark wood'),
    ],
  },
  {
    concept: 'door', label: 'interior door',
    dims: { length: 1.0, width: 0.18, height: 2.06 },
    notes: ['slab 0.9×2.03 m — the standard interior leaf', 'handle at ~1.0 m; envelope depth includes its projection'],
    components: [
      { name: 'slab', shape: 'box', sizeFrac: [0.9, 0.985, 0.32], positionFrac: [0, 0.497, 0], bevel: 0.004, material: 'white painted wood' },
      { name: 'jamb left', shape: 'box', sizeFrac: [0.05, 1, 1], positionFrac: [-0.475, 0.5, 0], material: 'white painted wood' },
      { name: 'jamb right', shape: 'box', sizeFrac: [0.05, 1, 1], positionFrac: [0.475, 0.5, 0], material: 'white painted wood' },
      { name: 'head jamb', shape: 'box', sizeFrac: [0.95, 0.025, 1], positionFrac: [0, 0.988, 0], material: 'white painted wood' },
      { name: 'handle', shape: 'cylinder', size: [0.018, 0.13, 0.018], positionFrac: [0.36, 0.5, -0.14], rotation: [Math.PI / 2, 0, 0], material: 'brushed steel' },
      { name: 'hinge top', shape: 'box', size: [0.012, 0.1, 0.06], positionFrac: [-0.45, 0.85, 0.32], material: 'steel' },
      { name: 'hinge bottom', shape: 'box', size: [0.012, 0.1, 0.06], positionFrac: [-0.45, 0.15, 0.32], material: 'steel' },
    ],
  },
  {
    concept: 'laptop', label: 'laptop (open)',
    dims: { length: 0.36, width: 0.28, height: 0.245 },
    notes: ['open envelope — screen leans back ~15° past vertical', 'keyboard deck and trackpad on the base'],
    components: [
      { name: 'base', shape: 'box', sizeFrac: [1, 0.07, 1], positionFrac: [0, 0.035, 0], material: 'aluminum' },
      { name: 'keyboard', shape: 'box', sizeFrac: [0.88, 0.012, 0.4], positionFrac: [0, 0.078, 0.26], material: 'black plastic' },
      { name: 'trackpad', shape: 'box', sizeFrac: [0.4, 0.008, 0.26], positionFrac: [0, 0.075, -0.3], material: 'black glass' },
      { name: 'hinge', shape: 'cylinder', size: [0.015, 0.3, 0.015], positionFrac: [0, 0.07, 0.42], rotation: [0, 0, Math.PI / 2], material: 'aluminum' },
      { name: 'screen', shape: 'box', sizeFrac: [1, 0.96, 0.035], positionFrac: [0, 0.531, 0.375], rotation: [-0.26, 0, 0], bevel: 0.004, material: 'aluminum' },
      { name: 'display', shape: 'box', sizeFrac: [0.92, 0.85, 0.01], positionFrac: [0, 0.525, 0.36], rotation: [-0.26, 0, 0], material: 'glossy black plastic', note: 'the lit face' },
    ],
  },
  {
    concept: 'kettle', label: 'stovetop kettle',
    dims: { length: 0.26, width: 0.18, height: 0.24 },
    notes: ['belly sits low — the heat goes into the water, not the air', 'spout and handle oppose each other for a balanced pour'],
    components: [
      { name: 'body', shape: 'lathe', profile: [[0.06, 0], [0.44, 0.02], [0.5, 0.12], [0.52, 0.35], [0.5, 0.55], [0.42, 0.68], [0.3, 0.74], [0.27, 0.8]], positionFrac: [0, 0, 0], material: 'brushed steel', note: 'the water chamber' },
      { name: 'lid', shape: 'cylinder', sizeFrac: [0.5, 0.06, 0.5], positionFrac: [0, 0.83, 0], material: 'steel' },
      { name: 'knob', shape: 'sphere', size: [0.03, 0.03, 0.03], positionFrac: [0, 0.88, 0], material: 'black bakelite' },
      { name: 'spout', shape: 'tube', size: [0.02, 0.02, 0.02], pathFrac: [[0.36, 0.55, 0], [0.44, 0.62, 0], [0.48, 0.72, 0]], positionFrac: [0, 0, 0], material: 'brushed steel', note: 'pours clear of the handle' },
      { name: 'handle', shape: 'tube', size: [0.018, 0.018, 0.018], pathFrac: [[-0.34, 0.7, 0], [-0.42, 0.82, 0], [-0.4, 0.92, 0], [-0.24, 0.95, 0], [-0.16, 0.88, 0], [-0.18, 0.76, 0]], positionFrac: [0, 0, 0], material: 'black bakelite' },
    ],
  },
  {
    concept: 'bicycle', aliases: ['bike', 'road bike', 'mountain bike'], label: 'bicycle',
    dims: { length: 1.7, width: 0.45, height: 1.0 },
    notes: ['two wheels on the same plane — the frame triangulates between them', 'handlebar is the widest point; the saddle sits ~0.75 m up'],
    components: [
      { name: 'wheel front', shape: 'tube', size: [0.03, 0.03, 0.03], pathFrac: [[0.526, 0.35, 0], [0.466, 0.597, 0], [0.32, 0.7, 0], [0.174, 0.597, 0], [0.114, 0.35, 0], [0.174, 0.103, 0], [0.32, 0, 0], [0.466, 0.103, 0], [0.526, 0.35, 0]], positionFrac: [0, 0, 0], material: 'black rubber', note: '36-spoke rim, drawn as the tire' },
      { name: 'wheel rear', shape: 'tube', size: [0.03, 0.03, 0.03], pathFrac: [[-0.114, 0.35, 0], [-0.174, 0.597, 0], [-0.32, 0.7, 0], [-0.466, 0.597, 0], [-0.526, 0.35, 0], [-0.466, 0.103, 0], [-0.32, 0, 0], [-0.174, 0.103, 0], [-0.114, 0.35, 0]], positionFrac: [0, 0, 0], material: 'black rubber' },
      { name: 'frame', shape: 'tube', size: [0.03, 0.03, 0.03], pathFrac: [[0.3, 0.8, 0], [0.26, 0.6, 0], [-0.05, 0.35, 0], [-0.32, 0.35, 0]], positionFrac: [0, 0, 0], material: 'red steel', note: 'down tube + chain stay to the rear axle' },
      { name: 'seat stays', shape: 'tube', size: [0.022, 0.022, 0.022], pathFrac: [[-0.12, 0.72, 0], [-0.32, 0.35, 0]], positionFrac: [0, 0, 0], material: 'red steel' },
      { name: 'fork', shape: 'tube', size: [0.025, 0.025, 0.025], pathFrac: [[0.3, 0.8, 0], [0.32, 0.35, 0]], positionFrac: [0, 0, 0], material: 'red steel' },
      { name: 'seat tube', shape: 'cylinder', size: [0.025, 0.35, 0.025], positionFrac: [-0.12, 0.55, 0], rotation: [0, 0, -0.35], material: 'red steel' },
      { name: 'saddle', shape: 'box', sizeFrac: [0.14, 0.03, 0.09], positionFrac: [-0.16, 0.75, 0], bevel: 0.02, material: 'black leather' },
      { name: 'stem', shape: 'cylinder', size: [0.02, 0.15, 0.02], positionFrac: [0.3, 0.78, 0], rotation: [0.3, 0, 0], material: 'chrome steel' },
      { name: 'handlebar', shape: 'tube', size: [0.02, 0.02, 0.02], pathFrac: [[0.3, 0.86, -0.42], [0.3, 0.86, 0.42]], positionFrac: [0, 0, 0], material: 'chrome steel' },
      { name: 'grip left', shape: 'cylinder', size: [0.03, 0.09, 0.03], positionFrac: [0.3, 0.86, -0.44], rotation: [Math.PI / 2, 0, 0], material: 'black rubber' },
      { name: 'grip right', shape: 'cylinder', size: [0.03, 0.09, 0.03], positionFrac: [0.3, 0.86, 0.44], rotation: [Math.PI / 2, 0, 0], material: 'black rubber' },
    ],
  },
  {
    concept: 'acoustic guitar', label: 'acoustic guitar',
    dims: { length: 0.42, width: 0.12, height: 1.0 },
    notes: ['the body is the soundboard — a deep lower bout, pinched waist', 'neck runs the full upper two-thirds; the headstock carries the tuners'],
    components: [
      { name: 'body', shape: 'sphere', sizeFrac: [1, 0.62, 0.9], positionFrac: [0, 0.31, 0], material: 'warm wood', note: 'lower bout + waist, flattened' },
      { name: 'sound hole', shape: 'cylinder', size: [0.035, 0.004, 0.035], positionFrac: [0, 0.36, -0.45], rotation: [Math.PI / 2, 0, 0], material: 'dark wood' },
      { name: 'bridge', shape: 'box', sizeFrac: [0.16, 0.02, 0.05], positionFrac: [0, 0.22, -0.45], material: 'dark wood' },
      { name: 'neck', shape: 'box', sizeFrac: [0.16, 0.52, 0.2], positionFrac: [0, 0.72, 0], bevel: 0.005, material: 'mahogany' },
      { name: 'fingerboard', shape: 'box', sizeFrac: [0.13, 0.5, 0.012], positionFrac: [0, 0.73, -0.11], material: 'ebony' },
      { name: 'headstock', shape: 'box', sizeFrac: [0.16, 0.08, 0.03], positionFrac: [0, 0.93, 0], bevel: 0.004, material: 'mahogany' },
      { name: 'tuner 1', shape: 'cylinder', size: [0.008, 0.03, 0.008], positionFrac: [0.075, 0.9, 0.02], rotation: [0.4, 0, 0], material: 'chrome steel' },
      { name: 'tuner 2', shape: 'cylinder', size: [0.008, 0.03, 0.008], positionFrac: [-0.075, 0.9, 0.02], rotation: [0.4, 0, 0], material: 'chrome steel' },
      { name: 'strings', shape: 'box', sizeFrac: [0.02, 0.8, 0.004], positionFrac: [0, 0.55, -0.13], material: 'steel' },
    ],
  },
  {
    concept: 'floor lamp', label: 'floor lamp',
    dims: { length: 0.35, width: 0.35, height: 1.6 },
    notes: ['the shade does the lighting — it throws light down and out, never up', 'a weighted base keeps the reach honest'],
    components: [
      { name: 'base', shape: 'cylinder', sizeFrac: [1, 0.035, 1], positionFrac: [0, 0.017, 0], material: 'brushed steel' },
      { name: 'pole', shape: 'cylinder', size: [0.02, 1.25, 0.02], positionFrac: [0, 0.42, 0], material: 'brushed steel' },
      { name: 'socket', shape: 'cylinder', size: [0.03, 0.05, 0.03], positionFrac: [0, 0.81, 0], material: 'brass' },
      { name: 'shade', shape: 'lathe', profile: [[0.32, 0], [0.36, 0.015], [0.28, 0.11], [0.22, 0.14]], positionFrac: [0, 0.825, 0], material: 'linen fabric', note: 'open drum, wider at the bottom' },
      { name: 'bulb', shape: 'sphere', size: [0.05, 0.05, 0.05], positionFrac: [0, 0.875, 0], material: 'glowing frosted glass' },
    ],
  },
  {
    concept: 'potted plant', label: 'potted plant',
    dims: { length: 0.35, width: 0.35, height: 0.9 },
    notes: ['the pot is the container, not the plant — foliage starts above the rim', 'leaves cluster at branch tips, never fill the pot'],
    components: [
      { name: 'pot', shape: 'lathe', profile: [[0.28, 0], [0.38, 0.02], [0.42, 0.08], [0.44, 0.3], [0.46, 0.42], [0.48, 0.44]], positionFrac: [0, 0, 0], material: 'terracotta' },
      { name: 'soil', shape: 'cylinder', sizeFrac: [0.78, 0.03, 0.78], positionFrac: [0, 0.42, 0], material: 'dark soil' },
      { name: 'trunk', shape: 'cylinder', size: [0.025, 0.35, 0.025], positionFrac: [0, 0.58, 0], material: 'brown bark' },
      { name: 'leaf cluster', shape: 'sphere', sizeFrac: [0.9, 0.4, 0.9], positionFrac: [0, 0.82, 0], material: 'leaf green' },
      { name: 'leaf left', shape: 'sphere', size: [0.16, 0.1, 0.16], positionFrac: [-0.18, 0.72, 0.05], material: 'leaf green' },
      { name: 'leaf right', shape: 'sphere', size: [0.15, 0.09, 0.15], positionFrac: [0.17, 0.76, -0.04], material: 'leaf green' },
      { name: 'leaf top', shape: 'sphere', size: [0.14, 0.08, 0.14], positionFrac: [0.05, 0.9, 0.08], material: 'leaf green' },
    ],
  },
  {
    concept: 'toolbox', label: 'toolbox',
    dims: { length: 0.5, width: 0.22, height: 0.28 },
    notes: ['the lid is the expensive half — it carries the handle and the seal', 'latches sit at the front face, not the top'],
    components: [
      { name: 'body', shape: 'box', sizeFrac: [1, 0.68, 0.92], positionFrac: [0, 0.34, 0], bevel: 0.008, material: 'red steel' },
      { name: 'lid', shape: 'box', sizeFrac: [1, 0.18, 0.96], positionFrac: [0, 0.82, 0], bevel: 0.008, material: 'red steel' },
      { name: 'handle', shape: 'tube', size: [0.015, 0.015, 0.015], pathFrac: [[-0.14, 0.86, 0], [0, 0.92, 0], [0.14, 0.86, 0]], positionFrac: [0, 0, 0], material: 'black plastic' },
      { name: 'latch left', shape: 'box', size: [0.03, 0.05, 0.015], positionFrac: [-0.15, 0.68, -0.46], material: 'steel' },
      { name: 'latch right', shape: 'box', size: [0.03, 0.05, 0.015], positionFrac: [0.15, 0.68, -0.46], material: 'steel' },
      { name: 'corner left', shape: 'box', size: [0.04, 0.06, 0.04], positionFrac: [-0.24, 0.03, -0.4], material: 'black rubber' },
      { name: 'corner right', shape: 'box', size: [0.04, 0.06, 0.04], positionFrac: [0.24, 0.03, -0.4], material: 'black rubber' },
    ],
  },
  {
    concept: 'suitcase', label: 'suitcase',
    dims: { length: 0.4, width: 0.24, height: 0.65 },
    notes: ['upright orientation — the long axis runs the height', 'wheels and telescoping handle live on the back face'],
    components: [
      { name: 'shell', shape: 'box', sizeFrac: [1, 0.94, 0.92], positionFrac: [0, 0.5, 0], bevel: 0.03, material: 'charcoal polycarbonate' },
      { name: 'zipper', shape: 'tube', size: [0.008, 0.008, 0.008], pathFrac: [[-0.48, 0.55, -0.46], [0.48, 0.55, -0.46]], positionFrac: [0, 0, 0], material: 'black zipper' },
      { name: 'handle grip', shape: 'box', sizeFrac: [0.18, 0.04, 0.06], positionFrac: [0, 0.9, 0], bevel: 0.015, material: 'black plastic' },
      { name: 'handle stem', shape: 'cylinder', size: [0.012, 0.16, 0.012], positionFrac: [0, 0.8, 0], material: 'aluminum' },
      { name: 'wheel left', shape: 'cylinder', size: [0.04, 0.03, 0.04], positionFrac: [-0.12, 0.03, -0.5], rotation: [Math.PI / 2, 0, 0], material: 'black rubber' },
      { name: 'wheel right', shape: 'cylinder', size: [0.04, 0.03, 0.04], positionFrac: [0.12, 0.03, -0.5], rotation: [Math.PI / 2, 0, 0], material: 'black rubber' },
      { name: 'strap', shape: 'box', sizeFrac: [0.5, 0.06, 0.02], positionFrac: [0, 0.5, -0.47], material: 'black webbing' },
    ],
  },
  {
    concept: 'helmet', label: 'bicycle helmet',
    dims: { length: 0.28, width: 0.28, height: 0.2 },
    notes: ['the dome is the safety part — coverage wraps past the temples', 'the visor shades the eyes without blocking the brow'],
    components: [
      { name: 'dome', shape: 'sphere', sizeFrac: [1, 0.7, 1], positionFrac: [0, 0.52, 0], material: 'red polycarbonate', note: 'the shell' },
      { name: 'rim', shape: 'cylinder', sizeFrac: [1.02, 0.04, 1.02], positionFrac: [0, 0.19, 0], material: 'black rubber' },
      { name: 'visor', shape: 'box', sizeFrac: [0.8, 0.08, 0.06], positionFrac: [0, 0.6, -0.52], rotation: [-0.35, 0, 0], material: 'clear polycarbonate' },
      { name: 'vent', shape: 'box', size: [0.05, 0.008, 0.03], positionFrac: [0, 0.85, 0.05], material: 'black vent' },
      { name: 'strap', shape: 'box', sizeFrac: [0.04, 0.5, 0.02], positionFrac: [0, 0.25, -0.4], rotation: [0.2, 0, 0], material: 'black webbing' },
    ],
  },
  {
    concept: 'camera', label: 'mirrorless camera',
    dims: { length: 0.14, width: 0.12, height: 0.08 },
    notes: ['the lens is the point — it protrudes past the body on the front face', 'the grip is shaped for a right hand, not a box'],
    components: [
      { name: 'body', shape: 'box', sizeFrac: [1, 0.7, 0.85], positionFrac: [0, 0.42, 0], bevel: 0.008, material: 'black magnesium' },
      { name: 'grip', shape: 'box', sizeFrac: [0.22, 0.66, 0.9], positionFrac: [0.39, 0.4, 0], bevel: 0.02, material: 'black leatherette' },
      { name: 'lens barrel', shape: 'cylinder', size: [0.055, 0.05, 0.055], positionFrac: [-0.05, 0.45, -0.42], rotation: [Math.PI / 2, 0, 0], material: 'black metal' },
      { name: 'lens glass', shape: 'cylinder', size: [0.042, 0.005, 0.042], positionFrac: [-0.05, 0.45, -0.64], rotation: [Math.PI / 2, 0, 0], material: 'glass lens' },
      { name: 'prism', shape: 'box', sizeFrac: [0.3, 0.25, 0.7], positionFrac: [0.05, 0.8, 0.1], bevel: 0.01, material: 'black magnesium' },
      { name: 'screen', shape: 'box', sizeFrac: [0.6, 0.4, 0.02], positionFrac: [-0.1, 0.35, 0.45], rotation: [-0.2, 0, 0], material: 'glossy black glass' },
      { name: 'shutter', shape: 'cylinder', size: [0.012, 0.012, 0.012], positionFrac: [0.28, 0.78, -0.2], material: 'silver metal' },
    ],
  },
];

/** Stated dimensions in the utterance — "60cm tall", "a 2 m table".
    Keyed units win per axis; a bare number lands on the concept's
    dominant axis. Returns overrides as meters. */
/** Material words the catalog understands — aliases fold to a canonical
    name ("wooden" → "wood", "metal" → "steel"). */
const MATERIALS: Record<string, string> = {
  wood: 'wood', wooden: 'wood', oak: 'oak', walnut: 'walnut', pine: 'pine', mahogany: 'mahogany', plywood: 'plywood',
  steel: 'steel', metal: 'steel', iron: 'iron', brass: 'brass', copper: 'copper', chrome: 'chrome', titanium: 'titanium',
  aluminum: 'aluminum', aluminium: 'aluminum',
  glass: 'glass', leather: 'leather', fabric: 'fabric', velvet: 'velvet', marble: 'marble', granite: 'granite',
  concrete: 'concrete', plastic: 'plastic', ceramic: 'ceramic', gold: 'gold', silver: 'silver',
  'carbon fiber': 'carbon fiber', wicker: 'wicker', rattan: 'rattan', canvas: 'canvas',
  birch: 'birch', maple: 'maple', bronze: 'bronze', cork: 'cork',
};

/** Stated material in the utterance → overrides the entry's primary
    material (the most common one across its components) on the
    components that used it. Explicit request, honestly noted. */
export function statedMaterial(text: string, entry: CatalogSpec): { material: string; replaced: string } | null {
  const t = text.toLowerCase();
  const hit = Object.keys(MATERIALS).sort((a, b) => b.length - a.length)
    .find((w) => new RegExp(`\\b${w}\\b`).test(t));
  if (!hit) return null;
  const counts = new Map<string, number>();
  for (const c of entry.components) counts.set(c.material, (counts.get(c.material) ?? 0) + 1);
  const primary = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const material = MATERIALS[hit];
  return material === primary ? null : { material, replaced: primary };
}

/** Colors the renderer can actually resolve — keep in step with the
    COLORS table in src/space/scene.ts. */
const COLOR_WORDS = ['white', 'black', 'red', 'blue', 'green', 'golden', 'gold', 'silver', 'pink',
  'orange', 'yellow', 'brown', 'grey', 'gray', 'cream', 'teal', 'navy'];
const COLOR_LEAD = new RegExp(`^(?:${COLOR_WORDS.join('|')})\\s+`);

/** Stated color in the utterance — recolors the components that use the
    entry's primary material ('a blue sofa' → blue upholstery). */
export function statedColor(text: string): string | null {
  const hit = new RegExp(`\\b(${COLOR_WORDS.join('|')})\\b`).exec(text.toLowerCase());
  return hit ? hit[1] : null;
}

export function statedDims(text: string, entry: CatalogSpec): Partial<Record<'length' | 'width' | 'height', number>> {
  const out: Partial<Record<'length' | 'width' | 'height', number>> = {};
  const unit = (v: string, u: string) => v && u ? parseFloat(v) * (u === 'mm' ? 0.001 : u === 'cm' ? 0.01 : 1) : NaN;
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*(mm|cm|m)\s*(?:by|x|×)?\s*(tall|high|wide|across|long|deep|thick)?\b/gi)) {
    const v = unit(m[1], m[2].toLowerCase());
    if (!Number.isFinite(v) || v <= 0) continue;
    const w = (m[3] ?? '').toLowerCase();
    if (w === 'tall' || w === 'high') out.height = v;
    else if (w === 'wide' || w === 'across') out.width = v;
    else if (w === 'long' || w === 'deep') out.length = v;
    else if (w === 'thick') out.width = v;
    else {
      // bare — dominant axis of this concept
      const dom = (Object.entries(entry.dims) as [keyof typeof entry.dims, number][]).sort((a, b) => b[1] - a[1])[0][0];
      if (!(dom in out)) out[dom] = v;
    }
  }
  return out;
}

/** Words allowed around a catalog concept — fillers, spec words and
    qualifiers. Anything else means the utterance describes a scene or
    an edit, not this single object: the free path handles those. */
const CATALOG_FILLER = new Set(('a an the me my our your this that build create imagine make give show draw ' +
  'design model render fabricate please thanks ok okay so just really very quite some kind sort type ' +
  'of style like for to').split(' '));
const CATALOG_QUALIFIER = new Set(('tall high wide across long deep thick short big small large huge ' +
  'little tiny narrow broad slim fat low shallow open closed empty single double twin round square ' +
  'rectangular oval modern antique vintage old new classic simple basic plain standard typical sturdy ' +
  'elegant minimalist scandinavian rustic normal sized two-seat three-seat corner standing freestanding ' +
  'dining side coffee bedside work patio outdoor indoor bicycle bike motorcycle acoustic electric ' +
  'upright tabletop handheld portable rolling carry-on').split(' '));
const isSpecWord = (w: string) =>
  CATALOG_FILLER.has(w) || CATALOG_QUALIFIER.has(w) || w in MATERIALS ||
  /^\d+(?:\.\d+)?(?:mm|cm|m|in|ft|inch|inches|feet|foot|meter|meters|litre|liter|oz)?$/.test(w) ||
  /^[a-z]+$/.test(w) && /(red|blue|green|white|black|silver|golden|gold|pink|purple|orange|yellow|brown|grey|gray|cream|ivory|navy|teal|maroon|beige|charcoal|amber|copper|bronze|crimson|scarlet|violet|walnut|oak|steel|wood|wooden|marble|glass|metal|leather|fabric)/.test(w);

/** Match an utterance to a catalog concept — much stricter than a noun
    hit: the concept must be the utterance's whole subject. 'a wooden
    chair' builds a chair; 'a café with a marble bar and a round table'
    is a scene and stays on the free path. Only when the world has no
    subject yet, never on command/edit phrasing, never in free mode. */
export function catalogQuery(text: string, w: { subject?: string | null; grounding?: { mode: string } | null }): { entry: CatalogSpec; query: string } | null {
  if (/\bimagine freely\b/i.test(text) || w.grounding?.mode === 'free') return null;
  if (w.subject) return null;
  if (/^(?:undo|redo|start over|save|photo|take|make it|give it|lap|drop|set |show |what |how |where|the |this |that |move |tilt|turn|spin|attach|detach|release|put |place |add )/i.test(text)) return null;
  // longest concept match wins ("wine bottle" beats "bottle"); aliases
  // count as the concept for matching and residue-stripping
  const t = text.toLowerCase();
  const phrases = (e: CatalogSpec) => [e.concept, ...(e.aliases ?? [])];
  let entry: CatalogSpec | undefined;
  outer: for (const e of [...CATALOG].sort((a, b) => b.concept.length - a.concept.length)) {
    const hit = phrases(e).sort((a, b) => b.length - a.length).find((p) => new RegExp(`\\b${p.replace(/ /g, '\\s+')}\\b`).test(t));
    if (!hit) continue;
    // the residue around the concept must be spec words only — a hit
    // whose residue isn't clean yields to the next candidate, so
    // 'a bicycle helmet' lands on helmet, not bicycle
    const residue = t.replace(new RegExp(`\\b${hit.replace(/ /g, '\\s+')}\\b`), '')
      .replace(/[.,!?;:]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (residue.split(' ').filter(Boolean).every((w) => isSpecWord(w))) { entry = e; break outer; }
  }
  if (!entry) return null;
  return { entry, query: text.replace(/^(?:build|create|imagine|make|give me|show me)\s+(?:me\s+)?/i, '').replace(/^(?:a|an|the)\s+/i, '').trim() };
}

/** Loose concept matcher for asset/provider paths — `text` is an object
    name (or vision-extraction result), not an utterance, so none of
    catalogQuery's utterance gates apply. Longest concept/alias match
    wins; null when no catalog entry covers it. */
export function catalogConceptFor(text: string): CatalogSpec | null {
  const t = ' ' + text.toLowerCase().trim() + ' ';
  for (const e of [...CATALOG].sort((a, b) => b.concept.length - a.concept.length)) {
    for (const p of [e.concept, ...(e.aliases ?? [])].sort((a, b) => b.length - a.length)) {
      if (new RegExp(`\\b${p.replace(/ /g, '\\s+')}\\b`).test(t)) return e;
    }
  }
  return null;
}

/** Resolve a catalog concept into the same structured spec retrieval
    produces — a ready Grounding whose values are honestly 'assumed'
    (typical catalog knowledge) or user-stated overrides. Zero sources:
    nothing was retrieved and nothing is claimed to be. */
export function catalogGrounding(query: string, entry: CatalogSpec, stated: Partial<Record<'length' | 'width' | 'height', number>> = {}): Grounding {
  const g = blankGrounding(query);
  g.entity = { id: `catalog-${entry.concept}`, label: `${entry.label} (typical)`, kind: 'object' };
  const statedMat = statedMaterial(query, entry);
  const color = statedColor(query);
  const counts = new Map<string, number>();
  for (const c of entry.components) counts.set(c.material, (counts.get(c.material) ?? 0) + 1);
  const primary = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const effective = statedMat?.material ?? primary;
  g.catalog = { ...entry, components: entry.components.map((c) => {
    let material = c.material === primary ? effective : c.material;
    let note = c.material === primary && statedMat ? `${statedMat.material} — user stated` : c.note;
    if (color && material === effective && material !== color && !material.startsWith(`${color} `)) {
      material = `${color} ${material.replace(COLOR_LEAD, '')}`;
      note = `${color} — user stated`;
    }
    return material === c.material && note === c.note ? c : { ...c, material, note };
  }) };
  g.status = 'ready';
  const prop = (key: 'length' | 'width' | 'height', v: number): GroundProperty => {
    const user = stated[key] !== undefined;
    return {
      key, label: key, unit: 'm', value: user ? stated[key]! : v,
      origin: 'assumed', confidence: user ? 1 : 0.5, evidence: [],
      note: user ? 'User stated in the request.' : 'Typical catalog value — not measured or retrieved.',
      required: true,
      // typicals are class knowledge, not measurements — the same 15%
      // envelope the dims ladder grants class-typical dims; a stated
      // value is exact and keeps the tight gate
      tolerance: user ? 0.01 : 0.15, overridden: user || undefined,
    };
  };
  g.properties = [
    prop('length', entry.dims.length),
    prop('width', entry.dims.width),
    prop('height', entry.dims.height),
  ];
  g.notices = [
    `${entry.label}: built from built-in knowledge — typical dimensions and components, not retrieved specs. Adjust any value in the panel.`,
    ...entry.notes,
    ...(Object.keys(stated).length ? [`Your stated dimensions override the typical values.`] : []),
    ...(statedMat ? [`${statedMat.replaced} → ${statedMat.material} on the primary parts — user stated.`] : []),
    ...(color ? [`${color} on the primary parts — user stated.`] : []),
  ];
  return g;
}

/** Build the assembly — one WorldObject per catalog component inside
    the resolved envelope (stated/overridden dims rescale the whole
    assembly). Every object keeps groundingKeys so verification and
    the panel trace back to the properties. */
export function catalogObjects(g: Grounding): WorldObject[] {
  const spec = g.catalog;
  if (!spec) throw new Error('catalogObjects called on a non-catalog grounding');
  const value = (key: string) => g.properties.find((p) => p.key === key)?.value as number;
  const [l, w, h] = [value('length'), value('width'), value('height')];
  if (![l, w, h].every((n) => Number.isFinite(n) && n > 0)) throw new Error('Length, width and height are required.');
  const prefix = `ground-${groundId(g.entity.id)}`;
  return spec.components.map((c, i) => {
    // lathe profiles are fractions — [radiusFrac of width, yFrac of
    // height] — resolved to meters against the CURRENT envelope, so
    // stated/overridden dims rescale the profile too
    const profile = c.profile?.map(([r, y]) => [r * w, y * h] as [number, number]);
    const path = c.pathFrac?.map(([x, y, z]) => [x * l, y * h, z * w] as [number, number, number]);
    if (!c.size && !c.sizeFrac && !profile?.length && !path?.length) throw new Error(`catalog component "${c.name}" has no size`);
    if (path?.some((p) => p.some((v) => !Number.isFinite(v))) || profile?.some((p) => p.some((v) => !Number.isFinite(v))))
      throw new Error(`catalog component "${c.name}" has malformed profile/path fractions`);
    const size = (c.size ?? c.sizeFrac?.map((f, j) => f * [l, h, w][j])
      ?? (() => { const r = Math.max(...profile!.map(([x]) => x)); const ys = profile!.map(([, y]) => y);
        return [r * 2, Math.max(...ys) - Math.min(...ys), r * 2]; })()) as [number, number, number];
    const position = [c.positionFrac[0] * l, c.positionFrac[1] * h, c.positionFrac[2] * w] as [number, number, number];
    return {
      id: `${prefix}-${i}-${c.name.replace(/\s+/g, '-')}`,
      kind: 'object' as const,
      name: `${c.name}${c.note ? ` (${c.note})` : ''}`,
      descriptors: [],
      spatial: { version: 1 as const, units: 'm' as const },
      material: c.material,
      form: {
        shape: c.shape, size, position,
        ...(c.rotation ? { rotation: c.rotation } : {}),
        ...(c.bevel ? { bevel: c.bevel } : {}),
        ...(profile?.length ? { profile } : {}),
        ...(path?.length ? { path } : {}),
      },
      groundingKeys: ['length', 'width', 'height'],
    };
  });
}
