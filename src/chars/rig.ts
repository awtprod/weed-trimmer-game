import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { asset, AssetName } from '../core/assets';

const _q = new THREE.Quaternion();
const _p = new THREE.Quaternion();
const _d = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
export type Side = 'l' | 'r';
const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;
/** Of each finger: half its thickness, metres, how far its last joint is from the tip, and how far its joints can bend. */
const THICK = [0.0105, 0.0088, 0.009, 0.0084, 0.0072], TIP = [0.026, 0.021, 0.022, 0.021, 0.018], MOST = [[0.55, 0.9, 1.1], [1.5, 1.75, 1.1]];
/** The turn that takes the x axis along `a`, and the y axis as near to `b` as that leaves it. */
const frame = (a: THREE.Vector3, b: THREE.Vector3, out = new THREE.Quaternion()) => {
  _x.copy(a).normalize();
  _z.crossVectors(_x, b).normalize();
  _y.crossVectors(_z, _x);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
};
/** The bend of every joint of a hand, thumb first and from the palm outwards, from open (0) to a fist (1), with the index pointing or not. */
export const shape = (grip: number, point = 0): number[] => FINGERS.flatMap((_, j) => {
  if (!j) return [0.2, 0.35, 0.4].map((k) => k * (grip + point * 0.4));
  const k = (j === 1 ? grip * (1 - point) : grip + point * Math.max(0, 1 - grip)) * (0.84 + j * 0.06) * 0.8;
  return [k, k, k];
});

/** Poses a skinned person by saying where limbs point, so nothing depends on how the bones were rolled. */
export class Rig {
  readonly root: THREE.Object3D;
  readonly bones = new Map<string, THREE.Bone>();
  /** World rotation each bone rests at, and where it sits, with the feet at the origin. */
  readonly rest = new Map<string, THREE.Quaternion>();
  readonly at = new Map<string, THREE.Vector3>();
  private world = new Map<string, THREE.Quaternion>();
  private dir = new Map<string, THREE.Vector3>();
  private curl = new Map<string, THREE.Vector3>();
  /** Per arm: how long its two halves are, and backwards the turns that each half and the hand are at rest in. The hand's is by its fingers and its palm. */
  private arms = {} as Record<Side, { a: number; b: number; up: THREE.Quaternion; lo: THREE.Quaternion; hand: THREE.Quaternion; along: THREE.Vector3; palm: THREE.Vector3; thumb: THREE.Vector3 }>;
  readonly meshes: THREE.SkinnedMesh[] = [];
  /** How far a wrist can get from its shoulder. */
  get span() { return this.arms.l.a + this.arms.l.b; }

  constructor(name: AssetName) {
    this.root = clone(asset(name));
    this.root.updateMatrixWorld(true);
    this.root.traverse((o) => {
      if ((o as THREE.Bone).isBone) {
        this.bones.set(o.name, o as THREE.Bone);
        this.rest.set(o.name, o.getWorldQuaternion(new THREE.Quaternion()));
        this.at.set(o.name, o.getWorldPosition(new THREE.Vector3()));
      }
      if ((o as THREE.SkinnedMesh).isSkinnedMesh) this.meshes.push(o as THREE.SkinnedMesh);
    });
    const seg = (a: string, b: string) => this.dir.set(a, this.at.get(b)!.clone().sub(this.at.get(a)!).normalize());
    for (const s of ['l', 'r'] as const) {
      seg(`upperarm_${s}`, `lowerarm_${s}`);
      seg(`lowerarm_${s}`, `hand_${s}`);
      seg(`thigh_${s}`, `calf_${s}`);
      seg(`calf_${s}`, `foot_${s}`);
      // Knuckle line. Turning a finger about it closes the fist.
      const across = this.at.get(`pinky_01_${s}`)!.clone().sub(this.at.get(`index_01_${s}`)!).normalize();
      if (s === 'r') across.negate();
      this.curl.set(s, across);
      // Nobody stands with their arms quite straight, and the way they are bent shows which way the elbow folds.
      const at = (n: string) => this.at.get(`${n}_${s}`)!, u = this.dir.get(`upperarm_${s}`)!, l = this.dir.get(`lowerarm_${s}`)!, fold = u.clone().cross(l), way = at('middle_01').clone().sub(at('hand')).normalize();
      const palm = across.clone().cross(way).normalize(), t = at('thumb_03').clone().sub(at('thumb_01')).normalize();
      this.arms[s] = {
        a: at('upperarm').distanceTo(at('lowerarm')), b: at('lowerarm').distanceTo(at('hand')), up: frame(u, fold).invert(), lo: frame(l, fold).invert(), hand: frame(way, palm).invert(), along: l, palm,
        thumb: t.clone().cross(at('ring_01').clone().addScaledVector(palm, 0.03).sub(at('thumb_02')).normalize()).normalize(),
      };
    }
  }
  /** The bone's own axes in the character's space, for hanging things off it. */
  mount(bone: string) {
    const g = new THREE.Group();
    const b = this.bones.get(bone)!;
    g.applyMatrix4(b.matrixWorld.clone().invert());
    b.add(g);
    return g;
  }
  begin() {
    this.world.clear();
  }
  private parentWorld(b: THREE.Object3D): THREE.Quaternion {
    const p = b.parent as THREE.Bone;
    if (!p?.isBone) return this.rootRest(b);
    const w = this.world.get(p.name);
    if (w) return w;
    // An untouched parent just follows its own parent.
    const q = this.parentWorld(p).clone().multiply(p.quaternion);
    this.world.set(p.name, q);
    return q;
  }
  /** How far a bone has turned from its rest pose. */
  private turned(b: THREE.Bone) {
    return (this.world.get(b.name) ?? this.parentWorld(b).clone().multiply(b.quaternion)).clone().multiply(_p.copy(this.rest.get(b.name)!).invert());
  }
  /** Where a bone has got to, in character space. Set its parents first. */
  place(bone: string): THREE.Vector3 {
    const b = this.bones.get(bone)!, p = b.parent as THREE.Bone, at = this.at.get(bone)!;
    return p?.isBone ? at.clone().sub(this.at.get(p.name)!).applyQuaternion(this.turned(p)).add(this.place(p.name)) : at.clone();
  }
  private base = new Map<string, THREE.Quaternion>();
  private rootRest(b: THREE.Object3D) {
    let q = this.base.get(b.name);
    if (!q) {
      q = this.rest.get(b.name)!.clone().multiply(b.quaternion.clone().invert());
      this.base.set(b.name, q);
    }
    return q;
  }
  /** Turns a bone to `q` away from its rest pose, in character space. Set parents first. */
  turn(bone: string, q: THREE.Quaternion) {
    const b = this.bones.get(bone)!;
    const w = q.clone().multiply(this.rest.get(bone)!);
    b.quaternion.copy(_p.copy(this.parentWorld(b)).invert().multiply(w));
    this.world.set(bone, w);
  }
  /** Points a limb along `d`, carrying `twist` about its own length. */
  aim(bone: string, d: THREE.Vector3, body: THREE.Quaternion, twist = 0) {
    const from = _d.copy(this.dir.get(bone)!).applyQuaternion(body);
    const q = new THREE.Quaternion().setFromUnitVectors(from, d).multiply(body);
    if (twist) q.premultiply(_q.setFromAxisAngle(d, twist));
    this.turn(bone, q);
    return q;
  }
  /**
   * Reaches with an arm: the wrist to `to`, the elbow out towards `out`, the fingers along `way` with the palm facing `palm`, all in character space. The elbow
   * folds the way elbows do, and the forearm rolls with the hand. Hands back the turn of the hand, for `hold`.
   */
  reach(s: Side, to: THREE.Vector3, out: THREE.Vector3, way: THREE.Vector3, palm: THREE.Vector3) {
    const m = this.arms[s], d = to.clone().sub(this.place(`upperarm_${s}`)), full = Math.max(1e-4, d.length()), L = Math.min(Math.max(full, Math.abs(m.a - m.b) + 0.03), (m.a + m.b) * 0.997);
    d.divideScalar(full);
    const side = out.clone().addScaledVector(d, -out.dot(d)).normalize(), x = (m.a * m.a + L * L - m.b * m.b) / (2 * L), elbow = d.clone().multiplyScalar(x).addScaledVector(side, Math.sqrt(Math.max(0, m.a * m.a - x * x)));
    const lo = d.multiplyScalar(L).sub(elbow).normalize(), fold = elbow.clone().cross(lo);
    this.turn(`upperarm_${s}`, frame(elbow, fold).multiply(m.up));
    const arm = frame(lo, fold).multiply(m.lo), hand = frame(way, palm).multiply(m.hand);
    // The part of the hand's turn that is about the forearm. Rolling a hand over takes half the forearm along.
    _q.copy(arm).invert().multiply(hand);
    let roll = 2 * Math.atan2(_q.x * m.along.x + _q.y * m.along.y + _q.z * m.along.z, _q.w);
    if (roll > Math.PI) roll -= 2 * Math.PI;
    if (roll < -Math.PI) roll += 2 * Math.PI;
    this.turn(`lowerarm_${s}`, arm.premultiply(_q.setFromAxisAngle(lo, roll * 0.55)));
    this.turn(`hand_${s}`, hand);
    return hand;
  }
  /** The turn of a hand whose fingers run along `way` with the palm facing `palm`. */
  palm(s: Side, way: THREE.Vector3, palm: THREE.Vector3) {
    return frame(way, palm).multiply(this.arms[s].hand);
  }
  /** The turn of each finger at the palm, and the axis its joints bend about. */
  private knuckle(s: Side, j: number, hand: THREE.Quaternion, spread: number, out: THREE.Quaternion) {
    const m = this.arms[s];
    out.copy(hand);
    if (j) out.multiply(_q.setFromAxisAngle(m.palm, (s === 'l' ? -1 : 1) * (j - 2.2) * 0.13 * spread));
    return j ? this.curl.get(s)! : m.thumb;
  }
  /** Bends the joints of a hand that has been turned to `hand`. */
  hold(s: Side, hand: THREE.Quaternion, joints: number[], spread: number) {
    const base = new THREE.Quaternion();
    FINGERS.forEach((f, j) => {
      const ax = this.knuckle(s, j, hand, spread, base);
      let k = j ? 0 : -spread * 0.25;
      for (let i = 0; i < 3; i++) this.turn(`${f}_0${i + 1}_${s}`, base.clone().multiply(_q.setFromAxisAngle(ax, (k += joints[j * 3 + i]))));
    });
  }
  /**
   * Closes a hand round something, the way hands do it: every joint bends until the part of the finger past it touches, and the joints further out go on from there.
   * `solid` says how far a spot is from whatever is there, in character space. Hands back the bends, for `hold`.
   */
  close(s: Side, wrist: THREE.Vector3, hand: THREE.Quaternion, solid: (p: THREE.Vector3) => number): number[] {
    const out: number[] = [], base = new THREE.Quaternion(), p = new THREE.Vector3(), d = new THREE.Vector3(), root = this.at.get(`hand_${s}`)!;
    FINGERS.forEach((f, j) => {
      const at = [1, 2, 3].map((i) => this.at.get(`${f}_0${i}_${s}`)!), bones = [at[1].clone().sub(at[0]), at[2].clone().sub(at[1]), at[2].clone().sub(at[1]).setLength(TIP[j])], ax = this.knuckle(s, j, hand, 0, base), most = MOST[j ? 1 : 0], from = at[0].clone().sub(root).applyQuaternion(hand).add(wrist);
      // The outermost part of the finger that would be touching something with these bends, or -1.
      const touch = (b: number[]) => {
        let hit = -1, k = 0;
        p.copy(from);
        for (let i = 0; i < 3; i++) {
          d.copy(bones[i]).applyQuaternion(_q.setFromAxisAngle(ax, (k += b[i]))).applyQuaternion(base);
          for (const t of [0.35, 0.7, 1]) if (solid(_x.copy(p).addScaledVector(d, t)) < THICK[j]) hit = i;
          p.add(d);
        }
        return hit;
      };
      let b = [0, 0, 0], done = 0;
      // Fingers lift off a surface they would start out inside of.
      while (touch(b) >= 0 && b[0] > -0.6) b = [b[0] - 0.04, 0, 0];
      for (let n = 0; n < 90 && done < 3; n++) {
        const next = b.map((v, i) => (i < done ? v : Math.min(most[i], v + (j ? [0.03, 0.03, 0.02][i] : 0.02)))), hit = touch(next);
        if (hit >= done) done = hit + 1;
        else if (hit >= 0) break;
        else b = next;
      }
      out.push(...b);
    });
    return out;
  }
}
