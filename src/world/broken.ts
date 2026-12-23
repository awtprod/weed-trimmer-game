import * as THREE from 'three';
import { Rng } from '../core/math';

type Bend = (p: THREE.Vector3, r: (salt: number) => number) => void;

/** Knocks a box about. Corners that touch move together, so nothing splits open. `aFace` keeps the side each face belonged to, for laying the texture on. */
export function deform(g: THREE.BufferGeometry, seed: number, f: Bend, sharp = true) {
  const flat = sharp && g.index ? g.toNonIndexed() : g, p = flat.getAttribute('position'), v = new THREE.Vector3();
  flat.setAttribute('aFace', flat.getAttribute('normal').clone());
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const x = Math.round(v.x * 200), y = Math.round(v.y * 200), z = Math.round(v.z * 200);
    f(v, (salt) => { const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + (seed + salt * 3.7) * 4.581) * 43758.5453; return s - Math.floor(s); });
    p.setXYZ(i, v.x, v.y, v.z);
  }
  flat.computeVertexNormals();
  return flat;
}

/** Broken things in a unit cube: x is the long way, y across, z the thickness. */
export const BROKEN = {
  /** A plank or stud, ends snapped into splinters along the grain. */
  board: (seed: number) => deform(new THREE.BoxGeometry(1, 1, 1, 7, 8, 1), seed, (p, r) => {
    const e = Math.abs(p.x) > 0.49, tooth = Math.round((p.y + 0.5) * 8) % 2;
    // Long and short splinters side by side, on a slant.
    if (e) p.x -= Math.sign(p.x) * (tooth * (0.05 + 0.1 * r(2)) + 0.05 * r(4) + 0.06 * (0.5 + p.y * (seed % 2 ? 1 : -1)));
    else if (Math.abs(p.x) > 0.3 && Math.abs(p.y) > 0.4 && r(1) > 0.72) p.y *= 0.62;
    p.z += 0.5 * (p.x * p.x * 4 - 0.4) * (seed % 2 ? 1 : -1);
  }),
  /** Thin sheet: curled, creased, with torn edges. */
  sheet: (seed: number) => {
    const q = new Rng(seed * 91 + 5), a = q.range(-1, 1), curl = q.range(4, 9) * (q.chance(0.5) ? 1 : -1), crease = q.range(-0.25, 0.25), fold = q.range(3, 7);
    return deform(new THREE.BoxGeometry(1, 1, 1, 8, 6, 1), seed, (p, r) => {
      const ex = Math.abs(p.x) > 0.49, ey = Math.abs(p.y) > 0.49, z0 = p.z; p.z = 0; // both faces move as one
      const t = r(1), x = p.x, y = p.y;
      if (ex) p.x -= Math.sign(x) * t * 0.13;
      if (ey) p.y -= Math.sign(y) * r(2) * 0.13;
      if (x * a + y > 0.62) { p.x *= 0.72; p.y *= 0.72; } // a corner gone
      p.z = z0 + curl * (x + a * y * 0.6) ** 2 * 1.5 + fold * Math.abs(x - y * 0.4 - crease) * (a > 0 ? 1 : -1) + (t - 0.5) * 0.9;
    }, false);
  },
  /** A slab of wall or roof, broken along ragged lines. */
  slab: (seed: number) => deform(new THREE.BoxGeometry(1, 1, 1, 6, 5, 1), seed, (p, r) => {
    const x = p.x, y = p.y, z0 = p.z; p.z = 0; const k = Math.sin(x * 11 + seed) * 0.5 + 0.5, j = Math.sin(y * 13 + seed * 2.1) * 0.5 + 0.5;
    if (Math.abs(x) > 0.49) p.x -= Math.sign(x) * (0.02 + 0.2 * j * r(1));
    if (Math.abs(y) > 0.49) p.y -= Math.sign(y) * (0.02 + 0.22 * k * r(2));
    p.z = z0 + (r(3) - 0.5) * 0.25;
  }),
  /** Rubble. */
  chunk: (seed: number) => deform(new THREE.BoxGeometry(1, 1, 1, 2, 2, 2), seed, (p, r) => {
    const l = Math.hypot(p.x, p.y, p.z) || 1, k = 0.55 / l;
    p.lerp(new THREE.Vector3(p.x * k, p.y * k, p.z * k), 0.45);
    p.x += (r(1) - 0.5) * 0.26; p.y += (r(2) - 0.5) * 0.26; p.z += (r(3) - 0.5) * 0.26;
  }),
  /** A pole or pipe, long way up, snapped at both ends. */
  pole: (seed: number) => deform(new THREE.CylinderGeometry(0.5, 0.5, 1, 9, 3), seed, (p, r) => {
    if (Math.abs(p.y) > 0.49 && Math.hypot(p.x, p.z) > 0.1) p.y -= Math.sign(p.y) * r(1) * 0.12;
    p.x += 0.25 * Math.sin(p.y * 3 + seed);
  }),
  /** Domes, tanks and round bushes: stove in and lumpy. */
  ball: (seed: number) => deform(new THREE.IcosahedronGeometry(0.5, 2), seed, (p, r) => {
    const a = 0.5 + 0.5 * Math.sin(p.x * 7 + seed) * Math.sin(p.y * 6 + 1) * Math.sin(p.z * 8 + 2);
    p.multiplyScalar((0.66 + 0.5 * a) * (0.92 + 0.16 * r(1)));
    if (p.y < -0.12) p.y = -0.12 - (p.y + 0.12) * 0.55; // punched in from below
  }),
  cone: (seed: number) => deform(new THREE.ConeGeometry(0.5, 1, 14, 4, true), seed, (p, r) => {
    const low = 0.5 - p.y; p.x *= 1 + (r(1) - 0.5) * 0.3 * low; p.z *= 0.72 + 0.3 * low; p.x += 0.22 * low * Math.sin(p.z * 6 + seed); if (p.y < -0.49) p.y += r(2) * 0.2;
  }),
};
export type Broken = keyof typeof BROKEN;
