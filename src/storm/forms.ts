/**
 * The kinds of parent storm. Chasers sort them by how much rain comes down near the updraft (low, classic or high precipitation) and by the shape
 * of the updraft's foot: ragged and flat, or smooth and stacked in plates where moist air is lifted in layers through strong turning winds.
 */
export interface Form {
  name: string;
  /** 0 a ragged flat base, 1 smooth: a stack of broad round plates with a ridged tower on them. */
  smooth: number;
  /** The plates: how many, radius of the lowest and of the widest one, how far up that is, and how far off centre they sit, metres. */
  plates: number; r: number; out: number; up: number; odd: number;
  /** The tower on them: radius at its waist and how far up that is, over what share of that it sweeps in from the plates, and height and depth of its ridges. */
  waist: number; tall: number; skirt: number; thread: number; lip: number;
  /** 0 separate rings, 1 one long screw thread. */
  twist: number;
  /** The clear slot cut by the rear-flank downdraft, 0..1. */
  cut: number;
  /** Cloud over the rain, 0..1. Share of the sky's usual rain, and the least there is. */
  deck: number; rain: number; wet: number;
  /** Rain swinging round the back of the tornado, 0..1, and hail in the core, 0..1. */
  hook: number; hail: number;
  /** The long arm of cloud that feeds it, 0..1. The row of smaller towers behind it, 0..1. */
  arm: number; flank: number;
  /** Base height and width against a usual one, and how far the anvil reaches. */
  base: number; wide: number; anvil: number;
  /** Seven plates, four numbers each: height over the lowest one, radius, and how far their middle is off to the side. Radius 0: not there. */
  stack: number[];
}
type Kind = Omit<Form, 'stack'>;
const KINDS = {
  classic: { name: 'Classic supercell', smooth: 0, plates: 4, r: 420, out: 900, up: 200, odd: 60, waist: 760, tall: 800, skirt: 0.26, thread: 150, lip: 30, twist: 0, cut: 1, deck: 1, rain: 1, wet: 0.35, hook: 0.45, hail: 0.35, arm: 0.55, flank: 0.8, base: 0, wide: 1, anvil: 1 },
  lp: { name: 'Low-precip corkscrew', smooth: 1, plates: 2, r: 255, out: 355, up: 70, odd: 34, waist: 290, tall: 640, skirt: 0.3, thread: 190, lip: 46, twist: 1, cut: 0.2, deck: 0, rain: 0.06, wet: 0, hook: 0, hail: 0.1, arm: 0.25, flank: 1, base: -20, wide: 0.7, anvil: 0.62 },
  hp: { name: 'High-precip monster', smooth: 0, plates: 4, r: 500, out: 1000, up: 200, odd: 60, waist: 860, tall: 800, skirt: 0.26, thread: 150, lip: 30, twist: 0, cut: 0.45, deck: 1, rain: 1.5, wet: 0.95, hook: 1, hail: 1, arm: 1, flank: 0, base: -45, wide: 1.25, anvil: 1.15 },
  mothership: { name: 'Mothership', smooth: 1, plates: 5, r: 610, out: 1080, up: 170, odd: 140, waist: 930, tall: 640, skirt: 0.22, thread: 150, lip: 42, twist: 0, cut: 0.75, deck: 0.75, rain: 0.6, wet: 0.2, hook: 0.2, hail: 0.3, arm: 0.35, flank: 0.4, base: -75, wide: 1, anvil: 0.85 },
  plates: { name: 'Stack of plates', smooth: 1, plates: 7, r: 500, out: 910, up: 245, odd: 120, waist: 775, tall: 700, skirt: 0.26, thread: 120, lip: 38, twist: 0, cut: 0.6, deck: 0.6, rain: 0.4, wet: 0.1, hook: 0.1, hail: 0.3, arm: 0.3, flank: 0.7, base: -60, wide: 0.9, anvil: 0.75 },
  bell: { name: 'Bell-shaped updraft', smooth: 1, plates: 2, r: 370, out: 650, up: 90, odd: 40, waist: 385, tall: 760, skirt: 0.6, thread: 300, lip: 52, twist: 1, cut: 0.8, deck: 0.4, rain: 0.35, wet: 0.05, hook: 0.1, hail: 0.2, arm: 0.6, flank: 1, base: -40, wide: 0.85, anvil: 0.75 },
} satisfies Record<string, Kind>;
export type FormId = keyof typeof KINDS;
export const FORM_KEYS = Object.keys(KINDS.classic).filter((k) => k !== 'name') as Exclude<keyof Kind, 'name'>[];

/** Lays the plates: each a little wider than the last, but no two steps alike, and none quite in the middle. */
function stack(f: Kind, r: () => number) {
  const n = Math.round(f.plates), l: number[] = [], up: number[] = [0], out: number[] = [0];
  for (let i = 1; i < n; i++) { up.push(up[i - 1] + 0.45 + r() * 1.1); out.push(out[i - 1] + 0.35 + r() * 1.3); }
  for (let i = 0; i < 7; i++) {
    // One that is not there lies hidden in the highest, so that it can grow out of it.
    const k = Math.min(i, n - 1), t = k ? up[k] / up[n - 1] : 0, w = k ? out[k] / out[n - 1] : 0, a = r() * 6.2832, d = i ? f.odd * (0.35 + 0.65 * r()) : 0;
    l.push(f.up * t, f.r + (f.out - f.r) * w - (i >= n ? 30 : 0), i < n ? Math.cos(a) * d : 0, i < n ? Math.sin(a) * d : 0);
  }
  return l;
}
let seed = 11;
export const FORMS = Object.fromEntries(Object.entries(KINDS).map(([id, k]) => [id, { ...k, stack: stack(k, () => (seed = (seed * 16807) % 2147483647) / 2147483647) }])) as Record<FormId, Form>;

/** One particular storm of a kind: no two have quite the same build. */
export function build(id: FormId, r: () => number = Math.random): Form {
  const f: Form = { ...FORMS[id] }, v = (k: number) => 1 + (r() - 0.5) * 2 * k;
  f.r *= v(0.12);
  f.out *= v(0.1);
  f.up *= v(0.2);
  f.waist *= v(0.1);
  f.thread *= v(0.2);
  f.lip *= v(0.15);
  f.cut = Math.min(1, f.cut * v(0.2));
  f.arm = Math.min(1, f.arm * v(0.4));
  f.base += (r() - 0.5) * 30;
  if (f.plates > 3) f.plates += Math.floor(r() * 3) - 1;
  f.plates = Math.min(7, f.plates);
  f.stack = stack(f, r);
  return f;
}
