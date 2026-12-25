import * as THREE from 'three';
import { clamp, hypot } from '../core/math';
import { U } from '../storm/shared';
import { windAt } from './debris';
import { leanOfTree, type Forest, type Tree } from './flora';
import type { Land } from './land';
import type { Surfaces } from './textures';
import { followed } from '../render/fine';
import { Flock, type Lit } from './flock';
import { settle } from '../render/pose';
import { clear, deepest, near, nearest, type Block } from './clash';
import { BOUGH, bough, measure, pit, ringAt, rootPlate, splinters, stub, tornMaterial, wood, type Ring, type Trunk } from './fracture';

const EACH = 12;
/** How many broken stems, root plates and torn ends there can be at once. The oldest make way. */
const STUBS = 40, PLATES = 18, ENDS = 260;
const WHOLE = -99;
/** Places along the trunk that can touch something, as shares of its height. */
const AT = [0, 0.16, 0.33, 0.5, 0.66, 0.83, 1];
const G = 9.81;

/** A tree that is down, or on its way. `p` is its balance point; the trunk runs along its own y. */
interface Log {
  on: boolean; model: number; slot: number; age: number; still: number; hang: number; rests: boolean; asleep: boolean;
  /** Where it was and which way it lay when it last got anywhere, and how long ago that is. */
  from: THREE.Vector3; way: THREE.Vector3; stay: number;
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
  /** What stands near enough to fall against, looked up once a frame. */
  posts: Tree[]; blocks: Block[]; logs: Log[];
  /** What it was last touching: standing trees (and how tall they were), buildings, other fallen trees (and how old they were). It moves again when one goes. */
  on1: Tree[]; tall: number[]; on2: Block[]; on3: Log[]; old: number[];
  /** Steps since it last leaned on something. */
  free: number;
  /** Its place among those moving this frame. */
  turn: number;
}
/** What else is standing round about. */
export interface Around { tree: (x: number, z: number, r: number, f: (t: Tree) => void) => void; block: (x: number, z: number, r: number, f: (b: Block) => void) => void }
export interface Body { x: number; y: number; z: number; s: number; c: number; vx: number; vz: number }

// Only for what is told to the picture: it is told in the middle of working out a fall, where all the others are in use.
const _go = new THREE.Vector3(), _at = new THREE.Vector3();
const _r = new THREE.Vector3(), _n = new THREE.Vector3(), _u = new THREE.Vector3(), _w = new THREE.Vector3(), _t = new THREE.Vector3(), _a = new THREE.Vector3(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const _a0 = new THREE.Vector3(), _a1 = new THREE.Vector3(), _b0 = new THREE.Vector3(), _b1 = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _f = new THREE.Vector3(), _rb = new THREE.Vector3(), _ub = new THREE.Vector3();
const _g: Ring = { x: 0, z: 0, r: 0 };
const _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _k = new THREE.Vector3(), _e = new THREE.Euler();
const WOOD = { pale: new THREE.Color(0.62, 0.46, 0.27), pine: new THREE.Color(0.7, 0.47, 0.25), dead: new THREE.Color(0.4, 0.35, 0.29), limb: new THREE.Color(0.66, 0.52, 0.32) }, WHITE = new THREE.Color(1, 1, 1);
interface Kind { flock: Flock; logs: Log[]; next: number; h: number; r: number; trunk: number; low: number; model: number; limb: boolean }
/** Metres from the balance point of the place `f` of the way along what there is of the trunk. */
const along = (L: Log, f: number) => L.base + f * (L.H - L.base) - L.c;

/**
 * Felled and uprooted trees. Each is a long stiff body with its weight a little below the middle, touching the ground along its whole length: it goes over about
 * its foot, comes down on its branches, and ends up lying on whatever is there: road, field, its own stem, a tree still standing, another tree or a roof. Leaves that would be under the surface are pressed flat on it by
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
  private ends: Flock;
  private plates: Flock;
  private pits: Flock;
  private endNext = 0;
  private falling: { L: Log; k: number; n: number }[] = [];
  /** Wood giving way: where, how hard, and what sort of tree (its leaf, below 0 for a dead one). */
  onCrack: (x: number, y: number, z: number, k: number, leaf: number) => void = () => {};
  /** What pushing a fallen tree takes out of the truck: metres a second for each tonne it weighs. Whoever moves the truck takes it and clears it. */
  readonly drag = { x: 0, z: 0, hit: 0, at: new THREE.Vector3() };
  /** How many are moving, so a quiet frame costs nothing. */
  private busy = 0;
  private moving: Log[] = [];

  constructor(private land: Land, private forest: Forest, surf: Surfaces, private around: Around) {
    const near = forest.swap(0);
    forest.nearGeo.forEach((g, k) => {
      const m = forest.size(k), f = forest.fallen(k);
      this.kinds.push({ flock: new Flock(this.group, EACH, forest.full[k], forest.farGeo[k], f.mat, { swap: forest.swap(k), end: 1e9, r: m.h, own: 'cut', shadow: true, depth: f.depth }), logs: [], next: 0, h: m.h, r: m.r, trunk: m.trunk, low: m.h > 16 ? 0.45 : 0.22, model: k, limb: false });
      this.trunks.push(measure(g, m.h, m.trunk));
    });
    forest.nearGeo.forEach((g, k) => {
      if (forest.size(k).h < 3) return;
      const f = forest.fallen(k);
      this.limbOf[k] = this.kinds.length;
      this.kinds.push({ flock: new Flock(this.group, EACH, bough(g, 40 + k), bough(g, 40 + k, true), f.mat, { swap: near, end: 400, r: BOUGH.h, own: 'cut', shadow: true, depth: f.depth }), logs: [], next: 0, h: BOUGH.h, r: BOUGH.r, trunk: BOUGH.trunk, low: 0.3, model: k, limb: true });
    });
    const torn = followed(tornMaterial(surf));
    this.ends = new Flock(this.group, ENDS, splinters(), splinters(true), torn, { swap: near, end: 300, r: 2.5, own: 'tint', shadow: true });
    this.plates = new Flock(this.group, PLATES, rootPlate(), rootPlate(true), torn, { swap: near * 1.5, end: 600, r: 2, own: 'tint', shadow: true });
    this.pits = new Flock(this.group, PLATES, pit(), pit(true), torn, { swap: near * 1.5, end: 250, r: 2, own: 'tint', shadow: false });
    for (const q of [this.plates, this.pits]) for (let i = 0; i < PLATES; i++) q.tint(i, WHITE);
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
  /** Puts a piece where it is and says how fast it moves, so that the picture can follow it: with the tree it belongs to, or not at all. */
  private show(q: Flock, i: number, m: THREE.Matrix4, L?: Log) {
    if (!L || L.asleep) { q.put(i, m); return; }
    q.put(i, m, _go.crossVectors(L.w, _at.setFromMatrixPosition(m).sub(L.p)).add(L.v), L.w);
  }
  private woodOf(k: Kind) {
    const l = this.forest.size(k.model).leaf;
    return l < 0 ? WOOD.dead : k.limb ? WOOD.limb : l >= 4 ? WOOD.pine : WOOD.pale;
  }

  /** Lets go of a tree or limb of kind `k`, broken `cut` up the model (or not at all), with a plate of earth `plate` metres across the middle. */
  private take(k: number, x: number, y: number, z: number, s: number, rot: number, cut: number, plate = 0): Log {
    const K = this.kinds[k], slot = K.next;
    K.next = (slot + 1) % EACH;
    const L = (K.logs[slot] ??= { on: false, model: k, slot, age: 0, still: 0, hang: 0, rests: false, asleep: false, from: new THREE.Vector3(), way: new THREE.Vector3(), stay: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), s: 1, H: 1, c: 1, It: 1, Ia: 1, mass: 1, met: -9, paid: 0, base: 0, plate: 0, end: this.endNext++ % ENDS, plateAt: -1, cut: new THREE.Vector4(), spin: 0, cracked: false, limb: K.limb, hard: [], soft: [], posts: [], blocks: [], logs: [], on1: [], tall: [], on2: [], on3: [], old: [], free: 99, turn: 0 });
    if (L.plateAt >= 0) this.plateOf[L.plateAt] = null;
    const whole = cut <= 0, H = K.h * s, base = whole ? 0 : cut * s, len = H - base, c = base + len * (plate ? 0.32 : 0.42), r = K.r * s, tr = K.limb ? { x: 0, z: 0, r: K.trunk } : ringAt(this.trunks[k], Math.max(0, cut));
    // The crown is widest a little above its middle. Its big limbs hold the trunk up off the ground; the twigs outside them only cushion it.
    const share = AT.map((f) => (base + f * len) / H), crown = share.map((f) => (f < K.low ? 0 : r * Math.sin(Math.PI * clamp((f - K.low) / (1.06 - K.low), 0, 1)) ** 0.7));
    Object.assign(L, { on: true, age: 0, still: 0, hang: 0, stay: 0, rests: false, asleep: false, met: -9, paid: 0, mass: 2.2 * len * (K.trunk * s) ** 2 + plate ** 3 * 0.5, s, H, c, base, plate, plateAt: -1, spin: Math.random() * 6.283, cracked: K.limb, free: 99, It: (len * len) / 14 + 0.05, Ia: Math.max(0.12 * r * r, (len * len) / 240) });
    L.hard = share.map((f, i) => Math.max(K.trunk * s * (1 - 0.75 * f), crown[i] * 0.24));
    L.soft = crown.map((v) => v * 0.8);
    L.cut.set(tr.x, tr.z, tr.r, whole ? WHOLE : cut);
    K.flock.cut(slot, L.cut);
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
    for (const a of [L.posts, L.blocks, L.logs, L.on1, L.tall, L.on2, L.on3, L.old]) a.length = 0;
    this.ends.tint(L.end, this.woodOf(K));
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
    this.ends.tint(S.end, this.woodOf(this.kinds[t.model]));
    this.show(this.ends, S.end, _m.multiplyMatrices(m.matrixWorld, _m2));
  }
  /** A broken stem is hit again and goes altogether. */
  shatter(t: Tree, vx: number, vz: number) {
    const S = this.stubs.find((q) => q.tree === t);
    if (!S) return;
    S.mesh.visible = false;
    S.tree = null;
    this.ends.hide(S.end);
    this.stand(t, Math.min(0.4 / t.s, this.trunks[t.model].limb * 0.5), vx, vz);
  }

  /** Knocked over. `side` is which side of the truck met it: it goes over that way, and on ahead. */
  fell(t: Tree, vel: THREE.Vector3, side: number) {
    const T = this.trunks[t.model], bush = this.kinds[t.model].h < 3;
    // It goes where the bumper meets it. Brush is too limber to break and is torn out whole.
    const cut = bush ? 0 : Math.min((0.4 + Math.random() * 0.3) / t.s, T.limb * 0.85);
    const L = this.take(t.model, t.x, t.y, t.z, t.s, t.rot, cut), sp = hypot(vel.x, vel.z) || 1, dx = vel.x / sp, dz = vel.z / sp;
    this.tip(L, t);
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
    this.tip(L, t);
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

  /** It sets out from as far over as the wind had it, or it would spring upright first. Its foot, or the place it broke, stays where it is. */
  private tip(L: Log, t: Tree) {
    const { x, z } = leanOfTree(t, L.H, _f), l = hypot(x, z);
    if (l < 0.05) return;
    L.q.premultiply(_q.setFromAxisAngle(_a.set(z / l, 0, -x / l), Math.atan((0.8 * l) / L.H)));
    L.p.set(t.x, t.y + L.base, t.z).addScaledVector(_u.set(0, 1, 0).applyQuaternion(_q), L.c - L.base);
    this.write(L);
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
      k.next = 0;
      k.flock.clear();
    }
    for (const q of this.stubs) { q.mesh.visible = false; if (q.tree) q.tree.stub = 0; q.tree = null; }
    for (const q of [this.ends, this.plates, this.pits]) q.clear();
    this.plateOf = [];
    this.falling = [];
  }

  update(dt: number, b: Body) {
    if (!this.busy && !this.kinds.some((k) => k.flock.n)) return;
    const n = Math.max(1, Math.ceil(dt * 100)), h = dt / n, tp = U.uTPos.value, reach = U.uTR.value.x * 1.6 + 25;
    this.busy = 0;
    this.moving.length = 0;
    for (const K of this.kinds) {
      if (!K.flock.n) continue;
      for (const L of K.logs) {
        if (!L?.on) continue;
        if (L.asleep) {
          // Woken by the truck, by what it leans on giving way, or by a wind that could shift it.
          if (this.close(L, b) && (b.vx * b.vx + b.vz * b.vz > 0.3) && this.shove(L, b, 0)) L.asleep = false;
          else if (this.adrift(L)) L.asleep = false;
          else if (U.uTR.value.w > 0.3 && hypot(L.p.x - tp.x, L.p.z - tp.z) < reach && windAt(L.p.x, L.p.y + 1, L.p.z, _w).lengthSq() > 45 * 45) L.asleep = false;
          else continue;
          L.still = L.stay = 0;
        }
        L.turn = this.moving.push(L);
      }
    }
    const M = this.moving;
    this.busy = M.length;
    for (const L of M) { L.age += dt; this.look(L, dt); }
    // All of them a little at a time, so two that meet agree on where they are.
    for (let i = 0; i < n; i++) for (const L of M) this.step(L, h, this.close(L, b) ? b : null);
    for (const L of M) {
      this.write(L);
      // Pushed to and fro between two sides of a thin wall it has speed and yet gets nowhere. What holds on to something and stays where it is lies still.
      _u.set(0, 1, 0).applyQuaternion(L.q);
      if (L.p.distanceToSquared(L.from) > 0.001 || _u.distanceToSquared(L.way) > 0.001) { L.from.copy(L.p); L.way.copy(_u); L.stay = 0; }
      else if ((L.free < 8 || L.rests) && (L.stay += dt) > 2) L.asleep = true;
    }
    // Two a frame at most, so a line of trees coming down together does not stall it.
    for (let i = 0; i < 2 && this.falling.length; i++) this.shed(this.falling.shift()!);
  }

  /** Sorts what is down by how far off it is, for the next picture. */
  arrange(cam: THREE.Vector3, lit?: Lit) {
    for (const k of this.kinds) k.flock.arrange(cam, lit);
    this.ends.arrange(cam, lit);
    this.plates.arrange(cam, lit);
    this.pits.arrange(cam, lit);
  }

  /** The holes nearest to the view: where, and the square of how far no grass grows. */
  holes(cam: THREE.Vector3, out: THREE.Vector3[]) {
    this.pits.nearest(cam, out);
  }

  private close(L: Log, b: Body) {
    return (L.p.x - b.x) ** 2 + (L.p.z - b.z) ** 2 < (L.H * 0.6 + 4) ** 2;
  }
  /** Whether something it was leaning on has gone or moved. */
  private adrift(L: Log) {
    for (let i = 0; i < L.on1.length; i++) if (this.tall(L.on1[i]) !== L.tall[i]) return true;
    for (const b of L.on2) if (!b.on()) return true;
    for (let i = 0; i < L.on3.length; i++) { const o = L.on3[i]; if (!o.on || o.age < L.old[i] || (!o.asleep && o.v.lengthSq() > 0.1)) return true; }
    return false;
  }
  /** How much of a tree is standing, metres. */
  private tall(t: Tree) {
    return t.stub ? t.stub : t.alive ? this.forest.size(t.model).h * t.s * 0.92 : 0;
  }
  /** Finds what is near enough for a tree to meet this frame. */
  private look(L: Log, dt: number) {
    const r = Math.max(L.c - L.base, L.H - L.c) + 0.6 + L.v.length() * dt, x = L.p.x, z = L.p.z;
    L.posts.length = L.blocks.length = L.logs.length = L.on1.length = L.tall.length = L.on2.length = L.on3.length = L.old.length = 0;
    const post = (t: Tree) => { if ((t.x - x) ** 2 + (t.z - z) ** 2 < (r + 0.8) ** 2) L.posts.push(t); };
    for (const s of this.stubs) if (s.tree) post(s.tree);
    this.around.tree(x, z, r, post);
    this.around.block(x, z, r, (b) => { if (b.c.distanceToSquared(L.p) < (r + b.r) ** 2) L.blocks.push(b); });
    // Loose limbs lie through one another; there are too many for it to show.
    for (const K of this.kinds) {
      if (!K.flock.n || (L.limb && K.limb)) continue;
      for (const o of K.logs) if (o?.on && o !== L && (o.asleep || o.limb || (!L.limb && o.turn > L.turn)) && o.p.distanceToSquared(L.p) < (r + o.H * 0.6 + 0.6) ** 2) L.logs.push(o);
    }
  }

  /** The straight line up the wood that is left of a fallen tree, from `a` along `d`. */
  private stem(L: Log, u: THREE.Vector3, a: THREE.Vector3, d: THREE.Vector3) {
    const r = this.girth(L, L.base).r, y = L.base + Math.min(r, (L.H - L.base) * 0.2);
    a.copy(L.p).addScaledVector(u, y - L.c);
    d.copy(u).multiplyScalar(L.H * 0.93 - y);
    return y;
  }
  /** Where the middle of the wood is and how thick, `y` metres up a fallen tree. */
  private girth(L: Log, y: number) {
    const K = this.kinds[L.model];
    if (L.limb) { _g.x = _g.z = 0; _g.r = K.trunk * L.s * (1 - (0.8 * y) / L.H); return _g; }
    wood(this.trunks[L.model], y / L.s, K.h, _g);
    _g.x *= L.s; _g.z *= L.s; _g.r *= L.s;
    return _g;
  }

  /** Keeps it from passing through whatever stands or lies near it. */
  private meet(L: Log, dt: number) {
    if (!L.posts.length && !L.blocks.length && !L.logs.length) return;
    const y0 = this.stem(L, _u, _a0, _a1);
    const len = _a1.length();
    for (const t of L.posts) {
      const up = this.tall(t);
      if (!up) continue;
      const T = this.trunks[t.model], h = this.forest.size(t.model).h, cap = wood(T, up / t.s, h, _g).r * t.s, top = Math.max(0.02, up - cap);
      if (L.p.y - L.H > t.y + top) continue;
      const c = Math.cos(t.rot), k = Math.sin(t.rot);
      nearest(_a0, _a1, _b0.set(t.x, t.y - 0.6, t.z), _b1.set(0, top + 0.6, 0));
      // Trunks are not quite straight, so look again from where the middle of the wood really is.
      wood(T, Math.max(0, (near.t * (top + 0.6) - 0.6) / t.s), h, _g);
      _b0.x += (_g.x * c + _g.z * k) * t.s; _b0.z += (_g.z * c - _g.x * k) * t.s;
      nearest(this.bent(L, y0 + near.s * len), _a1, _b0, _b1);
      const s = near.s, y = near.t * (top + 0.6) - 0.6;
      wood(T, Math.max(0, y / t.s), h, _g);
      const rb = _g.r * t.s;
      _b0.set(t.x + (_g.x * c + _g.z * k) * t.s, t.y + y, t.z + (_g.z * c - _g.x * k) * t.s);
      // It hangs on the splinters of a broken end more than it does on bark.
      if (this.against(L, y0 + s * len, _a0, s, rb, null, dt, t.stub && y > top - 0.05 ? 0.8 : 0.4)) { L.on1.push(t); L.tall.push(up); }
    }
    for (const o of L.logs) {
      _ub.set(0, 1, 0).applyQuaternion(o.q);
      const yo = this.stem(o, _ub, _b0, _b1);
      nearest(_a0, _a1, _b0, _b1);
      const lo = _b1.length(), ga = this.girth(o, yo + near.t * lo);
      _c.set(ga.x, 0, ga.z).applyQuaternion(o.q).add(_b0);
      nearest(this.bent(L, y0 + near.s * len), _a1, _c, _b1);
      const s = near.s, at = near.t, y = yo + at * lo, g = this.girth(o, y), rb = g.r;
      _b0.addScaledVector(_b1, at).add(_f.set(g.x, 0, g.z).applyQuaternion(o.q));
      if (this.against(L, y0 + s * len, _a0, s, rb, o, dt, 0.45)) { L.on3.push(o); L.old.push(o.age); }
    }
    for (const b of L.blocks) {
      if (!b.on()) continue;
      const deep = deepest(b, _a0, _a1);
      // Along a flat roof or wall it lies on both ends as well as its middle.
      for (let i = 0; i < 3; i++) {
        const s = i ? i - 1 : deep;
        if (i && Math.abs(s - deep) < 0.08) continue;
        const g = this.girth(L, y0 + s * len), r = g.r;
        _d.copy(_a0).addScaledVector(_a1, s).add(_f.set(g.x, 0, g.z).applyQuaternion(L.q));
        const gap = clear(b, _d, _n) - r;
        if (gap < 0.5 && this.bump(L, _r.copy(_d).addScaledVector(_n, -r).sub(L.p), gap, null, dt, 0.5) && !L.on2.includes(b)) L.on2.push(b);
      }
    }
  }
  /** The foot of the line up it, moved over to pass through the middle of the wood at height `y`. */
  private bent(L: Log, y: number) {
    const g = this.girth(L, y);
    return _d.set(g.x, 0, g.z).applyQuaternion(L.q).add(_a0);
  }
  /** One place on it, `s` of the way along the line at height `y`, against round wood `rb` thick with its middle at `_b0`. */
  private against(L: Log, y: number, a: THREE.Vector3, s: number, rb: number, o: Log | null, dt: number, grip: number) {
    const g = this.girth(L, y), ra = g.r;
    _d.copy(a).addScaledVector(_a1, s).add(_f.set(g.x, 0, g.z).applyQuaternion(L.q));
    _n.subVectors(_d, _b0);
    const d = _n.length(), gap = d - ra - rb;
    if (gap > 0.5) return false;
    if (d > 1e-3) _n.divideScalar(d); else _n.set(0, 1, 0);
    _c.copy(_b0).addScaledVector(_n, rb);
    if (o) _rb.subVectors(_c, o.p);
    return this.bump(L, _r.subVectors(_c, L.p), gap, o, dt, grip);
  }
  /** Stops it at a touch, `_n` being the way out and `r` the place. The other one, if it is free to move, takes its share. */
  private bump(L: Log, r: THREE.Vector3, gap: number, o: Log | null, dt: number, grip: number) {
    _s.crossVectors(L.w, r).add(L.v);
    if (o && !o.asleep) _s.sub(_f.crossVectors(o.w, _rb)).sub(o.v);
    // Met before it gets there, so a fast tip cannot jump through.
    const vn = _s.dot(_n), want = gap > 0 ? -gap / dt : Math.min(1.6, Math.max(0, -gap - 0.012) * 7);
    if (vn < want) {
      if (o?.asleep && vn < -1.5 && L.mass * -vn > o.mass * 0.6) { o.asleep = false; o.still = 0; }
      const free = o && !o.asleep, ease = (d: THREE.Vector3) => this.give(L, d) / L.mass + (free ? this.give(o, d, _rb, _ub) / o.mass : 0);
      const p = (want - vn) / ease(_n);
      this.push(L, _n, p / L.mass);
      if (free) this.push(o, _n, -p / o.mass, _rb, _ub);
      _s.addScaledVector(_n, -vn);
      const slip = _s.length();
      if (slip > 1e-3) {
        _f.copy(_s).divideScalar(-slip);
        const q = Math.min(slip / ease(_f), grip * p);
        this.push(L, _f, q / L.mass);
        if (free) this.push(o, _f, -q / o.mass, _rb, _ub);
      }
      if (!L.cracked && vn < -3 && L.age > 0.3) { L.cracked = true; this.falling.push({ L, k: Math.min(2, 0.4 - vn * 0.15), n: 2 }); }
    }
    if (gap > 0.05) return false;
    L.free = 0;
    return true;
  }

  /** Changes speed and turn by a push of `j` (per kilogram) along `d` at `r` from the balance point. */
  private push(L: Log, d: THREE.Vector3, j: number, r = _r, u = _u) {
    L.v.addScaledVector(d, j);
    _t.crossVectors(r, d).multiplyScalar(j);
    const roll = _t.dot(u);
    L.w.addScaledVector(_t, 1 / L.It).addScaledVector(u, roll * (1 / L.Ia - 1 / L.It));
  }
  /** How easily the point `r` gives when pushed along `d`. */
  private give(L: Log, d: THREE.Vector3, r = _r, u = _u) {
    _t.crossVectors(r, d);
    const roll = _t.dot(u);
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
    L.free++;
    L.on1.length = L.tall.length = L.on2.length = L.on3.length = L.old.length = 0;
    this.meet(L, dt);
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
          const j = Math.min(f, 14) * dt * 0.3;
          this.push(L, _n.set(0, 1, 0), j);
          // And they catch in the grass, so it does not skate along on them.
          _s.crossVectors(L.w, _r).add(L.v).setY(0);
          const slip = _s.length();
          if (slip > 1e-3) { _n.copy(_s).divideScalar(-slip); this.push(L, _n, Math.min(slip / this.give(L, _n), 0.7 * j)); }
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
    if (L.free === 0) {
      // Caught between two things, or between one and the ground: once more, now that each has pushed.
      L.on1.length = L.tall.length = L.on2.length = L.on3.length = L.old.length = 0;
      this.meet(L, dt);
    }
    if (b) this.shove(L, b, dt);
    // A broad crown can carry a trunk clear of the ground; once that has all but stopped it is down too.
    L.rests = touch > 1 || (touch > 0 && lean > 0) || (lean > 1 && L.v.lengthSq() < 1.5);
    // Hung up on something, it creaks to a stop.
    const hung = L.free < 8, on = L.on1.length + L.on2.length + L.on3.length, calm = L.v.lengthSq() < 0.01 && L.w.lengthSq() < 0.01;
    // Its twigs catch in the other tree's, tighter the longer it hangs there. A limb on a single branch would twitch for a minute and a half without that.
    L.hang = hung && !L.rests ? L.hang + dt : 0;
    const caught = L.limb ? clamp(L.hang - 1, 0, 6) : 0;
    const held = L.rests || (hung && (touch > 0 || lean > 0 || on > 1)) || (calm && touch + lean + on > 0) || caught > 3;
    const damp = Math.exp(-(L.rests ? 2.2 : hung ? 0.9 + caught * 1.5 : 0.12) * dt);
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
    if (L.v.lengthSq() > 0.06 || L.w.lengthSq() > (L.limb ? (L.age > 3 ? 1 : 0.2) : 0.025)) L.still = 0;
    else L.still = Math.max(0, L.still + (held ? dt : -dt * 0.5));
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
    // The model stands on its own foot, below the balance point.
    _p.set(0, -L.c, 0).applyQuaternion(L.q).add(L.p);
    this.show(this.kinds[L.model].flock, L.slot, _m.compose(_p, L.q, _s.set(L.s, L.s, L.s)), L);
    if (L.cut.w > 0) {
      const R = L.cut.z;
      _m2.compose(_p.set(L.cut.x, L.cut.w, L.cut.y), _q.setFromEuler(_e.set(Math.PI, L.spin, 0)), _s.set(R * 0.98, R * (0.8 + 0.12 * L.spin), R * 0.98));
      this.show(this.ends, L.end, _m2.premultiply(_m), L);
    } else this.ends.hide(L.end);
    if (L.plateAt >= 0) this.show(this.plates, L.plateAt, _m2.compose(_p.set(0, 0, 0), _q.identity(), _s.setScalar(L.plate / L.s)).premultiply(_m), L);
  }

  /** The crowns of trees that are down or in the air, no more than `r` metres off, as balls: where, and how far the leaves reach. */
  crowns(x: number, z: number, r: number, f: (x: number, y: number, z: number, r: number) => void) {
    for (const K of this.kinds) for (const L of K.logs) {
      if (!L?.on || hypot(L.p.x - x, L.p.z - z) > r) continue;
      _u.set(0, 1, 0).applyQuaternion(L.q);
      for (let i = 0; i < AT.length; i++) if (L.soft[i] > 0.8) {
        const y = along(L, AT[i]);
        f(L.p.x + _u.x * y, L.p.y + _u.y * y, L.p.z + _u.z * y, L.soft[i]);
      }
    }
  }
  /** Whole trees with both ends off the ground: where the middle is and how tall. */
  aloft(f: (p: THREE.Vector3, tall: number) => void) {
    for (const L of this.moving) {
      if (!L.on || L.limb || L.free < 20 || L.H < 4) continue;
      _u.set(0, 1, 0).applyQuaternion(L.q);
      const over = (k: number) => { const y = along(L, k); return L.p.y + _u.y * y - this.land.terrain(L.p.x + _u.x * y, L.p.z + _u.z * y); };
      if (over(0) > 3 && over(1) > 3) f(L.p, L.H);
    }
  }
  /** For tests: the wood itself, as places along it (x, y, z, thickness). */
  private wire(l: Log, u: THREE.Vector3) {
    return Array.from({ length: 41 }, (_, i) => {
      const y = l.base + ((l.H * 0.9 - l.base) * i) / 40, g = this.girth(l, y), at = new THREE.Vector3(g.x, 0, g.z).applyQuaternion(l.q).add(l.p).addScaledVector(u, y - l.c);
      return [at.x, at.y, at.z, g.r];
    });
  }
  /** For tests: where each fallen tree is and how far its trunk is above or below the surface. */
  report() {
    return this.kinds.flatMap((K) => K.logs.filter((l) => l?.on).map((l) => {
      const u = new THREE.Vector3(0, 1, 0).applyQuaternion(l.q);
      const gaps = AT.map((f) => { const y = along(l, f); return l.p.y + u.y * y - this.land.ground(l.p.x + u.x * y, l.p.z + u.z * y); });
      return { model: l.model, limb: l.limb, plate: l.plate, base: l.base, height: l.H, x: l.p.x, z: l.p.z, lean: Math.acos(clamp(u.y, -1, 1)) * 57.3, asleep: l.asleep, age: l.age, low: Math.min(...gaps), foot: gaps[0], tip: gaps[AT.length - 1], v: l.v.length(), w: l.w.length(), on: l.on1.length + l.on2.length + l.on3.length, stem: this.wire(l, u) };
    }));
  }
}
