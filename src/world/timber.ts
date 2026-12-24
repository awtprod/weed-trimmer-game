import * as THREE from 'three';
import { clamp, hypot } from '../core/math';
import { U } from '../storm/shared';
import { windAt } from './debris';
import type { Forest, Tree } from './flora';
import type { Land } from './land';
import { settle } from '../render/pose';

const EACH = 12;
/** Places along the trunk that can touch something, as shares of its height. */
const AT = [0, 0.16, 0.33, 0.5, 0.66, 0.83, 1];
const G = 9.81;

/** A tree that is down, or on its way. `p` is its balance point; the trunk runs along its own y. */
interface Log {
  on: boolean; model: number; slot: number; age: number; still: number; rests: boolean; asleep: boolean;
  p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; w: THREE.Vector3;
  s: number;
  /** Height, balance point, resistance to toppling and to rolling (both per kilogram). */
  H: number; c: number; It: number; Ia: number;
  /** Tonnes, and when the truck last ran into it. */
  mass: number; met: number; paid: number;
  /** Trunk thickness at each place, and how far the crown reaches there. */
  hard: number[]; soft: number[];
}
export interface Body { x: number; y: number; z: number; s: number; c: number; vx: number; vz: number }

const _r = new THREE.Vector3(), _n = new THREE.Vector3(), _u = new THREE.Vector3(), _w = new THREE.Vector3(), _t = new THREE.Vector3(), _a = new THREE.Vector3(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4();

/**
 * Felled and uprooted trees. Each is a long stiff body with its weight a little below the middle, touching the ground along its whole length: it goes over about
 * its foot, comes down on its branches, and ends up lying on whatever is there, road or field. Leaves that would be under the surface are pressed flat on it by
 * the shader.
 */
export class Timber {
  readonly group = new THREE.Group();
  private kinds: { mesh: THREE.InstancedMesh; logs: Log[]; next: number }[] = [];
  /** What pushing a fallen tree takes out of the truck: metres a second for each tonne it weighs. Whoever moves the truck takes it and clears it. */
  readonly drag = { x: 0, z: 0, hit: 0, at: new THREE.Vector3() };
  /** How many are moving, so a quiet frame costs nothing. */
  private busy = 0;

  constructor(private land: Land, private forest: Forest) {
    forest.nearGeo.forEach((g, k) => {
      const f = forest.fallen(k), mesh = new THREE.InstancedMesh(g, f.mat, EACH);
      mesh.customDepthMaterial = f.depth;
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.count = 0;
      mesh.visible = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.kinds.push({ mesh, logs: [], next: 0 });
      this.group.add(mesh);
    });
    settle(this.group);
  }

  /** Takes a standing tree and lets it go, with the way it is thrown and the turn it starts with. */
  private take(t: Tree): Log {
    const K = this.kinds[t.model], md = this.forest.size(t.model), slot = K.next;
    K.next = (slot + 1) % EACH;
    const L = (K.logs[slot] ??= { on: false, model: t.model, slot, age: 0, still: 0, rests: false, asleep: false, p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), s: 1, H: 1, c: 1, It: 1, Ia: 1, mass: 1, met: -9, paid: 0, hard: [], soft: [] });
    const H = md.h * t.s, c = H * 0.42, r = md.r * t.s, low = md.h > 16 ? 0.45 : 0.22;
    // The crown is widest a little above its middle. Its big limbs hold the trunk up off the ground; the twigs outside them only cushion it.
    const crown = AT.map((f) => (f < low ? 0 : r * Math.sin(Math.PI * clamp((f - low) / (1.06 - low), 0, 1)) ** 0.7));
    Object.assign(L, { on: true, age: 0, still: 0, rests: false, asleep: false, met: -9, paid: 0, mass: 2.2 * H * (md.trunk * t.s) ** 2, s: t.s, H, c, It: (H * H) / 14 + 0.05, Ia: Math.max(0.12 * r * r, (H * H) / 240) });
    L.hard = AT.map((f, i) => Math.max(md.trunk * t.s * (1 - 0.75 * f), crown[i] * 0.24));
    L.soft = crown.map((v) => v * 0.8);
    L.q.setFromAxisAngle(_a.set(0, 1, 0), t.rot);
    L.p.set(t.x, t.y + c, t.z);
    L.v.set(0, 0, 0);
    L.w.set(0, 0, 0);
    K.mesh.count = Math.max(K.mesh.count, slot + 1);
    K.mesh.visible = true;
    this.write(L);
    return L;
  }

  /** Knocked over. `side` is which side of the truck met it: it goes over that way, and on ahead. */
  fell(t: Tree, vel: THREE.Vector3, side: number) {
    const L = this.take(t), sp = hypot(vel.x, vel.z) || 1, dx = vel.x / sp, dz = vel.z / sp;
    const ox = -dz * side, oz = dx * side, fx = dx * 0.55 + ox, fz = dz * 0.55 + oz, l = hypot(fx, fz), turn = Math.min(1.5, 0.55 + sp * 0.03);
    L.v.set(dx * sp * 0.22 + ox * 1.6, 0.4, dz * sp * 0.22 + oz * 1.6);
    L.w.set((fz / l) * turn, (Math.random() - 0.5) * 0.8, (-fx / l) * turn);
    this.busy++;
  }
  /** Pulled up by the wind. */
  uproot(t: Tree) {
    const L = this.take(t);
    windAt(t.x, t.y + 6, t.z, _w);
    const l = hypot(_w.x, _w.z) || 1;
    L.v.copy(_w).multiplyScalar(0.12).setY(1.5);
    L.w.set((_w.z / l) * 0.7, (Math.random() - 0.5) * 1.2, (-_w.x / l) * 0.7);
    this.busy++;
  }

  clear() {
    this.busy = 0;
    for (const k of this.kinds) {
      for (const l of k.logs) if (l) l.on = false;
      k.next = k.mesh.count = 0;
      k.mesh.visible = false;
    }
  }

  update(dt: number, b: Body) {
    if (!this.busy && !this.kinds.some((k) => k.mesh.visible)) return;
    const n = Math.max(1, Math.ceil(dt * 100)), h = dt / n, tp = U.uTPos.value, reach = U.uTR.value.x * 1.6 + 25;
    this.busy = 0;
    for (const K of this.kinds) {
      if (!K.mesh.visible) continue;
      for (const L of K.logs) {
        if (!L?.on) continue;
        const dx = L.p.x - b.x, dz = L.p.z - b.z, close = dx * dx + dz * dz < (L.H * 0.6 + 4) ** 2;
        if (L.asleep) {
          // Woken by the truck, or by a wind that could shift it.
          if (close && (b.vx * b.vx + b.vz * b.vz > 0.3) && this.shove(L, b, 0)) L.asleep = false;
          else if (U.uTR.value.w > 0.3 && hypot(L.p.x - tp.x, L.p.z - tp.z) < reach && windAt(L.p.x, L.p.y + 1, L.p.z, _w).lengthSq() > 45 * 45) L.asleep = false;
          else continue;
          L.still = 0;
        }
        this.busy++;
        L.age += dt;
        for (let i = 0; i < n; i++) this.step(L, h, close ? b : null);
        this.write(L);
      }
    }
  }

  /** Changes speed and turn by a push of `j` (per kilogram) along `d` at `_r` from the balance point. */
  private push(L: Log, d: THREE.Vector3, j: number) {
    L.v.addScaledVector(d, j);
    _t.crossVectors(_r, d).multiplyScalar(j);
    const roll = _t.dot(_u);
    L.w.addScaledVector(_t, 1 / L.It).addScaledVector(_u, roll * (1 / L.Ia - 1 / L.It));
  }
  /** How easily the point `_r` gives when pushed along `d`. */
  private give(L: Log, d: THREE.Vector3) {
    _t.crossVectors(_r, d);
    const roll = _t.dot(_u);
    return 1 + (_t.lengthSq() - roll * roll) / L.It + (roll * roll) / L.Ia;
  }

  private step(L: Log, dt: number, b: Body | null) {
    _u.set(0, 1, 0).applyQuaternion(L.q);
    L.v.y -= G * dt;
    // The wind has hold of the crown, two thirds of the way up, so it turns the tree as well as moving it.
    _p.copy(_u).multiplyScalar(L.H * 0.66 - L.c).add(L.p);
    windAt(_p.x, _p.y, _p.z, _w).sub(L.v);
    const sp = _w.length();
    if (sp > 0.1) {
      _r.copy(_u).multiplyScalar((L.H * 0.66 - L.c) * 0.35);
      _w.divideScalar(sp);
      // Lying down it is in the slow air at the ground, and its weight and broken branches hold it until that is strong enough to drag it.
      const down = L.rests && Math.abs(_u.y) < 0.6, a = 0.0055 * sp * sp * (down ? 0.3 : 1);
      if (!down || a > 4.5) this.push(L, _w, Math.min(0.5 * sp, (down ? a - 3 : a) * dt));
    }
    let touch = 0, lean = 0;
    for (let i = 0; i < AT.length; i++) {
      const y = AT[i] * L.H - L.c, hard = L.hard[i], soft = L.soft[i];
      const px = L.p.x + _u.x * y, py = L.p.y + _u.y * y, pz = L.p.z + _u.z * y, reach = Math.max(hard, soft);
      if (py - reach > this.land.terrain(px, pz) + 0.4) continue;
      const g = this.land.ground(px, pz);
      // Twigs and small branches fold up and slow it down.
      if (soft > hard && py - soft < g) {
        _r.set(_u.x * y, _u.y * y, _u.z * y);
        _t.crossVectors(L.w, _r);
        const vy = L.v.y + _t.y, f = 2.4 * (g + soft - py) - 2.6 * vy;
        if (f > 0) {
          this.push(L, _n.set(0, 1, 0), Math.min(f, 14) * dt * 0.3);
          lean++;
        }
        _u.set(0, 1, 0).applyQuaternion(L.q);
      }
      const deep = g + hard - py;
      if (deep <= 0) continue;
      touch++;
      // Contact is under the wood, not in the middle of it, so it can roll.
      _r.set(_u.x * y, _u.y * y - hard, _u.z * y);
      _s.crossVectors(L.w, _r).add(L.v);
      const up = _n.set(0, 1, 0), j = Math.max(0, (-_s.y + Math.min(1.2, deep * 5)) / this.give(L, up));
      if (j > 0) {
        this.push(L, up, j);
        _s.crossVectors(L.w, _r).add(L.v).setY(0);
        const slip = _s.length();
        if (slip > 1e-3) {
          // The torn-off foot digs in; the crown drags.
          const grip = i === 0 ? 1.1 : 0.75;
          _n.copy(_s).divideScalar(-slip);
          this.push(L, _n, Math.min(slip / this.give(L, _n), grip * (j + G * dt * 0.2)));
        }
      }
    }
    if (b) this.shove(L, b, dt);
    L.rests = touch > 1 || (touch > 0 && lean > 0);
    const damp = Math.exp(-(L.rests ? 2.2 : 0.12) * dt);
    L.w.multiplyScalar(damp);
    if (L.rests) {
      // Broken branches dig in, so once it is down it hardly rolls or slides unless something strong moves it.
      const roll = L.w.dot(_u), hold = Math.exp(-(9 / (1 + L.v.lengthSq() * 0.12)) * dt);
      L.w.addScaledVector(_u, roll * (hold - 1));
      L.v.x *= hold;
      L.v.z *= hold;
    }
    // It never spins faster than something this long could.
    const wl = L.w.length();
    if (wl > 5) L.w.multiplyScalar(5 / wl);
    L.p.addScaledVector(L.v, dt);
    if (wl > 1e-4) L.q.premultiply(_q.setFromAxisAngle(_a.copy(L.w).normalize(), Math.min(wl, 5) * dt)).normalize();
    // Lying still for a while, it stops being worked out.
    // (It can lose touch for a step as it settles, which is not the same as moving.)
    if (L.v.lengthSq() > 0.06 || L.w.lengthSq() > 0.025) L.still = 0;
    else L.still = Math.max(0, L.still + (L.rests ? dt : -dt * 0.5));
    if (L.still > 0.8 || L.age > 90) L.asleep = true;
  }

  /** The truck moves the trunk out of its way. With no time given, only says whether they touch. */
  private shove(L: Log, b: Body, dt: number) {
    _u.set(0, 1, 0).applyQuaternion(L.q);
    const N = 14;
    let hit = false;
    for (let i = 0; i <= N; i++) {
      const y = (i / N) * 0.86 * L.H - L.c, px = L.p.x + _u.x * y, py = L.p.y + _u.y * y, pz = L.p.z + _u.z * y;
      if (py > b.y + 1.15 || py < b.y - 1.6) continue;
      const x = px - b.x, z = pz - b.z, lx = x * b.c - z * b.s, lz = x * b.s + z * b.c, ox = 1.45 - Math.abs(lx), oz = 3.25 - Math.abs(lz);
      if (ox <= 0 || oz <= 0) continue;
      hit = true;
      if (!dt) return true;
      // Out through the nearer side, but mostly sideways, which is the way it gives when it is long.
      const sx = Math.sign(lx) || 1, sz = Math.sign(lz) || 1;
      if (ox < oz * 1.6) _n.set(b.c * sx, 0, -b.s * sx);
      else _n.set(b.s * sz, 0, b.c * sz);
      _r.set(_u.x * y, _u.y * y, _u.z * y);
      _s.crossVectors(L.w, _r).add(L.v);
      const vn = (_s.x - b.vx) * _n.x + (_s.z - b.vz) * _n.z, want = 1.2 + 3 * Math.min(ox, oz);
      if (vn < want) {
        const j = Math.min(9, (want - vn) / this.give(L, _n)) * 0.6;
        // One it has only just knocked over has been paid for already.
        if (L.age > 1.5) {
          // It costs about 15 mph at most: after that the tree is moving with the truck, and rolls clear.
          if (L.age - L.met > 1.2) L.paid = 0;
          const D = this.drag, k = j * Math.min(L.mass, 2.4) * Math.max(0, 1 - L.paid / 36);
          L.paid += k;
          D.x -= _n.x * k;
          D.z -= _n.z * k;
          if (L.age - L.met > 1.2 && -vn > 3) {
            D.hit = Math.max(D.hit, -vn * Math.min(1, 0.25 + L.mass * 0.3));
            D.at.set(px, py, pz);
          }
          L.met = L.age;
        }
        this.push(L, _n, j);
      }
    }
    return hit;
  }

  private write(L: Log) {
    const mesh = this.kinds[L.model].mesh;
    // The model stands on its own foot, below the balance point.
    _p.set(0, -L.c, 0).applyQuaternion(L.q).add(L.p);
    mesh.setMatrixAt(L.slot, _m.compose(_p, L.q, _s.set(L.s, L.s, L.s)));
    mesh.instanceMatrix.needsUpdate = true;
  }

  /** For tests: where each fallen tree is and how far its trunk is above or below the surface. */
  report() {
    return this.kinds.flatMap((K) => K.logs.filter((l) => l?.on).map((l) => {
      const u = new THREE.Vector3(0, 1, 0).applyQuaternion(l.q);
      const gaps = AT.map((f) => { const y = f * l.H - l.c; return l.p.y + u.y * y - this.land.ground(l.p.x + u.x * y, l.p.z + u.z * y); });
      return { model: l.model, height: l.H, x: l.p.x, z: l.p.z, lean: Math.acos(clamp(u.y, -1, 1)) * 57.3, asleep: l.asleep, age: l.age, low: Math.min(...gaps), foot: gaps[0], tip: gaps[AT.length - 1], v: l.v.length() };
    }));
  }
}
