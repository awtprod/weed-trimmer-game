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
const E = { core: 0, small: 0, ice: 0, hook: 0, end: 0, thick: 0, ball: 0, wide: 0, hole: 0, drizzle: 0, reach: 0, rain: [0, 0], hail: [0, 0] };
/** `fun` is how far the funnel is down, `sharp` is above 1 for a coarse picture. Gives the core, to pass on to echoAt(). */
export function lookOver(fun: number, sharp = 1) {
  const R = U.uTR.value, B = U.uBands.value, wet = Math.min(1, U.uRain.value * 1.3), eye = U.uEye.value > 0.3;
  E.core = Math.max(37, rainEcho(wet)); // under the driest of them most of it dries up on the way down, but the radar looks above that
  // A storm with little rain has a small core, though its hail is as big as any.
  E.small = 330 * (1 - Math.min(1, wet * 1.25));
  E.ice = hailEcho(1 + 6 * B.z);
  // Even a dry storm has a hook, only a thin and faint one. The wetter it is, the thicker it is and the further round it goes.
  E.hook = Math.max(40, rainEcho(Math.max(storm.wrap, (0.3 + 0.6 * B.y) * wet ** 0.4)));
  E.end = 3.2 + 0.5 * B.y + 0.9 * storm.wrap;
  E.thick = 0.24 + 0.12 * B.y + 0.12 * storm.wrap;
  E.ball = fun > 0.3 ? (44 + 18 * Math.min(1, U.uLife.value.y) * R.w) * smooth(0.3, 0.8, fun) : 0;
  E.wide = Math.max(48 * sharp, U.uTShape.value.z * 1.1);
  E.hole = R.x > 45 * sharp ? 9 : 0;
  E.drizzle = eye ? 0 : rainEcho(storm.drizzle);
  E.reach = storm.drizzle > 0.9 ? 1100 : 2300; // a downpour that closes in is smaller than the drizzle
  storm.bands.forEach((b, i) => { E.rain[i] = b.r > 1 && !eye ? rainEcho(Math.max(b.rain, 0.12)) : 0; E.hail[i] = b.r > 1 && !eye && b.hail > 0.02 ? hailEcho(b.cm) + 1 : 0; });
  return core();
}
/** How many dBZ are gone where only a share k of the rain is left, k from 1 down to 0. */
const less = (k: number) => 42 * (1 - k) * (1 - k);
/**
 * What a radar gets back from a spot, dBZ. A supercell looks much the same on every radar, as a wing with a hook at its root. The rain is heaviest at the root, beside the updraft, and thins out
 * over the far end; the edge toward the inflow is sharp and the others are soft. From the root the hook runs round behind the tornado, counter-clockwise, and winds in to end at it, with a
 * clear notch in between where the air flows in and the truck is. Then there is what the tornado has in the air, the bands, and the drizzle between them. Call lookOver() first.
 */
export function echoAt(x: number, z: number, c: Core) {
  const P = U.uTPos.value, T = U.uTTop.value, dx = x - P.x - T.x * 0.2, dz = z - P.z - T.y * 0.2; // round the foot of the tornado, not the cloud, which leans away from the truck
  // How far to the side the rain is on, and how far back. Rain is drawn out along the wing, so the blotches are too.
  const side = dx * c.ex + dz * c.ez, back = dx * c.ez - dz * c.ex, along = side * 0.8 - back * 0.6, over = side * 0.6 + back * 0.8;
  const n = blotch(along * 0.0021 + 9, over * 0.0056) - 0.5, m = blotch(along * 0.0085, over * 0.019 + 5) - 0.5, rough = n * 9 + m * 8;
  let v = 0;
  if (E.core > 0) {
    // The far end lies forward of the root.
    const cx = x - c.x, cz = z - c.z, cu = (cx * c.ex + cz * c.ez) / c.a, cv = (cx * c.ez - cz * c.ex) / c.b + 0.36 * (cu + 1), q2 = cu * cu + cv * cv;
    if (q2 < 2.6) {
      const far = smooth(-0.7, 0.7, cu - cv * 0.55), deep = (1 - Math.sqrt(q2)) * c.a + n * 420 + m * 170 - E.small, wide = 260 + 900 * far;
      if (deep > -wide * 0.7) {
        const k = smooth(-wide * 0.7, wide, deep), u = cu + 0.72, w = cv - 0.12, s = u * 0.72 - w * 0.69, t = u * 0.69 + w * 0.72, off = Math.sqrt(s * s * 0.42 + t * t * 2.1);
        v = E.core + 3 - less(k) - 27 * smooth(0.12, 1.35, off) + rough;
        const h = (s * s * 2.2 + t * t * 5) * 6;
        if (h < 4) v = Math.max(v, (E.ice - 9 * h + rough) * k);
      }
    }
  }
  const r = Math.sqrt(dx * dx + dz * dz) + 1, R = U.uCell.value.x * 1.35;
  if (r < R * 4 && E.hook > 0) {
    // How far round from the way the rain lies, counter-clockwise as seen from above: 0.5 at the root, a quarter turn is right behind the tornado.
    let a = Math.atan2(back, side);
    if (a < -0.9) a += 6.2832;
    const u = a / E.end;
    if (u < 1.25) {
      const mid = R * (0.42 + 2.5 * (1 - Math.min(1, u)) ** 1.6 + 0.3 * n), off = (r - mid) / (R * (E.thick + 0.55 * (1 - Math.min(1, u)) ** 2.2));
      if (off * off < 6) v = Math.max(v, E.hook + 3 * (1 - u) + rough * 0.8 - 7 * off * off - 45 * smooth(0.96, 1.2, u + n * 0.12) - 45 * smooth(0.4, -0.35, a));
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
    v = Math.max(v, E.rain[i] - less(smooth(1.15, 0.7, d)) + rough * 1.3 - 13 * d * d);
    if (E.hail[i] > 0) v = Math.max(v, E.hail[i] + rough * 1.1 - 13 * d * d);
  }
  if (E.drizzle > 0) {
    // It falls on the truck, wherever that has got to, and under the storm.
    const far = Math.min(r, hypot(x - storm.at.x, z - storm.at.z) + 200) + (n + m) * 0.32 * E.reach;
    // Air streaming in keeps the notch the clearest part.
    if (far < E.reach) v = Math.max(v, E.drizzle - 9 * (1 - storm.wrap) * Math.exp(-(r * r) / (R * R * 3)) - less(smooth(E.reach, E.reach * 0.43, far)) + rough);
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
