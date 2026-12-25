export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const sat = (v: number) => clamp(v, 0, 1);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number) => {
  const t = sat((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Frame-rate independent approach. */
export const damp = (a: number, b: number, rate: number, dt: number) => lerp(a, b, 1 - Math.exp(-rate * dt));
/** One step of something held by a spring, worked out exactly so no step is too long: `s` is where it is and how fast it goes, `w` its rate in radians a second, `ease` how soon it settles, 0..1. */
export function spring(s: { x: number; v: number }, to: number, w: number, ease: number, dt: number) {
  const c = ease * w, d = w * Math.sqrt(1 - ease * ease), e = Math.exp(-c * dt), cs = e * Math.cos(d * dt), sn = (e * Math.sin(d * dt)) / d, x = s.x - to, v = s.v;
  s.x = to + x * (cs + c * sn) + v * sn;
  s.v = v * (cs - c * sn) - w * w * sn * x;
}
/** Length of a 2-D or 3-D vector. Math.hypot guards against overflow nobody here can reach, takes ten times as long and makes garbage. */
export const hypot = (x: number, y: number, z = 0) => Math.sqrt(x * x + y * y + z * z);
export const TAU = Math.PI * 2;
export const wrapAngle = (a: number) => {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
};

/** Small deterministic PRNG so the map is the same every time. */
export class Rng {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0;
  }
  next() {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number) {
    return a + (b - a) * this.next();
  }
  int(a: number, b: number) {
    return Math.floor(this.range(a, b + 1));
  }
  chance(p: number) {
    return this.next() < p;
  }
  pick<T>(a: readonly T[]): T {
    return a[Math.floor(this.next() * a.length)];
  }
}

export const hash2 = (x: number, y: number) => {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Value noise in [0,1] with optional tiling period. */
export function noise2(x: number, y: number, period = 0) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let fx = x - xi;
  let fy = y - yi;
  fx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  fy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const w = (v: number) => (period ? ((v % period) + period) % period : v);
  const a = hash2(w(xi), w(yi));
  const b = hash2(w(xi + 1), w(yi));
  const c = hash2(w(xi), w(yi + 1));
  const d = hash2(w(xi + 1), w(yi + 1));
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
}
export function fbm2(x: number, y: number, oct: number, period = 0) {
  let s = 0;
  let a = 0.5;
  let n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * noise2(x, y, period);
    n += a;
    x *= 2;
    y *= 2;
    if (period) period *= 2;
    a *= 0.5;
  }
  return s / n;
}

/** Uniform grid of items for fast radius queries. */
export class SpatialHash<T> {
  private m = new Map<number, T[]>();
  constructor(readonly cell: number) {}
  private k(ix: number, iz: number) {
    return (ix + 4096) * 8192 + (iz + 4096);
  }
  add(x: number, z: number, v: T, radius = 0) {
    const c = this.cell;
    for (let ix = Math.floor((x - radius) / c); ix <= Math.floor((x + radius) / c); ix++)
      for (let iz = Math.floor((z - radius) / c); iz <= Math.floor((z + radius) / c); iz++) {
        const k = this.k(ix, iz);
        const a = this.m.get(k);
        if (a) a.push(v);
        else this.m.set(k, [v]);
      }
  }
  /** Visits items in every cell the circle touches. Items added with a radius can repeat. */
  query(x: number, z: number, r: number, f: (v: T) => void) {
    const c = this.cell;
    for (let ix = Math.floor((x - r) / c); ix <= Math.floor((x + r) / c); ix++)
      for (let iz = Math.floor((z - r) / c); iz <= Math.floor((z + r) / c); iz++) {
        const a = this.m.get(this.k(ix, iz));
        if (a) for (let i = 0; i < a.length; i++) f(a[i]);
      }
  }
}
