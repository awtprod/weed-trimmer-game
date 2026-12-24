import * as THREE from 'three';
import { clamp, damp, hypot, sat } from '../core/math';
import { U } from '../storm/shared';
import { windAt } from '../world/debris';
import type { Panel } from '../world/panels';
import type { Structure } from '../world/parts';
import type { World } from '../world/world';

export interface TruckSpec { reverse: number; forward: number; power: number; grip: number; armor: number; mass: number }
export const BASE_SPEC: TruckSpec = { reverse: 29, forward: 24, power: 5.6, grip: 1, armor: 1, mass: 4600 };

export interface Controls { throttle: number; steer: number; brake: number; boost: boolean; anchor: boolean }

export interface HitInfo { speed: number; x: number; y: number; z: number; nx: number; nz: number; soft: boolean; kind: string }
interface Touch { nx: number; nz: number; depth: number; cx: number; cz: number }

const HX = 1.2;
const HZ = 3;
const WHEELS = [
  [-0.994, 1.65], [0.994, 1.65], [-0.994, -1.69], [0.994, -1.69],
] as const;
const RADIUS = 0.556;
const REST = 0.47;

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _n = new THREE.Vector3();
const _f = new THREE.Vector3();
const _r = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _w = new THREE.Vector3();

export interface Wheel { x: number; z: number; comp: number; contact: boolean; spin: number; steer: number; slip: number; surface: 'road' | 'dirt' | 'grass'; gx: number; gy: number; gz: number }

/** Four-spring rigid body with friction-circle tyres. Local +Z is the nose; the game is mostly played along -Z. */
export class Truck {
  readonly p = new THREE.Vector3();
  readonly v = new THREE.Vector3();
  readonly q = new THREE.Quaternion();
  readonly w = new THREE.Vector3();
  readonly wheels: Wheel[] = WHEELS.map(([x, z]) => ({ x, z, comp: 0.1, contact: false, spin: 0, steer: 0, slip: 0, surface: 'road', gx: 0, gy: 0, gz: 0 }));
  spec: TruckSpec = { ...BASE_SPEC };
  steer = 0;
  health = 100;
  /** Tornado has it. No more driving. */
  lofted = false;
  anchored = 0;
  boosting = false;
  drag = 1;
  /** Friction under the wheels right now, averaged. */
  grip = 1;
  onHit: (h: HitInfo) => void = () => {};
  private hitCool = new Map<Structure, number>();
  private clock = 0;
  /** Which way the driver is pushing, along the nose. */
  private push = 0;
  private dt = 1 / 120;

  constructor(private world: World) {}

  reset(x: number, z: number, heading: number) {
    this.p.set(x, this.world.land.ground(x, z) + 1.06, z);
    this.v.set(0, 0, 0);
    this.w.set(0, 0, 0);
    this.q.setFromAxisAngle(_a.set(0, 1, 0), heading);
    this.steer = 0;
    this.health = 100;
    this.lofted = false;
    this.anchored = 0;
    this.boosting = false;
    this.hitCool.clear();
  }

  get heading() {
    _f.set(0, 0, 1).applyQuaternion(this.q);
    return Math.atan2(_f.x, _f.z);
  }
  /** Signed speed along the nose. Negative means backing up. */
  get long() {
    return _f.set(0, 0, 1).applyQuaternion(this.q).dot(this.v);
  }
  get speed() {
    return this.v.length();
  }
  forward(out = new THREE.Vector3()) {
    return out.set(0, 0, 1).applyQuaternion(this.q);
  }
  get upright() {
    return _a.set(0, 1, 0).applyQuaternion(this.q).y;
  }

  step(dt: number, c: Controls) {
    this.clock += dt;
    this.dt = dt;
    this.push = c.throttle;
    const m = this.spec.mass;
    const land = this.world.land;
    const up = _a.set(0, 1, 0).applyQuaternion(this.q).clone();
    const fwd = _f.set(0, 0, 1).applyQuaternion(this.q).clone();
    const right = _r.set(1, 0, 0).applyQuaternion(this.q).clone();
    const vl = fwd.dot(this.v);
    const sp = this.v.length();

    // Less lock at speed, but reversing keeps a little extra so it stays lively.
    const lock = 0.62 / (1 + Math.abs(vl) * 0.066);
    this.steer = damp(this.steer, clamp(c.steer, -1, 1) * lock, 9, dt);

    const F = new THREE.Vector3(0, -9.81 * m, 0);
    const T = new THREE.Vector3();
    let grounded = 0, hold = 0;
    const top = vl < 0 ? this.spec.reverse * (c.boost ? 1.34 : 1) : this.spec.forward * (c.boost ? 1.2 : 1);

    for (const wh of this.wheels) {
      const front = wh.z > 0;
      wh.steer = front ? this.steer : 0;
      const at = _b.set(wh.x, -0.18, wh.z).applyQuaternion(this.q).add(this.p);
      const g = land.ground(at.x, at.z);
      const len = (at.y - g) / Math.max(0.35, up.y);
      const comp = REST + RADIUS - len;
      wh.contact = comp > 0 && up.y > 0.2;
      wh.gx = at.x;
      wh.gy = g;
      wh.gz = at.z;
      const target = clamp(comp, -0.16, 0.34);
      if (!wh.contact) {
        wh.comp = damp(wh.comp, target, 12, dt);
        wh.slip = 0;
        wh.spin += (vl / RADIUS) * dt;
        continue;
      }
      grounded++;
      const arm = at.clone().sub(this.p);
      const pv = this.v.clone().add(_c.crossVectors(this.w, arm));
      const road = land.roads.nearest(at.x, at.z, 9);
      wh.surface = road && road.dist < road.road.half + 0.6 ? (road.road.kind === 'dirt' ? 'dirt' : 'road') : 'grass';
      // Dry asphalt about 1, wet about 0.7, gravel 0.6, grass 0.45 and less when wet.
      const mu = this.spec.grip * (wh.surface === 'road' ? 1 - U.uWet.value * 0.3 : wh.surface === 'dirt' ? 0.62 : 0.47 - U.uWet.value * 0.14);
      hold += mu / 4;
      land.normal(at.x, at.z, _n);
      const spring = 74000 * clamp(comp, 0, 0.6) + (comp > 0.4 ? (comp - 0.4) * 260000 : 0);
      const N = Math.max(0, spring - 10800 * pv.dot(_n));
      F.addScaledVector(_n, N);
      T.add(_c.crossVectors(arm, _b.copy(_n).multiplyScalar(N)));
      wh.comp = target;

      const cs = Math.cos(wh.steer);
      const ss = Math.sin(wh.steer);
      const wf = fwd.clone().multiplyScalar(cs).addScaledVector(right, ss);
      wf.addScaledVector(_n, -wf.dot(_n)).normalize();
      const ws = _c.crossVectors(_n, wf).normalize().clone();
      const vf = pv.dot(wf);
      const vs = pv.dot(ws);
      const lat = clamp(-vs * m * 0.25 * 11, -mu * N, mu * N);
      let lon = 0;
      if (!this.lofted && this.anchored < 0.5) {
        // Strong off the line, then a long climb, so there is always more speed to ask for. A half-pressed trigger holds about half speed.
        const u = Math.abs(vl) / (top * (0.25 + 0.75 * Math.abs(c.throttle)));
        const lim = sat((1.03 - u) * 4) * (1 - 0.68 * sat(u));
        const same = Math.sign(c.throttle) === Math.sign(vl) || Math.abs(vl) < 1;
        lon += c.throttle * this.spec.power * (c.boost ? 1.9 : 1) * m * 0.25 * (same ? lim : 1.6);
      }
      const rr = wh.surface === 'grass' ? 0.9 : wh.surface === 'dirt' ? 0.35 : 0.16;
      lon -= clamp(vf * 4, -1, 1) * (rr + (c.throttle === 0 ? 2.3 + 0.045 * Math.abs(vl) : 0)) * m * 0.25;
      lon -= clamp(vf * 3, -1, 1) * c.brake * mu * N;
      // Traction control and anti-lock brakes: cornering has first call on the grip, drive and braking get what is left.
      const cap = mu * N;
      lon = Math.sign(lon) * Math.min(Math.abs(lon), Math.max(cap * 0.3, Math.sqrt(Math.max(0, cap * cap - lat * lat))));
      const mag = hypot(lat, lon);
      const k = mag > cap ? cap / mag : 1;
      wh.slip = sat((Math.abs(vs) - 2.2) / 6) + (c.brake > 0.5 && Math.abs(vf) > 5 ? 0.6 : 0);
      wh.spin += (vf / RADIUS) * dt;
      const tf = wf.multiplyScalar(lon * k).addScaledVector(ws, lat * k);
      F.add(tf);
      // Apply tyre force partway up toward the centre of mass: less roll, still enough to feel heavy.
      T.add(_c.crossVectors(arm.addScaledVector(up, 0.42), tf));
    }

    if (grounded) this.grip = (hold * 4) / grounded;
    // Reversing with front steering is unstable at speed. Nudge the yaw toward what the wheel asks for.
    if (grounded >= 2 && !this.lofted) {
      const want = clamp((vl * Math.tan(this.steer)) / 3.34, -1.5, 1.5);
      const limit = (this.grip * 9.81) / Math.max(6, Math.abs(vl));
      const err = clamp(want, -limit, limit) - this.w.dot(up);
      T.addScaledVector(up, err * m * 13);
      // Keep it on its wheels over kerbs and ditches.
      _c.crossVectors(up, _b.set(0, 1, 0));
      T.addScaledVector(_c, m * 13);
    }

    // Wind load. Close in, the updraft beats the weight.
    windAt(this.p.x, this.p.y + 0.5, this.p.z, _w);
    const rel = _w.clone().sub(this.v);
    const spiked = (1 - this.anchored * 0.985) * this.drag;
    const wl = rel.length();
    if (this.lofted) F.addScaledVector(rel, wl * 26 * spiked);
    else {
      // Half the air density times drag coefficient times area: 2 square metres end on, 10 from below. Side on it should be 9.5, but that much
      // crosswind beside a big tornado leaves no grip to steer with, so the side gets 4.
      const wind = _c.copy(fwd).multiplyScalar(rel.dot(fwd) * 1.2).addScaledVector(right, rel.dot(right) * 2.4).addScaledVector(up, rel.dot(up) * 6).multiplyScalar(wl * spiked).clone();
      F.add(wind);
      // It pushes on the middle of the body, a little above the centre of mass.
      T.add(_c.crossVectors(_b.copy(up).multiplyScalar(0.35), wind));
    }
    if (this.lofted) {
      F.y += m * 9.81 * 0.75;
      T.add(_c.set(Math.sin(this.clock * 1.7), Math.sin(this.clock * 0.9), Math.cos(this.clock * 1.3)).multiplyScalar(m * 9));
    }

    this.v.addScaledVector(F, dt / m);
    const lt = _c.copy(T).applyQuaternion(_q.copy(this.q).invert());
    lt.x /= m * 2.9;
    lt.y /= m * 3.1;
    lt.z /= m * 1.1;
    this.w.addScaledVector(lt.applyQuaternion(this.q), dt);
    this.w.multiplyScalar(Math.exp(-(grounded ? 1.4 : 0.35) * dt));
    if (this.anchored > 0.5) {
      const h = Math.exp(-14 * dt);
      this.v.multiplyScalar(h);
      this.w.multiplyScalar(h);
    }
    if (sp < 0.4 && c.throttle === 0 && grounded > 2 && !this.lofted) this.v.multiplyScalar(Math.exp(-6 * dt));
    this.p.addScaledVector(this.v, dt);
    const ww = this.w.length();
    if (ww > 1e-5) this.q.premultiply(_q.setFromAxisAngle(_c.copy(this.w).divideScalar(ww), ww * dt)).normalize();

    // Body against the ground, for rolls and landings.
    const gy = land.ground(this.p.x, this.p.z);
    const min = gy + (this.upright > 0.4 ? 0.34 : 1.0);
    if (this.p.y < min) {
      const vy = -this.v.y;
      this.p.y = min;
      if (vy > 0) this.v.y = vy * 0.18;
      this.v.x *= Math.exp(-2.5 * dt);
      this.v.z *= Math.exp(-2.5 * dt);
      if (vy > 6) this.onHit({ speed: vy, x: this.p.x, y: gy, z: this.p.z, nx: 0, nz: 0, soft: false, kind: 'ground' });
    }
    this.world.clampToMap(this.p);
    this.collide();
  }

  private collide() {
    const h = this.heading;
    const s = Math.sin(h);
    const c = Math.cos(h);
    this.world.panelsNear(this.p.x, this.p.z, 3.4, (k) => {
      if (k.y0 > this.p.y + 0.95 || k.y1 < this.p.y - 0.5) return;
      const o = this.touch(k, s, c);
      if (o) this.hitPanel(k, o);
    });
    this.world.colliders.query(this.p.x, this.p.z, 4, (k) => {
      if (!k.on || this.p.y > k.y1 + 0.6 || this.p.y < k.y0 - 3) return;
      const o = this.touch(k, s, c);
      if (o) this.resolve(o, k.mass, k.owner.kind, k.owner);
    });
    this.world.treesNear(this.p.x, this.p.z, 5, (t) => {
      const o = this.vsCircle(t.x, t.z, 0.32 * t.s, s, c);
      if (!o) return;
      const vn = -this.closing(o);
      // A trunk snaps if it is hit hard enough. Below that it wins.
      if (vn > 6 + t.s * 3) {
        const dv = vn * (0.22 + t.s * 0.13);
        this.impulse(o, dv);
        // Which side of the middle it met, seen the way the truck is going.
        this.world.fellTree(t, this.v, Math.sign(this.v.x * (t.z - this.p.z) - this.v.z * (t.x - this.p.x)) || 1);
        this.onHit({ speed: dv * 1.7, x: o.cx, y: this.p.y, z: o.cz, nx: o.nx, nz: o.nz, soft: false, kind: 'tree' });
      } else this.resolve(o, 2600, 'tree', null);
    });
  }

  /** Speed of the touched corner along the contact normal. Negative means closing. */
  private closing(o: Touch) {
    const vx = this.v.x + this.w.y * (o.cz - this.p.z);
    const vz = this.v.z - this.w.y * (o.cx - this.p.x);
    return vx * o.nx + vz * o.nz;
  }
  /** Takes dv of speed off at the contact point, turning the truck if the hit is off centre. */
  private impulse(o: Touch, dv: number) {
    const rx = o.cx - this.p.x;
    const rz = o.cz - this.p.z;
    const rn = rz * o.nx - rx * o.nz;
    const j = dv / (1 + (rn * rn) / 3.6);
    this.v.x += o.nx * j;
    this.v.z += o.nz * j;
    this.w.y += clamp((rn * j) / 3.6, -1.2, 1.2);
    // The nose or tail digs in as the weight carries on.
    _c.set(-o.nz, 0, o.nx);
    this.w.addScaledVector(_c, clamp(j * 0.03, 0, 0.3));
  }

  /** A wall either holds, wears down, or gives way and takes some speed with it. */
  private hitPanel(k: Panel, o: Touch) {
    const vn = -this.closing(o);
    const f = _f.set(0, 0, 1).applyQuaternion(this.q);
    const lean = Math.max(0, -(f.x * o.nx + f.z * o.nz) * this.push);
    if (k.hold < 1e6) {
      if (vn > 0.8) k.stress += (vn / k.hold) * 0.35;
      k.stress += lean * this.dt * (1.6 / k.hold) * 1.5;
    }
    if (k.hold < 1e6 && (vn > k.hold || k.stress > 1)) {
      const hit = Math.max(vn, 1.5);
      const dv = Math.min(hit, (hit * k.mass) / (k.mass + this.spec.mass) + k.hold * 0.12);
      this.world.breakPanel(k, _w.copy(this.v).setY(0));
      this.impulse(o, dv);
      // Walls give way, but the truck still meets them at full speed: brick is worst, a shop window mostly frame.
      const hard = k.stuff === 'brick' ? 0.68 : 0.52;
      this.onHit({ speed: Math.max(1.2 + dv * 1.5, hit * hard), x: o.cx, y: this.p.y, z: o.cz, nx: o.nx, nz: o.nz, soft: false, kind: k.stuff });
      return;
    }
    this.resolve(o, 1e6, k.stuff, k.owner);
  }

  /** Overlap of the truck's footprint with a circle: push-out normal and depth. */
  vsCircle(x: number, z: number, r: number, s: number, c: number) {
    const dx = x - this.p.x;
    const dz = z - this.p.z;
    // Local axes in the ground plane: right = (c, -s), nose = (s, c).
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    const qx = clamp(lx, -HX, HX);
    const qz = clamp(lz, -HZ, HZ);
    let ex = lx - qx;
    let ez = lz - qz;
    let d = hypot(ex, ez);
    if (d >= r) return null;
    let depth = r - d;
    if (d < 1e-4) {
      const px = HX - Math.abs(lx);
      const pz = HZ - Math.abs(lz);
      if (px < pz) {
        ex = Math.sign(lx) || 1;
        ez = 0;
        depth = px + r;
      } else {
        ex = 0;
        ez = Math.sign(lz) || 1;
        depth = pz + r;
      }
      d = 1;
    }
    ex /= d;
    ez /= d;
    // Normal points from the obstacle toward the truck.
    return { nx: -(ex * c + ez * s), nz: -(-ex * s + ez * c), depth, cx: x, cz: z };
  }

  /** Overlap of the truck's footprint with a rectangle or circle. */
  private touch(k: { x: number; z: number; hx: number; hz: number; c: number; s: number }, s: number, c: number): Touch | null {
    if (k.hz === 0) return this.vsCircle(k.x, k.z, k.hx, s, c);
    // Separating axes for two oriented rectangles.
    const dx = this.p.x - k.x;
    const dz = this.p.z - k.z;
    let best = 1e9, nx = 0, nz = 0, face = 1e9, fx = 0, fz = 0;
    const thinX = k.hx < k.hz;
    for (let i = 0; i < 4; i++) {
      const x = i === 0 ? c : i === 1 ? s : i === 2 ? k.c : k.s;
      const z = i === 0 ? -s : i === 1 ? c : i === 2 ? -k.s : k.c;
      const ra = HX * Math.abs(x * c - z * s) + HZ * Math.abs(x * s + z * c);
      const rb = k.hx * Math.abs(x * k.c - z * k.s) + k.hz * Math.abs(x * k.s + z * k.c);
      const d = dx * x + dz * z;
      const over = ra + rb - Math.abs(d);
      if (over <= 0) return null;
      const sg = d < 0 ? -1 : 1;
      if (over < best) {
        best = over;
        nx = x * sg;
        nz = z * sg;
      }
      if (i === (thinX ? 2 : 3)) {
        face = over;
        fx = x * sg;
        fz = z * sg;
      }
    }
    // Sliding along a wall must not catch on the seam between two sheets of it.
    if (Math.min(k.hx, k.hz) < 0.3 && face < 0.4) {
      best = face;
      nx = fx;
      nz = fz;
    }
    // Contact is the middle of the edge that is really touching, so a square hit does not spin the truck.
    const tx = -nz, tz = nx;
    let low = 1e9, a0 = 1e9, a1 = -1e9;
    const pts: [number, number][] = [];
    for (const i of [-1, 1])
      for (const j of [-1, 1]) {
        const x = i * HX * c + j * HZ * s, z = -i * HX * s + j * HZ * c;
        const d = x * nx + z * nz;
        low = Math.min(low, d);
        pts.push([d, x * tx + z * tz]);
      }
    for (const [d, t] of pts)
      if (d < low + 0.22) {
        a0 = Math.min(a0, t);
        a1 = Math.max(a1, t);
      }
    const mid = -(dx * tx + dz * tz);
    const half = k.hx * Math.abs(tx * k.c - tz * k.s) + k.hz * Math.abs(tx * k.s + tz * k.c);
    const lo = Math.max(a0, mid - half), hi = Math.min(a1, mid + half);
    const t = lo <= hi ? (lo + hi) / 2 : clamp(mid, a0, a1);
    return { nx, nz, depth: best, cx: this.p.x + nx * low + tx * t, cz: this.p.z + nz * low + tz * t };
  }

  /** Pushes out of an obstacle and exchanges momentum. Light things break instead. */
  resolve(o: Touch, mass: number, kind: string, owner: Structure | null) {
    const energy = -this.closing(o);
    const m = this.spec.mass;
    // Something breakable met hard enough just gives way.
    if (owner && mass < 1e5 && energy > 1.2 + mass / 260) {
      const loss = mass / (mass + m);
      this.v.addScaledVector(_c.set(o.nx, 0, o.nz), energy * loss * 1.15);
      this.world.smash(owner, _b.copy(this.v));
      this.onHit({ speed: energy * Math.min(1, 0.12 + mass / 900), x: o.cx, y: this.p.y, z: o.cz, nx: o.nx, nz: o.nz, soft: true, kind });
      return;
    }
    // Ease out of the overlap, so a corner in a wall is squeezed clear instead of flung.
    const out = Math.min(o.depth, 0.02 + o.depth * 0.35);
    this.p.x += o.nx * out;
    this.p.z += o.nz * out;
    if (energy <= 0) return;
    // Steel folds. Crash tests give back a third of the speed at a crawl and 15% in a real hit.
    this.impulse(o, energy * (1.15 + 0.18 * Math.exp(-energy / 2)));
    const tx = -o.nz;
    const tz = o.nx;
    const vt = this.v.x * tx + this.v.z * tz;
    const rub = clamp(vt, -energy * 0.35 - 0.02, energy * 0.35 + 0.02);
    this.v.x -= tx * rub;
    this.v.z -= tz * rub;
    if (energy > 2.2) {
      const last = owner ? (this.hitCool.get(owner) ?? -9) : -9;
      if (this.clock - last > 0.35) {
        if (owner) this.hitCool.set(owner, this.clock);
        this.onHit({ speed: energy, x: o.cx, y: this.p.y, z: o.cz, nx: o.nx, nz: o.nz, soft: false, kind });
      }
    }
  }
}
export const TRUCK = { HX, HZ, RADIUS, REST, WHEELS };
