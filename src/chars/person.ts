import * as THREE from 'three';
import { clamp, damp, sat, smooth } from '../core/math';
import { Mesher } from '../vehicle/mesher';

const g2 = (x: number, y: number, s: number) => Math.exp(-(x * x + y * y) / (2 * s * s));

/** Sculpts a stylised head from a sphere. Second morph opens the jaw. */
function headGeometry(skin: string, stubble: string, amt: number) {
  const g = new THREE.SphereGeometry(1, 56, 44);
  g.rotateY(-Math.PI / 2);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const col = new Float32Array(p.count * 3);
  const jaw = new Float32Array(p.count * 3);
  const cs = new THREE.Color(skin);
  const cb = new THREE.Color(stubble);
  const red = new THREE.Color('#c4604e');
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const low = smooth(0.1, -0.95, y);
    let X = x * 0.083 * (1 - low * 0.2);
    let Y = y * 0.118;
    let Z = z * (z > 0 ? 0.094 : 0.104) * (1 - low * (z > 0 ? 0.0 : 0.42));
    if (z > 0) {
      const f = z;
      const ax = Math.abs(X);
      Z += f * (0.03 * g2(X, (Y + 0.012) * 0.75, 0.0105) + 0.012 * g2(X, (Y - 0.012) * 0.6, 0.009)); // nose
      Z += f * 0.007 * g2(ax - 0.014, Y + 0.02, 0.007); // nostrils
      Z += f * 0.0085 * g2((ax - 0.03) * 0.7, Y - 0.04, 0.011); // brow
      Z -= f * 0.0105 * g2(ax - 0.032, Y - 0.018, 0.0125); // sockets
      Z += f * 0.0065 * g2(ax - 0.052, Y + 0.016, 0.016); // cheekbones
      Z += f * 0.008 * g2(X * 0.8, Y + 0.05, 0.018); // muzzle
      Z += f * 0.016 * g2(X, Y + 0.103, 0.019); // chin
      Z -= f * 0.004 * g2((ax - 0.034) * 1.5, Y + 0.052, 0.011); // smile lines
      X += Math.sign(X) * 0.006 * g2((ax - 0.07) * 0.6, Y + 0.072, 0.02);
    }
    p.setXYZ(i, X, Y, Z);
    const m = smooth(-0.045, -0.062, Y);
    jaw[i * 3] = -X * 0.13 * m;
    jaw[i * 3 + 1] = -0.034 * m;
    jaw[i * 3 + 2] = -0.013 * m * (z > 0 ? 1 : 0.4);
    const beard = smooth(-0.02, -0.05, Y) * smooth(-0.35, 0.1, z) + g2(X * 0.6, Y + 0.036, 0.012) * (z > 0 ? 0.6 : 0);
    c.copy(cs).lerp(cb, clamp(beard * amt, 0, 0.62));
    const flush = z > 0 ? g2(Math.abs(X) - 0.048, Y + 0.02, 0.018) * 0.35 + g2(X, Y + 0.016, 0.012) * 0.35 : 0;
    c.lerp(red, flush);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.morphAttributes.position = [new THREE.BufferAttribute(jaw, 3)];
  g.morphTargetsRelative = true;
  g.computeVertexNormals();
  return g;
}

export type Gesture = 'brace' | 'point' | 'hands' | 'camera' | 'cheer' | 'side' | 'wheel' | 'back';
interface Pose { l: [number, number, number, number]; r: [number, number, number, number]; lean: number; twist: number }
// Per arm: shoulder pitch, shoulder spread, shoulder roll, elbow bend.
const POSES: Record<Gesture, Pose> = {
  brace: { l: [-0.95, 0.25, 0.1, -0.75], r: [-1.1, 0.35, 0.1, -0.5], lean: 0.08, twist: 0 },
  point: { l: [-0.6, 0.3, 0, -1.2], r: [-1.62, 0.05, 0, -0.1], lean: 0.2, twist: 0.2 },
  hands: { l: [-2.1, 0.5, 0.2, -0.9], r: [-2.1, 0.5, 0.2, -0.9], lean: -0.08, twist: 0 },
  camera: { l: [-1.4, -0.12, 0, -1.25], r: [-1.35, 0.02, 0, -1.35], lean: 0.12, twist: 0.05 },
  cheer: { l: [-2.7, 0.35, 0, -0.35], r: [-2.7, 0.35, 0, -0.35], lean: -0.1, twist: 0 },
  side: { l: [-0.7, 0.3, 0, -1.0], r: [-1.15, 1.15, 0, -0.2], lean: 0, twist: -0.35 },
  wheel: { l: [-1.0, 0.1, 0, -0.62], r: [-1.0, 0.1, 0, -0.62], lean: 0.02, twist: 0 },
  back: { l: [-0.8, 0.2, 0, -1.1], r: [-1.5, 1.0, 0.5, -0.9], lean: -0.05, twist: -0.75 },
};

/** Passenger, driver and bystanders all share this rig. Faces +Z. */
export class Person {
  readonly root = new THREE.Group();
  readonly head = new THREE.Group();
  private torso = new THREE.Group();
  private arms: { up: THREE.Group; lo: THREE.Group }[] = [];
  private legs: { up: THREE.Group; lo: THREE.Group }[] = [];
  private skull: THREE.Mesh;
  private mouth = new THREE.Group();
  private lipU!: THREE.Mesh;
  private lipD!: THREE.Mesh;
  private teethD!: THREE.Mesh;
  private cavity!: THREE.Mesh;
  private lids: THREE.Mesh[] = [];
  private brows: THREE.Mesh[] = [];
  private eyes: THREE.Group[] = [];
  private cur: Pose = structuredClone(POSES.brace);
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
  private seed = Math.random() * 100;
  private walk = 0;
  private seated = false;

  constructor(readonly kind: 'weed' | 'driver') {
    const weed = kind === 'weed';
    const skin = weed ? '#d39a78' : '#a8714f';
    const hair = weed ? '#4a3222' : '#1d1714';
    const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.8, ...o });
    const cloth = std({ vertexColors: true, roughness: 0.95 });
    const skinM = std({ color: skin, roughness: 0.6 });

    this.skull = new THREE.Mesh(headGeometry(skin, hair, weed ? 0.95 : 0.35), std({ vertexColors: true, roughness: 0.55 }));
    this.skull.morphTargetInfluences = [0];
    this.head.add(this.skull);

    // Ears, hair, hat, headset.
    const x = new Mesher();
    for (const s of [-1, 1]) x.ball(s * 0.085, 0.004, -0.006, 0.012, 0.026, 0.018, skin, 10);
    for (let i = 0; i < 26; i++) {
      const a = (i / 25) * Math.PI * 1.12 + Math.PI * 0.94;
      for (let k = 0; k < 3; k++) x.ball(Math.cos(a) * 0.082, 0.055 - k * 0.026, Math.sin(a) * 0.1 - 0.004, 0.018, 0.022, 0.017, k % 2 ? hair : weed ? '#543a28' : '#241c18', 6);
    }
    for (const s of [-1, 1]) x.box(s * 0.08, 0.01, 0.026, 0.012, 0.062, 0.02, hair);
    const cap = weed ? '#d8a31c' : '#2c4452';
    const dome = new THREE.SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    const m4 = (px: number, py: number, pz: number, sx: number, sy: number, sz: number, rx = 0) => new THREE.Matrix4().compose(new THREE.Vector3(px, py, pz), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, 0)), new THREE.Vector3(sx, sy, sz));
    const hat = new THREE.Mesh(dome.applyMatrix4(m4(0, 0.046, -0.004, 0.094, 0.09, 0.111, -0.06)), std({ color: cap, roughness: 0.95 }));
    this.head.add(hat);
    const brim = new THREE.CylinderGeometry(0.082, 0.086, 0.007, 28, 1, false, -Math.PI / 2, Math.PI);
    brim.applyMatrix4(m4(0, 0.052, 0.085, 1, 1, 1.05, 0.13));
    this.head.add(new THREE.Mesh(brim, std({ color: weed ? '#1c1d1c' : cap, side: THREE.DoubleSide })));
    x.ball(0, 0.137, -0.006, 0.009, 0.006, 0.009, '#1c1d1c', 8);
    if (weed) {
      x.torus(0, 0.03, -0.01, 0.112, 0.007, '#191a1a', [0, 0, 0], Math.PI);
      for (const s of [-1, 1]) x.cyl(s * 0.104, 0.004, -0.008, 0.034, 0.03, '#191a1a', [0, 0, Math.PI / 2]).cyl(s * 0.122, 0.004, -0.008, 0.026, 0.008, '#b3261c', [0, 0, Math.PI / 2]);
      x.tube([[0.11, -0.01, 0.01], [0.105, -0.06, 0.07], [0.06, -0.082, 0.118]], 0.0035, '#191a1a').ball(0.054, -0.082, 0.12, 0.012, 0.01, 0.012, '#0e0f0f', 8);
    }
    this.head.add(new THREE.Mesh(x.build(), cloth));
    if (weed) {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 128;
      const g = c.getContext('2d')!;
      g.fillStyle = '#f5efdf';
      g.beginPath();
      g.roundRect(4, 4, 248, 120, 26);
      g.fill();
      g.fillStyle = '#b3261c';
      g.font = '900 58px "Overpass Variable", sans-serif';
      g.textAlign = 'center';
      g.fillText('BACK', 128, 60);
      g.fillText('UP', 128, 112);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      const patch = new THREE.CylinderGeometry(0.108, 0.108, 0.046, 12, 1, true, -0.42, 0.84);
      patch.translate(0, 0.093, -0.006);
      this.head.add(new THREE.Mesh(patch, new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.9 })));
    }

    // Eyes
    for (const s of [-1, 1]) {
      const e = new THREE.Group();
      e.position.set(s * 0.0325, 0.017, 0.0725);
      e.add(new THREE.Mesh(new THREE.SphereGeometry(0.0168, 18, 14), std({ color: '#f3efe6', roughness: 0.18 })));
      const iris = new THREE.Mesh(new THREE.CircleGeometry(0.0074, 18), std({ color: weed ? '#4f86a3' : '#3a2718', roughness: 0.2 }));
      iris.position.z = 0.0158;
      const pupil = new THREE.Mesh(new THREE.CircleGeometry(0.0034, 14), new THREE.MeshBasicMaterial({ color: '#050505' }));
      pupil.position.z = 0.0166;
      const spec = new THREE.Mesh(new THREE.CircleGeometry(0.0016, 8), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
      spec.position.set(0.0026, 0.0028, 0.0169);
      e.add(iris, pupil, spec);
      this.head.add(e);
      this.eyes.push(e);
      for (const up of [1, -1]) {
        const lid = new THREE.Mesh(new THREE.SphereGeometry(0.0182, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), skinM);
        lid.position.copy(e.position);
        lid.userData.up = up;
        this.head.add(lid);
        this.lids.push(lid);
      }
      const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.0048, 0.026, 4, 8), std({ color: hair, roughness: 1 }));
      b.position.set(s * 0.034, 0.045, 0.092);
      b.userData.s = s;
      this.head.add(b);
      this.brows.push(b);
    }

    // Mouth: dark cavity, two rows of teeth, tongue, lips.
    const lip = std({ color: weed ? '#b0604f' : '#7d4738', roughness: 0.45 });
    this.cavity = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color: '#2a0a09' }));
    this.mouth.add(this.cavity);
    const tooth = std({ color: '#f2ecdc', roughness: 0.3 });
    const teethGeo = (n: number) => {
      const t = new Mesher();
      for (let i = 0; i < n; i++) {
        const a = ((i + 0.5) / n - 0.5) * 1.7;
        t.box(Math.sin(a) * 0.0245, 0, Math.cos(a) * 0.014, 0.0058, 0.0085, 0.004, '#ffffff', [0, a, 0]);
      }
      return t.build();
    };
    const tu = new THREE.Mesh(teethGeo(8), tooth);
    tu.position.set(0, -0.0035, -0.003);
    this.teethD = new THREE.Mesh(teethGeo(8), tooth);
    this.mouth.add(tu, this.teethD);
    const tongue = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10).scale(0.015, 0.0055, 0.012), std({ color: '#b34a48', roughness: 0.35 }));
    tongue.position.set(0, -0.004, 0.006);
    this.teethD.add(tongue);
    const lipGeo = (up: number) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 14; i++) {
        const a = (i / 14) * Math.PI;
        const dip = up > 0 ? -0.0014 * g2((i - 7) / 2, 0, 1) : 0;
        pts.push(new THREE.Vector3(Math.cos(a) * 0.03, up * Math.sin(a) * 0.0048 + dip, 0.0015 + Math.sin(a) * 0.0135));
      }
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, up > 0 ? 0.0038 : 0.0046, 7);
    };
    this.lipU = new THREE.Mesh(lipGeo(1), lip);
    this.lipD = new THREE.Mesh(lipGeo(-1), lip);
    this.mouth.add(this.lipU, this.lipD);
    this.mouth.position.set(0, -0.053, 0.0905);
    this.head.add(this.mouth);

    // Torso
    const jacket = weed ? '#23333d' : '#6b3a2c';
    const shirt = weed ? '#c9472f' : '#b9b2a0';
    const t = new Mesher();
    const tm = (sx: number, sz: number) => new THREE.Matrix4().makeScale(sx, 1, sz);
    t.lathe([[0.001, -0.02], [0.15, 0.0], [0.158, 0.1], [0.166, 0.26], [0.184, 0.38], [0.172, 0.46], [0.1, 0.515], [0.056, 0.54]], jacket, tm(1.12, 0.76), 26);
    t.hexa([[-0.055, 0.02, 0.112], [0.055, 0.02, 0.112], [0.055, 0.02, 0.13], [-0.055, 0.02, 0.13]], [[-0.07, 0.47, 0.09], [0.07, 0.47, 0.09], [0.07, 0.47, 0.118], [-0.07, 0.47, 0.118]], shirt, 1);
    for (const s of [-1, 1]) t.beam([s * 0.066, 0.02, 0.13], [s * 0.085, 0.48, 0.118], 0.022, 0.012, weed ? '#d8a31c' : '#54291e');
    t.torus(0, 0.515, 0.004, 0.07, 0.018, jacket, [Math.PI / 2 - 0.12, 0, 0]);
    // Lanyard with press pass
    if (weed) t.beam([-0.05, 0.5, 0.11], [0.0, 0.24, 0.148], 0.008, 0.004, '#0f5c49').beam([0.05, 0.5, 0.11], [0.0, 0.24, 0.148], 0.008, 0.004, '#0f5c49').box(0, 0.2, 0.15, 0.06, 0.085, 0.004, '#f2efe4').box(0, 0.215, 0.153, 0.035, 0.035, 0.002, '#5b7f94');
    const chest = new THREE.Mesh(t.build(), cloth);
    chest.castShadow = true;
    this.torso.add(chest);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.052, 0.12, 16), skinM);
    neck.position.set(0, 0.565, 0);
    this.torso.add(neck);
    this.head.position.set(0, 0.705, 0.014);
    this.torso.add(this.head);

    // Arms and hands
    for (const s of [1, -1]) {
      const up = new THREE.Group();
      up.position.set(s * 0.198, 0.445, 0);
      const u = new Mesher();
      u.ball(0, 0, 0, 0.064, 0.064, 0.062, jacket).cyl(0, -0.135, 0, 0.044, 0.27, jacket, [0, 0, 0], 0.058);
      up.add(new THREE.Mesh(u.build(), cloth));
      const lo = new THREE.Group();
      lo.position.y = -0.27;
      const h = new Mesher();
      h.ball(0, 0, 0, 0.046, 0.046, 0.046, jacket).cyl(0, -0.11, 0, 0.034, 0.22, jacket, [0, 0, 0], 0.044).cyl(0, -0.222, 0, 0.037, 0.022, weed ? '#d8a31c' : '#54291e');
      h.box(0, -0.275, 0.003, 0.034, 0.085, 0.074, skin);
      for (let i = 0; i < 4; i++) {
        const z = -0.028 + i * 0.0195;
        const point = i === 3;
        h.cyl(point ? 0 : s * -0.012, point ? -0.352 : -0.332, z, 0.0085, point ? 0.076 : 0.05, skin, [0, 0, point ? 0 : s * 0.55], 0.0095, 7);
      }
      h.cyl(s * -0.016, -0.275, 0.05, 0.01, 0.055, skin, [0.75, 0, 0], 0.011, 7);
      lo.add(new THREE.Mesh(h.build(), cloth));
      up.add(lo);
      this.torso.add(up);
      this.arms.push({ up, lo });
    }
    this.root.add(this.torso);

    for (const s of [1, -1]) {
      const up = new THREE.Group();
      up.position.set(s * 0.095, 0.02, 0);
      const pants = weed ? '#6a6250' : '#2c3442';
      up.add(new THREE.Mesh(new Mesher().cyl(0, -0.21, 0, 0.058, 0.42, pants, [0, 0, 0], 0.082).build(), cloth));
      const lo = new THREE.Group();
      lo.position.y = -0.42;
      lo.add(new THREE.Mesh(new Mesher().ball(0, 0, 0, 0.06, 0.06, 0.06, pants).cyl(0, -0.2, 0, 0.044, 0.4, pants, [0, 0, 0], 0.058).box(0, -0.42, 0.045, 0.09, 0.075, 0.25, '#3b2d20').build(), cloth));
      up.add(lo);
      this.root.add(up);
      this.legs.push({ up, lo });
    }
    this.gesture = weed ? 'brace' : 'wheel';
  }

  sit() {
    this.seated = true;
    this.root.position.y += 0.2;
    for (const l of this.legs) {
      l.up.rotation.x = -1.42;
      l.lo.rotation.x = 1.25;
    }
  }

  update(dt: number, time: number) {
    const s = this.seed;
    const pose = POSES[this.gesture];
    const k = 1 - Math.exp(-11 * dt);
    const shake = 0.05 + this.panic * 0.14 + this.open * 0.16;
    const n = (f: number, o: number) => Math.sin(time * f + o + s) * 0.6 + Math.sin(time * f * 1.73 + o * 2.1 + s) * 0.4;
    for (let i = 0; i < 2; i++) {
      const a = i === 0 ? this.cur.l : this.cur.r;
      const b = i === 0 ? pose.l : pose.r;
      const sg = i === 0 ? 1 : -1;
      for (let j = 0; j < 4; j++) a[j] += (b[j] - a[j]) * k;
      const arm = this.arms[i];
      const st = this.gesture === 'wheel' ? this.steer * sg * 0.35 : 0;
      arm.up.rotation.set(a[0] + n(13, i * 2) * shake - st, a[2] * sg, a[1] * sg + n(11, i * 3 + 1) * shake * 0.7);
      arm.lo.rotation.x = a[3] + n(15, i * 2 + 4) * shake * 1.3;
    }
    this.cur.lean += (pose.lean - this.cur.lean) * k;
    this.cur.twist += (pose.twist - this.cur.twist) * k;
    this.torso.rotation.set(this.cur.lean + n(3, 1) * 0.03 + this.open * -0.05, this.cur.twist * 0.5, n(4, 2) * 0.05 * (0.4 + this.panic));

    this.yaw = damp(this.yaw, clamp(this.lookYaw, -1.35, 1.35), 9, dt);
    this.pitch = damp(this.pitch, clamp(this.lookPitch, -0.5, 0.5), 9, dt);
    this.head.rotation.set(-this.pitch - this.open * 0.16 + n(17, 3) * 0.022 * (this.open + this.panic), this.yaw - this.cur.twist * 0.5 + n(9, 5) * 0.03 * this.panic, n(7, 7) * 0.05 * (0.3 + this.panic + this.open));

    // Face
    this.jaw = damp(this.jaw, this.open, this.open > this.jaw ? 42 : 20, dt);
    const j = this.jaw;
    this.skull.morphTargetInfluences![0] = j;
    const half = 0.0025 + j * 0.0165;
    this.cavity.scale.set(0.0285 - j * 0.002, half + 0.0015, 0.0125);
    this.cavity.position.set(0, -j * 0.0165, 0.0006);
    this.lipU.position.y = 0.0004 + j * 0.0005;
    this.lipD.position.y = -j * 0.0345 - 0.001;
    this.lipD.position.z = -j * 0.007;
    this.lipD.scale.set(1 - j * 0.08, 1, 1);
    this.lipU.scale.y = 1 + j * 0.9;
    this.teethD.position.set(0, -j * 0.0305 - 0.0035, -0.004 - j * 0.006);
    this.teethD.visible = j > 0.12;
    this.blink -= dt;
    if (this.blink < -0.13) this.blink = 1.2 + Math.random() * 3.5;
    const wide = sat(0.35 + this.panic * 0.5 + j * 0.4);
    const shut = this.blink < 0 ? 1 : 0;
    this.lids.forEach((l) => {
      const up = l.userData.up as number;
      const a = shut ? 0.05 : 0.55 + wide * 0.62;
      l.rotation.x = up > 0 ? -a * 0.62 : Math.PI + a * 0.55;
    });
    this.eyes.forEach((e) => e.rotation.set(-this.pitch * 0.3 + n(6, 1) * 0.05, clamp(this.lookYaw - this.yaw, -0.4, 0.4) + n(5, 2) * 0.06, 0));
    this.brows.forEach((b) => {
      const q = b.userData.s as number;
      b.position.y = 0.0435 + wide * 0.0105;
      b.position.z = 0.093 - wide * 0.003;
      b.rotation.set(0, q * 0.42, Math.PI / 2 + q * (0.1 - this.panic * 0.32));
    });
  }

  /** Standing walk or run cycle for bystanders. */
  stride(dt: number, speed: number) {
    if (this.seated) return;
    this.walk += dt * speed * 2.6;
    const a = clamp(speed * 0.24, 0, 0.95);
    this.legs.forEach((l, i) => {
      const p = this.walk + i * Math.PI;
      l.up.rotation.x = Math.sin(p) * a;
      l.lo.rotation.x = Math.max(0, -Math.cos(p)) * a * 1.4;
    });
  }
}
