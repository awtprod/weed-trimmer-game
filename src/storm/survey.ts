import { clamp } from '../core/math';

// What tornado winds did to 959 parked vehicles (Paulikas and others 2016) and to models in a wind tunnel (Schmidlin and others 2002).
// See docs/physics.md. Each row is a wind speed ten metres up, m/s, and the share of cars it is enough to shift or roll. Set so that storms driven
// over parked cars leave the survey's shares behind (tools/wind.mjs): a car swings end on as it slides, so the raw survey numbers would roll too few.
const SHIFTED = [[23, 0], [29, 0.12], [38, 0.34], [47, 0.54], [55, 0.76], [68, 0.84], [80, 1]];
const ROLLED = [[40, 0], [45, 0.03], [64, 0.05], [66, 0.17], [73, 0.19], [81, 0.4], [150, 1]];
const at = (t: number[][], share: number) => {
  let i = 1;
  while (i < t.length - 1 && t[i][1] < share) i++;
  const [a, b] = [t[i - 1], t[i]];
  return a[0] + (b[0] - a[0]) * clamp((share - a[1]) / (b[1] - a[1]), 0, 1);
};

/** The wind that shifts one particular car, and the wind that rolls it. No two parked side by side fare the same. */
export function luck(mass: number, a = Math.random(), b = Math.random()) {
  // Heavier ones hold on longer: the wind tunnel's minivan needed 14% more than its sedan.
  const k = clamp((mass / 1633) ** 0.53, 0.92, 1.5), slide = at(SHIFTED, a) * k;
  return { slide, roll: Math.max(slide + 2, at(ROLLED, b) * k) };
}

/** How much harder a car is to upset at this angle to the wind than on average. Weakest at a quarter-on 45 degrees, stronger side on, strongest end on. */
export function stance(yaw: number) {
  const c = Math.abs(Math.cos(yaw));
  return (1 + 0.2 * Math.abs(Math.cos(2 * yaw)) + 0.2 * clamp((c - 0.87) / 0.13, 0, 1)) / 1.15;
}

/** Pressure drop at the middle of a tornado, hPa, for a peak wind in m/s: Lee and Wurman (2005), equation A4 with our own fall-off of 0.67. */
export const dip = (v: number) => (1.1 * v * v * (0.5 + 1 / 1.34)) / 100;
