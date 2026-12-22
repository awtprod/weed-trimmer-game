import * as THREE from 'three';
import { Mesher } from './mesher';

export type CarKind = 'sedan' | 'pickup' | 'suv' | 'tour' | 'police' | 'news' | 'tractor' | 'semi';
export interface CarModel { geo: THREE.BufferGeometry; len: number; wid: number; mass: number; wheels: [number, number, number, number][] }

const GLASS = '#10181b';
const DARK = '#1a1b1b';
type V = [number, number, number];

/** Tapered shell from stations along the body: z, half width, bottom, top, top half width. */
function shell(m: Mesher, st: [number, number, number, number, number][], color: THREE.ColorRepresentation) {
  for (let i = 0; i < st.length - 1; i++) {
    const [z0, w0, b0, t0, u0] = st[i];
    const [z1, w1, b1, t1, u1] = st[i + 1];
    m.hexa(
      [[-w0, b0, z0], [w0, b0, z0], [w1, b1, z1], [-w1, b1, z1]] as [V, V, V, V],
      [[-u0, t0, z0], [u0, t0, z0], [u1, t1, z1], [-u1, t1, z1]] as [V, V, V, V], color, 1);
  }
}
/** Lamp colours above 1 are picked up as emissive in the shader. */
const HEAD = new THREE.Color(3.2, 3.0, 2.4);
const TAIL = new THREE.Color(2.6, 0.12, 0.08);
const AMBER = new THREE.Color(3.0, 1.3, 0.1);
const BLUE = new THREE.Color(0.2, 0.5, 3.6);
const RED = new THREE.Color(3.6, 0.2, 0.15);

function common(m: Mesher, L: number, W: number, wy: number, r: number, zs: number[]) {
  const wheels: [number, number, number, number][] = [];
  for (const z of zs)
    for (const s of [-1, 1]) {
      wheels.push([s * (W - 0.12), wy, z, r]);
      m.cyl(s * (W - 0.02), wy + 0.03, z, r + 0.09, 0.06, '#0c0d0d', [0, 0, Math.PI / 2], r + 0.09, 20);
    }
  for (const s of [-1, 1]) {
    m.box(s * (W - 0.24), 0.68, L / 2 - 0.02, 0.34, 0.15, 0.06, HEAD);
    m.box(s * (W - 0.18), 0.76, -L / 2 + 0.02, 0.26, 0.16, 0.06, TAIL);
    m.box(s * (W + 0.1), 1.02, L * 0.17, 0.18, 0.13, 0.1, DARK);
  }
  m.box(0, 0.42, L / 2, W * 1.9, 0.2, 0.12, DARK).box(0, 0.42, -L / 2, W * 1.9, 0.2, 0.12, DARK);
  m.box(0, 0.64, L / 2 + 0.01, 0.8, 0.13, 0.04, DARK).box(0, 0.55, -L / 2 - 0.05, 0.4, 0.14, 0.02, '#e8e6da');
  return wheels;
}

export function buildCar(kind: CarKind, paint: string): CarModel {
  const m = new Mesher(1);
  const c = kind === 'police' ? '#1d2124' : kind === 'news' ? '#e9e7e0' : kind === 'tractor' ? '#2f7a35' : paint;
  if (kind === 'sedan' || kind === 'police') {
    const L = 4.7, W = 0.9;
    shell(m, [[-2.33, 0.8, 0.38, 0.92, 0.76], [-1.9, 0.89, 0.3, 0.98, 0.83], [-0.6, 0.91, 0.26, 0.94, 0.86], [0.75, 0.91, 0.26, 0.92, 0.85], [1.75, 0.88, 0.3, 0.8, 0.8], [2.33, 0.78, 0.38, 0.66, 0.7]], c);
    shell(m, [[-1.72, 0.8, 0.95, 0.97, 0.8], [-0.95, 0.79, 0.93, 1.4, 0.6], [0.12, 0.79, 0.92, 1.42, 0.6], [1.0, 0.8, 0.9, 0.93, 0.78]], GLASS);
    shell(m, [[-1.0, 0.61, 1.38, 1.45, 0.54], [0.16, 0.61, 1.4, 1.46, 0.54]], kind === 'police' ? '#e9e9e6' : c);
    for (const s of [-1, 1]) m.beam([s * 0.8, 0.93, -0.42], [s * 0.6, 1.41, -0.42], 0.08, 0.07, c).box(s * 0.9, 0.72, -0.2, 0.03, 0.03, 0.16, DARK);
    if (kind === 'police') {
      m.box(0, 1.52, -0.3, 0.5, 0.11, 0.26, BLUE).box(-0.38, 1.52, -0.3, 0.3, 0.11, 0.26, RED).box(0.38, 1.52, -0.3, 0.3, 0.11, 0.26, RED);
      for (const s of [-1, 1]) m.box(s * 0.905, 0.62, -0.05, 0.02, 0.44, 1.7, '#e9e9e6');
    }
    const wheels = common(m, L, W, 0.33, 0.33, [1.42, -1.42]);
    return { geo: m.build(), len: L, wid: W, mass: 1600, wheels };
  }
  if (kind === 'pickup') {
    const L = 5.7, W = 1.0;
    shell(m, [[-2.83, 0.98, 0.5, 0.72, 0.98], [-0.62, 0.98, 0.46, 0.72, 0.98]], c);
    for (const s of [-1, 1]) m.box(s * 0.93, 0.95, -1.72, 0.12, 0.5, 2.2, c);
    m.box(0, 0.95, -2.8, 1.96, 0.5, 0.08, c);
    shell(m, [[-0.62, 0.99, 0.42, 1.18, 0.95], [1.05, 0.99, 0.42, 1.16, 0.95], [2.35, 0.97, 0.48, 1.08, 0.92], [2.83, 0.92, 0.5, 0.98, 0.88]], c);
    shell(m, [[-0.64, 0.92, 1.16, 1.78, 0.74], [0.5, 0.92, 1.16, 1.8, 0.74], [1.12, 0.92, 1.14, 1.18, 0.9]], GLASS);
    shell(m, [[-0.68, 0.76, 1.76, 1.85, 0.68], [0.56, 0.76, 1.78, 1.86, 0.68]], c);
    for (const s of [-1, 1]) m.beam([s * 0.93, 1.16, -0.02], [s * 0.75, 1.78, -0.02], 0.09, 0.08, c);
    m.box(0.3, 0.95, -1.6, 0.7, 0.36, 0.6, '#77603c').cyl(-0.4, 0.95, -2.1, 0.22, 0.42, '#30566b');
    const wheels = common(m, L, W, 0.42, 0.42, [1.85, -1.75]);
    return { geo: m.build(), len: L, wid: W, mass: 2400, wheels };
  }
  if (kind === 'suv') {
    const L = 4.9, W = 0.97;
    shell(m, [[-2.42, 0.93, 0.42, 1.08, 0.9], [1.0, 0.96, 0.38, 1.06, 0.92], [2.1, 0.93, 0.44, 0.96, 0.88], [2.42, 0.86, 0.48, 0.84, 0.82]], c);
    shell(m, [[-2.38, 0.89, 1.06, 1.12, 0.88], [-2.0, 0.89, 1.06, 1.68, 0.72], [0.36, 0.89, 1.05, 1.7, 0.72], [1.1, 0.89, 1.03, 1.06, 0.87]], GLASS);
    shell(m, [[-2.05, 0.74, 1.66, 1.76, 0.66], [0.4, 0.74, 1.68, 1.77, 0.66]], c);
    for (const s of [-1, 1]) for (const z of [-0.2, -1.2]) m.beam([s * 0.9, 1.05, z], [s * 0.73, 1.68, z], 0.09, 0.08, c);
    // Chaser gear: light bar, antennas, hail guard
    m.box(0, 1.84, 0.2, 1.0, 0.08, 0.1, AMBER).cyl(0.5, 2.2, -1.7, 0.01, 0.9, '#111').cyl(-0.5, 2.1, -1.7, 0.01, 0.7, '#111').box(0, 1.86, -0.9, 1.2, 0.12, 0.9, DARK);
    const wheels = common(m, L, W, 0.39, 0.39, [1.52, -1.52]);
    return { geo: m.build(), len: L, wid: W, mass: 2200, wheels };
  }
  if (kind === 'tour' || kind === 'news') {
    const L = 5.9, W = 1.02;
    shell(m, [[-2.93, 1.0, 0.42, 2.2, 0.93], [1.5, 1.02, 0.4, 2.24, 0.93], [2.1, 1.02, 0.42, 1.3, 0.98], [2.93, 0.94, 0.46, 1.02, 0.9]], c);
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) m.box(s * 0.985, 1.6, 0.95 - i * 1.0, 0.05, 0.56, 0.82, GLASS);
    m.quad([-0.93, 1.34, 2.09], [0.93, 1.34, 2.09], [0.88, 2.14, 1.56], [-0.88, 2.14, 1.56], GLASS).box(0, 1.6, -2.95, 1.5, 0.6, 0.04, GLASS);
    for (const s of [-1, 1]) m.box(s * 1.02, 1.05, -0.6, 0.03, 0.2, 4.4, kind === 'news' ? '#b3261c' : '#efe6cf');
    if (kind === 'news') m.cyl(0, 3.0, -1.6, 0.05, 1.6, '#bbb').ball(0, 3.8, -1.45, 0.5, 0.5, 0.16, '#f2f2ee', 14);
    else m.box(0, 2.34, -0.6, 1.5, 0.22, 2.6, '#3a3d3b').box(0.2, 2.5, -0.4, 0.6, 0.16, 0.8, '#b7522e');
    const wheels = common(m, L, W, 0.38, 0.38, [1.95, -1.85]);
    return { geo: m.build(), len: L, wid: W, mass: 3000, wheels };
  }
  if (kind === 'tractor') {
    shell(m, [[0.0, 0.34, 0.8, 1.5, 0.32], [1.75, 0.34, 0.8, 1.42, 0.3]], c);
    m.box(0, 1.1, 1.8, 0.62, 0.55, 0.06, '#f0c21c').box(0, 0.8, 0, 0.6, 0.4, 3.2, DARK).box(0, 1.15, -0.8, 0.6, 0.15, 0.55, '#f0c21c').box(0, 1.45, -1.05, 0.6, 0.5, 0.1, '#f0c21c');
    for (const x of [-0.75, 0.75]) for (const z of [-0.15, -1.35]) m.beam([x, 0.9, z], [x * 0.9, 2.5, z], 0.07, 0.07, DARK);
    m.box(0, 2.55, -0.75, 1.65, 0.1, 1.6, '#f0c21c').cyl(0.25, 1.9, 1.2, 0.045, 0.9, '#333').box(0, 2.68, -1.2, 0.2, 0.14, 0.12, AMBER);
    for (const s of [-1, 1]) m.box(s * 0.98, 1.62, -0.85, 0.5, 0.08, 1.5, c).box(s * 0.25, 1.32, 1.86, 0.16, 0.12, 0.05, HEAD).box(s * 0.7, 1.5, -1.62, 0.16, 0.12, 0.05, TAIL);
    return { geo: m.build(), len: 3.8, wid: 1.15, mass: 4200, wheels: [[-0.72, 0.45, 1.45, 0.45], [0.72, 0.45, 1.45, 0.45], [-0.98, 0.84, -0.85, 0.84], [0.98, 0.84, -0.85, 0.84]] };
  }
  // Semi with a cattle trailer.
  const L = 15.5;
  shell(m, [[4.4, 1.2, 0.7, 3.1, 1.12], [6.0, 1.2, 0.7, 3.05, 1.12]], c);
  shell(m, [[6.0, 1.15, 0.7, 1.95, 1.0], [7.7, 1.02, 0.7, 1.75, 0.9]], c);
  m.quad([-1.08, 2.05, 6.03], [1.08, 2.05, 6.03], [1.02, 2.85, 6.0], [-1.02, 2.85, 6.0], GLASS);
  m.box(0, 0.95, -1.4, 1.1, 0.24, 12.4, DARK).box(0, 2.35, -2.1, 2.5, 2.6, 11.2, '#c6cac7');
  for (const s of [-1, 1]) {
    for (let r = 0; r < 4; r++) m.box(s * 1.26, 1.45 + r * 0.6, -2.1, 0.02, 0.22, 10.8, '#3b3f3e');
    m.cyl(s * 1.12, 2.6, 4.25, 0.09, 2.6, '#d9d9d2').box(s * 0.86, 1.05, 7.72, 0.3, 0.24, 0.08, HEAD).box(s * 1.0, 1.1, -7.72, 0.3, 0.2, 0.06, TAIL);
    for (let i = 0; i < 5; i++) m.box(s * 1.27, 1.0, 3 - i * 2.4, 0.03, 0.08, 0.14, AMBER);
  }
  m.box(0, 1.2, 7.78, 1.3, 0.8, 0.08, '#9ea29f');
  const wheels: [number, number, number, number][] = [];
  for (const z of [6.9, 4.7, 3.6, -5.6, -6.7]) for (const s of [-1, 1]) wheels.push([s * 1.05, 0.5, z, 0.5]);
  return { geo: m.build(), len: L, wid: 1.27, mass: 14000, wheels };
}

export function carMaterial(night: { value: number }) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.34, metalness: 0.25 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uNightLights = night;
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uNightLights;')
      .replace('#include <emissivemap_fragment>', 'if (max(vColor.r, max(vColor.g, vColor.b)) > 1.5) { diffuseColor.rgb = vec3(0.0); totalEmissiveRadiance += vColor.rgb * (0.35 + 0.9 * uNightLights); }');
  };
  return m;
}
