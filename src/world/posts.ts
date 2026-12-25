import { clamp, hash2, hypot, SpatialHash } from '../core/math';
import type { Door, Structure } from './parts';
import type { World } from './world';

export type Folk = 'town' | 'home' | 'farm' | 'pump' | 'chaser' | 'crew';
/** Somewhere a person has a reason to be: by a shop door, on a porch, at a pump, beside their car. */
export interface Post {
  x: number; z: number;
  /** Height of the floor over the ground there. */
  up: number;
  /** Which way they face when there is nothing to look at, and what sort of person it is. */
  h: number;
  folk: Folk;
  s: Structure | null;
  /** Ways in from here, best first. */
  doors: Door[];
  /** The stretch of pavement it is on, from 1; 0 if none. People stroll along those. */
  walk: number;
  seat: boolean;
  /** Stands here with somebody. */
  mate: Post | null;
  taken: boolean;
}
export type Step = { x: number; z: number; up: number };

/** Pavements of Main Street, from one cross street to the next, and how high they stand. */
const BLOCKS = [[-228, -127], [-113, -8], [8, 113], [127, 228]], KERB = 0.217;
/** Middle of the clear strip people walk along, between the meters and the benches. */
const STRIP = 8.9;

/** Everywhere people can be, worked out from what stands in a place, and the way from there to safety. */
export class Posts {
  private readonly hash = new SpatialHash<Post>(64);
  readonly all: Post[] = [];

  constructor(private readonly w: World) {
    const town = w.structures.filter((s) => s.kind === 'shop' && s.door), cellars = w.structures.filter((s) => s.kind === 'cellar');
    for (const s of w.structures) {
      const d = s.door, k = s.colliders[0];
      if (s.kind === 'bench' && s.gives === 'bench') {
        // Benches face the street, two to a bench, with the nearest shop behind them.
        const near = town.filter((q) => Math.sign(q.z) === Math.sign(s.z)).sort((a, b) => Math.abs(a.x - s.x) - Math.abs(b.x - s.x)).slice(0, 2).map((q) => q.door!), a = this.add(s, -0.42, 0.03, 0, 0, 'town', near, null, true);
        this.add(s, 0.42, 0.03, 0, 0, 'town', near, a, true);
        continue;
      }
      if (!d || !k) continue;
      const at = (x: number, z: number, up: number, turn: number, folk: Folk, doors = [d], mate: Post | null = null) => this.add(s, x, z, up, turn, folk, doors, mate), F = k.hz, r = hash2(Math.round(s.x), Math.round(s.z));
      if (s.kind === 'shop') {
        // Where its door is, across the front.
        const q = d.way[0], dx = (q.x - s.x) * Math.cos(s.rot) - (q.z - s.z) * Math.sin(s.rot), side = dx > 0 ? -1 : 1;
        at(dx - 1.3 * side, F + 0.8, 0, 0, 'town');
        const a = at(dx + side * 2.2, F + 1.35, 0, 0.5 * side, 'town');
        at(dx + side * 3.3, F + 1.5, 0, -0.6 * side, 'town', [d], a);
        if (r > 0.45) { const b = at(-dx * 0.6 - 0.5, F + 2.3, 0, 0.7, 'town'); at(-dx * 0.6 + 0.6, F + 2.45, 0, -0.8, 'town', [d], b); }
        at(dx * 0.3 + side * 2.8, F + 4.95, 0, Math.PI, 'town');
      } else if (s.kind === 'house') {
        const farm = Math.max(Math.abs(s.x), Math.abs(s.z)) > 400, folk = farm ? 'farm' : 'home', porch = d.way.length > 3, x = this.across(s, d.way[0]), pit = cellars.find((c) => hypot(c.x - s.x, c.z - s.z) < 24)?.door, safe = pit ? [pit, d] : [d];
        if (porch) { const a = at(1.45, F + 1.55, 0.475, -0.2, folk); at(-1.35, F + 1.7, 0.475, 0.3, folk, [d], a); at(1.5, F + 3.7, 0, 0, folk); }
        else { at(x + 1.5, F + 1.7, 0, 0, folk); at(x - 1.4, F + 1.9, 0, 0.3, folk); }
        const a = at(x - 0.8, F + 5.6, 0, 0.2, folk, safe);
        at(x + 0.5, F + 5.9, 0, -0.4, folk, safe, a);
        if (farm) at(x + 3.4, F + 7.4, 0, 0, folk, safe);
      } else if (s.kind === 'gas') {
        for (const x of [-6, 0, 6]) for (const q of [-1, 1]) at(x + 1.25, 5 + q * 1.1, 0.1, -Math.PI / 2, 'pump');
        const a = at(2.6, -1.7, 0.1, 0.2, 'pump'); at(3.6, -1.5, 0.1, -0.5, 'pump', [d], a); at(-2.5, -1.6, 0.1, 0, 'pump');
      } else if (s.kind === 'church') {
        const a = at(-1.9, F + 4.6, 0, 0.4, 'home'); at(-0.9, F + 5.1, 0, -0.5, 'home', [d], a); at(2.3, F + 4.8, 0, -0.2, 'home');
      }
    }
    // Nobody stays in a mobile home for a tornado. They make for the nearest cellar, or somebody's house, or a ditch.
    for (const s of w.structures) if (s.kind === 'trailer') {
      const pit = cellars.filter((c) => hypot(c.x - s.x, c.z - s.z) < 90).sort((a, b) => hypot(a.x - s.x, a.z - s.z) - hypot(b.x - s.x, b.z - s.z))[0]?.door, out = pit ? [pit] : [], a = this.add(s, 2.9, 4.4, 0, 0.2, 'home', out);
      this.add(s, 1.8, 4.7, 0, -0.5, 'home', out, a);
      this.add(s, -2.6, 3.9, 0, 0, 'home', out);
    }
  }
  private across(s: Structure, p: { x: number; z: number }) { return (p.x - s.x) * Math.cos(s.rot) - (p.z - s.z) * Math.sin(s.rot); }

  /** `x` across and `z` out from the middle of `s`, `up` above the ground, `turn` from the way it faces. Nothing if something is in the way there. */
  private add(s: Structure, x: number, z: number, up: number, turn: number, folk: Folk, doors: Door[], mate: Post | null = null, seat = false): Post | null {
    const c = Math.cos(s.rot), n = Math.sin(s.rot), px = s.x + x * c + z * n, pz = s.z - x * n + z * c, on = this.w.land.roads.nearest(px, pz, 14);
    if ((!seat && !this.w.clear(px, pz, 0.42)) || (on && on.dist < on.road.half + 0.7)) return null;
    const p: Post = { x: px, z: pz, up: up || seat ? s.y + up - this.w.land.ground(px, pz) : this.w.kerb(px, pz), h: s.rot + turn, folk, s, doors, walk: this.block(px, pz), seat, mate, taken: false };
    if (mate) mate.mate = p;
    this.all.push(p);
    this.hash.add(px, pz, p);
    return p;
  }
  /** Posts within `r` metres. */
  near(x: number, z: number, r: number, f: (p: Post) => void) {
    this.hash.query(x, z, r, (p) => { if (hypot(p.x - x, p.z - z) < r) f(p); });
  }
  /** Which stretch of pavement a point is on, from 1, or 0. */
  block(x: number, z: number) {
    if (Math.abs(z) < 5.5 || Math.abs(z) > 12.6) return 0;
    const i = BLOCKS.findIndex(([a, b]) => x > a && x < b);
    return i < 0 ? 0 : (i + 1) * (z > 0 ? 1 : 2) + (z > 0 ? 0 : 4);
  }
  /** On along the pavement and then to the point, keeping out of the way of what stands on it. */
  along(x: number, z: number, to: Step, lane = 0): Step[] {
    const side = Math.sign(z), s = side * (STRIP + lane), up = KERB;
    if (Math.abs(to.x - x) < 1.6) return [to];
    // Into the strip at a slant, along it, and out again. Where a bench stands in the way of the slant, straight in or out instead.
    const d = Math.sign(to.x - x), free = (x0: number, z0: number, x1: number, z1: number) => { for (let k = 0.1; k < 0.9; k += 0.1) if (!this.w.clear(x0 + (x1 - x0) * k, z0 + (z1 - z0) * k, 0.3)) return false; return true; };
    let a = Math.min(Math.abs(to.x - x) * 0.4, 1 + Math.abs(z - s)), b = Math.min(Math.abs(to.x - x) * 0.4, 1 + Math.abs(to.z - s));
    if (!free(x, z, x + d * a, s)) a = 0.3;
    if (!free(to.x - d * b, s, to.x, to.z)) b = 0.3;
    return [{ x: x + d * a, z: s, up }, { x: to.x - d * b, z: s, up }, to];
  }
  /** The way from a point to the inside of a door. */
  to(x: number, z: number, d: Door, lane = 0): Step[] {
    const g = this.w.land, steps = d.way.map((p) => ({ x: p.x, z: p.z, up: p.y - g.ground(p.x, p.z) })), first = steps[0];
    if (this.block(x, z) && this.block(first.x, first.z)) return [...this.along(x, z, first, lane), ...steps.slice(1)];
    // Already past the first of them, on the porch say.
    if (steps.length > 2 && hypot(steps[1].x - x, steps[1].z - z) < hypot(first.x - steps[1].x, first.z - steps[1].z)) steps.shift();
    return [...this.round(x, z, steps[0]), ...steps];
  }
  /** The way from a point to another in a yard, or along the pavement. */
  way(x: number, z: number, to: Step, lane = 0): Step[] {
    return this.block(x, z) && this.block(x, z) === this.block(to.x, to.z) ? this.along(x, z, to, lane) : [...this.round(x, z, to), to];
  }
  /** Corners to go by so as not to walk through a house on the way. */
  private round(x: number, z: number, to: Step): Step[] {
    for (const s of this.w.around((x + to.x) / 2, (z + to.z) / 2, hypot(to.x - x, to.z - z) / 2 + 2)) for (const k of s.colliders) {
      if (k.mass < 1e5 || !k.hz) continue;
      const loc = (px: number, pz: number) => [(px - k.x) * k.c - (pz - k.z) * k.s, (px - k.x) * k.s + (pz - k.z) * k.c], front = s.kind === 'house' && s.door && s.door.way.length > 3 ? 2.6 : 0, [ax, az] = loc(x, z), [bx, bz] = loc(to.x, to.z), hx = k.hx + 0.5, z0 = -k.hz - 0.5, z1 = k.hz + 0.5 + front;
      const cuts = (ax: number, az: number, bx: number, bz: number) => {
        let t0 = 0, t1 = 1;
        for (const [p, q, lo, hi] of [[ax, bx - ax, -hx, hx], [az, bz - az, z0, z1]]) {
          if (Math.abs(q) < 1e-6) { if (p <= lo || p >= hi) return false; continue; }
          const u = (lo - p) / q, v = (hi - p) / q;
          t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v));
        }
        return t1 - t0 > 0.02;
      };
      if (!cuts(ax, az, bx, bz)) continue;
      const m = 0.35, C = [[-hx - m, z0 - m], [hx + m, z0 - m], [hx + m, z1 + m], [-hx - m, z1 + m]], back = ([u, v]: number[]) => ({ x: k.x + u * k.c + v * k.s, z: k.z - u * k.s + v * k.c, up: 0 });
      let best: number[][] | null = null, len = 1e9;
      for (let i = 0; i < 4; i++) for (const way of [[C[i]], [C[i], C[(i + 1) % 4]], [C[i], C[(i + 3) % 4]]]) {
        const pts = [[ax, az], ...way, [bx, bz]];
        let l = 0, ok = true;
        for (let j = 1; j < pts.length && ok; j++) { l += hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]); ok = !cuts(pts[j - 1][0], pts[j - 1][1], pts[j][0], pts[j][1]); }
        if (ok && l < len) { len = l; best = way; }
      }
      if (best) return best.map(back);
    }
    return [];
  }
}
/** How high Main Street's pavement stands over the ground at a point. */
export const kerbAt = (x: number, z: number) => {
  const a = Math.abs(z);
  return a > 5.48 && a < 12.55 && BLOCKS.some(([p, q]) => x > p && x < q) ? KERB * clamp((a - 5.48) / 0.06, 0, 1) : 0;
};
