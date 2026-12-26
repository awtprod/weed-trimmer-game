import { clamp, hypot } from '../core/math';
import { U } from './shared';

/**
 * The one account of the storm that everything goes by: what falls where, how the air moves over the ground, where lightning comes down and what the radar shows. It is scripted, not
 * worked out. What matters is that the sky, the road, the radar, the sound and the truck are all told the same thing. Metres, metres a second, directions of the world.
 *
 * There are two sorts of rain. The core stands beside the storm, as rainCore() in atmos.glsl.ts draws it. Bands come out of the core, pass over the road and are gone, and band() there
 * draws them. What the truck gets is whatever falls on the spot where it is, so rain that is about to start can be seen coming, in the sky and on the radar.
 */
export interface Band { x: number; z: number; /** How far it reaches. */ r: number; rain: number; hail: number }

/**
 * inflow: the usual side, clear, with the wind blowing toward the storm. rain, hail: under a band. slot: the clear air that comes round behind the storm, with sun and gusts.
 * wrap: rain has closed round the tornado.
 */
export type Zone = 'inflow' | 'rain' | 'hail' | 'slot' | 'wrap';

const none = (): Band => ({ x: 0, z: 0, r: 0, rain: 0, hail: 0 });
export const storm = {
  /** The band that is over the truck or on its way there, and the one before it. */
  bands: [none(), none()],
  zone: 'inflow' as Zone,
};

const smooth = (a: number, b: number, v: number) => { const q = clamp((v - a) / (b - a), 0, 1); return q * q * (3 - 2 * q); };

/** The rain beside the storm: its middle, the way it lies from the storm (ex, ez), and how far it reaches that way (a) and across (b). As coreAt() in atmos.glsl.ts has it. */
export interface Core { x: number; z: number; ex: number; ez: number; a: number; b: number }
const C: Core = { x: 0, z: 0, ex: 1, ez: 0, a: 900, b: 1300 };
export function core() {
  const d = U.uRainDir.value, n = d.length() || 1, m = Math.min(1, U.uRain.value * 1.4), P = U.uTPos.value, T = U.uTTop.value;
  C.ex = d.x / n;
  C.ez = d.y / n;
  C.a = 900 + 900 * m;
  C.b = 1300 + 1000 * m;
  const out = U.uCell.value.x * 1.2 + 90 - 210 * U.uBands.value.y + C.a;
  C.x = P.x + T.x + C.ex * out + C.ez * 820;
  C.z = P.z + T.y + C.ez * out - C.ex * 820;
  return C;
}
/** How far inside it a spot is, below zero outside. */
export const inCore = (x: number, z: number, c = core()) => (1 - hypot(((x - c.x) * c.ex + (z - c.z) * c.ez) / c.a, ((x - c.x) * c.ez - (z - c.z) * c.ex) / c.b)) * c.a;
/** How much of a band is over a spot, 0..1. */
export const under = (b: Band, x: number, z: number) => (b.r > 1 ? smooth(b.r, b.r * 0.72, hypot(x - b.x, z - b.z)) : 0);
/** How hard it rains at a spot, 0..1. */
export function rainAt(x: number, z: number) {
  let k = smooth(0, 260, inCore(x, z)) * Math.min(1, U.uRain.value * 1.3);
  for (const b of storm.bands) k = Math.max(k, b.rain * under(b, x, z));
  return k;
}

/** Somewhere lightning would come down: in the core, mostly near the edge that faces the storm, and now and then out from under the cloud. */
export function strikeAt(out: { x: number; z: number }) {
  const c = core(), R = Math.random;
  if (R() < 0.72) {
    const u = -0.92 + 0.9 * R() ** 1.3, v = (R() - 0.65) * 1.5 * Math.sqrt(Math.max(0, 1 - u * u));
    out.x = c.x + c.ex * u * c.a + c.ez * v * c.b;
    out.z = c.z + c.ez * u * c.a - c.ex * v * c.b;
  } else {
    const a = R() * 6.283, d = U.uCell.value.z * (0.35 + 0.8 * R());
    out.x = U.uTPos.value.x + U.uTTop.value.x + Math.cos(a) * d;
    out.z = U.uTPos.value.z + U.uTTop.value.y + Math.sin(a) * d;
  }
  return out;
}

// Ragged edges for the radar picture: two sizes of blotch from one little table that repeats.
const NT = 32, TAB = Float32Array.from({ length: NT * NT }, (_, i) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); });
const blotch = (x: number, z: number) => {
  const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j, a = (i & (NT - 1)) + (j & (NT - 1)) * NT, b = ((i + 1) & (NT - 1)) + (j & (NT - 1)) * NT, c = (i & (NT - 1)) + ((j + 1) & (NT - 1)) * NT, d = ((i + 1) & (NT - 1)) + ((j + 1) & (NT - 1)) * NT;
  return (TAB[a] * (1 - u) + TAB[b] * u) * (1 - v) + (TAB[c] * (1 - u) + TAB[d] * u) * v;
};

/** What a radar gets back from a spot, 0 nothing to 1 big hail: the core with its hail next to the updraft, the hook of rain round the tornado, what the tornado itself has in the air, and the bands. */
export function echoAt(x: number, z: number, c: Core, fun: number, sharp = 1) {
  const R = U.uTR.value, B = U.uBands.value, P = U.uTPos.value, T = U.uTTop.value, wet = Math.min(1, U.uRain.value * 1.6), n = blotch(x * 0.0051 + 9, z * 0.0051) - 0.5, m = blotch(x * 0.017, z * 0.017 + 5) - 0.5;
  // The core. A storm with little rain has a small one, though its hail is as big as any.
  const deep = inCore(x, z, c) + n * 420 + m * 160 - 420 * (1 - wet);
  let k = smooth(-60, 260, deep) * (0.36 + 0.14 * wet) + smooth(200, 700, deep) * 0.16 * wet;
  k += (n * 0.34 + m * 0.24) * smooth(80, 420, deep);
  if (deep > -100) { const hx = c.x - c.ex * (c.a - 520), hz = c.z - c.ez * (c.a - 520); k += (0.24 + 0.24 * B.z) * smooth(640, 120, hypot(x - hx, z - hz) + n * 420) * smooth(-60, 160, deep); }
  const dx = x - P.x - T.x, dz = z - P.z - T.y, r = hypot(dx, dz) + 1;
  // The hook: out of the core and round behind the tornado, thinner the further round.
  if (r < 1100) {
    const r1 = U.uCell.value.x * 1.35, e = (dx * c.ex + dz * c.ez) / r, s = Math.sin(-1.35), q = Math.cos(1.35), h = (dx * (q * c.ex - s * c.ez) + dz * (s * c.ex + q * c.ez)) / r, w = Math.max(smooth(-0.1, 0.8, e), (0.35 + 0.65 * B.y) * smooth(-0.2, 0.75, h));
    k = Math.max(k, (0.34 + 0.34 * Math.min(1, B.y * 1.4)) * wet ** 0.5 * w * Math.exp(-(((r - r1 * (1 + 0.5 * n)) / (r1 * 0.34)) ** 2)) + m * 0.1 * w);
  }
  // What it has picked up shows as a tight ball right at the tornado.
  if (fun > 0.6) { const d = hypot(x - P.x, z - P.z) / Math.max(70 * sharp, U.uTShape.value.z * 1.1); if (d < 2.4) k = Math.max(k, 0.95 * R.w * (fun - 0.6) * 2.5 * Math.exp(-d * d * 1.2)); }
  for (const b of storm.bands) if (b.r > 1) { const d = hypot(x - b.x, z - b.z) / b.r + n * 0.5; if (d < 1.2) k = Math.max(k, Math.max(b.rain * 0.5, b.hail * 0.86) * smooth(1.08, 0.62, d) + m * 0.14 * smooth(1.1, 0.8, d)); }
  return k;
}

/** Reflectivity as the weather service paints it: greens, yellow, orange, red, and magenta where the hail is. */
const PAINT = [[0.1, 11, 88, 40], [0.2, 20, 128, 52], [0.31, 44, 168, 60], [0.42, 228, 210, 31], [0.52, 236, 164, 30], [0.62, 239, 118, 27], [0.72, 222, 48, 30], [0.84, 168, 22, 34], [0.93, 214, 62, 208]];

/** A radar picture of `half` metres each way round the truck, `n` squares across. It is painted a few rows at a time, like a dish going round, and shown when it is all there. */
export class Echo {
  readonly cv = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  private readonly img: ImageData;
  private row = -1;
  private bx = 0;
  private bz = 0;
  /** The spot its middle shows. */
  x = 0;
  z = 0;
  private readonly cell: number;
  constructor(readonly half: number, private readonly n: number) {
    this.cv.width = this.cv.height = n;
    this.g = this.cv.getContext('2d')!;
    this.img = this.g.createImageData(n, n);
    this.cell = (2 * half) / n;
  }
  /** Paints the next `rows` rows. `fun` is how far the funnel is down. */
  update(x: number, z: number, fun: number, rows: number) {
    const n = this.n, a = this.cell, D = this.img.data, c = core();
    if (this.row < 0 || hypot(x - this.bx, z - this.bz) > this.half * 0.5) { this.row = 0; this.bx = Math.round(x / a) * a; this.bz = Math.round(z / a) * a; }
    for (let k = 0; k < rows && this.row < n; k++, this.row++) {
      const wz = this.bz - this.half + (this.row + 0.5) * a;
      for (let i = 0; i < n; i++) {
        const v = echoAt(this.bx - this.half + (i + 0.5) * a, wz, c, fun, a / 24), o = (this.row * n + i) * 4;
        let p = -1;
        while (p < PAINT.length - 1 && v >= PAINT[p + 1][0]) p++;
        if (p < 0) D[o + 3] = 0;
        else { D[o] = PAINT[p][1]; D[o + 1] = PAINT[p][2]; D[o + 2] = PAINT[p][3]; D[o + 3] = 255; }
      }
    }
    if (this.row >= n) { this.g.putImageData(this.img, 0, 0); this.x = this.bx; this.z = this.bz; this.row = -1; }
  }
  /** All of it at once. */
  whole(x: number, z: number, fun: number) { this.row = -1; this.update(x, z, fun, this.n); }
  /** Draws it on `g` so that the spot (x, z) falls on (px, py), `scale` pixels to a metre, with the way (sin f, cos f) pointing up and east on the side it is on in the main view. */
  draw(g: CanvasRenderingContext2D, x: number, z: number, px: number, py: number, scale: number, f: number) {
    const c = Math.cos(f) * scale, s = Math.sin(f) * scale, a = this.cell, dx = this.x - this.half - x, dz = this.z - this.half - z;
    g.save();
    g.imageSmoothingEnabled = false;
    g.transform(-c * a, -s * a, s * a, -c * a, px - (dx * c - dz * s), py - (dx * s + dz * c));
    g.drawImage(this.cv, 0, 0);
    g.restore();
  }
}
