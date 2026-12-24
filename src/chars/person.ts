import * as THREE from 'three';
import { clamp, damp, sat } from '../core/math';
import { Mesher } from '../vehicle/mesher';
import { armDir, Rig } from './rig';

export type Gesture = 'brace' | 'point' | 'hands' | 'camera' | 'cheer' | 'side' | 'wheel' | 'back';
interface Pose { l: [number, number, number, number]; r: [number, number, number, number]; lean: number; twist: number; grip: number; point: number }
// Per arm: shoulder pitch, shoulder spread, shoulder roll, elbow bend.
const POSES: Record<Gesture, Pose> = {
  brace: { l: [-0.95, 0.35, 0.1, -0.75], r: [-1.1, 0.4, 0.1, -0.5], lean: 0.05, twist: 0, grip: 0.9, point: 0 },
  point: { l: [-0.6, 0.35, 0, -1.2], r: [-1.25, 0.55, 0, -0.75], lean: 0.08, twist: 0.2, grip: 0.4, point: 1 },
  hands: { l: [-1.35, 1.05, 0.2, -1.75], r: [-1.35, 1.05, 0.2, -1.75], lean: -0.04, twist: 0, grip: 0.12, point: 0 },
  camera: { l: [-0.6, 0.2, 0, -1.25], r: [-0.5, 0.25, 0, -1.0], lean: 0.08, twist: 0.05, grip: 0.8, point: 0 },
  cheer: { l: [-2.3, 0.45, 0, -0.5], r: [-2.3, 0.45, 0, -0.5], lean: -0.06, twist: 0, grip: 1.1, point: 0 },
  side: { l: [-0.7, 0.35, 0, -1.0], r: [-1.15, 1.05, 0, -0.3], lean: 0, twist: -0.35, grip: 0.4, point: 1 },
  wheel: { l: [-0.95, 0.16, 0, -0.62], r: [-0.95, 0.16, 0, -0.62], lean: 0.02, twist: 0, grip: 1.05, point: 0 },
  back: { l: [-0.8, 0.3, 0, -1.1], r: [-1.4, 0.95, 0.4, -0.9], lean: -0.03, twist: -0.65, grip: 0.4, point: 1 },
};
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _i = new THREE.Quaternion();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();

export type PersonDetail = 'full' | 'face' | 'far';

interface PersonPart {
  m: THREE.SkinnedMesh;
  stdMat: THREE.MeshStandardMaterial;
  farMat: THREE.MeshLambertMaterial;
  nearGeo: THREE.BufferGeometry;
  farGeo: THREE.BufferGeometry;
  nearDic?: Record<string, number>;
  nearInf?: number[];
}

/** Skin, eyes and cloth. The normal map's blue channel holds shine, and vertex colour holds shade baked from the whole body. */
function flesh(mat: THREE.MeshStandardMaterial, name: string) {
  const skin = name === 'skin', eyes = name === 'eyes';
  mat.roughness = eyes ? 0.07 : 0.9;
  mat.envMapIntensity = eyes ? 1.5 : 1;
  if (mat.map) mat.map.anisotropy = 8;
  mat.onBeforeCompile = (s) => {
    let f = s.fragmentShader
      .replace('#include <color_fragment>', '')
      .replace('#include <aomap_fragment>', 'float shade = vColor.r; reflectedLight.indirectDiffuse *= shade; reflectedLight.indirectSpecular *= shade * shade; reflectedLight.directDiffuse *= mix(0.45, 1.0, shade); reflectedLight.directSpecular *= shade;');
    if (mat.normalMap) f = f
      .replace('#include <roughnessmap_fragment>', `vec4 slope = texture2D(normalMap, vNormalMapUv); float roughnessFactor = ${skin ? 'mix(0.62, 0.30, clamp(slope.b * 1.5, 0.0, 1.0))' : 'mix(0.95, 0.45, slope.b)'};`)
      .replace('#include <normal_fragment_maps>', `vec2 k = (slope.xy * 2.0 - 1.0) * ${skin ? '1.15' : '1.2'}; normal = normalize(tbn * vec3(k, sqrt(max(0.05, 1.0 - dot(k, k)))));`);
    // Light leaks through skin: red furthest, so the edge of a shadow glows instead of going grey.
    if (skin) f = f.replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment.replace('reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );', 'vec3 leak = vec3(0.34, 0.13, 0.07); reflectedLight.directDiffuse += saturate((dot(geometryNormal, directLight.direction) + leak) / (1.0 + leak)) * directLight.color * diffuseBRDF * ( 1.0 - F );'));
    s.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => `flesh-${skin ? 's' : eyes ? 'e' : 'c'}${mat.normalMap ? 'n' : ''}`;
}

/** Shares existing vertex/index GPU buffers without copying attribute data. */
function shallowGeo(src: THREE.BufferGeometry) {
  const g = new THREE.BufferGeometry();
  g.index = src.index;
  for (const k in src.attributes) g.setAttribute(k, src.attributes[k]);
  if (src.boundingBox) g.boundingBox = src.boundingBox.clone();
  if (src.boundingSphere) g.boundingSphere = src.boundingSphere.clone();
  return g;
}

/** The two people in the truck. Seated, with the hips at the origin, facing +Z. */
export class Person {
  readonly root = new THREE.Group();
  readonly rig: Rig;
  private cur: Pose = structuredClone(POSES.brace);
  private faces: { inf: number[]; dic: Record<string, number> }[] = [];
  private parts: PersonPart[] = [];
  private headsetMesh: THREE.Mesh | null = null;
  private headsetStd: THREE.MeshStandardMaterial | null = null;
  private headsetFar: THREE.MeshLambertMaterial | null = null;
  private detail: PersonDetail = 'full';
  gesture: Gesture = 'brace';
  /** 0..1 from the voice level. */
  open = 0;
  panic = 0;
  lookYaw = 0;
  lookPitch = 0;
  steer = 0;
  private yaw = 0;
  private pitch = 0;
  private jaw = 0;
  private blink = 2;
  private gaze = 0;
  private gazeT = 0;
  private seed = Math.random() * 100;

  constructor(readonly kind: 'weed' | 'driver') {
    this.rig = new Rig(kind);
    const hip = this.rig.at.get('thigh_l')!.clone().add(this.rig.at.get('thigh_r')!).multiplyScalar(0.5);
    this.rig.root.position.sub(hip);
    this.root.add(this.rig.root);
    for (const m of this.rig.meshes) {
      m.frustumCulled = false;
      const mat = (m.material = (m.material as THREE.MeshStandardMaterial).clone());
      Object.assign(mat, { side: THREE.FrontSide, vertexColors: true, metalness: 0 });
      flesh(mat, m.name);
      // Drop identically zero morph targets (e.g. teeth/tongue only move on jaw, eyes only on lookL/lookR)
      // and keep a morphless shallow geometry for exterior 'far' views.
      const srcGeo = m.geometry;
      let nearGeo = srcGeo;
      let farGeo = srcGeo;
      let nearDic = m.morphTargetDictionary;
      let nearInf = m.morphTargetInfluences;
      if (nearDic && nearInf && srcGeo.morphAttributes.position?.length) {
        farGeo = shallowGeo(srcGeo);
        const posM = srcGeo.morphAttributes.position;
        const nrmM = srcGeo.morphAttributes.normal;
        const keptPos: THREE.BufferAttribute[] = [];
        const keptNrm: THREE.BufferAttribute[] = [];
        const keptDic: Record<string, number> = {};
        const keptInf: number[] = [];
        for (const [name, idx] of Object.entries(nearDic)) {
          const a = posM[idx];
          if (!a) continue;
          let mx = 0;
          for (let i = 0; i < a.count; i++) {
            const d = Math.abs(a.getX(i)) + Math.abs(a.getY(i)) + Math.abs(a.getZ(i));
            if (d > mx) mx = d;
          }
          if (mx > 1e-4) {
            keptDic[name] = keptPos.length;
            keptPos.push(a as THREE.BufferAttribute);
            if (nrmM?.[idx]) keptNrm.push(nrmM[idx] as THREE.BufferAttribute);
            keptInf.push(nearInf[idx] ?? 0);
          }
        }
        if (keptPos.length === 0) {
          nearGeo = farGeo;
          nearDic = undefined;
          nearInf = undefined;
        } else if (keptPos.length < posM.length) {
          nearGeo = shallowGeo(srcGeo);
          nearGeo.morphAttributes.position = keptPos;
          if (keptNrm.length === keptPos.length) nearGeo.morphAttributes.normal = keptNrm;
          nearGeo.morphTargetsRelative = srcGeo.morphTargetsRelative;
          nearDic = keptDic;
          nearInf = keptInf;
        }
        m.geometry = nearGeo;
        m.morphTargetDictionary = nearDic;
        m.morphTargetInfluences = nearInf;
      }
      if (nearDic && nearInf) this.faces.push({ inf: nearInf, dic: nearDic });
      const farMat = new THREE.MeshLambertMaterial({
        map: mat.map,
        color: mat.color,
        vertexColors: true,
      });
      this.parts.push({ m, stdMat: mat, farMat, nearGeo, farGeo, nearDic, nearInf });
    }
    if (kind === 'weed') this.headset();
    this.gesture = kind === 'weed' ? 'brace' : 'wheel';
  }

  /** Switches sub-mesh visibility, shading, and morph evaluation for exterior vs close-up views. */
  setDetail(d: PersonDetail) {
    if (this.detail === d) return;
    this.detail = d;
    const far = d === 'far';
    for (const p of this.parts) {
      p.m.material = far ? p.farMat : p.stdMat;
      p.m.geometry = far ? p.farGeo : p.nearGeo;
      p.m.morphTargetDictionary = far ? undefined : p.nearDic;
      p.m.morphTargetInfluences = far ? undefined : p.nearInf;
    }
    if (this.headsetMesh) this.headsetMesh.material = far ? this.headsetFar! : this.headsetStd!;
    if (far) for (const f of this.faces) f.inf.fill(0);
  }

  private headset() {
    const eyes = this.rig.meshes.find((m) => m.name === 'eyes')!;
    eyes.geometry.computeBoundingBox();
    const e = new THREE.Box3().setFromObject(eyes, true).getCenter(new THREE.Vector3());
    const g = this.rig.mount('head');
    const y = e.y - 0.022, z = e.z - 0.094, K = '#151617';
    const x = new Mesher();
    const arc: [number, number, number][] = [];
    for (let i = 0; i <= 14; i++) {
      const a = (i / 14) * Math.PI;
      arc.push([Math.cos(a) * 0.092, y + 0.02 + Math.sin(a) * 0.138, z - 0.012]);
    }
    x.tube(arc, 0.0065, K, 8);
    for (const s of [-1, 1]) {
      x.cyl(s * 0.081, y, z, 0.034, 0.02, '#1c1d1f', [0, 0, Math.PI / 2], 0.036, 28).cyl(s * 0.0945, y, z, 0.031, 0.01, K, [0, 0, Math.PI / 2], 0.033, 28).cyl(s * 0.1, y, z, 0.022, 0.004, '#2e3134', [0, 0, Math.PI / 2], 0.026, 24).cyl(s * 0.1025, y, z, 0.009, 0.002, '#a02a1e', [0, 0, Math.PI / 2], 0.009, 16);
    }
    x.tube([[0.094, y - 0.018, z + 0.01], [0.089, y - 0.05, z + 0.052], [0.066, y - 0.073, z + 0.09], [0.043, y - 0.078, z + 0.109]], 0.0021, K, 6).ball(0.038, y - 0.078, z + 0.112, 0.0095, 0.008, 0.0095, '#0b0c0c', 12);
    this.headsetStd = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 });
    this.headsetFar = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.headsetMesh = new THREE.Mesh(x.build(), this.headsetStd);
    g.add(this.headsetMesh);
  }

  private face(name: string, v: number) {
    for (const f of this.faces) {
      const i = f.dic[name];
      if (i !== undefined) f.inf[i] = v;
    }
  }

  update(dt: number, time: number) {
    const s = this.seed;
    const pose = POSES[this.gesture];
    const k = 1 - Math.exp(-11 * dt);
    const shake = 0.04 + this.panic * 0.1 + this.open * 0.13;
    const n = (f: number, o: number) => Math.sin(time * f + o + s) * 0.6 + Math.sin(time * f * 1.73 + o * 2.1 + s) * 0.4;
    const c = this.cur;
    c.lean += (pose.lean - c.lean) * k;
    c.twist += (pose.twist - c.twist) * k;
    c.grip += (pose.grip - c.grip) * k;
    c.point += (pose.point - c.point) * k;
    const r = this.rig;
    r.begin();

    // Spine bends a third at a time, and breathes hard when he is yelling.
    const torso = _q1.setFromEuler(_e.set(c.lean + n(3, 1) * 0.02 - this.open * 0.05, c.twist * 0.5, n(4, 2) * 0.04 * (0.4 + this.panic)));
    for (let i = 1; i <= 3; i++) r.turn(`spine_0${i}`, _i.identity().slerp(torso, i / 3));

    for (let i = 0; i < 2; i++) {
      const a = i === 0 ? c.l : c.r;
      const b = i === 0 ? pose.l : pose.r;
      const sg = i === 0 ? 1 : -1;
      const sd = i === 0 ? 'l' : 'r';
      for (let j = 0; j < 4; j++) a[j] += (b[j] - a[j]) * k;
      const st = this.gesture === 'wheel' ? this.steer * sg * 0.3 : 0;
      const d = armDir(_e.set(a[0] + n(13, i * 2) * shake - st, a[2] * sg, a[1] * sg + n(11, i * 3 + 1) * shake * 0.7), a[3] + n(15, i * 2 + 4) * shake * 1.3);
      r.turn(`clavicle_${sd}`, _q2.setFromAxisAngle(_v.set(0, 0, 1), sg * sat(-a[0] - 1) * 0.22).premultiply(torso));
      r.aim(`upperarm_${sd}`, d.up.applyQuaternion(torso), torso);
      const lo = r.aim(`lowerarm_${sd}`, d.lo.applyQuaternion(torso), torso);
      r.turn(`hand_${sd}`, lo);
      r.fingers(sd, lo, c.grip * 0.62, sd === 'r' ? c.point : 0);
      r.aim(`thigh_${sd}`, _v.set(sg * 0.16, -0.1, 1).normalize(), _i.identity());
      r.aim(`calf_${sd}`, _v.set(sg * 0.02, -1, 0.32).normalize(), _i);
      r.turn(`foot_${sd}`, _i);
    }

    this.yaw = damp(this.yaw, clamp(this.lookYaw, -1.2, 1.2), 9, dt);
    this.pitch = damp(this.pitch, clamp(this.lookPitch, -0.5, 0.5), 9, dt);
    const hq = _q2.setFromEuler(_e.set(-this.pitch - this.open * 0.13 + n(17, 3) * 0.018 * (this.open + this.panic), this.yaw - c.twist * 0.5 + n(9, 5) * 0.03 * this.panic, n(7, 7) * 0.045 * (0.3 + this.panic + this.open)));
    r.turn('neck_01', _q3.copy(torso).multiply(_i.identity().slerp(hq, 0.4)));
    r.turn('head', _q3.copy(torso).multiply(hq));

    if (this.detail === 'far') return;
    // Face
    this.jaw = damp(this.jaw, this.open, this.open > this.jaw ? 42 : 20, dt);
    const j = this.jaw;
    const loud = sat((j - 0.25) * 1.6);
    const lips = 0.5 + 0.5 * Math.sin(time * 9.3 + s) * Math.sin(time * 5.1);
    this.face('jaw', sat(j * 1.12) * 1.45);
    this.face('scream', loud * (0.5 + this.panic * 0.5) * (0.65 + lips * 0.35));
    this.face('round', j * (1 - loud) * lips * 0.7);
    this.face('smile', (1 - loud) * (this.kind === 'weed' ? 0.4 : 0.12) * (1 - j));
    this.blink -= dt;
    if (this.blink < -0.14) this.blink = 1.2 + Math.random() * 3.5;
    const shut = this.blink < 0 ? Math.sin((-this.blink / 0.14) * Math.PI) : 0;
    const wide = sat(this.panic * 0.55 + j * 0.45);
    this.face('blink', sat(shut * 1.3));
    this.face('wide', wide * (1 - shut));
    this.face('browUp', sat(0.15 + this.panic * 0.4 + j * 0.5 + n(1.3, 9) * 0.12));
    this.face('browDown', sat(loud * 0.35 * (n(2.1, 4) + 0.5)));
    // Eyes jump between things and lead the head round.
    this.gazeT -= dt;
    if (this.gazeT < 0) {
      this.gazeT = 0.3 + Math.random() * 1.3;
      this.gaze = (Math.random() - 0.5) * 0.7;
    }
    const g = clamp((this.lookYaw - this.yaw) * 1.5 + this.gaze, -1, 1);
    this.face('lookL', sat(g));
    this.face('lookR', sat(-g));
  }
}
