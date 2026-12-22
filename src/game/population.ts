import * as THREE from 'three';
import { clamp, damp, Rng, sat } from '../core/math';
import { U } from '../storm/shared';
import { buildCar, CarKind, carMaterial, CarModel } from '../vehicle/cars';
import { Mesher } from '../vehicle/mesher';
import type { Truck } from '../vehicle/physics';
import { windAt } from '../world/debris';
import { Field } from '../world/land';
import { NIGHT } from '../world/parts';
import type { Road } from '../world/roads';
import type { World } from '../world/world';

const _w = new THREE.Vector3();
const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();

/** Free-flying body: cars and cows once the storm or the truck has had a word with them. */
function tumble(o: { p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; w: THREE.Vector3 }, world: World, dt: number, drag: number, r: number, friction: number) {
  windAt(o.p.x, o.p.y + 1, o.p.z, _w);
  const rel = _v.copy(_w).sub(o.v);
  o.v.addScaledVector(rel, Math.min(0.6 / dt, drag * rel.length()) * dt);
  o.v.y -= 9.8 * dt;
  o.p.addScaledVector(o.v, dt);
  const g = world.land.ground(o.p.x, o.p.z);
  const up = _v.set(0, 1, 0).applyQuaternion(o.q);
  const base = r * (1 - clamp(up.y, 0, 1));
  if (o.p.y < g + base) {
    o.p.y = g + base;
    if (o.v.y < -3) o.w.addScaledVector(_w.set(o.v.z, 0, -o.v.x), 0.12);
    o.v.y = Math.max(0, -o.v.y * 0.25);
    const f = Math.exp(-friction * dt);
    o.v.x *= f;
    o.v.z *= f;
    o.w.multiplyScalar(Math.exp(-2.6 * dt));
    // Settles back toward whichever side it is resting on.
    if (up.y > 0.35) o.w.addScaledVector(_w.crossVectors(up, new THREE.Vector3(0, 1, 0)), 9 * dt);
  }
  const l = o.w.length();
  if (l > 1e-3) o.q.premultiply(_q.setFromAxisAngle(_w.copy(o.w).divideScalar(l), Math.min(l, 9) * dt)).normalize();
}

export interface Car {
  group: THREE.Group;
  wheels: THREE.Mesh[];
  model: CarModel;
  kind: CarKind;
  on: boolean;
  state: 'drive' | 'parked' | 'loose';
  road: Road | null;
  s: number;
  lane: number;
  dir: 1 | -1;
  speed: number;
  cruise: number;
  heading: number;
  p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; w: THREE.Vector3;
  spin: number;
  passed: boolean;
  hitT: number;
}

const PAINT = ['#8d9396', '#b9bcb8', '#5b1f1b', '#23364a', '#3a3c3b', '#d8d5ca', '#7a6a4b', '#365143', '#a86a2c'];

export class Traffic {
  readonly cars: Car[] = [];
  readonly group = new THREE.Group();
  onHit: (c: Car, speed: number) => void = () => {};
  onNearMiss: (c: Car) => void = () => {};
  private mat = carMaterial(NIGHT);
  private rubber = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  private wheelGeo: THREE.BufferGeometry;
  private rng = new Rng(4);

  constructor(private world: World) {
    const w = new Mesher().cyl(0, 0, 0, 1, 0.52, '#171716', [0, 0, Math.PI / 2], 1, 20).cyl(0, 0, 0, 0.62, 0.55, '#9a9d98', [0, 0, Math.PI / 2], 0.62, 12);
    for (let i = 0; i < 5; i++) w.box(0, Math.cos(i * 1.257) * 0.36, Math.sin(i * 1.257) * 0.36, 0.57, 0.2, 0.2, '#3a3c3b', [i * 1.257, 0, 0]);
    this.wheelGeo = w.build();
    const kinds: CarKind[] = ['sedan', 'pickup', 'suv', 'suv', 'tour', 'pickup', 'sedan', 'police', 'news', 'tractor', 'semi', 'suv', 'pickup', 'sedan', 'suv', 'tour', 'pickup', 'suv', 'sedan', 'police'];
    kinds.forEach((k, i) => this.cars.push(this.make(k, PAINT[i % PAINT.length])));
  }

  private make(kind: CarKind, paint: string): Car {
    const model = buildCar(kind, paint);
    const group = new THREE.Group();
    const body = new THREE.Mesh(model.geo, this.mat);
    body.castShadow = body.receiveShadow = true;
    group.add(body);
    const wheels = model.wheels.map(([x, y, z, r]) => {
      const m = new THREE.Mesh(this.wheelGeo, this.rubber);
      m.position.set(x, y, z);
      m.scale.set(kind === 'tractor' && r > 0.6 ? 0.8 : 0.42, r, r);
      group.add(m);
      return m;
    });
    group.visible = false;
    this.group.add(group);
    return {
      group, wheels, model, kind, on: false, state: 'drive', road: null, s: 0, lane: 1, dir: 1, speed: 0, cruise: 20, heading: 0,
      p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), spin: 0, passed: false, hitT: 0,
    };
  }

  clear() {
    for (const c of this.cars) {
      c.on = false;
      c.group.visible = false;
    }
  }
  get active() {
    return this.cars.reduce((n, c) => n + (c.on ? 1 : 0), 0);
  }

  /** Puts an idle car on a road. `lane` is the signed offset from the centre line, right of the tangent. */
  place(road: Road, s: number, dir: 1 | -1, state: 'drive' | 'parked', cruise: number, want?: CarKind[], lane?: number) {
    const idle = this.cars.filter((c) => !c.on && (!want || want.includes(c.kind)));
    if (!idle.length) return null;
    const c = this.rng.pick(idle);
    c.on = true;
    c.state = state;
    c.road = road;
    c.s = s;
    c.dir = dir;
    c.lane = lane ?? (dir * road.half) / 2;
    c.cruise = cruise;
    c.speed = state === 'drive' ? cruise : 0;
    c.passed = false;
    c.hitT = 0;
    c.v.set(0, 0, 0);
    c.w.set(0, 0, 0);
    this.follow(c, 0);
    c.group.visible = true;
    return c;
  }

  private follow(c: Car, dt: number) {
    const a = this.world.land.roads.at(c.road!, c.s);
    c.p.set(a.x - a.tz * c.lane, 0, a.z + a.tx * c.lane);
    c.p.y = this.world.land.ground(c.p.x, c.p.z);
    c.heading = Math.atan2(a.tx * c.dir, a.tz * c.dir);
    c.v.set(Math.sin(c.heading) * c.speed, 0, Math.cos(c.heading) * c.speed);
    c.q.setFromAxisAngle(_v.set(0, 1, 0), c.heading);
    const ahead = this.world.land.ground(c.p.x + Math.sin(c.heading) * 1.6, c.p.z + Math.cos(c.heading) * 1.6);
    const behind = this.world.land.ground(c.p.x - Math.sin(c.heading) * 1.6, c.p.z - Math.cos(c.heading) * 1.6);
    c.q.multiply(_q.setFromAxisAngle(_v.set(1, 0, 0), -Math.atan2(ahead - behind, 3.2)));
    c.spin += (c.speed * dt) / 0.4;
  }

  update(dt: number, truck: Truck) {
    const s = Math.sin(truck.heading);
    const co = Math.cos(truck.heading);
    for (const c of this.cars) {
      if (!c.on) continue;
      c.hitT -= dt;
      const dx = truck.p.x - c.p.x;
      const dz = truck.p.z - c.p.z;
      const d = Math.hypot(dx, dz);
      if (d > 620) {
        c.on = false;
        c.group.visible = false;
        continue;
      }
      if (c.state !== 'loose') {
        // Brake for the truck or for a car ahead in the same lane.
        let want = c.state === 'parked' ? 0 : c.cruise;
        const fx = Math.sin(c.heading);
        const fz = Math.cos(c.heading);
        const gap = (x: number, z: number, vv: number) => {
          const al = x * fx + z * fz;
          const sd = Math.abs(x * fz - z * fx);
          if (al > 0 && al < 9 + c.speed * 1.1 && sd < 2.1) want = Math.min(want, Math.max(0, vv + (al - 9) * 0.9));
        };
        gap(dx, dz, truck.v.x * fx + truck.v.z * fz);
        for (const o of this.cars) if (o !== c && o.on && o.road === c.road && Math.abs(o.p.x - c.p.x) < 50) gap(o.p.x - c.p.x, o.p.z - c.p.z, o.v.x * fx + o.v.z * fz);
        c.speed = want < c.speed ? Math.max(want, c.speed - 9 * dt) : Math.min(want, c.speed + 3.5 * dt);
        c.s += c.speed * c.dir * dt;
        if (!c.road!.closed && (c.s < 5 || c.s > c.road!.length - 5)) {
          c.on = false;
          c.group.visible = false;
          continue;
        }
        this.follow(c, dt);
        windAt(c.p.x, c.p.y + 1, c.p.z, _w);
        if (_w.length() > 44 + c.model.mass * 0.004) {
          c.state = 'loose';
          c.v.addScaledVector(_w, 0.2);
          c.v.y += 5;
          c.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(4);
        }
      } else tumble(c, this.world, dt, clamp(26 / c.model.mass, 0.004, 0.018), 0.9, 2.2);

      this.contact(c, truck, s, co);
      if (!c.passed && c.state !== 'parked' && d < 4.6 && Math.abs(truck.long) > 9 && c.hitT < -1) {
        c.passed = true;
        this.onNearMiss(c);
      }
      c.group.position.copy(c.p);
      c.group.quaternion.copy(c.q);
      for (const w of c.wheels) w.rotation.x = c.spin;
    }
  }

  private contact(c: Car, truck: Truck, s: number, co: number) {
    if (Math.abs(c.p.y - truck.p.y) > 2.4) return;
    _v.set(0, 0, 1).applyQuaternion(c.q);
    const n = c.model.len > 8 ? 5 : 3;
    const r = c.model.wid * 0.98;
    for (let i = 0; i < n; i++) {
      const k = ((i / (n - 1)) * 2 - 1) * (c.model.len / 2 - r);
      const o = truck.vsCircle(c.p.x + _v.x * k, c.p.z + _v.z * k, r, s, co);
      if (!o) continue;
      const rvx = truck.v.x - c.v.x;
      const rvz = truck.v.z - c.v.z;
      const vn = rvx * o.nx + rvz * o.nz;
      const m1 = truck.spec.mass;
      const m2 = c.model.mass;
      const share = m2 / (m1 + m2);
      truck.p.x += o.nx * o.depth * share;
      truck.p.z += o.nz * o.depth * share;
      if (vn < 0) {
        const j = (-vn * 1.25) / (1 / m1 + 1 / m2);
        truck.v.x += (o.nx * j) / m1;
        truck.v.z += (o.nz * j) / m1;
        const rx = o.cx - truck.p.x;
        const rz = o.cz - truck.p.z;
        truck.w.y += clamp(((rz * o.nx - rx * o.nz) * j) / (m1 * 9), -0.9, 0.9);
        if (-vn > 1.5) {
          if (c.state !== 'loose') {
            c.state = 'loose';
            c.w.set(0, 0, 0);
          }
          c.v.x -= (o.nx * j) / m2;
          c.v.z -= (o.nz * j) / m2;
          c.v.y += Math.min(3, -vn * 0.16);
          c.w.y += (Math.random() - 0.5) * -vn * 0.35;
          c.w.addScaledVector(_w.set(-o.nz, 0, o.nx), -vn * 0.05);
          if (c.hitT < 0) {
            c.hitT = 0.4;
            c.passed = true;
            this.onHit(c, -vn * share * 1.2);
          }
        }
      }
      if (c.state === 'loose') {
        c.p.x -= o.nx * o.depth * (1 - share);
        c.p.z -= o.nz * o.depth * (1 - share);
      }
      return;
    }
  }
}

/** Instanced animals and people whose legs swing in the vertex shader. */
class Herd {
  readonly mesh: THREE.InstancedMesh;
  readonly anim: THREE.InstancedBufferAttribute;
  constructor(geo: THREE.BufferGeometry, n: number, hide: boolean) {
    this.anim = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2);
    geo.setAttribute('aAnim', this.anim);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    mat.onBeforeCompile = (s) => {
      s.uniforms.uNoise3 = U.uNoise3;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 aAnim; attribute vec2 aLimb; varying vec3 vL; varying float vId;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
vL = position; vId = float(gl_InstanceID);
if (aLimb.x > 0.0) { float a = sin(aAnim.x + aLimb.y) * aAnim.y; float d = aLimb.x - position.y; transformed.z += sin(a) * d; transformed.y += (1.0 - cos(a)) * d; }`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nprecision highp sampler3D; uniform sampler3D uNoise3; varying vec3 vL; varying float vId;')
        .replace('#include <color_fragment>', hide
          ? `diffuseColor.rgb = vColor.rgb; if (vColor.r > 0.8 && vColor.b > 0.7) { float h = smoothstep(0.51, 0.54, texture(uNoise3, vL * 0.33 + vId * 0.371).r); vec3 dk = fract(vId * 0.37) > 0.6 ? vec3(0.16, 0.06, 0.03) : vec3(0.02); diffuseColor.rgb = mix(vec3(0.78, 0.75, 0.69), dk, h); }`
          : `diffuseColor.rgb = vColor.rgb; if (vColor.r > 0.9 && vColor.g > 0.9) { float k = vId * 0.61803; diffuseColor.rgb = 0.12 + 0.5 * abs(fract(vec3(k, k + 0.33, k + 0.67)) - 0.5); }`);
    };
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    for (let i = 0; i < n; i++) this.mesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
  }
}

function limbed(parts: { g: THREE.BufferGeometry; pivot: number; phase: number }[]) {
  const pos: number[] = [], nor: number[] = [], col: number[] = [], limb: number[] = [];
  for (const p of parts) {
    const n = p.g.getAttribute('position').count;
    pos.push(...(p.g.getAttribute('position').array as Float32Array));
    nor.push(...(p.g.getAttribute('normal').array as Float32Array));
    col.push(...(p.g.getAttribute('color').array as Float32Array));
    for (let i = 0; i < n; i++) limb.push(p.pivot, p.phase);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aLimb', new THREE.Float32BufferAttribute(limb, 2));
  return g;
}

function cowGeo() {
  const H = '#f4f0e6';
  const b = new Mesher()
    .ball(0, 1.05, -0.1, 0.36, 0.4, 0.86, H, 18).ball(0, 1.12, 0.48, 0.3, 0.36, 0.42, H, 14).ball(0, 1.02, -0.72, 0.33, 0.36, 0.34, H, 14)
    .cyl(0, 1.32, 0.92, 0.16, 0.6, H, [0.95, 0, 0], 0.13).ball(0, 1.5, 1.2, 0.13, 0.15, 0.22, H, 12).ball(0, 1.42, 1.4, 0.1, 0.09, 0.09, '#d59a8c', 10)
    .ball(0, 0.72, -0.55, 0.16, 0.13, 0.17, '#d59a8c', 10).cyl(0, 0.82, -1.02, 0.015, 0.6, H, [-0.15, 0, 0]).ball(0, 0.5, -1.06, 0.04, 0.09, 0.04, '#231a16', 8);
  for (const s of [-1, 1]) b.ball(s * 0.19, 1.56, 1.1, 0.12, 0.04, 0.055, H, 8).cyl(s * 0.08, 1.68, 1.1, 0.02, 0.12, '#d8ccb0', [0, 0, -s * 0.5], 0.006).ball(s * 0.105, 1.54, 1.29, 0.025, 0.03, 0.025, '#0c0908', 8).ball(s * 0.05, 1.43, 1.475, 0.02, 0.02, 0.012, '#4a2620', 6);
  const parts = [{ g: b.build(), pivot: 0, phase: 0 }];
  for (const [x, z, ph] of [[-0.2, 0.52, 0], [0.2, 0.52, Math.PI], [-0.2, -0.72, Math.PI], [0.2, -0.72, 0]])
    parts.push({ g: new Mesher().cyl(x, 0.55, z, 0.055, 0.7, H, [0, 0, 0], 0.09).cyl(x, 0.12, z, 0.065, 0.24, '#2b211b').build(), pivot: 0.9, phase: ph });
  return limbed(parts);
}

function personGeo(filming: boolean) {
  const skin = '#b98463';
  const shirt = new THREE.Color(1, 1, 1);
  const b = new Mesher().ball(0, 1.62, 0.01, 0.1, 0.13, 0.115, skin, 12).ball(0, 1.68, -0.02, 0.108, 0.1, 0.12, '#3b2a1e', 10).cyl(0, 1.47, 0, 0.05, 0.1, skin)
    .cyl(0, 1.16, 0, 0.15, 0.52, shirt, [0, 0, 0], 0.19, 12).ball(0, 1.4, 0, 0.2, 0.07, 0.12, shirt, 10).cyl(0, 0.88, 0, 0.155, 0.12, '#2f3947', [0, 0, 0], 0.15, 12);
  const parts: { g: THREE.BufferGeometry; pivot: number; phase: number }[] = [];
  if (filming) {
    for (const s of [-1, 1]) b.beam([s * 0.2, 1.4, 0], [s * 0.17, 1.24, 0.24], 0.075, 0.075, shirt).beam([s * 0.17, 1.24, 0.24], [s * 0.05, 1.55, 0.36], 0.06, 0.06, skin);
    b.box(0, 1.6, 0.38, 0.16, 0.085, 0.012, '#0d0d0f').box(0, 1.6, 0.372, 0.145, 0.07, 0.004, new THREE.Color(0.5, 0.75, 0.9));
  } else
    for (const [s, ph] of [[-1, Math.PI], [1, 0]])
      parts.push({ g: new Mesher().cyl(s * 0.22, 1.24, 0, 0.042, 0.32, shirt).cyl(s * 0.22, 0.96, 0, 0.034, 0.3, skin).ball(s * 0.22, 0.79, 0, 0.04, 0.05, 0.04, skin, 8).build(), pivot: 1.4, phase: ph });
  for (const [s, ph] of [[-1, 0], [1, Math.PI]])
    parts.push({ g: new Mesher().cyl(s * 0.085, 0.65, 0, 0.065, 0.5, '#2f3947', [0, 0, 0], 0.085).cyl(s * 0.085, 0.24, 0, 0.05, 0.4, '#2f3947', [0, 0, 0], 0.062).box(s * 0.085, 0.04, 0.05, 0.09, 0.08, 0.25, '#e4e0d6').build(), pivot: 0.88, phase: ph });
  return limbed([{ g: b.build(), pivot: 0, phase: 0 }, ...parts]);
}

export interface Cow {
  i: number; on: boolean; state: 'graze' | 'run' | 'air' | 'roof' | 'down';
  p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; w: THREE.Vector3; heading: number; speed: number; t: number; landed: number;
  /** Set when the cattle job throws this cow at a known landing spot. */
  target: THREE.Vector3 | null; slot: number;
}

export class Cattle {
  readonly cows: Cow[] = [];
  private herd = new Herd(cowGeo(), 34, true);
  readonly mesh = this.herd.mesh;
  onMoo: (c: Cow, loud: boolean) => void = () => {};
  onLand: (c: Cow) => void = () => {};
  onBump: (c: Cow, speed: number) => void = () => {};

  constructor(private world: World) {
    for (let i = 0; i < 34; i++)
      this.cows.push({ i, on: false, state: 'graze', p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), heading: 0, speed: 0, t: 0, landed: 0, target: null, slot: 0 });
  }
  clear() {
    for (const c of this.cows) this.remove(c);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  remove(c: Cow) {
    c.on = false;
    c.target = null;
    this.mesh.setMatrixAt(c.i, _m.makeScale(0, 0, 0));
  }
  spawn(x: number, z: number) {
    const c = this.cows.find((q) => !q.on);
    if (!c) return null;
    c.on = true;
    c.state = 'graze';
    c.p.set(x, this.world.land.terrain(x, z), z);
    c.v.set(0, 0, 0);
    c.w.set(0, 0, 0);
    c.heading = Math.random() * 6.28;
    c.q.setFromAxisAngle(_v.set(0, 1, 0), c.heading);
    c.speed = 0;
    c.t = Math.random() * 5;
    c.target = null;
    c.landed = 0;
    return c;
  }
  /** Keeps grazing cattle in pasture around the player. */
  populate(at: THREE.Vector3, dirX: number, dirZ: number, want: number) {
    let n = 0;
    for (const c of this.cows) {
      if (!c.on) continue;
      if (c.state !== 'roof' && !c.target && Math.hypot(c.p.x - at.x, c.p.z - at.z) > 420) this.remove(c);
      else n++;
    }
    for (let k = 0; k < 4 && n < want; k++) {
      const d = 130 + Math.random() * 230;
      const a = Math.atan2(dirX, dirZ) + (Math.random() - 0.5) * 1.5;
      const x = at.x + Math.sin(a) * d;
      const z = at.z + Math.cos(a) * d;
      const near = this.world.land.roads.nearest(x, z, 26);
      if (this.world.land.field(x, z) !== Field.Pasture || near) continue;
      for (let g = 0; g < 3; g++, n++) this.spawn(x + Math.random() * 14 - 7, z + Math.random() * 14 - 7);
    }
  }

  update(dt: number, truck: Truck, time: number) {
    const s = Math.sin(truck.heading);
    const co = Math.cos(truck.heading);
    for (const c of this.cows) {
      if (!c.on || c.state === 'roof') continue;
      const dx = c.p.x - truck.p.x;
      const dz = c.p.z - truck.p.z;
      const d = Math.hypot(dx, dz);
      c.t -= dt;
      if (c.state === 'air' || c.state === 'down') {
        if (c.target) {
          // Scripted arc, so the landing marker never lies.
          c.v.y -= 9.8 * dt;
          c.p.addScaledVector(c.v, dt);
          const l = c.w.length();
          c.q.premultiply(_q.setFromAxisAngle(_w.copy(c.w).divideScalar(l || 1), l * dt)).normalize();
          if (c.p.y < this.world.land.ground(c.p.x, c.p.z) + 0.2) {
            c.target = null;
            c.v.multiplyScalar(0.25);
            c.landed = 0;
            this.onLand(c);
          }
        } else {
          tumble(c, this.world, dt, 0.011, 0.55, 3.4);
          if (c.p.y < this.world.land.ground(c.p.x, c.p.z) + 0.6 && c.v.length() < 1.2) {
            c.landed += dt;
            // Cartoon rules: every cow gets up and walks it off.
            if (c.landed > 1.6) {
              c.state = 'run';
              c.t = 5;
              c.heading = Math.random() * 6.28;
              c.landed = 0;
              this.onMoo(c, false);
            }
          } else c.landed = 0;
        }
      } else {
        windAt(c.p.x, c.p.y + 1, c.p.z, _w);
        if (_w.length() > 47) {
          c.state = 'air';
          c.v.copy(_w).multiplyScalar(0.3);
          c.v.y += 7;
          c.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(5);
          this.onMoo(c, true);
        } else {
          const tx = c.p.x - U.uTPos.value.x;
          const tz = c.p.z - U.uTPos.value.z;
          const td = U.uTR.value.w > 0.3 ? Math.hypot(tx, tz) : 1e9;
          if (d < 26 && truck.speed > 4) {
            c.state = 'run';
            c.heading = Math.atan2(dx, dz) + Math.sin(c.i) * 0.5;
            c.t = 2.5;
          } else if (td < 260) {
            c.state = 'run';
            c.heading = Math.atan2(tx, tz) + Math.sin(c.i * 3) * 0.6;
            c.t = 1.5;
          } else if (c.t < 0) {
            c.state = Math.random() < 0.3 ? 'run' : 'graze';
            c.heading += (Math.random() - 0.5) * 1.6;
            c.t = 3 + Math.random() * 6;
          }
          const panic = d < 60 || td < 300;
          c.speed = damp(c.speed, c.state === 'run' ? (panic ? 7.5 : 1.1) : 0, 3, dt);
          c.p.x += Math.sin(c.heading) * c.speed * dt;
          c.p.z += Math.cos(c.heading) * c.speed * dt;
          c.p.y = this.world.land.terrain(c.p.x, c.p.z);
          c.q.slerp(_q.setFromAxisAngle(_v.set(0, 1, 0), c.heading), sat(dt * 6));
        }
      }
      if (d < 4.5 && c.p.y < truck.p.y + 1.1) {
        const o = truck.vsCircle(c.p.x, c.p.z, 0.5, s, co);
        if (o) {
          const vn = (truck.v.x - c.v.x) * o.nx + (truck.v.z - c.v.z) * o.nz;
          c.p.x -= o.nx * o.depth;
          c.p.z -= o.nz * o.depth;
          if (vn < -2 && !c.target) {
            c.state = 'air';
            c.v.set(-o.nx * -vn * 1.15, 3 + -vn * 0.28, -o.nz * -vn * 1.15);
            c.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(7);
            truck.v.x += o.nx * -vn * 0.13;
            truck.v.z += o.nz * -vn * 0.13;
            this.onBump(c, -vn);
          }
        }
      }
      this.pose(c, time);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.herd.anim.needsUpdate = true;
  }

  pose(c: Cow, time: number) {
    this.mesh.setMatrixAt(c.i, _m.compose(c.p, c.q, _v.set(1, 1, 1)));
    const air = c.state === 'air' || c.state === 'down' || c.state === 'roof';
    this.herd.anim.setXY(c.i, air ? time * 15 + c.i : time * (3 + c.speed * 1.1) + c.i, air ? 0.75 : clamp(c.speed * 0.13, 0, 0.8));
  }

  flush() {
    this.mesh.instanceMatrix.needsUpdate = true;
    this.herd.anim.needsUpdate = true;
  }
}

interface Soul { batch: number; i: number; on: boolean; p: THREE.Vector3; h: number; mode: 'film' | 'run' | 'dive' | 'air'; t: number; v: THREE.Vector3; roll: number }

/** Townspeople and chasers. They film, they run, and they always dive clear in time. */
export class Crowd {
  readonly group = new THREE.Group();
  private herds = [new Herd(personGeo(true), 26, false), new Herd(personGeo(false), 26, false)];
  private folk: Soul[] = [];
  onScream: (p: THREE.Vector3) => void = () => {};

  constructor(private world: World) {
    for (const h of this.herds) this.group.add(h.mesh);
    for (let b = 0; b < 2; b++) for (let i = 0; i < 26; i++) this.folk.push({ batch: b, i, on: false, p: new THREE.Vector3(), h: 0, mode: 'film', t: 0, v: new THREE.Vector3(), roll: 0 });
  }
  clear() {
    for (const f of this.folk) this.hide(f);
    this.flush();
  }
  private hide(f: Soul) {
    f.on = false;
    this.herds[f.batch].mesh.setMatrixAt(f.i, _m.makeScale(0, 0, 0));
  }
  private flush() {
    for (const h of this.herds) {
      h.mesh.instanceMatrix.needsUpdate = true;
      h.anim.needsUpdate = true;
    }
  }
  add(x: number, z: number, mode: 'film' | 'run') {
    const f = this.folk.find((q) => !q.on && q.batch === (mode === 'film' ? 0 : 1));
    if (!f) return;
    f.on = true;
    f.mode = mode;
    f.p.set(x, this.world.land.ground(x, z), z);
    f.t = 0;
    f.roll = 0;
    f.v.set(0, 0, 0);
  }
  populate(at: THREE.Vector3, dx: number, dz: number, road: Road | null, s: number, town: boolean) {
    let n = 0;
    for (const f of this.folk) if (f.on) { if (Math.hypot(f.p.x - at.x, f.p.z - at.z) > 330) this.hide(f); else n++; }
    if (!road || n > (town ? 34 : 9)) return;
    const l = Math.hypot(dx, dz) || 1;
    for (let k = 0; k < (town ? 3 : 1); k++) {
      const ahead = 120 + Math.random() * 130;
      const probe = this.world.land.roads.nearest(at.x + (dx / l) * ahead, at.z + (dz / l) * ahead, 40, road);
      const a = this.world.land.roads.at(road, probe ? probe.s : s + ahead);
      const side = Math.random() < 0.5 ? 1 : -1;
      const off = side * (road.half + 1.6 + Math.random() * 2.5);
      this.add(a.x - a.tz * off, a.z + a.tx * off, Math.random() < 0.6 ? 'film' : 'run');
    }
  }
  update(dt: number, truck: Truck, time: number) {
    const tp = U.uTPos.value;
    for (const f of this.folk) {
      if (!f.on) continue;
      const dx = f.p.x - truck.p.x;
      const dz = f.p.z - truck.p.z;
      const d = Math.hypot(dx, dz);
      const tx = f.p.x - tp.x;
      const tz = f.p.z - tp.z;
      const td = U.uTR.value.w > 0.3 ? Math.hypot(tx, tz) : 1e9;
      f.t -= dt;
      let anim = 0;
      const closing = -(truck.v.x * -dx + truck.v.z * -dz) / (d || 1);
      if (f.mode !== 'dive' && d < 5.5 + Math.max(0, closing) * 0.42 && truck.speed > 3) {
        // Leap sideways, away from the truck's line of travel.
        const vl = truck.speed || 1;
        const side = Math.sign(dx * truck.v.z - dz * truck.v.x) || 1;
        f.v.set((truck.v.z / vl) * side * 8.5, 4.2, (-truck.v.x / vl) * side * 8.5);
        f.mode = 'dive';
        f.t = 2.4;
        this.onScream(f.p);
      }
      if (f.mode === 'dive') {
        f.v.y -= 11 * dt;
        f.p.addScaledVector(f.v, dt);
        const g = this.world.land.ground(f.p.x, f.p.z);
        if (f.p.y < g) {
          f.p.y = g;
          f.v.multiplyScalar(Math.exp(-6 * dt));
        }
        f.roll = damp(f.roll, f.t > 0.7 ? 1.45 : 0, 8, dt);
        if (f.t < 0) {
          f.mode = f.batch ? 'run' : 'film';
          f.roll = 0;
        }
      } else if (f.batch === 1) {
        f.h = td < 1200 ? Math.atan2(tx, tz) + Math.sin(f.i) * 0.7 : f.h;
        const sp = td < 500 ? 5.2 : 1.4;
        f.p.x += Math.sin(f.h) * sp * dt;
        f.p.z += Math.cos(f.h) * sp * dt;
        f.p.y = this.world.land.ground(f.p.x, f.p.z);
        anim = clamp(sp * 0.16, 0, 0.9);
      } else f.h = td < 2500 ? Math.atan2(-tx, -tz) : Math.atan2(-dx, -dz);
      // They bolt for shelter before the core arrives.
      if (td < U.uTR.value.x * 1.5 + 34) {
        this.hide(f);
        continue;
      }
      const h = this.herds[f.batch];
      _q.setFromAxisAngle(_v.set(0, 1, 0), f.h);
      if (f.roll > 0.01) _q.multiply(new THREE.Quaternion().setFromAxisAngle(_v.set(1, 0, 0), f.roll));
      h.mesh.setMatrixAt(f.i, _m.compose(f.p, _q, _v.set(1, 1, 1)));
      h.anim.setXY(f.i, time * 9 + f.i * 2, f.mode === 'dive' ? 0.9 : anim);
    }
    this.flush();
  }
}
