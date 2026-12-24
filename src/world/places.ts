import { clamp, fbm2, noise2, smooth } from '../core/math';

export type PlaceId = 'mulch' | 'caprock' | 'panhandle' | 'flint' | 'sandhills' | 'corn' | 'pines' | 'badlands';
type C = [number, number, number];
/** Ground and plant colours, linear light. Pairs run from the dark end to the bright one. */
export interface Palette {
  pasture: [C, C]; wheat: [C, C]; corn: [C, C]; plowed: [C, C]; cut: [C, C]; verge: [C, C]; thatch: C;
  /** Bare earth, dirt roads and the dust the storm throws up. */
  dirt: [C, C];
  /** Bands in the rock where the ground is steep. */
  rock: [C, C];
  /** Tips of the blades: pasture from green to dry, dried out, wheat, corn, verge. */
  blade: [C, C]; dry: C; ear: C; leaf: C; mown: C;
}
export interface Place {
  id: PlaceId;
  name: string;
  /** Said in full on the opening card, and what it is like in a few words for the menu. */
  region: string; about: string;
  town: string; people: string;
  roads: Record<'hwy9' | 'cr140' | 'loop' | 'stump' | 'whip' | 'edger' | 'mulch', string>;
  /** Mirrored west to east, north to south, so the bends come in another order. */
  flip: [1 | -1, 1 | -1];
  /** How much the two highways wander from side to side, how far everything is pushed about, metres, how ragged Loop 44 is, and how square. */
  wander: number; warp: number; ragged: number; square: number;
  /** Ground the roads are laid over, metres. */
  base(x: number, z: number): number;
  /** What rises or falls away from the roads: bluffs, dunes, terraces. */
  relief?(x: number, z: number, y: number): number;
  /** Shares of pasture, wheat, corn, ploughed; the rest is cut hay. Field size in metres. `pivots`: round irrigated fields. */
  fields: [number, number, number, number]; size: [number, number]; pivots?: boolean;
  /** Height of each crop against home: pasture, wheat, corn, ploughed, cut, verge. */
  grow: [number, number, number, number, number, number];
  /** Share of the grass standing in pasture, share in flower, how much rock shows on slopes, and how steep before it does. */
  veg: [number, number, number, number];
  pal: Palette;
  /** Rows of trees between fields, lone trees, chance of a grove each four metres of road, trees along the creek, and brush. */
  trees: { belts: number; lone: number; roadside: number; creek: number; brush: number; /** Woods: chance of a tree on each spot of a 9 m grid within 130 m of a road. */ woods?: number; kinds: number[]; size: [number, number] };
  farms: number; fence: number;
  /** Shares of the edges between fields that are a hedgerow, a line of trees, a wire fence or a farm lane. */
  edges: [number, number, number, number];
  /** Houses along the roads, ponds, tumbledown barns, boulders, and how much farm machinery is standing about. */
  extra: { homes: number; ponds: number; ruins: number; rocks: number; gear: number };
  /** How many of each landmark stand about the county. */
  marks: { turbine?: number; pump?: number; tank?: number; pivot?: number; stone?: number; silo?: number; cotton?: number; steer?: number };
}

const hill = (x: number, z: number, wave: number, amp: number, fine = 4.5, seed = 0) => (fbm2(x / wave + 11 + seed, z / wave + 5, 4) - 0.5) * amp + (fbm2(x / 160 + 90, z / 160 + 40 + seed, 3) - 0.5) * fine;
/** Sharp-crested noise. */
const ridge = (x: number, z: number) => 1 - Math.abs(2 * noise2(x, z) - 1);

const HOME: Palette = {
  pasture: [[0.125, 0.155, 0.045], [0.23, 0.215, 0.085]], wheat: [[0.40, 0.285, 0.105], [0.52, 0.385, 0.15]], corn: [[0.105, 0.145, 0.04], [0.17, 0.20, 0.06]], plowed: [[0.15, 0.072, 0.042], [0.27, 0.135, 0.078]],
  cut: [[0.33, 0.29, 0.12], [0.42, 0.35, 0.165]], verge: [[0.12, 0.155, 0.05], [0.19, 0.20, 0.075]], thatch: [0.31, 0.255, 0.13], dirt: [[0.24, 0.125, 0.075], [0.34, 0.20, 0.125]], rock: [[0.3, 0.15, 0.09], [0.4, 0.24, 0.15]],
  blade: [[0.21, 0.27, 0.085], [0.43, 0.37, 0.17]], dry: [0.40, 0.335, 0.165], ear: [0.70, 0.52, 0.225], leaf: [0.17, 0.205, 0.065], mown: [0.21, 0.225, 0.088],
};
const roads = (hwy9: string, cr140: string, loop: string, stump: string, whip: string, edger: string, mulch: string) => ({ hwy9, cr140, loop, stump, whip, edger, mulch });

export const PLACES: Record<PlaceId, Place> = {
  mulch: {
    id: 'mulch', name: 'Mulch County', region: 'Central Oklahoma', about: 'Red dirt, wheat and a town that keeps getting hit.', town: 'Mulch', people: '1,204',
    roads: roads('Highway 9', 'County Road 140', 'Loop 44', 'Stump Grinder Road', 'Whipper Snipper Way', 'Edger Lane', 'Old Mulch Trail'),
    flip: [1, 1], wander: 1, warp: 0, ragged: 1, square: 0, base: (x, z) => hill(x, z, 900, 58),
    fields: [0.36, 0.28, 0.11, 0.12], size: [330, 240], grow: [1, 1, 1, 1, 1, 1], veg: [1, 0.015, 0, 1], pal: HOME,
    trees: { belts: 95, lone: 900, roadside: 0.055, creek: 2, brush: 1, kinds: [0, 0, 2, 3], size: [0.6, 1.2] }, farms: 46, fence: 0.5, edges: [0.16, 0.14, 0.32, 0.2], extra: { homes: 30, ponds: 16, ruins: 10, rocks: 0, gear: 44 }, marks: { pump: 5 },
  },
  caprock: {
    id: 'caprock', name: 'Texas Caprock', region: 'The edge of the high plains, Texas', about: 'Red bluffs, mesquite, pumpjacks and wind farms.', town: 'Thatch', people: '611',
    roads: roads('Highway 86', 'Ranch Road 1065', 'Loop 207', 'Mesquite Stump Road', 'Rattler Way', 'Edger Draw', 'Old Comanche Trail'),
    flip: [-1, 1], wander: 1.1, warp: 110, ragged: 0.95, square: 0.1, base: (x, z) => hill(x, z, 900, 30, 4, 7),
    relief: (x, z) => {
      const m = fbm2(x / 560 + 31, z / 560 + 17, 3) + (ridge(x / 92 + 3, z / 92 + 9) - 0.5) * 0.045 + (ridge(x / 31, z / 31 + 40) - 0.5) * 0.012;
      return 34 * smooth(0.515, 0.555, m) + 17 * smooth(0.575, 0.6, m) - 20 * (1 - smooth(0.37, 0.41, m)) + 2.5 * smooth(0.46, 0.515, m);
    },
    fields: [0.74, 0.05, 0.03, 0.14], size: [420, 330], grow: [0.72, 0.6, 0.45, 1, 1, 0.8], veg: [0.5, 0.03, 1, 0.42],
    pal: {
      ...HOME, pasture: [[0.17, 0.115, 0.055], [0.25, 0.185, 0.09]], plowed: [[0.19, 0.075, 0.04], [0.31, 0.135, 0.07]], verge: [[0.165, 0.14, 0.06], [0.23, 0.195, 0.09]], thatch: [0.33, 0.25, 0.13], cut: [[0.32, 0.24, 0.12], [0.41, 0.31, 0.16]],
      dirt: [[0.28, 0.105, 0.055], [0.40, 0.175, 0.095]], rock: [[0.34, 0.115, 0.055], [0.50, 0.25, 0.145]], blade: [[0.24, 0.24, 0.095], [0.46, 0.36, 0.17]], dry: [0.46, 0.355, 0.17], ear: [0.55, 0.43, 0.2], leaf: [0.12, 0.17, 0.05], mown: [0.27, 0.235, 0.105],
    },
    trees: { belts: 6, lone: 1500, roadside: 0.05, creek: 1, brush: 3.2, kinds: [2, 2, 3, 0], size: [0.32, 0.62] }, farms: 14, fence: 0.45, edges: [0.03, 0.02, 0.45, 0.3], extra: { homes: 12, ponds: 4, ruins: 9, rocks: 130, gear: 26 }, marks: { turbine: 26, pump: 30, tank: 8, cotton: 24 },
  },
  panhandle: {
    id: 'panhandle', name: 'Oklahoma Panhandle', region: 'No Man\'s Land, Oklahoma', about: 'Flat as a table, straight as a ruler, nowhere to hide.', town: 'Stubble', people: '288',
    roads: roads('Highway 412', 'State Highway 95', 'Section Loop 44', 'Dust Bowl Road', 'Tumbleweed Way', 'Fence Line Road', 'Cimarron Cutoff'),
    flip: [1, -1], wander: 0.14, warp: 26, ragged: 0.1, square: 1, base: (x, z) => hill(x, z, 1300, 11, 1.4, 3),
    fields: [0.44, 0.24, 0.02, 0.12], size: [800, 800], pivots: true, grow: [0.6, 0.72, 0.8, 1, 0.9, 0.75], veg: [0.72, 0.006, 0, 1],
    pal: {
      ...HOME, pasture: [[0.20, 0.175, 0.085], [0.29, 0.245, 0.125]], wheat: [[0.44, 0.33, 0.14], [0.56, 0.43, 0.19]], plowed: [[0.20, 0.135, 0.085], [0.29, 0.205, 0.13]], verge: [[0.20, 0.185, 0.09], [0.28, 0.25, 0.12]], thatch: [0.37, 0.31, 0.17],
      dirt: [[0.27, 0.195, 0.125], [0.38, 0.29, 0.195]], blade: [[0.32, 0.31, 0.15], [0.50, 0.42, 0.22]], dry: [0.50, 0.42, 0.22], ear: [0.74, 0.58, 0.28], leaf: [0.13, 0.205, 0.055], mown: [0.31, 0.275, 0.13],
    },
    trees: { belts: 14, lone: 60, roadside: 0.004, creek: 0.4, brush: 0.5, kinds: [2, 0], size: [0.5, 0.85] }, farms: 22, fence: 0.42, edges: [0, 0.05, 0.35, 0.5], extra: { homes: 10, ponds: 2, ruins: 10, rocks: 0, gear: 40 }, marks: { pivot: 34, turbine: 12, pump: 14, silo: 8, tank: 5 },
  },
  flint: {
    id: 'flint', name: 'Kansas Flint Hills', region: 'The Flint Hills, Kansas', about: 'Rolling tallgrass, stone ledges and hardly a tree.', town: 'Sod', people: '430',
    roads: roads('Highway 50', 'Prairie Highway 177', 'Tallgrass Loop', 'Quarry Road', 'Bluestem Way', 'Stone Fence Lane', 'Cattle Drive Road'),
    flip: [-1, -1], wander: 1.1, warp: 120, ragged: 0.8, square: 0, base: (x, z) => hill(x, z, 760, 62, 3, 19),
    // The hills are layered: soft slopes broken by hard limestone, so they climb in steps.
    relief: (x, z, y) => {
      const e = (fbm2(x / 330 + 5, z / 330 + 61, 3) - 0.5) * 74, t = y + e, k = t / 8.5, i = Math.floor(k), f = k - i;
      return e + (i + smooth(0.30, 0.62, f)) * 8.5 - t;
    },
    fields: [0.92, 0.02, 0.01, 0.02], size: [520, 420], grow: [1.55, 1, 0.9, 1, 1, 1.15], veg: [1, 0.035, 0.85, 0.40],
    pal: {
      ...HOME, pasture: [[0.085, 0.145, 0.035], [0.165, 0.205, 0.06]], verge: [[0.10, 0.15, 0.04], [0.17, 0.20, 0.065]], thatch: [0.27, 0.235, 0.115], plowed: [[0.095, 0.07, 0.05], [0.16, 0.12, 0.085]],
      dirt: [[0.30, 0.26, 0.19], [0.44, 0.395, 0.305]], rock: [[0.36, 0.32, 0.235], [0.56, 0.515, 0.41]], blade: [[0.15, 0.255, 0.065], [0.31, 0.32, 0.12]], dry: [0.40, 0.29, 0.13], mown: [0.17, 0.225, 0.075],
    },
    trees: { belts: 5, lone: 90, roadside: 0.007, creek: 3, brush: 0.35, kinds: [0, 1, 2], size: [0.6, 1.1] }, farms: 13, fence: 0.62, edges: [0.02, 0.05, 0.5, 0.14], extra: { homes: 10, ponds: 16, ruins: 7, rocks: 120, gear: 16 }, marks: { stone: 150, tank: 16, pump: 5 },
  },
  sandhills: {
    id: 'sandhills', name: 'Nebraska Sandhills', region: 'The Sandhills, Nebraska', about: 'Grass over dunes, windmills, cattle and no fuel.', town: 'Divot', people: '97',
    roads: roads('Highway 2', 'Highway 97', 'Dismal River Loop', 'Blowout Road', 'Yucca Way', 'Windmill Lane', 'Old Potash Trail'),
    flip: [1, -1], wander: 1.15, warp: 130, ragged: 0.9, square: 0, base: (x, z) => hill(x, z, 700, 46, 5, 29),
    // Dunes lie in long rows across the wind, with a steep side and a gentle one, and here and there the grass has let go.
    relief: (x, z) => {
      const w = noise2(x / 540 + 7, z / 540 + 3) * 3.4, u = (x * 0.42 + z * 0.91) / 235 + w, f = u - Math.floor(u), k = f < 0.66 ? smooth(0, 0.66, f) : 1 - smooth(0.66, 1, f);
      return 23 * k * (0.35 + 1.1 * noise2(x / 190 + 60, z / 260 + 12)) + 7 * ridge(x / 70 + 8, z / 70);
    },
    fields: [0.95, 0.005, 0.005, 0.01], size: [460, 460], grow: [1.05, 1, 1, 1, 1, 1], veg: [0.8, 0.02, 0.8, 0.52],
    pal: {
      ...HOME, pasture: [[0.155, 0.155, 0.06], [0.265, 0.24, 0.11]], verge: [[0.165, 0.165, 0.065], [0.25, 0.23, 0.105]], thatch: [0.37, 0.315, 0.18], plowed: [[0.30, 0.245, 0.155], [0.42, 0.35, 0.235]],
      dirt: [[0.38, 0.31, 0.205], [0.52, 0.44, 0.31]], rock: [[0.44, 0.365, 0.245], [0.57, 0.49, 0.35]], blade: [[0.23, 0.275, 0.10], [0.47, 0.40, 0.19]], dry: [0.49, 0.40, 0.20], mown: [0.25, 0.25, 0.105],
    },
    trees: { belts: 3, lone: 110, roadside: 0.006, creek: 1, brush: 1.1, kinds: [2, 1, 2], size: [0.5, 0.95] }, farms: 12, fence: 0.6, edges: [0, 0.03, 0.5, 0.2], extra: { homes: 6, ponds: 14, ruins: 6, rocks: 0, gear: 16 }, marks: { tank: 60 },
  },
  corn: {
    id: 'corn', name: 'Iowa Corn Belt', region: 'Central Iowa', about: 'Corn to the ditch on both sides, black soil, big barns.', town: 'Compost', people: '2,310',
    roads: roads('Highway 30', 'County Road D14', 'Ethanol Loop', 'Gravel Avenue', '330th Street', 'Tile Drain Road', 'Old Lincoln Trail'),
    flip: [-1, 1], wander: 0.55, warp: 60, ragged: 0.55, square: 0.6, base: (x, z) => hill(x, z, 820, 34, 4, 41),
    fields: [0.07, 0.03, 0.62, 0.16], size: [400, 400], grow: [1.1, 1, 1.12, 1, 1, 1.15], veg: [1, 0.012, 0, 1],
    pal: {
      ...HOME, pasture: [[0.08, 0.15, 0.03], [0.15, 0.21, 0.055]], corn: [[0.082, 0.115, 0.036], [0.130, 0.170, 0.055]], plowed: [[0.038, 0.029, 0.022], [0.085, 0.066, 0.05]], cut: [[0.17, 0.20, 0.06], [0.25, 0.27, 0.09]], verge: [[0.085, 0.155, 0.03], [0.15, 0.21, 0.055]], thatch: [0.22, 0.225, 0.09],
      dirt: [[0.23, 0.205, 0.165], [0.35, 0.32, 0.265]], blade: [[0.15, 0.27, 0.055], [0.30, 0.34, 0.11]], dry: [0.30, 0.30, 0.12], leaf: [0.155, 0.205, 0.068], mown: [0.17, 0.22, 0.075],
    },
    trees: { belts: 40, lone: 160, roadside: 0.012, creek: 3, brush: 0.4, kinds: [0, 0, 1], size: [0.8, 1.35] }, farms: 62, fence: 0.72, edges: [0.05, 0.2, 0.1, 0.5], extra: { homes: 30, ponds: 8, ruins: 5, rocks: 0, gear: 60 }, marks: { turbine: 30, silo: 26 },
  },
  pines: {
    id: 'pines', name: 'Mississippi Pine Woods', region: 'Dixie Alley, Mississippi', about: 'Trees to the shoulder. You hear it before you see it.', town: 'Kudzu', people: '1,870',
    roads: roads('Highway 84', 'Highway 35', 'Piney Woods Loop', 'Logging Road 6', 'Kudzu Way', 'Hunting Camp Road', 'Old Natchez Trail'),
    flip: [-1, -1], wander: 1, warp: 105, ragged: 0.9, square: 0, base: (x, z) => hill(x, z, 600, 42, 5, 53),
    fields: [0.55, 0.02, 0.08, 0.1], size: [260, 220], grow: [1.1, 1, 0.9, 1, 1, 1.3], veg: [1, 0.02, 0, 1],
    pal: {
      ...HOME, pasture: [[0.065, 0.12, 0.03], [0.13, 0.17, 0.05]], verge: [[0.07, 0.13, 0.03], [0.14, 0.185, 0.055]], thatch: [0.25, 0.17, 0.085], plowed: [[0.19, 0.075, 0.035], [0.30, 0.13, 0.065]],
      dirt: [[0.31, 0.125, 0.055], [0.43, 0.205, 0.10]], blade: [[0.13, 0.235, 0.055], [0.26, 0.30, 0.10]], dry: [0.32, 0.26, 0.11], mown: [0.14, 0.215, 0.06],
    },
    trees: { belts: 20, lone: 1200, roadside: 0.12, creek: 4, brush: 1.6, woods: 0.3, kinds: [5, 5, 5, 5, 0, 1], size: [0.95, 1.75] }, farms: 24, fence: 0.8, edges: [0.2, 0.3, 0.1, 0.22], extra: { homes: 40, ponds: 16, ruins: 9, rocks: 0, gear: 24 }, marks: {},
  },
  badlands: {
    id: 'badlands', name: 'Dakota Badlands', region: 'The Badlands, South Dakota', about: 'Striped clay spires with grass in between.', town: 'Rubble', people: '64',
    roads: roads('Highway 44', 'Highway 240', 'Badlands Loop', 'Fossil Road', 'Prairie Dog Way', 'Sheep Mountain Road', 'Old Wagon Trail'),
    flip: [1, 1], wander: 1.2, warp: 125, ragged: 0.95, square: 0, base: (x, z) => hill(x, z, 850, 32, 3, 67),
    relief: (x, z) => {
      const m = smooth(0.47, 0.62, fbm2(x / 430 + 71, z / 430 + 23, 3)), a = ridge(x / 78 + 5, z / 78 + 2), b = ridge(x / 33 + 9, z / 33 + 31);
      return m * (13 + 40 * a ** 1.7 + 13 * b * a);
    },
    fields: [0.93, 0.03, 0, 0.01], size: [480, 420], grow: [0.72, 0.8, 1, 1, 1, 0.8], veg: [0.7, 0.01, 1, 0.38],
    pal: {
      ...HOME, pasture: [[0.19, 0.185, 0.085], [0.28, 0.255, 0.125]], verge: [[0.20, 0.195, 0.09], [0.28, 0.255, 0.125]], thatch: [0.38, 0.33, 0.20], dirt: [[0.36, 0.31, 0.24], [0.49, 0.435, 0.35]], rock: [[0.42, 0.26, 0.205], [0.60, 0.55, 0.465]],
      blade: [[0.27, 0.30, 0.13], [0.48, 0.42, 0.22]], dry: [0.49, 0.42, 0.22], mown: [0.29, 0.28, 0.13], ear: [0.66, 0.53, 0.26],
    },
    trees: { belts: 1, lone: 120, roadside: 0.006, creek: 1, brush: 0.9, kinds: [2, 3], size: [0.45, 0.85] }, farms: 8, fence: 0.58, edges: [0, 0.02, 0.42, 0.2], extra: { homes: 5, ponds: 5, ruins: 8, rocks: 150, gear: 10 }, marks: { tank: 12, pump: 3 },
  },
};
export const PLACE_IDS = Object.keys(PLACES) as PlaceId[];

/** The palette in the order the shaders read it. */
export const paletteOf = (p: Palette) => [...p.pasture, ...p.wheat, ...p.corn, ...p.plowed, ...p.cut, ...p.verge, p.thatch, ...p.dirt, ...p.rock, ...p.blade, p.dry, p.ear, p.leaf, p.mown];

/** Moves a point of the home map to where this place has it. The middle, where the town is, never moves. */
export function shift(p: Place, x: number, z: number): [number, number] {
  const far = Math.max(Math.abs(x), Math.abs(z)), k = p.warp * smooth(470, 950, far) * (1 - smooth(2450, 2850, far));
  const s = p.name.length * 3.7, w = (a: number) => (clamp(fbm2(x / 1050 + s + a, z / 1050 + s * 2 - a, 2), 0, 1) - 0.5) * 3 * k;
  return [(x + w(0)) * p.flip[0], (z + w(40)) * p.flip[1]];
}
