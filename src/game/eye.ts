import * as THREE from 'three';
import { hypot, wrapAngle } from '../core/math';
import { funnelAt, leanAt, twinAt, U, vortexAt } from '../storm/shared';
import { CAB } from '../vehicle/cab';
import { GLASS } from '../vehicle/windshield';
import { leanOfTree, RIM } from '../world/flora';
import type { Collider, Part } from '../world/parts';
import type { Game } from './game';

/** Something that lies over the picture. Both ways it goes from -1 to 1, left to right and bottom to top. */
export interface Panel { x0: number; x1: number; y0: number; y1: number }
/** At how many of ten heights, 20 to 200 m up, something of the tornado shows: its middle, the funnel itself clear of the dust with one side of it, and with both. And how far what
 *  shows of the funnel bows out from a straight line, as a share of its length: nothing if that is little next to its width, or if it is only a short piece that shows, for nobody would
 *  call that a curve. And how far the line is off upright, radians. `other` is what may show though the middle does not: a side of a wide one, the second one, one of the small ones that go
 *  round, or anything of it through a side window of the truck. */
export interface Look { any: number; body: number; both: number; bend: number; lean: number; other: number }

/** How far the tornado stands out from what is behind it, as somebody would see it (CIELAB, see `Gauge`): the funnel at each height where it shows clear of the dust, the dust at the
 *  others, the fainter of the funnel's two sides, the second one, how many small ones go round, each of the small ones and the second at each height, and what stands out the most of all. */
export interface Clear { t: number; funnel: number[]; dust: number[]; both: number[]; twin: number; subs: number; parts: number[]; most: number }
/** Below this it is a shade in the rain that nobody would remark on. */
export const FAINT = 3.6, EDGE = 6, PLAIN = 8;
/** So much of something has to get through the dust for it to be made out. */
const CLEAR = 0.5;

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Vector3();
const _r = new THREE.Vector3(), _iq = new THREE.Quaternion();
const FAR = 140;
/** Out to this share of its reach a crown is thick enough to hide what is behind it. */
export const LEAFY = 0.85;

const _f = { x: 0, z: 0, r: 0 };
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mean = (a: number[]) => a.reduce((n, q) => n + q, 0) / (a.length || 1);

/** One of the two pictures on the screen, and what gets in its way: the panels, the frame of the windshield, trees, houses and hills. */
export class Eye {
  /** What stands or lies about: where, how wide and how high, and for a tree its outline and how far the wind has its top over. `k` is a whole building, `part` a piece of one that was
   *  broken open. With none of these it is a ball: part of a fallen crown.
   *  And as seen from here: which way it lies, how wide it looks, how far off it is, and how far to the right its top is of its foot. */
  private near: { x: number; z: number; r: number; y0: number; top: number; k: Collider | null; part: Part | null; rim: Float32Array | null; s: number; lx: number; lz: number; a: number; w: number; d: number; lean: number }[] = [];
  private round = -9;
  private now = -9;
  private run = 0;
  private tan = 1;
  private readonly inv = new THREE.Matrix4();
  /** The truck itself. It stands in the middle of the picture, unless somebody looks out of it. */
  private readonly own = { x: 0, z: 0, y1: 0, hx: 1.1, hz: 2.8, c: 1, s: 0 };

  constructor(private g: Game, readonly cam: THREE.PerspectiveCamera, private main: boolean) {}

  private open() {
    const g = this.g, c = this.cam;
    if (this.now === g.time) return;
    this.now = g.time;
    c.updateMatrixWorld();
    this.tan = Math.tan((c.fov * Math.PI) / 360);
    if (this.main && g.inCab) this.inv.copy(g.hero.root.matrixWorld).invert();
    const t = g.truck, o = this.own;
    o.x = t.p.x; o.z = t.p.z; o.y1 = t.p.y + 1.2; o.c = Math.cos(t.heading); o.s = Math.sin(t.heading);
    const p = c.position, w = g.world;
    if (g.time < this.round || g.time > this.round + 0.25) {
      this.round = g.time;
      this.near.length = 0;
      const seen = { a: 0, w: 0, d: 0, lean: 0 };
      w.treesNear(p.x, p.z, FAR, (t) => {
        const m = w.forest.size(t.model), h = m.h * t.s;
        if (!t.alive || t.y + h < p.y - 2) return;
        const { x: lx, z: lz } = leanOfTree(t, h, _w);
        this.near.push({ x: t.x, z: t.z, r: m.r * t.s + hypot(lx, lz), y0: t.y, top: t.y + h, k: null, part: null, rim: w.forest.rim(t.model), s: t.s, lx, lz, ...seen });
      });
      const wall = (k: Collider) => { if (k.on && k.hx + k.hz > 2.4 && k.y1 > p.y - 2) this.near.push({ x: k.x, z: k.z, r: k.hz ? hypot(k.hx, k.hz) : k.hx, y0: k.y0, top: k.y1, k, part: null, rim: null, s: 1, lx: 0, lz: 0, ...seen }); };
      for (const s of w.around(p.x, p.z, FAR)) {
        if (s.colliders.some((k) => k.on)) { s.colliders.forEach(wall); continue; }
        // What is left of one that came down still hides what is behind it.
        for (const q of s.parts) {
          const { x, y, z } = q.size, r = hypot(x, y, z) / 2;
          if (q.live && x + y + z - Math.max(x, y, z) - Math.min(x, y, z) > 0.8 && q.pos.y + r > p.y - 2) this.near.push({ x: q.pos.x, z: q.pos.z, r, y0: q.pos.y - r, top: q.pos.y + r, k: null, part: q, rim: null, s: 1, lx: 0, lz: 0, ...seen });
        }
      }
      w.colliders.query(p.x, p.z, FAR, wall);
      w.timber.crowns(p.x, p.z, FAR, (x, y, z, r) => this.near.push({ x, z, r, y0: y - r, top: y + r, k: null, part: null, rim: null, s: 1, lx: 0, lz: 0, ...seen }));
    }
    // The camera moves on by several metres before anybody looks round again, so this is worked out anew each time.
    for (const q of this.near) {
      const dx = q.x - p.x, dz = q.z - p.z, d = hypot(dx, dz) || 1;
      q.a = Math.atan2(dx, dz);
      q.w = d > q.r ? Math.asin(q.r / d) : 4;
      q.d = d - (q.rim ? 0 : q.r);
      q.lean = (q.lx * dz - q.lz * dx) / (d * d);
    }
  }

  /** Another run, another picture: nothing seen before counts any more. */
  forget() {
    this.now = this.round = -9;
    this.clear = null;
    this.run++;
  }

  /** Whether a spot is inside the picture, and no panel lies over it. */
  frames({ x, y, z }: { x: number; y: number; z: number }, least = 0.2) {
    this.open();
    const g = this.g, c = this.cam, v = _v.set(x, y, z).applyMatrix4(c.matrixWorldInverse);
    if (v.z > -least) return false;
    const ny = v.y / (-v.z * this.tan), nx = v.x / (-v.z * this.tan * c.aspect);
    return Math.abs(nx) < 0.97 && Math.abs(ny) < 0.97 && !(this.main && !g.cine && g.panels.some((q) => nx > q.x0 && nx < q.x1 && ny > q.y0 && ny < q.y1));
  }
  /** Whether a spot can be seen: the line to it meets nothing on the way. From the driver's seat it goes through the windshield, or with `side` through any other window there may be. */
  shows(x: number, y: number, z: number, side = false) {
    const g = this.g, c = this.cam;
    if (!this.frames(_r.set(x, y, z), 1) || (this.main && g.inCab && !side && !this.glass(x, y, z))) return false;
    const p = c.position, dx = x - p.x, dy = y - p.y, dz = z - p.z, d = hypot(dx, dz), a = Math.atan2(dx, dz), e = dy / d;
    if (this.main && !g.inCab && this.crosses(this.own, dx, dy, dz)) return false;
    for (const q of this.near) {
      const b = q.d > d - 3 ? 9 : wrapAngle(a - q.a);
      if (Math.abs(b) > q.w) continue;
      if (q.k?.hz) {
        if (this.crosses(q.k, dx, dy, dz)) return false;
        continue;
      }
      if (q.part) {
        if (this.cuts(q.part, dx, dy, dz)) return false;
        continue;
      }
      if (!q.k && !q.rim) {
        // How much of the line is among the leaves.
        const l = Math.sqrt(d * d + dy * dy), ox = q.x - p.x, oy = q.top - q.r - p.y, oz = q.z - p.z, m = (ox * dx + oy * dy + oz * dz) / l, h = q.r * q.r - (ox * ox + oy * oy + oz * oz - m * m);
        if (h > 0 && Math.min(l - 3, m + Math.sqrt(h)) - Math.max(0, m - Math.sqrt(h)) > 1.6) return false;
        continue;
      }
      // How high up the tree or the round thing the line passes, and how far beside it.
      const u = (p.y + e * q.d - q.y0) / (q.top - q.y0);
      if (u < 1 && (!q.rim || (u > 0 && Math.abs(b - q.lean * u ** 1.8) * q.d < q.rim[Math.floor(u * RIM)] * q.s * LEAFY))) return false;
    }
    for (let i = 1; i < 8; i++) if (g.world.land.terrain(p.x + (dx * i) / 8, p.z + (dz * i) / 8) > p.y + (dy * i) / 8) return false;
    return true;
  }
  /** How much of something so high and so far to each side is in plain view, 0..1. */
  share(x: number, y: number, z: number, tall: number, wide: number) {
    const p = this.cam.position, dx = x - p.x, dz = z - p.z, k = (wide * 0.65) / (hypot(dx, dz) || 1);
    let n = 0;
    for (const h of [0.3, 0.6, 0.9]) for (const s of [-k, 0, k]) if (this.shows(x + dz * s, y + tall * h, z - dx * s)) n++;
    return n / 9;
  }
  /** Whether the line from the camera goes through a wall or a house, and not over it. */
  private crosses(k: Pick<Collider, 'x' | 'z' | 'y1' | 'hx' | 'hz' | 'c' | 's'>, dx: number, dy: number, dz: number) {
    const p = this.cam.position, ox = p.x - k.x, oz = p.z - k.z;
    let t0 = 0, t1 = 1;
    const o0 = ox * k.c - oz * k.s, v0 = dx * k.c - dz * k.s, h0 = k.hx;
    if (Math.abs(v0) < 1e-6) {
      if (Math.abs(o0) > h0) return false;
    } else {
      const a = (-h0 - o0) / v0, b = (h0 - o0) / v0;
      t0 = Math.max(t0, Math.min(a, b));
      t1 = Math.min(t1, Math.max(a, b));
    }
    const o1 = ox * k.s + oz * k.c, v1 = dx * k.s + dz * k.c, h1 = k.hz;
    if (Math.abs(v1) < 1e-6) {
      if (Math.abs(o1) > h1) return false;
    } else {
      const a = (-h1 - o1) / v1, b = (h1 - o1) / v1;
      t0 = Math.max(t0, Math.min(a, b));
      t1 = Math.min(t1, Math.max(a, b));
    }
    return t0 < t1 && p.y + dy * (dy > 0 ? t0 : t1) < k.y1;
  }
  /** The same for a piece of one, whichever way it is turned. */
  private cuts(q: Part, dx: number, dy: number, dz: number) {
    _iq.copy(q.quat).invert();
    const o = _w.copy(this.cam.position).sub(q.pos).applyQuaternion(_iq), v = _q.set(dx, dy, dz).applyQuaternion(_iq);
    let t0 = 0, t1 = 1;
    const hx = q.size.x * 0.5;
    if (Math.abs(v.x) < 1e-6) { if (Math.abs(o.x) > hx) return false; } else { const a = (-hx - o.x) / v.x, b = (hx - o.x) / v.x; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
    const hy = q.size.y * 0.5;
    if (Math.abs(v.y) < 1e-6) { if (Math.abs(o.y) > hy) return false; } else { const a = (-hy - o.y) / v.y, b = (hy - o.y) / v.y; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
    const hz = q.size.z * 0.5;
    if (Math.abs(v.z) < 1e-6) { if (Math.abs(o.z) > hz) return false; } else { const a = (-hz - o.z) / v.z, b = (hz - o.z) / v.z; t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b)); }
    return t0 < t1;
  }
  /** How many pixels of a picture 1080 high something of this size covers there. */
  size(x: number, y: number, z: number, long: number) {
    this.open();
    return (long / (this.cam.position.distanceTo(_w.set(x, y, z)) || 1)) * (this.main ? 540 : 130) / this.tan;
  }
  /** Through the windshield: the line from the driver's eyes to it goes through the glass and not through the roof or the dashboard. */
  private glass(x: number, y: number, z: number) {
    const l = _w.set(x, y, z).applyMatrix4(this.inv).sub(CAB.eye), e = CAB.eye, k = GLASS.run / GLASS.rise, t = (GLASS.z - e.z - k * (e.y - GLASS.y)) / (l.z + k * l.y);
    if (!(t > 0)) return false;
    const up = (e.y + t * l.y - GLASS.y) / GLASS.rise;
    return Math.abs(e.x + t * l.x) < GLASS.half * 0.92 && up > 0.06 && up < 0.88;
  }

  /** What there is to see of the tornado. One that is mostly dust is judged by its dust. */
  look(): Look {
    const T = U.uTPos.value, S = U.uTShape.value, dusty = S.w > 120, p = this.cam.position, dx = T.x - p.x, dz = T.z - p.z, d = hypot(dx, dz) || 1, out: Look = { any: 0, body: 0, both: 0, bend: 0, lean: 0, other: 0 }, line: number[][] = [];
    const past = this.main && this.g.inCab && Math.abs(wrapAngle(Math.atan2(dx, dz) - this.g.truck.heading)) > 0.6;
    let wide = 0;
    for (let h = 20; h <= 200; h += 20) {
      const f = funnelAt(h, _f), { x, z } = f, y = T.y + h, r = 0.85 * (dusty && h < S.w ? Math.max(f.r, S.z * 0.8) : f.r);
      if (!this.shows(x, y, z)) {
        if ((past && this.shows(x, y, z, true)) || (r > 20 && (this.shows(x + (dz / d) * r, y, z - (dx / d) * r) || this.shows(x - (dz / d) * r, y, z + (dx / d) * r)))) out.other++;
        continue;
      }
      out.any++;
      if (!dusty && this.buried(x, y, z, S.w)) continue;
      line.push([(((x - p.x) * dz - (z - p.z) * dx) / d) * -1, h]);
      wide += f.r;
      const n = +this.shows(x + (dz / d) * r, y, z - (dx / d) * r) + +this.shows(x - (dz / d) * r, y, z + (dx / d) * r);
      if (n) out.body++;
      if (n > 1) out.both++;
    }
    if (!out.any) for (const h of [50, 90, 140]) {
      const at = [...(U.uTwin.value.w > 0.3 ? [twinAt(h, { x: 0, z: 0, r: 0 })] : []), ...(U.uTRot.value.w > 0.3 ? U.uSub.value.flatMap((q, i) => (q.w > 0.3 ? [vortexAt(i, h, { x: 0, z: 0, r: 0 })] : [])) : [])];
      if (at.some((q) => this.shows(q.x, T.y + h, q.z))) out.other++;
    }
    if (line.length > 2) {
      const [a, b] = [line[0], line[line.length - 1]], u = b[0] - a[0], v = b[1] - a[1], l = hypot(u, v);
      out.lean = Math.abs(Math.atan2(u, v));
      const bow = Math.max(...line.map((q) => Math.abs((q[0] - a[0]) * v - (q[1] - a[1]) * u))) / l;
      if (l > 75 && bow > (0.5 * wide) / line.length) out.bend = bow / l;
    }
    return out;
  }

  /** Nothing can be told of the funnel's shape there: it is down in its dust, or behind it, as most of it is from close by. */
  private buried(x: number, y: number, z: number, top: number) { return y - U.uTPos.value.y < top * 0.8 || this.throughDust(x, y, z) < CLEAR; }

  /** The places to look at to tell how well it stands out, and what to make of the answer. */
  marks() {
    const at: number[] = [], T = U.uTPos.value, S = U.uTShape.value, dusty = S.w > 120, p = this.cam.position, rows: number[][] = [], foot: number[] = [], two: number[] = [], gap: number[] = [], small: { a: number; n: number[] }[] = [];
    // `side` metres to the right of a spot, as seen from here.
    const add = (x: number, y: number, z: number, side: number) => {
      const dx = T.x - p.x, dz = T.z - p.z, k = side / (hypot(dx, dz) || 1);
      if (!this.shows(x - dz * k, y, z + dx * k)) return -1;
      _q.set(x - dz * k, y, z + dx * k).project(this.cam);
      return at.push(_q.x / 2 + 0.5, _q.y / 2 + 0.5) / 2 - 1;
    };
    this.cam.updateMatrixWorld();
    for (let h = 20; h <= 200; h += 20) {
      const f = funnelAt(h, _f), { x, z } = f, r = dusty && h < S.w ? Math.max(f.r, S.z * 0.8) : f.r;
      if (!dusty && this.buried(x, T.y + h, z, S.w)) { foot.push(add(x, T.y + h, z, 0)); continue; }
      rows.push([-0.5, 0, 0.5].map((k) => add(x, T.y + h, z, r * k)));
    }
    if (U.uTwin.value.w > 0.5) for (const h of [30, 60, 90, 130]) {
      const f = twinAt(h, _f), { x, z, r } = f, o = funnelAt(h, _f);
      for (const k of [-0.35, 0.35]) two.push(add(x, T.y + h, z, r * k));
      gap.push(add((x + o.x) / 2, T.y + h, (z + o.z) / 2, 0));
    }
    const to = Math.atan2(T.x - p.x, T.z - p.z);
    if (U.uTRot.value.w > 0.5) for (let i = 0; i < 6; i++) if (U.uSub.value[i].w > 0.45) {
      const n = [50, 90].map((h) => (vortexAt(i, h, _f), add(_f.x, T.y + h, _f.z, 0)));
      small.push({ a: wrapAngle(Math.atan2(_f.x - p.x, _f.z - p.z) - to), n });
    }
    // Between each and the next there has to be daylight.
    small.sort((a, b) => a.a - b.a);
    const gaps = small.slice(1).map((q, i) => {
      const a = to + (q.a + small[i].a) / 2, d = hypot(T.x - p.x, T.z - p.z);
      return [50, 90].map((h) => add(p.x + Math.sin(a) * d, T.y + h, p.z + Math.cos(a) * d, 0));
    });
    const run = this.run;
    return { eye: this as Eye, at, read: (dE: ArrayLike<number>): Clear => {
      // What the rain in front of it takes away is not in the answer, nor are the wet windshield, the dark, in which nobody tells one shade from the next, and that the other picture is small.
      const g = this.g, dim = (this.main ? (g.inCab ? 0.85 - 0.55 * g.wx.raining : 1 - 0.5 * g.wx.raining) : 0.9) * (g.truth.night && !g.truth.lit ? 0.8 : 1), of = (n: number[]) => n.filter((i) => i >= 0).map((i) => dE[i] * dim), v = small.map((q) => mean(of(q.n))), b = mean(of(two));
      let subs = v.length && v[0] > PLAIN * 0.8 ? 1 : 0;
      gaps.forEach((n, i) => { if (v[i + 1] > PLAIN * 0.8 && mean(of(n)) < Math.min(v[i], v[i + 1]) * 0.6) subs++; });
      return {
        t: run === this.run ? this.g.time : -99, funnel: rows.map(of).filter((q) => q.length).map(mean), dust: of(foot), both: rows.map(([l, , r]) => (l < 0 || r < 0 ? 0 : Math.min(...of([l, r])))), twin: mean(of(gap)) < b * 0.6 ? b : 0, subs,
        parts: of([...two, ...small.flatMap((q) => q.n)]),
        // Whether nobody at all could see it is another question than whether everybody does, so here the rain takes away only half as much.
        most: Math.max(0, ...Array.from({ length: Math.min(dE.length, at.length / 2) }, (_, i) => (dE[i] * (1 + dim)) / 2)),
      };
    } };
  }
  clear: Clear | null = null;
  /** Keeps what was seen for a moment: lightning shows it for a blink, and he speaks of it then. */
  told(c: Clear) {
    const o = this.clear, old = o && c.t >= o.t && c.t - o.t < 1 ? o : null, k = old && old.t + 0.5 > c.t ? 0.8 : 0;
    const all = (q: Clear) => mean([...q.funnel, ...q.dust]), now = !old || !k || all(c) > all(old) * k;
    this.clear = !old ? c : { t: c.t, funnel: now ? c.funnel : old.funnel.map((q) => q * k), dust: now ? c.dust : old.dust.map((q) => q * k), both: now ? c.both : old.both.map((q) => q * k), twin: Math.max(c.twin, old.twin * k), subs: c.subs, parts: c.parts, most: Math.max(c.most, old.most * k) };
  }

  /** Whether the funnel, or the dust round its foot, is in front of a spot: the line to it runs a good way through them. */
  dusted(x: number, y: number, z: number) {
    const T = U.uTPos.value, c = this.cam.position, h = y - T.y, f = funnelAt(h, _f), dx = x - c.x, dz = z - c.z, d = hypot(dx, dz) || 1;
    // How far the line of sight runs inside a round column before it gets there.
    const deep = (r: number) => {
      const ox = c.x - f.x, oz = c.z - f.z, b = (ox * dx + oz * dz) / d, q = b * b - (ox * ox + oz * oz - r * r);
      return q <= 0 ? 0 : Math.max(0, Math.min(d, -b + Math.sqrt(q)) - Math.max(0, -b - Math.sqrt(q)));
    };
    return deep(f.r) >= 3 || this.throughDust(x, y, z) < CLEAR;
  }
  /** How much of a spot gets through the dust round the foot, 0..1: added up along the line to it by the shader's own recipe (`skirt` in atmos.glsl.ts), only without its billows. */
  throughDust(x: number, y: number, z: number) {
    const T = U.uTPos.value, S = U.uTShape.value, top = U.uTTop.value, R = U.uTR.value, c = this.cam.position, dx = x - c.x, dy = y - c.y, dz = z - c.z, l = hypot(hypot(dx, dz), dy), N = 24;
    let sum = 0;
    for (let i = 0; i < N; i++) {
      const t = (i + 0.5) / N, h = c.y + dy * t - T.y, up = h / S.w;
      if (up > 1) continue;
      const k = leanAt(Math.min(1, Math.max(0, h / R.z))), r = hypot(c.x + dx * t - T.x - top.x * k, c.z + dz * t - T.z - top.y * k) / (S.z * (0.72 + 0.55 * smooth(0, 1, up))), near = smooth(9, 70, l * t);
      sum += (1 - smooth(0.45, 0.95, r - 0.18 * smooth(30, 0, h))) * (1 - smooth(0.35, 1, up)) * near * near;
    }
    return Math.exp((-sum * l * 0.032 * R.w) / N);
  }
  /** Something in the air that can be made out: big enough, and neither inside the funnel or its dust nor behind them. */
  aloft(p: THREE.Vector3, long: number, px = 21) {
    // What has only just left the ground looks as if it stood there, seen from far away.
    return this.size(p.x, p.y, p.z, long) >= px && p.y - this.g.world.land.terrain(p.x, p.z) >= Math.max(4, this.cam.position.distanceTo(p) * 0.045) && this.shows(p.x, p.y, p.z) && !this.dusted(p.x, p.y, p.z);
  }
}
