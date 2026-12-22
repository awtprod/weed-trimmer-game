import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { asset, AssetName } from '../core/assets';

const _q = new THREE.Quaternion();
const _p = new THREE.Quaternion();
const _d = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);
type Side = 'l' | 'r';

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
  readonly meshes: THREE.SkinnedMesh[] = [];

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
    for (const s of ['l', 'r']) {
      seg(`upperarm_${s}`, `lowerarm_${s}`);
      seg(`lowerarm_${s}`, `hand_${s}`);
      seg(`thigh_${s}`, `calf_${s}`);
      seg(`calf_${s}`, `foot_${s}`);
      // Knuckle line. Turning a finger about it closes the fist.
      const across = this.at.get(`pinky_01_${s}`)!.clone().sub(this.at.get(`index_01_${s}`)!).normalize();
      if (s === 'r') across.negate();
      this.curl.set(s, across);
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
  fingers(s: Side, hand: THREE.Quaternion, bend: number, point = 0) {
    const ax = this.curl.get(s)!;
    for (const f of ['index', 'middle', 'ring', 'pinky']) {
      const k = f === 'index' ? bend * (1 - point) : bend + point * (1.35 - bend);
      for (let i = 1; i <= 3; i++) this.turn(`${f}_0${i}_${s}`, hand.clone().multiply(_q.setFromAxisAngle(ax, k * i * 0.8)));
    }
  }
}
export const armDir = (e: THREE.Euler, elbow: number) => {
  const q = new THREE.Quaternion().setFromEuler(e);
  return { up: DOWN.clone().applyQuaternion(q), lo: DOWN.clone().applyQuaternion(q.multiply(_q.setFromAxisAngle(_d.set(1, 0, 0), elbow))) };
};
