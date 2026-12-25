import type { Life, ShapeId } from '../storm/tornado';
import type { MoodId } from '../storm/moods';
import type { FormId } from '../storm/forms';
import type { PlaceId } from '../world/places';

export type Kind = 'reach' | 'film' | 'cows' | 'trailer' | 'probes' | 'convoy' | 'finale' | 'endless' | 'free';
export interface Mission {
  id: string;
  exit: string;
  title: string;
  blurb: string;
  goal: string;
  kind: Kind;
  mood: MoodId;
  /** Where it is set and what kind of storm it is the first time. */
  place: PlaceId;
  form: FormId;
  road: string;
  /** Starting arc length and travel direction along the road. */
  s: number;
  dir: 1 | -1;
  length: number;
  shape: ShapeId;
  /** How the storm changes while you play. */
  life: Life;
  gap0: number;
  gap: number;
  min: number;
  max: number;
  lunge: number;
  traffic: number;
  oncoming: number;
  parked: number;
  rain: number;
  hail: number;
  bolts: number;
  silver: number;
  gold: number;
  intro: string[];
  reverseOnly: boolean;
  /** The mission as written, when this one is a dealt variation of it. */
  from?: Mission;
}

const base = { gap: 105, min: 7.5, max: 25, lunge: 21, traffic: 3, oncoming: 2, parked: 2, rain: 0.3, hail: 0, bolts: 9, reverseOnly: true, life: { arc: ['cone', 'dusty', 'stovepipe', 'multi', 'trunk', 'landspout', 'bowl', 'drill', 'needle'], hold: 15, twins: 0.3 } } as const satisfies Partial<Mission>;

export const MISSIONS: Mission[] = [
  {
    ...base, id: 'backup', place: 'mulch', form: 'classic', exit: '1', title: 'Back up!', kind: 'reach', mood: 'supercell', road: 'hwy9', s: 1510, dir: 1, length: 2150, shape: 'aloft', life: { arc: ['cone', 'dusty', 'stovepipe', 'multi', 'trunk', 'bowl', 'drill'], hold: 14, twins: 0.35 }, gap0: 190, max: 23, gap: 120, traffic: 2, oncoming: 1,
    blurb: 'Reverse is the only good gear left and there is a tornado on the hood. Back up through Mulch to the gas station.', goal: 'Back up to the gas station', silver: 11000, gold: 17000, intro: ['backup', 'm1_weed', 'm1_dana'],
  },
  {
    ...base, id: 'shot', place: 'flint', form: 'mothership', exit: '2', title: 'Get the shot', kind: 'film', mood: 'golden', road: 'loop', s: 900, dir: 1, length: 0, shape: 'stovepipe', life: { arc: ['trunk', 'cone', 'multi', 'landspout', 'drill', 'dusty', 'bowl', 'needle', 'rope'], hold: 15, twins: 0.4 }, gap0: 230, gap: 95, max: 24, bolts: 0, rain: 0, traffic: 2, oncoming: 1,
    blurb: 'Four people are watching the stream. Keep the nose on the tornado. The closer it is, the faster they come.', goal: 'Reach 1 million viewers', silver: 9000, gold: 15000, intro: ['m2_dana', 'm2_weed'],
  },
  {
    ...base, id: 'cows', place: 'sandhills', form: 'classic', exit: '3', title: 'Cow-lateral damage', kind: 'cows', mood: 'green', road: 'cr140', s: 900, dir: 1, length: 0, shape: 'cone', life: { arc: ['bowl', 'stovepipe', 'multi', 'needle', 'dusty', 'trunk', 'cone'], hold: 15, twins: 0.3 }, gap0: 220, gap: 125, max: 21, hail: 0.25, rain: 0.35, traffic: 1, oncoming: 0, parked: 0,
    blurb: "Earl's herd is airborne. There is a mattress on the roof. Get under the shadow before the cow does.", goal: 'Catch 5 cows on the roof', silver: 18000, gold: 25000, intro: ['m3_earl', 'm3_weed'],
  },
  {
    ...base, id: 'trailer', place: 'caprock', form: 'lp', exit: '4', title: 'Trailer trouble', kind: 'trailer', mood: 'supercell', road: 'stump', s: 120, dir: 1, length: 1700, shape: 'rope', life: { arc: ['trunk', 'drill', 'needle', 'landspout', 'aloft', 'rope'], hold: 19, twins: 0.35 }, gap0: 190, gap: 90, min: 4, max: 17.5, lunge: 24, traffic: 0, oncoming: 0, parked: 0,
    blurb: "Back Dana's radar trailer down a dirt road and keep it in one piece. Lift off for the bends. The storm will not.", goal: 'Deliver the radar in one piece', silver: 11000, gold: 15000, intro: ['m4_dana', 'm4_weed'],
  },
  {
    ...base, id: 'probes', place: 'panhandle', form: 'plates', exit: '5', title: 'Five probes', kind: 'probes', mood: 'steel', road: 'loop', s: 5200, dir: 1, length: 0, shape: 'drill', life: { arc: ['cone', 'stovepipe', 'dusty', 'bowl', 'multi', 'trunk', 'landspout'], hold: 16, twins: 0.3 }, gap0: 260, gap: 115, max: 23, rain: 0.4,
    blurb: 'Drop a probe on the road, back away, and let the core run it over. Do it five times.', goal: 'Get 5 probes hit by the core', silver: 10000, gold: 15000, intro: ['m5_dana', 'm5_weed'],
  },
  {
    ...base, id: 'convoy', place: 'corn', form: 'bell', exit: '6', title: 'Chaser convergence', kind: 'convoy', mood: 'steel', road: 'loop', s: 8300, dir: -1, length: 2200, shape: 'multi', life: { arc: ['bowl', 'stovepipe', 'wedge', 'landspout', 'trunk', 'dusty', 'cone', 'multi'], hold: 15, twins: 0.3 }, gap0: 260, gap: 120, max: 21, traffic: 5, oncoming: 4, parked: 7, rain: 0.25,
    blurb: 'Every storm chaser in the state is on this road and none of them are backing up. Thread it.', goal: 'Back through the convoy', silver: 11000, gold: 18000, intro: ['m6_dana', 'm6_weed'],
  },
  {
    ...base, id: 'night', place: 'pines', form: 'hp', exit: '7', title: "Can't see it", kind: 'reach', mood: 'night', road: 'cr140', s: 5300, dir: -1, length: 2500, shape: 'stovepipe', life: { arc: ['wedge', 'trunk', 'multi', 'bowl', 'stovepipe'], hold: 16, twins: 0.35 }, gap0: 220, gap: 100, max: 22, traffic: 2, oncoming: 1, parked: 0, rain: 1, hail: 0.1, bolts: 3.2,
    blurb: 'Rain-wrapped, after dark. You only see it when the lightning lets you.', goal: 'Back up to the edge of the storm', silver: 15000, gold: 23000, intro: ['m7_dana', 'm7_weed'],
  },
  {
    ...base, id: 'finale', place: 'mulch', form: 'hp', exit: '8', title: 'The Denominator', kind: 'finale', mood: 'green', road: 'hwy9', s: 1180, dir: 1, length: 2380, shape: 'wedge', life: { arc: ['multi', 'wedge', 'bowl', 'wedge'], hold: 16, twins: 0.35 }, gap0: 330, gap: 180, max: 22.5, lunge: 14.5, hail: 0.4, rain: 0.5, bolts: 4,
    blurb: 'A mile-wide wedge is headed for town. Back through it, drop the spikes, and let it go over you.', goal: 'Back through Mulch, then drop anchor', silver: 15000, gold: 22000, intro: ['m8_dana', 'm8_weed'],
  },
];
export const ENDLESS: Mission = {
  ...base, id: 'endless', place: 'badlands', form: 'classic', exit: '44', title: 'Never stop backing up', kind: 'endless', mood: 'supercell', road: 'loop', s: 2600, dir: 1, length: 0, shape: 'cone', gap0: 210, gap: 125, max: 20, traffic: 4, oncoming: 3, parked: 3,
  blurb: 'The loop has no end and the storm keeps getting faster. How far can you back up?', goal: 'Back up as far as you can', silver: 12000, gold: 30000, intro: ['backup'],
};
export const FREE: Mission = {
  ...base, id: 'free', place: 'panhandle', form: 'mothership', exit: '0', title: 'Open chase', kind: 'free', mood: 'supercell', road: 'hwy9', s: 3650, dir: 1, length: 0, shape: 'cone', gap0: 900, gap: 0, max: 0, lunge: 0, traffic: 7, oncoming: 5, parked: 2,
  blurb: 'A whole county to yourself, and a gearbox that goes forward properly. Find storms, film them, back away.', goal: 'Film storms for sponsor money', silver: 1e9, gold: 1e9, intro: ['free_dana'], reverseOnly: false,
};
export const ALL = [...MISSIONS, ENDLESS, FREE];

const CHAT: Record<string, string[]> = {
  idle: ['first', 'is he ok', 'audio is fine, he just talks like that', 'mods can we get a decibel counter', 'who is driving', 'driver never speaks. legend', 'hi from Tulsa', 'my dog left the room', 'he does this in the drive-through too', 'love the air freshener', 'is that Earl\'s field', 'does the truck even have a drive gear', 'watching this at work, muted, still loud', 'turn him down', 'turn him UP', 'why is there a couch cushion on the dash', 'my roof is in that', 'somebody check on the driver', 'he said it was a rental', 'what mile marker', 'can he hear us', 'chat is this legal', 'my cat is backing up', 'who gave him a radar', 'that is a lot of antennas', 'is he wearing two headsets', 'we had one of these in 99', 'love from Mulch'],
  close: ['BACK UP', 'BACK UP BACK UP BACK UP', 'why is it bigger', 'GO', 'sir that is a tornado', 'ears popped through my phone', 'nope nope nope', 'my mom says back up', 'IT IS RIGHT THERE', 'not like this', 'BACK UPPPPPP'],
  mail: ['that was a mailbox', 'mailbox speedrun', 'he owes somebody a mailbox', 'return to sender'],
  hit: ['insurance speedrun', 'F bumper', 'load bearing!!', 'driver hit something again', 'clip that', 'add it to the tab'],
  near: ['HOW', 'clean', 'driver is built different', 'threaded it', 'clip it clip it', 'zero stars, would ride again'],
  cow: ['COW', 'moo', 'she looked at the camera', 'give her a headset', 'cow has better hair than weed', 'Earl is typing'],
  far: ['boring now, get closer', 'he\'s gonna say get closer', 'too safe, unsubscribing', 'is that it, that little thing'],
  hidden: ['can\'t see it', 'where is it', 'is this a rain channel now', 'point it at the tornado'],
  forward: ['WRONG WAY', 'sir. sir.', 'is he going TOWARDS it', 'bold'],
  win: ['GG', 'he lived', 'put it in drive!!', 'best backing up of 2026', 'driver employee of the month'],
  lose: ['o7', 'worth it', 'Gary Hail is calling', 'that\'s coming out of the deposit', 'is the camera still rolling'],
};
const NAMES = ['hailstorm_hank', 'mulchmom', 'dewpoint_dave', 'cape5000', 'OK_Linda', 'roof_guy_rick', 'capslock', 'isobarbie', 'tater', 'wx_nerd', 'gustfront', 'earl_beef', 'sirenhead42', 'mesoMike', 'bucket_truck', 'inflow_jo'];
const seen: string[] = [];
/** Something from a list that has not been on screen lately. */
function fresh(l: string[]) {
  const f = l.filter((t) => !seen.includes(t));
  const t = (f.length ? f : l)[Math.floor(Math.random() * (f.length || l.length))];
  seen.unshift(t);
  seen.length = Math.min(seen.length, 26);
  return t;
}
export function chatLine(topic: string) {
  return { name: fresh(NAMES), text: fresh(CHAT[topic] ?? CHAT.idle), hot: topic === 'close' };
}
