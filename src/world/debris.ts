import * as THREE from 'three';
import { clamp, hypot } from '../core/math';
import { room } from '../render/fine';
import { U, leanAt } from '../storm/shared';
import { Land } from './land';
import { BROKEN, Broken } from './broken';
import { GEO, Part, Prim } from './parts';
import { Tex } from './textures';

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _w = new THREE.Vector3();
const _t = new THREE.Quaternion();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();

/**
 * Full 3-D storm wind at a point, from published measurements: see docs/physics.md for each number and its source.
 * Counter-clockwise swirl that falls off outside the core as r^-0.67, strongest five metres up; shallow inflow; an updraft that starts from
 * nothing at the ground; the storm's own travel added on, which makes its right side the strong one; and, in the ones that have them,
 * suction vortices going round near the edge of the core, each a small tornado of its own.
 */
export function windAt(x: number, y: number, z: number, out: THREE.Vector3) {
  const p = U.uTPos.value;
  const R = U.uTR.value;
  const V = U.uTV.value;
  out.set(U.uWind.value.x + U.uGust.value.x, 0, U.uWind.value.y + U.uGust.value.y);
  if (R.w < 0.02) return out;
  const h = Math.max(0, y - p.y);
  const k = leanAt(clamp(h / R.z, 0, 1));
  const dx = x - p.x - U.uTTop.value.x * k;
  const dz = z - p.z - U.uTTop.value.y * k;
  const r = hypot(dx, dz) + 0.01;
  // The core widens going up, about 16 degrees off vertical.
  const r0 = R.x * 1.4 + 12, rc = r0 + 0.28 * h;
  const v = (r < rc ? r / rc : Math.pow(rc / r, 0.67)) * R.w;
  const s = V.y * (h < 5 ? Math.pow(Math.max(h, 0.3) / 5, 1 / 7) : 0.8 + 0.2 * Math.exp((5 - h) / 4.8));
  // In a wide one the air sinks down the middle, spreads out along the ground and meets the inflow two thirds of the way to the strongest wind. It goes up there.
  const q = r / rc, wide = clamp((r0 - 80) / 60, 0, 1);
  const meet = 1 - wide * (1 - clamp((q - 0.65) / 0.3, -0.8, 1));
  const inn = s * (0.03 + 0.12 * Math.exp(-Math.max(0, h - 8) / (6 + 14 * wide))) * meet * V.z;
  out.x += (dz / r) * s * v - (dx / r) * inn * v + U.uTMove.value.x * v;
  out.z += (-dx / r) * s * v - (dz / r) * inn * v + U.uTMove.value.y * v;
  // Weak at the ground, strong aloft, and it takes longer to get going in a big one.
  const ring = Math.exp(-(((q - 0.85 - 0.1 * wide) / (0.6 - 0.2 * wide)) ** 2)), sink = wide * Math.exp(-((q / 0.45) ** 2));
  out.y += V.y * R.w * (1 - Math.exp(-h / (7 + r0 * 0.25))) * (0.62 * ring * (1 - sink) - 0.42 * sink);
  if (U.uTRot.value.w > 0.01 && r < rc * 1.7) {
    // Each one turns the same way with up to two fifths of the parent's speed on top, half of that within a quarter of its radius, and loses half by 500 m up.
    const a0 = V.y * 0.42 * R.w * Math.exp(-h / 720), lift = 1 - Math.exp(-h / 4);
    for (const c of U.uSub.value) {
      if (c.w < 0.02) continue;
      const cx = dx - c.x, cz = dz - c.y, l = hypot(cx, cz) + 0.01, g = l / (c.z * (1 + h / 300));
      if (g > 5) continue;
      const a = a0 * c.w, f = a * (g < 1 ? g / (0.25 + 0.75 * g) : Math.exp((1 - g) * 0.5) / g), i = h < 10 ? 0.25 * f : 0;
      out.x += (cz / l) * f - (cx / l) * i;
      out.z += (-cx / l) * f - (cz / l) * i;
      out.y += a * 0.9 * lift * Math.exp(-((g / 0.5) ** 2));
    }
  }
  return out;
}

export interface Piece {
  on: boolean;
  prim: Prim;
  slot: number;
  p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; w: THREE.Vector3; s: THREE.Vector3;
  r: number;
  /** Pull of the wind for its weight, 0.6 x drag coefficient x area / mass: big light sheets fly, posts drop. */
  drag: number;
  mass: number;
  age: number;
  rest: number;
  hitCar: number;
}

/** What a loose piece is drawn as. A box that comes off a building is never still a box: it is a snapped board, a bent sheet, a slab of wall or rubble. */
type Form = Broken | 'prism' | 'tyre' | 'rim';
const FORMS: Record<Form, { n: number; kinds: number }> = { board: { n: 340, kinds: 3 }, sheet: { n: 240, kinds: 3 }, slab: { n: 200, kinds: 2 }, chunk: { n: 170, kinds: 3 }, shard: { n: 260, kinds: 3 }, brick: { n: 260, kinds: 2 }, brickwork: { n: 60, kinds: 3 }, crate: { n: 40, kinds: 2 }, pole: { n: 160, kinds: 2 }, drum: { n: 60, kinds: 1 }, prism: { n: 90, kinds: 1 }, ball: { n: 60, kinds: 1 }, cone: { n: 60, kinds: 1 }, tyre: { n: 36, kinds: 1 }, rim: { n: 24, kinds: 1 } };
interface Pool { mesh: THREE.InstancedMesh; list: Piece[]; next: number; used: number; surf: THREE.InstancedBufferAttribute; go: THREE.InstancedBufferAttribute; spin: THREE.InstancedBufferAttribute }
const AX = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];

/** Pieces that have come loose. Integrated on the CPU, drawn instanced, recycled oldest first. */
export class Debris {
  readonly group = new THREE.Group();
  readonly pieces: Piece[] = [];
  private pools = {} as Record<Form, Pool[]>;
  private readonly poolList: Pool[] = [];
  private turnOf = 0;
  private activeCount = 0;

  /** The truck, so rubble lands on it and gets shoved aside. */
  readonly body = { x: 0, y: -999, z: 0, s: 0, c: 1, vx: 0, vz: 0 };

  constructor(private land: Land, mat: THREE.Material) {
    const mk = (prim: Piece['prim'], slot: number): Piece => ({
      on: false, prim, slot, p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), s: new THREE.Vector3(1, 1, 1),
      r: 1, drag: 1, mass: 1, age: 0, rest: 0, hitCar: 0,
    });
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const form of Object.keys(FORMS) as Form[]) for (let kind = 0; kind < FORMS[form].kinds; kind++) {
      const { n } = FORMS[form], prim: Prim = form === 'pole' || form === 'drum' ? 'cyl' : form in GEO ? (form as Prim) : 'box';
      const geo = form in BROKEN ? BROKEN[form as Broken](kind + 1) : GEO[prim].clone();
      const surf = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
      geo.setAttribute('iSurf', surf);
      const [go, turn] = room(geo, n);
      const mesh = new THREE.InstancedMesh(geo, mat, n);
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.visible = false;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const list: Piece[] = [];
      for (let i = 0; i < n; i++) {
        list.push(mk(prim, i));
        mesh.setMatrixAt(i, zero);
        mesh.setColorAt(i, new THREE.Color(1, 1, 1));
      }
      this.pieces.push(...list);
      const pool: Pool = { mesh, list, next: 0, used: 0, surf, go, spin: turn };
      (this.pools[form] ??= []).push(pool);
      this.poolList.push(pool);
      this.group.add(mesh);
    }
  }

  spawn(p: Part, vel: THREE.Vector3, spin = 4, as?: Broken): void {
    if (p.prim === 'cyl' && p.size.x > 2.2 && p.tex !== Tex.Hay) return this.peel(p, vel, spin);
    const size = [p.size.x, p.size.y, p.size.z], by = [0, 1, 2].sort((a, b) => size[b] - size[a]);
    let form: Form = p.prim === 'cyl' ? (p.size.x > 0.5 && p.tex !== Tex.Bark ? 'drum' : 'pole') : p.prim === 'rock' ? 'chunk' : (p.prim as Form);
    _t.identity();
    if (p.prim === 'box') {
      const [l, m, t] = by.map((i) => size[i]);
      form = m > t * 3.2 ? (t < 0.09 && m > 0.35 ? 'sheet' : l > m * 3.4 ? 'board' : 'slab') : l > m * 2.6 ? 'board' : (p.tex === Tex.Plain || p.tex === Tex.Corrugated || p.tex === Tex.Rust || p.tex >= Tex.Door) && t > 0.22 ? 'crate' : 'chunk';
      if (as) form = as;
      // Turned so the grain runs the long way and the thickness is where the shape expects it. Windows and doors stay upright.
      if (p.tex >= 12 && by[2] !== 1) by[0] = 2 - by[2], by[1] = 1;
      _m.makeBasis(_x.copy(AX[by[0]]), _y.copy(AX[by[1]]), _z.crossVectors(AX[by[0]], AX[by[1]]));
      _t.setFromRotationMatrix(_m);
    } else by.splice(0, 3, 0, 1, 2);
    const kinds = this.pools[form], pool = kinds[this.turnOf++ % kinds.length];
    const d = pool.list[pool.next];
    pool.next = (pool.next + 1) % pool.list.length;
    if (!d.on) this.activeCount++;
    pool.used = Math.max(pool.used, d.slot + 1);
    d.on = true;
    d.age = d.rest = d.hitCar = 0;
    d.p.copy(p.pos);
    d.q.copy(p.quat).multiply(_t);
    d.s.set(size[by[0]], size[by[1]], size[by[2]]);
    d.v.copy(vel);
    d.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(spin * 2);
    const dims = [p.size.x, p.size.y, p.size.z].sort((a, b) => a - b);
    d.r = Math.max(0.02, dims[0] * 0.5 + Math.min(0.2, dims[1] * 0.1));
    const vol = Math.max(0.004, dims[0] * dims[1] * dims[2]);
    d.mass = clamp(vol * 320, 1.5, 4000);
    d.drag = clamp((0.72 * dims[1] * dims[2]) / d.mass, 0.0015, 0.06);
    pool.surf.setXY(d.slot, p.tex, p.emis * 0.3);
    pool.surf.needsUpdate = true;
    pool.mesh.setColorAt(d.slot, p.color);
    pool.mesh.instanceColor!.needsUpdate = true;
  }
  /** A bin or a tower is a skin with nothing in it. It opens up along its seams into curved sheets; nobody ever saw one fly by as a round lid. */
  private peel(p: Part, vel: THREE.Vector3, spin: number) {
    const D = p.size.x, H = p.size.y, R = Math.random, floor = H < 0.4 && D > 8, hoop = H < 0.4 && !floor, heavy = p.tex === Tex.Concrete;
    const n = clamp(Math.round((Math.PI * D) / (heavy ? 3 : 2.3)), 4, 9), rows = clamp(Math.round(H / 3), 1, 3), way = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < n; i++) for (let j = 0; j < rows; j++) {
      const a = ((i + R() * 0.3) / n) * Math.PI * 2, r = floor ? D * (0.1 + 0.32 * R()) : D / 2, long = ((Math.PI * D) / n) * (hoop ? 0.5 + 0.5 * R() : 0.86 + 0.14 * R());
      const size = floor ? new THREE.Vector3(1.6 + 2 * R(), H * 0.3, 1.4 + 1.4 * R()) : new THREE.Vector3(long, H / rows, hoop ? 0.05 : heavy ? 0.24 : 0.045);
      way.set(Math.cos(a), 0, Math.sin(a));
      const pos = way.clone().multiplyScalar(r).setY(((j + 0.5) / rows - 0.5) * H).applyQuaternion(p.quat).add(p.pos), v = way.applyQuaternion(p.quat).multiplyScalar(1.5 + 3 * R()).addScaledVector(vel, 0.75 + 0.5 * R());
      v.y += 2.5 * R();
      this.spawn({ ...p, prim: 'box', pos, quat: p.quat.clone().multiply(new THREE.Quaternion().setFromAxisAngle(up, Math.atan2(-Math.cos(a), -Math.sin(a)))), size }, v, spin);
    }
  }

  clear() {
    this.activeCount = 0;
    for (const d of this.pieces) d.on = false;
    for (let i = 0; i < this.poolList.length; i++) {
      const pool = this.poolList[i];
      pool.next = pool.used = 0;
      pool.mesh.count = 0;
      pool.mesh.visible = false;
      pool.mesh.castShadow = false;
    }
  }

  update(dt: number) {
    if (this.activeCount === 0) return;
    const tp = U.uTPos.value;
    const b = this.body;
    for (const d of this.pieces) {
      if (!d.on) continue;
      const bx = d.p.x - b.x, bz = d.p.z - b.z;
      if (bx * bx + bz * bz < 12 && Math.abs(d.p.y - b.y) < 1.6) {
        const lx = bx * b.c - bz * b.s, lz = bx * b.s + bz * b.c;
        if (Math.abs(lx) < 1.25 + d.r && Math.abs(lz) < 3.05 + d.r && d.p.y < b.y + 1 + d.r) {
          const sp = hypot(b.vx, b.vz);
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
      const k = Math.min(0.9 / dt, d.drag * sp);
      // A tumbling sheet lifts as well as drags, now up, now down, and up more than down off the ground.
      const lift = k * hypot(rel.x, rel.z) * (0.25 + 0.45 * Math.sin(d.age * (2 + (d.slot % 5)) + d.slot));
      d.v.addScaledVector(rel, k * dt);
      d.v.y += lift * dt;
      d.v.y -= 9.8 * dt;
      d.p.addScaledVector(d.v, dt);
      // Roads stand a little above the ground they cross. Working that out takes longer, so only for what is about to land.
      let g = this.land.terrain(d.p.x, d.p.z) + d.r;
      if (d.p.y < g + 0.5) g = this.land.ground(d.p.x, d.p.z) + d.r;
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
      // Flat things end up lying flat.
      if (d.p.y <= g && d.s.z < 0.4 * Math.min(d.s.x, d.s.y)) {
        const n = _v.set(0, 0, 1).applyQuaternion(d.q), up = n.y < 0 ? -1 : 1, lie = Math.acos(Math.min(1, Math.abs(n.y)));
        if (lie > 0.02) d.q.premultiply(_q.setFromAxisAngle(_x.set(-n.z * up, 0, n.x * up).normalize(), Math.min(lie, 5 * dt))).normalize();
      }
      const wl = d.w.length();
      if (wl > 0.01) d.q.premultiply(_q.setFromAxisAngle(_v.copy(d.w).divideScalar(wl), Math.min(wl, 14) * dt)).normalize();
      if (d.p.y > tp.y + U.uTR.value.z * 0.85) d.drag *= Math.exp(-dt);
    }
    this.flush();
  }

  /** Wakes settled pieces when the vortex comes back over them. */
  wake() {
    if (this.activeCount === 0) return;
    const tp = U.uTPos.value;
    const r = U.uTR.value.x * 1.6 + 25;
    for (const d of this.pieces)
      if (d.on && d.rest > 1.2 && hypot(d.p.x - tp.x, d.p.z - tp.z) < r) {
        d.rest = 0;
        d.v.y += 3;
      }
  }

  private flush() {
    const bx = this.body.x, bz = this.body.z;
    for (let p = 0; p < this.poolList.length; p++) {
      const { mesh, list, used, go, spin } = this.poolList[p];
      mesh.count = used;
      mesh.visible = used > 0;
      if (used === 0) {
        mesh.castShadow = false;
        continue;
      }
      let dirty = false, near = false;
      for (let i = 0; i < used; i++) {
        const d = list[i];
        if (!d.on) continue;
        if (!near) {
          const dx = d.p.x - bx, dz = d.p.z - bz;
          if (dx * dx + dz * dz < 95 * 95) near = true;
        }
        // Once settled it is left alone, with one last word that it is standing still.
        if (d.rest > 1.2 && go.getX(d.slot) === 0) continue;
        mesh.setMatrixAt(d.slot, _m.compose(d.p, d.q, d.s));
        if (d.rest > 1.2) go.setXYZ(d.slot, 0, 0, 0), spin.setXYZ(d.slot, 0, 0, 0);
        else { const k = Math.min(1, 14 / (d.w.length() + 1e-6)); go.setXYZ(d.slot, d.v.x || 1e-9, d.v.y, d.v.z); spin.setXYZ(d.slot, d.w.x * k, d.w.y * k, d.w.z * k); }
        dirty = true;
      }
      mesh.castShadow = near;
      if (dirty) {
        const im = mesh.instanceMatrix;
        im.clearUpdateRanges(); im.addUpdateRange(0, used * 16); im.needsUpdate = true;
        go.clearUpdateRanges(); go.addUpdateRange(0, used * 3); go.needsUpdate = true;
        spin.clearUpdateRanges(); spin.addUpdateRange(0, used * 3); spin.needsUpdate = true;
      }
    }
  }
}
