import * as THREE from 'three';
import { clamp, damp, hypot, Rng, sat, smooth, spring } from '../core/math';
import { followed, Gait, ghostly, room } from '../render/fine';
import { Ghost } from '../render/ghost';
import { through } from '../render/steady';
import { U, leanAt } from '../storm/shared';
import { luck, stance } from '../storm/survey';
import { part } from '../core/assets';
import { facing, reshade } from '../vehicle/wreck';
import { buildCar, CarKind, carMaterial, CarModel, farmPaint } from '../vehicle/cars';
import type { Truck } from '../vehicle/physics';
import { windAt } from '../world/debris';
import { gustAt } from '../world/sway';
import { Field } from '../world/land';
import { NIGHT } from '../world/parts';
import type { Road } from '../world/roads';
import type { Spot, World } from '../world/world';

const _w = new THREE.Vector3();
const _v = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _to = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
/** Wind ten metres up for a given wind at a car's height: the surveys count speed the first way. */
const TEN = 1.09;

/** Free-flying body: cars and cows once the storm or the truck has had a word with them. */
function tumble(o: { p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; w: THREE.Vector3 }, world: World, dt: number, drag: number, r: number, friction: number, lift = 0) {
  windAt(o.p.x, o.p.y + 1, o.p.z, _w);
  const rel = _v.copy(_w).sub(o.v);
  o.v.addScaledVector(rel, Math.min(0.6 / dt, drag * rel.length()) * dt);
  o.v.y += lift * drag * (rel.x * rel.x + rel.z * rel.z) * dt - 9.8 * dt;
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
    if (up.y > 0.35) o.w.addScaledVector(_w.crossVectors(up, _up), 9 * dt);
  }
  const l = o.w.length();
  if (l > 1e-3) o.q.premultiply(_q.setFromAxisAngle(_w.copy(o.w).divideScalar(l), Math.min(l, 9) * dt)).normalize();
}

export interface Car {
  group: THREE.Group;
  /** All of it that rides on the springs, and how far over it is on them: to the side and end on. */
  sprung: THREE.Group;
  rock: { side: { x: number; v: number }; end: { x: number; v: number } };
  /** Middle of the box it fills, in its own space, and half the size of it. */
  mid: THREE.Vector3; half: THREE.Vector3;
  shell: THREE.Mesh;
  panes: THREE.Mesh | null;
  paint: string;
  wheels: THREE.Object3D[];
  casters: THREE.Mesh[];
  shadow: boolean;
  /** What is bolted on. */
  kit: THREE.Mesh | null;
  /** How much of it is left out of the picture, 0 to 1, because it is between the camera and the truck, and for how many more seconds it is to stay so. */
  gone: number;
  clear: number;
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
  /** The wind that shifts it and the wind that rolls it, m/s, and whether the wind is pushing it along on its wheels. */
  odds: { slide: number; roll: number };
  skid: boolean;
  /** Turned this far from the way the lane runs: a roadblock, or somebody's bad day. */
  yaw: number;
  /** Where it stands when it is not on a road. */
  spot: Spot | null;
  /** A tractor for the fields, which traffic leaves alone. */
  farm?: boolean;
  /** Thrown by the storm at a marked spot: start, end, clock and flight time. */
  fly: { x0: number; y0: number; z0: number; x: number; z: number; t: number; T: number } | null;
  /** People it belongs to who are still outside, or below zero if nobody has looked who came in it. `off`: they are in it and want to be gone. */
  men: number;
  off: boolean;
  /** Picked up: angle and distance round the middle of the tornado, height above the ground there, how high it will go, and how long it has been up. */
  ride: { a: number; r: number; h: number; top: number; t: number } | null;
  /** How often in a row somebody looked and saw it up there. */
  shown: number;
  was: THREE.Vector3;
}

const PAINT = ['#7d8589', '#b3b6b2', '#5a1512', '#182c44', '#1d1f20', '#d2d0c6', '#6b5a3c', '#1f3b2e', '#8c3f16'];

/** Spots on and round the truck the camera should be able to see: to the side, and up, metres. */
const WATCH = [[0, 0.2], [-1, -0.2], [1, -0.2], [-0.7, 0.9], [0.7, 0.9], [0, -0.5]];
/** What the shared parts of a vehicle are made of while it goes from the picture, and the glass one that comes in its place. */
interface Veil { gear: THREE.Material; glass: THREE.Material; cracked: THREE.Material; ghost: Ghost | null; car: Car | null }
const GLASS = new THREE.Color(0.02, 0.025, 0.03), HUB = new THREE.Vector3();

/** Car windows that have broken and not fallen out. */
function shatterproof(m: THREE.MeshStandardMaterial) {
  const c = m.clone();
  c.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vL; vec2 gh(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }').replace('#include <color_fragment>', `
{ vec2 p = vec2(vL.x + vL.z * 0.9, vL.y * 1.2 - abs(vL.z) * 0.3) * 12.0, i = floor(p), f = fract(p), id = i; float a = 9.0, b = 9.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) { vec2 o = vec2(x, y); float d = length(o + gh(i + o) - f); if (d < a) { b = a; a = d; id = i + o; } else b = min(b, d); }
  float h = gh(id + 7.0).x; diffuseColor = mix(diffuseColor, vec4(0.62, 0.68, 0.66, 0.85), smoothstep(0.08, 0.0, b - a) * step(gh(id + 3.0).y, 0.8)); diffuseColor.a = max(diffuseColor.a, 0.35 + 0.4 * h); }`);
  };
  c.customProgramCacheKey = () => 'broken-pane';
  return ghostly(c);
}

export class Traffic {
  readonly cars: Car[] = [];
  readonly group = new THREE.Group();
  onHit: (c: Car, speed: number) => void = () => {};
  onNearMiss: (c: Car) => void = () => {};
  private gear = carMaterial(NIGHT);
  // One pass, not back then front: three.js works the shader out again for each of those, for every car, every frame.
  private pane = () => ghostly(through(new THREE.MeshStandardMaterial({ color: '#0b1012', opacity: 0.72, roughness: 0.04, metalness: 0.2, envMapIntensity: 2.2, side: THREE.DoubleSide, forceSinglePass: true })));
  private glass = this.pane();
  private cracked = shatterproof(this.glass);
  /** Paint is each vehicle's own. The rest they share, so one that is seen through borrows its own set for as long as that lasts. */
  private veils: Veil[] = Array.from({ length: 5 }, () => { const glass = this.pane(); return { gear: carMaterial(NIGHT), glass, cracked: shatterproof(glass), ghost: null, car: null }; });
  /** For the scene with the rain. */
  readonly ghosts = new THREE.Group();
  private rng = new Rng(4);

  private ready = false;

  constructor(private world: World, private low = false) {}

  init() {
    if (this.ready) return;
    this.ready = true;
    const kinds: CarKind[] = ['sedan', 'pickup', 'suv', 'suv', 'tour', 'pickup', 'sedan', 'police', 'news', 'tractor', 'semi', 'suv', 'pickup', 'sedan', 'suv', 'tour', 'pickup', 'suv', 'sedan', 'police', 'sedan', 'suv', 'pickup', 'sedan', 'suv', 'pickup'];
    kinds.forEach((k, i) => this.cars.push(this.make(k, PAINT[i % PAINT.length])));
    // These only ever stand in fields.
    for (let i = 0; i < 4; i++) this.cars.push(Object.assign(this.make('tractor', '#2f6b34', true), { farm: true }));
    // Never shown. It is here so that broken glass is got ready with everything else, not in the middle of the first crash.
    const spare = new THREE.Mesh(this.cars[0].model.glass!, this.cracked);
    spare.visible = false;
    spare.receiveShadow = true;
    this.group.add(spare);
    const most = 3 + this.cars.reduce((n, c) => Math.max(n, c.wheels.length), 0);
    for (const v of this.veils) this.ghosts.add((v.ghost = new Ghost(most, this.cars[0].model.body)).group);
  }

  private make(kind: CarKind, paint: string, plain = false): Car {
    const model = buildCar(kind, paint, NIGHT);
    if (plain) model.extra = null;
    const group = new THREE.Group(), sprung = new THREE.Group();
    group.add(sprung);
    const casters: THREE.Mesh[] = [];
    const add = (g: THREE.BufferGeometry | null, m: THREE.Material, shadow: boolean) => {
      if (!g) return null;
      const q = new THREE.Mesh(g, m);
      q.castShadow = shadow;
      q.receiveShadow = true;
      if (shadow) casters.push(q);
      sprung.add(q);
      return q;
    };
    const shell = add(model.body, model.mat, true)!;
    const kit = add(model.extra, this.gear, true);
    const panes = add(model.glass, this.glass, false);
    const wheels = model.wheels.map(([x, y, z]) => {
      // The wheel is modelled for the left side, so the right side faces the other way.
      const side = new THREE.Group();
      side.position.set(x, y, z);
      side.rotation.y = x < 0 ? Math.PI : 0;
      const m = new THREE.Mesh(model.wheel, model.mat);
      m.castShadow = true;
      m.userData.sign = x < 0 ? -1 : 1;
      casters.push(m);
      side.add(m);
      group.add(side);
      return m;
    });
    group.visible = false;
    this.group.add(group);
    const box = new THREE.Box3();
    for (const g of [model.body, model.extra]) if (g) { g.computeBoundingBox(); box.union(g.boundingBox!); }
    // Nearly down to the bottom of the tyres, but clear of the road, or its markings would be carried along by the car.
    box.min.y = 0.07;
    return {
      mid: box.getCenter(new THREE.Vector3()), half: box.getSize(new THREE.Vector3()).multiplyScalar(0.5).addScalar(0.02), group, sprung, rock: { side: { x: 0, v: 0 }, end: { x: 0, v: 0 } }, shell, panes, kit, gone: 0, clear: 0, paint, wheels, casters, shadow: true, model, kind, on: false, state: 'drive', odds: luck(1500), skid: false, road: null, s: 0, lane: 1, dir: 1, speed: 0, cruise: 20, heading: 0,
      p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), spin: 0, passed: false, hitT: 0, yaw: 0, fly: null, ride: null, shown: 0, was: new THREE.Vector3(), spot: null, men: -1, off: false,
    };
  }

  onCrash: (c: Car) => void = () => {};
  clear() {
    this.gone.clear();
    this.solid();
    for (const c of this.cars) {
      c.on = false;
      c.fly = c.ride = null;
      c.group.visible = false;
    }
  }
  get active() {
    return this.cars.reduce((n, c) => n + (c.on && !c.farm ? 1 : 0), 0);
  }

  drop(c: Car) {
    this.veil(c, (c.clear = 0));
    c.on = false;
    c.fly = c.ride = null;
    c.group.visible = false;
  }

  /** Puts an idle car on a road. `lane` is the signed offset from the centre line, right of the tangent. */
  place(road: Road | null, s: number, dir: 1 | -1, state: 'drive' | 'parked', cruise: number, want?: CarKind[], lane?: number, spot: Spot | null = null) {
    const farm = spot?.farm, idle = this.cars.filter((c) => !c.on && !!c.farm === !!farm && (!want || want.includes(c.kind)));
    if (!idle.length) return null;
    const c = farm ? idle[0] : this.rng.pick(idle);
    if (farm) farmPaint(c.model, (c.paint = farm.paint), farm.rim, farm.dead);
    // What stands in a yard or a field has its lights out.
    this.lamps(c, !spot);
    if (c.shell.geometry !== c.model.body) {
      c.shell.geometry.dispose();
      c.shell.geometry = c.model.body;
    }
    if (c.panes) {
      c.panes.visible = true;
      c.panes.material = this.glass;
    }
    c.wheels.forEach((m, i) => {
      const [wx, wy, wz] = c.model.wheels[i];
      m.parent!.position.set(wx, wy, wz);
      m.parent!.rotation.set(0, wx < 0 ? Math.PI : 0, 0);
    });
    c.on = true;
    c.state = state;
    c.road = road;
    c.s = s;
    c.dir = dir;
    c.spot = spot;
    c.lane = lane ?? (dir * (road?.half ?? 0)) / 2;
    // Nobody hurries on a tractor.
    c.cruise = c.kind === 'tractor' ? Math.min(cruise, 1.6 + Math.random() * 2.4) : cruise;
    c.speed = state === 'drive' ? c.cruise : 0;
    c.passed = false;
    c.hitT = 0;
    c.yaw = 0;
    c.men = -1;
    c.off = false;
    c.odds = luck(c.model.mass);
    c.skid = false;
    c.fly = c.ride = null;
    c.v.set(0, 0, 0);
    c.w.set(0, 0, 0);
    c.rock.side.x = c.rock.side.v = c.rock.end.x = c.rock.end.v = 0;
    this.follow(c, 0);
    c.group.visible = true;
    return c;
  }

  private lamps(c: Car, on: boolean) { c.model.mat.userData.u.uAwake.value = on ? 1 : 0; }

  /** Whether a parked car can pull out: not in front of the truck, which cannot see where it is going, nor into another car. */
  private free(c: Car, truck: Truck) {
    const fx = Math.sin(c.heading), fz = Math.cos(c.heading), al = (truck.p.x - c.p.x) * fx + (truck.p.z - c.p.z) * fz, aside = Math.abs((truck.p.x - c.p.x) * fz - (truck.p.z - c.p.z) * fx);
    if (aside < 30 && al < 9 && al > -40 - 7 * Math.max(0, truck.v.x * fx + truck.v.z * fz)) return false;
    return !this.cars.some((o) => o !== c && o.on && o.state === 'drive' && o.road === c.road && Math.abs(o.s - c.s + (o.dir * c.dir > 0 ? c.dir * 6 : 0)) < 15);
  }
  /** Off the shoulder and into its lane, the nose turned the way it goes. */
  private merge(c: Car, dt: number) {
    const to = (c.dir * c.road!.half) / 2, d = to - c.lane, v = clamp(d * 0.9, -0.24 * c.speed, 0.24 * c.speed);
    c.lane += v * dt;
    c.yaw = damp(c.yaw, -c.dir * Math.atan2(v, c.speed + 0.5), 6, dt);
    if (Math.abs(d) < 0.05 && Math.abs(c.yaw) < 0.01) { c.lane = to; c.yaw = 0; c.off = false; }
  }

  /** Pushed along on its wheels: it skids once the wind beats its tyres, swings end on like a weathervane, where there is less than half as much of it to push, and rolls only if the wind gets to its limit. */
  private slide(c: Car, dt: number) {
    windAt(c.p.x, c.p.y + 1, c.p.z, _w);
    const wx = _w.x, wz = _w.z, blow = hypot(wx, wz) * TEN, off = Math.atan2(wx, wz) - c.heading;
    if (blow > c.odds.roll * stance(off)) {
      c.skid = false;
      // Over it goes, away from the wind.
      c.v.x += wx * 0.1;
      c.v.z += wz * 0.1;
      c.v.y += 3;
      c.w.set(wz, 0, -wx).multiplyScalar(4 / Math.max(1, hypot(wx, wz))).add(_v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5));
      if (c.panes) c.panes.visible = false;
      return;
    }
    const rx = wx - c.v.x, rz = wz - c.v.z, rl = hypot(rx, rz), grip = 0.7 * 9.8, push = ((grip * (rl * TEN) ** 2) / c.odds.slide ** 2) * (c.v.x || c.v.z ? 0.42 + 0.58 * Math.abs(Math.sin(off)) : 1);
    const ax = (rx / (rl + 0.01)) * push, az = (rz / (rl + 0.01)) * push, sp = hypot(c.v.x, c.v.z);
    if (sp > 0.05 || push > grip) {
      c.v.x += ax * dt;
      c.v.z += az * dt;
      // Tyres scrub off a fixed amount however fast it goes, and it stops dead when that is more than it has.
      const n = hypot(c.v.x, c.v.z), f = Math.max(0, n - (grip + 0.7 * n) * dt) / (n + 1e-6);
      c.v.x *= f;
      c.v.z *= f;
      c.w.y += (Math.sin(2 * off) * 0.9 * Math.min(1.5, push / grip) - 1.6 * c.w.y) * dt;
    } else {
      c.v.set(0, 0, 0);
      c.w.y *= Math.exp(-6 * dt);
    }
    c.p.x += c.v.x * dt;
    c.p.z += c.v.z * dt;
    c.heading += c.w.y * dt;
    const L = this.world.land, sn = Math.sin(c.heading), cs = Math.cos(c.heading);
    c.p.y = L.ground(c.p.x, c.p.z);
    const nose = Math.atan2(L.ground(c.p.x + sn * 1.4, c.p.z + cs * 1.4) - L.ground(c.p.x - sn * 1.4, c.p.z - cs * 1.4), 2.8);
    const side = Math.atan2(L.ground(c.p.x + cs * 0.8, c.p.z - sn * 0.8) - L.ground(c.p.x - cs * 0.8, c.p.z + sn * 0.8), 1.6);
    c.q.setFromAxisAngle(_up, c.heading).multiply(_q.setFromAxisAngle(_v.set(1, 0, 0), -nose)).multiply(_q.setFromAxisAngle(_v.set(0, 0, 1), side));
  }

  /** The wind leans the body over on its springs, six degrees at most, and every gust rocks it. Seen from about 20 m/s. Wheels stay where they are. */
  private rock(c: Car, dt: number, near: boolean) {
    const { side, end } = c.rock, calm = !near || (c.state === 'loose' && !c.skid);
    if (!calm) {
      windAt(c.p.x, c.p.y + 1, c.p.z, _w);
      const v = hypot(_w.x - c.v.x, _w.z - c.v.z) * TEN * gustAt(c.p.x, c.p.z, this.t), off = Math.atan2(_w.x - c.v.x, _w.z - c.v.z) - c.heading, q = 0.055 * Math.min(1.9, (v / c.odds.slide) ** 2), long = c.model.len > 8, w = (long ? 0.8 : 1.5) * 6.2832;
      if (q > 0.004 || Math.abs(side.x) > 1e-4 || Math.abs(end.x) > 1e-4) {
        // Wind is never steady: a third or so of the push comes and goes.
        const kick = 0.45 * q * Math.sqrt(0.8 * w * w * w * dt), bell = () => (Math.random() + Math.random() + Math.random() - 1.5) * 2;
        side.v += bell() * kick * (0.35 + 0.65 * Math.abs(Math.sin(off)));
        end.v += bell() * kick * 0.4;
        spring(side, clamp(-Math.sin(off) * q, -0.105, 0.105), w, 0.2, dt);
        spring(end, clamp(Math.cos(off) * q * 0.35, -0.04, 0.04), w * 1.15, 0.24, dt);
        c.sprung.rotation.set(end.x, 0, side.x);
        return;
      }
    }
    side.x = side.v = end.x = end.v = 0;
    c.sprung.rotation.set(0, 0, 0);
  }

  /**
   * The core has it. It goes round with the wind and up, higher in a stronger tornado and lower the heavier it is, then gets thrown clear.
   * Real ones mostly tumble along the ground and only the strongest fly like this: see "what is wrong on purpose" in docs/physics.md.
   */
  private lift(c: Car) {
    const tp = U.uTPos.value, dx = c.p.x - tp.x, dz = c.p.z - tp.z, light = clamp((1600 / c.model.mass) ** 0.35, 0.45, 1);
    c.state = 'loose';
    c.skid = false;
    c.fly = null;
    c.ride = { a: Math.atan2(dz, dx), r: hypot(dx, dz), h: Math.max(0.2, c.p.y - tp.y), top: (6 + clamp((U.uTV.value.y - 48) / 32, 0.12, 1.1) * (45 + Math.random() * 65)) * light, t: 0 };
    c.w.set(Math.random() - 0.5, (Math.random() - 0.5) * 0.7, Math.random() - 0.5).normalize().multiplyScalar(1.5 + Math.random() * 2);
    if (c.panes) c.panes.visible = false;
    this.onLift(c);
  }
  private carry(c: Car, truck: Truck, dt: number) {
    const q = c.ride!, tp = U.uTPos.value, top = U.uTTop.value, R = U.uTR.value, rc = R.x * 1.4 + 12;
    q.t += dt;
    const go = Math.min(1, q.t * 0.9), left = clamp((q.top - q.h) / 14, 0, 1), light = clamp((1600 / c.model.mass) ** 0.3, 0.55, 1);
    const round = U.uTV.value.y * 0.62 * light * (0.35 + 0.65 * go), up = (3 + 15 * go) * light * left;
    q.h += up * dt;
    q.r = damp(q.r, 0.86 * (rc + 0.22 * q.h), 0.8, dt);
    q.a -= (round / Math.max(6, q.r)) * dt;
    const k = leanAt(clamp(q.h / R.z, 0, 1)), ca = Math.cos(q.a), sa = Math.sin(q.a);
    c.p.set(tp.x + top.x * k + ca * q.r, 0, tp.z + top.y * k + sa * q.r);
    c.p.y = Math.max(tp.y, this.world.land.ground(c.p.x, c.p.z)) + q.h;
    c.v.set(sa * round + U.uTMove.value.x, up, -ca * round + U.uTMove.value.y);
    const w = c.w.length();
    c.q.premultiply(_q.setFromAxisAngle(_w.copy(c.w).divideScalar(w), w * (0.5 + go) * dt)).normalize();
    if (R.w < 0.35) return void (c.ride = null);
    if (left > 0.12 || q.t < 2.2) return;
    // It lets go where the throw will not land on the truck, or on the road it still has to use.
    const T = Math.sqrt((2 * q.h) / 9.8), x = c.p.x + (c.v.x + ca * 7) * T * 0.9, z = c.p.z + (c.v.z + sa * 7) * T * 0.9;
    const away = hypot(x - truck.p.x, z - truck.p.z), out = hypot(x - tp.x, z - tp.z) > hypot(truck.p.x - tp.x, truck.p.z - tp.z) - 25;
    if (q.t < 16 && (away < 45 || (out && this.world.land.roads.nearest(x, z, 16)))) return;
    c.ride = null;
    c.v.x += ca * 7;
    c.v.z += sa * 7;
    c.v.y = 2;
  }
  onLift: (c: Car) => void = () => {};

  /** How far along a line you can see before a vehicle is in the way, 0..1. */
  sight(a: THREE.Vector3, b: THREE.Vector3, pad = 0.3) {
    let best = 1;
    for (const c of this.cars) {
      if (!c.on || c.ride || hypot(c.p.x - a.x, c.p.z - a.z) > a.distanceTo(b) + c.model.len) continue;
      best = Math.min(best, this.through(c, a, b, pad));
    }
    return best;
  }
  /** Where a line enters a vehicle's box, 0..1, or 2 if it misses. */
  private through(c: Car, a: THREE.Vector3, b: THREE.Vector3, pad: number) {
    _q.copy(c.q).invert();
    const o = _v.copy(a).sub(c.p).applyQuaternion(_q), e = _w.copy(b).sub(a).applyQuaternion(_q);
    let t0 = 0, t1 = 1;
    for (const [p, d, lo, hi] of [[o.x, e.x, -c.model.wid - pad, c.model.wid + pad], [o.y, e.y, -0.2, c.model.hgt + pad], [o.z, e.z, -c.model.len / 2 - pad, c.model.len / 2 + pad]]) {
      if (Math.abs(d) < 1e-6) {
        if (p < lo || p > hi) return 2;
        continue;
      }
      const u = (lo - p) / d, v = (hi - p) / d;
      t0 = Math.max(t0, Math.min(u, v));
      t1 = Math.min(t1, Math.max(u, v));
    }
    return t0 <= t1 ? t0 : 2;
  }
  /**
   * The camera stays where the player has put it, so a vehicle that gets between it and the truck, whose middle is at `to`, turns to glass. Of one that comes right up to
   * the lens nothing is drawn at all: nobody is ever to see one from the inside. From the driver's seat there is no `to`, and only that counts.
   */
  clearLens(dt: number, at: THREE.Vector3, to: THREE.Vector3 | null) {
    const far = to ? at.distanceTo(to) : 0, x = to ? (to.z - at.z) / Math.max(far, 1) : 0, z = to ? (at.x - to.x) / Math.max(far, 1) : 0;
    for (const c of this.cars) {
      if (!c.on) continue;
      // Once it is glass it takes a little more for it to turn back, or it would waver.
      const was = c.clear > 0;
      let off = 9;
      c.clear -= dt;
      if (hypot(c.p.x - at.x, c.p.z - at.z) < far + c.model.len) {
        const m = c.model, q = _v.copy(at).sub(c.p).applyQuaternion(_q.copy(c.q).invert());
        off = hypot(Math.max(0, Math.abs(q.x) - m.wid), Math.max(0, q.y - m.hgt, -0.2 - q.y), Math.max(0, Math.abs(q.z) - m.len / 2));
        if (to ? off < (was ? 1.5 : 1) || WATCH.some(([side, up]) => this.through(c, at, _to.set(to.x + x * side, to.y + up, to.z + z * side), was ? 0.3 : 0.05) < 1) : off < 0.25) c.clear = 0.3;
      }
      const k = clamp(c.gone + (c.clear > 0 ? dt : -dt) * 5, 0, 1);
      if (k || c.gone) this.veil(c, k, smooth(0.2, 1.4, off));
    }
  }
  /** Everything whole again. */
  solid() {
    for (const c of this.cars) if (c.gone) this.veil(c, (c.clear = 0));
  }
  private veil(c: Car, k: number, plain = 0) {
    c.gone = k;
    c.model.mat.userData.gone.value = k;
    let v = this.veils.find((q) => q.car === c);
    if (!v && k && (v = this.veils.find((q) => !q.car))) {
      v.car = c;
      if (c.kit) c.kit.material = v.gear;
      const paint = c.model.mat.userData.u.uPaint.value as THREE.Color;
      v.ghost?.take([{ mesh: c.shell, mid: c.mid, paint }, ...c.wheels.map((m) => ({ mesh: m as THREE.Mesh, mid: HUB, paint: GLASS })), ...(c.kit ? [{ mesh: c.kit, mid: c.mid, paint: null }] : []), ...(c.panes?.visible ? [{ mesh: c.panes, mid: c.mid, paint: GLASS }] : [])]);
    }
    // With so many in the way that there is no glass left, one goes altogether.
    c.group.visible = c.on && (!!v || k < 0.99);
    if (!v) return;
    v.ghost?.show(k * plain);
    for (const m of [v.gear, v.glass, v.cracked]) m.userData.gone.value = k;
    if (c.panes) { const broken = c.panes.material === this.cracked || c.panes.material === v.cracked; c.panes.material = k ? (broken ? v.cracked : v.glass) : broken ? this.cracked : this.glass; }
    if (k) return;
    if (c.kit) c.kit.material = this.gear;
    v.car = null;
  }

  private curbT = 0;
  private used = new Set<number>();
  /** Fills the kerb on Main Street as you come into town. */
  private kerb(dt: number, x: number, z: number) {
    if ((this.curbT -= dt) > 0) return;
    this.curbT = 0.4;
    if (Math.abs(x) > 460 || Math.abs(z) > 200) return void this.used.clear();
    const near = this.world.land.roads.nearest(60, 0, 20);
    if (!near) return;
    if (this.cars.reduce((n, c) => n + (c.on && c.state === 'parked' && !c.spot ? 1 : 0), 0) > 9) return;
    let best = -1, bd = 230;
    for (let i = 0; i < 44; i++) {
      const cx = -215 + (i >> 1) * 20.5, d = Math.abs(cx - x);
      // Leave gaps, the crossings, and anything already on screen alone.
      if (this.used.has(i) || (i * 7919) % 5 > 2 || [-120, 0, 120].some((q) => Math.abs(q - cx) < 13) || d > bd || d < 60) continue;
      best = i;
      bd = d;
    }
    if (best < 0) return;
    this.used.add(best);
    const side = best & 1 ? 1 : -1, a = near.road.samples.findIndex((q, i, l) => i > 0 && (l[i - 1].x - (-215 + (best >> 1) * 20.5)) * (q.x - (-215 + (best >> 1) * 20.5)) <= 0 && Math.abs(q.z) < 20);
    if (a < 0) return;
    const s = near.road.samples[a].s;
    if (this.cars.some((c) => c.on && c.road === near.road && Math.abs(c.s - s) < 8)) return;
    const c = this.place(near.road, s, side as 1 | -1, 'parked', 0, ['sedan', 'suv', 'pickup'], side * (near.road.half - 0.3));
    if (c) this.lamps(c, false);
  }

  private farmT = 0;
  /** Stands a tractor wherever one was left in a field. They come and go so far off that nobody sees it. */
  private fields(dt: number, x: number, z: number) {
    if ((this.farmT -= dt) > 0) return;
    this.farmT = 0.2;
    for (const c of this.cars) if (c.farm && c.on) {
      if (c.state !== 'parked') this.gone.add(c.spot!);
      else if (hypot(c.p.x - x, c.p.z - z) > 600) this.drop(c);
    }
    let best = null, bd = 590;
    for (const q of this.world.tractors) {
      const d = hypot(q.x - x, q.z - z);
      if (d < bd && !this.gone.has(q) && !this.cars.some((c) => c.on && c.spot === q)) { best = q; bd = d; }
    }
    if (best) this.place(null, 0, 1, 'parked', 0, ['tractor'], 0, best);
  }
  /** Tractors that are not where they were left any more. */
  private gone = new Set<Spot>();

  private yardT = 0;
  /** Stands a few cars on driveways and in farmyards round about, always leaving enough for the road. */
  private yards(dt: number, x: number, z: number) {
    if ((this.yardT -= dt) > 0) return;
    this.yardT = 0.3;
    let here = 0;
    for (const c of this.cars) {
      if (!c.on || !c.spot || c.farm) continue;
      if (c.state === 'parked' && hypot(c.p.x - x, c.p.z - z) > 330) this.drop(c);
      else here++;
    }
    if (here > 5 || this.cars.length - 4 - this.active < 11) return;
    let best = null, bd = 300;
    for (const q of this.world.drives) {
      const d = hypot(q.x - x, q.z - z);
      if (d > bd || d < (here ? 110 : 14) || this.cars.some((c) => c.on && (c.spot === q || hypot(c.p.x - q.x, c.p.z - q.z) < 6))) continue;
      best = q;
      bd = d;
    }
    if (best) this.place(null, 0, 1, 'parked', 0, ['sedan', 'pickup', 'suv'], 0, best);
  }

  private follow(c: Car, dt: number) {
    if (c.spot) {
      c.p.set(c.spot.x, this.world.land.ground(c.spot.x, c.spot.z) + c.spot.up, c.spot.z);
      c.heading = c.spot.h + c.yaw;
    } else {
      const a = this.world.land.roads.at(c.road!, c.s);
      c.p.set(a.x - a.tz * c.lane, 0, a.z + a.tx * c.lane);
      c.p.y = this.world.land.ground(c.p.x, c.p.z);
      c.heading = Math.atan2(a.tx * c.dir, a.tz * c.dir) + c.yaw;
    }
    c.v.set(Math.sin(c.heading) * c.speed, 0, Math.cos(c.heading) * c.speed);
    c.q.setFromAxisAngle(_up, c.heading);
    const ahead = this.world.land.ground(c.p.x + Math.sin(c.heading) * 1.6, c.p.z + Math.cos(c.heading) * 1.6);
    const behind = this.world.land.ground(c.p.x - Math.sin(c.heading) * 1.6, c.p.z - Math.cos(c.heading) * 1.6);
    c.q.multiply(_q.setFromAxisAngle(_v.set(1, 0, 0), -Math.atan2(ahead - behind, 3.2)));
    c.spin += (c.speed * dt) / c.model.r;
  }

  private t = 0;
  update(dt: number, truck: Truck) {
    this.t += dt;
    const s = Math.sin(truck.heading);
    const co = Math.cos(truck.heading);
    this.kerb(dt, truck.p.x, truck.p.z);
    this.yards(dt, truck.p.x, truck.p.z);
    this.fields(dt, truck.p.x, truck.p.z);
    for (const c of this.cars) {
      if (!c.on) continue;
      c.hitT -= dt;
      const dx = truck.p.x - c.p.x;
      const dz = truck.p.z - c.p.z;
      const d = hypot(dx, dz);
      if (d > (this.low ? 420 : 620)) {
        c.on = false;
        c.group.visible = false;
        continue;
      }
      if (c.state !== 'loose') {
        if (c.off && c.road) {
          if (c.state === 'drive') this.merge(c, dt);
          else if (this.free(c, truck)) { c.state = 'drive'; c.cruise = 23 + Math.random() * 5; }
        }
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
        c.speed = want < c.speed ? Math.max(want, c.speed - 9 * dt) : Math.min(want, c.speed + (c.cruise > 21 ? 5.2 : 3.5) * dt);
        c.s += c.speed * c.dir * dt;
        if (!c.spot && !c.road!.closed && (c.s < 5 || c.s > c.road!.length - 5)) {
          c.on = false;
          c.group.visible = false;
          continue;
        }
        this.follow(c, dt);
        windAt(c.p.x, c.p.y + 1, c.p.z, _w);
        // Most cars a tornado hits are pushed along on their wheels. Few go over.
        // Somebody at the wheel can hold it up to 47 m/s, which is what a chase pickup and a research car sat through without moving.
        // For play, anything on your way out holds on until 75, or the road you need fills up with sliding cars.
        const tp = U.uTPos.value, out = hypot(c.p.x - tp.x, c.p.z - tp.z) > hypot(truck.p.x - tp.x, truck.p.z - tp.z) - 12;
        if (hypot(_w.x, _w.z) * TEN > Math.max(c.odds.slide, out ? 75 : c.state === 'drive' ? 47 : 0)) {
          c.state = 'loose';
          c.skid = true;
          c.w.set(0, 0, 0);
          if (c.panes && Math.random() < 0.6) c.panes.visible = false;
        }
      } else if (c.ride) this.carry(c, truck, dt);
      else if (c.fly) {
        // A fixed arc, so the mark on the road never lies.
        const f = c.fly, g = this.world.land.ground(f.x, f.z) + 0.3;
        f.t += dt;
        const k = Math.min(1, f.t / f.T), vx = (f.x - f.x0) / f.T, vz = (f.z - f.z0) / f.T;
        c.p.set(f.x0 + vx * f.t, f.y0 + (g - f.y0) * k + 34 * 4 * k * (1 - k), f.z0 + vz * f.t);
        c.v.set(vx, 0, vz);
        const w = c.w.length();
        if (w > 0.01) c.q.premultiply(_q.setFromAxisAngle(_w.copy(c.w).divideScalar(w), w * dt)).normalize();
        if (k === 1) {
          c.fly = null;
          c.v.multiplyScalar(0.1);
          c.w.multiplyScalar(0.4);
          this.crumple(c, c.p.x + 1, c.p.z + 1, -0.7, -0.7, 1);
          this.onCrash(c);
        }
      } else if (c.skid) this.slide(c, dt);
      else {
        const fall = c.v.y;
        tumble(c, this.world, dt, clamp(5.5 / c.model.mass, 0.001, 0.005), 0.9, 2.2, 0.6);
        // Down from a height, hard.
        if (fall < -9 && c.v.y >= 0) {
          this.crumple(c, c.p.x + (Math.random() - 0.5) * 2, c.p.z + (Math.random() - 0.5) * 2, -0.7, -0.7, 1.1);
          this.onCrash(c);
        }
      }
      // Nothing the core goes over stays where it was.
      if (!c.ride && !c.fly && U.uTR.value.w > 0.6 && c.p.y < U.uTPos.value.y + 14) {
        const tp = U.uTPos.value, rc = U.uTR.value.x * 1.4 + 12;
        if (hypot(c.p.x - tp.x, c.p.z - tp.z) < rc * 0.8) this.lift(c);
      }

      if (!c.ride) this.contact(c, truck, s, co);
      if (!c.passed && c.state !== 'parked' && d < 4.6 && Math.abs(truck.long) > 9 && c.hitT < -1) {
        c.passed = true;
        this.onNearMiss(c);
      }
      this.rock(c, dt, d < (this.low ? 90 : 170));
      const sh = d < (this.low ? 55 : 95);
      if (sh !== c.shadow) {
        c.shadow = sh;
        for (const m of c.casters) m.castShadow = sh;
      }
      // They go on shining up there, and that is how you tell it from everything else that flies about.
      const glow = c.model.mat.userData.u.uAloft as { value: number };
      glow.value = !c.farm && (c.ride || c.fly) ? Math.min(1, glow.value + dt * 3) : Math.max(0, glow.value - dt * 1.5);
      c.group.position.copy(c.p);
      c.group.quaternion.copy(c.q);
      for (const w of c.wheels) w.rotation.x = c.spin * w.userData.sign;
    }
  }

  /** Folds the bodywork up where it was hit: the panel met first moves most, the sheets behind it buckle up and out. The car gets its own copy of the shell the first time. */
  private crumple(c: Car, x: number, z: number, nx: number, nz: number, amount: number) {
    if (c.shell.geometry === c.model.body) {
      const g = c.model.body.clone();
      const a = g.getAttribute('position');
      const f = new Float32Array(a.count * 3);
      for (let i = 0; i < a.count; i++) f.set([a.getX(i), a.getY(i), a.getZ(i)], i * 3);
      g.setAttribute('position', new THREE.BufferAttribute(f, 3));
      g.setAttribute('aHurt', new THREE.BufferAttribute(new Float32Array(a.count), 1));
      g.userData.rest = f.slice();
      if (g.index) {
        const n = g.getAttribute('normal'), m = new Float32Array(a.count * 3);
        for (let i = 0; i < a.count; i++) m.set([n.getX(i), n.getY(i), n.getZ(i)], i * 3);
        g.setAttribute('normal', new THREE.BufferAttribute(m, 3));
        g.userData.norm = m.slice();
        g.userData.flat = facing(f, g.index.array, new Float32Array(f.length));
      }
      c.shell.geometry = g;
    }
    const g = c.shell.geometry;
    const pos = g.getAttribute('position') as THREE.BufferAttribute, hurt = g.getAttribute('aHurt') as THREE.BufferAttribute;
    const a = pos.array as Float32Array, h = hurt.array as Float32Array;
    const rest = g.userData.rest as Float32Array;
    _q.copy(c.q).invert();
    const at = _v.set(x - c.p.x, 0, z - c.p.z).applyQuaternion(_q);
    const lx = clamp(at.x, -c.model.wid, c.model.wid), lz = clamp(at.z, -c.model.len / 2, c.model.len / 2);
    const n = _w.set(nx, 0, nz).applyQuaternion(_q);
    const nl = hypot(n.x, n.z) || 1, ux = n.x / nl, uz = n.z / nl;
    const D = Math.min(0.55, amount * 0.44), L = 0.45 + amount * 1.05, w0 = 0.35 + amount * 0.45, w1 = 0.95 + amount * 0.8;
    for (let i = 0, v = 0; i < a.length; i += 3, v++) {
      const px = rest[i], py = rest[i + 1], pz = rest[i + 2], dx = px - lx, dz = pz - lz;
      const s = dx * ux + dz * uz, side = Math.abs(dz * ux - dx * uz);
      if (s > L || side > w1 || hypot(a[i] - px, a[i + 2] - pz) > 0.62) continue;
      const w = (1 - smooth(w0, w1, side)) * (1 - 0.45 * smooth(1.05, 1.5, py)), t = clamp(s / L, 0, 1);
      if (w < 0.01) continue;
      const r = Math.sin(px * 7.3 + py * 4.1 + 1.7) * 0.5 + Math.sin(pz * 6.1 - py * 8.3 + px * 3.7) * 0.5;
      const k = w * (1 - t) ** 1.25, push = D * k * (0.88 + 0.2 * r), fold = w * 4 * t * (1 - t) * D * (0.14 + 0.24 * Math.sin(s * 10 + r * 1.2));
      a[i] += ux * push + (px / c.model.wid) * (1 - Math.abs(ux)) * fold;
      a[i + 1] += clamp((py - 0.35) / 0.6, -0.3, 1.1) * fold * 1.5 + Math.sin(px * 11 + pz * 13) * 0.02 * k;
      a[i + 2] += uz * push + ((pz / c.model.len) * 2) * (1 - Math.abs(uz)) * fold;
      h[v] = Math.min(1, h[v] + D * (k + w * t * (1 - t)) * 2.1);
    }
    pos.needsUpdate = hurt.needsUpdate = true;
    if (g.index) reshade(a, g.index.array, g.userData.norm, g.userData.flat, g.getAttribute('normal') as THREE.BufferAttribute);
    // A wheel caught in it is knocked out of line.
    c.wheels.forEach((m, i) => {
      const [wx, , wz] = c.model.wheels[i], near = hypot(wx - lx, wz - lz);
      if (near > 1 || amount < 0.4) return;
      const o = m.parent!, k = amount * (1 - near) * 0.5;
      o.rotation.z = Math.sign(wx) * k * (wx < 0 ? -1 : 1);
      o.rotation.y = (wx < 0 ? Math.PI : 0) + k * 0.8;
      o.position.x = wx + ux * k * 0.4;
      o.position.z = wz + uz * k * 0.5;
    });
    if (!c.panes || !c.panes.visible) return;
    if (amount > 0.6) {
      c.panes.visible = false;
      this.onGlass(c, amount);
    } else if (amount > 0.22) c.panes.material = this.cracked;
  }
  /** A car's windows have gone. */
  onGlass: (c: Car, amount: number) => void = () => {};

  private contact(c: Car, truck: Truck, s: number, co: number) {
    if (Math.abs(c.p.y - truck.p.y) > 2.4) return;
    _v.set(0, 0, 1).applyQuaternion(c.q);
    const n = c.model.len > 8 ? 12 : 3;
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
        const j = (-vn * 1.07) / (1 / m1 + 1 / m2);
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
          c.skid = false;
          c.v.x -= (o.nx * j) / m2;
          c.v.z -= (o.nz * j) / m2;
          // No hit is perfectly square, so the car glances off toward whichever side it is already on.
          const tx = -o.nz, tz = o.nx;
          const off = (c.p.x - truck.p.x) * tx + (c.p.z - truck.p.z) * tz;
          const slip = (Math.abs(off) > 0.12 ? Math.sign(off) : c.lane > 0 ? 1 : -1) * Math.min(6, 1.2 + -vn * 0.24);
          c.v.x += tx * slip;
          c.v.z += tz * slip;
          c.w.y += slip * 0.16 * (Math.abs(rx * tx + rz * tz) > 0.2 ? 1.4 : 1);
          c.v.y += Math.min(1.1, -vn * 0.045);
          c.w.y += (Math.random() - 0.5) * -vn * 0.16;
          c.w.addScaledVector(_w.set(-o.nz, 0, o.nx), -vn * 0.012);
          if (c.hitT < 0) {
            c.hitT = 0.4;
            c.passed = true;
            this.crumple(c, o.cx + o.nx * r, o.cz + o.nz * r, -o.nx, -o.nz, clamp(-vn / 13, 0.15, 1.2));
            this.onHit(c, -vn * (0.34 + share * 0.6));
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

/** Where a cow's legs hinge, and how far they fold when it lies down. */
const HIP = 0.78, TUCK = 1.32;

/** Instanced cattle whose legs swing in the vertex shader. A swing below zero tucks them under, for lying down. */
class Herd {
  readonly mesh: THREE.InstancedMesh;
  readonly anim: THREE.InstancedBufferAttribute;
  readonly go: THREE.InstancedBufferAttribute[];
  /** Height of its underside when lying with its legs tucked in. */
  readonly belly: number;
  constructor(n: number) {
    const { geo, mat: src } = part('cow', 'cow')!;
    const p = geo.getAttribute('position');
    const limb = new Float32Array(p.count * 3);
    const low: number[] = [];
    // Everything below the belly line at either end belongs to a leg. Legs hinge at HIP, fore or aft, and swing in diagonal pairs.
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i), z = p.getZ(i), front = z > 0.1 && z < 0.55, back = z < -1.02;
      if (y < HIP && (front || back)) {
        limb.set([front ? 1 : -1, front === p.getX(i) > 0 ? 0 : Math.PI, front ? 0.3 : -1.18], i * 3);
        low.push(HIP + (y - HIP) * Math.cos(TUCK) + (z - limb[i * 3 + 2]) * Math.sin(front ? -TUCK : TUCK));
      } else low.push(y);
    }
    // The odd stray point may sink into the mattress; it is soft.
    this.belly = low.sort((a, b) => a - b)[Math.floor(p.count * 0.03)];
    geo.setAttribute('aLimb', new THREE.BufferAttribute(limb, 3));
    this.anim = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    geo.setAttribute('aAnim', this.anim);
    this.go = room(geo, n);
    const mat = new THREE.MeshStandardMaterial({ map: src.map, roughness: 0.82 });
    mat.onBeforeCompile = (s) => {
      s.uniforms.uNoise3 = U.uNoise3;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 aAnim; attribute vec3 aLimb; varying float vId; varying vec3 vL;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
vId = aAnim.z; vL = position;
if (aLimb.x != 0.0) {
  float a = aAnim.y < 0.0 ? -aLimb.x * (${TUCK} + 0.015 * sin(aAnim.x + aLimb.y)) : sin(aAnim.x + aLimb.y) * aAnim.y;
  a *= smoothstep(0.0, 0.14, ${HIP} - position.y); vec2 q = vec2(position.y - ${HIP}, position.z - aLimb.z);
  transformed.y = ${HIP} + q.x * cos(a) + q.y * sin(a); transformed.z = aLimb.z + q.y * cos(a) - q.x * sin(a);
}`);
      // Some of the herd are red Holsteins. The fraction of the number says how much larger than life one is drawn: far off in the dust her light patches need some help to stand out.
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nprecision highp sampler3D; uniform sampler3D uNoise3; varying float vId; varying vec3 vL; float fur;')
        .replace('#include <map_fragment>', `#include <map_fragment>
float lum = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
if (fract(floor(vId + 0.001) * 0.37) > 0.62) diffuseColor.rgb = mix(vec3(0.17, 0.062, 0.028) + diffuseColor.rgb * 0.6, diffuseColor.rgb, smoothstep(0.05, 0.3, lum));
// A coat, not paint: hair that lies back along the body, cream and grey in the white, a rusty cast on the dark, and mud up the legs and under the belly.
fur = 0.5;
if (length(vViewPosition) < 45.0) {
  vec3 at = vL + floor(vId) * 0.137; float big = texture(uNoise3, at * 1.1).r, mid = texture(uNoise3, at * vec3(6.0, 6.0, 1.7)).r; fur = texture(uNoise3, at * vec3(17.0, 15.0, 3.4)).r;
  float pale = smoothstep(0.25, 0.6, lum), mud = clamp(smoothstep(0.95, 0.25, vL.y + (big - 0.5) * 1.3 + (mid - 0.5) * 0.5), 0.0, 1.0);
  diffuseColor.rgb = mix(diffuseColor.rgb * (0.75 + 0.6 * fur) + vec3(0.030, 0.017, 0.010) * smoothstep(0.35, 0.75, big) * (0.4 + fur), diffuseColor.rgb * mix(vec3(0.70, 0.62, 0.50), vec3(0.98, 0.96, 0.93), smoothstep(0.30, 0.62, big * 0.6 + mid * 0.4)) * (0.80 + 0.36 * fur), pale);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.135, 0.092, 0.058) * (0.6 + 0.8 * mid), mud * smoothstep(0.36, 0.60, mid * 0.6 + fur * 0.4 + mud * 0.22) * 0.8);
}`)
        // Tufts catch the light on one side. How the hair changes from dot to dot says which way they lean, so nothing more is looked up.
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ float d = length(vViewPosition); if (d < 25.0) { vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), r1 = cross(py, normal), r2 = cross(normal, px); float det = dot(px, r1); vec3 g = sign(det) * (clamp(dFdx(fur), -0.2, 0.2) * r1 + clamp(dFdy(fur), -0.2, 0.2) * r2) * 0.028 * smoothstep(25.0, 8.0, d); normal = normalize(abs(det) * normal - g); } }`)
        .replace('#include <opaque_fragment>', 'outgoingLight *= 1.0 + 1.2 * max(0.0, fract(vId + 0.001) - 0.001);\n#include <opaque_fragment>');
    };
    this.mesh = new THREE.InstancedMesh(geo, followed(mat), n);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    for (let i = 0; i < n; i++) this.mesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
  }
}

export interface Cow {
  i: number; on: boolean; state: 'graze' | 'run' | 'air' | 'roof' | 'down';
  p: THREE.Vector3; v: THREE.Vector3; q: THREE.Quaternion; w: THREE.Vector3; heading: number; speed: number; t: number; landed: number;
  /** Set when the cattle job throws this cow at a known landing spot. */
  target: THREE.Vector3 | null; slot: number;
  /** Already put in her place this frame by whoever set the target. Moving her on from there as well would make her shake. */
  led: boolean;
  /** Standing on a road until something comes. */
  road: boolean;
  /** Drawn that many times as large: a cow a furlong up is a speck otherwise. */
  size: number;
  /** Where it touched down on the truck, in the truck's own space. */
  from: THREE.Vector3; fromQ: THREE.Quaternion;
  animX: number; animY: number; gait: Gait;
}

export class Cattle {
  readonly cows: Cow[] = [];
  readonly group = new THREE.Group();
  private herd: Herd | null = null;
  belly = 0;
  private eye = new THREE.Vector3();
  onMoo: (c: Cow, loud: boolean) => void = () => {};
  onLand: (c: Cow) => void = () => {};
  onBump: (c: Cow, speed: number) => void = () => {};

  constructor(private world: World) {
    for (let i = 0; i < 34; i++)
      this.cows.push({ i, on: false, state: 'graze', p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), heading: 0, speed: 0, t: 0, landed: 0, target: null, slot: 0, led: false, road: false, size: 1, from: new THREE.Vector3(), fromQ: new THREE.Quaternion(), animX: 0, animY: 0, gait: new Gait() });
  }
  init() {
    if (this.herd) return;
    this.herd = new Herd(34);
    this.belly = this.herd.belly;
    this.group.add(this.herd.mesh);
  }
  clear() {
    for (const c of this.cows) this.remove(c);
    if (!this.herd) return;
    this.herd.mesh.count = 0;
    this.herd.mesh.visible = false;
    this.herd.mesh.castShadow = false;
  }
  remove(c: Cow) {
    c.on = false;
    c.target = null;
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
    c.q.setFromAxisAngle(_up, c.heading);
    c.speed = 0;
    c.t = Math.random() * 5;
    c.target = null;
    c.led = false;
    c.landed = 0;
    c.road = false;
    c.size = 1;
    c.animX = 0;
    c.animY = 0;
    return c;
  }
  /** Keeps grazing cattle in pasture around the player. */
  populate(at: THREE.Vector3, dirX: number, dirZ: number, want: number) {
    let n = 0;
    for (const c of this.cows) {
      if (!c.on) continue;
      if (c.state !== 'roof' && !c.target && hypot(c.p.x - at.x, c.p.z - at.z) > 420) this.remove(c);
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
    this.eye.copy(truck.p);
    for (const c of this.cows) {
      if (!c.on || c.state === 'roof') continue;
      const dx = c.p.x - truck.p.x;
      const dz = c.p.z - truck.p.z;
      const d = hypot(dx, dz);
      c.t -= dt;
      if (c.state === 'air' || c.state === 'down') {
        if (c.target) {
          // Scripted arc, so the landing marker never lies.
          c.v.y -= 9.8 * dt;
          if (!c.led) c.p.addScaledVector(c.v, dt);
          c.led = false;
          const l = c.w.length();
          c.q.premultiply(_q.setFromAxisAngle(_w.copy(c.w).divideScalar(l || 1), l * dt)).normalize();
          if (c.p.y < this.world.land.ground(c.p.x, c.p.z) + 0.2) {
            c.target = null;
            c.size = 1;
            c.v.multiplyScalar(0.25);
            c.landed = 0;
            this.onLand(c);
          }
        } else {
          // Six times the pull a real 670 kg cow would feel. They are supposed to fly.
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
          const td = U.uTR.value.w > 0.3 ? hypot(tx, tz) : 1e9;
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
          const x0 = c.p.x, z0 = c.p.z;
          c.p.x += Math.sin(c.heading) * c.speed * dt;
          c.p.z += Math.cos(c.heading) * c.speed * dt;
          c.p.y = c.road ? this.world.land.ground(c.p.x, c.p.z) : this.world.land.terrain(c.p.x, c.p.z);
          let way = c.heading;
          if (c.speed > 0.2 && this.world.shove(c.p, 0.6)) {
            // Up against a fence or a wall: along it, whichever way is nearer to where it wants to go, and no running on the spot.
            const mx = c.p.x - x0, mz = c.p.z - z0, l = hypot(mx, mz) / dt;
            c.speed = Math.min(c.speed, l + 0.6);
            if (l > 0.3) way = Math.atan2(mx, mz);
            if (c.state === 'run' && !panic) c.heading += (c.i % 2 ? 1 : -1) * 2 * dt;
          }
          c.q.slerp(_q.setFromAxisAngle(_up, way), sat(dt * 6));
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
  }

  pose(c: Cow, time: number) {
    const air = c.state === 'air' || c.state === 'down';
    if (c.state === 'roof') {
      c.animX = time * 0.7 + c.i;
      c.animY = -1;
      return;
    }
    c.animX = air ? time * 15 + c.i : time * (3 + c.speed * 1.1) + c.i;
    c.animY = air ? 0.75 : clamp(c.speed * 0.13, 0, 0.8);
  }

  flush(dt: number) {
    if (!this.herd) return;
    let n = 0, near = false;
    for (const c of this.cows) {
      if (!c.on) continue;
      // However large, she turns about her own middle.
      const big = c.size - 1;
      this.herd.mesh.setMatrixAt(n, _m.compose(big > 0 ? _w.set(0, -0.95 * big, 0).applyQuaternion(c.q).add(c.p) : c.p, c.q, _v.setScalar(c.size)));
      this.herd.anim.setXYZ(n, c.animX, c.animY, c.i + Math.min(0.9, big * 0.27));
      const { go, spin } = c.gait.look(c.p, c.q, dt), up = c.state === 'roof' ? 0 : 1;
      this.herd.go[0].setXYZ(n, go.x * up, go.y * up, go.z * up);
      this.herd.go[1].setXYZ(n, spin.x * up, spin.y * up, spin.z * up);
      n++;
      if (!near && (c.state === 'roof' || hypot(c.p.x - this.eye.x, c.p.z - this.eye.z) < 90)) near = true;
    }
    this.herd.mesh.count = n;
    this.herd.mesh.visible = n > 0;
    this.herd.mesh.castShadow = near;
    if (n > 0) {
      this.herd.mesh.instanceMatrix.needsUpdate = true;
      this.herd.anim.needsUpdate = this.herd.go[0].needsUpdate = this.herd.go[1].needsUpdate = true;
    }
  }
}
