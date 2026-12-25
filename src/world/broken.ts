import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hypot, Rng } from '../core/math';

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

/** A flat piece with an irregular outline. The two faces are true; only the break between them is rough. */
function plate(seed: number, n: number, ragged: number, rough: boolean) {
  const R = new Rng(seed * 73 + 11), pts: THREE.Vector2[] = [];
  for (let i = 0; i < n; i++) {
    const a = ((i + R.range(-0.32, 0.32)) / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), box = 0.5 / Math.max(Math.abs(c), Math.abs(s));
    const k = box * (1 - ragged * R.next());
    pts.push(new THREE.Vector2(c * k, s * k));
  }
  const tri = THREE.ShapeUtils.triangulateShape(pts, []), pos: number[] = [], back = pts.map((p) => (rough ? p.clone().multiplyScalar(1 - 0.12 * R.next()) : p));
  const put = (p: THREE.Vector2, z: number) => pos.push(p.x, p.y, z);
  for (const [a, b, c] of tri) { put(pts[a], 0.5); put(pts[b], 0.5); put(pts[c], 0.5); put(back[c], -0.5); put(back[b], -0.5); put(back[a], -0.5); }
  const mid = pts.map((p, i) => (rough ? p.clone().lerp(back[i], 0.5).multiplyScalar(1 + R.range(-0.05, 0.07)) : p));
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    for (const [u, zu, w, zw] of rough ? ([[pts, 0.5, mid, 0], [mid, 0, back, -0.5]] as const) : ([[pts, 0.5, back, -0.5]] as const)) {
      put(u[i], zu); put(w[i], zw); put(w[j], zw);
      put(u[i], zu); put(w[j], zw); put(u[j], zu);
    }
  }
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.computeVertexNormals();
  g.setAttribute('aFace', g.getAttribute('normal').clone());
  return g;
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
  /** A slab of wall or roof: flat faces, and a broken edge all the way round. */
  slab: (seed: number) => plate(seed, 15, 0.3, true),
  /** Glass: a few straight cuts, sharp corners. */
  shard: (seed: number) => plate(seed, 3 + (seed % 3), 0.55, false),
  /** A broken block. Its faces stay flat, so it reads as masonry. */
  chunk: (seed: number) => deform(new THREE.BoxGeometry(1, 1, 1), seed, (p, r) => {
    const big = r(4) > 0.7 ? 0.42 : 0.2;
    p.x -= p.x * 2 * r(1) * big; p.y -= p.y * 2 * r(2) * big; p.z -= p.z * 2 * r(3) * big;
  }),
  /** One brick, a corner or an end knocked off. */
  brick: (seed: number) => deform(new THREE.BoxGeometry(1, 1, 1, 3, 1, 2), seed, (p, r) => {
    if (Math.abs(p.x) > 0.49) p.x -= Math.sign(p.x) * r(1) * (seed % 2 && p.x > 0 ? 0.42 : 0.07);
    p.y *= 1 - r(2) * 0.08; p.z *= 1 - r(3) * 0.1;
  }),
  /** Several bricks still held together, stepped along the courses where it came away. */
  brickwork: (seed: number) => {
    const R = new Rng(seed * 57 + 3), list: THREE.BufferGeometry[] = [], rows = 6, cols = 3, cx = R.range(-0.15, 0.15), cy = R.range(-0.15, 0.15);
    for (let j = 0; j < rows; j++) for (let i = -1; i <= cols; i++) {
      const x = (i + 0.5 + (j % 2 ? 0.25 : -0.25)) / cols - 0.5, y = (j + 0.5) / rows - 0.5;
      if (((x - cx) / 0.52) ** 2 + ((y - cy) / 0.52) ** 2 > R.range(0.72, 1.15)) continue;
      const half = R.chance(0.14) ? 0.55 : 1;
      const g = new THREE.BoxGeometry((0.94 / cols) * half, 0.88 / rows, 1).toNonIndexed();
      g.rotateZ(R.range(-0.025, 0.025)); g.translate(x, y, R.range(-0.05, 0.05));
      list.push(g);
    }
    // The mortar between them, set back a little.
    const m = plate(seed + 9, 14, 0.26, true).scale(0.86, 0.86, 0.8);
    m.deleteAttribute('aFace');
    list.push(m);
    const g = mergeGeometries(list)!;
    g.setAttribute('aFace', g.getAttribute('normal').clone());
    return g;
  },
  /** A sheet-steel box that has been hit: stove in at one corner, sides bowed, edges still there. */
  crate: (seed: number) => {
    const R = new Rng(seed * 31 + 7), c = new THREE.Vector3(R.pick([-0.5, 0.5]), R.range(-0.4, 0.2), R.pick([-0.5, 0.5])), t = R.range(-0.12, 0.12);
    return deform(new THREE.BoxGeometry(1, 1, 1, 6, 6, 6), seed, (p, r) => {
      const d = p.distanceTo(c), k = Math.exp(-d * d * 5), edge = [p.x, p.y, p.z].filter((v) => Math.abs(v) > 0.49).length;
      const x = p.x, y = p.y, z = p.z;
      p.x -= (c.x * 2) * 0.34 * k + (edge < 2 ? x * 0.12 * Math.cos(y * 3) * Math.cos(z * 3) * Number(Math.abs(x) > 0.49) : 0);
      p.z -= (c.z * 2) * 0.34 * k + (edge < 2 ? z * 0.14 * Math.cos(y * 3) * Math.cos(x * 3) * Number(Math.abs(z) > 0.49) : 0);
      p.y -= 0.1 * k * Math.sin(x * 14 + z * 11);
      p.x += t * (y + 0.5) + (r(1) - 0.5) * 0.03 * (0.3 + k * 2); p.z += (r(2) - 0.5) * 0.03 * (0.3 + k * 2);
    });
  },
  /** A pole or pipe, long way up, snapped at both ends. */
  pole: (seed: number) => deform(new THREE.CylinderGeometry(0.5, 0.5, 1, 9, 3), seed, (p, r) => {
    if (Math.abs(p.y) > 0.49 && hypot(p.x, p.z) > 0.1) p.y -= Math.sign(p.y) * r(1) * 0.12;
    p.x += 0.25 * Math.sin(p.y * 3 + seed);
  }),
  /** A bale, a barrel or a small tank: still round, but out of true and worn at the rims. */
  drum: (seed: number) => deform(new THREE.CylinderGeometry(0.5, 0.5, 1, 22, 3), seed, (p, r) => {
    const a = Math.atan2(p.z, p.x), rim = Math.abs(p.y) > 0.49;
    if (hypot(p.x, p.z) < 0.1) return;
    const k = 1 + 0.035 * Math.sin(a * 2 + seed) + 0.018 * Math.sin(a * 5 + p.y * 4) - (rim ? 0.05 + 0.03 * r(1) : 0);
    p.x *= k; p.z *= k;
    if (!rim) p.y += (r(2) - 0.5) * 0.04;
  }, false),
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
