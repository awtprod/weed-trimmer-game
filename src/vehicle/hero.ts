import { Echo, scaleBar } from '../storm/state';
import * as THREE from 'three';
import { clamp, damp, hypot, Rng } from '../core/math';
import { Person } from '../chars/person';
import { part } from '../core/assets';
import { U } from '../storm/shared';
import { drum } from '../game/probe';
import { blinks, crisp, neverThin } from '../render/fine';
import { limber, Limbs } from '../render/limbs';
import { through } from '../render/steady';
import { CAB } from './cab';
import { Mesher } from './mesher';
import { Truck, TRUCK } from './physics';
import { Wreck, type Mark } from './wreck';

export interface Paint { id: string; name: string; body: string; trim: string; price: number }
export const PAINTS: Paint[] = [
  { id: 'gunmetal', name: 'Primer grey', body: '#6d7672', trim: '#e2a61c', price: 0 },
  { id: 'hiviz', name: 'Road crew yellow', body: '#d9a514', trim: '#1c1e1d', price: 4000 },
  { id: 'barn', name: 'Barn red', body: '#8e2a20', trim: '#efe6cf', price: 4000 },
  { id: 'sky', name: 'Sick-sky green', body: '#5d8a78', trim: '#f0ead2', price: 6000 },
  { id: 'cow', name: 'Holstein', body: '#e9e6dd', trim: '#1b1a19', price: 9000 },
];

/** Takes the piece of a mesh that hangs together with whatever is nearest to `at` out of it, and gives back both. */
function takeOut(g: THREE.BufferGeometry, at: THREE.Vector3): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const p = g.getAttribute('position'), ix = g.index!.array, first = new Map<string, number>(), up = new Int32Array(p.count);
  // Corners in the same spot are one: the file keeps them apart wherever the shading has an edge.
  let near = 0, best = 1e9;
  for (let i = 0; i < p.count; i++) {
    const key = `${Math.round(p.getX(i) * 2000)} ${Math.round(p.getY(i) * 2000)} ${Math.round(p.getZ(i) * 2000)}`, d = hypot(p.getX(i) - at.x, p.getY(i) - at.y, p.getZ(i) - at.z);
    up[i] = first.get(key) ?? i;
    if (up[i] === i) first.set(key, i);
    if (d < best) [best, near] = [d, i];
  }
  const top = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < ix.length; i += 3) for (const j of [1, 2]) up[top(ix[i + j])] = top(ix[i]);
  const it: number[] = [], rest: number[] = [], own = top(near);
  for (let i = 0; i < ix.length; i += 3) (top(ix[i]) === own ? it : rest).push(ix[i], ix[i + 1], ix[i + 2]);
  const cut = (list: number[]) => { const q = new THREE.BufferGeometry(); for (const [k, a] of Object.entries(g.attributes)) q.setAttribute(k, a); q.setIndex(list); return q; };
  return [cut(it), cut(rest)];
}

/** Shades a piece smoothly over every edge that turns by less than `most` radians, whatever its file says. */
function soften(g: THREE.BufferGeometry, most: number) {
  const q = g.toNonIndexed(), p = q.getAttribute('position'), out = new Float32Array(p.count * 3), sides: THREE.Vector3[] = [], at = new Map<string, number[]>(), least = Math.cos(most);
  const key = (i: number) => `${Math.round(p.getX(i) * 2000)} ${Math.round(p.getY(i) * 2000)} ${Math.round(p.getZ(i) * 2000)}`, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    sides.push(b.fromBufferAttribute(p, i + 1).sub(a).cross(c.fromBufferAttribute(p, i + 2).sub(a)).clone());
    for (let j = 0; j < 3; j++) { const k = key(i + j), l = at.get(k); if (l) l.push(i / 3); else at.set(k, [i / 3]); }
  }
  for (let i = 0; i < p.count; i++) {
    const own = sides[Math.floor(i / 3)], l = own.length();
    a.set(0, 0, 0);
    for (const k of at.get(key(i))!) if (sides[k].dot(own) >= least * l * sides[k].length()) a.add(sides[k]);
    a.normalize().toArray(out, i * 3);
  }
  return q.setAttribute('normal', new THREE.BufferAttribute(out, 3));
}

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
const COW = 'float cow = 0.0; if (uCow > 0.0) cow = smoothstep(0.50, 0.53, texture(uNoise3, vL * vec3(0.21, 0.3, 0.17) + 0.4).r) * uCow; vec3 body = mix(uBody, vec3(0.02), cow);';

/** Crash marks: paint scraped down to steel in streaks, soot in the creases. vHurt is how badly this spot was hit. */
const HURT = `
if (vHurt > 0.01) {
  float s1 = texture(uNoise3, vec3((vL.x + vL.z) * 0.8, vL.y * 7.0, vL.z * 0.8)).r, s2 = texture(uNoise3, vL * 5.0).r, s3 = texture(uNoise3, vL * 1.9 + 0.2).r;
  float raw = smoothstep(0.66 - 0.22 * vHurt, 0.74 - 0.16 * vHurt, s1 * 0.6 + s3 * 0.4) * smoothstep(0.04, 0.3, vHurt) * 0.7;
  base = mix(base, vec3(0.23, 0.225, 0.215), raw); gBare = max(gBare, raw);
  base *= 1.0 - 0.6 * vHurt * smoothstep(0.58, 0.36, s3 * 0.75 + s2 * 0.25);
}`;
/** Crumpled sheet, finer than the mesh can fold. */
const CRUMPLE = `#include <normal_fragment_maps>
if (vHurt > 0.01) {
  vec3 e = vec3(0.012, 0.0, 0.0); vec3 q = vL * 1.15; float a = texture(uNoise3, q).r, b = texture(uNoise3, q * 2.7 + 0.4).r;
  vec3 g = vec3(texture(uNoise3, q + e.xyy).r, texture(uNoise3, q + e.yxy).r, texture(uNoise3, q + e.yyx).r) - a;
  vec3 k = vec3(texture(uNoise3, q * 2.7 + 0.4 + e.xyy).r, texture(uNoise3, q * 2.7 + 0.4 + e.yxy).r, texture(uNoise3, q * 2.7 + 0.4 + e.yyx).r) - b;
  normal = normalize(normal - normalMatrix * (g * 6.0 + k * 1.6) * vHurt * faceDirection);
}
// Hail leaves the upper sides full of little bowls.
if (uPits > 0.01) {
  vec3 upV = normalMatrix * vec3(0.0, 1.0, 0.0); float up = smoothstep(0.35, 0.75, dot(normal, normalize(upV)));
  for (int l = 0; l < 2; l++) { vec2 g = vL.xz * (l == 0 ? 7.0 : 12.0) + float(l) * 3.7, id = floor(g); vec3 r = fract(sin(vec3(dot(id, vec2(127.1, 311.7)), dot(id, vec2(269.5, 183.3)), dot(id, vec2(419.2, 371.9)))) * 43758.5453);
    if (r.x < uPits * 0.75) { vec2 c = (fract(g) - 0.5 - (r.yz - 0.5) * 0.45) / (0.17 + 0.2 * r.y); float d = length(c); if (d < 1.0) normal = normalize(normal - normalMatrix * vec3(c.x, 0.0, c.y) * (1.0 - d * d) * 0.95 * up); } }
}`;

/** Daylight that comes in through the windows: seats, dash and wheel are dark, but nobody sits in a black hole. */
const indoors = <T extends THREE.Material>(m: T): T => {
  m.onBeforeCompile = (s) => {
    s.uniforms.uNoise3 = U.uNoise3;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vIn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvIn = position;');
    s.uniforms.uHorizon = U.uHorizon;
    s.uniforms.uCloudLight = U.uCloudLight;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nprecision highp sampler3D; uniform sampler3D uNoise3; uniform vec3 uHorizon; uniform vec3 uCloudLight; varying vec3 vIn; float grain;')
      // Moulded plastic has a leathery grain. It is shiny where hands and sleeves rub it, and dust settles on whatever faces up and in every seam. The maps know where the seams are.
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
{ vec2 a = texture(uNoise3, vIn * vec3(43.0, 47.0, 41.0)).rg; float b = texture(uNoise3, vIn * 1.9 + 0.3).r, seam = 1.0 - smoothstep(0.15, 0.75, texelRoughness.r), up = smoothstep(0.35, 0.9, (vec4(normalize(vNormal), 0.0) * viewMatrix).y); grain = a.r;
  float dust = clamp((0.30 * up + 0.30 * seam) * smoothstep(0.25, 0.75, b * 0.8 + a.g * 0.2), 0.0, 1.0), rub = smoothstep(0.52, 0.66, b) * (1.0 - seam);
  diffuseColor.rgb = diffuseColor.rgb * (0.80 + 0.40 * a.r) + vec3(0.046, 0.040, 0.031) * dust; roughnessFactor = clamp(roughnessFactor * (0.86 + 0.3 * a.r) - 0.10 * rub + 0.25 * dust, 0.12, 1.0); }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), r1 = cross(py, normal), r2 = cross(normal, px); float det = dot(px, r1); normal = normalize(abs(det) * normal - sign(det) * (clamp(dFdx(grain), -0.3, 0.3) * r1 + clamp(dFdy(grain), -0.3, 0.3) * r2) * 0.0009); }`)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n{ vec3 v = normalize(vViewPosition); reflectedLight.indirectDiffuse += (diffuseColor.rgb * 0.8 + 0.012) * (uHorizon * 0.32 + uCloudLight * 0.55) * (0.45 + 0.75 * max(0.0, normal.y) + 0.25 * max(0.0, dot(normal, v))); }');
  };
  m.customProgramCacheKey = () => 'indoors';
  return m;
};

const _a = new THREE.Vector3();
const _t = new THREE.Quaternion();
/** The antennas: how far from the middle, how high up their middle is, how thick and how long. */
const WHIPS = [[-0.62, 2.0, 0.008, 1.4], [-0.4, 1.8, 0.006, 1.0]] as const;

/** What the lamps over the dials stand for, the worst last. */
const LAMPS: [red: boolean, draw: (g: CanvasRenderingContext2D) => void][] = [
  // Engine
  [false, (g) => { g.beginPath(); for (const [x, y] of [[-20, -4], [-13, -4], [-13, -12], [-4, -12], [-4, -18], [-10, -18], [8, -18], [2, -18], [2, -12], [10, -12], [15, -6], [21, -6], [21, 12], [15, 12], [9, 16], [-8, 16], [-13, 9], [-20, 9]]) g.lineTo(x, y); g.closePath(); g.stroke(); }],
  // Tyres
  [false, (g) => { g.beginPath(); g.arc(0, -2, 17, 2.2, Math.PI * 2 + 0.94); g.stroke(); g.fillText('!', 0, -2); g.fillRect(-13, 15, 26, 4); }],
  // Skidding
  [false, (g) => { g.beginPath(); g.arc(0, 0, 14, 0, 7); g.stroke(); for (const s of [-1, 1]) { g.beginPath(); g.arc(0, 0, 21, s > 0 ? -0.7 : Math.PI - 0.7, s > 0 ? 0.7 : Math.PI + 0.7); g.stroke(); } g.font = 'bold 13px sans-serif'; g.fillText('ABS', 0, 1); }],
  // Battery
  [true, (g) => { g.strokeRect(-19, -9, 38, 24); g.fillRect(-14, -16, 8, 6); g.fillRect(6, -16, 8, 6); g.fillRect(-14, 1, 9, 3); g.fillRect(5, 1, 9, 3); g.fillRect(8, -2, 3, 9); }],
  // Oil
  [true, (g) => { g.beginPath(); for (const [x, y] of [[-14, -4], [8, -4], [22, -12], [12, 12], [-14, 12]]) g.lineTo(x, y); g.closePath(); g.stroke(); g.fillRect(-7, -14, 12, 4); g.fillRect(-3, -12, 4, 8); g.beginPath(); g.arc(23, 2, 3, 0, 7); g.fill(); }],
  // Heat
  [true, (g) => { g.beginPath(); g.arc(0, 7, 7, 0, 7); g.fill(); g.fillRect(-3, -18, 6, 22); for (const y of [-16, -9, -2]) g.fillRect(4, y, 9, 3); g.fillRect(-20, 17, 40, 3); }],
  // Brakes
  [true, (g) => { g.beginPath(); g.arc(0, 0, 14, 0, 7); g.stroke(); g.fillText('!', 0, 1); for (const s of [-1, 1]) { g.beginPath(); g.arc(0, 0, 21, s > 0 ? -0.7 : Math.PI - 0.7, s > 0 ? 0.7 : Math.PI + 0.7); g.stroke(); } }],
  // Everything else
  [true, (g) => { g.beginPath(); for (const [x, y] of [[0, -18], [21, 16], [-21, 16]]) g.lineTo(x, y); g.closePath(); g.stroke(); g.fillText('!', 0, 5); }],
];
/** The Denominator: a real-proportioned off-roader wearing welded armour. Impacts dent the steel and the body under it. */
export class Hero {
  readonly root = new THREE.Group();
  readonly body = new THREE.Group();
  readonly weed: Person;
  readonly driver: Person;
  /** Live radar for the dash laptop. */
  readonly screen = document.createElement('canvas');
  readonly screenTex: THREE.CanvasTexture;
  /** Bends, scrapes and sheds the bodywork. */
  readonly wreck: Wreck;
  private eyes: Mark[] = [];
  private rears: Mark[] = [];
  private hubs: Mark[] = [];
  private bolts: { o: THREE.Object3D; rest: THREE.Vector3; m: Mark }[] = [];
  private wheels: THREE.Group[] = [];
  private skirts: THREE.Mesh[] = [];
  private spikes: THREE.Mesh[] = [];
  /** The two antennas, as long as the wind leaves them on, and whether somebody has left the left blinker on. */
  private whips: THREE.Mesh[] = [];
  signal = false;
  private turn: THREE.MeshStandardMaterial;
  private signalled: { value: number };
  /** Warning lamps over the dials: how many are lit, and the picture of them. */
  private warned = -1;
  private readonly lights = document.createElement('canvas');
  private lightsTex: THREE.CanvasTexture;
  private mast = new THREE.Group();
  /** What stands up from the rack at the back: the wind meter and two antennas. */
  private tall = new THREE.Group();
  private dish = new THREE.Group();
  private amber: THREE.MeshStandardMaterial;
  /** 1 in the picture in which the amber lamps go on or off. */
  private blink: { value: number };
  private lit = 0;
  /** Reversing, tail and head lamps. How bright they are is what the wet road shows of them. */
  readonly rev: THREE.MeshStandardMaterial;
  readonly tail: THREE.MeshStandardMaterial;
  readonly head: THREE.MeshStandardMaterial;
  private lamps: THREE.SpotLight[] = [];
  private backLamp: THREE.SpotLight;
  /** What turns or swings on the truck, with the middle and half the size of the box it fills. */
  readonly loose: [THREE.Object3D, THREE.Vector3, THREE.Vector3][] = [];
  private freshener = new THREE.Group();
  readonly pad: THREE.Mesh;
  /** Probes on the roof, back row first. */
  private rack: THREE.Mesh[] = [];
  readonly cabin = new THREE.Group();
  private readonly helm = new THREE.Group();
  private readonly turning = new Limbs([this.helm]);
  /** The lid of the laptop, from its hinge up. */
  private readonly lid = new THREE.Group();
  /** Armour steel. Vertex red is body paint, green is trim, the rest is literal; alpha is baked occlusion. */
  readonly paintMat: THREE.MeshStandardMaterial;
  private uDirt = { value: 0.25 };
  private uPits = { value: 0 };
  /** Hail dents in the upper sides, 0..1. */
  get pits() { return this.uPits.value; }
  set pits(v: number) { this.uPits.value = v; }
  private uBody = { value: new THREE.Color('#6d7672') };
  private uTrim = { value: new THREE.Color('#e2a61c') };
  private uCow = { value: 0 };
  private swing = new THREE.Vector2();
  private swingV = new THREE.Vector2();
  readonly glass: THREE.MeshStandardMaterial;

  constructor(private truck: Truck, scene: THREE.Scene, low = false) {
    scene.add(this.root);
    this.root.add(this.body);
    this.wreck = new Wreck(this.body, scene);
    const uni = { uPits: this.uPits, uDirt: this.uDirt, uBody: this.uBody, uTrim: this.uTrim, uCow: this.uCow, uNoise3: U.uNoise3, uWet: U.uWet };
    const weather = <T extends THREE.MeshStandardMaterial>(m: T, key: string, color: string): T => {
      m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, uni);
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL; attribute float aHurt; varying float vHurt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = position; vHurt = aHurt;');
        let frag = s.fragmentShader
          .replace('#include <common>', '#include <common>\nprecision highp sampler3D; uniform sampler3D uNoise3; uniform float uPits; uniform float uDirt; uniform float uWet; uniform float uCow; uniform vec3 uBody; uniform vec3 uTrim; uniform mat3 normalMatrix; varying vec3 vL; varying float vHurt; float gD; float gBare; float gOpen = 1.0;')
          .replace('#include <color_fragment>', `gBare = 0.0; ${COW}${color}${HURT}${GRIME}`)
          .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
#ifdef USE_ROUGHNESSMAP
// The maps came with how deep in a corner each spot is. Mud stays in the seams, and nothing shines down there.
{ gOpen = texelRoughness.r; float in1 = (1.0 - smoothstep(0.25, 0.85, gOpen)) * smoothstep(0.30, 0.55, n2 * 0.6 + n1 * 0.4) * (0.35 + 0.65 * uDirt); gD = max(gD, in1 * 0.8); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.105, 0.068) * (0.55 + n2 * 0.5 + n3 * 0.5), in1 * 0.75); }
#endif
` + 'roughnessFactor = mix(max(0.3, mix(roughnessFactor, 0.2, uWet * 0.5)), 0.95, gD);')
          .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.85, gBare) * (1.0 - gD);');
        if (!low) {
          frag = frag
            .replace('#include <normal_fragment_maps>', CRUMPLE)
            .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= (1.0 - gD) * (1.0 - gBare) * gOpen; material.specularColor *= 0.25 + 0.75 * gOpen;');
        }
        s.fragmentShader = frag;
      };
      m.customProgramCacheKey = () => (low ? `${key}-low` : key);
      return m;
    };
    this.paintMat = weather(
      low
        ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.46, metalness: 0.3, envMapIntensity: 1.5 })
        : new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.46, metalness: 0.3, clearcoat: 0.35, clearcoatRoughness: 0.3, envMapIntensity: 1.5 }),
      'steel',
      `
vec4 vc = vec4(vColor);
float isB = step(0.9, vc.r) * step(vc.g, 0.1), isT = step(0.9, vc.g) * step(vc.r, 0.1);
vec3 base = mix(mix(vc.rgb, body, isB), uTrim, isT);
float sc = texture(uNoise3, vec3(vL.z * 0.7, vL.y * 6.0, vL.x)).r, chip = texture(uNoise3, vL * 7.0 + 0.3).r * 0.6 + texture(uNoise3, vL * 21.0).r * 0.4;
gBare = (smoothstep(0.70, 0.76, sc) * 0.6 + smoothstep(0.66, 0.70, chip)) * (isB + isT) * 0.8;
base = mix(base, vec3(0.34, 0.33, 0.31), gBare);
base = mix(base, vec3(0.20, 0.085, 0.035), smoothstep(0.60, 0.68, chip) * (1.0 - smoothstep(0.68, 0.72, chip)) * (isB + isT) * 0.55);
base *= 0.4 + 0.6 * vc.a;`,
    );
    const put = (p: NonNullable<ReturnType<typeof part>>, m: THREE.Material, shadow = false) => {
      const q = new THREE.Mesh(p.geo, m);
      q.castShadow = shadow;
      q.receiveShadow = true;
      this.body.add(q);
      return q;
    };
    const hullPart = part('hero', 'hull')!;
    const hs = hullPart.mat;
    const hullMat = crisp(weather(
      low
        ? new THREE.MeshStandardMaterial({ map: hs.map, roughnessMap: hs.roughnessMap, metalnessMap: hs.metalnessMap, metalness: 1, roughness: 1, envMapIntensity: 1.5 })
        : new THREE.MeshPhysicalMaterial({ map: hs.map, roughnessMap: hs.roughnessMap, metalnessMap: hs.metalnessMap, metalness: 1, roughness: 1, clearcoat: 0.4, clearcoatRoughness: 0.25, envMapIntensity: 1.5 }),
      'hull',
      `
vec3 base = diffuseColor.rgb * mix(vec3(1.0), body * 1.1, diffuseColor.a);`,
    ));
    const hull = put(hullPart, hullMat);
    const armour = put(part('hero', 'armour')!, this.paintMat);
    const framePart = part('hero', 'frame')!;
    const gs = framePart.mat;
    const gear = new THREE.MeshStandardMaterial({ map: gs.map, roughnessMap: gs.roughnessMap, metalnessMap: gs.metalnessMap, metalness: 1, roughness: 1 });
    const chassis = put(framePart, gear);
    // The steering wheel comes in one mesh with the seats and the dash, and it has to turn.
    const w0 = CAB.helm, [helm, inside] = takeOut(part('hero', 'cabin')!.geo, _a.copy(w0.made).setX(w0.made.x + w0.r)), rim = new THREE.Mesh(soften(helm, 0.75), limber(indoors(gear.clone()), this.turning, 0));
    rim.position.copy(w0.made).negate();
    this.helm.position.copy(w0.at);
    this.helm.add(rim);
    const cushion = inside.getAttribute('position').clone(), from = 0.29, k0 = (CAB.seat.front - from) / (CAB.seat.made - from);
    for (let i = 0; i < cushion.count; i++) {
      const x = Math.abs(cushion.getX(i)), z = cushion.getZ(i);
      if (x > 0.2 && x < 0.885 && cushion.getY(i) < 0.26 && z > from && z < 0.6) cushion.setZ(i, from + (z - from) * k0);
    }
    inside.setAttribute('position', cushion);
    this.cabin.add(new THREE.Mesh(inside, indoors(gear.clone())), this.helm);
    // Low-poly shadow proxy replaces ~88k high-poly hull/armour/frame/wheel triangles in every shadow pass.
    const shProxy = new THREE.Mesh(
      new Mesher().box(0, 0.22, -0.02, 2.15, 1.05, 4.9, '#fff').box(0, 1.08, -0.78, 1.85, 0.72, 2.75, '#fff').build(),
      new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
    );
    shProxy.castShadow = true;
    shProxy.receiveShadow = false;
    this.body.add(shProxy);

    this.glass = through(new THREE.MeshStandardMaterial({ color: '#0d1413', opacity: 0.34, roughness: 0.03, metalness: 0.3, envMapIntensity: 2.4, side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false }));
    const pane = put(part('hero', 'glass')!, this.glass, false);
    pane.renderOrder = 5;
    // Cracks spread as a net; the worst hit pieces of it are gone and you can see in.
    this.glass.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL; attribute float aHurt; varying float vHurt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = position; vHurt = aHurt;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vL; varying float vHurt; vec2 gh(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }')
        .replace('#include <color_fragment>', `if (vHurt > 0.06) {
  vec2 p = vec2(vL.x + vL.z * 1.03, vL.y + vL.z * 0.21) * 11.0, i = floor(p), f = fract(p), id = i; float a = 9.0, b = 9.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) { vec2 o = vec2(x, y); float d = length(o + gh(i + o) - f); if (d < a) { b = a; a = d; id = i + o; } else b = min(b, d); }
  float h = gh(id + 7.0).x; if (h < (vHurt - 0.3) * 1.7) discard;
  float line = smoothstep(0.09, 0.0, b - a) * step(gh(id + 3.0).y, vHurt * 3.0);
  diffuseColor = mix(diffuseColor, vec4(0.72, 0.78, 0.76, 0.85), line); diffuseColor.a = max(diffuseColor.a, 0.55 * smoothstep(0.1, 0.5, vHurt) * h);
}`);
    };

    // Lamps
    const em = (c: string, i: number) => new THREE.MeshStandardMaterial({ color: '#d9d9d2', emissive: c, emissiveIntensity: i, roughness: 0.2 });
    this.head = em('#fff3d6', 1.4);
    this.amber = em('#ff9a1a', 1);
    // The glass is amber too, so it does not look like a white lamp between flashes. Lit, the bulb shows through the middle of it and the rim stays deep orange.
    this.amber.color.set('#8f4c10');
    this.amber.onBeforeCompile = (q) => {
      q.fragmentShader = q.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ float k = pow(abs(dot(normal, normalize(vViewPosition))), 5.0); totalEmissiveRadiance *= mix(vec3(0.75, 0.55, 0.5), vec3(1.7, 2.4, 5.0), k); }`);
    };
    this.amber.customProgramCacheKey = () => 'beacon';
    this.blink = blinks(this.amber);
    this.rev = em('#ffffff', 0);
    this.tail = em('#ff2412', 0.7);
    this.tail.color.set('#5a0c08');
    // Moulded lenses over rows of bulbs: bright spots, a dimmer glow between them and a dark rim, instead of a flat glowing block.
    const lens = (m: THREE.MeshStandardMaterial, y: number, h: number, left = false) => {
      m.onBeforeCompile = (q) => {
        q.vertexShader = q.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLp; attribute float aHurt; varying float vHurt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLp = position; vHurt = aHurt;');
        q.fragmentShader = q.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLp; varying float vHurt;').replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{ vec2 a = vec2(abs(vLp.x) - 0.965, vLp.y - ${y.toFixed(3)}), hf = vec2(0.065, ${(h / 2).toFixed(3)}); float k = 1.0, rim = 1.0;
 if (vLp.y < 1.0) { vec2 n = floor(hf * 2.0 / 0.034 + 0.5), c = fract((a / hf * 0.5 + 0.5) * n) - 0.5; float fl = 0.75 + 0.25 * sin(a.x * 1400.0);
  k = 0.22 * fl + 1.5 * exp(-dot(c, c) * 26.0); rim = smoothstep(0.0, 0.006, min(hf.x - abs(a.x), hf.y - abs(a.y))); }
 else { float rr = length(vec2(abs(vLp.x) - 0.72, vLp.y - 1.45)); k = 0.35 + 0.35 * sin(rr * 900.0) + 1.5 * exp(-rr * rr * 1400.0); rim = smoothstep(0.075, 0.068, rr); }
 ${left ? 'if (vLp.z > 0.0) k = rim = 1.0; k *= step(0.0, vLp.x);' : ''}
 totalEmissiveRadiance *= k * rim * step(vHurt, 0.4); diffuseColor.rgb *= (0.45 + 0.55 * min(k, 1.0)) * (0.25 + 0.75 * rim); }`);
      };
      m.customProgramCacheKey = () => `lens-${y}-${left}`;
    };
    lens(this.tail, 0.46, 0.17);
    lens(this.rev, 0.14, 0.12);
    this.turn = em('#ff9a1a', 0);
    this.turn.color.set('#8f4c10');
    lens(this.turn, 0.3, 0.09, true);
    this.signalled = blinks(this.turn);
    this.head.onBeforeCompile = (q) => {
      q.vertexShader = q.vertexShader.replace('#include <common>', '#include <common>\nattribute float aHurt; varying float vHurt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvHurt = aHurt;');
      q.fragmentShader = q.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vHurt;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\nif (vHurt > 0.4) { totalEmissiveRadiance *= 0.0; diffuseColor.rgb *= 0.12; }');
    };
    const lamps: THREE.Mesh[] = [];
    const add = (g: THREE.BufferGeometry, mat: THREE.Material) => {
      const q = new THREE.Mesh(g, mat);
      this.body.add(q);
      lamps.push(q);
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
    const ts = new Mesher();
    for (const s of [-1, 1]) ts.box(s * 0.965, 0.3, -2.462, 0.13, 0.09, 0.03, '#fff').box(s * 0.955, 0.338, 2.328, 0.055, 0.08, 0.03, '#fff', [0, s * 0.34, 0]);
    add(ts.build(), this.turn);
    const bz = new Mesher();
    for (const s of [-1, 1]) for (const [y, h] of [[0.46, 0.17], [0.3, 0.09], [0.14, 0.12]]) {
      for (const e of [-1, 1]) bz.box(s * 0.965 + e * 0.073, y, -2.47, 0.016, h + 0.032, 0.05, '#fff').box(s * 0.965, y + e * (h / 2 + 0.008), -2.47, 0.13, 0.016, 0.05, '#fff');
    }
    add(bz.build(), new THREE.MeshStandardMaterial({ color: '#141514', roughness: 0.55 }));
    const am = new Mesher();
    for (const s of [-1, 1]) am.cyl(s * 0.72, 1.495, -0.16, 0.06, 0.15, '#fff', [0, 0, 0], 0.054, 20).ball(s * 0.72, 1.57, -0.16, 0.054, 0.028, 0.054, '#fff', 20);
    add(am.build(), this.amber);

    const w = this.wreck;
    w.add(hull, { fine: 0.27 });
    w.add(armour, { fine: 0.3, tears: true });
    w.add(chassis);
    w.add(pane, { fine: 0.18 });
    for (const m of lamps) w.add(m, { plain: true });
    for (const s of [-1, 1]) {
      this.eyes.push(w.track(null, new THREE.Vector3(s * 0.755, 0.27, 2.42)));
      this.rears.push(w.track(null, new THREE.Vector3(s * 0.965, 0.3, -2.47)));
    }
    this.buildWheels(gear);
    this.buildArmour();
    this.buildInterior();
    this.buildDecals();

    // Cow-catching mattress, only fitted for the cattle job.
    const pad = new Mesher(1);
    for (let i = 0; i < 3; i++) pad.box(0, 1.68 + i * 0.13, -0.85, 2.0 - i * 0.08, 0.12, 2.7 - i * 0.1, i % 2 ? '#8fb0c4' : '#d8d2c2');
    const tick = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
    // Quilted in diamonds with a button at every crossing, piped along the edges, and it has been rained on, hoofed and worse.
    tick.onBeforeCompile = (s) => {
      s.uniforms.uNoise3 = U.uNoise3;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL; varying vec3 vNo;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = position; vNo = normal;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nprecision highp sampler3D; uniform sampler3D uNoise3; uniform mat3 normalMatrix; varying vec3 vL; varying vec3 vNo; vec3 puff;')
        .replace('#include <color_fragment>', `#include <color_fragment>
puff = vec3(0.0); { float lay = clamp(floor((vL.y - 1.62) / 0.13 + 0.001), 0.0, 2.0), y = (vL.y - 1.68 - lay * 0.13) / 0.06; vec2 q = vec2(vL.x, vL.z + 0.85), e = vec2(1.0 - lay * 0.04, 1.35 - lay * 0.05) - abs(q); float a = texture(uNoise3, vL * 0.8 + lay * 0.3).r, b = texture(uNoise3, vL * 5.0).r, w = texture(uNoise3, vL * vec3(9.0, 40.0, 9.0)).r;
  if (abs(vNo.y) > 0.5) { vec2 d = vec2(q.x + q.y, q.x - q.y) * 5.2, f = fract(d) - 0.5, c = abs(f); float seam = 0.5 - max(c.x, c.y), stitch = smoothstep(0.045, 0.0, seam), btn = length(0.5 - c); puff = vec3(f.x + f.y, 0.0, f.x - f.y) * smoothstep(0.0, 0.2, seam) * -0.55;
    float rim = min(e.x, e.y); diffuseColor.rgb *= (0.62 + 0.42 * smoothstep(0.0, 0.22, seam)) * (1.0 - 0.25 * stitch * step(0.5, fract(max(d.x * 7.0, d.y * 7.0)))); if (btn < 0.075) diffuseColor.rgb = vec3(0.30, 0.33, 0.36) * (1.2 - btn * 9.0); if (rim < 0.022) { diffuseColor.rgb = vec3(0.36, 0.41, 0.47) * (0.7 + 14.0 * rim); puff = vec3(0.0); } }
  else { diffuseColor.rgb *= 0.70 + 0.25 * smoothstep(0.25, 0.6, w) + 0.12 * step(0.5, fract((abs(vNo.x) > 0.5 ? q.y : q.x) * 11.0)); if (abs(y) > 0.8) diffuseColor.rgb = vec3(0.36, 0.41, 0.47) * (1.0 - 1.6 * abs(abs(y) - 0.9)); }
  float ring = smoothstep(0.035, 0.0, abs(a - 0.56)) * 0.35 + smoothstep(0.56, 0.60, a) * 0.22; diffuseColor.rgb *= 1.0 - ring * vec3(0.55, 0.75, 1.0); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.14, 0.095, 0.06), 0.75 * smoothstep(0.60, 0.68, b * 0.55 + a * 0.45)); }`)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (puff != vec3(0.0)) normal = normalize(normal + normalMatrix * puff);');
    };
    this.pad = new THREE.Mesh(pad.build(), tick);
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
      this.wreck.track(q);
    }

    this.screen.width = 256;
    this.screen.height = 160;
    this.screenTex = new THREE.CanvasTexture(this.screen);
    this.screenTex.colorSpace = THREE.SRGBColorSpace;
    const picture = new THREE.Mesh(new THREE.PlaneGeometry(0.312, 0.196), new THREE.MeshBasicMaterial({ map: this.screenTex }));
    picture.position.set(0, 0.111, -0.0078);
    picture.rotation.y = Math.PI;
    this.lid.add(picture);

    // In the shade under the hood over the dials, where it leans back towards the driver.
    this.lights.width = 512;
    this.lights.height = 64;
    this.lightsTex = new THREE.CanvasTexture(this.lights);
    this.lightsTex.colorSpace = THREE.SRGBColorSpace;
    const row = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.025), new THREE.MeshBasicMaterial({ map: this.lightsTex, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    row.position.set(0.537, 0.7385, 0.8095);
    row.rotation.set(-0.181, Math.PI, 0, 'YXZ');
    this.cabin.add(row);
    this.warn(0);

    this.weed = new Person('weed');
    this.driver = new Person('driver');
    this.weed.setDetail('far');
    this.driver.setDetail('far');
    for (const [p, side] of [[this.weed, -1], [this.driver, 1]] as const) {
      p.root.position.set(side * CAB.seat.x, CAB.seat.y, CAB.seat.z);
      p.root.scale.setScalar(0.9);
      this.cabin.add(p.root);
    }

    for (const s of [-1, 1]) {
      const sl = new THREE.SpotLight('#ffeac4', 0, 95, 0.46, 0.7, 1.35);
      sl.position.set(s * 0.755, 0.3, 2.9);
      sl.target.position.set(s * 1.2, -1.2, 20);
      sl.visible = false;
      this.body.add(sl, sl.target);
      this.lamps.push(sl);
    }
    this.backLamp = new THREE.SpotLight('#f4f7ff', 0, 70, 1.02, 0.85, 1.15);
    this.backLamp.position.set(0, 1.4, -2.3);
    this.backLamp.target.position.set(0, -0.6, -13);
    this.backLamp.visible = false;
    this.body.add(this.backLamp, this.backLamp.target);
  }

  /** Lights this many of the warning lamps. */
  private warn(n: number) {
    if (n === this.warned) return;
    this.warned = n;
    const g = this.lights.getContext('2d')!;
    g.clearRect(0, 0, 512, 64);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    LAMPS.forEach(([red, draw], i) => {
      g.save();
      g.translate(32 + i * 64, 32);
      g.lineWidth = 4;
      g.font = 'bold 24px sans-serif';
      g.fillStyle = g.strokeStyle = i >= n ? '#1d1a16' : red ? '#ff3a1c' : '#ffac22';
      draw(g);
      g.restore();
    });
    this.lightsTex.needsUpdate = true;
  }
  /** Takes one antenna off the roof, if there is one left to take, and says where it was and how long it is. */
  pluck(): { at: THREE.Vector3; long: number } | null {
    const i = this.whips.findIndex((q) => q.visible);
    if (i < 0 || !this.tall.visible) return null;
    this.whips[i].visible = false;
    return { at: this.body.localToWorld(new THREE.Vector3(WHIPS[i][0], WHIPS[i][1], -1.98)), long: WHIPS[i][3] };
  }

  /** For the cattle job a mattress goes on the roof, and what would stick up through it comes down. */
  bed(on: boolean) {
    this.pad.visible = on;
    this.tall.visible = !on;
  }

  private buildWheels(mat: THREE.Material) {
    const g = part('hero', 'wheel')!.geo;
    for (const [x, z] of TRUCK.WHEELS) {
      const w = new THREE.Group();
      const side = new THREE.Group();
      side.rotation.y = x < 0 ? Math.PI : 0;
      const q = new THREE.Mesh(g, mat);
      q.castShadow = false;
      q.receiveShadow = true;
      q.userData.sign = x < 0 ? -1 : 1;
      side.add(q);
      w.add(side);
      w.userData.tyre = q;
      this.body.add(w);
      this.hubs.push(this.wreck.track(null, new THREE.Vector3(x, 0, z)));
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
      this.bolts.push({ o: k, rest: k.position.clone(), m: this.wreck.track(null, k.position) });
      this.body.add(k);
    }
    for (const [x, z] of [[-0.75, 2.3], [0.75, 2.3], [-0.75, -2.35], [0.75, -2.35]]) {
      const m = new Mesher().cyl(0, 0, 0, 0.05, 0.9, '#b9bab3').cyl(0, -0.55, 0, 0.004, 0.22, '#d8d8d0', [0, 0, 0], 0.05);
      const k = new THREE.Mesh(m.build(), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.8, roughness: 0.3 }));
      k.position.set(x, -0.08, z);
      this.spikes.push(k);
      this.bolts.push({ o: k, rest: k.position.clone(), m: this.wreck.track(null, k.position) });
      this.body.add(k);
    }
    // Weather mast with spinning cups, and a small radar dish.
    const plain = () => new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.5, roughness: 0.4 }), metal = neverThin(plain());
    const pole = new THREE.Mesh(new Mesher().cyl(0.62, 1.95, -1.98, 0.018, 1.0, '#c9cbc5').build(), metal);
    this.tall.add(pole, this.mast);
    this.body.add(this.tall);
    this.wreck.add(pole, { fine: 0.3, plain: true });
    for (const [x, y, r, h] of WHIPS) {
      const q = new THREE.Mesh(new Mesher().cyl(x, y, -1.98, r, h, '#222').build(), metal);
      this.whips.push(q);
      this.tall.add(q);
      this.wreck.add(q, { fine: 0.3, plain: true });
    }
    const cups = new Mesher();
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      cups.beam([0, 0, 0], [Math.cos(a) * 0.16, 0, Math.sin(a) * 0.16], 0.012, 0.012, '#c9cbc5').ball(Math.cos(a) * 0.18, 0, Math.sin(a) * 0.18, 0.045, 0.045, 0.045, '#e8e6dc', 8);
    }
    const turn = { value: 0 }, whirling = new THREE.Mesh(cups.build(), neverThin(plain(), turn));
    let was = 0;
    whirling.onBeforeRender = () => {
      if (U.uStep.value.x <= 0) return;
      turn.value = this.mast.rotation.y - was;
      was = this.mast.rotation.y;
    };
    this.mast.add(whirling);
    this.mast.position.set(0.62, 2.46, -1.98);
    this.wreck.track(this.mast);
    this.dish.add(new THREE.Mesh(new Mesher().cyl(0, 0.05, 0, 0.09, 0.1, '#3a3d3b').box(0, 0.16, 0, 0.62, 0.14, 0.12, '#e8e6dc').build(), metal));
    this.dish.position.set(0, 1.33, -0.35);
    this.body.add(this.dish);
    this.wreck.track(this.dish);
  }

  private buildInterior() {
    // Things that were never standard: a laptop on a stand between the seats, a CB, a dash cam, coffee, and a paper tree.
    const m = new Mesher(), L = CAB.laptop, plain = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 });
    m.box(-0.36, 0.76, 0.98, 0.2, 0.07, 0.14, '#111312').box(0.2, 0.75, 1.0, 0.12, 0.05, 0.1, '#111312');
    // In the cup holder, and down in it.
    m.cyl(-0.112, 0.228, 0.495, 0.03, 0.12, '#e9e2d0', [0, 0, 0], 0.038, 24).cyl(-0.112, 0.291, 0.495, 0.0395, 0.012, '#26221e', [0, 0, 0], 0.0395, 24).cyl(-0.112, 0.298, 0.495, 0.034, 0.006, '#26221e', [0, 0, 0], 0.032, 24);
    // The stand comes up from the floor in front of the console and bends back under the keyboard.
    m.tube([[L.x + 0.02, 0.2, 0.585], [L.x + 0.02, 0.36, 0.585], [L.x + 0.012, L.y - 0.1, 0.55], [L.x, L.y - 0.03, L.z + 0.03]], 0.013, '#24282a', 10).cyl(L.x + 0.02, 0.222, 0.585, 0.04, 0.012, '#1a1c1d', [0, 0, 0], 0.04, 20).cyl(L.x, L.y - 0.022, L.z + 0.03, 0.05, 0.014, '#1a1c1d', [0, 0, 0], 0.05, 20);
    this.cabin.add(new THREE.Mesh(m.build(), plain()));

    const lap = new THREE.Group(), base = new Mesher(), lid = new Mesher();
    base.box(0, 0, 0, 0.345, 0.019, 0.245, '#33373a').box(0, 0.0102, 0.034, 0.305, 0.0016, 0.108, '#15171a').box(0, 0.0102, -0.072, 0.1, 0.0012, 0.062, '#26292c');
    for (let row = 0; row < 5; row++) for (let c = 0; c < 14; c++) if (row || c > 0) base.box(-0.1415 + c * 0.0218 + (row % 2) * 0.004, 0.0122, -0.0115 + row * 0.0208, 0.0185, 0.003, 0.0172, '#0b0c0d');
    // Straps that keep it on the stand.
    for (const s of [-1, 1]) base.box(s * 0.1755, 0.004, -0.04, 0.007, 0.034, 0.05, '#101112');
    lid.box(0, 0.111, 0, 0.345, 0.232, 0.009, '#2b2f32').box(0, 0.111, -0.0052, 0.33, 0.215, 0.002, '#0a0b0c').cyl(0, -0.004, -0.001, 0.007, 0.3, '#1b1d1f', [0, 0, Math.PI / 2], 0.007, 12);
    lap.add(new THREE.Mesh(base.build(), plain()), this.lid);
    this.lid.add(new THREE.Mesh(lid.build(), plain()));
    this.lid.position.set(0, 0.014, 0.121);
    this.lid.rotation.x = L.lean;
    lap.position.set(L.x, L.y, L.z);
    lap.rotation.y = L.turn;
    this.cabin.add(lap);

    // A paper tree on a string, tied to the top of the windshield frame.
    const tree = new THREE.Shape([[0, 0.06], [0.022, 0.03], [0.012, 0.03], [0.03, 0], [0.017, 0], [0.038, -0.034], [0.006, -0.034], [0.006, -0.05], [-0.006, -0.05], [-0.006, -0.034], [-0.038, -0.034], [-0.017, 0], [-0.03, 0], [-0.012, 0.03], [-0.022, 0.03]].map(([a, b]) => new THREE.Vector2(a, b)));
    const card = new THREE.Mesh(new THREE.ExtrudeGeometry(tree, { depth: 0.0016, bevelEnabled: false }), new THREE.MeshStandardMaterial({ color: '#1f7a3a', roughness: 0.9 }));
    card.position.set(0, -0.165, -0.0008);
    this.freshener.add(card, new THREE.Mesh(new Mesher().cyl(0, -0.053, 0, 0.0011, 0.106, '#cfcab8').build(), plain()));
    this.loose.push([this.dish, new THREE.Vector3(0, 0.16, 0), new THREE.Vector3(0.33, 0.09, 0.08)], [this.freshener, new THREE.Vector3(0, -0.13, 0), new THREE.Vector3(0.08, 0.14, 0.08)]);
    this.freshener.position.set(0, 1.163, 0.74);
    this.cabin.add(this.freshener);
    this.body.add(this.cabin);
  }

  private buildDecals() {
    const put = (t: THREE.Texture, w: number, h: number, p: [number, number, number], r: [number, number, number]) => {
      const q = new THREE.Mesh(new THREE.PlaneGeometry(w, h, Math.ceil(w / 0.12), Math.ceil(h / 0.12)), crisp(new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })));
      q.position.set(...p);
      q.rotation.set(...r, 'YXZ');
      q.receiveShadow = true;
      this.body.add(q);
      this.wreck.add(q, { decal: true });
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

  /**
   * Bends the bodywork where it was hit. Everything in world space; n points from the thing that was hit into the truck.
   * wide is half the width of what it met, high how far up the body it reaches.
   */
  dent(at: THREE.Vector3, n: THREE.Vector3, speed: number, wide: number, high: number) {
    this.body.updateWorldMatrix(true, false);
    const inv = this.body.matrixWorld.clone().invert(), c = at.clone().applyMatrix4(inv), d = n.clone().transformDirection(inv);
    this.wreck.hit({ at: c.set(clamp(c.x, -1.24, 1.24), clamp(c.y, -0.5, 1.4), clamp(c.z, -2.96, 2.92)), n: d, speed, wide, high }, this.truck.v);
  }

  /** Shows this many probes on the roof. */
  load(n: number) {
    this.rack.forEach((q, i) => (q.visible = i >= this.rack.length - n));
  }

  /** For each picture: whoever sits in the cab, and the steering wheel, say how they move in it. `along` is how the truck has moved, and `turn` counts the pictures. */
  stir(along: THREE.Matrix4 | null, turn: number) {
    this.turning.look(along, turn);
    // From outside they are drawn in a plainer way, which has no use for this.
    if (this.weed.detail !== 'far') this.weed.limbs.look(along, turn);
    if (this.driver.detail !== 'far') this.driver.limbs.look(along, turn);
  }

  repair() {
    this.wreck.repair();
    for (const q of this.whips) q.visible = true;
    this.signal = false;
    this.pits = 0;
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
      // Bent axles: the wheel leans and toes in, and wobbles as it turns.
      const bad = this.hubs[i].hurt * 0.2, sg = w.x < 0 ? 1 : -1;
      g.rotation.set(0, w.steer + bad * 0.5 * sg, bad * (sg + 0.35 * Math.sin(w.spin)));
      const tyre = g.userData.tyre as THREE.Mesh;
      tyre.rotation.x = w.spin * tyre.userData.sign;
    });
    const a = t.anchored;
    for (const q of this.bolts) q.o.position.copy(q.rest).add(q.m.off);
    this.skirts.forEach((s) => (s.position.y = -0.28 - a * 0.36));
    this.spikes.forEach((s) => ((s.position.y = -0.08 - a * 0.85), (s.visible = a > 0.01)));
    // Two turns a second at most. In a storm they really go three times that, but then every picture has them somewhere else, and all one sees is white balls blinking.
    this.mast.rotation.y += dt * (3 + Math.min(9, 0.3 * (hypot(U.uWind.value.x, U.uWind.value.y) + t.speed)));
    this.dish.rotation.y = time * 1.6;
    const bl = Math.sin(time * 9) > 0 ? 1 : 0.05;
    this.amber.emissiveIntensity = bl * (1.2 + night * 2.5);
    this.blink.value = bl === this.lit ? 0 : 1;
    this.lit = bl;
    const on = this.signal && (time * 1.45) % 1 < 0.5 ? 2.6 + night * 1.4 : 0;
    this.signalled.value = on > 0 === this.turn.emissiveIntensity > 0 ? 0 : 1;
    this.turn.emissiveIntensity = on;
    this.warn(t.health < 40 ? 8 : t.health < 55 ? 6 : t.health < 70 ? 5 : t.health < 80 ? 3 : t.health < 90 ? 1 : 0);
    this.rev.emissiveIntensity = reversing ? 1.6 + night * 1.6 : 0.05;
    this.tail.emissiveIntensity = braking ? 3 : 0.5 + night * 0.6;
    this.head.emissiveIntensity = 1 + night * 3;
    // A smashed lamp is dark, but at night its beam only dims, or nobody could see to drive.
    const lit = night > 0.01;
    this.lamps.forEach((l, i) => {
      l.visible = lit;
      l.intensity = lit ? (1.6 + night * 196) * (this.eyes[i].hurt > 0.4 ? 0.4 * night * (Math.sin(time * 31 + i) > -0.6 ? 1 : 0.3) : 1) : 0;
    });
    this.backLamp.visible = lit;
    if (lit) {
      let broken = 0;
      for (const q of this.rears) if (q.hurt > 0.4) broken++;
      this.backLamp.intensity = (reversing ? 6 + night * 118 : night * 14) * (1 - 0.25 * night * broken);
    } else {
      this.backLamp.intensity = 0;
    }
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
    this.driver.helm = damp(this.driver.helm, CAB.helm.most * Math.tanh((t.steer * CAB.helm.turns) / CAB.helm.most), 14, dt);
    this.helm.quaternion.setFromAxisAngle(CAB.helm.face, this.driver.helm);
    // What the truck does to its passengers. Smoothed, or every pebble would rattle them.
    if (dt > 0) {
      _a.copy(t.v).sub(this.wasV).divideScalar(dt).clampLength(0, 40).applyQuaternion(_t.copy(t.q).invert());
      this.weed.push.x = damp(this.weed.push.x, _a.x, 12, dt);
      this.weed.push.z = damp(this.weed.push.z, _a.z, 12, dt);
      this.driver.push.x = damp(this.driver.push.x, _a.x, 12, dt);
      this.driver.push.z = damp(this.driver.push.z, _a.z, 12, dt);
    }
    this.wasV.copy(t.v);
  }
  private lastVy = 0;
  private readonly wasV = new THREE.Vector3();

  /** The whole storm as the radar has it, with its core and its hook. */
  private readonly echo = new Echo(3500, 83, 3);
  /** What stays the same on it: rings a kilometre apart, the station and the scale of colours. */
  private readonly print = document.createElement('canvas');
  private swept = 0;
  private drawn = -9;
  private anew = false;
  /** Which way was up when the picture was made: the one being made, the one on show and the one before it. They all have the storm the same way round, though it turns a little as it goes. */
  private readonly ups = [0, 0, 0];
  /**
   * The radar picture on the laptops, turned so that the rain side of the storm is up and it always lies the way it does in the textbooks: the wing at the top, the hook at its lower left and the truck ahead of the storm at the bottom. `fun` is how far the funnel is down. The beam goes round clockwise and what it has passed is new, so it takes a turn to
   * put a whole new picture up, as on a real one.
   */
  drawRadar(time: number, at: { x: number; z: number }, t: { x: number; z: number; k: number; fun: number }) {
    const g = this.screen.getContext('2d')!, W = this.screen.width, H = this.screen.height, X = W * 0.5, Y = H * 0.74, now = Math.atan2(U.uRainDir.value.x, U.uRainDir.value.y) + 0.42, su = Math.sin(now), cu = Math.cos(now), Q = this.ups, mid = (Y - H / 2) / 0.043, mx = at.x + su * mid, mz = at.z + cu * mid, scale = 0.043, a = (time * 2.2) % 6.2832;
    if (this.print.width !== W) {
      this.print.width = W;
      this.print.height = H;
      const q = this.print.getContext('2d')!;
      q.strokeStyle = 'rgba(160,220,190,.35)';
      for (const km of [1, 2, 3]) { q.beginPath(); q.arc(X, Y, km * 1000 * scale, 0, 7); q.stroke(); }
      q.fillStyle = 'rgba(4,10,9,.7)';
      q.fillRect(0, 0, 88, 15);
      q.fillRect(W - 12, 30, 12, H - 60);
      q.fillStyle = '#cfe9ee';
      q.font = '700 11px sans-serif';
      q.fillText('KMLH  0.5 deg', 4, 11);
      scaleBar(q, W - 9, 33, 6, H - 66);
    }
    // The next turn's picture is worked out during this one. After a new start there is nothing to go on from.
    const late = time - this.drawn;
    if (late < 0 || late > 4 || this.echo.lost) { this.echo.whole(mx, mz, t.fun); this.anew = false; Q.fill(now); }
    else {
      if (a < this.swept && (this.anew = this.echo.flip())) { Q[2] = Q[1]; Q[1] = Q[0]; }
      // Where it is seldom drawn it does more at a time, or the picture would fall minutes behind the storm.
      if (a > 2 || late > 0.3) { if (this.echo.idle) Q[0] = now; this.echo.update(mx, mz, t.fun, clamp(Math.ceil(late * 60), 4, 28)); }
    }
    this.drawn = time;
    this.swept = a;
    g.fillStyle = '#06100d';
    g.fillRect(0, 0, W, H);
    this.echo.draw(g, at.x, at.z, X, Y, scale, this.anew ? Q[2] : Q[1], this.anew);
    if (this.anew) {
      g.save();
      g.beginPath();
      g.moveTo(X, Y);
      g.arc(X, Y, W, 0, a);
      g.clip();
      g.fillRect(0, 0, W, H);
      this.echo.draw(g, at.x, at.z, X, Y, scale, Q[1]);
      g.restore();
    }
    g.drawImage(this.print, 0, 0);
    if (t.k > 0.05) {
      const dx = (t.x - at.x) * scale, dz = (t.z - at.z) * scale, c1 = Math.cos(Q[1]), s1 = Math.sin(Q[1]), x = X - (dx * c1 - dz * s1), y = Y - (dx * s1 + dz * c1);
      g.beginPath();
      g.moveTo(x - 8, y - 7);
      g.lineTo(x + 8, y - 7);
      g.lineTo(x, y + 7);
      g.closePath();
      g.lineWidth = 4;
      g.strokeStyle = '#06100d';
      g.stroke();
      g.lineWidth = 2;
      g.strokeStyle = '#fff';
      g.stroke();
      g.fillStyle = '#ff5a48';
      g.font = '700 11px sans-serif';
      g.fillText('TOR', W - 27, 12);
    }
    g.strokeStyle = 'rgba(200,255,220,.8)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(X, Y);
    g.lineTo(X + Math.cos(a) * W, Y + Math.sin(a) * W);
    g.stroke();
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(X, Y, 3, 0, 7);
    g.fill();
    this.screenTex.needsUpdate = true;
  }
}
