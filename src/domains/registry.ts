// ─────────────────────────────────────────────────────────────
// DOMAIN REGISTRY — domain intelligence as registered modules
// (Master Directive §4.C). Each DomainAdapter carries its own
// identification rules, attribute schema, principles, materials,
// constraints, validation, representations and precision tier.
// Pure, deterministic, no model calls.
//
// Precision tiers map existing assets:
//   six appliance templates → product_industrial
//   17 catalog concepts     → their natural domains
//   5 construct domains     → mechanical / product / architecture / worldbuilding
// devCategoryFor bridges to develop/analyze's DevCategory — analyze
// keeps working untouched; the registry is the source of truth.
// ─────────────────────────────────────────────────────────────

import type { ImaginationState } from '../core/types';
import type { TemplateId } from '../idea/types';

export type DomainId =
  | 'architecture_interiors' | 'product_industrial' | 'mechanical'
  | 'electronics_hardware' | 'automotive_transport' | 'fashion_apparel'
  | 'business_operations' | 'landscape_environment' | 'worldbuilding_entertainment';

export interface RequiredAttribute {
  key: string;
  kind: 'string' | 'number' | 'enum' | 'list';
  enum?: string[];
}

export interface DomainAdapter {
  id: DomainId;
  label: string;
  identify(text: string, world?: ImaginationState): number;   // 0..1 score
  objectTypes: string[];
  requiredAttributes: RequiredAttribute[];
  principles: string[];
  materials: string[];
  constraints: string[];
  validate(world: ImaginationState): { ok: boolean; issues: string[] };
  representations: ('3d' | 'parametric' | 'technical' | 'data' | 'image')[];
  simulations: string[];        // ids of existing sim models it can use
  evaluation: string[];
  precision?: { templates?: TemplateId[]; catalog?: string[]; construct?: string[] };
}

// weighted phrase lexicon: [word-boundary regex, weight]
type Rule = [RegExp, number];
const re = (s: string) => new RegExp(`\\b(?:${s})\\b`, 'i');

interface DomainSpec {
  label: string;
  rules: Rule[];
  objectTypes: string[];
  requiredAttributes: RequiredAttribute[];
  principles: string[];
  materials: string[];
  constraints: string[];
  representations: DomainAdapter['representations'];
  simulations: string[];
  evaluation: string[];
  precision?: DomainAdapter['precision'];
}

const PHYSICAL = new Set<DomainId>([
  'product_industrial', 'mechanical', 'automotive_transport', 'electronics_hardware',
]);

function makeAdapter(id: DomainId, spec: DomainSpec): DomainAdapter {
  return {
    id,
    label: spec.label,
    objectTypes: spec.objectTypes,
    requiredAttributes: spec.requiredAttributes,
    principles: spec.principles,
    materials: spec.materials,
    constraints: spec.constraints,
    representations: spec.representations,
    simulations: spec.simulations,
    evaluation: spec.evaluation,
    precision: spec.precision,
    identify(text: string, world?: ImaginationState): number {
      let hay = text ?? '';
      if (world) {
        hay += ' ' + (world.subject ?? '') + ' ' + world.descriptors.join(' ')
          + ' ' + world.objects.map((o) => o.name).join(' ');
      }
      let score = 0;
      for (const [r, w] of spec.rules) if (r.test(hay)) score += w;
      return Math.min(1, score);
    },
    validate(world: ImaginationState): { ok: boolean; issues: string[] } {
      const issues: string[] = [];
      if (!world.subject) issues.push('missing subject');
      if (world.designDNA && !(world.designDNA.domains ?? []).includes(id))
        issues.push(`world DNA does not declare ${id}`);
      if (PHYSICAL.has(id) && world.objects.length && !world.objects.some((o) => o.form))
        issues.push('objects without formed geometry');
      return { ok: !issues.length, issues };
    },
  };
}

const SPECS: Record<DomainId, DomainSpec> = {
  architecture_interiors: {
    label: 'Architecture & Interiors',
    rules: [
      [re('cafe|coffee shop|restaurant|bistro|bar|pub|lounge|hotel|lobby|showroom|boutique|bakery|bookstore|studio apartment|loft'), 0.8],
      [re('room|interior|kitchen|bedroom|bathroom|living room|dining|floor plan|renovation|remodel|storefront|office space|co-?working|retail|gallery|museum|apartment|house|home|cabin|villa|penthouse|atrium|courtyard|terrace|balcony|facade|basement|attic'), 0.7],
      [re('square (?:feet|meters|metres)|sq\\s?ft|sqm|m2|open plan|layout|feng shui|wabi sabi|scandinavian|mid-?century|industrial chic|floor to ceiling|skylight|window seat|reading nook|rooftop|mezzanine'), 0.5],
      [re('table|sofa|bookshelf|door|floor lamp|armchair|wardrobe|shelving|counter|barstool|pendant light|kitchen island'), 0.3],
    ],
    objectTypes: ['room', 'cafe', 'restaurant', 'shop', 'house', 'office', 'furniture', 'door', 'window'],
    requiredAttributes: [
      { key: 'area_m2', kind: 'number' }, { key: 'style', kind: 'string' },
      { key: 'floor_material', kind: 'string' }, { key: 'wall_material', kind: 'string' },
      { key: 'lighting', kind: 'list' },
    ],
    principles: ['circulation', 'sightlines', 'zoning', 'daylight'],
    materials: ['black stone', 'walnut', 'textured plaster', 'terrazzo', 'linen', 'leather'],
    constraints: ['building code', 'egress', 'accessibility'],
    representations: ['3d', 'parametric', 'technical'],
    simulations: ['chairTip', 'tower'],
    evaluation: ['flow', 'capacity', 'ambience'],
    precision: { catalog: ['table', 'bookshelf', 'sofa', 'door', 'potted plant'], construct: ['tower'] },
  },
  product_industrial: {
    label: 'Product & Industrial Design',
    rules: [
      [re('espresso|coffee machine|kettle|toaster|blender|stand mixer|coffee grinder|appliance|gadget|device|product|consumer electronics|kitchenware'), 0.9],
      [re('chair|stool|lamp|pendant|desk|bottle|mug|suitcase|toolbox|guitar|helmet|watch|speaker|headphones|toy|instrument|fixture|utensil|tableware|vase|backpack|wallet'), 0.8],
      [re('industrial design|product design|cmf|ergonomic|form factor|housing|enclosure|unibody|knob|dial|lever|handle|spout|wand|drip tray|portafilter|hopper|beater|whisk|dough hook'), 0.6],
      [re('walnut|brushed steel|chrome|copper|matte|gloss|anodized|powder coated|ceramic|frosted glass|borosilicate|silicone|abs|polycarbonate|injection mold'), 0.4],
      [re('retro|minimalist|bauhaus|dieter rams|midcentury|art deco|streamline'), 0.4],
    ],
    objectTypes: ['appliance', 'furniture', 'lamp', 'bottle', 'device shell', 'tool'],
    requiredAttributes: [
      { key: 'width_mm', kind: 'number' }, { key: 'height_mm', kind: 'number' },
      { key: 'depth_mm', kind: 'number' }, { key: 'material', kind: 'string' }, { key: 'color', kind: 'string' },
    ],
    principles: ['ergonomics', 'CMF', 'affordance', 'durability'],
    materials: ['walnut', 'brushed steel', 'copper', 'matte plastic', 'ceramic', 'frosted glass'],
    constraints: ['manufacturability', 'cost target', 'safety standard'],
    representations: ['3d', 'parametric', 'technical', 'image'],
    simulations: ['chairTip', 'marble', 'generic'],
    evaluation: ['ergonomics', 'aesthetics', 'manufacturability'],
    precision: {
      templates: ['espresso_machine', 'kettle', 'toaster', 'blender', 'stand_mixer', 'coffee_grinder'],
      catalog: ['desk lamp', 'wine bottle', 'mug', 'kettle', 'acoustic guitar', 'floor lamp', 'toolbox', 'suitcase'],
      construct: ['chair'],
    },
  },
  mechanical: {
    label: 'Mechanical Engineering',
    rules: [
      [re('mechanism|linkage|gear|gearbox|cam|crank|piston|turbine|pump|valve|bearing|shaft|coupling|actuator|servo|hydraulic|pneumatic|winch|pulley|sprocket|ratchet|flywheel|clutch|differential|suspension arm'), 0.9],
      [re('rocket|launcher|catapult|trebuchet|ballista|crane|hoist|conveyor|robot arm|cnc|lathe|mill|drill press|3d printer|engine|motor|compressor|turbine|propeller|rotor'), 0.8],
      [re('load|torque|rpm|stress|strain|fatigue|tolerance|factor of safety|dof|degrees of freedom|kinematic|structural|cantilever|truss|frame|chassis|jig|fixture|prototype'), 0.6],
    ],
    objectTypes: ['mechanism', 'linkage', 'gear train', 'launcher', 'rocket stage', 'automation'],
    requiredAttributes: [
      { key: 'principle', kind: 'string' }, { key: 'dof', kind: 'number' },
      { key: 'load_kg', kind: 'number' }, { key: 'material', kind: 'string' },
    ],
    principles: ['factor of safety', 'stiffness', 'kinematics', 'serviceability'],
    materials: ['aluminum', 'steel', 'carbon fiber', 'brass', 'engineering plastic'],
    constraints: ['load rating', 'thermal', 'vibration'],
    representations: ['3d', 'parametric', 'technical', 'data'],
    simulations: ['rocket', 'launcher', 'vehicle', 'generic'],
    evaluation: ['strength', 'efficiency', 'reliability'],
    precision: { construct: ['rocket', 'launcher'] },
  },
  electronics_hardware: {
    label: 'Electronics & Hardware',
    rules: [
      [re('pcb|pcba|circuit|schematic|firmware|microcontroller|mcu|fpga|arm|risc-?v|stm32|esp32|arduino|raspberry|sensor|actuator|transistor|resistor|capacitor|inductor|antenna|bga|qfn|smd|through-?hole'), 0.9],
      [re('voltage|current|watt|battery|charger|power supply|usb|hdmi|bluetooth|wifi|zigbee|lora|nfc|rfid|gps|lidar|radar|camera module|display|oled|lcd|e-?ink|led|laptop|camera|phone|tablet|smartwatch|wearable|iot|smart home|drone'), 0.7],
      [re('emc|emi|fcc|ce|ul|rohs|impedance|signal integrity|thermal management|bom|datasheet|bootloader|rtos|embedded'), 0.5],
    ],
    objectTypes: ['pcb', 'sensor node', 'charger', 'smart device', 'wearable'],
    requiredAttributes: [
      { key: 'voltage_v', kind: 'number' }, { key: 'power_w', kind: 'number' },
      { key: 'mcu', kind: 'string' }, { key: 'interfaces', kind: 'list' },
    ],
    principles: ['signal integrity', 'EMC', 'power budget', 'thermal derating'],
    materials: ['FR4', 'aluminum enclosure', 'silicone', 'copper trace'],
    constraints: ['certification', 'power budget', 'thermal envelope'],
    representations: ['parametric', 'technical', 'data'],
    simulations: ['generic'],
    evaluation: ['power consumption', 'signal integrity', 'BOM cost'],
    precision: { catalog: ['laptop', 'camera'] },
  },
  automotive_transport: {
    label: 'Automotive & Transportation',
    rules: [
      [re('car|automobile|vehicle|sedan|suv|mpv|hatchback|coupe|convertible|pickup|truck|van|minivan|roadster|hypercar|supercar|ev|electric car|hybrid|autonomous|self-?driving'), 0.9],
      [re('motorcycle|motorbike|scooter|moped|e-?bike|bicycle|bike|cycling|gravel|bmx|mountain bike|road bike|fixie|unicycle|skateboard|longboard|segway|hoverboard|atv|utv|kart'), 0.8],
      [re('wheelbase|powertrain|drivetrain|gearbox|transmission|cvt|torque|horsepower|range|charging|regen|downforce|aero|drag coefficient|suspension|chassis|monocoque|diff|awd|rwd|fwd|helmet'), 0.6],
      [re('barge|ferry|boat|yacht|sailboat|catamaran|kayak|canoe|submarine|airplane|aircraft|jet|helicopter|glider|zeppelin|train|tram|monorail|hyperloop|bus'), 0.5],
    ],
    objectTypes: ['car', 'motorcycle', 'e-bike', 'bicycle', 'scooter', 'vehicle frame'],
    requiredAttributes: [
      { key: 'wheelbase_mm', kind: 'number' }, { key: 'weight_kg', kind: 'number' },
      { key: 'range_km', kind: 'number' },
      { key: 'powertrain', kind: 'enum', enum: ['ev', 'ice', 'hybrid', 'human'] },
    ],
    principles: ['crash structure', 'aero efficiency', 'weight distribution', 'packaging'],
    materials: ['aluminum frame', 'carbon fiber', 'steel', 'leather', 'rubber'],
    constraints: ['homologation', 'crash test', 'emissions'],
    representations: ['3d', 'parametric', 'technical', 'image'],
    simulations: ['vehicle', 'generic'],
    evaluation: ['range', 'efficiency', 'safety rating'],
    precision: { catalog: ['bicycle', 'helmet'], construct: ['vehicle'], templates: ['motorcycle'] },
  },
  fashion_apparel: {
    label: 'Fashion & Apparel',
    rules: [
      [re('dress|gown|jacket|coat|blazer|suit|shirt|blouse|skirt|pants|jeans|trousers|shorts|hoodie|sweater|cardigan|trench|parka|kimono|sari|abaya|kaftan|cheongsam|lehenga|sarong'), 0.9],
      [re('garment|apparel|fashion|wardrobe|capsule collection|couture|streetwear|sportswear|athleisure|loungewear|outerwear|knitwear|denim|leather jacket|sneakers|shoes|boots|heels|sandals|loafers|handbag|tote|clutch|backpack|hat|cap|beanie|scarf|gloves|belt|jewelry|necklace|earrings|ring|bracelet|sunglasses'), 0.8],
      [re('fabric|textile|silk|cotton|linen|wool|cashmere|velvet|satin|chiffon|organza|tweed|flannel|corduroy|nylon|polyester|spandex|elastane|lace|embroidery|print|pattern|drape|silhouette|hemline|neckline|sleeve|collar|cuff|pleat|seam|stitch|fitting|tailoring|sizing|capsule collection'), 0.6],
    ],
    objectTypes: ['garment', 'dress', 'jacket', 'shoes', 'accessory', 'bag'],
    requiredAttributes: [
      { key: 'size', kind: 'enum', enum: ['XS', 'S', 'M', 'L', 'XL', 'custom'] },
      { key: 'fabric', kind: 'string' }, { key: 'silhouette', kind: 'string' },
      { key: 'colorway', kind: 'list' },
    ],
    principles: ['drape', 'fit', 'proportion', 'movement'],
    materials: ['cotton', 'linen', 'silk', 'wool', 'leather', 'denim', 'lace'],
    constraints: ['sizing standard', 'washability', 'season'],
    representations: ['3d', 'parametric', 'image'],
    simulations: ['garment', 'generic'],
    evaluation: ['fit', 'comfort', 'aesthetic coherence'],
  },
  business_operations: {
    label: 'Business & Operations',
    rules: [
      [re('business|startup|company|venture|enterprise|market|revenue|profit|margin|pricing|subscription|saas|b2b|b2c|d2c|marketplace|platform|monetiz|business model|lean canvas|value proposition|customer segment'), 0.7],
      [re('kpi|okr|roi|cac|ltv|churn|retention|conversion|funnel|growth|runway|burn rate|valuation|funding|seed|series [a-c]|ipo|investor|stakeholder|shareholder|equity|debt|cash flow|p&l|balance sheet|budget|forecast'), 0.7],
      [re('operations|logistics|supply chain|inventory|procurement|fulfillment|warehouse|distribution|franchise|licensing|partnership|merger|acquisition|due diligence|compliance|audit|governance|hr|hiring|org chart|workflow|process|sop|outsourc'), 0.6],
      [re('bakery business|coffee shop business|restaurant business|food truck|delivery service|consulting|agency|freelance|retail|merch|sells?|selling|boutique|restaurant|hotel|cafe|bistro|bar|bakery|shop|store'), 0.5],
    ],
    objectTypes: ['business model', 'pricing tier', 'cost structure', 'revenue stream', 'operation plan'],
    requiredAttributes: [
      { key: 'revenue_streams', kind: 'list' }, { key: 'cost_items', kind: 'list' },
      { key: 'pricing', kind: 'list' }, { key: 'unit_economics', kind: 'string' },
    ],
    principles: ['unit economics', 'scalability', 'margin', 'cash flow'],
    materials: [],
    constraints: ['regulatory', 'budget', 'market size'],
    representations: ['data', 'parametric'],
    simulations: ['generic', 'experiment'],
    evaluation: ['viability', 'margin', 'payback period'],
  },
  landscape_environment: {
    label: 'Landscape & Environment',
    rules: [
      [re('garden|gardening|park|yard|lawn|landscape|terrain|meadow|forest|woodland|orchard|vineyard|farm|greenhouse|conservatory|arboretum|botanical|wetland|pond|lake|river|stream|waterfall|fountain|pool|patio|deck|pergola|gazebo'), 0.9],
      [re('plant|tree|shrub|hedge|flower|grass|turf|moss|fern|succulent|cactus|bonsai|topiary|herb|vegetable garden|raised bed|planter|trellis|arbor|mulch|compost|irrigation|drainage|hardscape|softscape|xeriscape'), 0.7],
      [re('climate|zone|sunlight|shade|soil|drainage|erosion|slope|elevation|grading|retaining wall|path|walkway|trail|curb|edging|fence|gate|outdoor|exterior|curb appeal|sustainable|native plants|pollinator'), 0.5],
    ],
    objectTypes: ['garden', 'park', 'yard', 'farm', 'terrain', 'waterscape'],
    requiredAttributes: [
      { key: 'climate_zone', kind: 'string' }, { key: 'area_m2', kind: 'number' },
      { key: 'hardscape_ratio', kind: 'number' }, { key: 'planting', kind: 'list' },
    ],
    principles: ['seasonality', 'drainage', 'microclimate', 'succession'],
    materials: ['soil', 'gravel', 'timber', 'stone', 'water', 'turf'],
    constraints: ['climate zone', 'water budget', 'maintenance'],
    representations: ['3d', 'parametric', 'image'],
    simulations: ['generic'],
    evaluation: ['biodiversity', 'water use', 'maintenance load'],
  },
  worldbuilding_entertainment: {
    label: 'Worldbuilding & Entertainment',
    rules: [
      [re('game|videogame|video game|rpg|fps|mmo|roguelike|platformer|puzzle game|strategy game|simulation game|sandbox|open world|dungeon|quest|level design|boss|npc|faction|guild|lore|worldbuilding|world-?building|fantasy|sci-?fi|cyberpunk|steampunk|dystopia|utopia|post-?apocalyptic'), 0.8],
      [re('character|protagonist|villain|hero|sidekick|mascot|creature|monster|dragon|alien|robot|mech|kaiju|wizard|knight|samurai|ninja|pirate|viking|cowboy|superhero|supervillain|mythology|folklore|legend|fairy tale'), 0.7],
      [re('story|narrative|plot|screenplay|script|novel|comic|manga|anime|cartoon|animation|film|movie|series|episode|season|franchise|ip|cinematic|trailer|storyboard|concept art|tabletop|board game|card game|dnd|d&d|escape room|theme park|haunted house|marble run|toy|figurine|collectible'), 0.6],
    ],
    objectTypes: ['game', 'level', 'quest', 'faction', 'lore', 'toy', 'marble run'],
    requiredAttributes: [
      { key: 'genre', kind: 'string' }, { key: 'tone', kind: 'string' },
      { key: 'core_loop', kind: 'string' }, { key: 'factions', kind: 'list' },
    ],
    principles: ['internal consistency', 'stakes', 'wonder', 'playability'],
    materials: [],
    constraints: ['canon', 'rating', 'IP rights'],
    representations: ['3d', 'data', 'image'],
    simulations: ['marble', 'banana', 'generic'],
    evaluation: ['coherence', 'engagement', 'replayability'],
    precision: { construct: ['marble'] },
  },
};

const MODULES = new Map<DomainId, DomainAdapter>();
for (const id of Object.keys(SPECS) as DomainId[]) MODULES.set(id, makeAdapter(id, SPECS[id]));

export function registerDomain(adapter: DomainAdapter) { MODULES.set(adapter.id, adapter); }
export function getDomain(id: DomainId): DomainAdapter | undefined { return MODULES.get(id); }
export function listDomains(): DomainAdapter[] {
  return (Object.keys(SPECS) as DomainId[]).map((i) => MODULES.get(i)!).filter(Boolean);
}

/** ranked [{id, score}] — multi-domain allowed; empty when nothing
    clears the bar (a free-imagination prompt stays domain-less). */
export function selectDomains(text: string, world?: ImaginationState, threshold = 0.30):
  { id: DomainId; score: number }[] {
  return listDomains()
    .map((d) => ({ id: d.id, score: +d.identify(text, world).toFixed(3) }))
    .filter((x) => x.score >= threshold)
    .sort((a, b) => b.score - a.score);
}

const DEV_CATEGORY: Record<DomainId, string> = {
  architecture_interiors: 'space', product_industrial: 'product',
  mechanical: 'product', electronics_hardware: 'product',
  automotive_transport: 'product', fashion_apparel: 'product',
  business_operations: 'business', landscape_environment: 'space',
  worldbuilding_entertainment: 'story',
};

/** bridge to develop/analyze's DevCategory — registry stays the
    source of truth, analyze keeps working untouched. */
export function devCategoryFor(id: DomainId): string { return DEV_CATEGORY[id] ?? 'other'; }
