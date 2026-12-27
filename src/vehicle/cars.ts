import * as THREE from 'three';
import { AssetName, part } from '../core/assets';
import { ghostly, neverThin } from '../render/fine';
import { U } from '../storm/shared';
import { Mesher } from './mesher';

export type CarKind = 'sedan' | 'pickup' | 'suv' | 'tour' | 'police' | 'news' | 'tractor' | 'semi';
export interface CarModel {
  body: THREE.BufferGeometry; glass: THREE.BufferGeometry | null; wheel: THREE.BufferGeometry; extra: THREE.BufferGeometry | null;
  mat: THREE.MeshStandardMaterial; len: number; wid: number; /** Roof height. */ hgt: number; mass: number; r: number;
  /** x, y, z of each hub. */
  wheels: [number, number, number][];
}

const DARK = '#1a1b1b';
/** Lamp colours above 1 are picked up as emissive in the shader. */
const AMBER = new THREE.Color(3.0, 1.3, 0.1);
const BLUE = new THREE.Color(0.2, 0.5, 3.6);
const RED = new THREE.Color(3.6, 0.2, 0.15);
const TAIL = new THREE.Color(2.6, 0.12, 0.08);

const FILES: Record<CarKind, AssetName[]> = {
  sedan: ['sedan', 'sedan2', 'wagon'], pickup: ['pickup', 'pickup2'], suv: ['suv'], tour: ['van'], police: ['police'], news: ['van'], tractor: ['tractor'], semi: ['semi'],
};
const MASS: Record<CarKind, number> = { sedan: 1600, pickup: 2000, suv: 2200, tour: 2900, police: 1750, news: 3000, tractor: 4200, semi: 14000 };
type Raw = { body: THREE.BufferGeometry; glass: THREE.BufferGeometry | null; wheel: THREE.BufferGeometry; map: THREE.MeshStandardMaterial; wheels: [number, number, number, number][]; len: number; wid: number; hgt: number };
const raws = new Map<AssetName, Raw>();
type Box = [x0: number, x1: number, y0: number, y1: number, z0: number, z1: number];
interface Lamps { head: Box; tail?: Box }
/** Where the lamps are, on either side, on those models that came without a word about it. They drove about at night with none. */
const LAMPS: Partial<Record<AssetName, Lamps>> = {
  sedan: { head: [0.36, 0.72, 0.59, 0.745, 2, 2.6], tail: [0.22, 0.85, 0.56, 0.7, -2.6, -2] },
  semi: { head: [0.73, 1.13, 0.99, 1.18, 3.3, 3.9] },
  tractor: { head: [0.05, 0.24, 1.6, 1.71, 1, 2.6], tail: [0.74, 0.98, 1.73, 1.89, -2.6, -0.8] },
};
/** Whether a face belongs to a lamp: 1 for one in front, 2 for one behind. */
function lampAt(g: THREE.BufferGeometry, { head, tail }: Lamps, face: ArrayLike<number>) {
  const p = g.getAttribute('position');
  const inside = (b: Box) => { for (let c = 0; c < 3; c++) { const x = Math.abs(p.getX(face[c])), y = p.getY(face[c]), z = p.getZ(face[c]); if (x < b[0] || x > b[1] || y < b[2] || y > b[3] || z < b[4] || z > b[5]) return false; } return true; };
  return inside(head) ? 1 : tail && inside(tail) ? 2 : 0;
}
/** The same without what covers its lamps: that came as part of the tinted windows. */
function bare(g: THREE.BufferGeometry | null, lamps: Lamps) {
  if (!g?.index) return g;
  const all = g.index.array, left: number[] = [];
  for (let t = 0; t < all.length; t += 3) if (!lampAt(g, lamps, all.subarray(t, t + 3))) left.push(all[t], all[t + 1], all[t + 2]);
  return g.clone().setIndex(left);
}
/** Marks the faces that lie in a box as lamps. They get corners of their own, or the light would run over into the bodywork beside them. */
function kindle(g: THREE.BufferGeometry, lamps: Lamps) {
  const count = g.getAttribute('position').count, index = [...g.index!.array], from: number[] = [], to: number[] = [];
  for (let t = 0; t < index.length; t += 3) {
    const f = index.slice(t, t + 3), k = lampAt(g, lamps, f);
    if (k) f.forEach((i, c) => { index[t + c] = count + from.length; from.push(i); to.push(k); });
  }
  const out = new THREE.BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes) as [string, THREE.BufferAttribute][]) {
    const n = a.itemSize, old = a.array, all = new (old.constructor as Float32ArrayConstructor)((a.count + from.length) * n);
    all.set(old);
    from.forEach((i, j) => { for (let c = 0; c < n; c++) all[(a.count + j) * n + c] = old[i * n + c]; });
    const b = new THREE.BufferAttribute(all, n, a.normalized);
    if (name === 'color') to.forEach((k, j) => b.setXYZ(a.count + j, 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0));
    out.setAttribute(name, b);
  }
  return out.setIndex(index);
}
function raw(name: AssetName): Raw {
  let r = raws.get(name);
  if (!r) {
    const b = part(name, 'body')!;
    const w = part(name, 'wheel')!;
    const hubs = JSON.parse(b.data.wheels) as Raw['wheels'];
    const dark = LAMPS[name];
    const panes = part(name, 'glass')?.geo ?? null;
    r = { body: dark ? kindle(b.geo, dark) : b.geo, glass: dark ? bare(panes, dark) : panes, wheel: w.geo, map: b.mat, wheels: hubs, len: b.data.len, wid: b.data.wid, hgt: b.data.hgt };
    raws.set(name, r);
  }
  return r;
}

/** Painted bodywork: vertex red takes the paint, green glows as head lamps, blue as tail lamps. Road dirt climbs from the sills. */
function carPaint(src: THREE.MeshStandardMaterial, paint: string, night: { value: number }) {
  const m = new THREE.MeshPhysicalMaterial({ map: src.map, roughnessMap: src.roughnessMap, metalnessMap: src.metalnessMap, roughness: 1, metalness: 1, vertexColors: true, clearcoat: 0.45, clearcoatRoughness: 0.42, envMapIntensity: 1.5 });
  const u = { uPaint: { value: new THREE.Color(paint) }, uDirtK: { value: 0.25 + ((paint.charCodeAt(2) * 7) % 10) * 0.05 }, uFarm: { value: new THREE.Vector4() }, uRim: { value: new THREE.Color() }, uAloft: { value: 0 }, uAwake: { value: 1 } };
  m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, { uNightLights: night, uNoise3: U.uNoise3 });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL; attribute float aHurt; varying float vHurt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = position; vHurt = aHurt;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nprecision highp sampler3D; varying float vHurt; uniform mat3 normalMatrix; uniform sampler3D uNoise3; uniform vec3 uPaint; uniform vec4 uFarm; uniform vec3 uRim; uniform float uDirtK; uniform float uNightLights; uniform float uAloft; uniform float uAwake; varying vec3 vL; float gD; float gOpen;')
      .replace('#include <color_fragment>', `
diffuseColor.rgb *= mix(vec3(1.0), uPaint, step(0.5, vColor.r));
// The tractor was modelled in green with yellow wheels. Other makes have other colours, and an old one has mostly rust.
if (uFarm.a > 0.0) { vec3 k = diffuseColor.rgb; float top = max(k.r, max(k.g, k.b)) + 1e-4, green = smoothstep(0.1, 0.4, (k.g - max(k.r, k.b)) / top), yellow = smoothstep(0.5, 0.7, (min(k.r, k.g) - k.b) / top) * (1.0 - green); diffuseColor.rgb = mix(mix(k, uFarm.rgb * k.g / 0.156, green * uFarm.a), uRim * k.r / 0.42, yellow * uFarm.a); }
float tail = step(0.5, vColor.b);
// Lamps on the nose are turn signals, never brake lights.
if (tail > 0.5 && vL.z > 0.0) { diffuseColor.rgb = vec3(0.55, 0.23, 0.05) * (0.35 + dot(diffuseColor.rgb, vec3(0.8))); tail = 0.0; }
float dn = texture(uNoise3, vL * 0.7).r * 0.6 + texture(uNoise3, vL * 3.1).r * 0.4;
gD = clamp(smoothstep(0.95, 0.15, vL.y + (dn - 0.5) * 0.9) * uDirtK * 1.4, 0.0, 0.85);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20, 0.13, 0.085) * (0.6 + dn * 0.7), gD);
// Where it was hit the paint has scraped off to steel and primer, and the folds are dark.
if (vHurt > 0.01) {
  float s1 = texture(uNoise3, vec3((vL.x + vL.z) * 0.55, vL.y * 13.0, vL.x * 0.5)).r, s2 = texture(uNoise3, vL * 4.3).r, s3 = texture(uNoise3, vL * 1.7 + 0.2).r;
  float raw = smoothstep(0.64 - 0.12 * vHurt, 0.72 - 0.10 * vHurt, s1 * 0.75 + s2 * 0.25) * smoothstep(0.05, 0.4, vHurt);
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.30, 0.295, 0.28), vec3(0.16, 0.15, 0.14), s2), raw * 0.6); diffuseColor.rgb *= 1.0 - 0.32 * vHurt * smoothstep(0.55, 0.40, s3 * 0.7 + s2 * 0.3); tail *= step(vHurt, 0.35);
}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (vHurt > 0.01) {
  vec3 e = vec3(0.012, 0.0, 0.0), q = vL * 1.25; float a = texture(uNoise3, q).r, b = texture(uNoise3, q * 2.9 + 0.4).r;
  vec3 g = vec3(texture(uNoise3, q + e.xyy).r, texture(uNoise3, q + e.yxy).r, texture(uNoise3, q + e.yyx).r) - a, k = vec3(texture(uNoise3, q * 2.9 + 0.4 + e.xyy).r, texture(uNoise3, q * 2.9 + 0.4 + e.yxy).r, texture(uNoise3, q * 2.9 + 0.4 + e.yyx).r) - b;
  normal = normalize(normal - normalMatrix * (g * 6.5 + k * 1.8) * vHurt * faceDirection);
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
// The map came with how deep in a corner each spot is. Grime sits in the gaps round doors, lids and lamps, and there is no shine down there.
gOpen = texelRoughness.r; { float in1 = (1.0 - smoothstep(0.2, 0.8, gOpen)) * (0.35 + 0.9 * uDirtK) * smoothstep(0.2, 0.6, dn); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.12, 0.085, 0.058) * (0.5 + dn), min(in1, 0.8)); gD = max(gD, in1 * 0.7); }
roughnessFactor = mix(max(roughnessFactor, 0.34), 0.95, gD);`)
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - gD;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= (1.0 - gD) * gOpen; material.specularColor *= 0.25 + 0.75 * gOpen;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vec3(1.0, 0.92, 0.75) * step(0.5, vColor.g) * step(vHurt, 0.35) * (0.25 + 2.6 * uNightLights * uAwake + 11.0 * uAloft) + vec3(1.0, 0.06, 0.03) * tail * (0.12 + 1.5 * uNightLights * uAwake + 5.0 * uAloft);');
  };
  m.customProgramCacheKey = () => 'carpaint';
  return ghostly(m);
}

/** Gives a tractor the colours of another make, or of one that has stood in the weeds for thirty years. */
export function farmPaint(m: CarModel, paint: string, rim: string, dead: boolean) {
  const u = m.mat.userData.u as { uFarm: { value: THREE.Vector4 }; uRim: { value: THREE.Color }; uDirtK: { value: number } }, c = new THREE.Color(paint);
  // Green ones are green already.
  u.uFarm.value.set(c.r, c.g, c.b, dead ? 0.9 : c.g > c.r && c.g > c.b ? 0 : 1);
  u.uRim.value.set(rim);
  u.uDirtK.value = dead ? 0.75 : 0.45;
}

const seen = new Map<CarKind, number>();
export function buildCar(kind: CarKind, paint: string, night: { value: number }): CarModel {
  const n = seen.get(kind) ?? 0;
  seen.set(kind, n + 1);
  const r = raw(FILES[kind][n % FILES[kind].length]);
  const c = kind === 'news' ? '#e4e3de' : paint;
  const mat = carPaint(r.map, c, night);
  let { body, glass } = r;
  let len = r.len, wid = Math.min(r.wid, 1.05);
  let wheels = r.wheels.map(([x, y, z]) => [x, y, z] as [number, number, number]);
  let rad = r.wheels[0][3];
  const H = r.hgt;
  let e: Mesher | null = null;
  if (kind === 'police') {
    e = new Mesher();
    for (const s of [-1, 1]) e.box(s * 0.3, H - 0.07, -0.13, 0.42, 0.05, 0.2, s > 0 ? RED : BLUE);
  } else if (kind === 'suv') {
    // Chaser kit: roof box, beacon bar, hail mesh, aerials.
    e = new Mesher().box(0, H + 0.09, -0.75, 1.0, 0.16, 0.9, '#22262a').box(0, H + 0.05, 0.05, 0.9, 0.05, 0.08, DARK);
    for (const s of [-1, 1]) e.cyl(s * 0.36, H + 0.1, 0.05, 0.05, 0.08, AMBER).cyl(s * 0.55, H + 0.45, -1.6, 0.008, 1.0, '#111').beam([s * 0.5, H, 0.3], [s * 0.5, H + 0.02, -1.6], 0.03, 0.03, DARK);
    e.cyl(0.2, H + 0.3, -1.45, 0.012, 0.5, '#c9cbc5').ball(0.2, H + 0.56, -1.45, 0.05, 0.03, 0.05, '#e8e6dc', 10);
  } else if (kind === 'tour') {
    e = new Mesher().box(0, H + 0.1, -0.3, 1.1, 0.18, 1.5, '#3a3d3b').box(0.1, H + 0.26, -0.1, 0.5, 0.16, 0.7, '#7d4326').box(-0.25, H + 0.24, -0.7, 0.4, 0.12, 0.5, '#2f4b5e');
  } else if (kind === 'news') {
    e = new Mesher().cyl(0, H + 0.7, -1.4, 0.04, 1.5, '#b9bbb6').box(0, H + 0.05, -1.4, 0.5, 0.1, 0.5, DARK);
    e.lathe([[0.02, 0], [0.25, 0.03], [0.42, 0.11], [0.5, 0.2]], '#eceae2', new THREE.Matrix4().makeRotationX(1.1).setPosition(0, H + 1.4, -1.35), 24);
    for (const s of [-1, 1]) e.box(s * (r.wid * 0.77), 0.98, -0.75, 0.012, 0.16, 3.0, '#9c2118');
  } else if (kind === 'semi') {
    // Our cab pulls a ribbed cattle trailer.
    const dz = 4.05;
    const shift = (g: THREE.BufferGeometry | null) => (g ? g.clone().translate(0, 0, dz) : null);
    body = shift(r.body)!;
    glass = shift(r.glass);
    const st = r.wheels.filter((w) => w[2] > 1).map((w) => w[2])[0];
    const back = [...new Set(r.wheels.filter((w) => w[2] < 0).map((w) => w[2].toFixed(1)))].map(Number);
    wheels = [];
    for (const z of [st, ...back]) for (const s of [-1, 1]) wheels.push([s * (z === st ? 0.95 : 0.91), 0.526, z + dz]);
    for (const z of [-5.4, -6.55]) for (const s of [-1, 1]) wheels.push([s * 0.98, 0.526, z]);
    e = new Mesher().box(0, 1.13, -2.2, 1.0, 0.22, 11.2, '#2c2e2e').box(0, 1.3, -2.25, 2.44, 0.12, 11.3, '#8f9491').box(0, 3.72, -2.25, 2.5, 0.1, 11.3, '#c3c7c4');
    for (const s of [-1, 1]) {
      for (let i = 0; i < 6; i++) e.box(s * 1.21, 1.52 + i * 0.4, -2.25, 0.05, 0.27, 11.2, '#b4b9b6');
      for (let i = 0; i < 15; i++) e.box(s * 1.24, 2.5, 3.3 - i * 0.79, 0.05, 2.4, 0.07, '#d3d6d2');
      for (let i = 0; i < 6; i++) e.box(s * 1.26, 1.3, 3 - i * 2.05, 0.02, 0.06, 0.12, AMBER);
      e.box(s * 1.0, 1.12, -7.9, 0.3, 0.12, 0.05, TAIL).box(s * 1.0, 0.75, -7.1, 0.5, 0.6, 0.02, '#111').box(s * 0.95, 0.75, 1.0, 0.1, 0.8, 0.14, '#3a3c3b');
    }
    e.box(0, 2.5, 3.38, 2.4, 2.45, 0.06, '#aeb3b0').box(0, 2.5, -7.88, 2.4, 2.45, 0.06, '#9ea3a0').box(0, 2.5, -7.92, 0.06, 2.3, 0.04, '#6d716f').box(0, 1.55, -2.25, 2.3, 0.1, 11.1, '#3b2f22').box(0, 0.62, -7.8, 2.2, 0.12, 0.12, '#444746');
    len = 15.6;
    wid = 1.27;
  } else if (kind === 'tractor') {
    e = new Mesher().cyl(0.4, H + 0.05, -0.8, 0.06, 0.12, AMBER);
    rad = r.wheels.reduce((q, w) => Math.max(q, w[3]), 0);
    wid = 1.2;
  }
  return { body, glass, wheel: r.wheel, extra: e?.build() ?? null, mat, len, wid, hgt: kind === 'semi' ? 3.78 : H, mass: MASS[kind], r: rad, wheels };
}

/** For bolted-on gear: plain vertex colours, with over-bright ones glowing. */
export function carMaterial(night: { value: number }) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.3 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uNightLights = night;
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNightLights;')
      .replace('#include <emissivemap_fragment>', 'float lamp = max(vColor.r, max(vColor.g, vColor.b)); if (lamp > 1.5) { diffuseColor.rgb = vColor.rgb / lamp * 0.42; totalEmissiveRadiance += vColor.rgb * (0.045 + 1.1 * uNightLights); }');
  };
  return ghostly(neverThin(m));
}
