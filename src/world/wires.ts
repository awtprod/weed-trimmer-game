import * as THREE from 'three';
import { hypot } from '../core/math';
import { ARMS } from './country';
import { windAt } from './debris';
import type { Land } from './land';
import { Part, Structure, WIRE_VIEW } from './parts';

/** One wire of `n` straight pieces, and at either end all that holds it there. */
interface Wire { start: number; n: number; hold: [Part[], Part[]]; loose: Loose | null }
/** The wires between two things, or the stays of a mast. They are handed over together: `at` is where they are in the buffer, or -1. */
interface Run { a: Structure; b: Structure; big: boolean; stays?: number[]; wires: Wire[]; start: number; n: number; at: number }
/** A wire that has come off at one end or both: its points, how fast each moves, how long each piece is. */
interface Loose { p: Float32Array; v: Float32Array; long: Float32Array; held: [boolean, boolean]; still: number; was: Float32Array }

const _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _p = new THREE.Vector3();
/** How high each point of a wire comes to rest here. */
const _g = new Float32Array(17);

/** What in `s` is within `r` of a point. */
const around = (s: Structure, x: number, y: number, z: number, r: number) => s.parts.filter((p) => {
  _p.set(x, y, z).sub(p.pos).applyQuaternion(_q.copy(p.quat).invert());
  return hypot(Math.max(Math.abs(_p.x) - p.size.x / 2, 0), Math.max(Math.abs(_p.y) - p.size.y / 2, 0), Math.max(Math.abs(_p.z) - p.size.z / 2, 0)) < r;
});

/**
 * Power lines and the stays of masts. A wire whose pole breaks swings down from the end that still holds and comes to lie on the ground; one that has lost
 * both goes where the wind takes it. Each piece is a ribbon at least a pixel wide that fades instead of breaking into dashes.
 */
export class Wires {
  readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly runs: Run[] = [];
  private readonly of = new Map<Structure, Run[]>();
  /** Both ends of every piece there is; `buf` holds those near the camera. */
  private all = new Float32Array(0);
  private buf!: THREE.InstancedInterleavedBuffer;
  private readonly at = new THREE.Vector3(1e9, 0, 0);
  /** Those with a wire that is down or coming down. */
  private readonly down = new Set<Run>();

  constructor(private land: Land) {
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.geo.instanceCount = 0;
    const wm = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false, uniforms: { uView: WIRE_VIEW },
      // Laid over whatever is behind by its share of the pixel. Alpha carries that share on to the sky, which is drawn later.
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquationAlpha: THREE.MaxEquation, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: `attribute vec3 aA; attribute vec3 aB; uniform vec2 uView; varying float vA; varying float vN; varying float vW;
void main(){ vec4 a = viewMatrix * vec4(aA, 1.0), b = viewMatrix * vec4(aB, 1.0);
  // Cut the piece where it passes behind the camera or beyond its 420 m fade-out. Squashing it onto the lens instead smears a black bar across the view.
  if ((a.z > -0.4 && b.z > -0.4) || (a.z < -430.0 && b.z < -430.0)){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  if (a.z > -0.4) a = mix(a, b, (a.z + 0.4) / (a.z - b.z)); else if (b.z > -0.4) b = mix(b, a, (b.z + 0.4) / (b.z - a.z));
  vec4 ca = projectionMatrix * a, cb = projectionMatrix * b; vec4 c = position.x < 0.5 ? ca : cb;
  vec2 d = (cb.xy / cb.w - ca.xy / ca.w) * uView; d = normalize(d + 1e-5); float px = 0.014 * projectionMatrix[1][1] * uView.y * 0.5 / c.w; float w = px + 1.0; vN = position.y * w * c.w; vW = c.w;
  vA = px;
  c.xy += vec2(-d.y, d.x) * position.y * w * 2.0 / uView * c.w; gl_Position = c; }`,
      fragmentShader: `varying float vA; varying float vN; varying float vW; void main(){
  float d = abs(vN / max(vW, 0.01)), a = clamp(min(d + 0.5, vA) - max(d - 0.5, -vA), 0.0, 1.0) * smoothstep(420.0, 220.0, vW); a = a > 0.0 ? pow(a, 0.72) : 0.0;
#ifdef WHERE
  if (a < 0.12) discard; a = 3.0;
#endif
  gl_FragColor = vec4(vec3(0.008) * a, a); }`,
    });
    this.mesh = new THREE.Mesh(this.geo, wm);
    this.mesh.frustumCulled = false;
    // Once more for the depth, with no colour. Without it nobody could tell a wire from the sky behind it, and it would be left behind as the truck drives by. Alpha comes down
    // to 3 where there are leaves behind it, or it would be taken to sway with them (see `thin` in render/steady.ts).
    const wz = wm.clone();
    wz.uniforms.uView = WIRE_VIEW;
    wz.defines = { WHERE: '' };
    wz.blendSrc = THREE.ZeroFactor;
    wz.blendDst = THREE.OneFactor;
    wz.blendEquationAlpha = THREE.MinEquation;
    wz.depthWrite = true;
    const z = new THREE.Mesh(this.geo, wz);
    z.frustumCulled = false;
    z.renderOrder = 1;
    this.mesh.add(z);
  }

  /** Three wires from pole to pole, or the seven of the big line. `stays` are pairs of points from the foot of a mast: where each is tied on, and where it is pegged down. */
  string(a: Structure, b: Structure, big = false, stays?: number[]) {
    const r: Run = { a, b, big, stays, wires: [], start: 0, n: 0, at: -1 };
    this.runs.push(r);
    for (const q of new Set([a, b])) this.of.set(q, [...(this.of.get(q) ?? []), r]);
  }

  build() {
    const pos: number[] = [];
    for (const r of this.runs) {
      const { a, b } = r;
      r.start = pos.length / 3;
      const add = (n: number, reach: number, at: (t: number) => number[]) => {
        const s = at(0), e = at(1);
        r.wires.push({ start: pos.length / 3, n, hold: [around(a, s[0], s[1], s[2], reach), r.stays ? [] : around(b, e[0], e[1], e[2], reach)], loose: null });
        for (let k = 0; k < n; k++) pos.push(...at(k / n), ...at((k + 1) / n));
      };
      if (r.stays) for (let i = 0; i < r.stays.length; i += 6) {
        const [x, y, z, u, v, w] = r.stays.slice(i, i + 6);
        add(6, 0.6, (t) => [a.x + x + (u - x) * t, a.y + y + (v - y) * t, a.z + z + (w - z) * t]);
      } else if (r.big) {
        // The big line: long, deep curves from arm to arm.
        const l = hypot(b.x - a.x, b.z - a.z), nx = (b.z - a.z) / l, nz = -(b.x - a.x) / l;
        for (const [ax, ay] of ARMS) add(16, 1.6, (t) => [a.x + nx * ax + (b.x - a.x) * t, a.y + ay + (b.y - a.y) * t - 4 * (ax ? l * 0.026 : l * 0.018) * t * (1 - t), a.z + nz * ax + (b.z - a.z) * t]);
      } else for (const off of [-1.15, 0.4, 1.15]) {
        const [pa, pb] = [a, b].map(({ parts: [, arm] }) => new THREE.Vector3(off, 0.28, 0).applyQuaternion(arm.quat).add(arm.pos));
        add(8, 0.35, (t) => [pa.x + (pb.x - pa.x) * t, pa.y + (pb.y - pa.y) * t - 4 * 0.95 * t * (1 - t), pa.z + (pb.z - pa.z) * t]);
      }
      r.n = pos.length / 3 - r.start;
    }
    this.all = new Float32Array(pos);
    this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(pos.length), 6);
    this.buf.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('aA', new THREE.InterleavedBufferAttribute(this.buf, 3, 0));
    this.geo.setAttribute('aB', new THREE.InterleavedBufferAttribute(this.buf, 3, 3));
  }

  /** Lets go of every wire that has lost its hold on `s`. */
  check(s: Structure) {
    for (const r of this.of.get(s) ?? []) for (const w of r.wires) for (const e of [0, 1]) {
      if ((e ? r.b : r.a) !== s || w.hold[e].every((p) => p.live)) continue;
      const l = (w.loose ??= this.slack(w, e));
      if (l.held[e]) l.still = 0;
      l.held[e] = false;
      this.down.add(r);
    }
  }
  /** `free` is the end that comes off first. The pieces get shorter towards the other one, for that is where it will bend. */
  private slack(w: Wire, free: number): Loose {
    const { n } = w, was = this.all.slice(w.start * 3, (w.start + n * 2) * 3), p = new Float32Array(n * 3 + 3), long = new Float32Array(n);
    for (let i = 0; i <= n; i++) {
      const t = n * (free ? (i / n) ** 1.7 : 1 - (1 - i / n) ** 1.7), k = Math.min(n - 1, Math.floor(t)) * 6, f = t - k / 6;
      for (let c = 0; c < 3; c++) p[i * 3 + c] = was[k + c] + (was[k + 3 + c] - was[k + c]) * f;
    }
    for (let i = 0; i < n; i++) long[i] = hypot(p[i * 3 + 3] - p[i * 3], p[i * 3 + 4] - p[i * 3 + 1], p[i * 3 + 5] - p[i * 3 + 2]);
    return { p, v: new Float32Array(p.length), long, held: [true, true], still: 0, was };
  }

  /** Puts them all back up. */
  mend() {
    for (const r of this.down) for (const w of r.wires) if (w.loose) {
      this.all.set(w.loose.was, w.start * 3);
      w.loose = null;
    }
    if (this.down.size) this.at.x = 1e9;
    this.down.clear();
  }

  update(dt: number, cam: THREE.Vector3) {
    if (dt > 0) for (const r of this.down) {
      if (r.at < 0) continue;
      let moved = false;
      for (const w of r.wires) {
        const l = w.loose;
        if (!l || l.still > 0.6) continue;
        const k = Math.min(3, Math.ceil(dt * 61));
        for (let i = 0; i < k; i++) this.fall(l, Math.min(dt, 0.05) / k);
        for (let i = 0; i < w.n; i++) this.all.set(l.p.subarray(i * 3, i * 3 + 6), (w.start + i * 2) * 3);
        moved = true;
      }
      if (!moved) continue;
      (this.buf.array as Float32Array).set(this.all.subarray(r.start * 3, (r.start + r.n) * 3), r.at);
      this.buf.addUpdateRange(r.at, r.n * 3);
      this.buf.needsUpdate = true;
    }
    this.near(cam);
  }

  /** A moment of falling: the wind on it, its weight, the ground, and no piece longer than it was. */
  private fall(l: Loose, dt: number) {
    const { p, v, long, held } = l, n = long.length, m = (n >> 1) * 3, was = p.slice();
    windAt(p[m], p[m + 1], p[m + 2], _w);
    const fixed = (i: number) => (i === 0 && held[0]) || (i === n && held[1]);
    for (let i = 0; i <= n; i++) {
      if (fixed(i)) continue;
      const k = i * 3, low = p[k + 1] < (_g[i] = this.land.ground(p[k], p[k + 2]) + 0.05) + 0.03, s = low ? 0.25 : 1, x = _w.x * s - v[k], y = _w.y * s - v[k + 1], z = _w.z * s - v[k + 2], f = Math.min(0.022 * hypot(x, y, z), 20) * dt;
      p[k] += (v[k] + x * f) * dt;
      p[k + 1] += (v[k + 1] + y * f - 9.8 * dt) * dt;
      p[k + 2] += (v[k + 2] + z * f) * dt;
      // What lies on the ground is dragged along it only by a strong wind.
      if (low) { p[k] += (was[k] - p[k]) * 0.3; p[k + 2] += (was[k + 2] - p[k + 2]) * 0.3; }
    }
    for (let q = 0; q < 8; q++) for (let j = 0; j < n; j++) {
      const i = q & 1 ? n - 1 - j : j, a = i * 3, b = a + 3, x = p[b] - p[a], y = p[b + 1] - p[a + 1], z = p[b + 2] - p[a + 2], d = hypot(x, y, z);
      if (d <= long[i]) continue;
      const fa = fixed(i) ? 0 : fixed(i + 1) ? 1 : 0.5, s = (d - long[i]) / d, t = fixed(i + 1) ? 0 : 1 - fa;
      p[a] += x * s * fa; p[a + 1] += y * s * fa; p[a + 2] += z * s * fa;
      p[b] -= x * s * t; p[b + 1] -= y * s * t; p[b + 2] -= z * s * t;
    }
    let most = 0;
    for (let i = 0; i <= n; i++) {
      if (fixed(i)) continue;
      const k = i * 3;
      p[k + 1] = Math.max(p[k + 1], _g[i]);
      for (let c = k; c < k + 3; c++) v[c] = (p[c] - was[c]) / dt;
      most = Math.max(most, hypot(v[k], v[k + 1], v[k + 2]));
    }
    l.still = most < 0.12 ? l.still + dt : 0;
  }

  /** Hands over only the wires near enough to be seen. They fade out 420 m into the view, so it is enough to choose again every 40 m. */
  private near(c: THREE.Vector3) {
    if (hypot(c.x - this.at.x, c.z - this.at.z) < 40) return;
    this.at.copy(c);
    const to = this.buf.array as Float32Array;
    let n = 0;
    for (const r of this.runs) {
      r.at = -1;
      if (hypot((r.a.x + r.b.x) / 2 - c.x, (r.a.z + r.b.z) / 2 - c.z) > 640 + hypot(r.b.x - r.a.x, r.b.z - r.a.z) / 2) continue;
      to.set(this.all.subarray(r.start * 3, (r.start + r.n) * 3), (r.at = n));
      n += r.n * 3;
    }
    this.buf.clearUpdateRanges();
    this.buf.addUpdateRange(0, n);
    this.buf.needsUpdate = true;
    this.geo.instanceCount = n / 6;
  }
}
