import * as THREE from 'three';
import { asset, AssetName } from '../core/assets';
import { followed, room } from '../render/fine';
import { U } from '../storm/shared';
import { BONES, clip, hipAt, rotAt, TURNS } from './moves';

export type Act = 'film' | 'photo' | 'call' | 'walk' | 'run' | 'sprint' | 'nervous' | 'look' | 'wave' | 'cheer' | 'talk' | 'point' | 'crouch' | 'dive' | 'stroll' | 'stagger' | 'listen' | 'wait' | 'text' | 'sit' | 'turnL' | 'turnR' | 'brace' | 'cover';
type Sex = 'M' | 'F';
const ACTS: Act[] = ['walk', 'run', 'sprint', 'nervous', 'look', 'wave', 'cheer', 'talk', 'call', 'photo', 'point', 'crouch', 'film', 'dive', 'stroll', 'stagger', 'listen', 'wait', 'text', 'sit', 'turnL', 'turnR', 'brace', 'cover'];
/** Posed here, limb by limb, because nobody has captured them: how many frames each, and how long it takes. */
const POSED: Partial<Record<Act, [frames: number, secs: number]>> = { dive: [1, 1], brace: [24, 1.7], cover: [24, 2.3] };
const NB = 52;
const HALF = THREE.DataUtils.toHalfFloat;
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).normalize();
/** What is in the hand: nothing, a phone held up to film, one at the ear, one at the eye, or one being read. */
const PROP: Partial<Record<Act, number>> = { film: 1, call: 2, photo: 3, text: 4 };

interface Span { at: number; n: number; secs: number; pace: number }
/** Every pose of every clip for one build of body, as skinning matrices in a texture. All the men share one and all the women another. */
class Moves {
  readonly tex: THREE.DataTexture;
  readonly span = {} as Record<Act, Span>;
  /** Phone in the hand, undone back to the rest pose the mesh is stored in. */
  readonly phone: THREE.Matrix4[] = [];

  constructor(name: AssetName, sex: Sex) {
    const root = asset(name);
    root.updateMatrixWorld(true);
    const bone = BONES.map((b) => root.getObjectByName(b)!);
    const parent = bone.map((b) => BONES.indexOf(b.parent!.name));
    const restQ = bone.map((b) => b.getWorldQuaternion(new THREE.Quaternion()));
    const at = bone.map((b) => b.getWorldPosition(new THREE.Vector3()));
    const off = bone.map((_, i) => (parent[i] < 0 ? new THREE.Vector3() : at[i].clone().sub(at[parent[i]]).applyQuaternion(restQ[parent[i]].clone().invert())));
    const undo = bone.map((_, i) => new THREE.Matrix4().compose(at[i], restQ[i], new THREE.Vector3(1, 1, 1)).invert());
    const ix = (b: string) => BONES.indexOf(b);
    // Parents first, whatever order the file lists them in.
    const order: number[] = [];
    while (order.length < NB) for (let i = 0; i < NB; i++) if (!order.includes(i) && (parent[i] < 0 || order.includes(parent[i]))) order.push(i);

    const src: { act: Act; frames: number[]; secs: number; pace: number }[] = ACTS.map((act) => {
      const own = POSED[act], c = own ? null : act === 'film' ? clip(`nervous${sex}`) : act === 'sit' ? clip(`rest${sex}`) : act === 'crouch' || act === 'point' ? clip(act) : clip(act + sex);
      return { act, frames: c ? Array.from({ length: c.n }, (_, i) => c.at + i) : Array(own![0]).fill(0), secs: c?.secs ?? own![1], pace: c?.pace ?? 0 };
    });
    const rows = src.reduce((s, c) => s + c.frames.length, 0);
    const W = NB * 3;
    const data = new Uint16Array(W * rows * 4);
    const q = BONES.map(() => new THREE.Quaternion()), p = BONES.map(() => new THREE.Vector3());
    const m = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1), h = new THREE.Vector3(), t = new THREE.Vector3(), turn = new THREE.Quaternion();
    const segs = (a: string, b: string) => at[ix(b)].clone().sub(at[ix(a)]).normalize();
    const aim = (b: string, next: string, d: THREE.Vector3, body: THREE.Quaternion) => {
      const from = segs(b, next).applyQuaternion(body);
      const k = new THREE.Quaternion().setFromUnitVectors(from, d.applyQuaternion(body)).multiply(body);
      q[ix(b)].copy(k).multiply(restQ[ix(b)]);
      return k;
    };
    const follow = (b: string, k: THREE.Quaternion) => q[ix(b)].copy(k).multiply(restQ[ix(b)]);
    const curl = (s: 'l' | 'r', hand: THREE.Quaternion, bend: number) => {
      const ax = at[ix(`pinky_01_${s}`)].clone().sub(at[ix(`index_01_${s}`)]).normalize();
      if (s === 'r') ax.negate();
      for (const f of ['index', 'middle', 'ring', 'pinky']) for (let i = 1; i <= 3; i++) follow(`${f}_0${i}_${s}`, hand.clone().multiply(turn.setFromAxisAngle(ax, bend * i * 0.8)));
      for (let i = 1; i <= 3; i++) follow(`thumb_0${i}_${s}`, hand);
    };
    const pitch = (a: number) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), a), level = new THREE.Quaternion();
    /** Bends a leg so that its ankle is at a point, knee forward. The hips hang straight. */
    const plant = (s: 'l' | 'r', x: number, y: number, z: number, toe: number) => {
      const H = at[ix(`thigh_${s}`)].clone().sub(at[0]).add(h), d = new THREE.Vector3(x, y, z).sub(H), l1 = at[ix(`calf_${s}`)].distanceTo(at[ix(`thigh_${s}`)]), l2 = at[ix(`foot_${s}`)].distanceTo(at[ix(`calf_${s}`)]), D = Math.min(d.length(), l1 + l2 - 0.004), c = (l1 * l1 + D * D - l2 * l2) / (2 * l1 * D);
      d.normalize();
      const n = new THREE.Vector3(0, 0, 1).addScaledVector(d, -d.z).normalize(), up = d.clone().multiplyScalar(c).addScaledVector(n, Math.sqrt(1 - c * c)), knee = H.clone().addScaledVector(up, l1);
      aim(`thigh_${s}`, `calf_${s}`, up.clone(), level);
      aim(`calf_${s}`, `foot_${s}`, H.addScaledVector(d, D).sub(knee).normalize(), level);
      follow(`foot_${s}`, pitch(toe)); follow(`ball_${s}`, pitch(Math.min(toe, 0.1)));
    };
    let row = 0;
    for (const c of src) {
      const first = row;
      c.frames.forEach((f, fi) => {
        const a = (fi / c.frames.length) * Math.PI * 2;
        if (c.act === 'dive') {
          // Mid-leap, arms out. The body is laid flat by whoever places it.
          for (let i = 0; i < NB; i++) q[i].copy(restQ[i]);
          const b = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.12);
          ['spine_01', 'spine_02', 'spine_03', 'neck_01', 'clavicle_l', 'clavicle_r'].forEach((k) => follow(k, b));
          follow('head', new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.5));
          for (const [s, g] of [['l', 1], ['r', -1]] as const) {
            aim(`upperarm_${s}`, `lowerarm_${s}`, v3(g * 0.35, 0.85, 0.4), b);
            const k = aim(`lowerarm_${s}`, `hand_${s}`, v3(g * 0.1, 0.95, 0.3), b);
            follow(`hand_${s}`, k); curl(s, k, 0.1);
            aim(`thigh_${s}`, `calf_${s}`, v3(g * 0.12, -1, g * 0.25), new THREE.Quaternion());
            aim(`calf_${s}`, `foot_${s}`, v3(g * 0.05, -0.8, -0.6), new THREE.Quaternion());
            const e = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.7);
            follow(`foot_${s}`, e); follow(`ball_${s}`, e);
          }
          h.copy(at[0]);
        } else if (c.act === 'brace') {
          // Into the wind: one leg far back, knees bent, chin down, an arm up before the eyes and the other out for balance. Never still, because the wind is not.
          for (let i = 0; i < NB; i++) q[i].copy(restQ[i]);
          const w = 0.05 * Math.sin(a) + 0.03 * Math.sin(2 * a + 1.3), u = 0.04 * Math.sin(3 * a + 0.4);
          h.copy(at[0]).add(new THREE.Vector3(0.012 * Math.sin(a + 0.7), -0.13 + 0.012 * Math.sin(2 * a), 0.02));
          ['spine_01', 'spine_02', 'spine_03'].forEach((k, i) => follow(k, pitch(0.14 + i * 0.12 + w * (i + 1) * 0.4)));
          const b = pitch(0.38 + w);
          follow('neck_01', pitch(0.42 + w)); follow('head', pitch(0.34 + w * 0.6 + u));
          for (const s of ['l', 'r'] as const) follow(`clavicle_${s}`, b);
          aim('upperarm_r', 'lowerarm_r', v3(-0.42, 0.16 + u, 0.86), level);
          const k = aim('lowerarm_r', 'hand_r', v3(0.72, 0.62 + u, 0.2), level);
          follow('hand_r', k); curl('r', k, 0.18);
          aim('upperarm_l', 'lowerarm_l', v3(0.62 + u, -0.72, -0.12 + w), level);
          const m = aim('lowerarm_l', 'hand_l', v3(0.42, -0.6 + 2 * u, 0.62), level);
          follow('hand_l', m); curl('l', m, 0.12);
          plant('l', 0.13, at[ix('foot_l')].y, 0.27, 0);
          plant('r', -0.15, at[ix('foot_r')].y + 0.05, -0.43, 0.42);
        } else if (c.act === 'cover') {
          // Face down with both hands over the back of the head, feet scrabbling for a hold. Upright here: whoever places it lays it down.
          for (let i = 0; i < NB; i++) q[i].copy(restQ[i]);
          const w = 0.04 * Math.sin(2 * a), look = 0.3 - 0.22 * Math.max(0, Math.sin(a - 0.6)) ** 6;
          ['spine_01', 'spine_02', 'spine_03'].forEach((k) => follow(k, pitch(w * 0.5)));
          follow('neck_01', pitch(look * 0.7)); follow('head', pitch(look));
          for (const [s, g] of [['l', 1], ['r', -1]] as const) {
            follow(`clavicle_${s}`, level);
            aim(`upperarm_${s}`, `lowerarm_${s}`, v3(g * (0.5 + w), 0.82, 0.24), level);
            const k = aim(`lowerarm_${s}`, `hand_${s}`, v3(g * -0.8, 0.16, -0.56), level);
            follow(`hand_${s}`, k); curl(s, k, 0.4);
            const kick = Math.max(0, Math.sin(a * 2 + (g > 0 ? 0 : 2.6)));
            aim(`thigh_${s}`, `calf_${s}`, v3(g * (0.13 + 0.05 * kick), -1, 0.03 + 0.05 * kick), level);
            aim(`calf_${s}`, `foot_${s}`, v3(g * 0.05, -1, -0.05 - 0.2 * kick), level);
            follow(`foot_${s}`, pitch(1.15)); follow(`ball_${s}`, pitch(1.15));
          }
          h.copy(at[0]);
        } else {
          for (let i = 0; i < NB; i++) rotAt(f, i, q[i]);
          hipAt(f, h);
          if (c.act === 'film') {
            // Real weight shifts from the hips up, with both hands kept on the phone.
            const b = q[ix('spine_03')].clone().multiply(restQ[ix('spine_03')].clone().invert());
            const e = new THREE.Euler().setFromQuaternion(b, 'YXZ');
            b.setFromEuler(new THREE.Euler(e.x * 0.6, e.y * 0.6, e.z * 0.6, 'YXZ'));
            follow('spine_03', b);
            follow('neck_01', b); follow('head', b.clone().multiply(turn.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.1)));
            for (const [s, g] of [['l', 1], ['r', -1]] as const) {
              follow(`clavicle_${s}`, b);
              aim(`upperarm_${s}`, `lowerarm_${s}`, v3(g * 0.2, -0.86, 0.5), b);
              const k = aim(`lowerarm_${s}`, `hand_${s}`, v3(g * -0.42, 0.78 + Math.sin(a) * 0.015, 0.56), b);
              // Palms face each other across the phone.
              const w = k.clone().multiply(turn.setFromAxisAngle(segs(`lowerarm_${s}`, `hand_${s}`), g * -0.5));
              follow(`hand_${s}`, w); curl(s, w, 0.34);
            }
          }
        }
        for (const i of order) if (parent[i] < 0) p[i].copy(h); else p[i].copy(off[i]).applyQuaternion(q[parent[i]]).add(p[parent[i]]);
        let o = row * W * 4;
        for (let i = 0; i < NB; i++) {
          const e = m.compose(p[i], q[i], one).multiply(undo[i]).elements;
          for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) data[o++] = HALF(e[k * 4 + r]);
        }
        if (PROP[c.act] && fi === (c.act === 'photo' ? Math.round(c.frames.length * 0.45) : 0)) {
          const hr = ix('hand_r');
          const world = new THREE.Matrix4();
          if (c.act === 'film') {
            t.copy(p[ix('middle_02_l')]).add(p[ix('middle_02_r')]).multiplyScalar(0.5);
            world.compose(t.add(new THREE.Vector3(0, 0.035, 0.012)), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.12), one);
          } else if (c.act === 'photo') {
            t.copy(p[ix('index_02_l')]).add(p[ix('index_02_r')]).multiplyScalar(0.5);
            const out = t.clone().sub(p[ix('head')]).sub(new THREE.Vector3(0, 0.1, 0)).normalize(), side = p[ix('hand_l')].clone().sub(p[ix('hand_r')]).normalize(), up = new THREE.Vector3().crossVectors(out, side).normalize();
            world.makeBasis(side.crossVectors(up, out).normalize(), up, out).setPosition(t);
          } else if (c.act === 'text') {
            // In the right hand, the screen to the eyes.
            t.copy(p[ix('middle_01_r')]).lerp(p[ix('hand_r')], 0.12);
            const out = t.clone().sub(p[ix('head')]).sub(new THREE.Vector3(0, 0.09, 0.05)).normalize(), side = p[ix('middle_01_r')].clone().sub(p[ix('hand_r')]).cross(out).normalize();
            world.makeBasis(side, new THREE.Vector3().crossVectors(out, side).normalize(), out).setPosition(t.addScaledVector(out, -0.035));
          } else {
            // Flat against the ear, along the line of the palm.
            t.copy(p[ix('middle_01_r')]).lerp(p[ix('hand_r')], 0.35);
            const up = p[ix('index_01_r')].clone().sub(p[ix('pinky_01_r')]).normalize(), out = p[ix('head')].clone().add(new THREE.Vector3(0, 0.09, 0.03)).sub(t).normalize(), side = new THREE.Vector3().crossVectors(up, out).normalize();
            world.makeBasis(p[ix('middle_01_r')].clone().sub(p[ix('hand_r')]).normalize(), side, out).setPosition(t.addScaledVector(out, 0.035));
          }
          m.compose(p[hr], q[hr], one).multiply(undo[hr]);
          this.phone[PROP[c.act]! - 1] = m.clone().invert().multiply(world);
        }
        row++;
      });
      this.span[c.act] = { at: first, n: c.frames.length, secs: c.secs, pace: c.pace };
    }
    this.tex = new THREE.DataTexture(data, W, rows, THREE.RGBAFormat, THREE.HalfFloatType);
    this.tex.needsUpdate = true;
  }
}
const moves = new Map<Sex, Moves>();
const WOMEN = new Set([1, 3, 6, 9, 11, 15]);
const movesFor = (sex: Sex) => {
  let m = moves.get(sex);
  if (!m) moves.set(sex, (m = new Moves(sex === 'M' ? 'folk0' : 'folk1', sex)));
  return m;
};
/** Phones get maps a quarter of the size. */
function shrink(t: THREE.Texture) {
  const i = t.image as ImageBitmap, c = document.createElement('canvas');
  c.width = i.width / 2; c.height = i.height / 2;
  c.getContext('2d')!.drawImage(i, 0, 0, c.width, c.height);
  t.image = c;
  t.needsUpdate = true;
}

/** Bone matrices come from a texture, and two frames are mixed per person, so a crowd costs two draw calls per face. */
const HEAD = `#include <common>
precision highp sampler2D; uniform sampler2D tBone; attribute vec4 aFrame; attribute vec4 aBone; attribute vec4 aWeight; attribute float aProp; varying float vProp;
mat4 gSkin;
mat4 boneAt(int b, int f){ vec4 a = texelFetch(tBone, ivec2(b * 3, f), 0), c = texelFetch(tBone, ivec2(b * 3 + 1, f), 0), d = texelFetch(tBone, ivec2(b * 3 + 2, f), 0); return mat4(a.x, c.x, d.x, 0.0, a.y, c.y, d.y, 0.0, a.z, c.z, d.z, 0.0, a.w, c.w, d.w, 1.0); }
void pose(){ gSkin = mat4(0.0); int f0 = int(aFrame.x), f1 = int(aFrame.y); for (int i = 0; i < 4; i++) { float w = aWeight[i]; if (w < 0.004) continue; int b = int(aBone[i]); gSkin += w * (1.0 - aFrame.z) * boneAt(b, f0); if (aFrame.z > 0.004) gSkin += w * aFrame.z * boneAt(b, f1); } }`;
// The whole part of aFrame.w is what is in the hand, the rest how hard the wind blows. What is left of aProp on the body itself is how loosely the cloth hangs there.
const MOVE = 'vProp = aProp; vec3 transformed = (gSkin * vec4(position, 1.0)).xyz; if (aProp > 0.5 && abs(mod(aProp, 10.0) - floor(aFrame.w + 0.05)) > 0.5) transformed = vec3(0.0, -50.0, 0.0);';
const RIPPLE = 'if (aProp > 0.01 && aProp < 0.5) { float blow = fract(aFrame.w + 0.05) - 0.05; if (blow > 0.02) { float s = instanceMatrix[3].x * 3.1; transformed += objectNormal * (aProp * blow * 0.1 * (sin(dot(position, vec3(29.0, 23.0, 17.0)) + uTime * 31.0 + s) * sin(dot(position, vec3(-13.0, 35.0, 11.0)) - uTime * 19.0 + s) + 0.35)); } }';
/** Where clothes hang loose, by bone. Hands, feet and heads do not flap. */
const LOOSE: [RegExp, number][] = [[/^spine|^clavicle|^upperarm/, 0.4], [/^thigh|^calf/, 0.36], [/^lowerarm/, 0.26], [/^pelvis/, 0.3]];

/** One bystander, drawn many times. */
export class Extras {
  readonly group = new THREE.Group();
  readonly sex: Sex;
  private near: THREE.InstancedMesh;
  private far: THREE.InstancedMesh;
  private moves: Moves;
  private n = [0, 0];

  constructor(who: number, count: number, low: boolean, msaa = !low) {
    const name = `folk${who}` as AssetName;
    this.sex = WOMEN.has(who) ? 'F' : 'M';
    this.moves = movesFor(this.sex);
    const root = asset(name);
    root.updateMatrixWorld(true);
    const u = { tBone: { value: this.moves.tex }, uTime: U.uTime };
    const src = root.getObjectByName('near') as THREE.SkinnedMesh;
    const sm = src.material as THREE.MeshStandardMaterial;
    if (low) { shrink(sm.map!); if (sm.normalMap) shrink(sm.normalMap); }
    sm.map!.anisotropy = low ? 1 : 4;
    const mat = new THREE.MeshStandardMaterial({ map: sm.map, normalMap: sm.normalMap, alphaTest: 0.42, alphaToCoverage: msaa, roughness: 1, side: THREE.DoubleSide, envMapIntensity: 1.6 });
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u);
      s.vertexShader = s.vertexShader.replace('#include <common>', HEAD).replace('#include <beginnormal_vertex>', 'pose(); vec3 objectNormal = normalize(mat3(gSkin) * normal);').replace('#include <begin_vertex>', `${MOVE}\n${RIPPLE}`).replace('#include <common>', '#include <common>\nuniform float uTime;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vProp;')
        .replace('#include <map_fragment>', `if (vProp > 0.5) diffuseColor = vec4(vec3(0.012, 0.013, 0.016), 1.0); else {\n#include <map_fragment>\n}`)
        .replace('#include <roughnessmap_fragment>', 'vec4 slope = texture2D(normalMap, vNormalMapUv); float roughnessFactor = vProp > 0.5 ? 0.25 : mix(0.92, 0.42, slope.b);')
        .replace('#include <normal_fragment_maps>', 'if (vProp < 0.5) { vec2 k = (slope.xy * 2.0 - 1.0); normal = normalize(tbn * vec3(k, sqrt(max(0.05, 1.0 - dot(k, k))))); }')
        .replace('#include <emissivemap_fragment>', 'if (vProp > 9.5) totalEmissiveRadiance += vec3(0.30, 0.36, 0.40) * (0.5 + 0.5 * smoothstep(0.2, 0.7, vMapUv.y));');
    };
    mat.customProgramCacheKey = () => 'extras4';
    followed(mat);
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depth.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u);
      s.vertexShader = s.vertexShader.replace('#include <common>', HEAD).replace('#include <begin_vertex>', `pose(); ${MOVE}`);
    };
    depth.customProgramCacheKey = () => 'extras3d';
    const make = (part: string) => {
      const q = new THREE.InstancedMesh(this.body(root.getObjectByName(part) as THREE.SkinnedMesh, count), mat, count);
      q.customDepthMaterial = depth;
      q.frustumCulled = false;
      q.count = 0;
      q.visible = false;
      this.group.add(q);
      return q;
    };
    this.near = make('near');
    this.far = make('far');
  }

  /** The mesh in its rest pose, unpacked, with the phones added on. */
  private body(src: THREE.SkinnedMesh, count: number) {
    const g = src.geometry, n = g.getAttribute('position').count;
    const rest = new THREE.Matrix4().multiplyMatrices(src.skeleton.bones[0].matrixWorld, src.skeleton.boneInverses[0]).multiply(src.bindMatrix);
    const turn = new THREE.Matrix3().getNormalMatrix(rest);
    const remap = src.skeleton.bones.map((b) => BONES.indexOf(b.name));
    const boxes = [[0.158, 0.078, 0.009, 0], [0.15, 0.075, 0.009, 1], [0.15, 0.075, 0.009, 2], [0.075, 0.15, 0.009, 3]].map(([w, h, d, k]) => new THREE.BoxGeometry(w, h, d).applyMatrix4(this.moves.phone[k]));
    const total = n + boxes.reduce((s, b) => s + b.getAttribute('position').count, 0);
    const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), uv = new Float32Array(total * 2), bone = new Uint8Array(total * 4), wt = new Uint8Array(total * 4), prop = new Float32Array(total);
    const v = new THREE.Vector3(), a = (k: string) => g.getAttribute(k), loose = BONES.map((b) => LOOSE.find(([r]) => r.test(b))?.[1] ?? 0);
    const P = a('position'), N = a('normal'), T = a('uv'), J = a('skinIndex'), S = a('skinWeight');
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(rest).toArray(pos, i * 3);
      v.fromBufferAttribute(N, i).applyMatrix3(turn).normalize().toArray(nor, i * 3);
      uv[i * 2] = T.getX(i); uv[i * 2 + 1] = T.getY(i);
      let left = 255, best = 0;
      for (let j = 0; j < 4; j++) { bone[i * 4 + j] = remap[J.getComponent(i, j)]; const w = Math.round(S.getComponent(i, j) * 255); wt[i * 4 + j] = w; left -= w; if (w > wt[i * 4 + best]) best = j; }
      wt[i * 4 + best] += left;
      for (let j = 0; j < 4; j++) prop[i] += ((loose[bone[i * 4 + j]] ?? 0) * wt[i * 4 + j]) / 255;
    }
    const idx = Array.from(g.index!.array as Uint16Array);
    const hand = BONES.indexOf('hand_r');
    let o = n;
    boxes.forEach((b, k) => {
      const bp = b.getAttribute('position'), bn = b.getAttribute('normal'), bu = b.getAttribute('uv');
      for (const i of Array.from(b.index!.array)) idx.push(i + o);
      for (let i = 0; i < bp.count; i++, o++) {
        v.fromBufferAttribute(bp, i).toArray(pos, o * 3); v.fromBufferAttribute(bn, i).toArray(nor, o * 3);
        uv[o * 2] = bu.getX(i); uv[o * 2 + 1] = bu.getY(i);
        bone[o * 4] = hand; wt[o * 4] = 255;
        // The side toward the holder is the lit screen: the box lists that face last.
        prop[o] = k + 1 + (k !== 1 && i >= 20 ? 10 : 0);
      }
    });
    const q = new THREE.BufferGeometry();
    q.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    q.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    q.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    q.setAttribute('aBone', new THREE.BufferAttribute(bone, 4));
    q.setAttribute('aWeight', new THREE.BufferAttribute(wt, 4, true));
    q.setAttribute('aProp', new THREE.BufferAttribute(prop, 1));
    q.setAttribute('aFrame', new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4));
    room(q, count);
    q.setIndex(idx);
    return q;
  }

  /** Metres per second at which this act's feet stay put. */
  pace(a: Act) { return this.moves.span[a].pace; }
  secs(a: Act) { return this.moves.span[a].secs; }
  /** How far through a turn on the spot the body has got, 0..1, `secs` in. */
  round(a: 'turnL' | 'turnR', secs: number) {
    const t = TURNS[a + this.sex], x = Math.min(0.999, secs / this.moves.span[a].secs) * (t.length - 1), i = Math.floor(x);
    return (t[i] + (t[i + 1] - t[i]) * (x - i)) / t[t.length - 1];
  }
  /** Two frames and a mix for `act`, `secs` in. Somebody who runs off in the middle of `hold` still has the phone in their hand. */
  frame(act: Act, secs: number, out: THREE.Vector4, hold = act) {
    const s = this.moves.span[act], x = ((((secs / s.secs) % 1) + 1) % 1) * s.n, i = Math.floor(x) % s.n;
    return out.set(s.at + i, s.at + ((i + 1) % s.n), x - Math.floor(x), PROP[act] ?? PROP[hold] ?? 0);
  }
  begin() { this.n[0] = this.n[1] = 0; }
  /** `blow`: how hard the wind tugs at the clothes, 0..1. */
  put(m: THREE.Matrix4, f: THREE.Vector4, close: boolean, go: THREE.Vector3, blow = 0) {
    const k = close ? 0 : 1, q = close ? this.near : this.far, i = this.n[k]++;
    q.setMatrixAt(i, m);
    (q.geometry.getAttribute('aFrame') as THREE.InstancedBufferAttribute).setXYZW(i, f.x, f.y, f.z, f.w + 0.4 * blow);
    q.geometry.getAttribute('aGo').setXYZ(i, go.x, go.y, go.z);
  }
  flush(shadow: boolean) {
    [this.near, this.far].forEach((q, k) => {
      q.count = this.n[k];
      q.visible = q.count > 0;
      q.castShadow = shadow;
      if (q.count) { q.instanceMatrix.needsUpdate = true; q.geometry.getAttribute('aFrame').needsUpdate = q.geometry.getAttribute('aGo').needsUpdate = true; }
    });
  }
}
