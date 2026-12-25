import * as THREE from 'three';
import { clamp, lerp, sat } from '../core/math';
import { blinks, followed, neverThin, room } from '../render/fine';
import { U, leanAt, snakeAt } from '../storm/shared';
import { Mesher } from '../vehicle/mesher';

/** Seconds from the roof to the road. */
export const THROW = 1.05;
const BALLS = 120;
const MAST = 3.6;
const rnd = (i: number, k: number) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

let body: THREE.BufferGeometry | null = null;
const shell = neverThin(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 }));
/** The drum itself, shared by the rack on the roof and the ones on the road. */
export function drum() {
  if (body) return body;
  const m = new Mesher(1).cyl(0, 0.2, 0, 0.78, 0.36, '#ee6a1c', [0, 0, 0], 0.55, 24).cyl(0, 0.42, 0, 0.5, 0.12, '#f4f2ea', [0, 0, 0], 0.3, 24).cyl(0, 0.05, 0, 0.84, 0.08, '#1b1e1f', [0, 0, 0], 0.84, 24);
  for (let i = 0; i < 8; i++) m.ball(Math.cos(i * 0.785) * 0.64, 0.3, Math.sin(i * 0.785) * 0.64, 0.09, 0.09, 0.09, i % 2 ? '#f4f2ea' : '#1b1e1f', 8);
  return (body = m.build());
}

/** Middle and radius of the funnel at a height, the same curve the storm is drawn with. */
function funnel(h: number, out: { x: number; z: number; r: number }) {
  const p = U.uTPos.value, top = U.uTTop.value, R = U.uTR.value, S = U.uTShape.value, t = clamp(h / R.z, 0, 1), k = leanAt(t), w = snakeAt(t) * S.x;
  out.x = p.x + top.x * k + w * Math.sin(t * 3.3 + S.y);
  out.z = p.z + top.y * k + w * Math.cos(t * 2.8 + S.y * 0.83);
  out.r = lerp(R.x * U.uTV.value.x, R.y, t ** U.uTRot.value.y);
}
const _f = { x: 0, z: 0, r: 0 };

/** A sensor package: thrown off the roof, lands on its feet, puts up a flashing mast, and goes up the funnel in pieces if the storm runs it over. */
export class Probe {
  readonly mesh = new THREE.Group();
  /** Closest the storm has come. */
  min = 1e9;
  done = false;
  readonly drum = new THREE.Mesh(drum(), shell);
  private mast: THREE.Mesh;
  private lamp: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private blink: { value: number };
  private lit = false;
  private balls: THREE.InstancedMesh | null = null;
  private t = 0;
  private up = -1;
  private seed = Math.random() * 9;
  /** It touched down. */
  onLand: () => void = () => {};

  constructor(private from: THREE.Vector3, readonly x: number, private y: number, readonly z: number) {
    const m = new Mesher(1).cyl(0, MAST / 2, 0, 0.045, MAST, '#e8e8e4').box(0.36, MAST - 0.42, 0, 0.7, 0.42, 0.03, '#ff5a14').box(0.36, MAST - 0.42, 0, 0.72, 0.12, 0.034, '#f6f4ec');
    this.mast = new THREE.Mesh(m.build(), shell);
    this.mast.scale.y = 0.01;
    this.lamp = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), new THREE.MeshBasicMaterial());
    this.blink = blinks(this.lamp.material);
    this.drum.castShadow = this.mast.castShadow = true;
    this.mesh.add(this.drum, this.mast, this.lamp);
    this.mesh.position.copy(from);
  }
  /** Just above the light, for its label. */
  top(out: THREE.Vector3) {
    return out.copy(this.mesh.position).setY(this.mesh.position.y + MAST + 1);
  }
  get landed() {
    return this.t >= THROW;
  }
  /** Whether the drum is flying, bouncing or going up. */
  get loose() {
    return this.mesh.visible && (this.up >= 0 || this.t < THROW + 1.2);
  }

  update(dt: number, cam: THREE.Vector3) {
    const was = this.t;
    this.t += dt;
    const o = this.mesh;
    if (this.up >= 0) return this.rise(dt, cam);
    const u = sat(this.t / THROW);
    if (u < 1) {
      // Over the side and forward, spinning flat like a discus.
      o.position.set(lerp(this.from.x, this.x, u), lerp(this.from.y, this.y, u) + 4 * 1.7 * u * (1 - u), lerp(this.from.z, this.z, u));
      this.drum.rotation.set(Math.sin(u * Math.PI) * 0.5, u * 9, 0);
    } else {
      if (was < THROW) this.onLand();
      const b = this.t - THROW;
      o.position.set(this.x, this.y + Math.abs(Math.sin(b * 9)) * 0.45 * Math.exp(-b * 5), this.z);
      this.drum.rotation.set(0, 9 + 2 * (1 - Math.exp(-b * 3)), 0);
      this.mast.scale.y = lerp(0.01, 1, sat((b - 0.15) / 0.35));
      this.mast.rotation.y = Math.atan2(U.uTPos.value.x - this.x, U.uTPos.value.z - this.z) + Math.sin(this.t * 7) * 0.2;
    }
    // The light stays big enough to see however far off it is.
    const d = o.position.distanceTo(cam), on = !this.done && (this.t * 2.2) % 1 < 0.55;
    const sh = d < 95;
    if (this.drum.castShadow !== sh) this.drum.castShadow = this.mast.castShadow = sh;
    this.lamp.position.y = 0.5 + (MAST - 0.4) * this.mast.scale.y;
    this.lamp.scale.setScalar(Math.max(0.17, d * 0.0062) * (on ? 1 : 0.55));
    this.blink.value = on === this.lit ? 0 : 1;
    this.lit = on;
    if (this.done) this.lamp.material.color.setRGB(0.12, 0.1, 0.1);
    else if (on) this.lamp.material.color.setRGB(9, 2.1, 0.25);
    else this.lamp.material.color.setRGB(0.6, 0.12, 0.02);
  }

  /** The storm has it: the lid blows and the sensors go up with the wind. */
  burst() {
    this.done = true;
    this.up = 0;
    this.mast.visible = this.lamp.visible = false;
    this.balls = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 8), followed(new THREE.MeshBasicMaterial()), BALLS);
    room(this.balls.geometry, BALLS);
    this.balls.frustumCulled = false;
    const c = new THREE.Color();
    for (let i = 0; i < BALLS; i++) this.balls.setColorAt(i, i % 3 ? c.setRGB(2.6, 0.85, 0.12) : c.setRGB(2.4, 2.2, 1.6));
    this.mesh.parent?.add(this.balls);
  }
  private rise(dt: number, cam: THREE.Vector3) {
    this.up += dt;
    const g = (i: number, h: number, spin: number, wide: number) => {
      funnel(h, _f);
      // Counter-clockwise from above, like everything else in there.
      const a = this.seed + rnd(i, 1) * 6.283 + this.up * spin, r = _f.r * wide + 3;
      return _p.set(_f.x + Math.cos(a) * r, U.uTPos.value.y + h, _f.z - Math.sin(a) * r);
    };
    this.mesh.position.copy(g(0, 6 + this.up * 24, 2.3, 1.15));
    this.drum.rotation.set(this.up * 3, this.up * 5, this.up * 2);
    this.mesh.visible = this.up < 6;
    const b = this.balls;
    if (!b) return;
    const go = b.geometry.getAttribute('aGo');
    for (let i = 0; i < BALLS; i++) {
      const k = rnd(i, 2), life = this.up - k * 1.6, h = 3 + 14 * rnd(i, 4) * sat(life) + Math.max(0, life) * (9 + 30 * rnd(i, 3));
      g(i, h, 1.4 + 1.3 * rnd(i, 5), 1.05 + 0.5 * rnd(i, 6));
      const d = _p.distanceTo(cam);
      _m.compose(_p, _q, _s.setScalar(life < 0 ? 0 : Math.max(0.3, d * 0.0024) * sat((7 - this.up) / 1.2)));
      // They have been somewhere before, or it is their first moment.
      b.getMatrixAt(i, _m2);
      if (_m2.elements[13] && dt > 0) { _p.sub(_s.setFromMatrixPosition(_m2)).divideScalar(dt); go.setXYZ(i, _p.x, _p.y, _p.z); }
      b.setMatrixAt(i, _m);
    }
    b.instanceMatrix.needsUpdate = go.needsUpdate = true;
    if (this.up > 7) this.drop();
  }
  private drop() {
    if (!this.balls) return;
    this.balls.removeFromParent();
    this.balls.geometry.dispose();
    (this.balls.material as THREE.Material).dispose();
    this.balls.dispose();
    this.balls = null;
  }
  /** Takes it off the map. */
  remove() {
    this.drop();
    this.mesh.removeFromParent();
    this.mast.geometry.dispose();
    this.lamp.geometry.dispose();
    this.lamp.material.dispose();
  }
}
