import * as THREE from 'three';
import { hypot } from '../core/math';
import { followed } from '../render/fine';
import { BIG } from './fx';
import { U } from './shared';

/** How many can lie on the ground, how far round the camera they come down, and from what speed on, in m/s, one is only a streak to the eye. */
const LIE = 1500, REACH = 26, FAST = 9;
interface Stone { on: boolean; r: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; ax: number; az: number; spin: number; turn: number; age: number; sx: number; sy: number; /** How high the ground is under it, as far as is known. */ floor: number; /** Seconds since it found no room to lie down. */ end: number }
export interface Target { inv: THREE.Matrix4; world: THREE.Matrix4; vx: number; vz: number }

/** How fast a stone of this size falls, m/s. */
export const fallSpeed = (cm: number) => 8.39 * cm ** 0.67;
/**
 * How much of its speed a stone keeps when it hits something hard. Ice is a poor ball: stones up to 2 cm came back at a quarter of the speed they fell at, one of 5 cm at a few hundredths off steel,
 * because the bigger it is the more of it is crushed. Off a road it does a little better than off a plate, so the way down between the two is gentle.
 */
const keeps = (cm: number) => 0.25 * (2 / Math.max(2, cm)) ** 0.7 * (0.55 + 0.9 * Math.random());

/** One frozen lump: a round core with the knobs that grow on big stones, milky in places and clear in others. */
function lump(fine: number) {
  const g = new THREE.IcosahedronGeometry(1, fine), p = g.getAttribute('position'), col = new Float32Array(p.count * 3), v = new THREE.Vector3();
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

/** What is drawn of the stones that are falling, see fx.ts. */
export interface Falling { at: THREE.InstancedBufferAttribute; go: THREE.InstancedBufferAttribute; mesh: THREE.Mesh }

/**
 * Big hail as real stones: they fall as fast as stones that size do, hop once or twice, roll, burst on the road, and lie there melting. As long as one falls it is drawn as a streak, see fx.ts,
 * and from the moment it hits as a lump.
 */
export class Hailstones {
  readonly mesh: THREE.InstancedMesh;
  private readonly go = new THREE.InstancedBufferAttribute(new Float32Array(BIG * 3), 3);
  private readonly list: Stone[] = Array.from({ length: BIG }, () => ({ on: false, r: 0.02, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ax: 1, az: 0, spin: 0, turn: 0, age: 0, sx: 1, sy: 1, floor: 0, end: 0 }));
  private next = 0;
  private due = 0;
  private aim = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly u = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  /** Those that have come to rest. They stay put, so each is written down once, and after that only looked at now and then. */
  private readonly flat: THREE.InstancedMesh;
  private readonly lying = Array.from({ length: LIE }, () => ({ x: 0, z: 0, t: 0, m: new THREE.Matrix4() }));
  private full = 0;
  private look = 0;
  private time = 0;
  /** Stones a second falling around the camera, and their size. */
  rate = 0;
  cm = 4;
  onHit: (at: THREE.Vector3, cm: number, where: 'truck' | 'road' | 'ground', dist: number, local: THREE.Vector3) => void = () => {};

  constructor(scene: THREE.Scene, private ground: (x: number, z: number) => number, private onRoad: (x: number, z: number) => boolean, private falling: Falling) {
    const ice = followed(new THREE.MeshPhysicalMaterial({ vertexColors: true, color: '#f4fafc', emissive: '#8fa3aa', emissiveIntensity: 0.1, roughness: 0.32, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.2, envMapIntensity: 1.5 }));
    this.mesh = new THREE.InstancedMesh(lump(2), ice, BIG);
    this.go.setUsage(THREE.DynamicDrawUsage);
    this.mesh.geometry.setAttribute('aGo', this.go);
    this.flat = new THREE.InstancedMesh(lump(1), ice, LIE);
    this.flat.instanceMatrix.onUpload(() => (this.whole = false));
    for (const m of [this.mesh, this.flat]) {
      m.frustumCulled = m.visible = false;
      m.count = 0;
      m.receiveShadow = true;
      scene.add(m);
    }
  }

  clear() {
    for (const s of this.list) s.on = false;
    this.rate = this.due = this.aim = this.full = 0;
    this.mesh.count = this.flat.count = 0;
    this.mesh.visible = this.flat.visible = this.falling.mesh.visible = false;
  }

  private beat = 0;
  /** Whether at least this many of those that fall or hop about pass a test. */
  some(least: number, f: (x: number, y: number, z: number, r: number) => boolean) {
    let n = 0;
    return this.rate > 0 && this.list.some((s) => s.on && !s.end && f(s.x, s.y, s.z, s.r) && ++n >= least);
  }
  /** How many are falling, how many hop about, and how many lie there. */
  get counts() { return [(this.falling.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount * +this.falling.mesh.visible, this.mesh.count, this.full]; }

  private drop(x: number, z: number, up: number) {
    // The next one that is not in use. If all of them are in the air, this one does not come.
    let s: Stone | null = null;
    for (let k = 0; k < BIG && !s; k++) {
      const c = this.list[(this.next = (this.next + 1) % BIG)];
      if (!c.on) s = c;
    }
    if (!s) return;
    const cm = this.cm * (0.7 + 0.5 * Math.random()), a = Math.random() * 6.283, w = U.uWind.value;
    const vy = -fallSpeed(cm), t = up / -vy, vx = w.x * 0.7, vz = w.y * 0.7, floor = this.ground(x, z);
    Object.assign(s, { on: true, r: cm / 200, x: x - vx * t, y: floor + up, floor, z: z - vz * t, vx, vy, vz, ax: Math.cos(a), az: Math.sin(a), spin: 4 + Math.random() * 16, turn: Math.random() * 6.283, age: 0, sx: 0.85 + Math.random() * 0.3, sy: 0.75 + Math.random() * 0.35, end: 0 });
  }

  /** How one that hops or rolls is turned and how big it is. */
  private pose(s: Stone) {
    this.q.setFromAxisAngle(this.u.set(s.ax, 0, s.az), s.turn);
    const r = s.end ? s.r * Math.max(0, 1 - s.end / 0.7) : s.r;
    return this.m.compose(this.v.set(s.x, s.y, s.z), this.q, this.s.set(r * s.sx, r * s.sy, r));
  }

  /** A stone has come to rest. The one farthest off of a few makes room for it. If those are close by too, the ground is as full as it gets, and this one melts. */
  private lie(s: Stone, cam: THREE.Vector3) {
    let i = this.full, far = 1e9;
    if (i >= LIE) {
      far = -1;
      for (let k = 0; k < 9; k++) {
        const j = Math.floor(Math.random() * LIE), o = this.lying[j], d = hypot(o.x - cam.x, o.z - cam.z);
        if (d > far) { far = d; i = j; }
      }
      if (far < 15 || hypot(s.x - cam.x, s.z - cam.z) > far) return false;
    } else this.full++;
    const o = this.lying[i];
    Object.assign(o, { x: s.x, z: s.z, t: this.time });
    o.m.copy(this.pose(s));
    this.note(i, o.m);
    return true;
  }
  private note(i: number, m: THREE.Matrix4) {
    const a = this.flat.instanceMatrix;
    this.flat.setMatrixAt(i, m);
    a.needsUpdate = true;
    // Nothing has been drawn for a while: what is waiting for the card is better sent in one piece, and that is what no list at all means.
    if (a.updateRanges.length > 900) { a.clearUpdateRanges(); this.whole = true; }
    if (!this.whole) a.addUpdateRange(i * 16, 16);
  }
  private whole = false;

  /** Over a minute or two they melt. A few are looked after in every picture, so that each has its turn about once a second. */
  private melt(cam: THREE.Vector3) {
    for (let k = Math.min(12, this.full); k > 0 && this.full; k--) {
      const i = (this.look = (this.look + 1) % this.full), o = this.lying[i], left = 1 - (this.time - o.t - 45) / 80;
      if (left < 0.12 || Math.abs(o.x - cam.x) > 90 || Math.abs(o.z - cam.z) > 90) {
        // The last one takes its place.
        const e = this.lying[--this.full];
        this.lying[i] = e;
        this.lying[this.full] = o;
        this.note(i, e.m);
      } else if (left < 1) this.note(i, this.m.copy(o.m).scale(this.s.setScalar(left)));
    }
    this.flat.count = this.full;
    this.flat.visible = this.full > 0;
  }

  update(dt: number, cam: THREE.Vector3, look: THREE.Vector3, truck: Target) {
    this.time += dt;
    // Most of them come down where the camera looks, as many close by as farther off, because only the near ones can be told from rain, and of golf balls more than that. The rest fall all
    // round, for when it turns.
    const fall = 15.5 / fallSpeed(this.cm), way = Math.atan2(look.x, look.z);
    this.due = Math.min(20, this.due + this.rate * dt);
    while (this.due > 1) {
      this.due--;
      const a = Math.random() < 0.72 ? way + (Math.random() - 0.5) * 2 : Math.random() * 6.283, r = 2.6 + REACH * Math.random() ** (this.cm < 6 ? 1.8 : 1), x = cam.x + truck.vx * 0.45 + Math.sin(a) * r, z = cam.z + truck.vz * 0.45 + Math.cos(a) * r;
      // How many hit the truck does not depend on where it is looked at from.
      const p = this.v.set(x - truck.vx * fall, cam.y, z - truck.vz * fall).applyMatrix4(truck.inv);
      if (Math.abs(p.x) > 1.3 || p.z < -3.1 || p.z > 3) this.drop(x, z, 13 + Math.random() * 5);
    }
    this.aim += this.rate * dt * 0.011;
    if (this.aim > 1) {
      this.aim -= 0.6 + Math.random() * 0.8;
      this.v.set((Math.random() - 0.5) * 2, 0, -2.3 + Math.random() * 4.6).applyMatrix4(truck.world);
      this.drop(this.v.x + truck.vx * fall, this.v.z + truck.vz * fall, 15.5);
    }
    let n = 0, f = 0, i = this.beat = (this.beat + 1) % 6;
    const near = REACH * 2.4, { at, go, mesh } = this.falling;
    for (const s of this.list) {
      i++;
      if (!s.on) continue;
      s.age += dt;
      if (Math.abs(s.x - cam.x) > near || Math.abs(s.z - cam.z) > near || (s.end && (s.end += dt) > 0.7)) {
        s.on = false;
        continue;
      }
      if (!s.end) {
        if (s.vy > -fallSpeed(s.r * 200)) s.vy -= 9.81 * dt;
        const y0 = s.y;
        s.turn += s.spin * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        this.hitTruck(s, y0, truck);
        // Where the ground is only matters once it comes near. One that hops along a slope has a look every few steps.
        if (s.y < s.floor + (s.vy < -FAST ? 2.5 : 0.25) || i % 6 === 0) s.floor = this.ground(s.x, s.z);
        const g = s.floor + s.r * 0.7;
        if (s.y < g) {
          const v = -s.vy, road = this.onRoad(s.x, s.z);
          s.y = g;
          if (v > 6) {
            const d = hypot(s.x - cam.x, s.z - cam.z), k = keeps(s.r * 200) * (road ? 1 : 0.33), a = Math.random() * 6.283, o = v * (road ? 0.1 : 0.04) * Math.random();
            this.onHit(this.v.set(s.x, g, s.z), s.r * 200, road ? 'road' : 'ground', d, this.u);
            // Ice that size often bursts on pavement. The biggest piece is what is left.
            if (road && s.r > 0.018 && Math.random() < 0.3) { s.r *= 0.55; s.sy = 0.55; }
            s.vy = v * k;
            s.vx = s.vx * 0.5 + Math.cos(a) * o;
            s.vz = s.vz * 0.5 + Math.sin(a) * o;
          } else if (v > 0.7) {
            s.vy = v * (road ? 0.3 : 0.15);
            s.vx *= 0.6;
            s.vz *= 0.6;
          } else {
            const f = Math.exp((road ? -3.5 : -9) * dt);
            s.vy = 0;
            s.vx *= f;
            s.vz *= f;
            const w = hypot(s.vx, s.vz);
            if (s.spin !== w / s.r && w > 0.1) { s.ax = s.vz / w; s.az = -s.vx / w; }
            s.spin = w / s.r;
            if (s.vx * s.vx + s.vz * s.vz < 0.02) {
              s.vx = s.vz = 0;
              if (this.lie(s, cam)) { s.on = false; continue; }
              s.end = 1e-3;
            }
          }
        }
      }
      if (s.vy < -FAST) {
        at.setXYZW(f, s.x, s.y, s.z, s.r);
        go.setXYZ(f++, s.vx, s.vy, s.vz);
        continue;
      }
      this.go.setXYZ(n, s.vx, s.vy, s.vz);
      this.mesh.setMatrixAt(n++, this.pose(s));
    }
    this.melt(cam);
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    mesh.visible = f > 0;
    (mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = f;
    for (const [a, size, m] of [[this.mesh.instanceMatrix, 16, n], [this.go, 3, n], [at, 4, f], [go, 3, f]] as const) {
      if (!m) continue;
      a.clearUpdateRanges();
      a.addUpdateRange(0, m * size);
      a.needsUpdate = true;
    }
  }

  /** The truck's top: hood, windshield slope, roof and bed, in its own space. */
  private hitTruck(s: Stone, y0: number, t: Target) {
    if (s.vy >= 0) return;
    const p = this.u.set(s.x, s.y, s.z).applyMatrix4(t.inv);
    if (Math.abs(p.x) > 1.08 || p.z < -2.7 || p.z > 2.6) return;
    const top = truckTop(p.z), before = this.s.set(s.x - s.vx / 60, y0, s.z - s.vz / 60).applyMatrix4(t.inv).y;
    if (p.y > top || before < top - 0.1) return;
    p.y = top;
    const at = this.v.copy(p).applyMatrix4(t.world), v = -s.vy, e = t.world.elements, hard = v > 5;
    if (hard) this.onHit(at, s.r * 200, 'truck', 0, p);
    s.y = at.y + s.r;
    // Sheet metal gives, and throws it back a little harder than a road does. What only drops back onto it skips off to the side.
    s.vy = hard ? v * 1.3 * keeps(s.r * 200) : 0.5 + v * 0.25;
    const o = hard ? v * 0.12 : 0.7, across = hard ? (Math.random() * 2 - 1) * o : Math.sign(p.x || 1) * o, along = p.z > 0.75 ? Math.random() * o + (p.z < 1.2 ? v * 0.25 : 0) : (Math.random() * 2 - 1) * o; // off the glass and the hood it goes forward, not into the cab
    s.vx = t.vx * 0.8 + e[0] * across + e[8] * along;
    s.vz = t.vz * 0.8 + e[2] * across + e[10] * along;
  }
}
/** Height of the truck's upper side at this distance along it, metres in its own space. */
export const truckTop = (z: number) => (z > 1.17 ? 0.74 : z > 0.78 ? 0.74 + ((1.17 - z) / 0.39) * 0.47 : z > -2.35 ? 1.27 : 0.95);
