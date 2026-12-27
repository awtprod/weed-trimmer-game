import { clamp, hypot } from '../core/math';
import { U } from './shared';

/**
 * The one account of the storm that everything goes by: what falls where, how the air moves over the ground, where lightning comes down and what the radar shows. It is scripted, not
 * worked out. What matters is that the sky, the road, the radar, the sound and the truck are all told the same thing. Metres, metres a second, directions of the world.
 *
 * There are two sorts of rain. The core stands beside the storm, as rainCore() in atmos.glsl.ts draws it. Bands come out of the core, pass over the road and are gone, and band() there
 * draws them. What the truck gets is whatever falls on the spot where it is, so rain that is about to start can be seen coming, in the sky and on the radar.
 */
export interface Band { x: number; z: number; /** How far it reaches. */ r: number; rain: number; hail: number; /** How big the stones are. */ cm: number }

/**
 * inflow: the usual side, clear, with the wind blowing toward the storm. rain, hail: under a band. slot: the clear air that comes round behind the storm, with sun and gusts.
 * wrap: rain has closed round the tornado.
 */
export type Zone = 'inflow' | 'rain' | 'hail' | 'slot' | 'wrap';

const none = (): Band => ({ x: 0, z: 0, r: 0, rain: 0, hail: 0, cm: 1 });
export const storm = {
  /** The band that is over the truck or on its way there, and the one before it. */
  bands: [none(), none()],
  zone: 'inflow' as Zone,
  /** What falls all round the truck when no band is over it, 0..1, and how far rain has closed round the tornado, 0..1. */
  drizzle: 0,
  wrap: 0,
  /** Where the truck is. */
  at: { x: 0, z: 0 },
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

/** What a radar gets back from rain, in dBZ, by the weather service's rule for storms (Z = 300 R^1.4). The heaviest, 1, is 100 mm an hour. */
export const rainEcho = (k: number) => (k > 0.004 ? 52.8 + 21 * Math.log10(k) : 0);
/** And from hail of so many centimetres. Big stones are few, but one of them gives back as much as a cloudburst. */
export const hailEcho = (cm: number) => 53 + 14 * Math.log10(1 + cm);

/** What is the same for a whole picture, worked out once for it: how strong each part of the storm is, dBZ, and how far the hook goes round. */
const E = { core: 0, small: 0, ice: 0, hook: 0, end: 0, ball: 0, wide: 0, hole: 0, drizzle: 0, reach: 0, rain: [0, 0], hail: [0, 0] };
/** `fun` is how far the funnel is down, `sharp` is above 1 for a coarse picture. Gives the core, to pass on to echoAt(). */
export function lookOver(fun: number, sharp = 1) {
  const R = U.uTR.value, B = U.uBands.value, wet = Math.min(1, U.uRain.value * 1.3), eye = U.uEye.value > 0.3;
  E.core = rainEcho(wet);
  // A storm with little rain has a small core, though its hail is as big as any.
  E.small = 420 * (1 - Math.min(1, wet * 1.25));
  E.ice = hailEcho(1 + 6 * B.z);
  E.hook = rainEcho(Math.max(storm.wrap, (0.05 + 0.5 * B.y) * wet ** 0.6));
  E.end = 3 + 0.9 * B.y + 2.6 * storm.wrap;
  E.ball = fun > 0.3 ? (44 + 18 * Math.min(1, U.uLife.value.y) * R.w) * smooth(0.3, 0.8, fun) : 0;
  E.wide = Math.max(48 * sharp, U.uTShape.value.z * 1.1);
  E.hole = R.x > 45 * sharp ? 14 : 0;
  E.drizzle = eye ? 0 : rainEcho(storm.drizzle);
  E.reach = storm.drizzle > 0.9 ? 1100 : 2300; // a downpour that closes in is smaller than the drizzle
  storm.bands.forEach((b, i) => { E.rain[i] = b.r > 1 && !eye ? rainEcho(Math.max(b.rain, 0.12)) : 0; E.hail[i] = b.r > 1 && !eye && b.hail > 0.02 ? hailEcho(b.cm) + 1 : 0; });
  return core();
}
/** How many dBZ are gone where only a share k of the rain is left, k from 1 down to 0. */
const less = (k: number) => 42 * (1 - k) * (1 - k);
/**
 * What a radar gets back from a spot, dBZ: the core, heaviest beside the updraft with the hail there and thinning out away from it; the hook, which leaves the core on its rear side and runs
 * counter-clockwise round the tornado; what the tornado itself has in the air; the bands; and the drizzle between them. Call lookOver() first.
 */
export function echoAt(x: number, z: number, c: Core) {
  const P = U.uTPos.value, T = U.uTTop.value, n = blotch(x * 0.0051 + 9, z * 0.0051) - 0.5, m = blotch(x * 0.017, z * 0.017 + 5) - 0.5, rough = n * 9 + m * 7;
  let v = 0;
  const cx = x - c.x, cz = z - c.z, cu = (cx * c.ex + cz * c.ez) / c.a, cv = (cx * c.ez - cz * c.ex) / c.b, q2 = cu * cu + cv * cv;
  if (q2 < 1.7 && E.core > 0) {
    const deep = (1 - Math.sqrt(q2)) * c.a + n * 420 + m * 160 - E.small;
    if (deep > -120) {
      const k = smooth(-120, 330, deep);
      v = E.core - less(k) - 17 * smooth(-0.75, 0.85, cu + cv * 0.25) + rough;
      const hx = cx + c.ex * (c.a - 520), hz = cz + c.ez * (c.a - 520), h = (hx * hx + hz * hz) / 176400;
      if (h < 4) v = Math.max(v, (E.ice - 11 * h + rough) * k);
    }
  }
  const dx = x - P.x - T.x, dz = z - P.z - T.y, r = Math.sqrt(dx * dx + dz * dz) + 1;
  if (r < 1500 && E.hook > 0) {
    // How far round from the way the core lies, counter-clockwise as seen from above.
    let a = Math.atan2(dx * c.ez - dz * c.ex, dx * c.ex + dz * c.ez);
    if (a < 0.1) a += 6.2832;
    if (a < E.end + 0.8) {
      const r1 = U.uCell.value.x * 1.35, off = (r - r1 * (1 + 1.5 / (1 + a * (1.7 + a * (1.45 + a))) + 0.35 * n)) / (r1 * (0.36 - 0.1 * smooth(1, 3.5, a)));
      if (off * off < 5) v = Math.max(v, E.hook + rough * 0.8 - 8 * off * off - 45 * smooth(E.end - 0.5, E.end + 0.5, a + n * 0.4));
    }
  }
  // What it has picked up shows as a tight ball right at the tornado, with a hole in the middle of a wide one, where everything has been flung out.
  if (E.ball > 0) {
    const bx = x - P.x, bz = z - P.z, d2 = bx * bx + bz * bz, e = d2 / (E.wide * E.wide), h = U.uTR.value.x * 0.7;
    if (e < 4) v = Math.max(v, E.ball - 15 * e + m * 6 - (E.hole ? E.hole * Math.exp(-d2 / (h * h)) : 0));
  }
  for (let i = 0; i < 2; i++) if (E.rain[i] > 0) {
    const b = storm.bands[i], d = hypot(x - b.x, z - b.z) / b.r + n * 0.4 + m * 0.14;
    if (d > 1.15) continue;
    v = Math.max(v, E.rain[i] - less(smooth(1.15, 0.7, d)) + rough - 5 * d);
    if (E.hail[i] > 0) v = Math.max(v, E.hail[i] + rough * 1.1 - 13 * d * d);
  }
  if (E.drizzle > 0) {
    // It falls on the truck, wherever that has got to, and under the storm.
    const far = Math.min(r, hypot(x - storm.at.x, z - storm.at.z) + 200) + n * 0.65 * E.reach;
    if (far < E.reach) v = Math.max(v, E.drizzle - less(smooth(E.reach, E.reach * 0.43, far)) + rough);
  }
  return v;
}

/** The weather service's colours for reflectivity, one every 5 dBZ from 5 up. */
const NWS = [[4, 233, 231], [1, 159, 244], [3, 0, 244], [2, 253, 2], [1, 197, 1], [0, 142, 0], [253, 248, 2], [229, 188, 0], [253, 149, 0], [253, 0, 0], [212, 0, 0], [188, 0, 0], [248, 0, 253], [152, 84, 198], [253, 253, 253]];
/** The same as a table to look a value up in, a quarter of a dBZ a step, as the bytes of a picture. Each colour darkens a little toward the next, so there is something to see within it. Less than 8 dBZ is not shown. */
const TONE = (() => {
  const px = new Uint8ClampedArray(320 * 4);
  for (let i = 32; i < 320; i++) { const s = i / 20 - 1, j = Math.max(0, Math.min(NWS.length - 1, Math.floor(s))), k = 0.9 - 0.16 * (s - j); NWS[j].forEach((c, o) => (px[i * 4 + o] = c * k)); px[i * 4 + 3] = 255; }
  return new Uint32Array(px.buffer);
})();
/** A scale of those colours, from 10 to 70 dBZ. */
export function scaleBar(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  for (let i = 1; i < 13; i++) { g.fillStyle = `rgb(${NWS[i]})`; g.fillRect(x, y + h - (i * h) / 12, w, h / 12 + 0.5); }
}

/**
 * A radar picture of `half` metres each way round the truck, worked out at `n` spots across, with `fine` squares of the picture from one to the next. In between is cheap: the values are
 * blended and roughened, and only then given their colour, so the edges stay sharp. It is made a few rows at a time, and flip() shows it when it is all there.
 */
export class Echo {
  /** The picture on show, and the one before it. */
  cv = document.createElement('canvas');
  old = document.createElement('canvas');
  private readonly img: ImageData;
  private readonly px: Uint32Array;
  private up: Float32Array;
  private low: Float32Array;
  private row = -1;
  private bx = 0;
  private bz = 0;
  /** The spots their middles show. */
  at = { x: 0, z: 0 };
  was = { x: 0, z: 0 };
  private readonly cell: number;
  constructor(readonly half: number, private readonly n: number, private readonly fine: number) {
    const N = (n - 1) * fine;
    for (const c of [this.cv, this.old]) c.width = c.height = N;
    this.img = this.cv.getContext('2d')!.createImageData(N, N);
    this.px = new Uint32Array(this.img.data.buffer);
    this.up = new Float32Array(n);
    this.low = new Float32Array(n);
    this.cell = (2 * half) / (n - 1);
  }
  /** Works out the next `rows` rows, until there is a whole picture waiting to be shown. `fun` is how far the funnel is down. */
  update(x: number, z: number, fun: number, rows: number) {
    const n = this.n, a = this.cell, F = this.fine, N = (n - 1) * F, c = lookOver(fun, a / 20);
    if (this.row < 0 || (this.row < this.n && hypot(x - this.bx, z - this.bz) > this.half * 0.5)) { this.row = 0; this.bx = Math.round(x / a) * a; this.bz = Math.round(z / a) * a; }
    // The roughness lies still on the land, or it would swim along with the truck.
    const ox = Math.round(this.bx / a) * F, oz = Math.round(this.bz / a) * F;
    for (let k = 0; k < rows && this.row < n; k++, this.row++) {
      const l = this.up; this.up = this.low; this.low = l;
      const u = this.up, wz = this.bz - this.half + this.row * a;
      for (let i = 0; i < n; i++) l[i] = echoAt(this.bx - this.half + i * a, wz, c);
      if (!this.row) continue;
      for (let f = 0; f < F; f++) {
        const y = (this.row - 1) * F + f, t = (f + 0.5) / F, line = ((y + oz) & (NT - 1)) * NT;
        let o = y * N, p = u[0] + (l[0] - u[0]) * t;
        for (let i = 1; i < n; i++) {
          const q = u[i] + (l[i] - u[i]) * t, s = (q - p) / F;
          if (p < 5 && q < 5) { this.px.fill(0, o, o + F); o += F; } else for (let e = 0; e < F; e++, o++) this.px[o] = TONE[Math.max(0, Math.min(319, ((p + s * (e + 0.5) + TAB[line + ((o - y * N + ox) & (NT - 1))] * 1.8 - 0.9) * 4) | 0))];
          p = q;
        }
      }
    }
  }
  /** Shows the new picture, if it is ready. */
  flip() {
    if (this.row < this.n) return false;
    [this.cv, this.old] = [this.old, this.cv];
    [this.at, this.was] = [this.was, this.at];
    this.cv.getContext('2d')!.putImageData(this.img, 0, 0);
    this.at.x = this.bx;
    this.at.z = this.bz;
    this.row = -1;
    return true;
  }
  /** All of it at once. */
  whole(x: number, z: number, fun: number) { this.row = -1; this.update(x, z, fun, this.n); this.flip(); }
  /** Draws it on `g` so that the spot (x, z) falls on (px, py), `scale` pixels to a metre, with the way (sin f, cos f) pointing up and east on the side it is on in the main view. */
  draw(g: CanvasRenderingContext2D, x: number, z: number, px: number, py: number, scale: number, f: number, before = false) {
    const c = Math.cos(f) * scale, s = Math.sin(f) * scale, a = this.cell / this.fine, at = before ? this.was : this.at, dx = at.x - this.half - x, dz = at.z - this.half - z;
    g.save();
    g.transform(-c * a, -s * a, s * a, -c * a, px - (dx * c - dz * s), py - (dx * s + dz * c));
    g.drawImage(before ? this.old : this.cv, 0, 0);
    g.restore();
  }
}
