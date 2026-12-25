import * as THREE from 'three';
import { clamp, hypot } from '../core/math';
import { neverThin, rod as thin } from '../render/fine';
import { windAt } from '../world/debris';
import type { World } from '../world/world';
import { Mesher } from './mesher';
import type { Truck } from './physics';

const HITCH = 3.05;
const LEN = 5.2;
/** From the truck's back axle to the ball. */
const TAIL = 1.36;
/** Seconds between turning the wheel and the truck swinging. */
const LAG = 0.17;

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _n = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion();

/** Something the tornado has picked up: a box that tumbles in the wind and bounces off its corners. */
class Loose {
  readonly v = new THREE.Vector3();
  readonly w = new THREE.Vector3();
  /** `mid` is the middle of the object in its own frame, `drag` the pull of the wind for its weight. */
  constructor(readonly o: THREE.Object3D, private mid: THREE.Vector3, private half: THREE.Vector3, private drag: number, private world: World) {}

  /** Middle of the object in the world. */
  at(out: THREE.Vector3) {
    return out.copy(this.mid).applyQuaternion(this.o.quaternion).add(this.o.position);
  }
  /** Changes the speed of the point `arm` from the middle by about `dv` along the unit vector `n`. */
  private kick(arm: THREE.Vector3, n: THREE.Vector3, dv: number) {
    const turn = _w.crossVectors(arm, n), k2 = this.half.lengthSq() / 3, j = dv / (1 + turn.lengthSq() / k2);
    this.v.addScaledVector(n, j);
    this.w.addScaledVector(turn, j / k2);
  }
  /** Drags the point `local` to where the truck is holding it. Returns how hard it had to pull. */
  hold(local: THREE.Vector3, to: THREE.Vector3, tv: THREE.Vector3, dt: number) {
    const arm = local.clone().sub(this.mid).applyQuaternion(this.o.quaternion), at = this.at(_a).add(arm);
    const pull = to.clone().sub(at), off = pull.length();
    pull.multiplyScalar(Math.min(12, 0.3 / dt)).add(tv).sub(this.v).sub(_b.crossVectors(this.w, arm));
    const f = pull.length();
    if (f > 1e-4) this.kick(arm, _n.copy(pull).divideScalar(f), f);
    return off;
  }
  step(dt: number) {
    const o = this.o, mid = this.at(new THREE.Vector3());
    windAt(mid.x, mid.y, mid.z, _w);
    const rel = _w.sub(this.v);
    // The same rule that carries the truck: wind squared, and most of the weight already taken by the air under it.
    this.v.addScaledVector(rel, Math.min(0.5, this.drag * rel.length() * dt));
    this.v.y -= 9.81 * 0.25 * dt;
    this.w.multiplyScalar(Math.exp(-0.25 * dt));
    const spin = this.w.length();
    if (spin > 7) this.w.multiplyScalar(7 / spin);
    mid.addScaledVector(this.v, dt);
    if (spin > 1e-4) o.quaternion.premultiply(_q.setFromAxisAngle(_a.copy(this.w).normalize(), Math.min(spin, 7) * dt)).normalize();
    o.position.copy(mid).sub(_a.copy(this.mid).applyQuaternion(o.quaternion));
    const reach = this.half.length();
    if (mid.y - this.world.land.ground(mid.x, mid.z) > reach) return 0;
    let deep = 0, hard = 0;
    for (let i = 0; i < 8; i++) {
      const arm = new THREE.Vector3(i & 1 ? this.half.x : -this.half.x, i & 2 ? this.half.y : -this.half.y, i & 4 ? this.half.z : -this.half.z).applyQuaternion(o.quaternion);
      const d = this.world.land.ground(mid.x + arm.x, mid.z + arm.z) - mid.y - arm.y;
      if (d <= 0) continue;
      deep = Math.max(deep, d);
      const pv = _b.crossVectors(this.w, arm).add(this.v);
      const down = -pv.y, sx = pv.x, sz = pv.z, slide = hypot(sx, sz);
      if (down <= 0) continue;
      hard = Math.max(hard, down);
      this.kick(arm, _n.set(0, 1, 0), down * 1.25);
      if (slide > 0.1) this.kick(arm, _n.set(-sx / slide, 0, -sz / slide), Math.min(slide, down * 0.6));
    }
    o.position.y += deep;
    return hard;
  }
}

const BALL = new THREE.Vector3(0, 0.66, LEN);

/** Dana's mobile radar on a single axle. When you back up, it goes first and it does not want to. */
export class Trailer {
  readonly group = new THREE.Group();
  readonly dish = new THREE.Group();
  private ax = 0;
  private az = 0;
  on = false;
  /** Angle between truck and trailer, radians. */
  angle = 0;
  health = 100;
  jack = 0;
  onHit: (speed: number) => void = () => {};
  private cool = 0;
  private th = 0;
  /** Set while the tornado has it. The hitch holds for a moment, then it goes its own way, and the dish goes after that. */
  private fly: Loose | null = null;
  private torn: Loose | null = null;
  private air = 0;
  /** Seconds in the air before the hitch lets go, and before the dish does. */
  private snaps = [1, 1.7];
  /** It broke something: the hitch, the dish, or it hit the ground this hard. */
  onBreak: (what: 'hitch' | 'dish' | 'ground', speed: number, at: THREE.Vector3) => void = () => {};

  constructor(private world: World) {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.5, metalness: 0.3 });
    const m = new Mesher(1);
    m.box(0, 0.72, -0.4, 2.1, 0.16, 4.0, '#2b2e2d').beam([-0.8, 0.72, 1.5], [0, 0.66, LEN], 0.12, 0.14, '#2b2e2d').beam([0.8, 0.72, 1.5], [0, 0.66, LEN], 0.12, 0.14, '#2b2e2d');
    m.box(0, 1.35, -0.9, 1.9, 1.1, 2.0, '#e6e3d9').box(0, 1.35, 0.35, 1.7, 0.9, 0.5, '#8d928e').cyl(0, 2.0, -0.7, 0.42, 0.2, '#3a3f3d', [0, 0, 0], 0.4);
    for (const s of [-1, 1]) {
      m.box(s * 1.12, 0.82, 0, 0.34, 0.08, 1.15, '#2b2e2d').cyl(s * 1.12, 0.42, 0, 0.42, 0.26, '#171716', [0, 0, Math.PI / 2]).cyl(s * 1.26, 0.42, 0, 0.22, 0.03, '#a4a7a2', [0, 0, Math.PI / 2]);
      m.box(s * 0.85, 0.72, -2.42, 0.24, 0.14, 0.05, new THREE.Color(2.6, 0.12, 0.08));
      for (let i = 0; i < 5; i++) m.box(s * 0.955, 1.1, -1.7 + i * 0.36, 0.02, 0.16, 0.2, i % 2 ? '#e2a61c' : '#1a1c1b');
    }
    for (let i = 0; i < 8; i++) m.box(-0.92 + i * 0.263, 0.72, -2.44, 0.13, 0.14, 0.05, i % 2 ? '#e2a61c' : '#1a1c1b');
    const body = new THREE.Mesh(m.build(), mat);
    body.castShadow = body.receiveShadow = true;
    // A true parabola with a rolled rim, ribs behind, and a feed horn on three struts.
    const tilt = new THREE.Group();
    tilt.rotation.x = Math.PI / 2 - 0.25;
    tilt.position.y = 0.55;
    const prof: THREE.Vector2[] = [];
    for (let i = 0; i <= 14; i++) prof.push(new THREE.Vector2(0.02 + (i / 14) * 1.23, 0.36 * (i / 14) ** 2 * 1.5));
    for (let i = 0; i <= 5; i++) prof.push(new THREE.Vector2(1.25 + 0.035 * Math.sin((i / 5) * Math.PI), 0.54 + 0.035 * (1 - Math.cos((i / 5) * Math.PI)) - 0.05));
    for (let i = 14; i >= 0; i--) prof.push(new THREE.Vector2(0.02 + (i / 14) * 1.23, 0.36 * (i / 14) ** 2 * 1.5 - 0.035));
    const white = new THREE.MeshStandardMaterial({ color: '#d9d7ce', roughness: 0.42, metalness: 0.1, side: THREE.DoubleSide });
    const steel = neverThin(new THREE.MeshStandardMaterial({ color: '#5d6462', roughness: 0.4, metalness: 0.7 }));
    const add = (g: THREE.BufferGeometry, mt: THREE.Material, to: THREE.Object3D = tilt) => { const q = new THREE.Mesh(g, mt); q.castShadow = q.receiveShadow = true; to.add(q); return q; };
    add(new THREE.LatheGeometry(prof, 56), white);
    const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number, mt: THREE.Material) => { const q = add(thin(new THREE.CylinderGeometry(r, r, a.distanceTo(b), 8)), mt); q.position.copy(a).lerp(b, 0.5); q.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()); };
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + 0.5; rod(new THREE.Vector3(Math.cos(a) * 1.12, 0.44, Math.sin(a) * 1.12), new THREE.Vector3(Math.cos(a) * 0.07, 1.12, Math.sin(a) * 0.07), 0.018, steel); }
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; rod(new THREE.Vector3(Math.cos(a) * 0.12, -0.2, Math.sin(a) * 0.12), new THREE.Vector3(Math.cos(a) * 1.05, 0.33, Math.sin(a) * 1.05), 0.022, steel); }
    add(new THREE.CylinderGeometry(0.07, 0.11, 0.24, 20), new THREE.MeshStandardMaterial({ color: '#a3271c', roughness: 0.4 })).position.y = 1.12;
    add(new THREE.CylinderGeometry(0.2, 0.26, 0.34, 24), steel).position.y = -0.2;
    this.dish.add(tilt);
    add(new THREE.CylinderGeometry(0.2, 0.3, 0.62, 28), steel, this.dish).position.y = 0.12;
    this.dish.position.set(0, 2.4, -0.7);
    this.group.add(body, this.dish);
    this.group.visible = false;
  }

  /** Still fixed to the truck. */
  get hitched() {
    return this.on && (!this.fly || this.air < this.snaps[0]);
  }
  /** Puts it back together on the ground. */
  private mend() {
    this.fly = this.torn = null;
    this.air = 0;
    this.group.add(this.dish);
    this.dish.position.set(0, 2.4, -0.7);
    this.dish.quaternion.identity();
  }

  attach(t: Truck) {
    this.mend();
    const h = t.heading;
    this.on = true;
    this.group.visible = true;
    this.health = 100;
    this.jack = this.angle = 0;
    this.th = h;
    this.ax = t.p.x - Math.sin(h) * (HITCH + LEN);
    this.az = t.p.z - Math.cos(h) * (HITCH + LEN);
    this.place(t, 0);
  }
  detach() {
    this.mend();
    this.on = false;
    this.group.visible = false;
  }

  step(dt: number, t: Truck) {
    if (!this.on) return;
    if (t.lofted) return this.soar(dt, t);
    this.cool -= dt;
    const h = t.heading;
    const hx = t.p.x - Math.sin(h) * HITCH;
    const hz = t.p.z - Math.cos(h) * HITCH;
    // The axle can only roll along its own length, so any hitch swing changes the angle.
    let dx = hx - this.ax;
    let dz = hz - this.az;
    let l = hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    const pull = l - LEN;
    this.ax += dx * pull;
    this.az += dz * pull;
    const lim = 1.15;
    // The trailer's own tyres slip sideways a little, more so with speed, so it swings as if it were longer.
    const was = this.th, to = Math.atan2(dx, dz);
    let nh = was + Math.atan2(Math.sin(to - was), Math.cos(to - was)) * (LEN / this.reach(t.long));
    let a = Math.atan2(Math.sin(h - nh), Math.cos(h - nh));
    // Well folded, a real driver would pull forward to straighten up. You can, but there is rarely time, so the pair also eases open by itself.
    const open = Math.sign(a) * Math.max(0, Math.abs(a) - 0.45) * 1.3 * dt * clamp(Math.abs(t.long) / 2, 0, 1);
    nh += open;
    a -= open;
    this.jack = clamp((Math.abs(a) - 0.6) / 0.5, 0, 1);
    if (Math.abs(a) > lim) {
      nh = h - Math.sign(a) * lim;
      if (this.cool < 0 && t.speed > 2.5) {
        this.cool = 1.2;
        this.onHit(t.speed * 0.55);
      }
      t.v.multiplyScalar(Math.exp(-3.2 * dt));
      a = Math.sign(a) * lim;
    }
    this.angle = a;
    this.th = nh;
    this.ax = hx - Math.sin(nh) * LEN;
    this.az = hz - Math.cos(nh) * LEN;
    // Hits: treat the box as two circles against world colliders.
    for (const k of [0.6, 2.0]) {
      const cx = this.ax - Math.sin(nh) * (k - 0.9);
      const cz = this.az - Math.cos(nh) * (k - 0.9);
      this.world.panelsNear(cx, cz, 1.2, (w) => {
        const lx = Math.abs((cx - w.x) * w.c - (cz - w.z) * w.s) - w.hx;
        const lz = Math.abs((cx - w.x) * w.s + (cz - w.z) * w.c) - (w.hz || w.hx);
        if (hypot(Math.max(0, lx), Math.max(0, lz)) > 1.05 || w.y0 > t.p.y + 1) return;
        if (w.hold < 1e6) this.world.breakPanel(w, t.v);
        t.v.multiplyScalar(w.hold < 1e6 ? 0.85 : 0.2);
        this.bump(t, w.hold < 1e6 ? 0.6 : 1);
      });
      this.world.colliders.query(cx, cz, 2, (c) => {
        if (!c.on) return;
        const lx = (cx - c.x) * c.c - (cz - c.z) * c.s;
        const lz = (cx - c.x) * c.s + (cz - c.z) * c.c;
        const qx = c.hz === 0 ? 0 : clamp(lx, -c.hx, c.hx);
        const qz = c.hz === 0 ? 0 : clamp(lz, -c.hz, c.hz);
        const r = 1.05 + (c.hz === 0 ? c.hx : 0);
        const d = hypot(lx - qx, lz - qz);
        if (d >= r) return;
        if (c.mass < 1e5) {
          this.world.smash(c.owner, t.v);
          if (c.mass > 100) this.bump(t, 0.35);
        } else {
          const nx = (lx - qx) / (d || 1);
          const nz = (lz - qz) / (d || 1);
          const wx = nx * c.c + nz * c.s;
          const wz = -nx * c.s + nz * c.c;
          const vn = t.v.x * wx + t.v.z * wz;
          if (vn < 0) t.v.addScaledVector(new THREE.Vector3(wx, 0, wz), -vn * 1.2);
          t.p.x += wx * (r - d) * 0.6;
          t.p.z += wz * (r - d) * 0.6;
          this.bump(t, 1);
        }
      });
    }
    this.place(t, dt);
  }

  /** In the tornado. */
  private soar(dt: number, t: Truck) {
    this.cool -= dt;
    this.jack = 0;
    if (!this.fly) {
      this.group.quaternion.normalize();
      this.fly = new Loose(this.group, new THREE.Vector3(0, 1.25, 0.2), new THREE.Vector3(1.1, 1.15, 2.7), 0.0085, this.world);
      this.fly.v.copy(t.v).multiplyScalar(0.8);
      // The wind gets under the back first, so it stands up on the hitch.
      this.fly.v.y += 4;
      this.fly.w.set(-Math.cos(this.th), 0, Math.sin(this.th)).multiplyScalar(-1.1).y = Math.random() - 0.5;
      this.snaps = [0.75 + Math.random() * 0.3, 1.35 + Math.random() * 0.4];
    }
    const was = this.air;
    this.air += dt;
    if (this.air < this.snaps[0]) {
      const at = _a.set(0, -0.35, -HITCH).applyQuaternion(t.q);
      this.fly.hold(BALL, at.clone().add(t.p), new THREE.Vector3().crossVectors(t.w, at).add(t.v), dt);
    } else if (was < this.snaps[0]) this.onBreak('hitch', this.fly.v.length(), this.group.position);
    this.thud(this.fly.step(dt), this.group.position);
    this.group.updateMatrixWorld(true);
    if (this.air > this.snaps[1] && !this.torn && this.group.parent) {
      const spin = this.fly.w;
      this.group.parent.attach(this.dish);
      this.torn = new Loose(this.dish, new THREE.Vector3(0, 0.6, 0), new THREE.Vector3(1.15, 0.6, 1.15), 0.02, this.world);
      this.torn.v.copy(this.fly.v).add(_a.crossVectors(spin, _b.copy(this.dish.position).sub(this.group.position))).addScaledVector(_a.set(0, 1, 0).applyQuaternion(this.group.quaternion), 5);
      this.torn.w.copy(spin).multiplyScalar(1.5);
      this.onBreak('dish', this.torn.v.length(), this.dish.position);
    }
    if (this.torn) {
      this.thud(this.torn.step(dt), this.dish.position);
      this.dish.updateMatrixWorld(true);
    }
  }
  private thud(speed: number, at: THREE.Vector3) {
    if (speed < 5 || this.cool > 0) return;
    this.cool = 0.4;
    this.onBreak('ground', speed, at);
  }

  /** How long the trailer acts at this speed. */
  reach(v: number) {
    return LEN * (1 + (v / 14) ** 2);
  }
  /** The fastest it can go at this hitch angle and still be pulled straight. */
  safe(t: Truck) {
    return Math.sqrt((0.7 * t.grip * 9.81 * (this.reach(t.long) + TAIL)) / Math.max(Math.abs(Math.sin(this.angle)), 0.05));
  }
  /** Fastest turn the tyres can hold with something in hand, radians a second. */
  most(t: Truck) {
    return (0.6 * t.grip * 9.81) / Math.max(-t.long, 5);
  }
  /** Wheel position, -1 to 1, that makes the trailer turn at `rate` (radians a second about the vertical) while the truck keeps it from folding. */
  wheelFor(t: Truck, rate: number) {
    const v = -Math.max(-t.long, 2.5), now = this.angle, len = this.reach(t.long);
    // The truck takes a moment to answer the wheel, so work from where the angle is about to be.
    const a = clamp(now + (t.w.y * (1 + (TAIL * Math.cos(now)) / len) - (Math.min(t.long, 0) * Math.sin(now)) / len) * LAG, -1.15, 1.15);
    const most = this.most(t);
    // The hitch angle that turn needs, then the turn of the truck that gets there and stays there.
    const lock = 0.62 / (1 + Math.abs(t.long) * 0.066);
    // Never past what the front wheels can pull straight again: they run out of lock when slow and out of grip when fast.
    const far = Math.min(0.8 * Math.tan(lock), (0.65 * t.grip * 9.81 * (len + TAIL)) / (v * v));
    const need = Math.asin(clamp((clamp(rate, -most, most) * (len + TAIL)) / v, -far, far));
    const w = ((v * Math.sin(a)) / len + (need - a) * 5) / (1 + (TAIL * Math.cos(a)) / len);
    return clamp(Math.atan((w * 3.34) / v) / lock, -1, 1);
  }
  forward(out: THREE.Vector3) {
    return out.set(Math.sin(this.group.rotation.y), 0, Math.cos(this.group.rotation.y));
  }

  private bump(t: Truck, k: number) {
    if (this.cool > 0 || t.speed < 2) return;
    this.cool = 0.5;
    this.onHit(t.speed * k);
  }

  private place(t: Truck, dt: number) {
    const hx = t.p.x - Math.sin(t.heading) * HITCH;
    const hz = t.p.z - Math.cos(t.heading) * HITCH;
    const y = this.world.land.ground(this.ax, this.az);
    const hy = this.world.land.ground(hx, hz);
    this.group.position.set(this.ax, y, this.az);
    this.group.rotation.set(-Math.atan2(hy - y, LEN), Math.atan2(hx - this.ax, hz - this.az), 0, 'YXZ');
    this.dish.rotation.y += dt * 0.9;
    this.group.updateMatrixWorld(true);
  }
  get pos() {
    return this.group.position;
  }
}
