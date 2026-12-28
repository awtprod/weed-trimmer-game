import * as THREE from 'three';
import { clamp, hypot, lerp, sat, smooth, spring, wrapAngle } from '../core/math';
import { Gait } from '../render/fine';
import { U } from '../storm/shared';
import { Act, Extras } from '../chars/extras';
import { FOLK } from '../core/assets';
import type { Truck } from '../vehicle/physics';
import { windAt } from '../world/debris';
import { gustAt } from '../world/sway';
import type { Door } from '../world/parts';
import type { Folk, Post, Posts, Step } from '../world/posts';
import type { World } from '../world/world';
import type { Car, Traffic } from './population';

const _w = new THREE.Vector3(), _v = new THREE.Vector3(), _e = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0);

/** The trooper and the firefighter: they wave people on instead of filming. */
export const TROOPER = 12;
const CREW = new Set([TROOPER, 13]);
const PER = 6, SOULS = 52;
/** Who turns up where, so that everybody looks like they are from there. */
const CAST: Record<Folk, number[]> = { town: [0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 14, 15], home: [1, 6, 9, 10, 11, 0, 8, 14], farm: [4, 0, 7, 1, 9], pump: [0, 7, 14, 2, 9, 15], chaser: [2, 5, 7, 8, 14, 15, 9], crew: [TROOPER, 13] };

type Role = 'film' | 'photo' | 'call' | 'look' | 'nervous' | 'talk' | 'listen' | 'point' | 'wave' | 'cheer' | 'wait' | 'text' | 'sit';
/** What people do where they stand: with nothing going on, with a tornado to look at, and with a wall in the way of it. */
const IDLE: [Role, number][] = [['wait', 0.3], ['text', 0.28], ['call', 0.14], ['look', 0.28]];
const WATCH: [Role, number][] = [['film', 0.36], ['look', 0.21], ['nervous', 0.14], ['photo', 0.11], ['point', 0.08], ['call', 0.08], ['wait', 0.02]];
const BLIND: [Role, number][] = [['call', 0.32], ['text', 0.16], ['nervous', 0.34], ['wait', 0.18]];
const deal = (t: [Role, number][]) => {
  let x = Math.random();
  for (const [r, w] of t) if ((x -= w) < 0) return r;
  return t[0][0];
};
/** Those done facing the storm. The rest face the street, or whoever they are talking to. */
const AT_IT = new Set<Role>(['film', 'photo', 'look', 'nervous', 'point']);

/** stand: where they have a reason to be. walk: from there to the next such place. in: for a door, home or to safety. out: come out of one. car: back to their car. down: to the lowest spot near, and flat on the ground there. leap: out of the truck's way. */
type Mode = 'stand' | 'walk' | 'in' | 'out' | 'car' | 'down' | 'leap';
interface Soul {
  on: boolean; who: number; p: THREE.Vector3; h: number; size: number; mode: Mode;
  /** Behind a door or in a car. */
  inside: boolean;
  /** How fast it goes, the pace of this one compared with others, and how high the floor is over the ground. */
  speed: number; tempo: number; up: number;
  /** What it does here and until when, whether it has to do just that, and whether something stands between it and the storm. */
  role: Role; roleT: number; fixed: boolean; blind: boolean;
  /** How long it can stand to look at a tornado, 0..1, how much farther off it has to go because the way is long, and how long it takes to believe it. */
  nerve: number; far: number; late: number;
  post: Post | null; mate: Soul | null; car: Car | null; seat: number; door: Door | null; knocked: boolean;
  /** The way, how far along it is, which points of it are a doorway and have to be met to the letter, where the present leg began, and how much of it is left. */
  path: Step[]; at: number; tight: [number, number]; from: Step; rest: number;
  /** Clocks: in this mode, stood still by a gust, making no headway, let through what is in the way. */
  t: number; stall: number; stuck: number; ghost: number;
  /** Turning on the spot. */
  turn: { act: 'turnL' | 'turnR'; h: number; by: number; t: number } | null;
  /** The wind on it, and how far it leans into that, both as world directions. */
  gx: number; gz: number; lx: { x: number; v: number }; lz: { x: number; v: number };
  roll: number; v: THREE.Vector3;
  /** The picture: act, clock, the pose it came from and how far it is past that. */
  act: Act; secs: number; pose: number; fade: number; rate: number; f: THREE.Vector4; gait: Gait;
}
const idle = (): Soul => ({
  on: false, who: 0, p: new THREE.Vector3(), h: 0, size: 1, mode: 'stand', inside: false, speed: 0, tempo: 1, up: 0, role: 'wait', roleT: 0, fixed: false, blind: false, nerve: 0.5, far: 0, late: 1, post: null, mate: null, car: null, seat: 0, door: null, knocked: false,
  path: [], at: 0, tight: [0, 0], from: { x: 0, z: 0, up: 0 }, rest: 0, t: 0, stall: 0, stuck: 0, ghost: 0, turn: null, gx: 0, gz: 0, lx: { x: 0, v: 0 }, lz: { x: 0, v: 0 }, roll: 0, v: new THREE.Vector3(),
  act: 'wait', secs: 0, pose: 0, fade: 1, rate: 1, f: new THREE.Vector4(), gait: new Gait(),
});

/**
 * Townspeople, farmers and chasers. Everybody is somewhere for a reason: at a shop door, on a porch, beside the car they came in. They stroll along the pavement and never
 * down the road. When the storm comes close they run for the door or the cellar they know, or for their car, and whoever is caught in the open lies down flat in the lowest
 * place around, as they should. They always leap clear of the truck in time.
 */
export class Crowd {
  readonly group = new THREE.Group();
  private cast: Extras[] = [];
  private folk = Array.from({ length: SOULS }, idle);
  private busy = new Int32Array(FOLK);
  /** Doors that are open or about to be. */
  private doors = new Set<Door>();
  private posts: Posts | null = null;
  private time = 0;
  /** Edge of the core, metres from its middle, or below zero with no tornado on the ground. */
  private rim = -1;
  onScream: (p: THREE.Vector3) => void = () => {};

  constructor(private world: World, private traffic: Traffic, private low: boolean, private msaa = false) {}
  init() {
    if (this.cast.length) return;
    this.cast = Array.from({ length: FOLK }, (_, i) => new Extras(i, PER, this.low, this.msaa));
    for (const h of this.cast) this.group.add(h.group);
  }
  clear() {
    for (const f of this.folk) if (f.on) this.drop(f);
    for (const d of this.doors) this.shut(d);
    this.doors.clear();
    this.busy.fill(0);
    for (const h of this.cast) { h.begin(); h.flush(false); }
  }
  /** Another place has other posts and other doors. */
  private arrive() { if (this.posts !== this.world.posts) { this.posts = this.world.posts; this.doors.clear(); } }
  private shut(d: Door) {
    d.open = d.busy = 0;
    // Doors of a place that is no longer there are nobody's business.
    if (this.posts === this.world.posts) this.world.swing(d, 0);
  }

  // Coming and going ------------------------------------------------------------------------------------------------------------------------------------------------

  /** Somebody at a post. With `door`, they come out of it first. */
  private put(post: Post, who = -1, door: Door | null = null): Soul | null {
    if (!this.cast.length || post.taken) return null;
    const f = this.folk.find((q) => !q.on);
    // Somebody may still be there, about to walk off.
    if (!f || (!door && this.folk.some((q) => q.on && hypot(q.p.x - post.x, q.p.z - post.z) < 0.6))) return null;
    if (who < 0) {
      // Whoever is seen least just now, and nobody who looks like the one next to them.
      let best = 1e9;
      for (const i of CAST[post.folk]) {
        const s = this.busy[i] + Math.random() * 0.9 + (this.folk.some((q) => q.on && q.who === i && hypot(q.p.x - post.x, q.p.z - post.z) < 16) ? 3 : 0);
        if (s < best) { best = s; who = i; }
      }
    }
    if (this.busy[who] >= PER) return null;
    this.busy[who]++;
    post.taken = true;
    const r = Math.random, L = this.world.land;
    Object.assign(f, { on: true, who, post, h: post.h, mode: 'stand', inside: false, speed: 0, tempo: 0.93 + r() * 0.14, size: 0.95 + r() * 0.1, up: post.up, nerve: r(), late: 0.15 + r() * 1.1, mate: null, car: null, door: null, knocked: false, fixed: false, t: 0, stall: 0, stuck: 0, ghost: 0, turn: null, gx: 0, gz: 0, roll: 0, rate: 1, fade: 1, secs: r() * 12, roleT: 0 });
    f.lx.x = f.lx.v = f.lz.x = f.lz.v = 0;
    f.p.set(post.x, L.ground(post.x, post.z) + post.up, post.z);
    const d = post.doors[0];
    f.far = d ? hypot(d.way[0].x - post.x, d.way[0].z - post.z) * 3.4 : 30;
    f.blind = !this.sees(f);
    this.settle(f, this.edge(f));
    f.act = f.role;
    if (door) {
      const way = door.way.map((p) => ({ x: p.x, z: p.z, up: p.y - L.ground(p.x, p.z) })).reverse(), a = way[way.length - 1];
      f.p.set(way[0].x, door.way[door.way.length - 1].y, way[0].z);
      f.up = way[0].up;
      f.h = Math.atan2(way[1].x - way[0].x, way[1].z - way[0].z);
      const to = { x: post.x, z: post.z, up: post.up };
      // From the porch it is one step, from the yard there may be a corner to go round.
      this.go(f, 'out', post.up > 0.4 ? [way[1], to] : [...way.slice(1), ...this.world.posts.way(a.x, a.z, to, this.lane(f, post.x - a.x))], door);
      f.tight = [0, post.up > 0.4 ? 1 : way.length - 1];
      f.inside = true;
      this.knock(f);
    }
    return f;
  }
  /** Somebody out in the open: a trooper at a roadblock, or whoever a test needs. */
  add(x: number, z: number, who = -1) {
    return this.put({ x, z, up: this.world.kerb(x, z), h: Math.random() * 6.28, folk: CREW.has(who) ? 'crew' : 'chaser', s: null, doors: [], walk: 0, seat: false, mate: null, taken: false }, who);
  }
  /** How many people are out of doors within reach of a spot. */
  near(x: number, z: number, r: number, but: (p: THREE.Vector3) => boolean = () => true) {
    return this.folk.reduce((n, f) => n + (f.on && !f.inside && hypot(f.p.x - x, f.p.z - z) < r && but(f.p) ? 1 : 0), 0);
  }
  private leave(f: Soul) {
    if (f.post) f.post.taken = false;
    f.post = null;
  }
  private drop(f: Soul) {
    this.leave(f);
    this.release(f);
    if (f.mate) f.mate.mate = null;
    f.mate = null;
    if (f.car && --f.car.men === 0 && f.inside) this.off(f.car);
    f.car = null;
    f.on = false;
    this.busy[f.who]--;
  }
  /** Everyone is in: away. */
  private off(c: Car) { if (c.on && c.state === 'parked') c.off = true; }
  private knock(f: Soul) {
    if (f.knocked || !f.door) return;
    f.knocked = true;
    f.door.busy++;
    this.doors.add(f.door);
  }
  private release(f: Soul) {
    if (f.knocked && f.door) f.door.busy = Math.max(0, f.door.busy - 1);
    f.knocked = false;
    f.door = null;
  }

  /** The people who came in a car that stands on the shoulder: up to three chasers, a trooper, a reporter with a camera. They keep to the side away from the traffic. */
  private crew(c: Car) {
    const L = this.world.land, a = L.roads.at(c.road!, c.s), side = Math.sign(c.lane) || 1, W = c.model.wid, E = c.model.len / 2, sn = Math.sin(c.heading), cs = Math.cos(c.heading), out = -a.tz * side * cs - a.tx * side * sn > 0 ? 1 : -1;
    // `x` from the middle of the car toward the field, `z` toward its nose.
    const at = (x: number, z: number, who = -1) => {
      const px = c.p.x + cs * out * x + sn * z, pz = c.p.z - sn * out * x + cs * z, rd = L.roads.nearest(px, pz, 14);
      if ((rd && rd.dist < rd.road.half + 0.5) || !this.world.clear(px, pz, 0.45)) return null;
      const f = this.put({ x: px, z: pz, up: 0, h: Math.atan2(U.uTPos.value.x - px, U.uTPos.value.z - pz), folk: who === TROOPER ? 'crew' : 'chaser', s: null, doors: [], walk: 0, seat: false, mate: null, taken: false }, who);
      if (!f) return null;
      f.car = c;
      f.seat = c.men++;
      f.far = 24;
      return f;
    };
    c.men = 0;
    if (c.kind === 'news') {
      const talker = at(1.35, -E - 3.1, 3), lens = at(1.2, -E - 0.9, [2, 14, 8][Math.floor(Math.random() * 3)]);
      if (talker && lens) {
        talker.mate = lens; lens.mate = talker;
        talker.fixed = lens.fixed = true;
        talker.role = talker.act = 'talk'; lens.role = lens.act = 'film';
        lens.nerve = talker.nerve = Math.max(0.55, talker.nerve);
      }
      return;
    }
    if (c.kind === 'police') return void at(1.3, -E - 1, TROOPER);
    const spots = [[W + 0.8, 0.5], [1.3, -E - 1], [W + 0.95, -1.35], [W + 2.1, -0.4], [1.3, E + 1]], most = c.kind === 'tour' ? 4 : 1 + Math.floor(Math.random() * 2.6);
    for (const [x, z] of spots) if (c.men < most && (c.men === 0 || Math.random() < 0.8)) at(x + Math.random() * 0.15, z + (Math.random() - 0.5) * 0.2);
  }

  /** Fills the places along the way with people, out of sight or far enough off, and lets go of those left behind. */
  populate(at: THREE.Vector3, dx: number, dz: number, cam: THREE.PerspectiveCamera, town: boolean, unseen = false) {
    if (!this.cast.length) return;
    this.arrive();
    let n = 0;
    for (const f of this.folk) if (f.on) { if (hypot(f.p.x - at.x, f.p.z - at.z) > 330) this.drop(f); else n++; }
    const most = this.low ? (town ? 18 : 10) : (town ? 38 : 18), l = hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
    cam.getWorldDirection(_e);
    // Kept apart: placing somebody makes use of _e.
    const ex = _e.x, ez = _e.z;
    /** Whether somebody can turn up there without being seen to: a long way off in the picture, closer behind it. */
    const hidden = (x: number, z: number) => { const cx = x - cam.position.x, cz = z - cam.position.z, d = hypot(cx, cz) || 1; return d > ((cx * ex + cz * ez) / d > 0.45 ? 115 : 34); };
    for (const c of this.traffic.cars) {
      if (!c.on || c.men >= 0 || c.state !== 'parked' || c.spot || !c.road || n > most + 6) continue;
      const d = hypot(c.p.x - at.x, c.p.z - at.z);
      if (d > 290 || !(unseen || hidden(c.p.x, c.p.z)) || Math.abs(c.lane) < c.road.half + 0.8 || this.rimTo(c.p.x, c.p.z) < 150) continue;
      this.crew(c);
      n += Math.max(0, c.men);
    }
    if (n >= most) return;
    const picks: { p: Post; door: Door | null; k: number }[] = [];
    this.world.posts.near(at.x + ux * 60, at.z + uz * 60, 250, (p) => {
      if (p.taken) return;
      const x = p.x - at.x, z = p.z - at.z, al = x * ux + z * uz, la = Math.abs(x * uz - z * ux), d = hypot(x, z);
      if (al < -70 || la > 130 || d > 285) return;
      const far = this.rimTo(p.x, p.z), hid = hidden(p.x, p.z);
      // Nearer than that they have to come out of a door, and only while there is no reason to stay in.
      if (far < (hid ? 95 : 260) || (!hid && (d < 22 || !p.doors.length || p.seat || far < 400)) || (p.seat && far < 1300)) return;
      if (!hid && hypot(p.doors[0].way[0].x - p.x, p.doors[0].way[0].z - p.z) > 9) return;
      const k = Math.random() / (1 + la / 40) / (hid ? 1 : 3);
      picks.push({ p, door: hid ? null : p.doors[0], k });
    });
    picks.sort((a, b) => b.k - a.k);
    let left = Math.min(town ? 5 : 2, most - n);
    for (const { p, door } of picks) {
      if (left <= 0) break;
      if (p.taken) continue;
      windAt(p.x, p.up + this.world.land.ground(p.x, p.z) + 1.2, p.z, _w);
      if (hypot(_w.x, _w.z) > 25) continue;
      const a = this.put(p, -1, door);
      if (!a) continue;
      left--;
      if (door) continue;
      if (p.mate && !p.mate.taken && Math.random() < 0.8) {
        const b = this.put(p.mate);
        if (b) { a.mate = b; b.mate = a; b.nerve = clamp(a.nerve + (Math.random() - 0.5) * 0.2, 0, 1); this.settle(a, this.edge(a)); a.act = a.role; b.act = b.role; left--; }
      } else if (Math.random() < 0.3 && this.edge(a) > 700) this.stroll(a);
    }
  }

  // What they make of the storm ---------------------------------------------------------------------------------------------------------------------------------------

  private rimTo(x: number, z: number) { return this.rim < 0 ? 1e4 : hypot(x - U.uTPos.value.x, z - U.uTPos.value.z) - this.rim; }
  private edge(f: Soul) { return this.rimTo(f.p.x, f.p.z); }
  /** Whether there is a view of the storm, over the roofs, from where it stands. */
  private sees(f: Soul) {
    const t = U.uTPos.value, d = hypot(t.x - f.p.x, t.z - f.p.z) || 1;
    _v.set(f.p.x, f.p.y + 1.6, f.p.z);
    return this.world.sight(_v, _e.copy(_v).add(_w.set(((t.x - f.p.x) / d) * 9, 3.6, ((t.z - f.p.z) / d) * 9)), 0.1) >= 1;
  }
  /** Finds something to do for a while. */
  private settle(f: Soul, edge: number) {
    const calm = edge > 2400, m = f.mate, r = Math.random();
    f.roleT = 6 + Math.random() * 9;
    if (f.fixed) return;
    if (CREW.has(f.who)) f.role = r < 0.7 ? 'wave' : 'look';
    else if (f.post?.seat && edge > 1100) f.role = 'sit';
    else if (m && m.mode === 'stand' && edge > 380 && (calm || r < 0.4)) {
      // One talks, the other listens, and then the other way about.
      f.role = f.role === 'talk' ? 'listen' : 'talk';
      m.role = f.role === 'talk' ? 'listen' : 'talk';
      m.roleT = f.roleT + 0.3;
    } else f.role = deal(calm ? IDLE : f.blind ? BLIND : WATCH);
  }
  /** Off to somewhere else close by: along the pavement, or across the yard. */
  private stroll(f: Soul): boolean {
    const a = f.post;
    if (!a || f.fixed || f.car || f.mate || (!a.walk && !a.s)) return false;
    const free: Post[] = [];
    this.world.posts.near(f.p.x, f.p.z, a.walk ? 80 : 16, (p) => {
      if (!p.taken && !p.seat && p.folk === a.folk && (a.walk ? p.walk === a.walk : p.s === a.s) && hypot(p.x - f.p.x, p.z - f.p.z) > (a.walk ? 9 : 2)) free.push(p);
    });
    if (!free.length) return false;
    const p = free[Math.floor(Math.random() * free.length)];
    this.leave(f);
    f.post = p;
    p.taken = true;
    const up = this.up(f);
    this.go(f, 'walk', [...up, ...this.world.posts.way(up[0]?.x ?? f.p.x, up[0]?.z ?? f.p.z, { x: p.x, z: p.z, up: p.up }, this.lane(f, p.x - f.p.x))]);
    return true;
  }
  /** Off the bench first, if that is where they are. */
  private up(f: Soul): Step[] { return f.act === 'sit' ? [{ x: f.p.x + Math.sin(f.h) * 0.62, z: f.p.z + Math.cos(f.h) * 0.62, up: f.up }] : []; }
  /** Keeps to the right on the pavement, more or less. */
  private lane(f: Soul, dx: number) { return Math.sign(f.p.z) * Math.sign(dx) * 0.36 + (f.tempo - 1) * 2; }
  private go(f: Soul, mode: Mode, path: Step[], door: Door | null = null) {
    this.release(f);
    f.mode = mode;
    f.path = path;
    f.at = 0;
    f.from = { x: f.p.x, z: f.p.z, up: f.up };
    f.door = door;
    f.tight = door ? [path.length - door.way.length, path.length] : [0, 0];
    f.t = f.stuck = f.ghost = 0;
    f.rest = 1e3;
    f.turn = null;
  }
  /** Time to go. To the car, to a door, or flat on the ground. */
  private flee(f: Soul, edge: number) {
    const p = this.world.posts, c = f.car;
    let doors = f.post?.doors ?? [];
    // Not where they belong just now: whatever door there is.
    if (!doors.length && !c) { let best = 26; p.near(f.p.x, f.p.z, best, (q) => { const d = hypot(q.x - f.p.x, q.z - f.p.z); if (q.doors.length && d < best) { best = d; doors = q.doors; } }); }
    if (f.mate?.mode === 'stand') f.mate.late = Math.min(f.mate.late, 0.15 + Math.random() * 0.5), (f.mate.nerve = 0);
    if (f.mate) { f.mate.mate = null; f.mate = null; }
    f.fixed = false;
    // The rest of the car mostly go when one goes. Now and then somebody wants just one more shot.
    if (c) for (const o of this.folk) if (o !== f && o.on && o.car === c && o.mode === 'stand' && Math.random() < 0.8) { o.nerve = 0; o.late = Math.min(o.late, 0.2 + Math.random() * 0.9); }
    // Fear is catching.
    for (const o of this.folk) if (o !== f && o.on && o.mode === 'stand' && !o.fixed && hypot(o.p.x - f.p.x, o.p.z - f.p.z) < 7) o.nerve = Math.max(0, o.nerve - 0.3);
    // How long there is before the wind takes the ground from under them. A car is no place to be if there is no time left to drive off in it.
    const left = Math.max(1.5, edge / 17);
    if (c && this.waits(f, c) && edge > 62) {
      const x = this.beside(c, f.seat);
      this.leave(f);
      return this.go(f, 'car', [{ ...x, up: 0 }]);
    }
    for (const d of doors) {
      if (d.s.alive < d.s.parts.length * 0.45) continue;
      const up = this.up(f), way = [...up, ...p.to(up[0]?.x ?? f.p.x, up[0]?.z ?? f.p.z, d, this.lane(f, d.way[0].x - f.p.x))];
      let l = 0, x = f.p.x, z = f.p.z;
      for (const q of way) { l += hypot(q.x - x, q.z - z); x = q.x; z = q.z; }
      if (l / 4.6 > left + 1.5) continue;
      this.leave(f);
      return this.go(f, 'in', way, d);
    }
    this.lie(f);
  }
  /** Whether its car is still where it was left, with the wheels on the ground. */
  private waits(f: Soul, c: Car) { return c.on && c.state === 'parked' && !c.off && hypot(c.p.x - f.p.x, c.p.z - f.p.z) < 40; }
  /** Beside a door of a car, on the side away from the road. */
  private beside(c: Car, seat: number) {
    const a = this.world.land.roads.at(c.road!, c.s), side = Math.sign(c.lane) || 1, sn = Math.sin(c.heading), cs = Math.cos(c.heading), out = -a.tz * side * cs - a.tx * side * sn > 0 ? 1 : -1, x = c.model.wid + 0.42, z = seat % 2 ? -0.75 : 0.35;
    return { x: c.p.x + cs * out * x + sn * z, z: c.p.z - sn * out * x + cs * z };
  }
  /** The lowest place near that is not the road and has room to lie down in. */
  private lie(f: Soul) {
    const L = this.world.land, t = U.uTPos.value, a0 = Math.atan2(f.p.x - t.x, f.p.z - t.z), y0 = L.ground(f.p.x, f.p.z);
    let best = 1e9, x = f.p.x, z = f.p.z;
    for (let i = 0; i < 22; i++) {
      const a = a0 + ((i % 2 ? 1 : -1) * (i >> 1) * 6.283) / 22, d = i === 0 ? 0 : 3 + ((i * 7) % 10), px = f.p.x + Math.sin(a) * d, pz = f.p.z + Math.cos(a) * d, rd = L.roads.nearest(px, pz, 16);
      if ((rd && rd.dist < rd.road.half + 2) || !this.world.clear(px, pz, 0.9) || this.folk.some((o) => o !== f && o.on && hypot(o.p.x - px, o.p.z - pz) < 2 && o.mode === 'down')) continue;
      // Not across the road to get there.
      const mid = L.roads.nearest((px + f.p.x) / 2, (pz + f.p.z) / 2, 12), k = (L.ground(px, pz) - y0) * 7 + d * 0.16 + (mid && mid.dist < mid.road.half ? 9 : 0) + Math.random() * 0.4;
      if (k < best) { best = k; x = px; z = pz; }
    }
    this.leave(f);
    this.go(f, 'down', this.world.posts.way(f.p.x, f.p.z, { x, z, up: this.world.kerb(x, z) }));
  }

  // Getting about ------------------------------------------------------------------------------------------------------------------------------------------------------

  private play(f: Soul, act: Act, fade = 0) {
    if (f.act === act) return;
    f.pose = f.f.z < 0.5 ? f.f.x : f.f.y;
    f.fade = fade;
    // Steps go on from the foot they were on, gestures start from their beginning.
    const c = this.cast[f.who], gait = c.pace(act) > 0;
    f.secs = gait ? ((f.secs / c.secs(f.act)) % 1) * c.secs(act) : act === 'brace' || act === 'cover' || act === 'crouch' ? Math.random() * 2 : 0;
    f.act = act;
  }
  /** Turns to a direction. A small way by easing round, a long way on the feet. */
  private face(f: Soul, want: number, dt: number, quick = false) {
    const c = this.cast[f.who], off = wrapAngle(want - f.h);
    if (f.turn && !quick) {
      const t = f.turn;
      t.t += dt * 1.35 * f.tempo;
      f.h = t.h + t.by * c.round(t.act, t.t);
      this.play(f, t.act);
      f.secs = Math.min(t.t, c.secs(t.act) * 0.995);
      if (t.t >= c.secs(t.act)) f.turn = null;
      return false;
    }
    f.turn = null;
    if (quick) f.h += clamp(off, -1.1, 1.1) * (1 - Math.exp(-6 * dt));
    else if (Math.abs(off) > 0.62) {
      const act = off > 0 ? 'turnL' : 'turnR';
      f.turn = { act, h: f.h, by: clamp(off, -2.1, 2.1), t: 0 };
    } else if (Math.abs(off) > 0.14) f.h += clamp(off, -0.6, 0.6) * (1 - Math.exp(-1.1 * dt));
    return Math.abs(off) < 0.62;
  }
  /** Puts it at the right height on the present leg of its way. */
  private rise(f: Soul, dt: number) {
    const to = f.path[f.at], a = f.from, l = to ? hypot(to.x - a.x, to.z - a.z) : 0;
    if (to) f.up = l < 0.05 ? to.up : lerp(a.up, to.up, sat(1 - hypot(to.x - f.p.x, to.z - f.p.z) / l));
    const y = this.world.land.ground(f.p.x, f.p.z) + f.up;
    f.p.y += clamp(y - f.p.y, -5 * dt, 5 * dt);
  }
  /** On along its way at up to `top` metres a second. True once there. */
  private step(f: Soul, top: number, dt: number, rush: boolean): boolean {
    const n = f.path.length;
    if (f.at >= n) return true;
    const to = f.path[f.at], dx = to.x - f.p.x, dz = to.z - f.p.z, d = hypot(dx, dz), strict = f.at >= f.tight[0] && f.at < f.tight[1], off = wrapAngle(Math.atan2(dx, dz) - f.h);
    // Reached, or gone by.
    if (d < (strict ? 0.2 : f.at === n - 1 ? 0.16 : 0.3 + f.speed * 0.17) || (d < 0.9 && (to.x - f.from.x) * dx + (to.z - f.from.z) * dz < 0)) {
      f.from = { x: to.x, z: to.z, up: to.up };
      f.up = to.up;
      f.stuck = 0;
      return ++f.at >= n;
    }
    if (!rush && f.speed < 0.25 && (f.turn || Math.abs(off) > 0.9)) { this.face(f, Math.atan2(dx, dz), dt); this.rise(f, dt); return false; }
    f.turn = null;
    let rest = d;
    for (let i = f.at + 1; i < n; i++) rest += hypot(f.path[i].x - f.path[i - 1].x, f.path[i].z - f.path[i - 1].z);
    f.rest = rest;
    let v = top * f.tempo * (1 - 0.82 * sat((Math.abs(off) - 0.3) / 1.2)), veer = 0;
    if (f.mode !== 'in') v = Math.min(v, Math.sqrt(4.4 * Math.max(0, rest - 0.05)) + 0.15);
    else if (f.door) {
      // The door has to be open by the time they get to it.
      const w = f.door.way, a = w[w.length - 1], b = w[w.length - 2], out = rest - hypot(a.x - b.x, a.z - b.z);
      if (out < Math.max(1.6, f.speed * 0.95)) this.knock(f);
      if (f.door.open < 0.6 && !f.inside) v = Math.min(v, Math.sqrt(12 * Math.max(0, out - 0.75)));
      if (f.at === n - 1) f.inside = true;
    }
    // Round others, and not into the back of them.
    const sn = Math.sin(f.h), cs = Math.cos(f.h);
    for (const o of this.folk) {
      if (o === f || !o.on || o.inside || f.ghost > 0) continue;
      const x = o.p.x - f.p.x, z = o.p.z - f.p.z;
      if (Math.abs(x) > 2.4 || Math.abs(z) > 2.4) continue;
      const al = x * sn + z * cs, si = x * cs - z * sn, l = hypot(x, z);
      if (al > 0 && al < 2.1 && Math.abs(si) < 0.62) {
        // At a door or a car whoever is nearer goes first. In a doorway nobody goes round anybody.
        const same = o.speed > 0.3 ? Math.cos(o.h - f.h) : 0, line = o.mode === f.mode && ((f.door && o.door === f.door) || (f.car && o.car === f.car)), first = !line || o.rest < f.rest;
        if ((same > 0.5 || line) && first) v = Math.min(v, Math.max(0, o.speed + (al - 0.75) * 1.4)); else if (!strict && !line) veer -= (Math.sign(si) || 1) * (0.62 - Math.abs(si)) * (2.4 - al) * 0.9;
      }
      if (l < 0.5 && l > 1e-3) { const k = (0.5 - l) / l; f.p.x -= x * k * 0.5; f.p.z -= z * k * 0.5; }
    }
    // Running into the wind is slow going, and now and then a gust stops them where they are.
    const head = -(f.gx * sn + f.gz * cs), gale = hypot(f.gx, f.gz);
    v *= 1 - 0.42 * sat((head - 8) / 18);
    if (f.stall > 0) { f.stall -= dt; v *= 0.12; } else if (gale > 19 && !f.inside && Math.random() < dt * (gale - 19) * 0.05) f.stall = 0.35 + Math.random() * 0.5;
    f.speed = v > f.speed ? Math.min(v, f.speed + (rush ? 4.6 : 2.1) * dt) : Math.max(v, f.speed - (rush ? 11 : 3.6) * dt);
    const turn = clamp((off + (strict ? 0 : veer)) * 7, -1, 1) * Math.min(rush ? 5.4 : 3, Math.abs(off + veer) * 7);
    f.h = wrapAngle(f.h + clamp(turn, -5.4, 5.4) * dt);
    const x0 = f.p.x, z0 = f.p.z;
    f.p.x += Math.sin(f.h) * f.speed * dt;
    f.p.z += Math.cos(f.h) * f.speed * dt;
    if (!strict && f.ghost <= 0) { this.world.shove(f.p, 0.26); this.around(f); } else f.ghost -= dt;
    // No headway for a second and a half: whatever it is, step over it.
    const went = ((f.p.x - x0) * dx + (f.p.z - z0) * dz) / (d || 1);
    f.stuck = went < Math.max(f.speed, rush && f.stall <= 0 ? 0.4 : 0) * dt * 0.3 ? f.stuck + dt : Math.max(0, f.stuck - dt * 2);
    if (f.stuck > 1.2) { f.stuck = 0; f.ghost = 0.9; }
    this.rise(f, dt);
    return false;
  }
  /** Keeps out of cars. */
  private around(f: Soul) {
    for (const c of this.traffic.cars) {
      if (!c.on || c.ride || Math.abs(c.p.y - f.p.y) > 2 || Math.abs(c.p.x - f.p.x) > 9 || Math.abs(c.p.z - f.p.z) > 9) continue;
      const s = Math.sin(c.heading), k = Math.cos(c.heading), x = f.p.x - c.p.x, z = f.p.z - c.p.z, W = c.model.wid + 0.24, E = c.model.len / 2 + 0.26;
      let u = x * k - z * s, v = x * s + z * k;
      if (Math.abs(u) > W || Math.abs(v) > E) continue;
      if (W - Math.abs(u) < E - Math.abs(v)) u = (Math.sign(u) || 1) * W; else v = (Math.sign(v) || 1) * E;
      f.p.x = c.p.x + u * k + v * s;
      f.p.z = c.p.z - u * s + v * k;
    }
  }
  /** Feet that fit the speed. */
  private stride(f: Soul) {
    const v = f.speed / f.size, a = f.act, head = Math.abs(f.gx * Math.sin(f.h) + f.gz * Math.cos(f.h)), hard = hypot(f.gx, f.gz) > 14 || head > 11;
    if (f.turn) return;
    if (v < 0.1) return void this.play(f, f.stall > 0 && hypot(f.gx, f.gz) > 17 ? 'brace' : f.mode === 'in' || f.mode === 'out' ? 'wait' : f.role === 'sit' ? 'wait' : f.role);
    // A little beyond where the next gait begins before changing to it, or they would dither.
    const lim = (x: number, below: Act[]) => x * (below.includes(a) ? 1.12 : 0.9);
    const act: Act = v < lim(1.02, ['stroll', 'stagger']) ? (hard ? 'stagger' : 'stroll') : v < lim(2.1, ['stroll', 'stagger', 'walk']) ? (hard && v < 1.7 ? 'stagger' : 'walk') : v < lim(4.5, ['stroll', 'stagger', 'walk', 'run']) ? 'run' : 'sprint';
    this.play(f, act);
    f.rate = clamp(v / this.cast[f.who].pace(act), 0.5, 1.75);
  }
  private leapt(f: Soul, truck: Truck) {
    const dx = f.p.x - truck.p.x, dz = f.p.z - truck.p.z, vx = truck.v.x, vz = truck.v.z, vv = vx * vx + vz * vz;
    if (vv < 9 || hypot(dx, dz) > 45) return false;
    const t = (dx * vx + dz * vz) / vv;
    if (t < -0.05 || t > 0.95) return false;
    const l = Math.sqrt(vv), skew = Math.abs(Math.sin(truck.heading) * vz - Math.cos(truck.heading) * vx) / l, mx = dx - vx * t, mz = dz - vz * t;
    if (hypot(mx, mz) > 1.75 + 1.4 * skew) return false;
    // Sideways, away from the truck's line, unless there is a wall there.
    let side = Math.sign(dx * vz - dz * vx) || 1;
    if (!this.world.clear(f.p.x + (vz / l) * side * 2.6, f.p.z - (vx / l) * side * 2.6, 0.3) && this.world.clear(f.p.x - (vz / l) * side * 3.4, f.p.z + (vx / l) * side * 3.4, 0.3)) side = -side;
    this.leave(f);
    this.release(f);
    if (f.mate) { f.mate.mate = null; f.mate = null; }
    f.fixed = false;
    f.v.set((vz / l) * side * 8.5, 4.2, (-vx / l) * side * 8.5);
    f.h = Math.atan2(f.v.x, f.v.z);
    f.mode = 'leap';
    f.t = f.speed = 0;
    f.turn = null;
    this.play(f, 'dive', 0.5);
    this.onScream(f.p);
    return true;
  }

  // Every frame ----------------------------------------------------------------------------------------------------------------------------------------------------------

  update(dt: number, truck: Truck) {
    if (!this.cast.length || dt <= 0) return;
    this.arrive();
    this.time += dt;
    this.rim = U.uTR.value.w > 0.3 ? U.uTR.value.x * 1.4 + 12 : -1;
    for (const d of this.doors) {
      const heavy = d.s.kind === 'cellar', was = d.open;
      d.open = clamp(d.open + (d.busy > 0 ? (heavy ? 1.7 : 3.4) : heavy ? -1.3 : -2.1) * dt, 0, 1);
      if (d.open !== was) this.world.swing(d, smooth(0, 1, d.open));
      if (d.open === 0 && d.busy <= 0) this.doors.delete(d);
    }
    for (const f of this.folk) if (f.on) this.live(f, dt, truck);
  }
  private live(f: Soul, dt: number, truck: Truck) {
    const cast = this.cast[f.who], L = this.world.land, edge = this.edge(f), town = Math.abs(f.p.x) < 330 && Math.abs(f.p.z) < 260, t = U.uTPos.value;
    // Inside the dust there is nothing left to see of anybody.
    if (edge < -6) return this.drop(f);
    windAt(f.p.x, f.p.y + 1.2, f.p.z, _w);
    const k = (town ? 0.7 : 0.86) * gustAt(f.p.x, f.p.z, this.time), ease = 1 - Math.exp(-5 * dt);
    f.gx += (_w.x * k - f.gx) * ease;
    f.gz += (_w.z * k - f.gz) * ease;
    const gale = hypot(f.gx, f.gz), dx = truck.p.x - f.p.x, dz = truck.p.z - f.p.z, d = hypot(dx, dz);
    f.t += dt;
    f.rate = f.tempo;
    const off = f.mode !== 'leap' && !f.inside && f.roll < 0.4 && this.leapt(f, truck);
    // Had enough: it is close, or the wind is getting hold of them.
    if (!off && (f.mode === 'stand' || f.mode === 'walk' || (f.mode === 'out' && !f.inside)) && (edge < 38 + 200 * (1 - f.nerve) ** 1.35 + f.far || gale > 12 + 7 * f.nerve)) {
      f.late -= dt;
      if (f.late < 0) this.flee(f, edge);
    }
    const rush = f.mode === 'in' || f.mode === 'car' || f.mode === 'down', old = f.who === 10 ? 0.75 : 1, run = f.mode === 'in' && edge > 900 ? 1.3 : (edge < 110 ? 5.4 : 4.5) * old;
    let lying = false;
    if (f.mode === 'leap') {
      const g = L.ground(f.p.x, f.p.z) + this.world.kerb(f.p.x, f.p.z);
      f.v.y -= 11 * dt;
      f.p.addScaledVector(f.v, dt);
      if (f.p.y < g) { f.p.y = g; f.v.multiplyScalar(Math.exp(-6 * dt)); this.world.shove(f.p, 0.3); }
      // Flat out, then up on hands and knees, then on their feet.
      const up = f.t > 1.35;
      f.roll += ((up ? 0 : 1.45) - f.roll) * (1 - Math.exp(-(up ? 5 : 8) * dt));
      if (up) this.play(f, 'crouch');
      if (f.t > 2.2) {
        f.roll = 0;
        f.up = this.world.kerb(f.p.x, f.p.z);
        f.post = { x: f.p.x, z: f.p.z, up: f.up, h: f.h, folk: 'chaser', s: null, doors: [], walk: 0, seat: false, mate: null, taken: true };
        f.mode = 'stand';
        f.role = 'nervous';
        f.roleT = 4;
        f.late = 0.2;
      }
    } else if (f.mode === 'stand') {
      if ((f.roleT -= dt) < 0) {
        const r = Math.random(), calm = edge > 2400;
        f.blind = !this.sees(f);
        if (!(f.post?.walk || f.post?.s) || f.mate || r > (calm ? 0.5 : 0.14) || edge < 600 || !this.stroll(f)) {
          const door = f.post?.doors[0];
          if (calm && !f.mate && door && r > 0.9 && hypot(door.way[0].x - f.p.x, door.way[0].z - f.p.z) < 12) this.go(f, 'in', this.world.posts.to(f.p.x, f.p.z, door), door);
          else this.settle(f, edge);
        }
      }
      if (f.mode === 'stand') this.stand(f, edge, gale, d, dx, dz, truck, dt, t);
    } else if (f.mode === 'walk' || f.mode === 'out') {
      if (f.mode === 'out' && f.inside && f.door!.open < 0.6) { this.play(f, 'wait'); f.speed = 0; } else {
        if (f.at > 0 && f.mode === 'out') f.inside = false;
        if (f.at > 1 && f.mode === 'out') this.release(f);
        if (this.step(f, edge < 900 ? 1.7 : 1.3, dt, false)) { f.mode = 'stand'; f.speed = 0; f.roleT = 0.4 + Math.random(); this.release(f); }
        this.stride(f);
      }
    } else if (f.mode === 'in') {
      if (f.door && f.door.s.alive < f.door.s.parts.length * 0.3 && !f.inside) this.lie(f);
      else if (this.step(f, run, dt, edge < 900)) return this.drop(f);
      this.stride(f);
    } else if (f.mode === 'car') {
      const c = f.car;
      if (!c || !this.waits(f, c)) { if (c) c.men--; f.car = null; this.lie(f); }
      else if (f.at < f.path.length) {
        if (this.step(f, run, dt, true)) f.t = 0;
        this.stride(f);
      } else {
        // Head down and in.
        const x = c.p.x - f.p.x, z = c.p.z - f.p.z, l = hypot(x, z) || 1, s = Math.sin(c.heading), q = Math.cos(c.heading), side = Math.sign(x * q - z * s) || 1;
        this.face(f, Math.atan2(q * side, -s * side), dt, true);
        this.play(f, 'crouch');
        f.speed = 0;
        if (f.t > 0.3) { f.inside = true; f.p.x += q * side * 1.7 * dt; f.p.z -= s * side * 1.7 * dt; f.p.y -= 0.25 * dt; }
        if (f.t > 0.85 || l > 9) return this.drop(f);
      }
    } else if (f.mode === 'down') {
      if (f.at < f.path.length) {
        // Caught by it on the way: down right here, unless this is the road.
        const rd = gale > 29 ? L.roads.nearest(f.p.x, f.p.z, 14) : null;
        if (this.step(f, run, dt, true) || (gale > 29 && !(rd && rd.dist < rd.road.half + 0.6))) { f.at = f.path.length; f.t = 0; f.speed = 0; f.role = 'nervous'; f.turn = null; } else this.stride(f);
      } else lying = this.flat(f, edge, gale, dt, t);
    }
    // They lean into the wind, about as far as their weight needs, and into a corner.
    if (f.inside) f.gx = f.gz = 0;
    const lean = lying || f.mode === 'leap' || f.act === 'sit' ? 0 : Math.min(0.5, Math.atan(5.7e-4 * gale * gale)), sn = Math.sin(f.h), cs = Math.cos(f.h), back = (-f.gx * sn - f.gz * cs) / (gale + 0.01), give = back < 0 && f.speed > 1 ? 0.35 : 1;
    spring(f.lx, ((-f.gx / (gale + 0.01)) * lean * give), 6.5, 0.55, dt);
    spring(f.lz, ((-f.gz / (gale + 0.01)) * lean * give), 6.5, 0.55, dt);
    f.gait.look(f.p, null, dt);
    if (!f.turn) f.secs += dt * f.rate;
    f.fade = Math.min(1, f.fade + dt * (rush ? 6 : 3.6));
    cast.frame(f.act, f.secs, f.f, f.role);
    // While one act turns into the next, mix the pose it left with the one it is going to.
    if (f.fade < 1) f.f.set(f.pose, f.f.x, f.fade * f.fade * (3 - 2 * f.fade), f.f.w);
  }
  private stand(f: Soul, edge: number, gale: number, d: number, dx: number, dz: number, truck: Truck, dt: number, t: THREE.Vector4 | THREE.Vector3) {
    f.speed = 0;
    // Nobody stays sitting for this.
    if (f.role === 'sit') {
      if (edge > 1100 && gale < 10) return this.play(f, 'sit');
      f.role = 'nervous';
      f.roleT = 2 + Math.random() * 3;
      return this.go(f, 'walk', this.up(f));
    }
    // The truck coming by at speed, backwards, is a show of its own.
    const show = d < 42 && truck.speed > 8 && edge > 60 && f.nerve > 0.45 && !f.fixed && !f.mate;
    if (gale > 17 && !show) {
      // Feet apart, into it.
      this.face(f, Math.atan2(-f.gx, -f.gz), dt, true);
      return this.play(f, 'brace');
    }
    const it = Math.atan2(t.x - f.p.x, t.z - f.p.z), m = f.mate;
    let want = f.post?.h ?? f.h, act: Act = f.role;
    if (CREW.has(f.who)) want = d < 260 ? Math.atan2(dx, dz) : it;
    else if (show && f.role !== 'film' && f.role !== 'photo') { want = Math.atan2(dx, dz); act = f.nerve > 0.75 ? 'cheer' : 'wave'; }
    else if (m && (f.fixed || f.role === 'talk' || f.role === 'listen')) want = Math.atan2(m.p.x - f.p.x, m.p.z - f.p.z);
    else if (AT_IT.has(f.role) && edge < 5000 && !f.blind) want = it - (f.role === 'point' ? 0.7 : 0);
    this.face(f, want, dt, show);
    if (!f.turn) this.play(f, act);
  }
  /** Down on the knees, flat on the face with both hands over the head, and up again when it has gone by. Says whether it is off its feet. */
  private flat(f: Soul, edge: number, gale: number, dt: number, t: THREE.Vector4 | THREE.Vector3) {
    const L = this.world.land, away = Math.atan2(f.p.x - t.x, f.p.z - t.z), rd = L.roads.nearest(f.p.x, f.p.z, 18), y = L.ground(f.p.x, f.p.z) + f.up;
    f.speed = 0;
    if (edge > 95 && gale < 11 && f.t > 3) f.stuck += dt; else if (f.t > 0.7) f.stuck = Math.min(f.stuck, 0);
    const up = f.stuck > 1.5;
    if (f.t < 0.42 && !up) {
      // Along the ditch if there is one, feet to the storm.
      let want = away;
      if (rd) { want = Math.atan2(rd.tx, rd.tz); if (Math.cos(want - away) < 0) want += Math.PI; }
      this.face(f, want, dt, true);
      this.play(f, 'crouch');
      f.p.y = y;
      return false;
    }
    if (up) {
      this.play(f, 'crouch');
      f.roll += -f.roll * (1 - Math.exp(-4.5 * dt));
      if (f.roll < 0.06) {
        f.roll = 0;
        f.post = { x: f.p.x, z: f.p.z, up: f.up, h: f.h, folk: 'chaser', s: null, doors: [], walk: 0, seat: false, mate: null, taken: true };
        Object.assign(f, { mode: 'stand', role: 'look', roleT: 6, stuck: 0, late: 1 + Math.random(), nerve: Math.random() * 0.5 });
        f.blind = false;
      }
    } else {
      this.play(f, 'cover');
      // The ground is seldom level.
      const slope = Math.atan2(L.ground(f.p.x + Math.sin(f.h) * 1.6, f.p.z + Math.cos(f.h) * 1.6) - L.ground(f.p.x, f.p.z), 1.6);
      f.roll += (1.55 - slope - f.roll) * (1 - Math.exp(-6.5 * dt));
    }
    f.p.y = y + 0.12 * sat(f.roll);
    return true;
  }

  /** Hands everyone to the renderer, in detail for those the lens is close to. */
  place(cam: THREE.PerspectiveCamera) {
    if (!this.cast.length) return;
    const zoom = Math.tan((cam.fov * Math.PI) / 360) / 0.55;
    for (const h of this.cast) h.begin();
    this.shade.fill(0);
    for (const f of this.folk) {
      if (!f.on) continue;
      const d = f.p.distanceTo(cam.position) * zoom, a = hypot(f.lx.x, f.lz.x);
      if (d < 60) this.shade[f.who] = 1;
      _q.setFromAxisAngle(UP, f.h);
      if (a > 0.004) _q.premultiply(_q2.setFromAxisAngle(_v.set(f.lz.x / a, 0, -f.lx.x / a), a));
      if (f.roll > 0.01) _q.multiply(_q2.setFromAxisAngle(_v.set(1, 0, 0), f.roll));
      this.cast[f.who].put(_m.compose(f.p, _q, _v.setScalar(f.size)), f.f, d < 24, f.gait.go, smooth(4, 27, hypot(f.gx, f.gz)));
    }
    this.cast.forEach((h, i) => h.flush(this.shade[i] === 1));
  }
  private shade = new Uint8Array(FOLK);
}
