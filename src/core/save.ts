export type Quality = 'low' | 'medium' | 'high' | 'ultra';
export type Help = 'full' | 'some' | 'off';
export type Upgrade = 'gear' | 'engine' | 'tyres' | 'armor' | 'scream';
export interface Save {
  v: 1;
  cash: number;
  best: Record<string, { score: number; medal: number }>;
  up: Record<Upgrade, number>;
  paint: string;
  owned: string[];
  quality: Quality;
  vol: { master: number; sfx: number; music: number; voice: number };
  /** Lets hits and the wind shake the camera. Off unless somebody asks for it: the view is the player's. */
  rattle: boolean;
  /** The outside camera goes round bends with the truck. Without that it keeps the direction it was left in. */
  follow: boolean;
  /** Streak the road past at speed. */
  blur: boolean;
  steerByScreen: boolean;
  /** The mouse turns the camera without a button held. */
  mouse: boolean;
  /** How much the truck helps you stay on the road. */
  help: Help;
  seenHelp: boolean;
  /** Times each mission was started, and what turned up lately, newest first, so the next go is different. */
  runs: Record<string, { n: number; last: string[] }>;
  /** Roads driven so far, as place/road. */
  been: string[];
  /** The place and the kind of storm picked in the menu. Empty: a different one each time. */
  place: string;
  form: string;
}
const KEY = 'back-up-save';
const fresh = (): Save => ({
  v: 1, cash: 0, best: {}, up: { gear: 0, engine: 0, tyres: 0, armor: 0, scream: 0 }, paint: 'gunmetal', owned: ['gunmetal'], quality: 'high',
  vol: { master: 0.9, sfx: 0.85, music: 0.5, voice: 1 }, rattle: false, follow: true, blur: true, steerByScreen: true, mouse: true, help: 'full', seenHelp: false, runs: {}, been: [], place: '', form: '',
});
const num = (v: unknown, a: number, b: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d);

/** Reads the save, dropping anything malformed instead of trusting it. */
export function load(): Save {
  const s = fresh();
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Save> | null;
    if (!raw || typeof raw !== 'object' || raw.v !== 1) return s;
    s.cash = num(raw.cash, 0, 1e9, 0);
    for (const k of Object.keys(s.up) as Upgrade[]) s.up[k] = Math.round(num(raw.up?.[k], 0, 4, 0));
    for (const k of Object.keys(s.vol) as (keyof Save['vol'])[]) s.vol[k] = num(raw.vol?.[k], 0, 1, s.vol[k]);
    if (raw.best && typeof raw.best === 'object')
      for (const [k, b] of Object.entries(raw.best)) s.best[k] = { score: num(b?.score, 0, 1e9, 0), medal: Math.round(num(b?.medal, 0, 3, 0)) };
    if (Array.isArray(raw.owned)) s.owned = [...new Set(['gunmetal', ...raw.owned.filter((o) => typeof o === 'string')])];
    if (typeof raw.paint === 'string' && s.owned.includes(raw.paint)) s.paint = raw.paint;
    if (['low', 'medium', 'high', 'ultra'].includes(raw.quality as string)) s.quality = raw.quality as Quality;
    s.rattle = raw.rattle === true;
    s.follow = raw.follow !== false;
    s.blur = raw.blur !== false;
    if (['full', 'some', 'off'].includes(raw.help as string)) s.help = raw.help as Help;
    s.steerByScreen = raw.steerByScreen !== false;
    s.mouse = raw.mouse !== false;
    s.seenHelp = raw.seenHelp === true;
    if (Array.isArray(raw.been)) s.been = [...new Set(raw.been.filter((q) => typeof q === 'string' && /^[a-z]{2,12}\/[a-z0-9]{2,12}$/.test(q)))].slice(0, 200);
    for (const k of ['place', 'form'] as const) if (typeof raw[k] === 'string' && /^[a-z]{2,12}$/.test(raw[k])) s[k] = raw[k];
    if (raw.runs && typeof raw.runs === 'object')
      for (const [k, q] of Object.entries(raw.runs)) s.runs[k] = { n: Math.round(num(q?.n, 0, 1e6, 0)), last: Array.isArray(q?.last) ? q.last.filter((t) => typeof t === 'string').slice(0, 60) : [] };
  } catch {
    // Private browsing or a corrupt save: play with a fresh one.
  }
  return s;
}
export function store(s: Save) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Storage unavailable; progress lasts for this visit only.
  }
}
/** True until something has been saved in this browser. */
export function firstVisit() {
  try {
    return localStorage.getItem(KEY) === null;
  } catch {
    return true;
  }
}
