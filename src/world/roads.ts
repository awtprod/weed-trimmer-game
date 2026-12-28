import { clamp, hypot, lerp, noise2, smooth, SpatialHash } from '../core/math';
import { Place, shift } from './places';

export const WORLD = 6144;
export const HALF = WORLD / 2;
/** Main Street is paved from the kerb to the shop doors. */
export const paved = (x: number, z: number) => Math.abs(x) < 230 && Math.abs(z) < 13;

export type RoadKind = 'highway' | 'dirt' | 'street';
export interface RoadSample {
  road: Road;
  i: number;
  x: number;
  z: number;
  y: number;
  /** Unit tangent. */
  tx: number;
  tz: number;
  s: number;
  /** 1 where a second road overlaps, so markings can fade out. */
  cross: number;
  bridge: boolean;
}
export interface Road {
  id: string;
  name: string;
  kind: RoadKind;
  half: number;
  closed: boolean;
  length: number;
  samples: RoadSample[];
  order: number;
  /** Arc length at each control point here, and on the home map, so a place named by its distance along the road can be found on both. */
  knots: number[];
  home: number[];
}
export interface RoadHit {
  road: Road;
  dist: number;
  /** Signed offset, positive to the right of the tangent. */
  side: number;
  y: number;
  s: number;
  tx: number;
  tz: number;
  bridge: boolean;
}

const STEP = 4;

function catmull(p: number[][], closed: boolean, step: number) {
  const n = p.length;
  const at = (i: number) => (closed ? p[((i % n) + n) % n] : p[clamp(i, 0, n - 1)]);
  const dense: number[][] = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < 60; k++) {
      const t = k / 60;
      const f = (j: number) =>
        0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t);
      dense.push([f(0), f(1)]);
    }
  }
  dense.push(closed ? dense[0] : p[n - 1]);
  let total = 0;
  for (let i = 1; i < dense.length; i++) total += hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]);
  const count = Math.round(total / step);
  const d = total / count;
  const out: number[][] = [];
  let acc = 0;
  let next = 0;
  for (let i = 1; i < dense.length && out.length <= count; i++) {
    const l = hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]);
    while (next <= acc + l + 1e-6 && out.length <= count) {
      const t = l > 0 ? (next - acc) / l : 0;
      out.push([lerp(dense[i - 1][0], dense[i][0], t), lerp(dense[i - 1][1], dense[i][1], t)]);
      next += d;
    }
    acc += l;
  }
  return { pts: out, length: total };
}
const nearestOf = (l: RoadSample[], p: number[]) => l.reduce((a, b) => (hypot(b.x - p[0], b.z - p[1]) < hypot(a.x - p[0], a.z - p[1]) ? b : a));
/** Opens out any bend tighter than `r` metres, the way a road crew would, and spaces the points evenly again. */
function ease(pts: number[][], closed: boolean, r: number, step: number) {
  const n = closed ? pts.length - 1 : pts.length, W = 5;
  let p = pts.slice(0, n).map((q) => [...q]);
  const at = (i: number) => p[closed ? (i + n) % n : clamp(i, 0, n - 1)];
  for (let it = 0; it < 500; it++) {
    const tight: number[] = [];
    let worst = 0;
    for (let i = 0; i < n; i++) {
      const a = at(i - W), b = at(i), c = at(i + W), ux = b[0] - a[0], uz = b[1] - a[1], vx = c[0] - b[0], vz = c[1] - b[1], l = hypot(ux, uz) + hypot(vx, vz);
      const k = l > 1 && (closed || (i >= W && i < n - W)) ? (Math.abs(Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz)) * 2) / l : 0;
      worst = Math.max(worst, k);
      tight.push(clamp(k * r - 0.82, 0, 0.5));
    }
    if (worst < 1 / r) break;
    const near = tight.map((_, i) => { let m = 0; for (let j = -14; j <= 14; j++) m = Math.max(m, (tight[closed ? (i + j + n) % n : clamp(i + j, 0, n - 1)] ?? 0) * (1 - Math.abs(j) / 15)); return m; });
    p = p.map((q, i) => {
      if (!near[i] || (!closed && (i < 2 || i > n - 3))) return q;
      const a = at(i - 8), c = at(i + 8), k = near[i];
      return [q[0] + ((a[0] + c[0]) / 2 - q[0]) * k, q[1] + ((a[1] + c[1]) / 2 - q[1]) * k];
    });
  }
  if (closed) p.push([...p[0]]);
  const run = [0];
  for (let i = 1; i < p.length; i++) run.push(run[i - 1] + hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
  const length = run[run.length - 1], count = Math.round(length / step), out: number[][] = [];
  for (let k = 0, i = 1; k <= count; k++) {
    const s = (k / count) * length;
    while (i < p.length - 1 && run[i] < s) i++;
    const t = clamp((s - run[i - 1]) / (run[i] - run[i - 1] || 1), 0, 1);
    out.push([lerp(p[i - 1][0], p[i][0], t), lerp(p[i - 1][1], p[i][1], t)]);
  }
  return { pts: out, length };
}
/** Arc length of the curve at each control point. */
function lengths(p: number[][], closed: boolean) {
  const n = p.length, out = [0], fine = p.length, at = (i: number) => (closed ? p[((i % n) + n) % n] : p[clamp(i, 0, n - 1)]);
  for (let i = 0; i < (closed ? fine : fine - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    let l = 0, px = b[0], pz = b[1];
    for (let k = 1; k <= 60; k++) {
      const t = k / 60, f = (j: number) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t), x = f(0), z = f(1);
      l += hypot(x - px, z - pz);
      px = x;
      pz = z;
    }
    out.push(out[i] + l);
  }
  return out;
}

export class RoadNet {
  roads: Road[] = [];
  river: { x: number; z: number; w: number }[] = [];
  crossings: { x: number; z: number; a: Road; b: Road }[] = [];
  private hash = new SpatialHash<RoadSample>(32);
  private riverHash = new SpatialHash<{ x: number; z: number; w: number }>(64);

  constructor(rawHeight: (x: number, z: number) => number, private place: Place) {
    const N = place.roads;
    // Loop 44: a closed circuit, home of the endless mode.
    const loop: number[][] = [], ring: number[][] = [];
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * Math.PI * 2;
      const r = 1960 + (noise2(i * 0.93 + 3, 7.7, 0) - 0.5) * 900 + (i % 2 ? 95 : -95);
      loop.push([Math.cos(a) * r, Math.sin(a) * r]);
      // Out where the roads follow the section lines the loop is a square with its corners rounded off.
      const c = Math.abs(Math.cos(a)), n = Math.abs(Math.sin(a)), q = 1960 + (r - 1960) * place.ragged, R = lerp(q, (q * 0.93) / (c ** 5 + n ** 5) ** 0.2, place.square);
      ring.push([Math.cos(a) * R, Math.sin(a) * R]);
    }
    this.add('loop', N.loop, 'highway', 4.6, loop, true, ring);
    this.add('hwy9', N.hwy9, 'highway', 5, [
      [-2990, 420], [-2600, 300], [-2280, 480], [-1960, 250], [-1640, 60], [-1330, 240], [-1040, 180], [-760, -40], [-420, 0], [-200, 0],
      [0, 0], [200, 0], [420, 0], [700, 60], [980, -130], [1290, -210], [1560, -20], [1830, 170], [2140, 90], [2440, -160], [2720, -120], [2990, -260],
    ]);
    this.add('cr140', N.cr140, 'highway', 4.2, [
      [260, -2990], [120, -2620], [330, -2260], [200, -1900], [-90, -1620], [60, -1290], [190, -980], [40, -700], [0, -420], [0, -200],
      [0, 0], [0, 200], [0, 420], [-90, 720], [-260, 1010], [-120, 1330], [130, 1600], [40, 1930], [-210, 2210], [-80, 2560], [90, 2990],
    ]);
    this.add('stump', N.stump, 'dirt', 3.6, [
      [-1330, 240], [-1420, 560], [-1260, 900], [-1380, 1210], [-1110, 1420], [-760, 1360], [-430, 1240], [-190, 1140],
    ]);
    this.add('whip', N.whip, 'dirt', 3.6, [
      [980, -130], [1060, -480], [900, -760], [1090, -1090], [820, -1330], [500, -1260], [230, -1080], [150, -900],
    ]);
    this.add('edger', N.edger, 'dirt', 3.4, [[-760, -40], [-820, -420], [-640, -760], [-790, -1100], [-520, -1350], [-60, -1500], [-70, -1600]]);
    this.add('mulch', N.mulch, 'dirt', 3.4, [[1560, -20], [1500, 380], [1240, 700], [1310, 1060], [980, 1280], [560, 1180], [180, 1240], [-80, 1360]]);
    // Town streets
    for (const x of [-240, -120, 120, 240]) this.add(`st${x}`, 'Side Street', 'street', 3.6, [[x, -255], [x, -80], [x, 80], [x, 255]]);
    for (const z of [-250, -125, 125, 250]) this.add(`av${z}`, 'Avenue', 'street', 3.6, [[-245, z], [-80, z], [80, z], [245, z]]);

    for (const [i, p] of catmull(
      [[760, -3000], [900, -2600], [700, -2200], [880, -1800], [560, -1560], [640, -1100], [540, -700], [700, -300], [560, 60], [680, 420], [880, 800], [700, 1180], [800, 1560], [620, 1960], [820, 2400], [700, 3000]],
      false, 10,
    ).pts.entries()) {
      const [x, z] = shift(place, p[0], p[1]), r = { x, z, w: 9 + 3 * Math.sin(i * 0.13) };
      this.river.push(r);
      this.riverHash.add(r.x, r.z, r);
    }

    for (const r of this.roads) this.profile(r, rawHeight);
    this.joinCrossings();
    for (const r of this.roads) for (const s of r.samples) this.hash.add(s.x, s.z, s);
  }

  get(id: string) {
    const r = this.roads.find((q) => q.id === id);
    if (!r) throw new Error(`Unknown road ${id}`);
    return r;
  }

  /** The two highways, drawn on the home map and as they run here before the shift, for roads that start on them. */
  private trunk: { was: number[][]; now: number[][] }[] = [];
  private add(id: string, name: string, kind: RoadKind, half: number, was: number[][], closed = false, own = was) {
    const k = this.place.wander;
    let p = own;
    if (k !== 1 && (id === 'hwy9' || id === 'cr140')) {
      p = own.map(([x, z]) => (id === 'hwy9' ? [x, z * k] : [x * k, z]));
      this.trunk.push({ was: catmull(own, false, 8).pts, now: catmull(p, false, 8).pts });
    } else if (kind === 'dirt') {
      // Ends that sit on a highway follow it.
      p = own.map((q, i) => {
        if (i && i < own.length - 1) return q;
        for (const t of this.trunk) {
          let best = 0, bd = 1e9;
          t.was.forEach((c, j) => { const d = hypot(c[0] - q[0], c[1] - q[1]); if (d < bd) { bd = d; best = j; } });
          if (bd < 90) return t.now[Math.min(t.now.length - 1, Math.round((best / (t.was.length - 1)) * (t.now.length - 1)))];
        }
        return q;
      });
    }
    p = p.map(([x, z]) => shift(this.place, x, z));
    let { pts, length } = catmull(p, closed, STEP), knots = lengths(p, closed);
    if (this.place.id !== 'mulch') {
      const w = length;
      ({ pts, length } = ease(pts, closed, kind === 'dirt' ? 80 : 64, STEP));
      // Where each of the points it was drawn through ended up.
      knots = knots.map((s, j) => {
        if (j === 0) return 0;
        if (j === knots.length - 1) return length;
        const q = p[j % p.length], c = Math.round(((s / w) * length) / STEP);
        let best = c, bd = 1e9;
        for (let i = Math.max(0, c - 40); i <= Math.min(pts.length - 1, c + 40); i++) { const d = hypot(pts[i][0] - q[0], pts[i][1] - q[1]); if (d < bd) { bd = d; best = i; } }
        return (best / (pts.length - 1)) * length;
      });
    }
    // A dirt road starts on the tarmac, wherever that went.
    if (kind === 'dirt') for (const e of [0, pts.length - 1]) for (const r of this.roads) if (r.kind === 'highway') for (const s of r.samples) {
      const dx = s.x - pts[e][0], dz = s.z - pts[e][1];
      if (hypot(dx, dz) > 40 || s !== nearestOf(r.samples, pts[e])) continue;
      for (let i = 0; i < 40; i++) { const q = pts[e ? e - i : i], k = (1 - i / 40) ** 2; q[0] += dx * k; q[1] += dz * k; }
      break;
    }
    const road: Road = { id, name, kind, half, closed, length, samples: [], order: this.roads.length, knots, home: lengths(was, closed) };
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const a = pts[i === 0 ? (closed ? n - 2 : 0) : i - 1];
      const b = pts[i === n - 1 ? (closed ? 1 : n - 1) : i + 1];
      const l = hypot(b[0] - a[0], b[1] - a[1]) || 1;
      road.samples.push({
        road, i, x: pts[i][0], z: pts[i][1], y: 0, tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l,
        s: (i / (n - 1)) * length, cross: 0, bridge: false,
      });
    }
    this.roads.push(road);
  }

  /** Turns a distance along a road on the home map into one here. */
  here(road: Road, s: number) {
    const a = road.home, b = road.knots, L = a[a.length - 1], turns = road.closed ? Math.floor(s / L) : 0;
    s -= turns * L;
    let i = 1;
    while (i < a.length - 1 && a[i] < s) i++;
    return turns * b[b.length - 1] + b[i - 1] + ((s - a[i - 1]) / (a[i] - a[i - 1])) * (b[i] - b[i - 1]);
  }

  riverAt(x: number, z: number, reach = 60) {
    let best = 1e9;
    let w = 10;
    this.riverHash.query(x, z, reach, (r) => {
      const d = hypot(r.x - x, r.z - z);
      if (d < best) {
        best = d;
        w = r.w;
      }
    });
    return { dist: best, w };
  }

  private profile(r: Road, h: (x: number, z: number) => number) {
    const n = r.samples.length;
    let y = r.samples.map((s) => h(s.x, s.z));
    const win = r.kind === 'dirt' ? 9 : 16;
    for (let pass = 0; pass < 3; pass++) {
      const o = new Array<number>(n);
      for (let i = 0; i < n; i++) {
        let t = 0;
        let c = 0;
        for (let k = -win; k <= win; k++) {
          let j = i + k;
          if (r.closed) j = ((j % (n - 1)) + (n - 1)) % (n - 1);
          else if (j < 0 || j >= n) continue;
          t += y[j];
          c++;
        }
        o[i] = t / c;
      }
      y = o;
    }
    r.samples.forEach((s, i) => {
      s.y = y[i];
      const rv = this.riverAt(s.x, s.z);
      s.bridge = rv.dist < rv.w + 11;
    });
  }

  private joinCrossings() {
    const h = new SpatialHash<RoadSample>(32);
    for (const r of this.roads) for (const s of r.samples) h.add(s.x, s.z, s);
    const found: { a: RoadSample; b: RoadSample; d: number }[] = [];
    for (const r of this.roads)
      for (const s of r.samples)
        h.query(s.x, s.z, 5, (o) => {
          if (o.road.order <= r.order) return;
          const d = hypot(o.x - s.x, o.z - s.z);
          if (d > 5) return;
          const e = found.find((f) => f.a.road === r && f.b.road === o.road && hypot(f.a.x - s.x, f.a.z - s.z) < 90);
          if (!e) found.push({ a: s, b: o, d });
          else if (d < e.d) Object.assign(e, { a: s, b: o, d });
        });
    const pull = (c: RoadSample, dy: number) => {
      for (const s of c.road.samples) {
        let ds = Math.abs(s.s - c.s);
        if (c.road.closed) ds = Math.min(ds, c.road.length - ds);
        s.y += dy * (1 - smooth(0, 150, ds));
      }
    };
    for (let it = 0; it < 14; it++)
      for (const f of found) {
        const m = (f.a.y + f.b.y) / 2;
        pull(f.a, m - f.a.y);
        pull(f.b, m - f.b.y);
      }
    for (const f of found) {
      this.crossings.push({ x: f.a.x, z: f.a.z, a: f.a.road, b: f.b.road });
      for (const c of [f.a, f.b])
        for (const s of c.road.samples) {
          const d = hypot(s.x - c.x, s.z - c.z);
          s.cross = Math.max(s.cross, 1 - smooth(9, 15, d));
        }
    }
  }

  /** Every road sample within `reach` metres. */
  around(x: number, z: number, reach: number, f: (s: RoadSample) => void) {
    this.hash.query(x, z, reach, (s) => (s.x - x) ** 2 + (s.z - z) ** 2 < reach * reach && f(s));
  }

  /** How far a road lies below itself 36 m to either side: 0 on the level or a rise, 1 in a hollow where the water gathers. */
  sag(road: Road, i: number) {
    const ss = road.samples, n = ss.length - 1, y = (k: number) => ss[road.closed ? ((k % n) + n) % n : clamp(k, 0, n)].y;
    return clamp(((y(i - 9) + y(i + 9)) / 2 - y(i)) / 0.45, 0, 1);
  }

  private qx = 0;
  private qz = 0;
  private qr2 = 0;
  private qOnly: Road | undefined;
  private qBest: RoadSample | null = null;
  private qBd = 0;
  private qPri = 1e9;
  private readonly qNear = (s: RoadSample) => {
    if (this.qOnly && s.road !== this.qOnly) return;
    const dx = s.x - this.qx, dz = s.z - this.qz, d = dx * dx + dz * dz;
    if (d >= this.qr2) return;
    const dist = Math.sqrt(d);
    // On overlaps prefer the road drawn on top.
    const pri = dist - (s.road.half > dist ? 2 : 0);
    if (pri < this.qPri) {
      this.qBd = d;
      this.qPri = pri;
      this.qBest = s;
    }
  };

  /** Closest road within `reach` metres. */
  nearest(x: number, z: number, reach = 24, only?: Road): RoadHit | null {
    this.qx = x;
    this.qz = z;
    this.qr2 = reach * reach;
    this.qOnly = only;
    this.qBest = null;
    this.qBd = this.qr2;
    this.qPri = 1e9;
    this.hash.query(x, z, reach, this.qNear);
    const best = this.qBest;
    this.qOnly = undefined;
    this.qBest = null;
    if (!best) return null;
    return this.project(best, x, z, Math.sqrt(this.qBd));
  }

  private project(b: RoadSample, x: number, z: number, fallback: number): RoadHit {
    const ss = b.road.samples;
    const along = (x - b.x) * b.tx + (z - b.z) * b.tz;
    const n = ss.length;
    let j = b.i + (along >= 0 ? 1 : -1);
    if (b.road.closed) j = ((j % (n - 1)) + (n - 1)) % (n - 1);
    else j = clamp(j, 0, n - 1);
    const o = ss[j];
    const l = hypot(o.x - b.x, o.z - b.z) || 1;
    const t = clamp(((x - b.x) * (o.x - b.x) + (z - b.z) * (o.z - b.z)) / (l * l), 0, 1);
    const px = lerp(b.x, o.x, t);
    const pz = lerp(b.z, o.z, t);
    let tx = lerp(b.tx, o.tx, t);
    let tz = lerp(b.tz, o.tz, t);
    const tl = hypot(tx, tz) || 1;
    tx /= tl;
    tz /= tl;
    const dist = hypot(x - px, z - pz);
    const side = (x - px) * -tz + (z - pz) * tx;
    return {
      road: b.road, dist: Number.isFinite(dist) ? dist : fallback, side,
      y: lerp(b.y, o.y, t), s: b.s + (along >= 0 ? t * l : -t * l),
      tx, tz, bridge: b.bridge || o.bridge,
    };
  }

  /** Position on a road by arc length. Loops wrap, open roads clamp. */
  at(road: Road, s: number) {
    const ss = road.samples;
    const n = ss.length - 1;
    if (road.closed) s = ((s % road.length) + road.length) % road.length;
    const f = clamp((s / road.length) * n, 0, n - 1e-4);
    const i = Math.floor(f);
    const t = f - i;
    const a = ss[i];
    const b = ss[i + 1];
    return {
      x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), y: lerp(a.y, b.y, t), tx: lerp(a.tx, b.tx, t), tz: lerp(a.tz, b.tz, t),
      cross: a.cross, bridge: a.bridge,
    };
  }

  /** Signed curvature (1/m) at s, positive curving toward the right of the tangent. */
  curvature(road: Road, s: number) {
    const ss = road.samples, n = ss.length - 1, len = road.length;
    let sa = s - 14, sb = s + 14;
    if (road.closed) {
      sa = ((sa % len) + len) % len;
      sb = ((sb % len) + len) % len;
    }
    const fa = clamp((sa / len) * n, 0, n - 1e-4), ia = fa | 0, ta = fa - ia;
    const fb = clamp((sb / len) * n, 0, n - 1e-4), ib = fb | 0, tb = fb - ib;
    const atx = lerp(ss[ia].tx, ss[ia + 1].tx, ta), atz = lerp(ss[ia].tz, ss[ia + 1].tz, ta);
    const btx = lerp(ss[ib].tx, ss[ib + 1].tx, tb), btz = lerp(ss[ib].tz, ss[ib + 1].tz, tb);
    const la = hypot(atx, atz) || 1;
    const lb = hypot(btx, btz) || 1;
    return Math.asin(clamp((atx * btz - atz * btx) / (la * lb), -1, 1)) / 28;
  }
}
