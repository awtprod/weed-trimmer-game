import * as THREE from 'three';
import { clamp, damp, lerp, sat, smooth, spring } from '../core/math';
import { CAB, keepIn, SOLID } from '../vehicle/cab';
import { ghostly } from '../render/fine';
import { limber, Limbs } from '../render/limbs';
import { Mesher } from '../vehicle/mesher';
import { Rig, shape, type Side } from './rig';

export type Gesture = 'brace' | 'point' | 'hands' | 'radar' | 'cheer' | 'side' | 'across' | 'back' | 'wheel';
/**
 * One hand: the wrist in the truck's own space, which way the fingers run and the palm faces, how its joints are bent and how far the fingers are spread. `on` is what it
 * holds on to: then the fingers close until they touch that. A hand in the air waves about by `live` metres instead.
 */
interface Hand { at: THREE.Vector3; way: THREE.Vector3; palm: THREE.Vector3; joints: number[]; spread: number; live: number; on: keyof typeof SOLID | null }
interface Pose { l: Hand; r: Hand; lean: number; twist: number }
type V3 = [number, number, number];
const hand = (at: V3, way: V3, palm: V3, joints: number[], live = 0, spread = 0, on: Hand['on'] = null): Hand => ({ at: new THREE.Vector3(...at), way: new THREE.Vector3(...way).normalize(), palm: new THREE.Vector3(...palm).normalize(), joints, spread, live, on });
/** Over the grab bar in front of the passenger seat, `x` along it: the palm on top, the fingers hooked behind it and the thumb in front. */
const bar = (x: number): Hand => hand([x + (x < -0.55 ? -0.008 : 0.008), 0.747, 0.566], [x < -0.55 ? 0.1 : -0.1, -0.06, 0.99], [0, -1, -0.06], [], 0, 0, 'bar');
const LEFT = bar(-0.38), RIGHT = bar(-0.73);
const L = CAB.laptop, FIST = shape(1.05), POINT = shape(1.15, 1), OPEN = shape(0.14);
/** What the passenger does with each hand. Right is the door side, left the middle of the cab. */
const POSES: Record<Exclude<Gesture, 'wheel'>, Pose> = {
  brace: { l: LEFT, r: RIGHT, lean: 0.09, twist: 0 },
  // The arm that points is turned towards the storm as it goes, see `update`.
  point: { l: LEFT, r: hand([-0.7, 0.9, 0.53], [0.05, 0.12, 1], [0.45, -0.9, 0.08], POINT, 0.012), lean: 0.1, twist: 0.14 },
  hands: { l: hand([-0.24, 0.9, 0.43], [0.2, 0.96, 0.12], [-0.12, -0.12, 1], OPEN, 0.03, 1), r: hand([-0.84, 0.9, 0.43], [-0.12, 0.98, 0.12], [0.12, -0.12, 1], OPEN, 0.03, 1), lean: 0, twist: 0 },
  radar: { l: hand([L.x - 0.135, L.y + 0.07, L.z - 0.085], [0.3, 0, 0.95], [0, -1, 0], [], 0, 0.3, 'keys'), r: hand([-0.665, 0.385, 0.4], [0.12, -0.16, 0.97], [0.1, -0.98, -0.16], shape(0.3)), lean: 0.03, twist: 0.12 },
  cheer: { l: hand([-0.26, 0.98, 0.36], [0.1, 0.9, 0.35], [-0.5, -0.3, 0.8], FIST, 0.05), r: hand([-0.83, 0.98, 0.36], [-0.05, 0.9, 0.35], [0.5, -0.3, 0.8], FIST, 0.05), lean: -0.02, twist: 0 },
  side: { l: LEFT, r: hand([-0.8, 0.88, 0.47], [-0.72, 0.08, 0.69], [0.1, -0.99, 0], POINT, 0.012), lean: 0.06, twist: -0.22 },
  across: { l: hand([-0.24, 0.87, 0.47], [0.8, 0.06, 0.6], [0.05, -1, 0], POINT, 0.012), r: RIGHT, lean: 0.06, twist: 0.2 },
  back: { l: hand([-0.14, 0.92, 0.1], [0.2, 0.12, -0.97], [-0.1, -0.98, -0.1], POINT, 0.012), r: RIGHT, lean: 0.02, twist: 0.5 },
};
const ELBOW: Record<Side, THREE.Vector3> = { l: new THREE.Vector3(0.3, -1, -0.2).normalize(), r: new THREE.Vector3(-0.3, -1, -0.2).normalize() };
/** From the wrist to the tip of a straight finger, metres in the cab. */
const FINGER = 0.165;
/** The driver's hands on the wheel, radians: how far above the middle of it, how far the palm is over the top of the rim, and the slant of the rim across it. Then how far from the wrist the rim crosses the palm, and how far the palm's bones are from its skin, metres. */
const HELM = { up: 0.2, over: 0.7, slant: 0.85, palm: 0.07, deep: 0.018 };
/** How far a hand comes away from what it holds before it goes anywhere else. */
const LIFT = 0.05;
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const _way = new THREE.Vector3();
const _palm = new THREE.Vector3();
const _tip = new THREE.Vector3();
const _rim = new THREE.Vector3();
const _run = new THREE.Vector3();
const _go = new THREE.Vector3();
const _mat = new THREE.Matrix4();
const turnOf = (h: Hand, out: THREE.Quaternion) => {
  _go.crossVectors(h.way, h.palm).normalize();
  return out.setFromRotationMatrix(_mat.makeBasis(h.way, _palm.crossVectors(_go, h.way), _go));
};
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _i = new THREE.Quaternion();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();

export type PersonDetail = 'full' | 'face' | 'far';
/** A hand on its way: where it is, what it goes to and how far along it is, and where it came from. `off` is the way it lifts off what it held there. */
interface Reach { at: THREE.Vector3; turn: THREE.Quaternion; joints: number[]; spread: number; goal: Hand | null; t: number; T: number; from: { at: THREE.Vector3; turn: THREE.Quaternion; joints: number[]; spread: number; off: THREE.Vector3; bar: boolean } }

interface PersonPart {
  m: THREE.SkinnedMesh;
  stdMat: THREE.MeshStandardMaterial;
  farMat: THREE.MeshLambertMaterial;
  nearGeo: THREE.BufferGeometry;
  farGeo: THREE.BufferGeometry;
  nearDic?: Record<string, number>;
  nearInf?: number[];
  /** Everything below the head. */
  body?: THREE.BufferGeometry;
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
  ghostly(mat);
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
  /** Where each hand has got to on its way to the next pose, and the last thing it held on to. */
  private hands: Record<Side, Reach>;
  /** How the fingers lie round each thing that is held. */
  private readonly fits = new Map<Hand, number[]>();
  private readonly helmHands = { l: hand([0, 0, 0], [0, 0, 1], [0, 1, 0], [], 0, 0, 'helm'), r: hand([0, 0, 0], [0, 0, 1], [0, 1, 0], [], 0, 0, 'helm') };
  private lean = 0;
  private twist = 0;
  private readonly hip: THREE.Vector3;
  /** Thrown about by the truck: how far the body leans forward and to its left, in radians. */
  private readonly toss = { x: { x: 0, v: 0 }, z: { x: 0, v: 0 } };
  /** The push of the truck on whoever sits in it, m/s², forward and to the left. */
  readonly push = { x: 0, z: 0 };
  /** Where the storm is, radians to the left of straight ahead. */
  toward = 0;
  private faces: { inf: number[]; dic: Record<string, number> }[] = [];
  private parts: PersonPart[] = [];
  private headsetMesh: THREE.Mesh | null = null;
  private headsetStd: THREE.MeshStandardMaterial | null = null;
  private headsetFar: THREE.MeshLambertMaterial | null = null;
  detail: PersonDetail = 'full';
  gesture: Gesture = 'brace';
  /** 0..1 from the voice level. */
  open = 0;
  panic = 0;
  lookYaw = 0;
  lookPitch = 0;
  /** How far round the steering wheel is, radians to the left. */
  helm = 0;
  private yaw = 0;
  private pitch = 0;
  private jaw = 0;
  private blink = 2;
  private gaze = 0;
  private gazeT = 0;
  private seed = Math.random() * 100;
  /** How every bone moves from one picture to the next. All of the meshes hang on the same ones. */
  readonly limbs: Limbs;

  constructor(readonly kind: 'weed' | 'driver') {
    this.rig = new Rig(kind);
    this.limbs = new Limbs(this.rig.meshes[0].skeleton.bones);
    const hip = this.rig.at.get('thigh_l')!.clone().add(this.rig.at.get('thigh_r')!).multiplyScalar(0.5);
    this.rig.root.position.sub(hip);
    this.hip = hip;
    this.root.add(this.rig.root);
    const none = (): Reach => ({ at: new THREE.Vector3(), turn: new THREE.Quaternion(), joints: OPEN.slice(), spread: 0, goal: null, t: 1, T: 1, from: { at: new THREE.Vector3(), turn: new THREE.Quaternion(), joints: OPEN.slice(), spread: 0, off: new THREE.Vector3(), bar: false } });
    this.hands = { l: none(), r: none() };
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
      limber(mat, this.limbs, -1, nearInf && this.limbs.face(nearInf));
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
    this.dress();
    if (this.headsetMesh) this.headsetMesh.material = far ? this.headsetFar! : this.headsetStd!;
    if (far) for (const f of this.faces) f.inf.fill(0);
  }
  private dress() {
    const far = this.detail === 'far';
    for (const p of this.parts) {
      const still = far || this.off;
      p.m.material = far ? p.farMat : p.stdMat;
      p.m.geometry = this.off && p.body ? p.body : far ? p.farGeo : p.nearGeo;
      p.m.morphTargetDictionary = still ? undefined : p.nearDic;
      p.m.morphTargetInfluences = still ? undefined : p.nearInf;
    }
  }

  /** Takes the head off, or puts it back on, for looking out of it. */
  headless(on: boolean) {
    if (on === this.off) return;
    this.off = on;
    for (const p of this.parts) {
      if (on && !p.body) {
        const g = p.nearGeo, si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight'), idx = g.index!, keep: number[] = [];
        const head = p.m.skeleton.bones.map((b) => { for (let q: THREE.Object3D | null = b; q; q = q.parent) if (q.name === 'neck_01') return 1; return 0; });
        const on = (v: number) => { let w = 0; for (let i = 0; i < 4; i++) w += sw.getComponent(v, i) * head[si.getComponent(v, i)]; return w > 0.5; };
        for (let i = 0; i < idx.count; i += 3) {
          const t = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
          if (!t.some(on)) keep.push(...t);
        }
        p.body = shallowGeo(g);
        p.body.setIndex(keep);
      }
    }
    this.dress();
  }
  private off = false;
  /** Fades the whole body out, 1 is gone. Whoever looks back past their own shoulder would otherwise look down their own collar. */
  fade(k: number) {
    this.root.visible = k < 0.99;
    for (const p of this.parts) p.stdMat.userData.gone.value = k;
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
    this.headsetStd = limber(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 }), this.limbs, this.rig.meshes[0].skeleton.bones.indexOf(this.rig.bones.get('head')!));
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

  /** A spot in the cab, in the space the bones are set in. */
  private own(p: THREE.Vector3) {
    return p.clone().sub(this.root.position).divideScalar(this.root.scale.x).add(this.hip);
  }

  /** How the fingers lie on what this hand holds. Worked out once: it is the same all along the bar, and all round the wheel. */
  private fit(s: Side, h: Hand) {
    if (!h.on) return h.joints;
    let j = this.fits.get(h);
    if (!j) {
      const p = new THREE.Vector3(), solid = SOLID[h.on], k = this.root.scale.x;
      this.fits.set(h, (j = this.rig.close(s, this.own(h.at), this.rig.palm(s, h.way, h.palm), (q) => solid(p.copy(q).sub(this.hip).multiplyScalar(k).add(this.root.position)) / k)));
    }
    return j;
  }

  /**
   * The driver's hands go round with the steering wheel, from just above the spokes on either side. The rim runs across the palm at a slant, as it does in anybody's hand
   * who sits behind a wheel instead of over it.
   */
  private helmHand(s: Side): Hand {
    const w = CAB.helm, h = this.helmHands[s], sg = s === 'l' ? 1 : -1, a = sg * HELM.up - this.helm, c = Math.cos(a), n = Math.sin(a);
    // Outwards from the middle of the wheel, and along the rim towards the top of it.
    _rim.set(sg * c, 0, 0).addScaledVector(w.up, sg * n);
    _run.set(-n, 0, 0).addScaledVector(w.up, c);
    h.palm.copy(_rim).multiplyScalar(-Math.cos(HELM.over)).addScaledVector(w.face, -Math.sin(HELM.over));
    h.way.copy(_rim).multiplyScalar(Math.sin(HELM.over)).addScaledVector(w.face, -Math.cos(HELM.over)).multiplyScalar(Math.cos(HELM.slant)).addScaledVector(_run, Math.sin(HELM.slant));
    h.at.copy(w.at).addScaledVector(_rim, w.r).addScaledVector(h.way, -HELM.palm).addScaledVector(h.palm, -(w.thick + HELM.deep));
    return h;
  }

  update(dt: number, time: number) {
    const s = this.seed;
    const pose = this.gesture === 'wheel' ? null : POSES[this.gesture];
    const k = 1 - Math.exp(-9 * dt);
    const n = (f: number, o: number) => Math.sin(time * f + o + s) * 0.6 + Math.sin(time * f * 1.73 + o * 2.1 + s) * 0.4;
    this.lean += ((pose ? pose.lean : 0.05) - this.lean) * k;
    this.twist += ((pose ? pose.twist : 0) - this.twist) * k;
    // The truck throws the body about, and what the hands hold on to does not move with it.
    if (dt > 0) {
      spring(this.toss.x, clamp(-this.push.z * 0.012, -0.13, 0.13), 9, 0.45, dt);
      spring(this.toss.z, clamp(-this.push.x * 0.012, -0.13, 0.13), 9, 0.45, dt);
    }
    const r = this.rig;
    r.begin();

    // Spine bends a third at a time, and breathes hard when he is yelling.
    let lean = this.lean + this.toss.x.x + n(3, 1) * 0.012 - this.open * 0.05;
    const torso = _q1;
    const bend = () => {
      torso.setFromEuler(_e.set(lean, this.twist, -this.toss.z.x + n(4, 2) * 0.03 * (0.4 + this.panic)));
      for (let i = 1; i <= 3; i++) r.turn(`spine_0${i}`, _i.identity().slerp(torso, i / 3));
    };
    bend();

    const go = { l: null as THREE.Vector3 | null, r: null as THREE.Vector3 | null };
    for (const sd of ['l', 'r'] as const) {
      const w = this.hands[sd], to = pose ? pose[sd] : this.helmHand(sd), i = sd === 'l' ? 0 : 1, f = w.from;
      _v.copy(to.at);
      turnOf(to, _q2);
      if (this.gesture === 'point' && sd === 'r') {
        // At the storm, as far as an arm can be swung in there.
        const a = clamp(this.toward, -0.45, 0.4);
        _q3.setFromAxisAngle(Y, a);
        _v.x += Math.sin(a) * 0.3;
        _q2.premultiply(_q3);
      }
      if (to.live) _v.add(_tip.set(n(11, i * 3 + 1), n(13, i * 2) * 1.2, n(9, i * 5 + 2)).multiplyScalar(to.live * (0.35 + this.panic * 0.5 + this.open * 0.9)));
      if (to !== w.goal) {
        f.at.copy(w.at);
        f.turn.copy(w.turn);
        f.joints = w.joints.slice();
        f.spread = w.spread;
        f.bar = w.goal?.on === 'bar' && w.t > 0.5;
        if (w.goal?.on && w.t > 0.8) f.off.copy(w.goal.palm).multiplyScalar(-LIFT);
        else f.off.set(0, 0, 0);
        w.t = w.goal ? 0 : 1;
        w.T = clamp(0.2 + f.at.distanceTo(_v) * 0.8, 0.28, 0.6) * (1.15 - 0.3 * this.panic);
        w.goal = to;
      }
      const t = (w.t = Math.min(1, w.t + dt / w.T)), fit = this.fit(sd, to);
      // Off what it held, across, and down on to the next thing. It lets go first and closes last.
      const e = to.on ? smooth(0.06, 0.8, t) : smooth(0, 1, t);
      w.at.copy(f.at).lerp(_v, e);
      // Up before it goes forward over the bar, and back from it before it goes down.
      if (to.on === 'bar') w.at.y = lerp(f.at.y, _v.y, smooth(0, 0.5, t));
      else if (f.bar) w.at.y = lerp(f.at.y, _v.y, smooth(0.35, 1, t));
      w.at.addScaledVector(f.off, smooth(0, 0.22, t) * (1 - smooth(0.35, 0.85, t)));
      if (to.on) w.at.addScaledVector(to.palm, -LIFT * smooth(0.15, 0.5, t) * (1 - smooth(0.74, 1, t)));
      w.turn.copy(f.turn).slerp(_q2, smooth(0.05, 0.75, t));
      // The thumb is where it belongs before the hand comes down, and stays there until it is up.
      const loose = smooth(0, 0.25, t), shut = smooth(to.on ? 0.8 : 0.3, 1, t), thumb = smooth(0.25, 0.6, t);
      for (let q = 0; q < 15; q++) w.joints[q] = q < 3 ? lerp(f.joints[q], fit[q], thumb) : lerp(lerp(f.joints[q], OPEN[q], loose), fit[q], shut);
      w.spread = lerp(f.spread, to.spread, t);
      _v.copy(w.at);
      if (t < 0.86 && t > 0.14) {
        // On the way, neither the wrist nor the fingertips go through anything.
        keepIn(_v, 0.045);
        _tip.copy(_way.copy(X).applyQuaternion(w.turn)).multiplyScalar(FINGER * 0.9).add(_v);
        _go.copy(_tip);
        _v.add(keepIn(_tip, 0.028).sub(_go));
        _v.lerp(w.at, 1 - smooth(0.14, 0.26, t) * (1 - smooth(0.72, 0.86, t)));
      }
      go[sd] = this.own(_v);
    }
    // Whoever holds on to something leans after it as far as it takes.
    for (let i = 0; i < 2; i++) {
      let short = 0;
      for (const sd of ['l', 'r'] as const) short = Math.max(short, go[sd]!.distanceTo(r.place(`upperarm_${sd}`)) - r.span * 0.97);
      if (short <= 0) break;
      lean += short / 0.5;
      bend();
    }
    for (const sd of ['l', 'r'] as const) {
      const w = this.hands[sd], sg = sd === 'l' ? 1 : -1, at = go[sd]!, from = r.place(`upperarm_${sd}`), up = clamp((at.y - from.y) / 0.5, -0.1, 1), out = clamp((at.z - from.z - 0.3) / 0.35, -0.3, 1);
      r.turn(`clavicle_${sd}`, _q2.setFromEuler(_e.set(0, -sg * out * 0.2, sg * up * 0.42)).premultiply(torso));
      const q = r.reach(sd, at, _tip.copy(ELBOW[sd]).applyQuaternion(torso), _way.copy(X).applyQuaternion(w.turn), _palm.copy(Y).applyQuaternion(w.turn));
      r.hold(sd, q, w.joints, w.spread);
      r.aim(`thigh_${sd}`, _v.set(sg * 0.16, -0.1, 1).normalize(), _i.identity());
      r.aim(`calf_${sd}`, _v.set(sg * 0.02, -1, 0.32).normalize(), _i);
      r.turn(`foot_${sd}`, _i);
    }

    this.yaw = damp(this.yaw, clamp(this.lookYaw - this.twist, -1.2, 1.2), 9, dt);
    this.pitch = damp(this.pitch, clamp(this.lookPitch, -0.6, 0.5), 9, dt);
    const hq = _q2.setFromEuler(_e.set(-this.pitch - this.open * 0.13 + n(17, 3) * 0.018 * (this.open + this.panic) - this.toss.x.x * 0.6, this.yaw + n(9, 5) * 0.03 * this.panic, n(7, 7) * 0.045 * (0.3 + this.panic + this.open)));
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
