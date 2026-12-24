import * as THREE from 'three';
import { clamp, hypot } from '../core/math';
import { U } from '../storm/shared';
import { windAt } from './debris';
import type { Forest, Tree } from './flora';
import type { Land } from './land';
import type { Surfaces } from './textures';
import { settle } from '../render/pose';
import { BOUGH, bough, measure, pit, ringAt, rootPlate, splinters, stub, tornMaterial, type Trunk } from './fracture';

const EACH = 12;
/** How many broken stems, root plates and torn ends there can be at once. The oldest make way. */
const STUBS = 40, PLATES = 18, ENDS = 260;
const WHOLE = -99;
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
  /** How far up it broke off, metres, or 0. The size of the plate of earth on its roots. Which torn end and which plate are its own. */
  base: number; plate: number; end: number; plateAt: number; cut: THREE.Vector4; spin: number;
  /** Whether its limbs have cracked yet. A loose limb has none. */
  cracked: boolean; limb: boolean;
  /** Trunk thickness at each place, and how far the crown reaches there. */
  hard: number[]; soft: number[];
}
export interface Body { x: number; y: number; z: number; s: number; c: number; vx: number; vz: number }

const _r = new THREE.Vector3(), _n = new THREE.Vector3(), _u = new THREE.Vector3(), _w = new THREE.Vector3(), _t = new THREE.Vector3(), _a = new THREE.Vector3(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _k = new THREE.Vector3(), _e = new THREE.Euler();
const WOOD = { pale: new THREE.Color(0.62, 0.46, 0.27), pine: new THREE.Color(0.7, 0.47, 0.25), dead: new THREE.Color(0.4, 0.35, 0.29), limb: new THREE.Color(0.66, 0.52, 0.32) }, WHITE = new THREE.Color(1, 1, 1);
interface Kind { mesh: THREE.InstancedMesh; cut: THREE.InstancedBufferAttribute; logs: Log[]; next: number; h: number; r: number; trunk: number; low: number; model: number; limb: boolean }
/** Metres from the balance point of the place `f` of the way along what there is of the trunk. */
const along = (L: Log, f: number) => L.base + f * (L.H - L.base) - L.c;

/**
 * Felled and uprooted trees. Each is a long stiff body with its weight a little below the middle, touching the ground along its whole length: it goes over about
 * its foot, comes down on its branches, and ends up lying on whatever is there, road or field. Leaves that would be under the surface are pressed flat on it by
 * the shader.
 */
export class Timber {
  readonly group = new THREE.Group();
  private kinds: Kind[] = [];
  private trunks: Trunk[] = [];
  /** Which kind the loose limbs of each model are. */
  private limbOf: number[] = [];
  private stubs: { mesh: THREE.Mesh; mats: ReturnType<Forest['stub']>[]; tree: Tree | null; end: number }[] = [];
  private stubNext = 0;
  private plateNext = 0;
  private plateOf: (Log | null)[] = [];
  private ends: THREE.InstancedMesh;
  private plates: THREE.InstancedMesh;
  private pits: THREE.InstancedMesh;
  private endNext = 0;
  private falling: { L: Log; k: number; n: number }[] = [];
  /** Wood giving way: where, how hard, and what sort of tree (its leaf, below 0 for a dead one). */
  onCrack: (x: number, y: number, z: number, k: number, leaf: number) => void = () => {};
  /** What pushing a fallen tree takes out of the truck: metres a second for each tonne it weighs. Whoever moves the truck takes it and clears it. */
  readonly drag = { x: 0, z: 0, hit: 0, at: new THREE.Vector3() };
  /** How many are moving, so a quiet frame costs nothing. */
  private busy = 0;

  constructor(private land: Land, private forest: Forest, surf: Surfaces) {
    const add = (src: THREE.BufferGeometry, k: number, h: number, r: number, trunk: number, low: number, limb: boolean) => {
      // The same mesh as the standing ones, plus where each one broke.
      const g = new THREE.BufferGeometry(), f = forest.fallen(k), cut = new THREE.InstancedBufferAttribute(new Float32Array(EACH * 4).fill(WHOLE), 4);
      for (const [n, a] of Object.entries(src.attributes)) g.setAttribute(n, a);
      g.setIndex(src.index);
      g.setAttribute('aCut', cut);
      const mesh = new THREE.InstancedMesh(g, f.mat, EACH);
      mesh.customDepthMaterial = f.depth;
      this.lay(mesh);
      this.kinds.push({ mesh, cut, logs: [], next: 0, h, r, trunk, low, model: k, limb });
    };
    forest.nearGeo.forEach((g, k) => { const m = forest.size(k); add(g, k, m.h, m.r, m.trunk, m.h > 16 ? 0.45 : 0.22, false); this.trunks.push(measure(g, m.h, m.trunk)); });
    forest.nearGeo.forEach((g, k) => { if (forest.size(k).h < 3) return; this.limbOf[k] = this.kinds.length; add(bough(g, 40 + k), k, BOUGH.h, BOUGH.r, BOUGH.trunk, 0.3, true); });
    const torn = tornMaterial(surf);
    this.lay((this.ends = new THREE.InstancedMesh(splinters(), torn, ENDS)));
    this.lay((this.plates = new THREE.InstancedMesh(rootPlate(), torn, PLATES)));
    this.lay((this.pits = new THREE.InstancedMesh(pit(), torn, PLATES)));
    this.pits.castShadow = false;
    for (const m of [this.ends, this.plates, this.pits]) for (let i = 0; i < m.instanceMatrix.count; i++) m.setColorAt(i, WHITE);
    const mats = forest.nearGeo.map((_, k) => forest.stub(k)), none = stub(forest.nearGeo[0], new THREE.Vector4(0, 0, forest.size(0).trunk, 0.4));
    for (let i = 0; i < STUBS; i++) {
      const mesh = new THREE.Mesh(none, mats[0].mat);
      mesh.customDepthMaterial = mats[0].depth;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.visible = mesh.matrixAutoUpdate = false;
      this.stubs.push({ mesh, mats, tree: null, end: -1 });
      this.group.add(mesh);
    }
    settle(this.group);
  }
  private lay(mesh: THREE.InstancedMesh) {
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.count = 0;
    mesh.visible = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(mesh);
  }
  private show(mesh: THREE.InstancedMesh, i: number, m: THREE.Matrix4, c?: THREE.Color) {
    mesh.setMatrixAt(i, m);
    mesh.instanceMatrix.needsUpdate = true;
    if (c) { mesh.setColorAt(i, c); mesh.instanceColor!.needsUpdate = true; }
    if (i >= mesh.count) mesh.count = i + 1;
    mesh.visible = true;
  }
  private woodOf(k: Kind) {
    const l = this.forest.size(k.model).leaf;
    return l < 0 ? WOOD.dead : k.limb ? WOOD.limb : l >= 4 ? WOOD.pine : WOOD.pale;
  }

  /** Lets go of a tree or limb of kind `k`, broken `cut` up the model (or not at all), with a plate of earth `plate` metres across the middle. */
  private take(k: number, x: number, y: number, z: number, s: number, rot: number, cut: number, plate = 0): Log {
    const K = this.kinds[k], slot = K.next;
    K.next = (slot + 1) % EACH;
    const L = (K.logs[slot] ??= { on: false, model: k, slot, age: 0, still: 0, rests: false, asleep: false, p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), s: 1, H: 1, c: 1, It: 1, Ia: 1, mass: 1, met: -9, paid: 0, base: 0, plate: 0, end: this.endNext++ % ENDS, plateAt: -1, cut: new THREE.Vector4(), spin: 0, cracked: false, limb: K.limb, hard: [], soft: [] });
    if (L.plateAt >= 0) this.plateOf[L.plateAt] = null;
    const whole = cut <= 0, H = K.h * s, base = whole ? 0 : cut * s, len = H - base, c = base + len * (plate ? 0.32 : 0.42), r = K.r * s, tr = K.limb ? { x: 0, z: 0, r: K.trunk } : ringAt(this.trunks[k], Math.max(0, cut));
    // The crown is widest a little above its middle. Its big limbs hold the trunk up off the ground; the twigs outside them only cushion it.
    const share = AT.map((f) => (base + f * len) / H), crown = share.map((f) => (f < K.low ? 0 : r * Math.sin(Math.PI * clamp((f - K.low) / (1.06 - K.low), 0, 1)) ** 0.7));
    Object.assign(L, { on: true, age: 0, still: 0, rests: false, asleep: false, met: -9, paid: 0, mass: 2.2 * len * (K.trunk * s) ** 2 + plate ** 3 * 0.5, s, H, c, base, plate, plateAt: -1, spin: Math.random() * 6.283, cracked: K.limb, It: (len * len) / 14 + 0.05, Ia: Math.max(0.12 * r * r, (len * len) / 240) });
    L.hard = share.map((f, i) => Math.max(K.trunk * s * (1 - 0.75 * f), crown[i] * 0.24));
    L.soft = crown.map((v) => v * 0.8);
    L.cut.set(tr.x, tr.z, tr.r, whole ? WHOLE : cut);
    K.cut.setXYZW(slot, L.cut.x, L.cut.y, L.cut.z, L.cut.w);
    K.cut.needsUpdate = true;
    if (plate) {
      const i = this.plateNext++ % PLATES;
      const was = this.plateOf[i];
      if (was) was.plateAt = -1;
      this.plateOf[i] = L;
      L.plateAt = i;
    }
    L.q.setFromAxisAngle(_a.set(0, 1, 0), rot);
    L.p.set(x, y + c, z);
    L.v.set(0, 0, 0);
    L.w.set(0, 0, 0);
    K.mesh.count = Math.max(K.mesh.count, slot + 1);
    K.mesh.visible = true;
    this.ends.setColorAt(L.end, this.woodOf(K));
    if (this.ends.instanceColor) this.ends.instanceColor.needsUpdate = true;
    this.write(L);
    this.busy++;
    return L;
  }

  /** Leaves the bottom of a tree standing, torn off `cut` up the model. It held on longest on the side it fell to. */
  private stand(t: Tree, cut: number, dx: number, dz: number) {
    const S = this.stubs[(this.stubNext = (this.stubNext + 1) % STUBS)], tr = ringAt(this.trunks[t.model], cut), c = new THREE.Vector4(tr.x, tr.z, tr.r, cut), m = S.mesh;
    if (S.tree) S.tree.stub = 0;
    if (S.end >= 0) m.geometry.dispose(); else S.end = this.endNext++ % ENDS;
    m.geometry = stub(this.forest.nearGeo[t.model], c);
    m.material = S.mats[t.model].mat;
    m.customDepthMaterial = S.mats[t.model].depth;
    m.matrix.compose(_p.set(t.x, t.y, t.z), _q.setFromAxisAngle(_a.set(0, 1, 0), t.rot), _s.setScalar(t.s));
    m.matrixWorld.copy(m.matrix);
    m.visible = true;
    S.tree = t;
    t.stub = cut * t.s;
    // Splinters lean the way it went.
    const l = hypot(dx, dz) || 1, to = Math.atan2(-dz / l, dx / l) - t.rot;
    _m2.compose(_p.set(tr.x, cut, tr.z), _q.setFromAxisAngle(_a.set(0, 1, 0), to), _s.set(tr.r * 0.98, tr.r * (0.9 + Math.random() * 0.7), tr.r * 0.98));
    _m2.multiply(_m.set(1, 0.14, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1));
    this.show(this.ends, S.end, _m.multiplyMatrices(m.matrixWorld, _m2), this.woodOf(this.kinds[t.model]));
  }
  /** A broken stem is hit again and goes altogether. */
  shatter(t: Tree, vx: number, vz: number) {
    const S = this.stubs.find((q) => q.tree === t);
    if (!S) return;
    S.mesh.visible = false;
    S.tree = null;
    this.show(this.ends, S.end, _m.makeScale(0, 0, 0));
    this.stand(t, Math.min(0.4 / t.s, this.trunks[t.model].limb * 0.5), vx, vz);
  }

  /** Knocked over. `side` is which side of the truck met it: it goes over that way, and on ahead. */
  fell(t: Tree, vel: THREE.Vector3, side: number) {
    const T = this.trunks[t.model], bush = this.kinds[t.model].h < 3;
    // It goes where the bumper meets it. Brush is too limber to break and is torn out whole.
    const cut = bush ? 0 : Math.min((0.4 + Math.random() * 0.3) / t.s, T.limb * 0.85);
    const L = this.take(t.model, t.x, t.y, t.z, t.s, t.rot, cut), sp = hypot(vel.x, vel.z) || 1, dx = vel.x / sp, dz = vel.z / sp;
    const ox = -dz * side, oz = dx * side, fx = dx * 0.55 + ox, fz = dz * 0.55 + oz, l = hypot(fx, fz), turn = Math.min(1.5, 0.55 + sp * 0.03);
    L.v.set(dx * sp * 0.22 + ox * 1.6, 0.4, dz * sp * 0.22 + oz * 1.6);
    L.w.set((fz / l) * turn, (Math.random() - 0.5) * 0.8, (-fx / l) * turn);
    if (bush) return;
    this.stand(t, cut, fx, fz);
    this.falling.push({ L, k: 1, n: 1 });
  }
  /** Beaten by the wind: tipped out with its roots, or snapped part of the way up. Pines mostly snap; broad crowns in soft ground mostly tip. */
  uproot(t: Tree) {
    const K = this.kinds[t.model], T = this.trunks[t.model], bush = K.h < 3, pine = K.low > 0.4, snap = !bush && Math.random() < (pine ? 0.62 : 0.38);
    windAt(t.x, t.y + 6, t.z, _w);
    const wx = _w.x, wz = _w.z, l = hypot(wx, wz) || 1, cut = snap ? Math.min(K.h * (0.1 + Math.random() * 0.24), T.limb * 0.92) : 0, plate = snap || bush ? 0 : clamp(K.trunk * t.s * 4.6, 0.55, 1.9);
    const L = this.take(t.model, t.x, t.y, t.z, t.s, t.rot, cut, plate);
    L.v.set(wx, 0, wz).multiplyScalar(snap ? 0.16 : 0.08).setY(snap ? 1 : 0.6);
    L.w.set((wz / l) * 0.8, (Math.random() - 0.5) * (plate ? 0.3 : 1.2), (-wx / l) * 0.8);
    if (snap) this.stand(t, cut, wx, wz);
    if (plate) {
      // The hole lies the way the ground does.
      const g = (x: number, z: number) => this.land.terrain(x, z), nx = g(t.x - 1, t.z) - g(t.x + 1, t.z), nz = g(t.x, t.z - 1) - g(t.x, t.z + 1);
      _q.setFromUnitVectors(_a.set(0, 1, 0), _n.set(nx / 2, 1, nz / 2).normalize());
      this.show(this.pits, L.plateAt, _m.compose(_p.set(t.x, g(t.x, t.z), t.z), _q, _s.set(plate * 1.02, Math.min(1.3, plate), plate * 1.02)));
    }
    if (!bush) this.falling.push({ L, k: 1.4, n: 2 });
  }

  /** Limbs that crack off a tree as it goes or as it lands. */
  private shed({ L, k, n }: { L: Log; k: number; n: number }) {
    const K = this.kinds[L.model], to = this.limbOf[K.model];
    _u.set(0, 1, 0).applyQuaternion(L.q);
    const f = 0.62, y = along(L, f), x = L.p.x + _u.x * y, z = L.p.z + _u.z * y, high = L.p.y + _u.y * y;
    this.onCrack(x, high, z, k, this.forest.size(K.model).leaf);
    for (let i = 0; i < n; i++) {
      const at = along(L, Math.max(0.4, (K.low * L.H - L.base) / (L.H - L.base)) + Math.random() * 0.4), a = Math.random() * 6.283, d = K.r * L.s * (0.3 + Math.random() * 0.45), s = clamp(L.H / 13, 0.6, 1.35) * (0.6 + Math.random() * 0.55);
      _k.set(Math.cos(a) * d, 0, Math.sin(a) * d).applyQuaternion(L.q);
      const px = L.p.x + _u.x * at + _k.x, pz = L.p.z + _u.z * at + _k.z, py = Math.max(this.land.ground(px, pz) + 0.3, L.p.y + _u.y * at + _k.y);
      const B = this.take(to, px, py, pz, s, a, 0.06);
      B.q.setFromEuler(_e.set((Math.random() - 0.5) * 2.4, a, (Math.random() - 0.5) * 2.4));
      B.v.set(L.v.x * 0.6 + (_k.x / d) * (1 + k), 0.6 + Math.random() * 1.6 * k, L.v.z * 0.6 + (_k.z / d) * (1 + k));
      B.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(4);
    }
  }

  clear() {
    this.busy = 0;
    for (const k of this.kinds) {
      for (const l of k.logs) if (l) l.on = false;
      k.next = k.mesh.count = 0;
      k.mesh.visible = false;
    }
    for (const q of this.stubs) { q.mesh.visible = false; if (q.tree) q.tree.stub = 0; q.tree = null; }
    for (const m of [this.ends, this.plates, this.pits]) { for (let i = 0; i < m.count; i++) m.setMatrixAt(i, _m.makeScale(0, 0, 0)); m.count = 0; m.visible = false; }
    this.plateOf = [];
    this.falling = [];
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
    // Two a frame at most, so a line of trees coming down together does not stall it.
    for (let i = 0; i < 2 && this.falling.length; i++) this.shed(this.falling.shift()!);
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
    const sail = along(L, 0.66);
    _p.copy(_u).multiplyScalar(sail).add(L.p);
    windAt(_p.x, _p.y, _p.z, _w).sub(L.v);
    const sp = _w.length();
    if (sp > 0.1) {
      _r.copy(_u).multiplyScalar(sail * 0.35);
      _w.divideScalar(sp);
      // Lying down it is in the slow air at the ground, and its weight and broken branches hold it until that is strong enough to drag it.
      const down = L.rests && Math.abs(_u.y) < 0.6, a = (L.limb ? 0.012 : L.plate ? 0.004 : 0.0055) * sp * sp * (down ? 0.3 : 1);
      if (!down || a > 4.5) this.push(L, _w, Math.min(0.5 * sp, (down ? a - 3 : a) * dt));
    }
    let touch = 0, lean = 0;
    for (let i = 0; i < AT.length; i++) {
      // The edge of the root plate is what it stands on once it leans.
      const y = along(L, AT[i]), hard = i === 0 && L.plate ? Math.max(L.hard[0], L.plate * 0.92 * Math.sqrt(Math.max(0, 1 - _u.y * _u.y))) : L.hard[i], soft = L.soft[i];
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
      if (!L.cracked && i > 2 && _s.y < -2) { L.cracked = true; this.falling.push({ L, k: Math.min(2.2, 0.5 - _s.y * 0.2), n: 2 + Math.floor(Math.random() * 2.6) }); }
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
      const y = along(L, (i / N) * 0.86), px = L.p.x + _u.x * y, py = L.p.y + _u.y * y, pz = L.p.z + _u.z * y;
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
          if (L.age - L.met > 1.2 && -vn > 3 && L.mass > 0.08) {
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
    if (L.cut.w > 0) {
      const R = L.cut.z;
      _m2.compose(_p.set(L.cut.x, L.cut.w, L.cut.y), _q.setFromEuler(_e.set(Math.PI, L.spin, 0)), _s.set(R * 0.98, R * (0.8 + 0.12 * L.spin), R * 0.98));
      this.show(this.ends, L.end, _m2.premultiply(_m));
    } else if (L.end < this.ends.count) this.show(this.ends, L.end, _m2.makeScale(0, 0, 0));
    if (L.plateAt >= 0) this.show(this.plates, L.plateAt, _m2.compose(_p.set(0, 0, 0), _q.identity(), _s.setScalar(L.plate / L.s)).premultiply(_m));
  }

  /** For tests: where each fallen tree is and how far its trunk is above or below the surface. */
  report() {
    return this.kinds.flatMap((K) => K.logs.filter((l) => l?.on).map((l) => {
      const u = new THREE.Vector3(0, 1, 0).applyQuaternion(l.q);
      const gaps = AT.map((f) => { const y = along(l, f); return l.p.y + u.y * y - this.land.ground(l.p.x + u.x * y, l.p.z + u.z * y); });
      return { model: l.model, limb: l.limb, plate: l.plate, base: l.base, height: l.H, x: l.p.x, z: l.p.z, lean: Math.acos(clamp(u.y, -1, 1)) * 57.3, asleep: l.asleep, age: l.age, low: Math.min(...gaps), foot: gaps[0], tip: gaps[AT.length - 1], v: l.v.length() };
    }));
  }
}
