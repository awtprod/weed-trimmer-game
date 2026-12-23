/**
 * The kinds of parent storm. Chasers sort them by how much rain comes down near the updraft (low, classic or high precipitation) and by the shape
 * of the updraft's foot: ragged and flat, or smooth and stacked in plates where moist air is lifted in layers through strong turning winds.
 */
export interface Form {
  name: string;
  /** 0 a ragged flat base, 1 a smooth tower of stacked discs. */
  smooth: number;
  /** Radius of the tower's foot, how much wider it is 600 m up, and how it gets there: below one it spreads at once like a saucer, above one late like a bell. */
  r: number; flare: number; curve: number;
  /** Height of one plate and how far its lip sticks out, metres. */
  plate: number; lip: number;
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
}
export const FORMS = {
  classic: { name: 'Classic supercell', smooth: 0, r: 400, flare: 400, curve: 1, plate: 150, lip: 40, twist: 0, cut: 1, deck: 1, rain: 1, wet: 0.35, hook: 0.45, hail: 0.35, arm: 0.55, flank: 0.8, base: 0, wide: 1, anvil: 1 },
  lp: { name: 'Low-precip corkscrew', smooth: 1, r: 165, flare: 300, curve: 0.8, plate: 92, lip: 52, twist: 1, cut: 0.12, deck: 0, rain: 0.06, wet: 0, hook: 0, hail: 0.1, arm: 0.25, flank: 1, base: -20, wide: 0.7, anvil: 0.62 },
  hp: { name: 'High-precip monster', smooth: 0, r: 500, flare: 400, curve: 1, plate: 150, lip: 40, twist: 0, cut: 0.3, deck: 1, rain: 1.5, wet: 0.95, hook: 1, hail: 1, arm: 1, flank: 0, base: -45, wide: 1.25, anvil: 1.15 },
  mothership: { name: 'Mothership', smooth: 1, r: 230, flare: 900, curve: 0.6, plate: 52, lip: 34, twist: 0, cut: 0.6, deck: 0.35, rain: 0.6, wet: 0.2, hook: 0.2, hail: 0.3, arm: 0.35, flank: 0.4, base: -75, wide: 1, anvil: 0.85 },
  plates: { name: 'Stack of plates', smooth: 1, r: 195, flare: 760, curve: 0.72, plate: 44, lip: 26, twist: 0, cut: 0.45, deck: 0.2, rain: 0.4, wet: 0.1, hook: 0.1, hail: 0.3, arm: 0.3, flank: 0.7, base: -60, wide: 0.9, anvil: 0.75 },
  bell: { name: 'Bell-shaped updraft', smooth: 0.9, r: 190, flare: 700, curve: 1.5, plate: 150, lip: 16, twist: 1, cut: 0.7, deck: 0.25, rain: 0.35, wet: 0.05, hook: 0.1, hail: 0.2, arm: 0.6, flank: 1, base: -40, wide: 0.85, anvil: 0.75 },
} satisfies Record<string, Form>;
export type FormId = keyof typeof FORMS;
export const FORM_KEYS = Object.keys(FORMS.classic).filter((k) => k !== 'name') as Exclude<keyof Form, 'name'>[];

/** One particular storm of a kind: no two have quite the same build. */
export function build(id: FormId, r: () => number = Math.random): Form {
  const f: Form = { ...FORMS[id] }, v = (k: number) => 1 + (r() - 0.5) * 2 * k;
  f.r *= v(0.12);
  f.flare *= v(0.18);
  f.plate *= v(0.2);
  f.lip *= v(0.15);
  f.cut = Math.min(1, f.cut * v(0.2));
  f.arm = Math.min(1, f.arm * v(0.4));
  f.base += (r() - 0.5) * 30;
  return f;
}
