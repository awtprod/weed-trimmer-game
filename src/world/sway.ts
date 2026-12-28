import * as THREE from 'three';
import { clamp, hypot, noise2, SpatialHash } from '../core/math';
import { windAt } from './debris';
import type { Structure } from './parts';

/**
 * How built things give before they break. Each has a place in two small pictures the graphics card reads: one says where its foot is and how it bends, the other how
 * far its top has been pushed over by now, and how far it had been in the last picture. Everything fixed to it goes by the height it is at, so nothing comes apart:
 * posts bend from the foot, walls lean, wires hang from where their poles have got to. On top of that a sheet flaps on the edge it is nailed by, and loose fittings rattle.
 */
interface Give {
  /** How tall, metres; how often it swings, a second; how far its top is pushed by 45 m/s, metres; how soon that dies down, 0..1. */
  tall: number; hz: number; tip: number; damp: number;
  /** 1 leans like a wall, 2 bends like a rod. */
  bend: number;
  /** How far it wrings about its post in 45 m/s, radians. */
  wring?: number;
  /** What whirls on it: how high and how far forward the hub is, how fast it goes round for each m/s of wind, and the most, radians a second. */
  hub?: [up: number, out: number, rate: number, most: number];
}
const give = (tall: number, hz: number, tip: number, damp: number, bend: number, wring?: number, hub?: Give['hub']): Give => ({ tall, hz, tip, damp, bend, wring, hub });
/** Rates of poles, lamps and houses are in the range that has been measured, see docs/physics.md; how far things go was chosen by eye. */
export const GIVE: Record<string, Give> = {
  pole: give(9.4, 1.6, 0.45, 0.03, 1.8), light: give(5.8, 2.6, 0.2, 0.012, 1.8, 0.02), sign: give(2.7, 3.3, 0.15, 0.04, 1.6, 0.2), billboard: give(8.4, 1.6, 0.2, 0.05, 1.5, 0.014),
  fence: give(1.3, 4.4, 0.06, 0.09, 1.4), mailbox: give(1.35, 4, 0.07, 0.05, 1.5, 0.12), marker: give(1.1, 4.6, 0.2, 0.05, 1.7, 0.25), gate: give(1.4, 2.4, 0.05, 0.05, 1.2), meter: give(1.35, 6, 0.035, 0.03, 1.6), board: give(1, 5, 0.09, 0.08, 1),
  windmill: give(10.4, 1.7, 0.16, 0.04, 1.3, 0, [9.9, 0.5, 0.5, 10]), turbine: give(80, 0.33, 1.2, 0.02, 1.7, 0, [79.6, 6.4, 0.011, 0.5]),
  house: give(8, 4.5, 0.05, 0.08, 1.1), shop: give(8.6, 4, 0.035, 0.08, 1.2), church: give(18, 1.5, 0.2, 0.05, 1.5), barn: give(9.6, 2.3, 0.13, 0.06, 1.1), shed: give(3.4, 3.4, 0.09, 0.07, 1), trailer: give(3.4, 2, 0.12, 0.07, 1), gas: give(5.8, 2, 0.1, 0.04, 1.2, 0.004),
  silo: give(10, 2.4, 0.07, 0.05, 1.3), leg: give(27, 1.1, 0.3, 0.03, 1.4), tower: give(36, 0.7, 0.3, 0.03, 1.4), elevator: give(42, 1.2, 0.05, 0.05, 1.3), mast: give(62, 0.55, 0.9, 0.03, 1.2), pylon: give(36, 0.9, 0.32, 0.03, 1.5), blind: give(5, 1.4, 0.3, 0.05, 1.1), ruin: give(6, 1.3, 0.35, 0.05, 1.1), pivot: give(4.4, 1.2, 0.26, 0.05, 1.1),
  bale: give(1.6, 2.2, 0.07, 0.12, 1), stack: give(4, 2, 0.1, 0.1, 1.2), wagon: give(2.8, 1.7, 0.12, 0.07, 1), feeder: give(1.2, 3.4, 0.05, 0.07, 1), dumpster: give(1.5, 3, 0.045, 0.1, 1), bench: give(1, 4.5, 0.02, 0.1, 1), propane: give(1.7, 3.5, 0.02, 0.1, 1), cone: give(0.75, 4, 0.12, 0.1, 1), battery: give(6.5, 2.5, 0.05, 0.05, 1.2), pumpjack: give(6, 2, 0.05, 0.04, 1.2),
};

/** Sheet, board or cloth held along one edge. `free` is the side that lifts and `to` the way it lifts, in the piece's own directions; `far` how far, as a share of its length. */
export interface Flap { free: Way; to: Way; far: number; cloth?: boolean }
type Way = '+x' | '-x' | '+y' | '-y' | '+z' | '-z';
const RATTLE = 1, WHIRL = 99;
/** That as one number, see `loose` below. */
export const flapCode = (f: Flap | 'whirl' | undefined) => {
  if (f === 'whirl') return WHIRL;
  if (!f) return RATTLE;
  const w = (d: Way) => ['x', 'y', 'z'].indexOf(d[1]);
  return 2 + w(f.free) + (f.free[0] === '-' ? 3 : 0) + 6 * w(f.to) + (f.to[0] === '-' ? 18 : 0) + (f.cloth ? 36 : 0);
};

const ACROSS = 64;
/** Handed to every material whose things can give. */
export const SWAY = { uSway: { value: null as THREE.Texture | null }, uFoot: { value: null as THREE.Texture | null }, uBlow: { value: 0 } };

/** For `leaned`: all that a thing's parts, the sign on it and the wires tied to it have in common. */
export const GLSL_LEAN = /* glsl */ `
uniform highp sampler2D uSway; uniform highp sampler2D uFoot; uniform float uBlow;
ivec2 swayCell(int i, int k){ return ivec2((i % ${ACROSS}) * 2 + k, i / ${ACROSS}); }
// How far a point at rest at p has gone. foot: where it stands, and one over its height; way: how it bends, where its hub is, its heading; s: how far its top is over, the wind there, how far it has wrung or whirled round.
vec3 leaned(vec3 p, vec4 foot, vec4 way, vec4 s){
  float k = pow(clamp((p.y - foot.y) * foot.w, 0.0, 1.6), way.x); vec3 d = vec3(s.x * k, 0.0, s.y * k);
  if (way.y <= 0.0 && s.w != 0.0) { vec2 r = p.xz - foot.xz; float a = s.w * min(k, 1.0), c = cos(a) - 1.0, n = sin(a); d.xz += vec2(c * r.x + n * r.y, c * r.y - n * r.x); }
  return d;
}`;
/** For things made of parts: `iSway` is which structure (from 1; 0 for none), how it is fixed, the wind that takes it off and how far it moves. */
export const GLSL_GIVE = /* glsl */ `${GLSL_LEAN}
attribute vec4 iSway;
vec3 loose(vec3 p, vec3 q, vec3 psc, float sp, float t){
  int c = int(iSway.y + 0.5); if (c == 0) return vec3(0.0);
  float r = sp / iSway.z, ph = fract(sin(dot(instanceMatrix[3].xyz, vec3(12.9898, 78.233, 37.719))) * 43758.5453) * 6.2832;
  if (c == ${RATTLE}) return iSway.w * smoothstep(0.45, 1.0, r) * vec3(sin(t * 41.0 + ph), 0.6 * sin(t * 53.0 + ph * 2.3), sin(t * 47.0 + ph * 1.7)) * (0.55 + 0.45 * sin(t * 5.3 + ph * 3.1));
  c -= 2; bool cloth = c >= 36; int a = c % 3, b = (c / 6) % 3; float u = clamp(((c / 3) % 2 == 0 ? q[a] : -q[a]) + 0.5, 0.0, 1.0), up = (c / 18) % 2 == 0 ? 1.0 : -1.0, on = smoothstep(cloth ? 0.2 : 0.5, 1.0, r);
  // Cloth has a wave running through it from one end to the other. Sheets lift and slam one by one.
  float k = cloth ? (0.42 + 0.38 * sin(t * 13.0 - dot(p.xz, vec2(1.15, 1.05))) + 0.17 * sin(t * 21.0 - dot(p.xz, vec2(2.1, 1.9)))) * u : (0.12 + 0.88 * (0.5 + 0.5 * sin(t * 21.0 + ph)) * (0.5 + 0.5 * sin(t * 6.7 + ph * 1.9))) * u * sqrt(u);
  return instanceMatrix[b].xyz * (up * on * iSway.w * psc[a] * max(k, 0.0) / max(psc[b], 1e-4));
}
vec3 given(vec3 p, vec3 q, vec3 psc, vec4 foot, vec4 way, vec4 s, float t){
  vec3 d = leaned(p, foot, way, s);
  if (int(iSway.y + 0.5) == ${WHIRL}) { vec3 ax = vec3(sin(way.w), 0.0, cos(way.w)), r = p - foot.xyz - vec3(0.0, way.y, 0.0) - ax * way.z; return d + (r - ax * dot(ax, r)) * (cos(s.w) - 1.0) + cross(ax, r) * sin(s.w); }
  return d + loose(p, q, psc, s.z, t);
}
// A way in the world as one in the piece's own measure.
vec3 inward(vec3 d, vec3 psc){ return vec3(dot(d, instanceMatrix[0].xyz), dot(d, instanceMatrix[1].xyz), dot(d, instanceMatrix[2].xyz)) / max(psc * psc, vec3(1e-9)); }`;
/** Moves `transformed`, with `psc` the size of the piece, and sets `at` to where it is and `gone` to how far that is from the last picture. */
export const GIVE_NOW = (told: boolean) => `
if (uBlow > 0.5 && iSway.x > 0.5) { int si = int(iSway.x - 0.5); vec4 s1 = texelFetch(uSway, swayCell(si, 0), 0);
  if (s1.z > 0.0) { vec4 foot = texelFetch(uFoot, swayCell(si, 0), 0), way = texelFetch(uFoot, swayCell(si, 1), 0); vec3 p0 = (instanceMatrix * vec4(transformed, 1.0)).xyz, d = given(p0, position, psc, foot, way, s1, uTime);
    transformed += inward(d, psc);${told ? ' at = p0 + d; gone = d - given(p0, position, psc, foot, way, texelFetch(uSway, swayCell(si, 1), 0), uTime - uStep.x);' : ''} } }`;

/** How the wind of the moment differs from its average: gusts tens of metres across that come and go. About 0.7 to 1.3. */
export const gustAt = (x: number, z: number, t: number) => 1 + 0.36 * (noise2(x / 46 + t * 0.62, z / 46 - t * 0.21) + noise2(x / 17 - t * 0.9 + 40, z / 17 + t * 1.1) * 0.7 - 0.85);

const REACH = 270, CALM = 13;
const _w = new THREE.Vector3(), _d = new THREE.Vector3();
/** Chance, dealt out beforehand: some hundred new numbers in every picture would leave a lot to clear away. The length is a prime, so nothing gets the same ones again soon. */
const LOTS = Float32Array.from({ length: 8191 }, () => (Math.random() + Math.random() + Math.random() - 1.5) * 2);
let lot = 0;
const bell = () => LOTS[(lot = (lot + 1) % 8191)];

export class Sway {
  /** Everything that can give, by its place in the pictures. */
  private readonly list: (Structure | undefined)[] = [];
  /** How far over, how fast, how far wrung or whirled, how fast that goes. */
  private x = new Float32Array(0); private z = new Float32Array(0); private vx = new Float32Array(0); private vz = new Float32Array(0); private a = new Float32Array(0); private va = new Float32Array(0);
  private seen = new Uint32Array(0);
  /** The wind on it, as it was found at most four pictures ago: its mean, the gust of the moment, and which way. */
  private calm = new Float32Array(0); private gust = new Float32Array(0); private nx = new Float32Array(0); private nz = new Float32Array(0);
  private turn = 0;
  private t = 0;
  private now!: THREE.DataTexture;
  private data = new Float32Array(0);
  /** Those that are out of true at the moment. */
  private onMask = new Uint8Array(0);
  private onList = new Int32Array(0);
  private onPos = new Int32Array(0);
  private onCount = 0;
  private rowMask = new Uint8Array(0);
  private rowDirty = false;
  private qDt = 0;
  private qX = 0;
  private qZ = 0;
  private whirlers: number[] = [];
  private readonly visitNear = (s: Structure) => {
    if (this.list[s.id] && s.alive && hypot(s.x - this.qX, s.z - this.qZ) < REACH) this.step(s, this.qDt);
  };

  build(all: Structure[]) {
    const n = all.reduce((m, s) => Math.max(m, s.id + 1), 1), rows = Math.ceil(n / ACROSS), size = ACROSS * 2 * rows * 4, foot = new Float32Array(size);
    this.data = new Float32Array(size);
    for (const s of all) {
      const g = GIVE[s.gives];
      if (!g) continue;
      this.list[s.id] = s;
      foot.set([s.x, s.y, s.z, 1 / g.tall, g.bend, g.hub?.[0] ?? 0, g.hub?.[1] ?? 0, s.rot], s.id * 8);
      if (g.hub) this.whirlers.push(s.id);
    }
    for (const k of ['x', 'z', 'vx', 'vz', 'a', 'va', 'calm', 'gust', 'nx', 'nz'] as const) this[k] = new Float32Array(n);
    this.seen = new Uint32Array(n);
    this.onMask = new Uint8Array(n);
    this.onList = new Int32Array(n);
    this.onPos = new Int32Array(n);
    this.onCount = 0;
    this.rowMask = new Uint8Array(rows);
    this.rowDirty = false;
    const mk = (d: Float32Array) => { const t = new THREE.DataTexture(d, ACROSS * 2, rows, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; };
    this.now = mk(this.data);
    SWAY.uSway.value = this.now;
    SWAY.uFoot.value = mk(foot);
    SWAY.uBlow.value = 0;
    return [this.now, SWAY.uFoot.value];
  }

  private markRow(i: number) {
    this.rowMask[(i / ACROSS) | 0] = 1;
    this.rowDirty = true;
  }

  /** One step for everything near the camera that stands in a wind. Once a picture. */
  update(dt: number, cam: THREE.Vector3, near: SpatialHash<Structure>) {
    this.t += dt;
    this.turn++;
    const D = this.data, list = this.onList;
    // What was now is the last picture from here on.
    for (let k = 0; k < this.onCount; k++) {
      const i = list[k], o = i * 8;
      D[o + 4] = D[o]; D[o + 5] = D[o + 1]; D[o + 6] = D[o + 2]; D[o + 7] = D[o + 3];
      this.markRow(i);
    }
    if (dt > 0) {
      this.qDt = dt; this.qX = cam.x; this.qZ = cam.z;
      near.query(cam.x, cam.z, REACH, this.visitNear);
      // Big rotors turn in any wind and are seen from much farther off.
      for (let k = 0; k < this.whirlers.length; k++) {
        const i = this.whirlers[k], s = this.list[i]!;
        if (this.seen[i] !== this.turn && s.alive && hypot(s.x - cam.x, s.z - cam.z) < 1500) this.step(s, dt);
      }
      for (let k = this.onCount - 1; k >= 0; k--) {
        const i = list[k];
        if (this.seen[i] !== this.turn) this.rest(i);
      }
    }
    SWAY.uBlow.value = this.onCount ? 1 : 0;
    if (!this.rowDirty) return;
    this.now.clearUpdateRanges();
    const rm = this.rowMask, rl = rm.length;
    // Row by row: three.js sends a stretch as one line, so one that runs on into the next row is refused and nothing in it moves.
    for (let r = 0; r < rl; r++) {
      if (!rm[r]) continue;
      rm[r] = 0;
      this.now.addUpdateRange(r * ACROSS * 8, ACROSS * 8);
    }
    this.rowDirty = false;
    this.now.needsUpdate = true;
  }

  private rest(i: number) {
    if (this.onMask[i]) {
      this.onMask[i] = 0;
      const pos = this.onPos[i], last = this.onList[--this.onCount];
      if (pos < this.onCount) {
        this.onList[pos] = last;
        this.onPos[last] = pos;
      }
    }
    this.x[i] = this.z[i] = this.vx[i] = this.vz[i] = this.va[i] = 0;
    if (!GIVE[this.list[i]!.gives].hub) this.a[i] = 0;
    this.data.fill(0, i * 8, i * 8 + 8);
    this.markRow(i);
  }

  private step(s: Structure, dt: number) {
    const g = GIVE[s.gives], i = s.id, was = this.onMask[i] !== 0;
    if (((this.turn + i) & 3) === 0) {
      windAt(s.x, s.y + Math.min(g.tall * 0.7, 30), s.z, _w);
      const l = (this.calm[i] = hypot(_w.x, _w.z));
      this.gust[i] = l * gustAt(s.x, s.z, this.t);
      this.nx[i] = l > 0.1 ? _w.x / l : 0;
      this.nz[i] = l > 0.1 ? _w.z / l : 0;
    } else if (!was) return;
    const v0 = this.calm[i], v = this.gust[i], nx = this.nx[i], nz = this.nz[i], o = i * 8, D = this.data;
    if (v0 < CALM && !was && !g.hub) return;
    this.seen[i] = this.turn;
    // Pushed with the square of the wind, and shaken at its own rate by all the small gusts in it. Worked out exactly for the step, so that no rate and no step is too much.
    const vr = v / 45, q = Math.min(2.4, vr * vr), w = g.hz * 6.2832, c = g.damp * w, wd = w * Math.sqrt(1 - g.damp * g.damp), e = Math.exp(-c * dt), cs = e * Math.cos(wd * dt), sn = (e * Math.sin(wd * dt)) / wd, push = g.tip * q, shake = 0.34 * push * Math.sqrt(4 * g.damp * w * w * w * dt);
    const along = bell() * shake, over = bell() * shake * 0.6, x = this.x[i] - nx * push, z = this.z[i] - nz * push, vx = this.vx[i] + nx * along - nz * over, vz = this.vz[i] + nz * along + nx * over;
    this.x[i] = nx * push + x * (cs + c * sn) + vx * sn;
    this.z[i] = nz * push + z * (cs + c * sn) + vz * sn;
    this.vx[i] = vx * (cs - c * sn) - w * w * sn * x;
    this.vz[i] = vz * (cs - c * sn) - w * w * sn * z;
    if (g.hub) this.a[i] = (this.a[i] + Math.min(g.hub[3], v * g.hub[2]) * dt) % 6.283185;
    else if (g.wring) {
      const m = 1.7 * w, k = (e * Math.sin(m * dt)) / m, b = e * Math.cos(m * dt), kick = bell() * g.wring * Math.min(1.6, q) * 0.7 * Math.sqrt(4 * g.damp * m * m * m * dt), vel = this.va[i] + kick, y = this.a[i];
      this.a[i] = clamp(y * (b + c * k) + vel * k, -0.6, 0.6);
      this.va[i] = -m * m * k * y + vel * (b - c * k);
    }
    // Calm again and as good as still.
    if (v0 < CALM && !g.hub && hypot(this.x[i], this.z[i]) < 0.002 && hypot(this.vx[i], this.vz[i]) < 0.02) return this.rest(i);
    D[o] = this.x[i]; D[o + 1] = this.z[i]; D[o + 2] = Math.max(v, 0.01); D[o + 3] = this.a[i];
    if (!was) {
      this.onMask[i] = 1;
      this.onPos[i] = this.onCount;
      this.onList[this.onCount++] = i;
      D[o + 4] = D[o]; D[o + 5] = D[o + 1]; D[o + 6] = D[o + 2]; D[o + 7] = D[o + 3];
    }
    this.markRow(i);
  }

  /** A shove from something that hit it, m/s at the top. */
  knock(s: Structure, vx: number, vz: number) {
    if (!this.list[s.id] || !this.onMask[s.id]) return;
    this.vx[s.id] += vx;
    this.vz[s.id] += vz;
  }
  /** How far a point of it at height `y` is from where it was built. */
  at(s: Structure, y: number, out = _d) {
    const g = GIVE[s.gives], k = g && this.onMask[s.id] ? clamp((y - s.y) / g.tall, 0, 1.6) ** g.bend : 0;
    return out.set(this.x[s.id] * k, 0, this.z[s.id] * k);
  }
  clear() {
    for (let k = this.onCount - 1; k >= 0; k--) this.rest(this.onList[k]);
  }
}
