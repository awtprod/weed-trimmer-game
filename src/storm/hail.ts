import * as THREE from 'three';
import { hypot } from '../core/math';
import { followed } from '../render/fine';
import { U } from './shared';

const MAX = 420, REACH = 26;
interface Stone { on: boolean; still: boolean; r: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; ax: number; az: number; spin: number; age: number; sx: number; sy: number }
export interface Target { inv: THREE.Matrix4; world: THREE.Matrix4; vx: number; vz: number }

/** How fast a stone of this size falls, m/s. */
export const fallSpeed = (cm: number) => 8.39 * cm ** 0.67;

/** One frozen lump: a round core with the knobs that grow on big stones, milky in places and clear in others. */
function lump() {
  const g = new THREE.IcosahedronGeometry(1, 2), p = g.getAttribute('position'), col = new Float32Array(p.count * 3), v = new THREE.Vector3();
  const knobs = Array.from({ length: 15 }, (_, i) => { const y = 1 - (2 * (i + 0.5)) / 15, a = i * 2.39996 + 0.7 * Math.sin(i * 5.1), r = Math.sqrt(1 - y * y); return new THREE.Vector4(r * Math.cos(a), y, r * Math.sin(a), 0.12 + 0.2 * Math.abs(Math.sin(i * 12.99))); });
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let h = 0.86, k = 0;
    for (const q of knobs) { const d = v.x * q.x + v.y * q.y + v.z * q.z, b = Math.exp((d - 1) * 17); h += q.w * b; k = Math.max(k, b); }
    h += 0.03 * Math.sin(v.x * 9 + v.y * 4) * Math.sin(v.z * 8 + 1);
    p.setXYZ(i, v.x * h, v.y * h * 0.86, v.z * h);
    const c = 0.72 + 0.28 * k;
    col.set([c * 0.95, c * 0.99, c * 1.02], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // Corners at the same place share a direction, so it is smooth and not faceted.
  const sum = new Map<string, THREE.Vector3>(), key = (i: number) => `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
  g.computeVertexNormals();
  const n = g.getAttribute('normal');
  for (let i = 0; i < p.count; i++) { const k = key(i); (sum.get(k) ?? sum.set(k, new THREE.Vector3()).get(k)!).add(v.fromBufferAttribute(n, i)); }
  for (let i = 0; i < p.count; i++) { const s = v.copy(sum.get(key(i))!).normalize(); n.setXYZ(i, s.x, s.y, s.z); }
  return g;
}

/** Big hail as real stones: they fall as fast as stones that size do, bounce, roll, burst on the road, and lie there melting. */
export class Hailstones {
  readonly mesh: THREE.InstancedMesh;
  private readonly go = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
  private readonly list: Stone[] = Array.from({ length: MAX }, () => ({ on: false, still: false, r: 0.02, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ax: 1, az: 0, spin: 0, age: 0, sx: 1, sy: 1 }));
  private next = 0;
  private due = 0;
  private aim = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly u = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  /** Stones a second falling around the camera, and their size. */
  rate = 0;
  cm = 4;
  onHit: (at: THREE.Vector3, cm: number, where: 'truck' | 'road' | 'ground', dist: number, local: THREE.Vector3) => void = () => {};

  constructor(scene: THREE.Scene, private ground: (x: number, z: number) => number, private onRoad: (x: number, z: number) => boolean) {
    this.mesh = new THREE.InstancedMesh(lump(), followed(new THREE.MeshPhysicalMaterial({ vertexColors: true, color: '#f4fafc', emissive: '#8fa3aa', emissiveIntensity: 0.1, roughness: 0.32, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.2, envMapIntensity: 1.5 })), MAX);
    this.go.setUsage(THREE.DynamicDrawUsage);
    this.mesh.geometry.setAttribute('aGo', this.go);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.receiveShadow = true;
    scene.add(this.mesh);
  }

  clear() {
    for (const s of this.list) s.on = false;
    this.rate = 0;
    this.mesh.count = 0;
  }

  private drop(x: number, z: number, up: number) {
    const s = this.list[this.next];
    this.next = (this.next + 1) % MAX;
    const cm = this.cm * (0.55 + 0.6 * Math.random() ** 0.8), a = Math.random() * 6.283, w = U.uWind.value;
    const vy = -fallSpeed(cm), t = up / -vy, vx = w.x * 0.7, vz = w.y * 0.7;
    Object.assign(s, { on: true, still: false, r: cm / 200, x: x - vx * t, y: this.ground(x, z) + up, z: z - vz * t, vx, vy, vz, ax: Math.cos(a), az: Math.sin(a), spin: 4 + Math.random() * 16, age: 0, sx: 0.85 + Math.random() * 0.3, sy: 0.75 + Math.random() * 0.35 });
  }

  update(dt: number, cam: THREE.Vector3, look: THREE.Vector3, truck: Target) {
    // The ones you will see: around the camera, mostly in front of it, and further along if it is moving.
    this.due = Math.min(12, this.due + this.rate * dt);
    while (this.due > 1) {
      this.due--;
      const a = Math.random() * 6.283, r = REACH * Math.sqrt(Math.random());
      this.drop(cam.x + look.x * 11 + truck.vx * 0.5 + Math.cos(a) * r, cam.z + look.z * 11 + truck.vz * 0.5 + Math.sin(a) * r, 13 + Math.random() * 5);
    }
    // And a share for the truck, wherever it is looked at from.
    this.aim += this.rate * dt * 0.014;
    if (this.aim > 1) {
      this.aim -= 0.6 + Math.random() * 0.8;
      this.v.set((Math.random() - 0.5) * 2, 0, -2.3 + Math.random() * 4.6).applyMatrix4(truck.world);
      const t = 15 / fallSpeed(this.cm);
      this.drop(this.v.x + truck.vx * t, this.v.z + truck.vz * t, 15);
    }
    let n = 0;
    const near = REACH * 2.4;
    for (const s of this.list) {
      if (!s.on) continue;
      s.age += dt;
      if (Math.abs(s.x - cam.x) > near || Math.abs(s.z - cam.z) > near || s.age > 45) {
        s.on = false;
        continue;
      }
      let stretch = 0;
      if (!s.still) {
        s.vy -= s.vy < -fallSpeed(s.r * 200) ? 0 : 9.81 * dt;
        const y0 = s.y;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        this.hitTruck(s, y0, truck);
        const g = this.ground(s.x, s.z) + s.r * 0.7;
        if (s.y < g) {
          const v = -s.vy;
          s.y = g;
          if (v > 6) {
            const road = this.onRoad(s.x, s.z), d = hypot(s.x - cam.x, s.z - cam.z);
            this.onHit(this.v.set(s.x, g, s.z), s.r * 200, road ? 'road' : 'ground', d, this.u);
            // Ice that size often bursts on pavement. The biggest piece is what is left.
            if (road && s.r > 0.018 && Math.random() < 0.3) { s.r *= 0.55; s.sy = 0.55; }
            const k = road ? 0.3 + Math.random() * 0.14 : 0.1 + Math.random() * 0.13, a = Math.random() * 6.283, o = v * (road ? 0.13 : 0.06) * Math.random();
            s.vy = v * k;
            s.vx = s.vx * 0.5 + Math.cos(a) * o;
            s.vz = s.vz * 0.5 + Math.sin(a) * o;
          } else if (v > 0.7) {
            s.vy = v * 0.3;
            s.vx *= 0.6;
            s.vz *= 0.6;
          } else {
            const f = Math.exp(-3.5 * dt);
            s.vy = 0;
            s.vx *= f;
            s.vz *= f;
            s.spin = hypot(s.vx, s.vz) / s.r;
            if (s.vx * s.vx + s.vz * s.vz < 0.02) s.still = true;
          }
        } else if (s.vy < -9) stretch = Math.min(1.7, (-s.vy / 95) * 0.5 / s.r * 0.35);
      }
      const melt = s.age > 25 ? 1 - (s.age - 25) / 22 : 1, r = s.r * melt;
      this.q.setFromAxisAngle(this.u.set(s.ax, 0, s.az), s.spin * (s.still ? 1 : s.age) + s.sx * 9);
      // A falling stone is a short streak to the eye and to a camera.
      if (stretch > 0.05) this.q.setFromAxisAngle(this.u.set(0, 1, 0), s.spin * s.age);
      this.m.compose(this.v.set(s.x, s.y, s.z), this.q, this.s.set(r * s.sx, r * (s.sy + stretch), r));
      if (s.still) this.go.setXYZ(n, 0, 0, 0);
      else this.go.setXYZ(n, s.vx, s.vy, s.vz);
      this.mesh.setMatrixAt(n++, this.m);
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n) {
      for (const [a, size] of [[this.mesh.instanceMatrix, 16], [this.go, 3]] as const) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, n * size);
        a.needsUpdate = true;
      }
    }
  }

  /** The truck's top: hood, windshield slope, roof and bed, in its own space. */
  private hitTruck(s: Stone, y0: number, t: Target) {
    if (s.vy > -5) return;
    const p = this.u.set(s.x, s.y, s.z).applyMatrix4(t.inv);
    if (Math.abs(p.x) > 1.08 || p.z < -2.7 || p.z > 2.6) return;
    const top = truckTop(p.z), before = this.s.set(s.x - s.vx / 60, y0, s.z - s.vz / 60).applyMatrix4(t.inv).y;
    if (p.y > top || before < top - 0.1) return;
    p.y = top;
    const at = this.v.copy(p).applyMatrix4(t.world), v = -s.vy, slope = p.z > 0.75 && p.z < 1.2;
    this.onHit(at, s.r * 200, 'truck', 0, p);
    s.y = at.y + s.r;
    s.vy = v * (0.22 + Math.random() * 0.14);
    const a = Math.random() * 6.283;
    s.vx = t.vx * 0.8 + Math.cos(a) * v * 0.12 + (slope ? t.world.elements[8] * v * 0.25 : 0);
    s.vz = t.vz * 0.8 + Math.sin(a) * v * 0.12 + (slope ? t.world.elements[10] * v * 0.25 : 0);
  }
}
/** Height of the truck's upper side at this distance along it, metres in its own space. */
export const truckTop = (z: number) => (z > 1.17 ? 0.74 : z > 0.78 ? 0.74 + ((1.17 - z) / 0.39) * 0.47 : z > -2.35 ? 1.27 : 0.95);
