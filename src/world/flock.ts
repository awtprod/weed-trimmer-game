import * as THREE from 'three';
import { hypot } from '../core/math';
import { room } from '../render/fine';
import { SUN_R } from './textures';

/** The middle of what the sun's shadow picture shows, and the way to the light. */
export interface Lit { at: THREE.Vector3; from: THREE.Vector3 }

/** Whether any part of something throws a shadow into the round patch that the sun's picture holds: `r` metres about its place, and `up` metres tall. */
export function inSun({ at, from }: Lit, x: number, y: number, z: number, r: number, up = 0) {
  const flat = hypot(from.x, from.z) || 1, dx = x - at.x, dz = z - at.z, half = 0.5 * up * flat;
  // Across as the light sees it, and up from the middle.
  const u = (dx * from.z - dz * from.x) / flat, v = (y - at.y) * flat - ((dx * from.x + dz * from.z) / flat) * from.y + half;
  return hypot(u, Math.max(0, Math.abs(v) - half)) < SUN_R + 3 + r;
}

/** A mesh that is there for the sun only: nothing of it is drawn when the view itself is. */
export function forSun(geo: THREE.BufferGeometry, room: number, count: () => number, map: THREE.Texture | null, depth?: THREE.Material) {
  const m = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ map, colorWrite: false, depthWrite: false }), room);
  m.castShadow = true;
  m.frustumCulled = false;
  if (depth) m.customDepthMaterial = depth;
  m.onBeforeShadow = () => { m.count = count(); };
  m.onBeforeRender = () => { m.count = 0; };
  return m;
}

/** The same mesh once more, with room for things of its own beside what it shares. */
export function share(src: THREE.BufferGeometry) {
  const g = new THREE.BufferGeometry();
  for (const [n, a] of Object.entries(src.attributes)) g.setAttribute(n, a);
  g.setIndex(src.index);
  return g;
}

interface Draw { mesh: THREE.InstancedMesh; ids: Int32Array; n: number; go?: THREE.InstancedBufferAttribute[]; own?: THREE.InstancedBufferAttribute | null }
interface How {
  /** How far off the plainer mesh takes over, and from where on it is too small to see. */
  swap: number; end: number;
  /** How far it reaches from its place, at its own size. */
  r: number;
  /** What differs from one to the next: where it broke, or what colour it is. */
  own: 'cut' | 'tint';
  shadow: boolean; depth?: THREE.Material;
}

/** Loose things of one kind, drawn in one go: in full while they are near, and from a plainer mesh further off. Only those that stand where shadows are throw one. */
export class Flock {
  /** Places in use, each with a thing in it or nothing. */
  n = 0;
  private readonly on: Uint8Array;
  private readonly at: Float32Array;
  private readonly go: Float32Array;
  private readonly spin: Float32Array;
  private readonly own: Float32Array;
  private readonly wide: number;
  private readonly draws: Draw[];
  private readonly next: Int32Array[];
  private news = true;

  constructor(group: THREE.Group, size: number, full: THREE.BufferGeometry, plain: THREE.BufferGeometry, mat: THREE.Material, private how: How) {
    this.on = new Uint8Array(size);
    this.at = new Float32Array(size * 16);
    this.go = new Float32Array(size * 3);
    this.spin = new Float32Array(size * 3);
    this.wide = how.own === 'cut' ? 4 : 3;
    this.own = new Float32Array(size * this.wide);
    const own = (mesh: THREE.InstancedMesh) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(size * this.wide), this.wide).setUsage(THREE.DynamicDrawUsage);
      if (how.own === 'cut') mesh.geometry.setAttribute('aCut', a); else mesh.instanceColor = a;
      return a;
    };
    this.draws = [full, plain].map((g) => {
      const mesh = new THREE.InstancedMesh(share(g), mat, size);
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      return { mesh, ids: new Int32Array(size), n: 0, go: room(mesh.geometry, size), own: own(mesh) };
    });
    if (how.shadow) {
      const d: Draw = { mesh: null!, ids: new Int32Array(size), n: 0 };
      d.mesh = forSun(share(plain), size, () => d.n, (mat as THREE.MeshLambertMaterial).map ?? null, how.depth);
      if (how.own === 'cut') d.own = own(d.mesh);
      this.draws.push(d);
    }
    this.next = this.draws.map(() => new Int32Array(size));
    for (const { mesh } of this.draws) { mesh.visible = false; mesh.count = 0; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); group.add(mesh); }
  }

  /** Puts something in a place, or moves it. `go` and `spin` say how fast, for the steady picture. */
  put(i: number, m: THREE.Matrix4, go?: THREE.Vector3, spin?: THREE.Vector3) {
    m.toArray(this.at, i * 16);
    (go ?? ZERO).toArray(this.go, i * 3);
    (spin ?? ZERO).toArray(this.spin, i * 3);
    this.on[i] = 1;
    this.n = Math.max(this.n, i + 1);
    this.news = true;
  }
  hide(i: number) {
    if (!this.on[i]) return;
    this.on[i] = 0;
    this.news = true;
  }
  cut(i: number, v: THREE.Vector4) { v.toArray(this.own, i * 4); this.news = true; }
  tint(i: number, c: THREE.Color) { c.toArray(this.own, i * 3); this.news = true; }
  clear() {
    this.on.fill(0);
    this.n = 0;
    this.news = true;
  }

  /** The places of the nearest few and the square of how wide each is, a little more than its own size. */
  nearest(cam: THREE.Vector3, out: THREE.Vector3[]) {
    const { at, on } = this, far = (v: THREE.Vector3) => (v.z ? hypot(v.x - cam.x, v.y - cam.z) : 1e9);
    for (const v of out) v.set(0, 0, 0);
    for (let i = 0; i < this.n; i++) {
      if (!on[i]) continue;
      const o = i * 16, w = 1.15 * hypot(at[o], at[o + 1], at[o + 2]);
      let k = out.length - 1;
      if (hypot(at[o + 12] - cam.x, at[o + 14] - cam.z) >= far(out[k])) continue;
      for (; k > 0 && hypot(at[o + 12] - cam.x, at[o + 14] - cam.z) < far(out[k - 1]); k--) out[k].copy(out[k - 1]);
      out[k].set(at[o + 12], at[o + 14], w * w);
    }
  }

  /** Sorts them for the next picture. Nothing is sent anywhere unless something has moved or changed sides. */
  arrange(cam: THREE.Vector3, lit?: Lit) {
    const { on, at, draws, next, how, news } = this, count = COUNT;
    if (!this.n && !news) return;
    count[0] = count[1] = count[2] = 0;
    for (let i = 0; i < this.n; i++) {
      if (!on[i]) continue;
      const o = i * 16, x = at[o + 12], z = at[o + 14], d = hypot(x - cam.x, z - cam.z);
      if (d < how.end) { const k = d < how.swap ? 0 : 1; next[k][count[k]++] = i; }
      if (draws.length > 2 && lit && inSun(lit, x, at[o + 13], z, how.r * hypot(at[o], at[o + 1], at[o + 2]))) next[2][count[2]++] = i;
    }
    this.news = false;
    for (let k = 0; k < draws.length; k++) {
      const D = draws[k], ids = next[k], n = count[k];
      let same = !news && n === D.n;
      for (let i = 0; same && i < n; i++) same = ids[i] === D.ids[i];
      if (same) continue;
      next[k] = D.ids;
      D.ids = ids;
      D.n = n;
      D.mesh.visible = n > 0;
      if (k < 2) D.mesh.count = n;
      if (!n) continue;
      this.fill(D.mesh.instanceMatrix, at, 16, ids, n);
      if (D.own) this.fill(D.own, this.own, this.wide, ids, n);
      if (D.go) { this.fill(D.go[0], this.go, 3, ids, n); this.fill(D.go[1], this.spin, 3, ids, n); }
    }
  }
  private fill(a: THREE.InstancedBufferAttribute, from: Float32Array, w: number, ids: Int32Array, n: number) {
    const to = a.array as Float32Array;
    for (let i = 0; i < n; i++) for (let e = 0, p = i * w, q = ids[i] * w; e < w; e++) to[p + e] = from[q + e];
    a.clearUpdateRanges();
    a.addUpdateRange(0, n * w);
    a.needsUpdate = true;
  }
}
const ZERO = new THREE.Vector3(), COUNT = [0, 0, 0];
