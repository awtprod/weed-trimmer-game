import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rod, THIN } from '../render/fine';

type V = [number, number, number];
const _r = new THREE.Matrix3();
/** Builds coloured, panelled geometry out of hexahedra, tubes and lathes, merged into a single mesh. */
export class Mesher {
  private g: THREE.BufferGeometry[] = [];
  constructor(private div = 1) {}

  private push(g: THREE.BufferGeometry, color: THREE.ColorRepresentation, m?: THREE.Matrix4) {
    let q = g.index ? g.toNonIndexed() : g;
    if (m) q.applyMatrix4(m);
    const c = new THREE.Color(color);
    const n = q.getAttribute('position').count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', q.getAttribute('position'));
    out.setAttribute('normal', q.getAttribute('normal'));
    out.setAttribute('color', new THREE.BufferAttribute(a, 3));
    const core = q.getAttribute('aCore') as THREE.BufferAttribute | undefined;
    if (core) out.setAttribute('aCore', m ? core.applyMatrix3(_r.setFromMatrix4(m)) : core);
    this.g.push(out);
    return this;
  }

  quad(a: V, b: V, c: V, d: V, color: THREE.ColorRepresentation, div = this.div) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), C = new THREE.Vector3(...c), D = new THREE.Vector3(...d);
    const p: number[] = [];
    const at = (u: number, v: number) => A.clone().lerp(B, u).lerp(D.clone().lerp(C, u), v);
    for (let i = 0; i < div; i++)
      for (let j = 0; j < div; j++) {
        const [q, r, s, t] = [at(i / div, j / div), at((i + 1) / div, j / div), at((i + 1) / div, (j + 1) / div), at(i / div, (j + 1) / div)];
        for (const k of [q, r, s, q, s, t]) p.push(k.x, k.y, k.z);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.computeVertexNormals();
    return this.push(g, color);
  }

  /** Hexahedron from a bottom ring and a top ring (each: -x-z, +x-z, +x+z, -x+z). */
  hexa(b: [V, V, V, V], t: [V, V, V, V], color: THREE.ColorRepresentation, div = this.div) {
    this.quad(b[0], b[1], b[2], b[3], color, div);
    this.quad(t[0], t[3], t[2], t[1], color, div);
    this.quad(b[0], t[0], t[1], b[1], color, div);
    this.quad(b[2], t[2], t[3], b[3], color, div);
    this.quad(b[3], t[3], t[0], b[0], color, div);
    this.quad(b[1], t[1], t[2], b[2], color, div);
    return this;
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, color: THREE.ColorRepresentation, r: V = [0, 0, 0]) {
    return this.push(new THREE.BoxGeometry(w, h, d), color, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(1, 1, 1)));
  }
  cyl(x: number, y: number, z: number, r: number, h: number, color: THREE.ColorRepresentation, rot: V = [0, 0, 0], r2 = r, seg = 16) {
    const g = new THREE.CylinderGeometry(r2, r, h, seg);
    return this.push(Math.max(r, r2) < THIN ? rod(g) : g, color, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(1, 1, 1)));
  }
  ball(x: number, y: number, z: number, rx: number, ry: number, rz: number, color: THREE.ColorRepresentation, seg = 14) {
    const g = new THREE.SphereGeometry(1, seg, Math.round(seg * 0.7));
    if (Math.max(rx, ry, rz) < THIN) g.setAttribute('aCore', g.getAttribute('position').clone());
    return this.push(g, color, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(rx, ry, rz)));
  }
  tube(pts: V[], r: number, color: THREE.ColorRepresentation, seg = 8, tension = 0.2) {
    const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), false, 'catmullrom', tension);
    const g = new THREE.TubeGeometry(c, pts.length * 6, r, seg);
    if (r < THIN) g.setAttribute('aCore', new THREE.BufferAttribute((g.getAttribute('normal').array as Float32Array).map((v) => v * r), 3));
    return this.push(g, color);
  }
  /** Square-section bar between two points. */
  beam(a: V, b: V, w: number, h: number, color: THREE.ColorRepresentation) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const m = new THREE.Matrix4().lookAt(A, B, new THREE.Vector3(0, 1, 0.001));
    m.setPosition(A.clone().lerp(B, 0.5));
    const g = new THREE.BoxGeometry(w, h, A.distanceTo(B));
    if (Math.max(w, h) < THIN * 2) g.setAttribute('aCore', new THREE.BufferAttribute((g.getAttribute('position').array as Float32Array).map((v, i) => (i % 3 === 2 ? 0 : v)), 3));
    return this.push(g, color, m);
  }
  torus(x: number, y: number, z: number, R: number, r: number, color: THREE.ColorRepresentation, rot: V = [0, 0, 0], arc = Math.PI * 2) {
    return this.push(new THREE.TorusGeometry(R, r, 8, 28, arc), color, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(1, 1, 1)));
  }
  lathe(pts: [number, number][], color: THREE.ColorRepresentation, m: THREE.Matrix4, seg = 28) {
    return this.push(new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(...p)), seg), color, m);
  }
  bolts(pts: V[], color: THREE.ColorRepresentation = '#5b5e5c', r = 0.018) {
    for (const p of pts) this.push(new THREE.SphereGeometry(r, 5, 4), color, new THREE.Matrix4().makeTranslation(...p));
    return this;
  }
  build() {
    if (this.g.some((g) => g.hasAttribute('aCore'))) for (const g of this.g) if (!g.hasAttribute('aCore')) g.setAttribute('aCore', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3), 3));
    const g = mergeGeometries(this.g);
    this.g = [];
    return g;
  }
}
