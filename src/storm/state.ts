import { clamp, hypot } from '../core/math';
import { U } from './shared';

/**
 * The one account of the storm that everything goes by: what falls where, how the air moves over the ground, where lightning comes down and what the radar shows. It is scripted, not
 * worked out. What matters is that the sky, the road, the radar, the sound and the truck are all told the same thing. Metres, metres a second, directions of the world.
 *
 * There are two sorts of rain. The core stands beside the storm, as rainCore() in atmos.glsl.ts draws it. Bands come out of the core, pass over the road and are gone, and band() there
 * draws them. What the truck gets is whatever falls on the spot where it is, so rain that is about to start can be seen coming, in the sky and on the radar.
 */
export interface Band { x: number; z: number; /** How far it reaches. */ r: number; rain: number; hail: number; /** How big the stones are. */ cm: number; /** How far it has come on, 0..1. It grows out of the core and dies away; it is never there all at once. */ k: number }

/**
 * inflow: the usual side, clear, with the wind blowing toward the storm. rain, hail: under a band. slot: the clear air that comes round behind the storm, with sun and gusts.
 * wrap: rain has closed round the tornado.
 */
export type Zone = 'inflow' | 'rain' | 'hail' | 'slot' | 'wrap';

const none = (): Band => ({ x: 0, z: 0, r: 0, rain: 0, hail: 0, cm: 1, k: 0 });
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
export const under = (b: Band, x: number, z: number) => (b.r > 1 ? b.k * smooth(b.r, b.r * 0.72, hypot(x - b.x, z - b.z)) : 0);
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
  const i = Math.floor(x), j = Math.floor(z), p = x - i, q = z - j, u = p * p * (3 - 2 * p), v = q * q * (3 - 2 * q), a = (i & (NT - 1)) + (j & (NT - 1)) * NT, b = ((i + 1) & (NT - 1)) + (j & (NT - 1)) * NT, c = (i & (NT - 1)) + ((j + 1) & (NT - 1)) * NT, d = ((i + 1) & (NT - 1)) + ((j + 1) & (NT - 1)) * NT;
  return (TAB[a] * (1 - u) + TAB[b] * u) * (1 - v) + (TAB[c] * (1 - u) + TAB[d] * u) * v;
};

/** What a radar gets back from rain, in dBZ, by the weather service's rule for storms (Z = 300 R^1.4). The heaviest, 1, is 100 mm an hour. */
export const rainEcho = (k: number) => (k > 0.004 ? 52.8 + 21 * Math.log10(k) : 0);
/** And from hail of so many centimetres. Big stones are few, but one of them gives back as much as a cloudburst. */
export const hailEcho = (cm: number) => 53 + 14 * Math.log10(1 + cm);

/** What is the same for a whole picture, worked out once for it. Metres and dBZ; the shapes are told in echoAt(). */
const E = { q: 300, side: 0, back: 0, core: 0, long: 0, ice: 0, hook: 0, end: 0, thick: 0, ball: 0, wide: 0, hole: 0, drizzle: 0, edge: 0, wrap: 0, front: 0, round: 0, rain: [0, 0], hail: [0, 0], to: [0, 0], ts: 0, tb: 0, bs: [0, 0], bb: [0, 0], flow: 0, own: 0 };
/** The two edges of the rain, as the way into it from each: from the side where the air flows in, and from behind. They meet at a point beside the updraft, and there the hook begins. */
const FS = 0.813, FB = 0.582, BS = 0.75, BB = -0.661;
/** `fun` is how far the funnel is down, `sharp` is above 1 for a coarse picture. Gives the core, to pass on to echoAt(). */
export function lookOver(fun: number, sharp = 1) {
  const R = U.uTR.value, B = U.uBands.value, wet = Math.min(1, U.uRain.value * 1.3), c = core(), P = U.uTPos.value, T = U.uTTop.value, out = 60 * smooth(0.05, 0.6, U.uEye.value); // inside the eye nothing falls
  const q = (E.q = Math.max(260, U.uCell.value.x * 1.2 + 90 - 100 * B.y));
  E.side = 0.7 * q;
  E.back = 0.2 * q;
  E.core = Math.max(47, rainEcho(wet) + 2); // under the driest of them most of it dries up on the way down, but the radar looks above that
  E.long = 950 + 1000 * Math.sqrt(wet);
  E.ice = hailEcho(1 + 6 * B.z);
  // The hook is made of the same rain, drawn out of the core by the turning air, so it is never there without it. It comes further round as the storm winds up, and draws back when that is over.
  E.hook = E.core + 1 + 3 * B.y;
  E.end = 2.5 + 0.9 * smooth(0, 0.4, fun) + 0.45 * B.y;
  E.thick = Math.max(34 * sharp, q * (0.15 + 0.07 * B.y + 0.05 * storm.wrap));
  E.ball = fun > 0.2 ? (56 + 18 * Math.min(1, U.uLife.value.y) * R.w) * smooth(0.2, 0.8, fun) - 10 : -99;
  E.wide = Math.max(44 * sharp, U.uTShape.value.z);
  E.hole = R.x > 45 * sharp ? 9 : 0;
  const tx = storm.at.x - P.x - T.x * 0.2, tz = storm.at.z - P.z - T.y * 0.2, by = (s: number, b: number) => (s - E.side) * FS + (b - E.back) * FB;
  E.ts = tx * c.ex + tz * c.ez;
  E.tb = tx * c.ez - tz * c.ex;
  // Drizzle is the thin edge of the same rain, let out over the road as far as the truck and some way past it. Next to none of it is not worth a colour.
  // The heavier it is the more of it is held back, or under a wet storm the core and the hook would drown in it.
  { const v = rainEcho(storm.drizzle); E.drizzle = Math.min(v, 18 + (v - 18) * 0.72) - 40 * smooth(0.07, 0.015, storm.drizzle) - out; }
  E.edge = Math.max(0, -by(E.ts, E.tb)) + 420;
  // Rain that closes round the tornado comes round after the hook, counter-clockwise, and so to the truck.
  E.wrap = storm.wrap > 0.01 ? rainEcho(storm.wrap) - 36 * smooth(0.4, 0, storm.wrap) - out : -99;
  E.front = 2.9 + 4 * storm.wrap;
  E.round = Math.max(1.3 * q, hypot(E.ts, E.tb) + 260);
  storm.bands.forEach((b, i) => {
    const on = b.r > 1 && b.k > 0.01, fade = 75 * (1 - b.k) ** 1.5 + out, x = b.x - P.x - T.x * 0.2, z = b.z - P.z - T.y * 0.2;
    E.rain[i] = on ? Math.max(40, rainEcho(b.rain)) - fade : -99;
    E.hail[i] = on && b.hail > 0.02 ? hailEcho(b.cm) + 1 - fade : -99;
    E.bs[i] = x * c.ex + z * c.ez;
    E.bb[i] = x * c.ez - z * c.ex;
    // It hangs on to the core: how far to the side that begins, a little way inside its edge.
    E.to[i] = Math.max(1, (E.bb[i] < E.back ? E.side + ((E.back - E.bb[i]) * FB) / FS : E.side + ((E.bb[i] - E.back) * -BB) / BS) + 260 - E.bs[i]);
    // It is let out from there as it comes on, and drawn back in as it goes.
    E.bs[i] += E.to[i] * (1 - b.k);
    E.to[i] = Math.max(1, E.to[i] * b.k);
  });
  E.flow = U.uTime.value * 0.05;
  E.own = (U.uPlate.value[1].z + U.uPlate.value[2].w) * 0.04 + U.uTower.value.x * 0.01; // no two storms have the same outline
  return c;
}
/** How many dBZ are gone where only a share k of the rain is left, k from 1 down to 0. */
const less = (k: number) => 62 * (1 - k) * (1 - k);
/** The larger of two, run together where they are about the same, so that two parts of a storm have no seam between them. */
const join = (a: number, b: number) => { const d = a - b; return d > 24 ? a : d < -24 ? b : 0.5 * (a + b + Math.sqrt(d * d + 30)); };
/**
 * What a radar gets back from a spot, dBZ. A supercell is one piece, on every radar: a broad wing of rain, strongest along the edge where the air flows in and at the corner beside the updraft,
 * sharp on that edge and thinning out over the far end. From that corner the hook runs round behind the tornado, counter-clockwise, narrower all the way, and winds in to end at it. Between
 * hook and wing is the notch where the truck is, with next to nothing in it. Rain that comes over the road is let out from the wing and stays joined to it. Call lookOver() first.
 */
export function echoAt(x: number, z: number, c: Core) {
  const P = U.uTPos.value, T = U.uTTop.value, dx = x - P.x - T.x * 0.2, dz = z - P.z - T.y * 0.2; // round the foot of the tornado, not the cloud, which leans away from the truck
  // How far to the side the rain is on, and how far back. Rain is drawn out along the wing, so the blotches are too, and they drift the way it does.
  const side = dx * c.ex + dz * c.ez, back = dx * c.ez - dz * c.ex, along = side * 0.8 - back * 0.6, over = side * 0.6 + back * 0.8;
  const n = blotch(along * 0.0024 + 9 - E.flow * 0.3, over * 0.0056) - 0.5, m = blotch(along * 0.0088 - E.flow, over * 0.019 + 5) - 0.5, rough = n * 11 + m * 10;
  const s = side - E.side, b = back - E.back, far = Math.sqrt(s * s + b * b), loose = Math.min(1, far / 500), df = s * FS + b * FB + (n * 260 + m * 110) * loose, db = s * BS + b * BB + (n * 420 + m * 160) * loose;
  let v = -20;
  if (df > -90 && db > -160) {
    // Along the wing and across it. It lies a little forward.
    const u = (s * 0.97 - b * 0.24) / E.long, w = (s * 0.24 + b * 0.97) / (E.long * 0.72), q = Math.sqrt(u * u + w * w) * (1 + 0.95 * (blotch(along * 0.0011 + E.own - E.flow * 0.12, over * 0.0023 + 7 - E.own) - 0.5));
    const k = smooth(-90, 170, df) * smooth(-160, 380, db);
    v = E.core + 3 - less(k) - 34 * smooth(0.3, 1.35, q + n * 0.4) - 26 * smooth(1.2, 1.9, q + n * 0.5) - 7 * smooth(200, 1300, df) + rough;
    // The hail falls just inside the corner.
    const hs = s - 0.75 * E.q, hb = b - 0.05 * E.q, h = (hs * hs + hb * hb * 1.8) / (E.q * E.q * 0.5);
    if (h < 3) v = Math.max(v, (E.ice - 9 * h + rough) * k);
  }
  const r = Math.sqrt(side * side + back * back) + 1;
  let a = Math.atan2(back, side);
  if (a < -1) a += 6.2832;
  if (r < E.q * 2.2 && a < E.end + 0.5) {
    // How far round from the way the rain lies, counter-clockwise as seen from above: it leaves the wing at 0.3, a quarter turn is right behind the tornado.
    const u = clamp((a - 0.3) / 3.3, -0.4, 1), mid = E.q * (1.12 - 0.86 * u + 0.16 * n), off = (r - mid) / (E.thick * (1.9 - 1.1 * u)), o = off < 0 ? off * 1.25 : off;
    if (o * o < 9) v = join(v, E.hook - 5 * u + rough * 0.8 - 6.5 * o * o - 50 * smooth(E.end - 0.25, E.end + 0.5, a + n * 0.3) - 50 * smooth(0.1, -0.7, a));
  }
  if (E.wrap > -9) {
    const w = a < 0.3 ? a + 6.2832 : a, q = r / E.round + n * 0.3 + m * 0.1;
    // It comes round in curved bands, one behind the other.
    if (q < 1.3) v = join(v, E.wrap - 5 + 5 * Math.sin(2 * a + 5 * Math.log(r / E.q) + n * 3) - less(smooth(1.3, 0.7, q)) - 55 * smooth(E.front - 0.5, E.front + 0.4, w + n * 0.5) + rough * 1.2);
  }
  // What it has picked up shows as a tight ball right at the tornado, with a hole in the middle of a wide one, where everything has been flung out.
  if (E.ball > -9) {
    const bx = x - P.x, bz = z - P.z, d2 = bx * bx + bz * bz, e = d2 / (E.wide * E.wide), h = U.uTR.value.x * 0.7;
    if (e < 4) v = join(v, E.ball - 15 * e + m * 6 - (E.hole ? E.hole * Math.exp(-d2 / (h * h)) : 0));
  }
  for (let i = 0; i < 2; i++) if (E.rain[i] > -9 || E.hail[i] > -9) {
    const B = storm.bands[i], ds = side - E.bs[i], db = back - E.bb[i], L = E.to[i], t = clamp(ds / L, 0, 1), q = Math.sqrt((ds - t * L) ** 2 + db * db * (1 - 0.25 * t)) / B.r + n * 0.5 + m * 0.2;
    if (q > 1.2) continue;
    v = join(v, E.rain[i] - less(smooth(1.2, 0.62, q)) - 9 * t * Math.min(1, L / 900) + rough * 1.2 - 6 * q * q);
    if (E.hail[i] > -9 && ds < B.r * 1.6) { const g = ds * 0.8 - db * 0.6, o = ds * 0.6 + db * 0.8, h = Math.sqrt(g * g * 0.72 + o * o * 1.3) / B.r + n * 0.55 + m * 0.35; if (h < 1.3) v = join(v, E.hail[i] + rough * 1.3 - 15 * Math.max(0, h) * h - less(smooth(1.3, 0.9, h))); }
  }
  // Air streaming in keeps the notch the clearest part.
  if (E.drizzle > -9 && r < E.long * 2) {
    // Outside the wing, how far from it; round its corner that is a curve.
    const p = Math.min(0, df), t = Math.min(0, db + 200), d = -Math.sqrt(p * p + t * t) + (blotch(along * 0.0013 - E.own, over * 0.0017 + 2) - 0.5) * 420;
    if (d > -E.edge - 160) v = join(v, E.drizzle - 0.42 * Math.max(0, E.drizzle - 18) * (1 - storm.wrap) * Math.exp(-(r * r) / (1.3 * E.q * E.q)) - less(smooth(-E.edge - 160, 320 - E.edge, d)) - 45 * smooth(0.6, 1.6, r / E.long + n * 0.4) + rough * 1.3);
  }
  return v;
}

/** The weather service's colours for reflectivity, one every 5 dBZ from 5 up. */
const NWS = [[4, 233, 231], [1, 159, 244], [3, 0, 244], [2, 253, 2], [1, 197, 1], [0, 142, 0], [253, 248, 2], [229, 188, 0], [253, 149, 0], [253, 0, 0], [212, 0, 0], [188, 0, 0], [248, 0, 253], [152, 84, 198], [253, 253, 253]];
/** The same as a table to look a value up in, a quarter of a dBZ a step, as the bytes of a picture. Each colour darkens a little toward the next, so there is something to see within it. Less than 10 dBZ is not shown. */
const TONE = (() => {
  const px = new Uint8ClampedArray(320 * 4);
  for (let i = 40; i < 320; i++) { const s = i / 20 - 1, j = Math.max(0, Math.min(NWS.length - 1, Math.floor(s))), k = 0.9 - 0.16 * (s - j); NWS[j].forEach((c, o) => (px[i * 4 + o] = c * k)); px[i * 4 + 3] = 255; }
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
  /** `grain`: how much one square differs from the next, dBZ. A real one is never smooth, since drops drift about in the beam. */
  constructor(readonly half: number, private readonly n: number, private readonly fine: number, private readonly grain = 6) {
    const N = (n - 1) * fine;
    for (const c of [this.cv, this.old]) c.width = c.height = N;
    this.img = this.cv.getContext('2d')!.createImageData(N, N);
    this.px = new Uint32Array(this.img.data.buffer);
    this.up = new Float32Array(n);
    this.low = new Float32Array(n);
    this.cell = (2 * half) / (n - 1);
  }
  private foot = { x: 1e9, z: 0 };
  /** The storm is not where it was: another run has begun, and there is nothing to go on from. */
  get lost() { return hypot(U.uTPos.value.x - this.foot.x, U.uTPos.value.z - this.foot.z) > 200; }
  /** Between pictures: the next one has not been begun. */
  get idle() { return this.row < 0; }
  /** Works out the next `rows` rows, until there is a whole picture waiting to be shown. `fun` is how far the funnel is down. */
  update(x: number, z: number, fun: number, rows: number) {
    const n = this.n, a = this.cell, F = this.fine, N = (n - 1) * F, c = lookOver(fun, a / 20);
    this.foot.x = U.uTPos.value.x;
    this.foot.z = U.uTPos.value.z;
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
          if (p < 5 && q < 5) { this.px.fill(0, o, o + F); o += F; } else for (let e = 0; e < F; e++, o++) this.px[o] = TONE[Math.max(0, Math.min(319, ((p + s * (e + 0.5) + TAB[line + ((o - y * N + ox) & (NT - 1))] * this.grain - this.grain / 2) * 4) | 0))];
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
    g.imageSmoothingEnabled = false; // the squares are the radar's own
    g.drawImage(before ? this.old : this.cv, 0, 0);
    g.restore();
  }
}
