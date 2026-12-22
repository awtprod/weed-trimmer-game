import * as THREE from 'three';
import { clamp, damp, sat } from '../core/math';
import { U } from '../storm/shared';
import { windAt } from '../world/debris';
import type { Collider, Structure } from '../world/parts';
import type { World } from '../world/world';

export interface TruckSpec { reverse: number; forward: number; power: number; grip: number; armor: number; mass: number }
export const BASE_SPEC: TruckSpec = { reverse: 29, forward: 24, power: 11, grip: 1.05, armor: 1, mass: 4600 };

export interface Controls { throttle: number; steer: number; brake: number; boost: boolean; anchor: boolean }

export interface HitInfo { speed: number; x: number; y: number; z: number; nx: number; nz: number; soft: boolean; kind: string }

const HX = 1.18;
const HZ = 2.75;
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
  onHit: (h: HitInfo) => void = () => {};
  private hitCool = new Map<Structure, number>();
  private clock = 0;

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
    let grounded = 0;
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
      const mu = this.spec.grip * (wh.surface === 'road' ? 1 - U.uWet.value * 0.12 : wh.surface === 'dirt' ? 0.82 : 0.66);
      land.normal(at.x, at.z, _n);
      const spring = 74000 * clamp(comp, 0, 0.6) + (comp > 0.4 ? (comp - 0.4) * 260000 : 0);
      const N = Math.max(0, spring - 7200 * pv.dot(_n));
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
      const lat = clamp(-vs * m * 0.25 * 11, -mu * N * 1.15, mu * N * 1.15);
      let lon = 0;
      if (!this.lofted && this.anchored < 0.5) {
        const lim = 1 - sat((Math.abs(vl) - top * 0.72) / (top * 0.28));
        const same = Math.sign(c.throttle) === Math.sign(vl) || Math.abs(vl) < 1;
        lon += c.throttle * this.spec.power * (c.boost ? 1.9 : 1) * m * 0.25 * (same ? lim : 1.6);
      }
      const rr = wh.surface === 'grass' ? 0.9 : wh.surface === 'dirt' ? 0.35 : 0.16;
      lon -= clamp(vf * 4, -1, 1) * (rr + (c.throttle === 0 ? 1.1 : 0)) * m * 0.25;
      lon -= clamp(vf * 3, -1, 1) * c.brake * mu * N;
      const mag = Math.hypot(lat, lon);
      const cap = mu * N * 1.25;
      const k = mag > cap ? cap / mag : 1;
      wh.slip = sat((Math.abs(vs) - 2.2) / 6) + (c.brake > 0.5 && Math.abs(vf) > 5 ? 0.6 : 0);
      wh.spin += (vf / RADIUS) * dt;
      const tf = wf.multiplyScalar(lon * k).addScaledVector(ws, lat * k);
      F.add(tf);
      // Apply tyre force partway up toward the centre of mass: less roll, still enough to feel heavy.
      T.add(_c.crossVectors(arm.addScaledVector(up, 0.42), tf));
    }

    // Reversing with front steering is unstable at speed. Nudge the yaw toward what the wheel asks for.
    if (grounded >= 2 && !this.lofted) {
      const want = clamp((vl * Math.tan(this.steer)) / 3.34, -1.5, 1.5);
      const limit = (this.spec.grip * 10.5) / Math.max(6, Math.abs(vl));
      const err = clamp(want, -limit, limit) - this.w.dot(up);
      T.addScaledVector(up, err * m * 13);
      // Keep it on its wheels over kerbs and ditches.
      _c.crossVectors(up, _b.set(0, 1, 0));
      T.addScaledVector(_c, m * 13);
    }

    // Wind load. Close in, the updraft beats the weight.
    windAt(this.p.x, this.p.y + 0.5, this.p.z, _w);
    const rel = _w.clone().sub(this.v);
    const hold = 1 - this.anchored * 0.985;
    const wl = rel.length();
    F.addScaledVector(rel, wl * (this.lofted ? 26 : 1.7) * hold * this.drag);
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
    this.world.colliders.query(this.p.x, this.p.z, 4, (k) => {
      if (!k.on || this.p.y > k.y1 + 0.6 || this.p.y < k.y0 - 3) return;
      this.hitCollider(k, s, c);
    });
    this.world.treesNear(this.p.x, this.p.z, 5, (t) => {
      const rr = 0.32 * t.s;
      const o = this.vsCircle(t.x, t.z, rr, s, c);
      if (!o) return;
      this.resolve(o, 2600, 'tree', null);
    });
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
    let d = Math.hypot(ex, ez);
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

  private hitCollider(k: Collider, s: number, c: number) {
    let o: { nx: number; nz: number; depth: number; cx: number; cz: number } | null;
    if (k.hz === 0) o = this.vsCircle(k.x, k.z, k.hx, s, c);
    else {
      // Separating axes for two oriented rectangles.
      const dx = this.p.x - k.x;
      const dz = this.p.z - k.z;
      const ax = [[c, -s, HX, HZ], [s, c, HX, HZ], [k.c, -k.s, 0, 0], [k.s, k.c, 0, 0]];
      let best = 1e9;
      let nx = 0;
      let nz = 0;
      for (const [x, z] of ax) {
        const ra = HX * Math.abs(x * c - z * s) + HZ * Math.abs(x * s + z * c);
        const rb = k.hx * Math.abs(x * k.c - z * k.s) + k.hz * Math.abs(x * k.s + z * k.c);
        const d = dx * x + dz * z;
        const over = ra + rb - Math.abs(d);
        if (over <= 0) return;
        if (over < best) {
          best = over;
          const sg = d < 0 ? -1 : 1;
          nx = x * sg;
          nz = z * sg;
        }
      }
      // Contact point: closest truck corner to the obstacle.
      let cx = this.p.x;
      let cz = this.p.z;
      let m = 1e9;
      for (const i of [-1, 1])
        for (const j of [-1, 1]) {
          const x = this.p.x + i * HX * c + j * HZ * s;
          const z = this.p.z - i * HX * s + j * HZ * c;
          const d = x * nx + z * nz;
          if (d < m) {
            m = d;
            cx = x;
            cz = z;
          }
        }
      o = { nx, nz, depth: best, cx, cz };
    }
    if (!o) return;
    this.resolve(o, k.mass, k.owner.kind, k.owner);
  }

  /** Pushes out of an obstacle and exchanges momentum. Light things break instead. */
  resolve(o: { nx: number; nz: number; depth: number; cx: number; cz: number }, mass: number, kind: string, owner: Structure | null) {
    const rx = o.cx - this.p.x;
    const rz = o.cz - this.p.z;
    const vx = this.v.x + this.w.y * rz;
    const vz = this.v.z - this.w.y * rx;
    const vn = vx * o.nx + vz * o.nz;
    const m = this.spec.mass;
    const energy = -vn;
    // Something breakable met hard enough just gives way.
    if (owner && mass < 1e5 && energy > 1.2 + mass / 260) {
      const loss = mass / (mass + m);
      this.v.addScaledVector(_c.set(o.nx, 0, o.nz), energy * loss * 1.15);
      this.world.smash(owner, _b.copy(this.v));
      this.onHit({ speed: energy * Math.min(1, 0.12 + mass / 900), x: o.cx, y: this.p.y, z: o.cz, nx: o.nx, nz: o.nz, soft: true, kind });
      return;
    }
    this.p.x += o.nx * o.depth;
    this.p.z += o.nz * o.depth;
    if (vn >= 0) return;
    const im = 1 / m;
    const rn = rz * o.nx - rx * o.nz;
    const j = (energy * 1.18) / (im + (rn * rn) / (m * 3.1));
    this.v.x += o.nx * j * im;
    this.v.z += o.nz * j * im;
    this.w.y += clamp((rn * j) / (m * 3.1), -1.6, 1.6);
    // Scrape friction along the wall.
    const tx = -o.nz;
    const tz = o.nx;
    const vt = this.v.x * tx + this.v.z * tz;
    this.v.x -= tx * vt * 0.03;
    this.v.z -= tz * vt * 0.03;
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
