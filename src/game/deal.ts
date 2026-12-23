import { clamp, Rng } from '../core/math';
import type { Save } from '../core/save';
import type { MoodId } from '../storm/moods';
import type { ShapeId } from '../storm/tornado';
import type { CarKind } from '../vehicle/cars';
import type { Kind, Mission } from './missions';

/** Where a run happens. With `goal`, it ends at a place, so the start may not slide about. */
export interface Route { road: string; s: number; dir: 1 | -1; goal?: string; from: string }
export type EventId = 'flying' | 'herd' | 'block' | 'semi' | 'rush' | 'crates' | 'lines' | 'bolts' | 'core' | 'wrap' | 'gone' | 'twin';
export type SideId = 'near' | 'fast' | 'close' | 'grab' | 'loud' | 'smash' | 'honk' | 'clean' | 'quiet' | 'road' | 'shiny';
export interface Side { id: SideId; text: string; need: number; /** Holds until the end instead of being ticked off. */ keep?: boolean }

/** One playing of a mission: the same job, everything around it dealt afresh. */
export interface Deal {
  m: Mission;
  /** How many times this mission has been played before. */
  n: number;
  moods: MoodId[];
  events: EventId[];
  side: Side | null;
  /** What the opening title says is different this time. */
  note: string;
  cars?: CarKind[];
  newRoad: boolean;
}

const line = 'Back up to the county line';
/** Stretches of Loop 44 without a hairpin, each at least 2.5 km. */
const LOOP: Route[] = [
  { road: 'loop', s: 900, dir: 1, from: 'Loop 44, east side', goal: line }, { road: 'loop', s: 3700, dir: -1, from: 'Loop 44, southeast', goal: line }, { road: 'loop', s: 5250, dir: -1, from: 'Loop 44, south side', goal: line },
  { road: 'loop', s: 8700, dir: 1, from: 'Loop 44, west side', goal: line }, { road: 'loop', s: 11600, dir: -1, from: 'Loop 44, northwest', goal: line }, { road: 'loop', s: 16300, dir: -1, from: 'Loop 44, northeast', goal: line },
];
const gas = 'Back up to the gas station', main = 'Back up to Main Street';
const ROUTES: Record<string, Route[]> = {
  backup: [{ road: 'hwy9', s: 5810, dir: -1, from: 'Highway 9, from the east', goal: gas }, { road: 'cr140', s: 1206, dir: 1, from: 'County Road 140, from the north', goal: main }, { road: 'cr140', s: 5506, dir: -1, from: 'County Road 140, from the south', goal: main }, LOOP[0], LOOP[3], LOOP[4]],
  shot: [...LOOP, { road: 'hwy9', s: 300, dir: 1, from: 'Highway 9, west end' }, { road: 'cr140', s: 6300, dir: -1, from: 'County Road 140, south end' }],
  cows: [{ road: 'cr140', s: 5900, dir: -1, from: 'County Road 140, south end' }, { road: 'hwy9', s: 300, dir: 1, from: 'Highway 9, west end' }, { road: 'hwy9', s: 6300, dir: -1, from: 'Highway 9, east end' }, LOOP[1], LOOP[3], LOOP[5]],
  trailer: [{ road: 'stump', s: 2270, dir: -1, from: 'Stump Grinder Road, the other way' }, { road: 'whip', s: 120, dir: 1, from: 'Whipper Snipper Way' }, { road: 'whip', s: 2200, dir: -1, from: 'Whipper Snipper Way, from the far end' }, { road: 'edger', s: 110, dir: 1, from: 'Edger Lane' }, { road: 'mulch', s: 120, dir: 1, from: 'Old Mulch Trail' }, { road: 'mulch', s: 2600, dir: -1, from: 'Old Mulch Trail, from the far end' }],
  probes: [...LOOP, { road: 'cr140', s: 300, dir: 1, from: 'County Road 140, north end' }, { road: 'hwy9', s: 6300, dir: -1, from: 'Highway 9, east end' }],
  convoy: [LOOP[0], LOOP[1], LOOP[2], LOOP[3], LOOP[4], { road: 'hwy9', s: 300, dir: 1, from: 'Highway 9, west end' }],
  night: [{ road: 'cr140', s: 300, dir: 1, from: 'County Road 140, north end' }, { road: 'hwy9', s: 300, dir: 1, from: 'Highway 9, west end' }, { road: 'hwy9', s: 6300, dir: -1, from: 'Highway 9, east end' }, LOOP[1], LOOP[3], LOOP[5]],
  finale: [{ road: 'hwy9', s: 5524, dir: -1, from: 'Highway 9, from the east' }, { road: 'cr140', s: 1010, dir: 1, from: 'County Road 140, from the north' }, { road: 'cr140', s: 5700, dir: -1, from: 'County Road 140, from the south' }],
  endless: LOOP,
  free: [...LOOP, { road: 'hwy9', s: 700, dir: 1, from: 'Highway 9, west end' }, { road: 'cr140', s: 900, dir: 1, from: 'County Road 140, north end' }, { road: 'cr140', s: 5800, dir: -1, from: 'County Road 140, south end' }, { road: 'mulch', s: 900, dir: 1, from: 'Old Mulch Trail' }],
};
const DAY: MoodId[] = ['supercell', 'steel', 'golden', 'dusk', 'dawn', 'dust', 'green'];
const MOOD: Record<string, MoodId[]> = { night: ['night'], shot: ['golden', 'dusk', 'dawn', 'supercell', 'steel'], free: [...DAY, 'night'], backup: [...DAY, 'night'] };
export const SKY: Record<MoodId, { name: string; rain: number; hail: number }> = {
  supercell: { name: 'clear slot', rain: 0.15, hail: 0 }, steel: { name: 'grey and wet', rain: 0.45, hail: 0 }, golden: { name: 'last of the sun', rain: 0, hail: 0 }, green: { name: 'green sky, hail', rain: 0.5, hail: 0.35 },
  dusk: { name: 'dusk', rain: 0.08, hail: 0 }, dawn: { name: 'first light, fog', rain: 0.1, hail: 0 }, dust: { name: 'dust storm', rain: 0, hail: 0 }, night: { name: 'after dark', rain: 1, hail: 0 },
};
/** Kinds of night. */
const DARK: { name: string; set: Partial<Mission> }[] = [
  { name: 'pitch black and pouring', set: { rain: 1, hail: 0.1, bolts: 3.2 } }, { name: 'dry lightning', set: { rain: 0.05, hail: 0, bolts: 1.7 } }, { name: 'hail after dark', set: { rain: 0.6, hail: 0.6, bolts: 3 } }, { name: 'drizzle, hardly any lightning', set: { rain: 0.4, hail: 0, bolts: 6 } },
];
const ROAD: EventId[] = ['flying', 'herd', 'block', 'semi', 'rush', 'crates'], AIR: EventId[] = ['bolts', 'core', 'wrap', 'gone', 'twin'];
const EVENTS: Record<Kind, EventId[]> = {
  reach: [...ROAD, 'lines', ...AIR], convoy: ['flying', 'herd', 'semi', 'crates', 'lines', ...AIR], endless: [...ROAD, 'lines', ...AIR], finale: [...ROAD, 'lines', 'bolts', 'core', 'wrap', 'twin'],
  // The view is the job, so nothing may hide the storm.
  film: [...ROAD, 'lines', 'bolts', 'core', 'twin'], probes: [...ROAD, 'lines', 'bolts', 'core', 'wrap', 'twin'],
  // Enough is falling already, and the trailer cannot swerve.
  cows: ['block', 'rush', 'crates', 'lines', 'bolts', 'core', 'wrap', 'twin'], trailer: AIR, free: ['flying', 'herd', 'semi', 'lines', 'bolts', 'core', 'twin'],
};
const SIDES: Side[] = [
  { id: 'near', text: 'Thread 4 near misses', need: 4 }, { id: 'fast', text: 'Hit 70 mph in reverse', need: 70 }, { id: 'close', text: 'Spend 12 seconds within 200 ft of it', need: 12 }, { id: 'grab', text: 'Grab 3 things off the road', need: 3 },
  { id: 'loud', text: 'Scream for 8 seconds', need: 8 }, { id: 'smash', text: 'Run over 6 things', need: 6 }, { id: 'honk', text: 'Honk at it 8 times', need: 8 },
  { id: 'clean', text: 'No crashes', need: 0, keep: true }, { id: 'quiet', text: 'Never use the scream', need: 0, keep: true }, { id: 'road', text: 'Never leave the road', need: 0, keep: true }, { id: 'shiny', text: 'Finish with the truck over 80%', need: 80, keep: true },
];
const SIDE_NOT: Partial<Record<Kind, SideId[]>> = {
  trailer: ['near', 'fast', 'grab', 'smash', 'loud'], cows: ['near', 'fast', 'clean', 'smash', 'grab'], convoy: ['fast', 'smash'], probes: ['fast'], film: ['fast'],
};
const CARS: { name: string; k: number; cars?: CarKind[] }[] = [
  { name: '', k: 1 }, { name: 'quiet roads', k: 0.55 }, { name: 'heavy traffic', k: 1.45 }, { name: 'press everywhere', k: 1.15, cars: ['news', 'tour', 'suv', 'sedan'] }, { name: 'farm traffic', k: 1, cars: ['pickup', 'tractor', 'semi', 'pickup'] },
];
const THIN: ShapeId[] = ['cone', 'stovepipe', 'trunk', 'drill', 'rope', 'needle', 'landspout', 'aloft'];

export interface Want { route?: number; mood?: MoodId; events?: EventId[]; side?: SideId; seed?: number }

/**
 * The first time through is the mission as written. After that the road, the sky, the storm, the traffic, the surprises and the side job are
 * drawn again, and whatever turned up lately goes to the bottom of the pile.
 */
export function deal(m: Mission, save: Save, want: Want = {}): Deal {
  const log = (save.runs[m.id] ??= { n: save.best[m.id] ? 1 : 0, last: [] });
  const r = new Rng(want.seed ?? Math.floor(Math.random() * 2 ** 31));
  const n = log.n++;
  const used: string[] = [];
  const shuffle = <T>(a: readonly T[]) => {
    const l = [...a];
    for (let i = l.length - 1; i > 0; i--) {
      const j = r.int(0, i);
      [l[i], l[j]] = [l[j], l[i]];
    }
    return l;
  };
  /** Draws `k` at random from the ones that have been away longest. What came last time is never among them if there is anything else. */
  const draw = <T>(tag: string, list: readonly T[], key: (t: T) => string, k = 1) => {
    const age = (t: T) => {
      const i = log.last.indexOf(`${tag}:${key(t)}`);
      return i < 0 ? 1e6 : i;
    };
    const rest = shuffle(list).sort((a, b) => age(b) - age(a)), out = shuffle(rest.slice(0, Math.max(k, Math.min(list.length - k, Math.ceil(list.length * 0.65))))).slice(0, k);
    used.push(...out.map((t) => `${tag}:${key(t)}`));
    return out;
  };
  let kind = '';
  const first = n === 0 && !Object.keys(want).length;
  const home: Route = { road: m.road, s: m.s, dir: m.dir, goal: m.goal, from: '' };
  const routes = [home, ...(ROUTES[m.id] ?? [])];
  const rk = (q: Route) => `${q.road}${q.s}`;
  // The usual road is only one of many, and never the second one in a row.
  if (n === 1 && !log.last.length) log.last.unshift(`road:${rk(home)}`, `sky:${m.mood}`);
  const route = want.route !== undefined ? routes[want.route % routes.length] : first ? home : draw('road', routes, rk)[0];
  if (first || want.route !== undefined) used.push(`road:${rk(route)}`);
  const sky = MOOD[m.id] ?? DAY;
  const mood = want.mood ?? (first ? m.mood : draw('sky', sky, String)[0]);
  if (first) used.push(`sky:${mood}`);
  const events = want.events ?? draw('ev', EVENTS[m.kind], String, m.kind === 'endless' || m.kind === 'free' ? 8 : 3);
  const side = m.kind === 'free' ? null : want.side ? SIDES.find((q) => q.id === want.side)! : draw('side', SIDES.filter((q) => !SIDE_NOT[m.kind]?.includes(q.id)), (q) => q.id)[0];
  const jam = m.traffic + m.oncoming > 0 && !first ? draw('cars', CARS, (q) => q.name)[0] : CARS[0];

  const out: Mission = { ...m, from: m, mood };
  if (!first) {
    Object.assign(out, { road: route.road, dir: route.dir, s: route.goal || m.kind === 'trailer' || m.length ? route.s : route.s + r.range(-90, 160) * route.dir });
    if (m.kind === 'reach' && route.goal) out.goal = route.goal;
    if (m.kind === 'reach' && m.id !== 'backup') out.goal = m.goal;
    // A storm with a different start, a different order of shapes, and its own habits.
    const arc = shuffle(m.life.arc);
    const starts = m.kind === 'trailer' ? (['rope', 'trunk', 'drill', 'needle'] as ShapeId[]) : m.kind === 'endless' ? (['cone', 'rope', 'trunk', 'landspout'] as ShapeId[]) : THIN;
    out.shape = r.pick(starts);
    if (arc[0] === out.shape) arc.push(arc.shift()!);
    const nerve = r.range(-1, 1);
    Object.assign(out, { life: { arc, hold: m.life.hold * r.range(0.75, 1.25), twins: clamp(m.life.twins + r.range(-0.2, 0.2), 0, 1) }, gap: m.gap * (1 + nerve * 0.09), lunge: m.lunge * (1 + nerve * 0.16), gap0: m.gap0 * r.range(0.92, 1.12) });
    const s = SKY[mood];
    if (mood !== m.mood) Object.assign(out, { rain: m.kind === 'film' ? 0 : s.rain, hail: s.hail, bolts: mood === 'dust' ? 14 : mood === 'night' ? 3.5 : mood === 'dusk' ? 5 : m.bolts });
    else Object.assign(out, { rain: clamp(m.rain * r.range(0.3, 1.5), 0, 1), hail: clamp(m.hail * r.range(0, 1.6), 0, 0.6) });
    if (m.kind === 'reach' && m.mood === 'night') {
      const q = draw('dark', DARK, (t) => t.name)[0];
      kind = q.name;
      Object.assign(out, q.set);
    }
    for (const k of ['traffic', 'oncoming', 'parked'] as const) out[k] = Math.max(0, m[k] * jam.k * r.range(0.75, 1.25));
  }
  log.last = [...used, ...log.last.filter((q) => !used.includes(q))].slice(0, 60);
  const note = first ? '' : [route.from || m.kind === 'free' ? route.from : '', kind || SKY[mood].name, jam.name].filter(Boolean).slice(0, 3).join(', ');
  return { m: out, n, moods: shuffle(DAY.concat('night')).filter((q) => q !== mood), events: shuffle(events), side, note: note && note[0].toUpperCase() + note.slice(1), cars: jam.cars, newRoad: !first && route !== home };
}
/** The mission exactly as written, with nothing thrown in. For tests that measure one thing. */
export const plain = (m: Mission): Deal => ({ m: { ...m, from: m }, n: 0, moods: ['golden', 'green', 'steel', 'night', 'supercell'], events: [], side: null, note: '', newRoad: false });
