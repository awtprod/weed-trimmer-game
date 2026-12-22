import * as THREE from 'three';
import { clamp } from '../core/math';
import { U } from '../storm/shared';
import { Land } from './land';
import { GEO, Part, Prim, PRIMS } from './parts';
import type { Tree } from './flora';

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _w = new THREE.Vector3();

/** Full 3-D storm wind at a point: ambient, swirl, inflow and updraft. */
export function windAt(x: number, y: number, z: number, out: THREE.Vector3) {
  const p = U.uTPos.value;
  const R = U.uTR.value;
  out.set(U.uWind.value.x, 0, U.uWind.value.y);
  if (R.w < 0.02) return out;
  const h = Math.max(0, y - p.y);
  const k = Math.pow(clamp(h / R.z, 0, 1), 1.4);
  const dx = x - p.x - U.uTTop.value.x * k;
  const dz = z - p.z - U.uTTop.value.y * k;
  const r = Math.hypot(dx, dz) + 0.01;
  const rc = R.x * 1.4 + 12;
  const v = (r < rc ? r / rc : Math.pow(rc / r, 0.75)) * R.w;
  const s = 70 + rc * 0.35;
  out.x += (-dz / r) * s * v - (dx / r) * 30 * v;
  out.z += (dx / r) * s * v - (dz / r) * 30 * v;
  out.y += r < rc * 2.4 ? 46 * R.w * (1 - (r / (rc * 2.4)) ** 2) : 0;
  return out;
}

export interface Piece {
  on: boolean;
  prim: Prim | 'tree';
  slot: number;
  p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; w: THREE.Vector3; s: THREE.Vector3;
  r: number;
  /** Drag factor: big light sheets fly, posts drop. */
  drag: number;
  mass: number;
  age: number;
  rest: number;
  hitCar: number;
}

const CAP: Record<Prim, number> = { box: 1100, cyl: 260, prism: 90, ball: 60, cone: 60 };

/** Pieces that have come loose. Integrated on the CPU, drawn instanced, recycled oldest first. */
export class Debris {
  readonly group = new THREE.Group();
  readonly pieces: Piece[] = [];
  private pools = {} as Record<Prim, { mesh: THREE.InstancedMesh; list: Piece[]; next: number; surf: THREE.InstancedBufferAttribute }>;
  private trees: { mesh: THREE.InstancedMesh; list: Piece[]; next: number }[] = [];

  /** The truck, so rubble lands on it and gets shoved aside. */
  readonly body = { x: 0, y: -999, z: 0, s: 0, c: 1, vx: 0, vz: 0 };

  constructor(private land: Land, mat: THREE.Material, treeGeo: THREE.BufferGeometry[], treeMat: THREE.Material[]) {
    const mk = (prim: Piece['prim'], slot: number): Piece => ({
      on: false, prim, slot, p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1),
      r: 1, drag: 1, mass: 1, age: 0, rest: 0, hitCar: 0,
    });
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const prim of PRIMS) {
      const n = CAP[prim];
      const geo = GEO[prim].clone();
      const surf = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
      geo.setAttribute('iSurf', surf);
      const mesh = new THREE.InstancedMesh(geo, mat, n);
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      const list: Piece[] = [];
      for (let i = 0; i < n; i++) {
        list.push(mk(prim, i));
        mesh.setMatrixAt(i, zero);
        mesh.setColorAt(i, new THREE.Color(1, 1, 1));
      }
      this.pieces.push(...list);
      this.pools[prim] = { mesh, list, next: 0, surf };
      this.group.add(mesh);
    }
    treeGeo.forEach((g, k) => {
      const mesh = new THREE.InstancedMesh(g, treeMat[k], 10);
      mesh.frustumCulled = false;
      const list: Piece[] = [];
      for (let i = 0; i < 10; i++) {
        list.push(mk('tree', i));
        mesh.setMatrixAt(i, zero);
      }
      this.pieces.push(...list);
      this.trees.push({ mesh, list, next: 0 });
      this.group.add(mesh);
    });
  }

  spawn(p: Part, vel: THREE.Vector3, spin = 4) {
    const pool = this.pools[p.prim];
    const d = pool.list[pool.next];
    pool.next = (pool.next + 1) % pool.list.length;
    d.on = true;
    d.age = d.rest = d.hitCar = 0;
    d.p.copy(p.pos);
    d.q.copy(p.quat);
    d.s.copy(p.size);
    d.v.copy(vel);
    d.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(spin * 2);
    const dims = [p.size.x, p.size.y, p.size.z].sort((a, b) => a - b);
    d.r = Math.max(0.12, dims[0] * 0.5 + dims[1] * 0.12);
    const vol = Math.max(0.004, dims[0] * dims[1] * dims[2]);
    d.mass = clamp(vol * 320, 1.5, 4000);
    d.drag = clamp((dims[1] * dims[2]) / (d.mass * 0.07 + 2.2), 0.08, 1.7);
    pool.surf.setXY(d.slot, p.tex, p.emis * 0.3);
    pool.surf.needsUpdate = true;
    pool.mesh.setColorAt(d.slot, p.color);
    pool.mesh.instanceColor!.needsUpdate = true;
    return d;
  }

  spawnTree(t: Tree) {
    const pool = this.trees[t.model];
    const d = pool.list[pool.next];
    pool.next = (pool.next + 1) % pool.list.length;
    d.on = true;
    d.age = d.rest = d.hitCar = 0;
    d.p.set(t.x, t.y + 0.3, t.z);
    d.q.setFromAxisAngle(_v.set(0, 1, 0), t.rot);
    d.s.set(t.s, t.s, t.s);
    windAt(t.x, t.y + 6, t.z, d.v).multiplyScalar(0.25);
    d.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(2.6);
    d.r = 0.9;
    d.mass = 900;
    d.drag = 0.55;
    return d;
  }

  clear() {
    for (const d of this.pieces) d.on = false;
    this.flush(true);
  }

  update(dt: number) {
    const tp = U.uTPos.value;
    const b = this.body;
    for (const d of this.pieces) {
      if (!d.on) continue;
      const bx = d.p.x - b.x, bz = d.p.z - b.z;
      if (bx * bx + bz * bz < 12 && Math.abs(d.p.y - b.y) < 1.6) {
        const lx = bx * b.c - bz * b.s, lz = bx * b.s + bz * b.c;
        if (Math.abs(lx) < 1.25 + d.r && Math.abs(lz) < 3.05 + d.r && d.p.y < b.y + 1 + d.r) {
          const sp = Math.hypot(b.vx, b.vz);
          if (d.p.y > b.y + 0.55) {
            // On the roof: ride along, then slide off.
            d.p.y = b.y + 1 + d.r;
            d.v.set(d.v.x * 0.9 + b.vx * 0.08 + Math.sign(lx || 1) * b.c * 0.25, Math.max(0.2, -d.v.y * 0.15), d.v.z * 0.9 + b.vz * 0.08 - Math.sign(lx || 1) * b.s * 0.25);
          } else if (sp > 0.6) {
            const out = Math.sign(lx || Math.random() - 0.5) * (1 + sp * 0.22);
            d.v.set(b.vx * 0.75 + b.c * out, 0.6 + Math.random() * sp * 0.12, b.vz * 0.75 - b.s * out);
            d.w.set(bz, Math.random() - 0.5, -bx).multiplyScalar(1.2);
          }
          d.rest = 0;
        }
      }
      if (d.rest > 1.2) continue;
      d.age += dt;
      windAt(d.p.x, d.p.y, d.p.z, _w);
      const rel = _v.copy(_w).sub(d.v);
      const sp = rel.length();
      // Quadratic drag, clamped so a step can never overshoot the wind itself.
      const k = Math.min(0.9 / dt, d.drag * 0.045 * sp);
      d.v.addScaledVector(rel, k * dt);
      d.v.y -= 9.8 * dt;
      d.p.addScaledVector(d.v, dt);
      const g = this.land.terrain(d.p.x, d.p.z) + d.r;
      if (d.p.y < g) {
        d.p.y = g;
        const hard = -d.v.y;
        if (d.v.y < 0) d.v.y *= -0.28;
        const f = Math.exp(-3.2 * dt);
        d.v.x *= f;
        d.v.z *= f;
        d.w.multiplyScalar(Math.exp(-2.4 * dt));
        if (hard > 4) d.w.set(d.v.z * 0.5 + Math.random() - 0.5, (Math.random() - 0.5) * 3, -d.v.x * 0.5 + Math.random() - 0.5);
        if (d.v.lengthSq() < 0.3) d.rest += dt;
        else d.rest = 0;
      }
      const wl = d.w.length();
      if (wl > 0.01) d.q.premultiply(_q.setFromAxisAngle(_v.copy(d.w).divideScalar(wl), Math.min(wl, 14) * dt)).normalize();
      if (d.p.y > tp.y + U.uTR.value.z * 0.85) d.drag *= Math.exp(-dt);
    }
    this.flush(false);
  }

  /** Wakes settled pieces when the vortex comes back over them. */
  wake() {
    const tp = U.uTPos.value;
    const r = U.uTR.value.x * 1.6 + 25;
    for (const d of this.pieces)
      if (d.on && d.rest > 1.2 && Math.hypot(d.p.x - tp.x, d.p.z - tp.z) < r) {
        d.rest = 0;
        d.v.y += 3;
      }
  }

  private flush(all: boolean) {
    const write = (mesh: THREE.InstancedMesh, list: Piece[]) => {
      let dirty = false;
      for (const d of list) {
        if (!all && (!d.on || d.rest > 1.3)) continue;
        if (d.on) mesh.setMatrixAt(d.slot, _m.compose(d.p, d.q, d.s));
        else mesh.setMatrixAt(d.slot, _m.makeScale(0, 0, 0));
        dirty = true;
      }
      if (dirty) mesh.instanceMatrix.needsUpdate = true;
    };
    for (const k of PRIMS) write(this.pools[k].mesh, this.pools[k].list);
    for (const t of this.trees) {
      write(t.mesh, t.list);
      t.mesh.visible = t.list.some((d) => d.on);
    }
  }
}
