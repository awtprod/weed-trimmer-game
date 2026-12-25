import * as THREE from 'three';
import { clamp, hypot, smooth } from '../core/math';
import { through } from '../render/steady';
import { U } from '../storm/shared';
import type { CarKind } from '../vehicle/cars';
import type { Road } from '../world/roads';
import type { Structure } from '../world/parts';
import { TROOPER } from './crowd';
import type { Car } from './population';
import type { EventId } from './deal';
import type { Game } from './game';

/** What the surprises may know about the run. */
export interface Scene { road: Road; s: number; dir: 1 | -1; t: number; /** Metres of road left before the finish, or a lot. */ left: number; gap: number; onRoad: boolean }

/** Seconds the downdraft lasts. */
const RFD = 11;
const NEEDS_ROAD: EventId[] = ['flying', 'herd', 'block', 'semi', 'rush', 'crates', 'lines'];
const TITLE: Record<EventId, string> = {
  flying: 'Falling cars', herd: 'Cows on the road', block: 'Police roadblock', semi: 'Jackknifed truck', rush: 'Traffic coming at you', crates: 'Sponsor crates ahead', lines: 'Power lines coming down',
  bolts: 'Lightning right on top of you', core: 'Hail core', wrap: 'Rain is wrapping it', gone: 'It lifted off', twin: 'Second tornado', rfd: 'Rear-flank downdraft: hold it straight',
};

/** Things that happen to a run: a different few each time, one after another, always with time to react. */
export class Surprises {
  private list: EventId[] = [];
  private wait = 0;
  private again = false;
  private jobs: { t: number; f: () => void }[] = [];
  private marks: { ring: THREE.Mesh; car: Car }[] = [];
  /** Things in the way: where along the road, which side is clear (metres right of the road's own direction), and what to call it. */
  private hazards: { s: number; lat: number; name: string; car?: Car }[] = [];
  private murk = 0;
  private lost = 0;
  /** The downdraft: how long it has been blowing, and the way it blows. */
  private gust = 0;
  private readonly blow = new THREE.Vector2();
  private readonly geo = new THREE.RingGeometry(1.9, 2.6, 40).rotateX(-Math.PI / 2);
  /** What has happened so far, for the tests. */
  readonly done: EventId[] = [];

  constructor(private g: Game) {}

  start(list: EventId[], again: boolean, first: number) {
    this.stop();
    this.list = [...list];
    this.again = again;
    this.wait = first;
  }
  stop() {
    for (const m of this.marks) this.g.world.scene.remove(m.ring);
    this.marks = [];
    this.hazards = [];
    this.jobs = [];
    this.list = [];
    this.done.length = 0;
    this.murk = this.lost = this.gust = 0;
    U.uGust.value.set(0, 0);
    this.g.light.veil = 0;
  }

  update(dt: number, c: Scene) {
    const g = this.g;
    for (const j of this.jobs) j.t -= dt;
    const due = this.jobs.filter((j) => j.t <= 0);
    this.jobs = this.jobs.filter((j) => j.t > 0);
    for (const j of due) j.f();
    this.marks = this.marks.filter((m) => {
      if (m.car.fly && m.car.on) {
        m.ring.scale.setScalar(1 + (1 - m.car.fly.t / m.car.fly.T) * 1.4);
        return true;
      }
      g.world.scene.remove(m.ring);
      (m.ring.material as THREE.Material).dispose();
      return false;
    });
    this.murk = Math.max(0, this.murk - dt);
    g.skies.murk = this.murk;
    g.skies.surging = this.gust > 0;
    if (this.gust > 0) this.surge(dt);
    if (this.lost > 0 && (this.lost -= dt) <= 0) this.back(c);

    this.wait -= dt;
    if (this.wait > 0 || !this.list.length) return;
    // A storm that is already on the bumper is enough to deal with.
    if (c.gap < 45 && c.gap > -50 && this.wait > -12) return;
    const i = this.list.findIndex((e) => this.fits(e, c));
    if (i < 0) return void (this.wait = 2);
    const e = this.list.splice(i, 1)[0];
    if (!this.go(e, c)) {
      this.list.push(e);
      this.wait = 2;
      return;
    }
    if (this.again) this.list.push(e);
    this.done.push(e);
    g.ui.pop(TITLE[e], '#ffd36b');
    this.wait = (this.again && g.mission.kind === 'free' ? 48 : 17) + Math.random() * 9;
  }

  /** The next thing in the way, if it is close enough to matter. */
  next(c: Scene) {
    let best: { d: number; lat: number; name: string } | null = null;
    this.hazards = this.hazards.filter((h) => {
      let d = (h.s - c.s) * c.dir;
      if (c.road.closed && Math.abs(d) > c.road.length / 2) d -= Math.sign(d) * c.road.length;
      if (d < -4 || d > 420 || (h.car && (!h.car.on || (h.car.state === 'loose' && !h.car.fly && h.car.v.length() > 3)))) return false;
      if (d < 135 && (!best || d < best.d)) best = { d, lat: h.lat, name: h.name };
      return true;
    });
    return best as { d: number; lat: number; name: string } | null;
  }

  private at(c: Scene, d: number) {
    return this.g.world.land.roads.at(c.road, c.s + c.dir * d);
  }
  /** Clear, fairly straight road from `a` to `b` metres past the tailgate. */
  private open(c: Scene, a: number, b: number) {
    if (!c.onRoad || c.left < b + 70) return false;
    const end = c.s + c.dir * (b + 20);
    if (!c.road.closed && (end < 20 || end > c.road.length - 20)) return false;
    for (let d = a; d <= b; d += 12) {
      const q = this.at(c, d);
      if (q.bridge || (Math.abs(q.x) < 330 && Math.abs(q.z) < 330) || Math.abs(this.g.world.land.roads.curvature(c.road, c.s + c.dir * d)) > 0.0062) return false;
    }
    return true;
  }
  private fits(e: EventId, c: Scene) {
    const g = this.g;
    if (e === 'gone' || e === 'twin' || e === 'wrap' || e === 'rfd') return g.tornado.want > 0.5 && this.lost <= 0;
    if (!NEEDS_ROAD.includes(e)) return true;
    // Everything on the road is set out this far behind the tailgate: out of sight, with seconds to spare.
    return e === 'flying' ? this.open(c, 60, 230) : e === 'lines' ? c.road.kind === 'highway' && c.onRoad : this.open(c, 170, 300);
  }

  private go(e: EventId, c: Scene): boolean {
    const g = this.g, half = c.road.half, far = 205, side = Math.random() < 0.5 ? 1 : -1;
    const later = (t: number, f: () => void) => this.jobs.push({ t, f });
    const put = (d: number, lat: number, dir: 1 | -1, state: 'drive' | 'parked', v: number, kinds?: CarKind[], yaw = 0) => {
      const s = c.s + c.dir * d;
      for (const q of g.traffic.cars) if (q.on && q.road === c.road && !q.fly && Math.abs(q.s - s) < 16) g.traffic.drop(q);
      const q = g.traffic.place(c.road, s, dir, state, v, kinds, lat) ?? g.traffic.place(c.road, s, dir, state, v, ['suv', 'sedan', 'pickup'], lat);
      if (q) q.yaw = yaw;
      return q;
    };
    // He says so when it can be seen, from `wait` seconds on.
    const say = (id: string, wait: number, last = 5) => g.soon(id, 4, wait, last);
    /** What is set out on the road is still a long way off then. This is how long it takes to come near. */
    const near = clamp((far - 140) / Math.max(6, -g.truck.long), 0.2, 6);
    if (e === 'flying') {
      for (let i = 0; i < 3; i++) later(0.4 + i * 1.5, () => this.toss(i % 2 ? -side : side));
    } else if (e === 'herd') {
      // Bunched on one side, stragglers in the middle, a way past on the other.
      let n = 0;
      for (let i = 0; i < 8; i++) {
        const a = this.at(c, far + i * 8), lat = side * (i % 4 === 3 ? half * 0.15 : half * (0.35 + Math.random() * 0.5));
        const cow = g.cattle.spawn(a.x - a.tz * lat, a.z + a.tx * lat);
        if (!cow) continue;
        cow.t = 60;
        cow.road = true;
        n++;
      }
      if (!n) return false;
      for (const k of [10, 45]) this.hazards.push({ s: c.s + c.dir * (far + k), lat: -side * half * 0.6, name: 'Cows' });
      say('ev_herd', near, 9);
      g.snd.moo(true, 0.8);
    } else if (e === 'block') {
      const one = put(far, side * half * 0.62, 1, 'parked', 0, ['police'], 1.35), two = put(far + 70, -side * half * 0.62, 1, 'parked', 0, ['police'], -1.35);
      if (!one || !two) return false;
      this.hazards.push({ s: one.s, lat: -side * half * 0.55, name: 'Roadblock', car: one }, { s: two.s, lat: side * half * 0.55, name: 'Roadblock', car: two });
      for (const d of [far - 6, far + 70]) {
        const a = this.at(c, d);
        for (const k of [-1, 1]) g.crowd.add(a.x - a.tz * k * (half + 2.4), a.z + a.tx * k * (half + 2.4), TROOPER);
      }
      say('ev_block', near, 9);
    } else if (e === 'semi') {
      const q = put(far, half, 1, 'parked', 0, ['semi']);
      if (!q) return false;
      // Across the road, with a lane and a half left past its nose. Poles stand on the left, so it hangs over the right.
      q.yaw = Math.PI / 2 - 0.12;
      q.lane = q.model.len / 2 - (half - 5.2);
      this.hazards.push({ s: q.s, lat: -half * 0.6, name: 'Truck across the road', car: q });
      say('ev_semi', near, 9);
    } else if (e === 'rush') {
      // All on their own side, except the one who is overtaking.
      for (let i = 0; i < 5; i++) put(215 + i * 40, i === 3 ? (c.dir * half) / 2 : (-c.dir * half) / 2, -c.dir as 1 | -1, 'drive', i === 3 ? 13 : 11);
      say('ev_rush', near * 0.6, 6);
    } else if (e === 'crates') {
      for (let i = 0; i < 5; i++) {
        const a = this.at(c, 150 + i * 32), lat = (i % 2 ? 1 : -1) * side * half * 0.45;
        g.crate(a.x - a.tz * lat, a.y, a.z + a.tx * lat);
      }
      say('ev_crate', 0.3);
    } else if (e === 'lines') {
      const poles: { s: Structure; d: number }[] = [];
      for (const s of g.world.structures) {
        if (s.kind !== 'pole' || !s.alive) continue;
        const n = hypot(s.x - g.truck.p.x, s.z - g.truck.p.z) < 330 ? g.world.land.roads.nearest(s.x, s.z, 16, c.road) : null;
        if (!n) continue;
        let d = (n.s - c.s) * c.dir;
        if (c.road.closed && d < -c.road.length / 2) d += c.road.length;
        if (d > -100 && d < 300) poles.push({ s, d });
      }
      if (poles.length < 4) return false;
      // From over by the storm, where they are in the picture, past the truck and on down the road it has yet to back up. Not right beside it.
      poles.sort((a, b) => a.d - b.d).slice(0, 8).forEach((q, i) => later(0.4 + i * 0.6, () => {
        if (hypot(q.s.x - g.truck.p.x, q.s.z - g.truck.p.z) < 17) return;
        const a = g.world.land.roads.nearest(q.s.x, q.s.z, 20, c.road);
        // Poles stand left of the road, so they come down to the right, across the verge.
        g.world.smash(q.s, new THREE.Vector3(a ? -a.tz * 2.2 : 0, -1, a ? a.tx * 2.2 : 0));
        g.shake(0.12);
      }));
      say('ev_lines', 1.4, 6);
    } else if (e === 'bolts') {
      for (let i = 0; i < 6; i++) later(0.3 + i * 1.25, () => g.wx.strike(g.cam.position, g.facing + (Math.random() - 0.5) * 1.5, 110 + Math.random() * 260));
      say('ev_bolts', 1.7, 5);
    } else if (e === 'core') {
      g.skies.force('core', 13, true);
      say('ev_core', 1.2, 8);
    } else if (e === 'wrap') {
      this.murk = 13;
      say('ev_wrap', 0.8, 6);
    } else if (e === 'gone') {
      g.truth.left = g.truth.gap;
      g.tornado.want = 0;
      this.lost = 7;
      say('ev_gone', 1, 4);
    } else if (e === 'rfd') {
      // It comes round the back of the tornado and out across the road, mostly from the side.
      const t = g.tornado, dx = g.truck.p.x - t.x, dz = g.truck.p.z - t.z, l = hypot(dx, dz) || 1;
      this.blow.set((dx * 0.55 + dz * 0.84) / l, (dz * 0.55 - dx * 0.84) / l);
      this.gust = RFD;
      say('ev_rfd', 1.2, 5);
    } else if (e === 'twin') g.tornado.split(24);
    return true;
  }

  /** Dry, dusty wind that hits all at once, hangs on in gusts and lets go slowly. */
  private surge(dt: number) {
    const g = this.g, t = RFD - (this.gust = Math.max(0, this.gust - dt)), v = this.gust > 0 ? smooth(0.6, 1.8, t) * (1 - smooth(RFD - 3.5, RFD, t)) * (21 + 5 * Math.sin(t * 2.3) + 3 * Math.sin(t * 5.9)) : 0;
    U.uGust.value.copy(this.blow).multiplyScalar(v);
    if (v < 4 || g.phase !== 'play') return;
    const p = g.truck.p, r = Math.random;
    for (let n = v * dt * 5.5; n > 0; n--) {
      if (n < 1 && r() > n) break;
      // Upwind of where the truck will be, so it is blown across the view.
      const up = 8 + r() * 26, side = (r() - 0.5) * 60, x = p.x + g.truck.v.x * 0.7 - this.blow.x * up - this.blow.y * side, z = p.z + g.truck.v.z * 0.7 - this.blow.y * up + this.blow.x * side;
      g.wx.puff('dust', x, g.world.land.ground(x, z) + 0.3 + r() * 1.2, z, this.blow.x * v * 0.9, 0.6, this.blow.y * v * 0.9, 1.6 + r() * 1.8);
    }
    if (r() < dt * 3) g.shake(0.07);
  }

  /** The storm drops a car on the road ahead of the tailgate. The ring shows where, and it leaves the other lane open. */
  private toss(side: number) {
    const g = this.g, c = g.scene();
    if (!c.onRoad || g.phase !== 'play') return;
    const T = 2.7, d = clamp(-g.truck.long, 8, 34) * T + 48;
    if (!this.open(c, 40, d + 20)) return;
    const a = this.at(c, d), lat = side * c.road.half * 0.52, x = a.x - a.tz * lat, z = a.z + a.tx * lat;
    const q = g.traffic.place(c.road, c.s + c.dir * d, 1, 'parked', 0, ['sedan', 'suv', 'pickup'], lat);
    if (!q) return;
    q.state = 'loose';
    const y0 = g.truck.p.y + 70;
    q.fly = { x0: g.tornado.x, y0, z0: g.tornado.z, x, z, t: 0, T };
    q.p.set(g.tornado.x, y0, g.tornado.z);
    q.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(4.5);
    const ring = new THREE.Mesh(this.geo, through(new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.35, 0.12), opacity: 0.9, depthTest: false })));
    ring.position.set(x, g.world.land.ground(x, z) + 0.25, z);
    ring.renderOrder = 20;
    g.world.scene.add(ring);
    this.marks.push({ ring, car: q });
    this.hazards.push({ s: q.s, lat: -side * c.road.half * 0.5, name: 'Falling car', car: q });
  }

  /** It comes down again, not where you left it. */
  private back(c: Scene) {
    const g = this.g, t = g.tornado;
    if (g.phase !== 'play') return;
    t.redrop(c.s, c.dir, 80);
    g.truth.note('back');
    g.soon('ev_back', 5, 0.6, 5);
    g.ui.pop('It is back on the ground', '#ff9d8c');
    g.shake(0.3);
  }
}
