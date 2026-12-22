import * as THREE from 'three';
import { clamp, damp, Rng } from '../core/math';
import { Person } from '../chars/person';
import { U } from '../storm/shared';
import { Mesher } from './mesher';
import { Truck, TRUCK } from './physics';

export interface Paint { id: string; name: string; body: string; trim: string; price: number }
export const PAINTS: Paint[] = [
  { id: 'gunmetal', name: 'Primer grey', body: '#6d7672', trim: '#e2a61c', price: 0 },
  { id: 'hiviz', name: 'Road crew yellow', body: '#d9a514', trim: '#1c1e1d', price: 4000 },
  { id: 'barn', name: 'Barn red', body: '#8e2a20', trim: '#efe6cf', price: 4000 },
  { id: 'sky', name: 'Sick-sky green', body: '#5d8a78', trim: '#f0ead2', price: 6000 },
  { id: 'cow', name: 'Holstein', body: '#e9e6dd', trim: '#1b1a19', price: 9000 },
];

function decal(text: string[], fg: string, w = 512, h = 128, bg?: string) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  if (bg) {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
  }
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  text.forEach((t, i) => {
    let s = (h / text.length) * 0.85;
    do g.font = `900 ${s--}px "Overpass Variable", sans-serif`;
    while (g.measureText(t).width > w * 0.94);
    g.fillText(t, w / 2, (h * (i + 0.5)) / text.length + s * 0.06);
  });
  // Chipped paint
  g.globalCompositeOperation = 'destination-out';
  const r = new Rng(text[0].length);
  if (!bg) for (let i = 0; i < 90; i++) g.fillRect(r.range(0, w), r.range(0, h), r.range(1, 7), r.range(1, 3));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The Denominator: an armoured storm truck, modelled in panels so impacts can dent it. */
export class Hero {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly weed: Person;
  readonly driver: Person;
  /** Live radar for the dash laptop. */
  readonly screen = document.createElement('canvas');
  readonly screenTex: THREE.CanvasTexture;
  private hull: THREE.Mesh;
  private rest: Float32Array;
  private wheels: THREE.Group[] = [];
  private skirts: THREE.Mesh[] = [];
  private spikes: THREE.Mesh[] = [];
  private mast = new THREE.Group();
  private dish = new THREE.Group();
  private amber: THREE.MeshStandardMaterial;
  private rev: THREE.MeshStandardMaterial;
  private tail: THREE.MeshStandardMaterial;
  private head: THREE.MeshStandardMaterial;
  private lamps: THREE.SpotLight[] = [];
  private backLamp: THREE.SpotLight;
  private swheel = new THREE.Group();
  private freshener = new THREE.Group();
  readonly pad: THREE.Mesh;
  private cabin = new THREE.Group();
  readonly paintMat: THREE.MeshStandardMaterial;
  private uDirt = { value: 0.25 };
  private uBody = { value: new THREE.Color('#6d7672') };
  private uTrim = { value: new THREE.Color('#e2a61c') };
  private uCow = { value: 0 };
  private swing = new THREE.Vector2();
  private swingV = new THREE.Vector2();
  readonly glass: THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial;

  constructor(private truck: Truck, scene: THREE.Scene) {
    scene.add(this.root);
    this.root.add(this.body);
    // Vertex colours: pure red marks body paint, pure green marks trim, so liveries are two uniforms.
    const P = '#ff0000';
    const T = '#00ff00';
    const D = '#232625';
    const S = '#4a4f4d';

    this.paintMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.5, metalness: 0.35 });
    this.paintMat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uDirt: this.uDirt, uBody: this.uBody, uTrim: this.uTrim, uCow: this.uCow, uNoise3: U.uNoise3, uWet: U.uWet });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = position;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nprecision highp sampler3D; uniform sampler3D uNoise3; uniform float uDirt; uniform float uWet; uniform float uCow; uniform vec3 uBody; uniform vec3 uTrim; varying vec3 vL; float gD;')
        .replace('#include <color_fragment>', `
vec3 vc = vColor.rgb;
float isB = step(0.9, vc.r) * step(vc.g, 0.1), isT = step(0.9, vc.g) * step(vc.r, 0.1);
float cow = smoothstep(0.50, 0.53, texture(uNoise3, vL * vec3(0.21, 0.3, 0.17) + 0.4).r) * uCow;
vec3 base = mix(vc, mix(uBody, vec3(0.02), cow), isB); base = mix(base, uTrim, isT);
float n1 = texture(uNoise3, vL * 0.9).r, n2 = texture(uNoise3, vL * 4.3).r;
float scratch = smoothstep(0.71, 0.76, texture(uNoise3, vec3(vL.z * 0.7, vL.y * 6.0, vL.x)).r) * (isB + isT);
base = mix(base, vec3(0.42, 0.42, 0.40), scratch * 0.3);
float low = smoothstep(0.75, -0.75, vL.y);
gD = clamp(smoothstep(0.35, 0.85, n1 * 0.6 + n2 * 0.35 + low * 0.55 + uDirt * 0.55 - 0.28), 0.0, 1.0) * (0.35 + 0.65 * uDirt);
base = mix(base, vec3(0.235, 0.125, 0.072) * (0.6 + n2 * 0.8), gD * 0.88);
diffuseColor.rgb = base;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(roughness, 0.18, uWet * 0.7), 0.95, gD);')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * (1.0 - gD);');
    };

    const m = new Mesher(5);
    // Belly and rocker armour between the wheels.
    m.hexa([[-0.95, -0.56, -2.55], [0.95, -0.56, -2.55], [0.95, -0.56, 2.5], [-0.95, -0.56, 2.5]], [[-0.95, -0.2, -2.55], [0.95, -0.2, -2.55], [0.95, -0.2, 2.5], [-0.95, -0.2, 2.5]], D, 2);
    for (const s of [-1, 1]) {
      const X = (v: number) => s * v;
      const hex = (z0: number, z1: number, y0: number, y1: number, x0: number, x1: number, c: string, inX = 0.7) => {
        const a: [number, number, number][] = [[X(inX), y0, z0], [X(x0), y0, z0], [X(x0), y0, z1], [X(inX), y0, z1]];
        const b: [number, number, number][] = [[X(inX), y1, z0], [X(x1), y1, z0], [X(x1), y1, z1], [X(inX), y1, z1]];
        if (s < 0) {
          [a[0], a[1], a[2], a[3]] = [a[1], a[0], a[3], a[2]];
          [b[0], b[1], b[2], b[3]] = [b[1], b[0], b[3], b[2]];
        }
        m.hexa(a as never, b as never, c);
      };
      hex(-0.98, 1.08, -0.42, 0.08, 1.04, 1.2, P);
      hex(-0.98, 1.08, 0.08, 0.5, 1.2, 1.12, P);
      hex(2.32, 2.62, -0.3, 0.42, 1.08, 1.02, P);
      hex(-2.72, -2.24, -0.3, 0.5, 1.1, 1.1, P);
      // Flared arches over the wheels.
      for (const zc of [1.72, -1.62]) {
        hex(zc - 0.68, zc + 0.68, 0.22, 0.5, 1.24, 1.12, P, 0.86);
        const pts: [number, number, number][] = [];
        for (let i = 0; i <= 8; i++) {
          const a = (i / 8) * Math.PI;
          pts.push([X(1.2), -0.42 + Math.sin(a) * 0.66, zc + Math.cos(a) * 0.64]);
        }
        for (let i = 0; i < 8; i++) m.beam(pts[i], pts[i + 1], 0.12, 0.07, D);
        m.box(X(0.78), -0.1, zc, 0.12, 0.7, 1.2, '#141615');
      }
      // Door cut lines, handles, rivets.
      for (const z of [1.02, 0.0, -0.95]) m.box(X(1.17), 0.28, z, 0.03, 0.46, 0.025, '#101211');
      m.box(X(1.19), 0.36, 0.14, 0.05, 0.05, 0.2, S).box(X(1.19), 0.36, -0.82, 0.05, 0.05, 0.2, S);
      const b: [number, number, number][] = [];
      for (let i = 0; i < 15; i++) b.push([X(1.185), 0.13, -0.92 + i * 0.14], [X(1.075), -0.37, -0.92 + i * 0.14]);
      for (let i = 0; i < 6; i++) b.push([X(1.16), 0.45, 1.1 + i * 0.22], [X(1.16), 0.45, -2.2 + i * 0.22]);
      m.bolts(b);
      // Hazard-striped rock sliders.
      for (let i = 0; i < 9; i++) m.hexa([[X(1.02) - 0.04, -0.5, -0.94 + i * 0.22], [X(1.02) + 0.04, -0.5, -0.94 + i * 0.22], [X(1.02) + 0.04, -0.5, -0.72 + i * 0.22], [X(1.02) - 0.04, -0.5, -0.72 + i * 0.22]], [[X(1.05) - 0.04, -0.4, -0.94 + i * 0.22], [X(1.05) + 0.04, -0.4, -0.94 + i * 0.22], [X(1.05) + 0.04, -0.4, -0.72 + i * 0.22], [X(1.05) - 0.04, -0.4, -0.72 + i * 0.22]], i % 2 ? T : '#161817', 1);
      // Snorkel and exhaust stack.
      m.tube([[X(1.08), 0.4, 1.35], [X(1.14), 0.62, 1.2], [X(1.04), 1.1, 0.75], [X(1.0), 1.45, 0.6]], 0.055, D);
      m.cyl(X(1.0), 1.5, 0.62, 0.09, 0.16, D, [0.4, 0, 0]);
      m.cyl(X(1.02), 0.98, -2.2, 0.06, 1.1, '#77736b', [0, 0, 0]).cyl(X(1.02), 1.0, -2.2, 0.085, 0.6, '#55534e');
      // Mirrors (the most used part of the truck).
      m.beam([X(1.08), 0.72, 0.95], [X(1.42), 0.82, 0.98], 0.04, 0.04, D).box(X(1.48), 0.9, 0.98, 0.24, 0.42, 0.1, D);
    }
    // Hood wedge and nose.
    m.hexa([[-1.1, 0.42, 1.0], [1.1, 0.42, 1.0], [1.0, 0.3, 2.62], [-1.0, 0.3, 2.62]], [[-1.02, 0.7, 1.0], [1.02, 0.7, 1.0], [0.88, 0.46, 2.56], [-0.88, 0.46, 2.56]], P);
    m.hexa([[-1.0, -0.28, 2.4], [1.0, -0.28, 2.4], [0.92, -0.2, 2.78], [-0.92, -0.2, 2.78]], [[-1.0, 0.4, 2.4], [1.0, 0.4, 2.4], [0.9, 0.36, 2.66], [-0.9, 0.36, 2.66]], P);
    m.box(0, 0.62, 1.75, 0.9, 0.09, 0.7, D, [0.14, 0, 0]);
    for (let i = 0; i < 6; i++) m.box(0, 0.08 + i * 0.045 - 0.05, 2.76, 1.0, 0.018, 0.05, '#0d0e0e');
    // Bull bar, winch, hooks.
    for (const s of [-1, 1]) {
      m.tube([[s * 0.86, -0.42, 2.72], [s * 0.86, 0.1, 3.0], [s * 0.72, 0.52, 2.92]], 0.045, D);
      m.box(s * 0.62, -0.42, 2.86, 0.1, 0.12, 0.22, '#b33226');
    }
    m.tube([[-0.86, 0.02, 2.98], [0, 0.04, 3.05], [0.86, 0.02, 2.98]], 0.045, D).tube([[-0.74, 0.5, 2.92], [0, 0.55, 2.98], [0.74, 0.5, 2.92]], 0.045, D);
    m.cyl(0, -0.3, 2.86, 0.11, 0.62, '#8d8a82', [0, 0, Math.PI / 2]).box(0, -0.42, 2.8, 1.5, 0.14, 0.24, D);
    // Rear: the business end. Ram bumper, hazard stripes, tailgate, ladder, spare.
    m.hexa([[-1.14, -0.5, -3.0], [1.14, -0.5, -3.0], [1.14, -0.5, -2.6], [-1.14, -0.5, -2.6]], [[-1.14, -0.12, -2.96], [1.14, -0.12, -2.96], [1.14, -0.12, -2.6], [-1.14, -0.12, -2.6]], D);
    for (let i = 0; i < 12; i++) {
      const x = -1.06 + i * 0.19;
      m.quad([x + 0.1, -0.46, -3.012], [x, -0.46, -3.012], [x + 0.08, -0.16, -2.975], [x + 0.18, -0.16, -2.975], i % 2 ? T : '#141615', 1);
    }
    m.quad([1.08, -0.12, -2.74], [-1.08, -0.12, -2.74], [-1.0, 0.52, -2.7], [1.0, 0.52, -2.7], P);
    for (let i = 0; i < 5; i++) m.box(0.66, 0.35 + i * 0.26, -2.62 + i * 0.09, 0.42, 0.035, 0.04, S);
    for (const q of [0.45, 0.87]) m.beam([q, 0.1, -2.76], [q, 1.42, -2.28], 0.035, 0.035, S);
    // Cabin frame: pillars and roof, leaving real window openings.
    const roofY = 1.24;
    const A = (s: number): [number, number, number] => [s * 1.06, 0.66, 1.18];
    const At = (s: number): [number, number, number] => [s * 0.86, roofY, 0.42];
    const Bb = (s: number): [number, number, number] => [s * 1.11, 0.5, -0.0];
    const Bt = (s: number): [number, number, number] => [s * 0.88, roofY, -0.12];
    const Cb = (s: number): [number, number, number] => [s * 1.11, 0.5, -1.0];
    const Ct = (s: number): [number, number, number] => [s * 0.88, roofY, -0.96];
    const Db = (s: number): [number, number, number] => [s * 1.04, 0.5, -2.62];
    const Dt = (s: number): [number, number, number] => [s * 0.84, roofY, -2.14];
    for (const s of [-1, 1]) {
      m.beam(A(s), At(s), 0.1, 0.09, P).beam(Bb(s), Bt(s), 0.1, 0.13, P).beam(Cb(s), Ct(s), 0.1, 0.13, P).beam(Db(s), Dt(s), 0.13, 0.13, P);
      m.beam([s * 1.1, 0.53, 1.2], [s * 1.08, 0.53, -2.64], 0.1, 0.09, P);
      // Armoured rear quarter, with a small port.
      const q = (z: number, y: number) => s * (1.1 - ((y - 0.5) / 0.74) * 0.23 - (z < -1.6 ? 0.02 : 0));
      const face = (z0: number, z1: number, y0: number, y1: number) => {
        const a: [number, number, number] = [q(z0, y0), y0, z0], b: [number, number, number] = [q(z1, y0), y0, z1], c: [number, number, number] = [q(z1, y1), y1, z1], d: [number, number, number] = [q(z0, y1), y1, z0];
        if (s > 0) m.quad(a, d, c, b, P);
        else m.quad(a, b, c, d, P);
      };
      face(-2.45, -1.72, 0.5, 1.22);
      face(-1.72, -1.0, 0.5, 0.72);
      face(-1.72, -1.0, 1.1, 1.22);
    }
    m.beam([-1.02, 0.7, 1.16], [1.02, 0.7, 1.16], 0.1, 0.09, P).beam([0, 0.7, 1.16], [0, roofY, 0.42], 0.05, 0.05, D);
    m.hexa([[-0.88, 1.2, -2.18], [0.88, 1.2, -2.18], [0.88, 1.2, 0.46], [-0.88, 1.2, 0.46]], [[-0.82, 1.32, -2.1], [0.82, 1.32, -2.1], [0.82, 1.3, 0.34], [-0.82, 1.3, 0.34]], P);
    // Roof rack and gear.
    for (const s of [-1, 1]) m.tube([[s * 0.78, 1.32, 0.15], [s * 0.8, 1.45, 0.05], [s * 0.8, 1.46, -1.9], [s * 0.78, 1.32, -2.0]], 0.022, D);
    for (let i = 0; i < 6; i++) m.beam([-0.8, 1.45, 0.0 - i * 0.37], [0.8, 1.45, 0.0 - i * 0.37], 0.03, 0.03, D);
    m.box(-0.45, 1.56, -1.5, 0.55, 0.2, 0.8, '#3b4a3a').box(0.42, 1.55, -1.62, 0.5, 0.18, 0.46, '#b7a98a').cyl(0.5, 1.6, -0.95, 0.13, 0.42, '#b33226', [Math.PI / 2, 0, 0]);
    const hull = m.build();
    hull.translate(0, 0, 0);
    this.hull = new THREE.Mesh(hull, this.paintMat);
    this.hull.castShadow = this.hull.receiveShadow = true;
    this.rest = (hull.getAttribute('position').array as Float32Array).slice();
    this.body.add(this.hull);

    // Lamps
    const em = (c: string, i: number) => new THREE.MeshStandardMaterial({ color: '#d9d9d2', emissive: c, emissiveIntensity: i, roughness: 0.2 });
    this.head = em('#fff3d6', 1.4);
    this.amber = em('#ff9a1a', 1);
    this.rev = em('#ffffff', 0);
    this.tail = em('#ff2412', 0.7);
    this.tail.color.set('#5a0c08');
    const add = (g: THREE.BufferGeometry, mat: THREE.Material) => {
      const q = new THREE.Mesh(g, mat);
      this.body.add(q);
      return q;
    };
    const l = new Mesher();
    for (const s of [-1, 1]) l.cyl(s * 0.68, 0.2, 2.8, 0.13, 0.05, '#fff', [Math.PI / 2 - 0.12, 0, 0]).cyl(s * 0.4, 0.22, 2.79, 0.08, 0.05, '#fff', [Math.PI / 2 - 0.12, 0, 0]);
    for (let i = 0; i < 6; i++) l.box(-0.55 + i * 0.22, 1.42, 0.42, 0.17, 0.1, 0.05, '#fff');
    add(l.build(), this.head);
    const r = new Mesher();
    for (const s of [-1, 1]) r.box(s * 0.62, 0.02, -2.745, 0.2, 0.12, 0.04, '#fff').cyl(s * 0.62, 1.42, -2.18, 0.08, 0.05, '#fff', [Math.PI / 2, 0, 0]);
    add(r.build(), this.rev);
    const tl = new Mesher();
    for (const s of [-1, 1]) tl.box(s * 0.9, 0.12, -2.74, 0.22, 0.3, 0.04, '#fff');
    add(tl.build(), this.tail);
    const am = new Mesher();
    am.cyl(-0.55, 1.42, -0.15, 0.08, 0.14, '#fff').cyl(0.55, 1.42, -0.15, 0.08, 0.14, '#fff');
    add(am.build(), this.amber);

    // Glass
    this.glass = new THREE.MeshStandardMaterial({ color: '#22302e', transparent: true, opacity: 0.3, roughness: 0.04, metalness: 0.6, side: THREE.DoubleSide, depthWrite: false });
    const gl = new Mesher(1);
    for (const s of [-1, 1]) {
      const a: [number, number, number] = [0.02 * s, 0.73, 1.13], b: [number, number, number] = [1.0 * s, 0.73, 1.12], c: [number, number, number] = [0.83 * s, 1.2, 0.46], d: [number, number, number] = [0.02 * s, 1.2, 0.47];
      gl.quad(a, b, c, d, '#fff');
      gl.quad([1.08 * s, 0.58, 1.0], [1.09 * s, 0.56, 0.06], [0.89 * s, 1.2, -0.06], [0.87 * s, 1.2, 0.44], '#fff');
      gl.quad([1.09 * s, 0.56, -0.08], [1.09 * s, 0.56, -0.93], [0.89 * s, 1.2, -0.9], [0.89 * s, 1.2, -0.18], '#fff');
      gl.quad([1.03 * s, 0.73, -1.05], [1.0 * s, 0.73, -1.68], [0.92 * s, 1.09, -1.68], [0.93 * s, 1.09, -1.05], '#fff');
    }
    gl.quad([-0.96, 0.6, -2.62], [0.96, 0.6, -2.62], [0.82, 1.18, -2.2], [-0.82, 1.18, -2.2], '#fff');
    const gm = add(gl.build(), this.glass);
    gm.renderOrder = 5;

    this.buildWheels();
    this.buildArmour();
    this.buildInterior();
    this.buildDecals();

    // Cow-catching mattress, only fitted for the cattle job.
    const pad = new Mesher(1);
    for (let i = 0; i < 3; i++) pad.box(0, 1.6 + i * 0.13, -0.85, 2.0 - i * 0.08, 0.12, 2.7 - i * 0.1, i % 2 ? '#8fb0c4' : '#d8d2c2');
    this.pad = new THREE.Mesh(pad.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    this.pad.castShadow = true;
    this.pad.visible = false;
    this.body.add(this.pad);

    this.screen.width = this.screen.height = 256;
    this.screenTex = new THREE.CanvasTexture(this.screen);
    this.screenTex.colorSpace = THREE.SRGBColorSpace;
    const lap = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.24), new THREE.MeshBasicMaterial({ map: this.screenTex }));
    lap.position.set(0.0, 0.72, 0.72);
    lap.rotation.set(-0.28, Math.PI, 0, 'YXZ');
    this.cabin.add(lap);

    this.weed = new Person('weed');
    this.weed.root.position.set(-0.46, 0.06, 0.02);
    this.driver = new Person('driver');
    this.driver.root.position.set(0.46, 0.06, 0.02);
    for (const p of [this.weed, this.driver]) {
      p.root.scale.setScalar(0.92);
      p.sit();
      this.cabin.add(p.root);
    }

    for (const s of [-1, 1]) {
      const sl = new THREE.SpotLight('#ffeac4', 0, 95, 0.46, 0.7, 1.35);
      sl.position.set(s * 0.68, 0.3, 2.9);
      sl.target.position.set(s * 1.2, -1.2, 20);
      this.body.add(sl, sl.target);
      this.lamps.push(sl);
    }
    this.backLamp = new THREE.SpotLight('#f4f7ff', 0, 60, 0.75, 0.8, 1.3);
    this.backLamp.position.set(0, 1.4, -2.3);
    this.backLamp.target.position.set(0, -1.2, -14);
    this.body.add(this.backLamp, this.backLamp.target);
  }

  private buildWheels() {
    const rubber = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
    const m = new Mesher();
    const rot = new THREE.Matrix4().makeRotationZ(Math.PI / 2);
    const R = TRUCK.RADIUS;
    m.lathe([[R * 0.56, -0.15], [R * 0.86, -0.17], [R * 0.97, -0.13], [R * 0.985, 0], [R * 0.97, 0.13], [R * 0.86, 0.17], [R * 0.56, 0.15]], '#1b1b1a', rot, 32);
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      for (const s of [-1, 1]) {
        const q = new THREE.Vector3(s * 0.085, Math.cos(a + s * 0.06) * R * 0.985, Math.sin(a + s * 0.06) * R * 0.985);
        m.box(q.x, q.y, q.z, 0.13, 0.045, 0.062, '#201f1e', [a + s * 0.06, s * 0.35, 0]);
      }
    }
    for (const s of [-1, 1]) {
      m.lathe([[0.02, 0.1 * s], [0.09, 0.115 * s], [0.13, 0.07 * s], [0.22, 0.09 * s], [0.262, 0.14 * s], [0.268, 0.145 * s]], '#7c7f7a', rot, 24);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        m.cyl(-s * 0.09, Math.cos(a) * 0.11, Math.sin(a) * 0.11, 0.014, 0.05, '#c9c9c0', [0, 0, Math.PI / 2], 0.014, 6);
        m.box(-s * 0.1, Math.cos(a) * 0.19, Math.sin(a) * 0.19, 0.012, 0.05, 0.045, '#1a1b1a', [a, 0, 0]);
      }
    }
    const g = m.build();
    for (const _ of TRUCK.WHEELS) {
      const w = new THREE.Group();
      const q = new THREE.Mesh(g, rubber);
      q.castShadow = true;
      w.add(q);
      this.body.add(w);
      this.wheels.push(w);
    }
  }

  private buildArmour() {
    // Skirts drop and spikes fire for an anchor.
    for (const s of [-1, 1]) {
      const m = new Mesher(1).box(0, 0, 0, 0.05, 0.42, 2.0, '#ff0000').box(s * 0.03, -0.16, 0, 0.03, 0.08, 2.0, '#00ff00');
      const k = new THREE.Mesh(m.build(), this.paintMat);
      k.position.set(s * 1.0, -0.28, 0.05);
      k.castShadow = true;
      this.skirts.push(k);
      this.body.add(k);
    }
    for (const [x, z] of [[-0.75, 2.3], [0.75, 2.3], [-0.75, -2.35], [0.75, -2.35]]) {
      const m = new Mesher().cyl(0, 0, 0, 0.05, 0.9, '#b9bab3').cyl(0, -0.55, 0, 0.004, 0.22, '#d8d8d0', [0, 0, 0], 0.05);
      const k = new THREE.Mesh(m.build(), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.8, roughness: 0.3 }));
      k.position.set(x, -0.08, z);
      this.spikes.push(k);
      this.body.add(k);
    }
    // Weather mast with spinning cups, and a small radar dish.
    const metal = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.5, roughness: 0.4 });
    const pole = new THREE.Mesh(new Mesher().cyl(0.62, 1.95, -1.98, 0.018, 1.0, '#c9cbc5').cyl(-0.62, 2.0, -1.98, 0.008, 1.4, '#222').cyl(-0.4, 1.8, -1.98, 0.006, 1.0, '#222').build(), metal);
    this.body.add(pole);
    const cups = new Mesher();
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      cups.beam([0, 0, 0], [Math.cos(a) * 0.16, 0, Math.sin(a) * 0.16], 0.012, 0.012, '#c9cbc5').ball(Math.cos(a) * 0.18, 0, Math.sin(a) * 0.18, 0.045, 0.045, 0.045, '#e8e6dc', 8);
    }
    this.mast.add(new THREE.Mesh(cups.build(), metal));
    this.mast.position.set(0.62, 2.46, -1.98);
    this.body.add(this.mast);
    this.dish.add(new THREE.Mesh(new Mesher().cyl(0, 0.05, 0, 0.09, 0.1, '#3a3d3b').box(0, 0.16, 0, 0.62, 0.14, 0.12, '#e8e6dc').build(), metal));
    this.dish.position.set(0, 1.33, -0.35);
    this.body.add(this.dish);
  }

  private buildInterior() {
    const m = new Mesher();
    m.box(0, 0.02, -0.4, 1.9, 0.08, 2.9, '#17191a');
    m.hexa([[-1.0, 0.3, 0.72], [1.0, 0.3, 0.72], [1.0, 0.3, 1.1], [-1.0, 0.3, 1.1]], [[-1.0, 0.62, 0.8], [1.0, 0.62, 0.8], [1.0, 0.66, 1.1], [-1.0, 0.66, 1.1]], '#2b2e2d', 1);
    m.box(0.46, 0.63, 0.86, 0.42, 0.08, 0.14, '#1a1c1b');
    for (const s of [-1, 1]) {
      m.box(s * 0.46, 0.14, -0.05, 0.5, 0.2, 0.52, '#3a332c').box(s * 0.46, 0.55, -0.36, 0.48, 0.75, 0.14, '#40382f', [-0.14, 0, 0]).box(s * 0.46, 0.98, -0.43, 0.26, 0.17, 0.1, '#3a332c', [-0.14, 0, 0]);
      m.box(s * 1.03, 0.3, 0.1, 0.06, 0.4, 1.6, '#2a2c2a');
    }
    // Console: shifter welded in R, coffee, laptop base, CB radio.
    m.box(0, 0.22, 0.2, 0.26, 0.26, 0.9, '#232625').cyl(0.0, 0.42, 0.36, 0.012, 0.2, '#b9b9b0', [-0.3, 0, 0]).ball(0, 0.52, 0.33, 0.032, 0.032, 0.032, '#b3261c');
    m.cyl(-0.06, 0.4, 0.05, 0.04, 0.12, '#e9e2d0', [0, 0, 0], 0.048).box(0, 0.56, 0.74, 0.36, 0.02, 0.24, '#1b1d1d', [0.1, 0, 0]);
    m.box(-0.28, 0.72, 0.92, 0.2, 0.08, 0.14, '#111312').box(0.2, 0.72, 0.95, 0.12, 0.05, 0.1, '#111312');
    m.box(-0.42, 0.12, -1.6, 0.9, 0.5, 0.9, '#33383a').box(0.4, 0.2, -1.7, 0.6, 0.36, 0.7, '#6d5d3c').box(0.4, 0.44, -1.7, 0.5, 0.12, 0.5, '#8a2d22');
    this.cabin.add(new THREE.Mesh(m.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })));
    const sw = new Mesher().torus(0, 0, 0, 0.17, 0.017, '#151616').box(0, 0, 0, 0.3, 0.035, 0.02, '#1d1f1f').box(0, -0.07, 0, 0.035, 0.16, 0.02, '#1d1f1f').cyl(0, 0, 0, 0.045, 0.03, '#2a2d2c', [Math.PI / 2, 0, 0]);
    this.swheel.add(new THREE.Mesh(sw.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })));
    this.swheel.position.set(0.46, 0.63, 0.62);
    this.swheel.rotation.x = 0.42;
    this.cabin.add(this.swheel);
    const f = new Mesher().cyl(0, -0.06, 0, 0.002, 0.12, '#ddd').cyl(0, -0.16, 0, 0.055, 0.1, '#2f7a4a', [0, 0, 0], 0.002, 4).cyl(0, -0.21, 0, 0.065, 0.1, '#2f7a4a', [0, 0, 0], 0.01, 4);
    this.freshener.add(new THREE.Mesh(f.build(), new THREE.MeshStandardMaterial({ vertexColors: true })));
    this.freshener.position.set(0, 1.16, 0.45);
    this.cabin.add(this.freshener);
    const mir = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.03), new THREE.MeshStandardMaterial({ color: '#9fb2b5', metalness: 1, roughness: 0.05 }));
    mir.position.set(0, 1.14, 0.5);
    this.cabin.add(mir);
    this.body.add(this.cabin);
  }

  private buildDecals() {
    const put = (t: THREE.Texture, w: number, h: number, p: [number, number, number], r: [number, number, number]) => {
      const q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
      q.position.set(...p);
      q.rotation.set(...r, 'YXZ');
      q.receiveShadow = true;
      this.body.add(q);
    };
    const name = decal(['THE DENOMINATOR'], '#f3efe2', 1024, 128);
    const spons = decal(['Pull Cord Energy', 'Gary Hail, Attorney', "Earl's Beef"], '#f3efe2', 512, 200);
    for (const s of [-1, 1]) {
      put(name, 1.85, 0.23, [s * 1.175, 0.29, 0.05], [s * 0.18, s * Math.PI / 2, 0]);
      put(spons, 0.62, 0.24, [s * 1.0, 0.86, -2.08], [-0.3, s * Math.PI / 2, 0]);
    }
    put(decal(['BACKUP'], '#15324f', 256, 96, '#efece0'), 0.46, 0.17, [0, 0.03, -2.765], [0, Math.PI, 0]);
    put(decal(['IF YOU CAN READ THIS', 'KEEP GOING'], '#f3efe2', 512, 128), 1.0, 0.25, [-0.2, 0.36, -2.735], [0, Math.PI, 0]);
  }

  setPaint(p: Paint) {
    this.uBody.value.set(p.body);
    this.uTrim.value.set(p.trim);
    this.uCow.value = p.id === 'cow' ? 1 : 0;
  }

  /** Pushes hull vertices in around an impact, in world space. */
  dent(x: number, y: number, z: number, nx: number, nz: number, amount: number) {
    const inv = this.body.matrixWorld.clone().invert();
    const c = new THREE.Vector3(x, y, z).applyMatrix4(inv);
    c.x = clamp(c.x, -1.2, 1.2);
    c.z = clamp(c.z, -3, 3);
    const n = new THREE.Vector3(nx, 0, nz).transformDirection(inv);
    const pos = this.hull.geometry.getAttribute('position') as THREE.BufferAttribute;
    const a = pos.array as Float32Array;
    const R = 0.55 + amount * 0.5;
    for (let i = 0; i < a.length; i += 3) {
      const dx = a[i] - c.x, dy = (a[i + 1] - 0.15) * 0.7, dz = a[i + 2] - c.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > R) continue;
      const k = (1 - d / R) ** 2 * amount * 0.24;
      const cr = Math.sin(this.rest[i] * 31 + this.rest[i + 1] * 47 + this.rest[i + 2] * 39) * 0.035 * amount * (1 - d / R);
      const moved = Math.hypot(a[i] - this.rest[i], a[i + 2] - this.rest[i + 2]);
      if (moved > 0.3) continue;
      a[i] += n.x * k + cr;
      a[i + 1] += cr * 0.7 - k * 0.2;
      a[i + 2] += n.z * k + cr;
    }
    pos.needsUpdate = true;
  }

  repair() {
    const pos = this.hull.geometry.getAttribute('position') as THREE.BufferAttribute;
    (pos.array as Float32Array).set(this.rest);
    pos.needsUpdate = true;
    this.uDirt.value = 0.2;
  }

  /** `night` brightens lamps; `reversing` lights the white ones. */
  update(dt: number, time: number, night: number, reversing: boolean, braking: boolean) {
    const t = this.truck;
    this.root.position.copy(t.p);
    this.root.quaternion.copy(t.q);
    t.wheels.forEach((w, i) => {
      const g = this.wheels[i];
      g.position.set(w.x, -0.18 - (TRUCK.REST - w.comp), w.z);
      g.rotation.set(0, w.steer, 0);
      (g.children[0] as THREE.Mesh).rotation.x = w.spin;
    });
    const a = t.anchored;
    this.skirts.forEach((s) => (s.position.y = -0.28 - a * 0.36));
    this.spikes.forEach((s) => (s.position.y = -0.08 - a * 0.85));
    this.mast.rotation.y += dt * (3 + Math.min(40, Math.hypot(U.uWind.value.x, U.uWind.value.y) + t.speed));
    this.dish.rotation.y = time * 1.6;
    this.swheel.rotation.z = -t.steer * 5;
    const bl = Math.sin(time * 9) > 0 ? 1 : 0.05;
    this.amber.emissiveIntensity = bl * (1.2 + night * 2.5);
    this.rev.emissiveIntensity = reversing ? 1.6 + night * 1.6 : 0.05;
    this.tail.emissiveIntensity = braking ? 3 : 0.5 + night * 0.6;
    this.head.emissiveIntensity = 1 + night * 3;
    for (const l of this.lamps) l.intensity = 1.6 + night * 196;
    this.backLamp.intensity = reversing ? 6 + night * 230 : night * 14;
    if (t.speed > 3) {
      const mud = t.wheels.some((w) => w.contact && w.surface !== 'road') ? 0.012 : U.uWet.value * -0.001;
      this.uDirt.value = clamp(this.uDirt.value + mud * dt * 3, 0.1, 1);
    }
    // Air freshener is a free pendulum driven by cabin acceleration.
    const f = this.truck.w;
    this.swingV.x += (-this.swing.x * 60 + f.y * t.speed * 0.5) * dt;
    this.swingV.y += (-this.swing.y * 60 + (t.v.y - this.lastVy) * 6) * dt;
    this.lastVy = t.v.y;
    this.swingV.multiplyScalar(Math.exp(-1.4 * dt));
    this.swing.addScaledVector(this.swingV, dt);
    this.freshener.rotation.set(clamp(this.swing.y, -1, 1), 0, clamp(this.swing.x, -1.2, 1.2));
    this.driver.steer = damp(this.driver.steer, t.steer * 4, 14, dt);
  }
  private lastVy = 0;

  /** Sweeping radar picture with the hook echo, truck at the centre. */
  drawRadar(time: number, rel: { x: number; z: number }, strength: number) {
    const g = this.screen.getContext('2d')!;
    const S = 256;
    g.fillStyle = '#06100d';
    g.fillRect(0, 0, S, S);
    const cx = S / 2 + clamp(rel.x * 0.09, -110, 110);
    const cy = S / 2 + clamp(rel.z * 0.09, -110, 110);
    if (strength > 0.05) {
      const cols = ['#0b5d2a', '#1b9a3c', '#e4d21f', '#ef8a1b', '#e0301e', '#d43ad0'];
      cols.forEach((c, i) => {
        g.fillStyle = c;
        g.globalAlpha = 0.9;
        const k = (6 - i) * 12 * (0.6 + strength * 0.4);
        g.beginPath();
        g.ellipse(cx + k * 0.75, cy - k * 0.45, k * 1.3, k * 0.75, -0.5, 0, 7);
        g.fill();
        g.lineWidth = Math.max(2, 13 - i * 2);
        g.strokeStyle = c;
        g.beginPath();
        g.arc(cx + 5, cy + 6, 11, -1.8, 2.4);
        g.stroke();
      });
      g.globalAlpha = 1;
      g.fillStyle = '#ff5af0';
      g.fillRect(cx - 4, cy + 3, 8, 8);
    }
    g.strokeStyle = 'rgba(160,220,190,.35)';
    g.lineWidth = 1;
    for (const q of [40, 80, 120]) {
      g.beginPath();
      g.arc(S / 2, S / 2, q, 0, 7);
      g.stroke();
    }
    const a = time * 2.2;
    g.strokeStyle = 'rgba(200,255,220,.8)';
    g.beginPath();
    g.moveTo(S / 2, S / 2);
    g.lineTo(S / 2 + Math.cos(a) * 126, S / 2 + Math.sin(a) * 126);
    g.stroke();
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(S / 2, S / 2, 4, 0, 7);
    g.fill();
    this.screenTex.needsUpdate = true;
  }
}
