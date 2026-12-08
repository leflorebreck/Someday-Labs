// ─────────────────────────────────────────────────────────────
// STARTING POINTS — 100 prompts on the home grid. Each carries a
// domain tag for filtering; the product-vertical entries are real
// template utterances (templateFor routes them to parametric
// templates), objects hit the catalog, play hits construct domains,
// reach exercises the "X in Y" placement + new backdrops.
// The count is a contract — tests assert exactly 100 parse.
// ─────────────────────────────────────────────────────────────

export interface StartingPoint {
  id: string;
  label: string;
  prompt: string;
  domains: string[];
}

export const STARTING_POINT_DOMAINS = ['products', 'objects', 'play', 'spaces', 'worlds', 'vehicles', 'reach'] as const;
export type StartingPointDomain = (typeof STARTING_POINT_DOMAINS)[number];

export const STARTING_POINTS: StartingPoint[] = [
  // ── products · parametric templates (the product vertical) ──
  { id: 'esp-steel', label: 'Espresso machine', prompt: 'a stainless steel espresso machine', domains: ['products'] },
  { id: 'esp-lever', label: 'Lever espresso', prompt: 'a compact lever espresso machine with a pressure dial', domains: ['products'] },
  { id: 'esp-matte', label: 'Matte espresso', prompt: 'a matte black espresso machine for a small counter', domains: ['products'] },
  { id: 'kettle-steel', label: 'Steel kettle', prompt: 'a brushed steel kettle', domains: ['products'] },
  { id: 'kettle-copper', label: 'Copper kettle', prompt: 'a copper kettle with a wooden handle', domains: ['products'] },
  { id: 'toaster-retro', label: 'Retro toaster', prompt: 'a retro two-slot toaster in cream', domains: ['products'] },
  { id: 'toaster-steel', label: 'Steel toaster', prompt: 'a brushed steel toaster', domains: ['products'] },
  { id: 'blender-glass', label: 'Counter blender', prompt: 'a glass-jar blender with a steel base', domains: ['products'] },
  { id: 'blender-matte', label: 'High-speed blender', prompt: 'a matte black high-speed blender', domains: ['products'] },
  { id: 'mixer-cream', label: 'Stand mixer', prompt: 'a cream stand mixer with a steel bowl', domains: ['products'] },
  { id: 'grinder-burr', label: 'Burr grinder', prompt: 'a compact coffee grinder with a bean hopper', domains: ['products'] },
  { id: 'moto-cafe', label: 'Café racer', prompt: 'a café racer motorcycle', domains: ['products', 'vehicles'] },
  { id: 'moto-electric', label: 'Electric motorcycle', prompt: 'an electric motorcycle with a minimal frame', domains: ['products', 'vehicles'] },
  { id: 'moto-scrambler', label: 'Scrambler', prompt: 'a scrambler motorcycle with knobby tires', domains: ['products', 'vehicles'] },

  // ── objects · catalog concepts ──
  { id: 'table-walnut', label: 'Dining table', prompt: 'a walnut dining table for six', domains: ['objects'] },
  { id: 'lamp-brass', label: 'Desk lamp', prompt: 'a brass desk lamp', domains: ['objects'] },
  { id: 'bottle-wine', label: 'Wine bottle', prompt: 'a wine bottle with a minimal label', domains: ['objects'] },
  { id: 'mug-ceramic', label: 'Ceramic mug', prompt: 'a matte ceramic mug', domains: ['objects'] },
  { id: 'shelf-oak', label: 'Bookshelf', prompt: 'a tall oak bookshelf', domains: ['objects'] },
  { id: 'sofa-boucle', label: 'Two-seat sofa', prompt: 'a two-seat sofa in bouclé fabric', domains: ['objects'] },
  { id: 'door-panel', label: 'Interior door', prompt: 'an interior door with a brass handle', domains: ['objects'] },
  { id: 'laptop-open', label: 'Laptop', prompt: 'an open aluminum laptop', domains: ['objects'] },
  { id: 'bike-road', label: 'Road bicycle', prompt: 'a steel road bicycle', domains: ['objects', 'vehicles'] },
  { id: 'guitar-acoustic', label: 'Acoustic guitar', prompt: 'an acoustic guitar', domains: ['objects'] },
  { id: 'lamp-floor', label: 'Floor lamp', prompt: 'an arched floor lamp over a reading chair', domains: ['objects'] },
  { id: 'plant-monstera', label: 'Potted plant', prompt: 'a potted plant in a terracotta pot', domains: ['objects'] },
  { id: 'toolbox-steel', label: 'Toolbox', prompt: 'a steel toolbox', domains: ['objects'] },
  { id: 'case-carryon', label: 'Carry-on', prompt: 'a rolling carry-on suitcase', domains: ['objects'] },
  { id: 'helmet-bike', label: 'Bike helmet', prompt: 'a matte bicycle helmet', domains: ['objects'] },
  { id: 'camera-mirrorless', label: 'Mirrorless camera', prompt: 'a mirrorless camera with a prime lens', domains: ['objects'] },
  { id: 'table-stovetop', label: 'Stovetop kettle', prompt: 'a stovetop kettle with a whistle spout', domains: ['objects'] },

  // ── play · construct domains (solver-backed journeys) ──
  { id: 'rocket-2stage', label: 'Two-stage rocket', prompt: 'a reusable two-stage rocket designed to reach 30 km', domains: ['play'] },
  { id: 'rocket-sounding', label: 'Sounding rocket', prompt: 'a single-stage sounding rocket', domains: ['play'] },
  { id: 'rocket-heavy', label: 'Heavy lifter', prompt: 'a heavy-lift rocket with three stages', domains: ['play'] },
  { id: 'rocket-pad', label: 'Rocket on the pad', prompt: 'a rocket on a launch pad at dawn', domains: ['play', 'spaces'] },
  { id: 'chair-knock', label: 'Knock-over chair', prompt: 'a chair I can knock over', domains: ['play'] },
  { id: 'chair-stool', label: 'Workshop stool', prompt: 'a three-legged workshop stool', domains: ['play'] },
  { id: 'chair-rocking', label: 'Rocking chair', prompt: 'a wooden rocking chair', domains: ['play'] },
  { id: 'marble-run', label: 'Marble run', prompt: 'build me a marble run', domains: ['play'] },
  { id: 'marble-tall', label: 'Tall marble run', prompt: 'a tall marble run with a spiral drop', domains: ['play'] },
  { id: 'marble-wall', label: 'Wall marble run', prompt: 'a wall-mounted marble run', domains: ['play'] },
  { id: 'tower-crane', label: 'Tower', prompt: 'a tower I can climb', domains: ['play'] },
  { id: 'launcher-treb', label: 'Launcher', prompt: 'a launcher that throws a ball', domains: ['play'] },

  // ── spaces · places and interiors ──
  { id: 'cafe-corner', label: 'Corner café', prompt: 'a tiny café on a corner', domains: ['spaces'] },
  { id: 'bookshop', label: 'Bookshop', prompt: 'a small bookshop with a reading nook', domains: ['spaces'] },
  { id: 'workshop', label: 'Workshop', prompt: 'a woodworking workshop with a long bench', domains: ['spaces'] },
  { id: 'garage-studio', label: 'Garage studio', prompt: 'a garage converted into a studio', domains: ['spaces'] },
  { id: 'greenhouse', label: 'Greenhouse', prompt: 'a glass greenhouse full of seedlings', domains: ['spaces'] },
  { id: 'cabin-forest', label: 'Forest cabin', prompt: 'a small cabin in a pine forest', domains: ['spaces', 'worlds'] },
  { id: 'bakery', label: 'Bakery counter', prompt: 'a bakery counter with a marble top', domains: ['spaces'] },
  { id: 'gallery', label: 'Gallery', prompt: 'a white-walled gallery with skylights', domains: ['spaces'] },
  { id: 'rooftop', label: 'Rooftop garden', prompt: 'a rooftop garden over a city block', domains: ['spaces', 'worlds'] },
  { id: 'barbershop', label: 'Barbershop', prompt: 'an old barbershop with two chairs', domains: ['spaces'] },
  { id: 'flower-shop', label: 'Flower shop', prompt: 'a flower shop with a glass front', domains: ['spaces'] },
  { id: 'record-studio', label: 'Recording studio', prompt: 'a small recording studio with a mixing desk', domains: ['spaces'] },
  { id: 'kitchen-pass', label: 'Restaurant kitchen', prompt: 'a restaurant kitchen pass under heat lamps', domains: ['spaces'] },
  { id: 'pottery', label: 'Pottery studio', prompt: 'a pottery studio with a wheel and kiln', domains: ['spaces'] },
  { id: 'library-room', label: 'Home library', prompt: 'a home library with a rolling ladder', domains: ['spaces'] },
  { id: 'lab-bench', label: 'Lab bench', prompt: 'an electronics lab bench with an oscilloscope', domains: ['spaces'] },
  { id: 'boat-shed', label: 'Boat shed', prompt: 'a boat shed with a half-built hull', domains: ['spaces'] },
  { id: 'train-station', label: 'Small station', prompt: 'a small rural train station platform', domains: ['spaces', 'worlds'] },
  { id: 'market-stall', label: 'Market stall', prompt: 'a farmers market stall under a striped awning', domains: ['spaces'] },
  { id: 'observatory-room', label: 'Observatory dome', prompt: 'an observatory dome with a telescope', domains: ['spaces', 'worlds'] },

  // ── worlds · landscapes and speculative places ──
  { id: 'floating-city', label: 'Floating city', prompt: 'a floating city above the clouds', domains: ['worlds'] },
  { id: 'valley-town', label: 'Valley town', prompt: 'a terraced town in a mountain valley', domains: ['worlds'] },
  { id: 'lunar-base', label: 'Lunar outpost', prompt: 'a lunar outpost with a pressurized dome', domains: ['worlds'] },
  { id: 'island-village', label: 'Island village', prompt: 'a fishing village on a small island', domains: ['worlds'] },
  { id: 'desert-stop', label: 'Desert waystation', prompt: 'a desert waystation with a water tower', domains: ['worlds'] },
  { id: 'alpine-lab', label: 'Alpine observatory', prompt: 'an alpine research station above the treeline', domains: ['worlds'] },
  { id: 'undersea', label: 'Undersea habitat', prompt: 'an undersea habitat with a viewing dome', domains: ['worlds'] },
  { id: 'treehouses', label: 'Treehouse village', prompt: 'a treehouse village linked by rope bridges', domains: ['worlds'] },
  { id: 'mars-farm', label: 'Mars greenhouse', prompt: 'a pressurized greenhouse on Mars', domains: ['worlds'] },
  { id: 'harbor', label: 'Harbor at dusk', prompt: 'a working harbor at dusk', domains: ['worlds'] },
  { id: 'canyon-bridge', label: 'Canyon bridge', prompt: 'a footbridge across a desert canyon', domains: ['worlds'] },
  { id: 'ice-station', label: 'Ice station', prompt: 'a polar research station on the ice', domains: ['worlds'] },
  { id: 'ring-station', label: 'Orbital ring', prompt: 'an orbital ring station seen from a docking arm', domains: ['worlds'] },
  { id: 'cliff-monastery', label: 'Cliff monastery', prompt: 'a monastery built into a cliff face', domains: ['worlds'] },
  { id: 'rice-terraces', label: 'Rice terraces', prompt: 'rice terraces stepping down a hillside', domains: ['worlds'] },
  { id: 'airship-port', label: 'Airship port', prompt: 'an airship mooring mast over a city', domains: ['worlds', 'vehicles'] },
  { id: 'lighthouse', label: 'Lighthouse', prompt: 'a lighthouse on a rocky point in a storm', domains: ['worlds'] },
  { id: 'sand-city', label: 'Desert city', prompt: 'a desert city shaded by solar canopies', domains: ['worlds'] },

  // ── vehicles ──
  { id: 'ev-van', label: 'Electric van', prompt: 'a compact electric delivery van', domains: ['vehicles'] },
  { id: 'cargo-bike', label: 'Cargo bike', prompt: 'a cargo bicycle with a front box', domains: ['vehicles'] },
  { id: 'sailboat', label: 'Small sailboat', prompt: 'a small wooden sailboat', domains: ['vehicles'] },
  { id: 'drone', label: 'Delivery drone', prompt: 'a delivery drone with a cargo bay', domains: ['vehicles'] },
  { id: 'camper', label: 'Camper van', prompt: 'a camper van with a pop-top roof', domains: ['vehicles'] },
  { id: 'scooter', label: 'Scooter', prompt: 'a vintage scooter in mint green', domains: ['vehicles'] },
  { id: 'food-truck', label: 'Food truck', prompt: 'a taco food truck with a serving hatch', domains: ['vehicles', 'spaces'] },
  { id: 'rowboat', label: 'Rowboat', prompt: 'a wooden rowboat on a calm lake', domains: ['vehicles', 'worlds'] },
  { id: 'tram', label: 'Street tram', prompt: 'a vintage street tram', domains: ['vehicles'] },
  { id: 'wheelbarrow', label: 'Wheelbarrow', prompt: 'a steel wheelbarrow', domains: ['vehicles'] },
  { id: 'fire-truck', label: 'Fire truck', prompt: 'a small airport fire truck', domains: ['vehicles'] },
  // ── reach · "build X in Y" + new backdrops ──
  { id: 'reach-kettle-garage', label: 'Kettle in a garage', prompt: 'a kettle in a garage', domains: ['reach', 'products'] },
  { id: 'reach-moto-workshop', label: 'Motorcycle in workshop', prompt: 'a motorcycle in a workshop', domains: ['reach', 'products'] },
  { id: 'reach-esp-outdoor', label: 'Espresso outdoors', prompt: 'an espresso machine on an outdoor counter', domains: ['reach', 'products'] },
  { id: 'reach-toaster-kitchen', label: 'Toaster, sunlit kitchen', prompt: 'a toaster in a sunlit kitchen', domains: ['reach', 'products'] },
  { id: 'reach-blender-bar', label: 'Blender on a bar', prompt: 'a blender on a marble bar', domains: ['reach', 'products'] },
  { id: 'reach-mixer-studio', label: 'Mixer in a studio', prompt: 'a stand mixer in a photo studio', domains: ['reach', 'products'] },
  { id: 'reach-grinder-shelf', label: 'Grinder on a shelf', prompt: 'a coffee grinder on a wooden shelf', domains: ['reach', 'products'] },
  { id: 'reach-kettle-outdoor', label: 'Kettle outdoors', prompt: 'a kettle on an outdoor camping table', domains: ['reach', 'products'] },
];
