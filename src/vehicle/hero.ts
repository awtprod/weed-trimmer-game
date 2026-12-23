import * as THREE from 'three';
import { clamp, damp, Rng } from '../core/math';
import { Person } from '../chars/person';
import { part } from '../core/assets';
import { U } from '../storm/shared';
import { drum } from '../game/probe';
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

/** Steel made in code has no baked occlusion, so give it a full alpha channel. */
function rgba(c: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) {
  const a = new Float32Array(c.count * 4).fill(1);
  for (let i = 0; i < c.count; i++) a.set([c.getX(i), c.getY(i), c.getZ(i)], i * 4);
  return new THREE.BufferAttribute(a, 4);
}

/** Shared weathering: chips, scratches, rust runs and mud, all in the truck's own space so they stay put. */
const GRIME = `
float n1 = texture(uNoise3, vL * 0.9).r, n2 = texture(uNoise3, vL * 4.3).r, n3 = texture(uNoise3, vL * 13.0).r;
float low = smoothstep(0.75, -0.75, vL.y);
gD = clamp(smoothstep(0.35, 0.85, n1 * 0.5 + n2 * 0.3 + n3 * 0.2 + low * 0.55 + uDirt * 0.55 - 0.3), 0.0, 1.0) * (0.3 + 0.7 * uDirt);
base = mix(base, vec3(0.21, 0.125, 0.075) * (0.55 + n2 * 0.5 + n3 * 0.5), gD * 0.9);
diffuseColor = vec4(base, 1.0);`;
const COW = 'float cow = smoothstep(0.50, 0.53, texture(uNoise3, vL * vec3(0.21, 0.3, 0.17) + 0.4).r) * uCow; vec3 body = mix(uBody, vec3(0.02), cow);';

/** The Denominator: a real-proportioned off-roader wearing welded armour. Impacts dent the steel and the body under it. */
export class Hero {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly weed: Person;
  readonly driver: Person;
  /** Live radar for the dash laptop. */
  readonly screen = document.createElement('canvas');
  readonly screenTex: THREE.CanvasTexture;
  private hulls: { g: THREE.BufferGeometry; rest: Float32Array }[] = [];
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
  private freshener = new THREE.Group();
  readonly pad: THREE.Mesh;
  /** Probes on the roof, back row first. */
  private rack: THREE.Mesh[] = [];
  private cabin = new THREE.Group();
  /** Armour steel. Vertex red is body paint, green is trim, the rest is literal; alpha is baked occlusion. */
  readonly paintMat: THREE.MeshPhysicalMaterial;
  private uDirt = { value: 0.25 };
  private uBody = { value: new THREE.Color('#6d7672') };
  private uTrim = { value: new THREE.Color('#e2a61c') };
  private uCow = { value: 0 };
  private swing = new THREE.Vector2();
  private swingV = new THREE.Vector2();
  readonly glass: THREE.MeshStandardMaterial;

  constructor(private truck: Truck, scene: THREE.Scene) {
    scene.add(this.root);
    this.root.add(this.body);
    const uni = { uDirt: this.uDirt, uBody: this.uBody, uTrim: this.uTrim, uCow: this.uCow, uNoise3: U.uNoise3, uWet: U.uWet };
    const weather = (m: THREE.MeshPhysicalMaterial, key: string, color: string) => {
      m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, uni);
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = position;');
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', '#include <common>\nprecision highp sampler3D; uniform sampler3D uNoise3; uniform float uDirt; uniform float uWet; uniform float uCow; uniform vec3 uBody; uniform vec3 uTrim; varying vec3 vL; float gD; float gBare;')
          .replace('#include <color_fragment>', `gBare = 0.0; ${COW}${color}${GRIME}`)
          .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(max(0.3, mix(roughnessFactor, 0.2, uWet * 0.5)), 0.95, gD);')
          .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.85, gBare) * (1.0 - gD);')
          .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= (1.0 - gD) * (1.0 - gBare);');
      };
      m.customProgramCacheKey = () => key;
      return m;
    };
    this.paintMat = weather(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.46, metalness: 0.3, clearcoat: 0.35, clearcoatRoughness: 0.3, envMapIntensity: 1.5 }), 'steel', `
vec4 vc = vec4(vColor);
float isB = step(0.9, vc.r) * step(vc.g, 0.1), isT = step(0.9, vc.g) * step(vc.r, 0.1);
vec3 base = mix(mix(vc.rgb, body, isB), uTrim, isT);
float sc = texture(uNoise3, vec3(vL.z * 0.7, vL.y * 6.0, vL.x)).r, chip = texture(uNoise3, vL * 7.0 + 0.3).r * 0.6 + texture(uNoise3, vL * 21.0).r * 0.4;
gBare = (smoothstep(0.70, 0.76, sc) * 0.6 + smoothstep(0.66, 0.70, chip)) * (isB + isT) * 0.8;
base = mix(base, vec3(0.34, 0.33, 0.31), gBare);
base = mix(base, vec3(0.20, 0.085, 0.035), smoothstep(0.60, 0.68, chip) * (1.0 - smoothstep(0.68, 0.72, chip)) * (isB + isT) * 0.55);
base *= 0.4 + 0.6 * vc.a;`);
    const put = (name: string, m: THREE.Material, shadow = true) => {
      const p = part('hero', name)!;
      const q = new THREE.Mesh(p.geo, m);
      q.castShadow = shadow;
      q.receiveShadow = true;
      this.body.add(q);
      return { mesh: q, src: p.mat };
    };
    const hs = part('hero', 'hull')!.mat;
    const hullMat = weather(new THREE.MeshPhysicalMaterial({ map: hs.map, roughnessMap: hs.roughnessMap, metalnessMap: hs.metalnessMap, metalness: 1, roughness: 1, clearcoat: 0.4, clearcoatRoughness: 0.25, envMapIntensity: 1.5 }), 'hull', `
vec3 base = diffuseColor.rgb * mix(vec3(1.0), body * 1.1, diffuseColor.a);`);
    const hull = put('hull', hullMat).mesh;
    const armour = put('armour', this.paintMat).mesh;
    const gs = part('hero', 'frame')!.mat;
    const gear = new THREE.MeshStandardMaterial({ map: gs.map, roughnessMap: gs.roughnessMap, metalnessMap: gs.metalnessMap, metalness: 1, roughness: 1 });
    put('frame', gear);
    const inside = part('hero', 'cabin')!;
    this.cabin.add(new THREE.Mesh(inside.geo, gear));

    this.glass = new THREE.MeshStandardMaterial({ color: '#0d1413', transparent: true, opacity: 0.34, roughness: 0.03, metalness: 0.3, envMapIntensity: 2.4, side: THREE.DoubleSide, depthWrite: false });
    const pane = put('glass', this.glass, false).mesh;
    pane.renderOrder = 5;
    for (const m of [hull, armour, pane]) this.hulls.push({ g: m.geometry, rest: (m.geometry.getAttribute('position').array as Float32Array).slice() });

    // Lamps
    const em = (c: string, i: number) => new THREE.MeshStandardMaterial({ color: '#d9d9d2', emissive: c, emissiveIntensity: i, roughness: 0.2 });
    this.head = em('#fff3d6', 1.4);
    this.amber = em('#ff9a1a', 1);
    this.rev = em('#ffffff', 0);
    this.tail = em('#ff2412', 0.7);
    this.tail.color.set('#5a0c08');
    // Moulded lenses over rows of bulbs: bright spots, a dimmer glow between them and a dark rim, instead of a flat glowing block.
    const lens = (m: THREE.MeshStandardMaterial, y: number, h: number) => {
      m.onBeforeCompile = (q) => {
        q.vertexShader = q.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLp = position;');
        q.fragmentShader = q.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLp;').replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ vec2 a = vec2(abs(vLp.x) - 0.965, vLp.y - ${y.toFixed(3)}), hf = vec2(0.065, ${(h / 2).toFixed(3)}); float k = 1.0, rim = 1.0;
 if (vLp.y < 1.0) { vec2 n = floor(hf * 2.0 / 0.034 + 0.5), c = fract((a / hf * 0.5 + 0.5) * n) - 0.5; float fl = 0.75 + 0.25 * sin(a.x * 1400.0);
  k = 0.22 * fl + 1.5 * exp(-dot(c, c) * 26.0); rim = smoothstep(0.0, 0.006, min(hf.x - abs(a.x), hf.y - abs(a.y))); }
 else { float rr = length(vec2(abs(vLp.x) - 0.72, vLp.y - 1.45)); k = 0.35 + 0.35 * sin(rr * 900.0) + 1.5 * exp(-rr * rr * 1400.0); rim = smoothstep(0.075, 0.068, rr); }
 totalEmissiveRadiance *= k * rim; diffuseColor.rgb *= (0.45 + 0.55 * min(k, 1.0)) * (0.25 + 0.75 * rim); }`);
      };
      m.customProgramCacheKey = () => `lens-${y}`;
    };
    lens(this.tail, 0.46, 0.17);
    lens(this.rev, 0.14, 0.12);
    const add = (g: THREE.BufferGeometry, mat: THREE.Material) => {
      const q = new THREE.Mesh(g, mat);
      this.body.add(q);
      return q;
    };
    const l = new Mesher();
    for (const s of [-1, 1]) l.cyl(s * 0.755, 0.27, 2.425, 0.083, 0.02, '#fff', [Math.PI / 2 - 0.12, 0, 0], 0.083, 24);
    for (let i = 0; i < 10; i++) l.box(-0.54 + i * 0.12, 1.44, 0.513, 0.1, 0.075, 0.012, '#fff');
    add(l.build(), this.head);
    const r = new Mesher();
    for (const s of [-1, 1]) r.box(s * 0.965, 0.14, -2.475, 0.13, 0.12, 0.03, '#fff').cyl(s * 0.72, 1.45, -2.16, 0.075, 0.05, '#fff', [Math.PI / 2, 0, 0], 0.075, 20);
    add(r.build(), this.rev);
    const tl = new Mesher();
    for (const s of [-1, 1]) tl.box(s * 0.965, 0.46, -2.462, 0.13, 0.17, 0.03, '#fff');
    add(tl.build(), this.tail);
    const bz = new Mesher();
    for (const s of [-1, 1]) for (const [y, h] of [[0.46, 0.17], [0.14, 0.12]]) {
      for (const e of [-1, 1]) bz.box(s * 0.965 + e * 0.073, y, -2.47, 0.016, h + 0.032, 0.05, '#fff').box(s * 0.965, y + e * (h / 2 + 0.008), -2.47, 0.13, 0.016, 0.05, '#fff');
    }
    add(bz.build(), new THREE.MeshStandardMaterial({ color: '#141514', roughness: 0.55 }));
    const am = new Mesher();
    for (const s of [-1, 1]) am.cyl(s * 0.72, 1.48, -0.16, 0.055, 0.12, '#fff', [0, 0, 0], 0.045, 18);
    add(am.build(), this.amber);

    this.buildWheels(gear);
    this.buildArmour();
    this.buildInterior();
    this.buildDecals();

    // Cow-catching mattress, only fitted for the cattle job.
    const pad = new Mesher(1);
    for (let i = 0; i < 3; i++) pad.box(0, 1.68 + i * 0.13, -0.85, 2.0 - i * 0.08, 0.12, 2.7 - i * 0.1, i % 2 ? '#8fb0c4' : '#d8d2c2');
    this.pad = new THREE.Mesh(pad.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    this.pad.castShadow = true;
    this.pad.visible = false;
    this.body.add(this.pad);
    const probe = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 });
    for (let i = 0; i < 9; i++) {
      const q = new THREE.Mesh(drum(), probe);
      q.scale.setScalar(0.4);
      q.position.set(((i % 3) - 1) * 0.68, 1.62, -2.05 + Math.floor(i / 3) * 0.72);
      q.rotation.y = i * 1.3;
      q.castShadow = true;
      q.visible = false;
      this.rack.push(q);
      this.body.add(q);
    }

    this.screen.width = this.screen.height = 256;
    this.screenTex = new THREE.CanvasTexture(this.screen);
    this.screenTex.colorSpace = THREE.SRGBColorSpace;
    const lap = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.24), new THREE.MeshBasicMaterial({ map: this.screenTex }));
    lap.position.set(0.0, 0.72, 0.72);
    lap.rotation.set(-0.28, Math.PI, 0, 'YXZ');
    this.cabin.add(lap);

    this.weed = new Person('weed');
    this.driver = new Person('driver');
    for (const [p, x] of [[this.weed, -0.46], [this.driver, 0.46]] as const) {
      p.root.position.set(x, 0.29, 0.2);
      p.root.scale.setScalar(0.9);
      this.cabin.add(p.root);
    }

    for (const s of [-1, 1]) {
      const sl = new THREE.SpotLight('#ffeac4', 0, 95, 0.46, 0.7, 1.35);
      sl.position.set(s * 0.755, 0.3, 2.9);
      sl.target.position.set(s * 1.2, -1.2, 20);
      this.body.add(sl, sl.target);
      this.lamps.push(sl);
    }
    this.backLamp = new THREE.SpotLight('#f4f7ff', 0, 70, 1.02, 0.85, 1.15);
    this.backLamp.position.set(0, 1.4, -2.3);
    this.backLamp.target.position.set(0, -1.2, -9);
    this.body.add(this.backLamp, this.backLamp.target);
  }

  private buildWheels(mat: THREE.Material) {
    const g = part('hero', 'wheel')!.geo;
    for (const [x] of TRUCK.WHEELS) {
      const w = new THREE.Group();
      const side = new THREE.Group();
      side.rotation.y = x < 0 ? Math.PI : 0;
      const q = new THREE.Mesh(g, mat);
      q.castShadow = q.receiveShadow = true;
      q.userData.sign = x < 0 ? -1 : 1;
      side.add(q);
      w.add(side);
      w.userData.tyre = q;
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
      k.geometry.setAttribute('color', rgba(k.geometry.getAttribute('color')));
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
    // Things that were never standard: laptop arm, CB, dash cam, coffee, and a bottle-green tree.
    const m = new Mesher();
    m.box(0, 0.735, 0.79, 0.37, 0.018, 0.25, '#1b1d1d', [0.12, 0, 0]).tube([[0, 0.25, 0.55], [0, 0.5, 0.66], [0, 0.72, 0.8]], 0.014, '#2b2e2e');
    m.box(-0.36, 0.76, 0.98, 0.2, 0.07, 0.14, '#111312').box(0.2, 0.75, 1.0, 0.12, 0.05, 0.1, '#111312').cyl(-0.09, 0.43, 0.2, 0.036, 0.11, '#e9e2d0', [0, 0, 0], 0.043, 20);
    this.cabin.add(new THREE.Mesh(m.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 })));
    const f = new Mesher().cyl(0, -0.06, 0, 0.002, 0.12, '#ddd').cyl(0, -0.16, 0, 0.055, 0.1, '#2f7a4a', [0, 0, 0], 0.002, 4).cyl(0, -0.21, 0, 0.065, 0.1, '#2f7a4a', [0, 0, 0], 0.01, 4);
    this.freshener.add(new THREE.Mesh(f.build(), new THREE.MeshStandardMaterial({ vertexColors: true })));
    this.freshener.position.set(0, 1.12, 0.68);
    this.freshener.scale.setScalar(0.8);
    this.cabin.add(this.freshener);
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
      put(name, 1.72, 0.2, [s * 1.118, 0.16, -0.045], [0, (s * Math.PI) / 2, 0]);
    }
    put(spons, 0.41, 0.15, [-0.42, 1.51, -1.9], [0, Math.PI, 0]);
    put(decal(['BACKUP'], '#15324f', 256, 96, '#efece0'), 0.46, 0.17, [-0.1, 0.035, -2.572], [0, Math.PI, 0]);
    put(decal(['IF YOU CAN READ THIS', 'KEEP GOING'], '#f3efe2', 512, 128), 0.95, 0.24, [-0.22, 0.29, -2.548], [0, Math.PI, 0]);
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
    const R = 0.55 + amount * 0.5;
    for (const { g, rest } of this.hulls) {
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      const a = pos.array as Float32Array;
      for (let i = 0; i < a.length; i += 3) {
        // Depth follows the undamaged shape, so neighbouring sheets crumple together.
        const dx = rest[i] - c.x, dy = (rest[i + 1] - 0.15) * 0.7, dz = rest[i + 2] - c.z;
        const d = Math.hypot(dx, dy, dz);
        if (d > R || Math.hypot(a[i] - rest[i], a[i + 2] - rest[i + 2]) > 0.4) continue;
        const k = (1 - d / R) ** 2 * amount * 0.26;
        const w = 0.028 * amount * (1 - d / R);
        const cx = Math.sin(rest[i + 1] * 17 + rest[i + 2] * 11) * w, cz = Math.sin(rest[i + 1] * 13 + rest[i] * 15) * w;
        a[i] += n.x * k + cx;
        a[i + 1] -= k * 0.2;
        a[i + 2] += n.z * k + cz;
      }
      pos.needsUpdate = true;
    }
  }

  /** Shows this many probes on the roof. */
  load(n: number) {
    this.rack.forEach((q, i) => (q.visible = i >= this.rack.length - n));
  }

  repair() {
    for (const { g, rest } of this.hulls) {
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      (pos.array as Float32Array).set(rest);
      pos.needsUpdate = true;
    }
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
      const tyre = g.userData.tyre as THREE.Mesh;
      tyre.rotation.x = w.spin * tyre.userData.sign;
    });
    const a = t.anchored;
    this.skirts.forEach((s) => (s.position.y = -0.28 - a * 0.36));
    this.spikes.forEach((s) => (s.position.y = -0.08 - a * 0.85));
    this.mast.rotation.y += dt * (3 + Math.min(40, Math.hypot(U.uWind.value.x, U.uWind.value.y) + t.speed));
    this.dish.rotation.y = time * 1.6;
    const bl = Math.sin(time * 9) > 0 ? 1 : 0.05;
    this.amber.emissiveIntensity = bl * (1.2 + night * 2.5);
    this.rev.emissiveIntensity = reversing ? 1.6 + night * 1.6 : 0.05;
    this.tail.emissiveIntensity = braking ? 3 : 0.5 + night * 0.6;
    this.head.emissiveIntensity = 1 + night * 3;
    for (const l of this.lamps) l.intensity = 1.6 + night * 196;
    this.backLamp.intensity = reversing ? 6 + night * 150 : night * 14;
    if (t.speed > 3) {
      const mud = t.wheels.some((w) => w.contact && w.surface !== 'road') ? 0.012 : U.uWet.value * -0.001;
      this.uDirt.value = clamp(this.uDirt.value + mud * dt * 3, 0.1, 0.62);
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
