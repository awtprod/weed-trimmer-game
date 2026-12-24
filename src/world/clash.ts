import * as THREE from 'three';
import { clamp } from '../core/math';

/** What a falling trunk can lie against: the closest places on two trunks, and on a trunk and a slab of building. */

/** Something flat-sided that stands: a wall, a slab of roof, a parked trailer. `x`, `y` and `z` are its own axes, `h` half its size along each. */
export interface Block { c: THREE.Vector3; x: THREE.Vector3; y: THREE.Vector3; z: THREE.Vector3; h: THREE.Vector3; r: number; on: () => boolean }
export function block(c: THREE.Vector3, q: THREE.Quaternion, hx: number, hy: number, hz: number, on: () => boolean): Block {
  return { c, x: new THREE.Vector3(1, 0, 0).applyQuaternion(q), y: new THREE.Vector3(0, 1, 0).applyQuaternion(q), z: new THREE.Vector3(0, 0, 1).applyQuaternion(q), h: new THREE.Vector3(hx, hy, hz), r: Math.hypot(hx, hy, hz), on };
}

const _d = new THREE.Vector3(), _p = new THREE.Vector3();

/** How far along each of two straight pieces they come closest: the first starts at `a` and covers `u`, the second starts at `b` and covers `v`. */
export const near = { s: 0, t: 0 };
export function nearest(a: THREE.Vector3, u: THREE.Vector3, b: THREE.Vector3, v: THREE.Vector3) {
  _d.subVectors(a, b);
  const uu = u.lengthSq(), vv = v.lengthSq(), uv = u.dot(v), ud = u.dot(_d), vd = v.dot(_d), den = uu * vv - uv * uv;
  let s = den > 1e-6 * uu * vv ? clamp((uv * vd - ud * vv) / den, 0, 1) : 0.5, t = vv > 1e-9 ? (uv * s + vd) / vv : 0;
  if (t < 0 || t > 1) {
    t = clamp(t, 0, 1);
    s = uu > 1e-9 ? clamp((uv * t - ud) / uu, 0, 1) : 0;
  }
  near.s = s;
  near.t = t;
}

/** Metres from a point to the outside of a block, below 0 inside it. `n`, if given, is set to the way out. */
export function clear(b: Block, p: THREE.Vector3, n?: THREE.Vector3) {
  _p.subVectors(p, b.c);
  const x = _p.dot(b.x), y = _p.dot(b.y), z = _p.dot(b.z), ox = Math.abs(x) - b.h.x, oy = Math.abs(y) - b.h.y, oz = Math.abs(z) - b.h.z, m = Math.max(ox, oy, oz);
  if (m <= 0) {
    if (n) {
      if (m === ox) n.copy(b.x).multiplyScalar(Math.sign(x) || 1);
      else if (m === oy) n.copy(b.y).multiplyScalar(Math.sign(y) || 1);
      else n.copy(b.z).multiplyScalar(Math.sign(z) || 1);
    }
    return m;
  }
  const ex = Math.max(0, ox) * Math.sign(x), ey = Math.max(0, oy) * Math.sign(y), ez = Math.max(0, oz) * Math.sign(z), d = Math.sqrt(ex * ex + ey * ey + ez * ez);
  if (n) n.set(0, 0, 0).addScaledVector(b.x, ex / d).addScaledVector(b.y, ey / d).addScaledVector(b.z, ez / d);
  return d;
}

/** Where along a straight piece it is deepest in a block (or closest to it). The distance only ever has one dip along a line, so it can be halved in on. */
export function deepest(b: Block, a: THREE.Vector3, u: THREE.Vector3) {
  let lo = 0, hi = 1;
  for (let i = 0; i < 13; i++) {
    const m1 = lo + (hi - lo) * 0.38, m2 = hi - (hi - lo) * 0.38;
    if (clear(b, _d.copy(a).addScaledVector(u, m1)) < clear(b, _d.copy(a).addScaledVector(u, m2))) hi = m2; else lo = m1;
  }
  return (lo + hi) / 2;
}
