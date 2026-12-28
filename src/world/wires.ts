import * as THREE from 'three';
import { clamp, hypot, smooth } from '../core/math';
import { TELL_FRAGMENT, TELL_VERTEX, WIRE } from '../render/steady';
import type { ArcKind } from '../storm/arcs';
import { GLSL_STORM, linkStorm, U } from '../storm/shared';
import { ARMS } from './country';
import { windAt } from './debris';
import type { Land } from './land';
import { Part, Structure, WIRE_VIEW } from './parts';
import { GIVE, Sway, SWAY } from './sway';

/** One wire of `n` straight pieces, how far its middle hangs down, and at either end all that holds it there. */
interface Wire { start: number; n: number; sag: number; hold: [Part[], Part[]]; loose: Loose | null }
/** The wires between two things, or the stays of a mast. They are handed over together: `at` is where they are in the buffer, or -1. */
interface Run { a: Structure; b: Structure; big: boolean; stays?: number[]; wires: Wire[]; start: number; n: number; at: number; /** When the current comes back on, in the shader's time. */ dead: number }
/** A wire that has come off at one end or both: its points, how fast each moves, how long each piece is. */
interface Loose { p: Float32Array; v: Float32Array; long: Float32Array; held: [boolean, boolean]; still: number; was: Float32Array; /** How often it has struck an arc on the ground, and when it may again. */ lit: number; next: number }

const _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
/**
 * Numbers for each piece: both ends; where on the wire those are, how far that hangs, and a number of its own; which two things hold it (from 1) and how much of their sway it gets.
 * Of one that has come off: both ends; -1; how fast each of them goes, m/s; and 1 as long as it moves at all.
 * Last, for two that are thrown together: when they touch, and how far this one goes to the side and up for it.
 */
const N = 17;
/** How far a wire on wooden poles hangs down in the middle, metres. */
const SAG = 1.2;
/** So long they take to it: apart at first, and then into each other. */
const LEAD = 1.3;
/** The numbers of all the wires between two poles have this in common, so that a gust takes them along together. */
const PACE = 0.61803;
/** How high each point of a wire comes to rest here. */
const _g = new Float32Array(17);
const _mid = new Float32Array(6);
const _was = new Float32Array(64);

/** What in `s` is within `r` of a point. */
const around = (s: Structure, x: number, y: number, z: number, r: number) => s.parts.filter((p) => {
  _p.set(x, y, z).sub(p.pos).applyQuaternion(_q.copy(p.quat).invert());
  return hypot(Math.max(Math.abs(_p.x) - p.size.x / 2, 0), Math.max(Math.abs(_p.y) - p.size.y / 2, 0), Math.max(Math.abs(_p.z) - p.size.z / 2, 0)) < r;
});

/** How far a wire has been blown, for the graphics card; `swung` below is the same for the moment one breaks. */
const SWUNG = `
attribute vec4 aSpan; attribute vec4 aTied; attribute vec3 aSlap; uniform float uWindy; uniform highp sampler2D uSway;
vec4 poleOf(float i, int k){ int n = int(i - 0.5); return i < 0.5 ? vec4(0.0) : texelFetch(uSway, ivec2((n % 64) * 2 + k, n / 64), 0); }
// A gust throws two together. They swing apart, meet at 0 and bounce off, past where they hung and back.
float flung(float t){ float s = 1.0 + t / ${LEAD.toFixed(1)}; return s <= 0.0 || t > 4.0 ? 0.0 : t < 0.0 ? s * s * (9.0 * s - 8.0) : exp(-1.4 * t) * (cos(7.0 * t) - 1.2 * sin(7.0 * t)); }
// What gusts do to it on top of that: how far it swings to either side, as an angle, and how far up and down it leaps, about as far as it sags at most. They come and go.
vec2 gusts(float t, float time, float on, float sag, float own, float run){
  float r = sag > 3.0 ? 1.3 : 3.3, ph = own * 6.2832, e = on * (0.65 + 0.35 * sin(time * 0.9 + run) * sin(time * 0.41 + run * 1.7 + ph * 0.5));
  return e * vec2(0.50 * sin(time * r + run + ph * 0.3) + 0.14 * sin(time * r * 2.3 + ph * 2.0 + t * 5.0),
    min(sag, 2.5) * (0.85 * sin(3.1416 * t) * sin(time * r * 1.31 + run * 2.0 + ph * 0.6) + 0.30 * sin(6.2832 * t) * sin(time * 6.1 + ph * 3.0) + 0.08 * sin(9.4248 * t) * sin(time * 11.3 + ph)));
}
// How far a point of the wire, a share t of the way along it, has been blown from where it hangs in still air. go: which way the wire runs.
vec3 blown(vec3 p, float t, vec2 go, float time, int k){
  vec2 w = stormWind(p.xz), side = vec2(go.y, -go.x); float push = dot(w, side), big = step(3.0, aSpan.z), arch = 4.0 * t * (1.0 - t), hang = aSpan.z * arch;
  vec2 g = gusts(t, time, uWindy * smoothstep(8.0, 24.0, length(w)) * (0.85 + 0.5 * smoothstep(20.0, 45.0, length(w))), aSpan.z, aSpan.w, fract(aTied.x * ${PACE}) * 6.2832);
  float a = atan(push * abs(push) * mix(0.0029, 0.00105, big)) * uWindy + g.x, f = aSlap.x == 0.0 ? 0.0 : flung(time - aSlap.x) * arch;
  vec4 s0 = poleOf(aTied.x, k), s1 = poleOf(aTied.z, k); vec2 d = mix(s0.xy * aTied.y, s1.xy * aTied.w, t);
  float over = hang * sin(a) + aSlap.y * f;
  return vec3(d.x + side.x * over, hang * (1.0 - cos(a)) + g.y + aSlap.z * f, d.y + side.y * over);
}`;
/** The same two for the processor. */
const gusts = (t: number, time: number, on: number, sag: number, own: number, run: number): [number, number] => {
  const { sin } = Math, r = sag > 3 ? 1.3 : 3.3, ph = own * 6.2832, e = on * (0.65 + 0.35 * sin(time * 0.9 + run) * sin(time * 0.41 + run * 1.7 + ph * 0.5));
  return [e * (0.5 * sin(time * r + run + ph * 0.3) + 0.14 * sin(time * r * 2.3 + ph * 2 + t * 5)),
    e * Math.min(sag, 2.5) * (0.85 * sin(3.1416 * t) * sin(time * r * 1.31 + run * 2 + ph * 0.6) + 0.3 * sin(6.2832 * t) * sin(time * 6.1 + ph * 3) + 0.08 * sin(9.4248 * t) * sin(time * 11.3 + ph))];
};

/**
 * Power lines and the stays of masts. A wire whose pole breaks swings down from the end that still holds and comes to lie on the ground; one that has lost
 * both goes where the wind takes it. Each piece is a ribbon at least a pixel wide that fades instead of breaking into dashes.
 *
 * Near the storm those still up are blown out to the side, as far as the wind's push and their own weight say, swing there, leap up and down, and go along with their poles.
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
  /** 0 while they hang still, 1 in the storm. */
  private readonly uWindy = { value: 0 };
  /** Sparks fly: two wires clashed, one came off its pole, or a live one touched the ground. */
  onArc: (kind: ArcKind, x: number, y: number, z: number, k: number, kept?: boolean) => void = () => {};
  /** Whether a power flash is due in so many seconds; `take` keeps the place for it. */
  due: (ahead: number, take?: boolean) => boolean = () => true;
  private hunt = 1.5;
  /** Two wires on their way to each other. */
  private readonly meet: { t: number; x: number; y: number; z: number; kept: boolean }[] = [];

  constructor(private land: Land, private sway: Sway) {
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.geo.instanceCount = 0;
    const storm: Record<string, THREE.IUniform> = {};
    linkStorm({ uniforms: storm });
    const wm = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, forceSinglePass: true, transparent: true, depthWrite: false, uniforms: { ...storm, uView: WIRE_VIEW, uWindy: this.uWindy, uSway: SWAY.uSway },
      // Laid over whatever is behind by its share of the pixel. Alpha carries that share on to the sky, which is drawn later.
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquationAlpha: THREE.MaxEquation, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: `${GLSL_STORM}${TELL_VERTEX}${SWUNG}
attribute vec3 aA; attribute vec3 aB; uniform vec2 uView; varying float vA; varying float vN; varying float vW; flat varying float vFree;
void main(){ vec3 pa = aA, pb = aB; vGo = vec2(0.0);
  if ((uWindy > 0.0 || aSlap.x != 0.0) && aSpan.x >= 0.0) { vec2 go = normalize(aB.xz - aA.xz + 1e-5); vec3 da = blown(aA, aSpan.x, go, uTime, 0), db = blown(aB, aSpan.y, go, uTime, 0); pa += da; pb += db;
    #ifdef WHERE
    bool first = position.x < 0.5; tell(first ? pa : pb, (first ? da : db) - blown(first ? aA : aB, first ? aSpan.x : aSpan.y, go, uTime - uStep.x, 1));
    #endif
  }
  #ifdef WHERE
  // One that has come off says how fast its ends go instead of where they are on it.
  vFree = aSpan.x < 0.0 ? aTied.w : 0.0; if (vFree > 0.5) tell(position.x < 0.5 ? pa : pb, (position.x < 0.5 ? aSpan.yzw : aTied.xyz) * uStep.x);
  #endif
  vec4 a = viewMatrix * vec4(pa, 1.0), b = viewMatrix * vec4(pb, 1.0);
  // Cut the piece where it passes behind the camera or beyond its 420 m fade-out. Squashing it onto the lens instead smears a black bar across the view.
  if ((a.z > -0.4 && b.z > -0.4) || (a.z < -430.0 && b.z < -430.0)){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  if (a.z > -0.4) a = mix(a, b, (a.z + 0.4) / (a.z - b.z)); else if (b.z > -0.4) b = mix(b, a, (b.z + 0.4) / (b.z - a.z));
  vec4 ca = projectionMatrix * a, cb = projectionMatrix * b; vec4 c = position.x < 0.5 ? ca : cb;
  vec2 d = (cb.xy / cb.w - ca.xy / ca.w) * uView; d = normalize(d + 1e-5); float px = 0.014 * projectionMatrix[1][1] * uView.y * 0.5 / c.w; float w = px + 1.3; vN = position.y * w * c.w; vW = c.w;
  vA = px;
  c.xy += vec2(-d.y, d.x) * position.y * w * 2.0 / uView * c.w; gl_Position = c; }`,
      fragmentShader: `${TELL_FRAGMENT} uniform float uWindy; varying float vA; varying float vN; varying float vW; flat varying float vFree; void main(){
  float d = abs(vN / max(vW, 0.01)), a = clamp(min(d + 0.5, vA) - max(d - 0.5, -vA), 0.0, 1.0);
  // A thin one that swings is seen softly. As sharp as when it hangs still it would break into dashes that run along it.
  a = mix(a, min(1.0, 1.6 * vA) * max(1.0 - d / 1.3, 0.0), uWindy * smoothstep(1.0, 0.5, vA)) * smoothstep(420.0, 220.0, vW); a = a > 0.0 ? pow(a, 0.72) : 0.0;
#ifdef WHERE
  if (a < 0.12) discard; a = (uWindy > 0.0 || vFree > 0.5) && uStep.x > 0.0 ? -told() : 3.0;
#endif
  gl_FragColor = vec4(vec3(${WIRE}) * a, a); }`,
    });
    this.mesh = new THREE.Mesh(this.geo, wm);
    this.mesh.frustumCulled = false;
    // Once more for the depth, with no colour. Without it nobody could tell a wire from the sky behind it, and it would be left behind as the truck drives by. Alpha comes down
    // to 3 where there are leaves behind it, or it would be taken to sway with them, and to below zero if it swings itself (see `thin` and `swings` in render/steady.ts).
    const wz = wm.clone();
    wz.uniforms = wm.uniforms;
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
    const r: Run = { a, b, big, stays, wires: [], start: 0, n: 0, at: -1, dead: 0 };
    this.runs.push(r);
    for (const q of new Set([a, b])) this.of.set(q, [...(this.of.get(q) ?? []), r]);
  }

  build() {
    const pos: number[] = [];
    for (const r of this.runs) {
      const { a, b } = r;
      r.start = pos.length / N;
      const share = (s: Structure, y: number) => { const g = GIVE[s.gives]; return g ? clamp((y - s.y) / g.tall, 0, 1.6) ** g.bend : 0; };
      const add = (n: number, reach: number, sag: number, at: (t: number) => number[]) => {
        const s = at(0), e = at(1), own = Math.random();
        r.wires.push({ start: pos.length / N, n, sag, hold: [around(a, s[0], s[1], s[2], reach), r.stays ? [] : around(b, e[0], e[1], e[2], reach)], loose: null });
        for (let k = 0; k < n; k++) pos.push(...at(k / n), ...at((k + 1) / n), k / n, (k + 1) / n, sag, own, a.id + 1, share(a, s[1]), r.stays ? 0 : b.id + 1, r.stays ? 0 : share(b, e[1]), 0, 0, 0);
      };
      if (r.stays) for (let i = 0; i < r.stays.length; i += 6) {
        const [x, y, z, u, v, w] = r.stays.slice(i, i + 6);
        add(6, 0.6, 0, (t) => [a.x + x + (u - x) * t, a.y + y + (v - y) * t, a.z + z + (w - z) * t]);
      } else if (r.big) {
        // The big line: long, deep curves from arm to arm.
        const l = hypot(b.x - a.x, b.z - a.z), nx = (b.z - a.z) / l, nz = -(b.x - a.x) / l;
        for (const [ax, ay] of ARMS) add(16, 1.6, ax ? l * 0.026 : l * 0.018, (t) => [a.x + nx * ax + (b.x - a.x) * t, a.y + ay + (b.y - a.y) * t - 4 * (ax ? l * 0.026 : l * 0.018) * t * (1 - t), a.z + nz * ax + (b.z - a.z) * t]);
      } else for (const off of [-1.15, 0.4, 1.15]) {
        const [pa, pb] = [a, b].map(({ parts: [, arm] }) => new THREE.Vector3(off, 0.28, 0).applyQuaternion(arm.quat).add(arm.pos));
        add(10, 0.35, SAG, (t) => [pa.x + (pb.x - pa.x) * t, pa.y + (pb.y - pa.y) * t - 4 * SAG * t * (1 - t), pa.z + (pb.z - pa.z) * t]);
      }
      r.n = pos.length / N - r.start;
    }
    this.all = new Float32Array(pos);
    this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(pos.length), N);
    this.buf.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('aA', new THREE.InterleavedBufferAttribute(this.buf, 3, 0));
    this.geo.setAttribute('aB', new THREE.InterleavedBufferAttribute(this.buf, 3, 3));
    this.geo.setAttribute('aSpan', new THREE.InterleavedBufferAttribute(this.buf, 4, 6));
    this.geo.setAttribute('aTied', new THREE.InterleavedBufferAttribute(this.buf, 4, 10));
    this.geo.setAttribute('aSlap', new THREE.InterleavedBufferAttribute(this.buf, 3, 14));
  }

  /** Lets go of every wire that has lost its hold on `s`. */
  check(s: Structure) {
    for (const r of this.of.get(s) ?? []) for (const w of r.wires) for (const e of [0, 1]) {
      if ((e ? r.b : r.a) !== s || w.hold[e].every((p) => p.live)) continue;
      const l = (w.loose ??= this.slack(w, e));
      if (l.held[e]) {
        l.still = 0;
        // Torn off its insulator, it strikes an arc as it goes.
        const o = (w.start + (e ? w.n - 1 : 0)) * N + (e ? 3 : 0);
        if (this.hot(r, w)) this.onArc('snap', l.was[e ? (w.n - 1) * N + 3 : 0], this.all[o + 1], l.was[e ? (w.n - 1) * N + 5 : 2], r.big ? 1.6 : 1);
      }
      l.held[e] = false;
      this.down.add(r);
    }
  }
  /** `free` is the end that comes off first. The pieces get shorter towards the other one, for that is where it will bend. */
  private slack(w: Wire, free: number): Loose {
    const { n } = w, was = this.all.slice(w.start * N, (w.start + n) * N), p = new Float32Array(n * 3 + 3), long = new Float32Array(n);
    for (let i = 0; i <= n; i++) {
      const t = n * (free ? (i / n) ** 1.7 : 1 - (1 - i / n) ** 1.7), j = Math.min(n - 1, Math.floor(t)), k = j * N, f = t - j;
      for (let c = 0; c < 3; c++) p[i * 3 + c] = was[k + c] + (was[k + 3 + c] - was[k + c]) * f;
      this.swung(p, i * 3, was, k, t / n);
    }
    for (let i = 0; i < n; i++) long[i] = hypot(p[i * 3 + 3] - p[i * 3], p[i * 3 + 4] - p[i * 3 + 1], p[i * 3 + 5] - p[i * 3 + 2]);
    return { p, v: new Float32Array(p.length), long, held: [true, true], still: 0, was, lit: 0, next: 0 };
  }

  /** Moves a point of a wire to where the wind has blown it. Its numbers start at `k` in `was`; `t` is its share of the way along. */
  private swung(p: Float32Array, i: number, was: Float32Array, k: number, t: number, time = U.uTime.value) {
    const gx = was[k + 3] - was[k], gz = was[k + 5] - was[k + 2], sag = was[k + 8], l = hypot(gx, gz);
    if (!sag || l < 1e-3) return;
    windAt(p[i], p[i + 1], p[i + 2], _w);
    const on = this.uWindy.value, sx = gz / l, sz = -gx / l, push = _w.x * sx + _w.z * sz, hang = 4 * sag * t * (1 - t), run = ((was[k + 10] * PACE) % 1) * 6.2832;
    const v = hypot(_w.x, _w.z), [side, up] = gusts(t, time, on * smooth(8, 24, v) * (0.85 + 0.5 * smooth(20, 45, v)), sag, was[k + 9], run), a = Math.atan(push * Math.abs(push) * (sag > 3 ? 0.00105 : 0.0029)) * on + side;
    p[i] += sx * hang * Math.sin(a);
    p[i + 1] += hang * (1 - Math.cos(a)) + up;
    p[i + 2] += sz * hang * Math.sin(a);
  }

  /** Whether there is current on it. The one on its own side of the pole is the neutral wire, the one on top of the pylons keeps lightning off, and stays are only stays. */
  private hot(r: Run, w: Wire) { return !r.stays && w !== r.wires[r.big ? 6 : 0] && U.uTime.value > r.dead; }

  /**
   * Looks for a line in the worst of the wind and has a gust throw two of its wires together. That is what most power flashes are, along with lines coming down. The nearer it is and
   * the more in view, the likelier; far off in the dark it is only the flash that shows, at the foot of the tornado.
   */
  private clash(dt: number, cam: THREE.Vector3, dir: THREE.Vector3) {
    for (let i = this.meet.length - 1; i >= 0; i--) {
      const m = this.meet[i];
      if ((m.t -= dt) > 0) continue;
      this.meet.splice(i, 1);
      this.onArc('slap', m.x, m.y, m.z, 1, m.kept);
    }
    if ((this.hunt -= dt) > 0) return;
    this.hunt = 0.3;
    const T = U.uTPos.value, R = U.uTR.value, now = U.uTime.value;
    if (R.w < 0.4 || !this.due(LEAD)) return;
    let sum = 0, pick: Run | null = null;
    for (const r of this.runs) {
      if (r.stays || now < r.dead || this.down.has(r)) continue;
      const x = (r.a.x + r.b.x) / 2, z = (r.a.z + r.b.z) / 2;
      if (hypot(x - T.x, z - T.z) > R.x + 420) continue;
      windAt(x, r.a.y + 8, z, _w);
      const v = hypot(_w.x, _w.z);
      if (v < 20) continue;
      const dx = x - cam.x, dz = z - cam.z, d = hypot(dx, dz), k = ((v - 18) / (70 + 0.4 * d)) * ((dx * dir.x + dz * dir.z) / (d + 1) > 0.8 ? 1 : 0.12);
      sum += k;
      if (Math.random() * sum < k) pick = r;
    }
    if (pick && Math.random() < Math.min(0.28, sum) && this.due(LEAD, true)) this.slap(pick, true);
  }
  /** Has a gust throw two wires of a span together. They need a moment to get there. */
  slap(pick: Run, kept = false) {
    if (pick.big) {
      // Too far apart to touch. It jumps across an insulator instead.
      const [ax, ay] = ARMS[Math.floor(Math.random() * 6)], { a, b } = pick, l = hypot(b.x - a.x, b.z - a.z);
      this.onArc('snap', a.x + ((b.z - a.z) / l) * ax, a.y + ay + 0.6, a.z - ((b.x - a.x) / l) * ax, 1.7, kept);
      return;
    }
    // Where the two would be by then. They meet halfway.
    const at = U.uTime.value + LEAD, two = pick.wires.slice(1), A = this.all;
    two.forEach((w, j) => {
      const k = (w.start + (w.n >> 1)) * N;
      for (let c = 0; c < 3; c++) _mid[j * 3 + c] = A[k + c];
      this.swung(_mid, j * 3, A, k, 0.5, at);
    });
    const k = two[0].start * N, gx = A[k + 3] - A[k], gz = A[k + 5] - A[k + 2], l = hypot(gx, gz), [x, y, z] = [0, 1, 2].map((c) => (_mid[c + 3] - _mid[c]) / 2), over = (x * gz - z * gx) / l;
    this.fling(pick, two[0], at, over, y);
    this.fling(pick, two[1], at, -over, -y);
    this.meet.push({ t: LEAD, x: _mid[0] + x, y: _mid[1] + y, z: _mid[2] + z, kept });
  }
  private fling(r: Run, w: Wire, at: number, over: number, up: number) {
    for (let i = w.start; i < w.start + w.n; i++) this.all.set([at, over, up], i * N + 14);
    if (r.at < 0) return;
    const o = r.at + (w.start - r.start) * N;
    (this.buf.array as Float32Array).set(this.all.subarray(w.start * N, (w.start + w.n) * N), o);
    this.buf.addUpdateRange(o, w.n * N);
    this.buf.needsUpdate = true;
  }
  /** The span nearest to a point whose wires are all still up. */
  span(x: number, z: number): Run | undefined {
    let best: Run | undefined, d = 1e9;
    for (const r of this.runs) { const q = hypot((r.a.x + r.b.x) / 2 - x, (r.a.z + r.b.z) / 2 - z); if (!r.stays && !this.down.has(r) && q < d) { d = q; best = r; } }
    return best;
  }
  /** Where the wires of each span within `r` of a spot hang right now, in the middle of it, the nearest first. Only those that are all still up. */
  hanging(x: number, z: number, r: number) {
    const l: { d: number; p: THREE.Vector3 }[] = [];
    for (const q of this.runs) {
      const d = hypot((q.a.x + q.b.x) / 2 - x, (q.a.z + q.b.z) / 2 - z);
      if (q.stays || d > r || this.down.has(q)) continue;
      const w = q.wires[1], k = (w.start + (w.n >> 1)) * N;
      for (let c = 0; c < 3; c++) _mid[c] = this.all[k + c];
      this.swung(_mid, 0, this.all, k, 0.5);
      l.push({ d, p: new THREE.Vector3().fromArray(_mid) });
    }
    return l.sort((a, b) => a.d - b.d).map((q) => q.p);
  }
  /** Whether a pole still has current, and cuts it for a while. The fuse goes, and that stretch stays dark. */
  cut(s: Structure, secs = 25) {
    let on = false;
    for (const r of this.of.get(s) ?? []) if (U.uTime.value > r.dead) { on = true; r.dead = U.uTime.value + secs; }
    return on;
  }

  /** Puts them all back up. */
  mend() {
    for (const r of this.runs) r.dead = 0;
    this.meet.length = 0;
    for (const r of this.down) for (const w of r.wires) if (w.loose) {
      this.all.set(w.loose.was, w.start * N);
      w.loose = null;
    }
    if (this.down.size) this.at.x = 1e9;
    this.down.clear();
  }

  update(dt: number, cam: THREE.Vector3, dir: THREE.Vector3) {
    windAt(cam.x, cam.y, cam.z, _w);
    this.uWindy.value = U.uTR.value.w > 0.05 ? smooth(8, 16, hypot(_w.x, _w.z)) : 0;
    if (dt > 0) for (const r of this.down) {
      if (r.at < 0) continue;
      let moved = false;
      for (const w of r.wires) {
        const l = w.loose;
        if (!l || l.still > 0.6) continue;
        const k = Math.min(3, Math.ceil(dt * 61));
        // What still holds it sways, and takes that end along.
        for (let e = 0; e < 2; e++) if (l.held[e] && !(e && r.stays)) {
          const s = e ? r.b : r.a, o = e ? (w.n - 1) * N + 3 : 0, i = e ? w.n * 3 : 0;
          this.sway.at(s, l.was[o + 1], _s);
          l.p[i] = l.was[o] + _s.x;
          l.p[i + 2] = l.was[o + 2] + _s.z;
        }
        for (let i = 0; i < k; i++) this.fall(l, Math.min(dt, 0.05) / k);
        if (l.lit < 2 && U.uTime.value > l.next && this.hot(r, w)) this.touch(l);
        const go = l.still > 0.6 ? 0 : 1;
        for (let i = 0; i < w.n; i++) {
          const o = (w.start + i) * N, A = this.all;
          A.set(l.p.subarray(i * 3, i * 3 + 6), o);
          A[o + 6] = -1;
          for (let c = 0; c < 6; c++) A[o + 7 + c] = l.v[i * 3 + c] * go;
          A[o + 13] = go;
        }
        moved = true;
      }
      if (!moved) continue;
      (this.buf.array as Float32Array).set(this.all.subarray(r.start * N, (r.start + r.n) * N), r.at);
      this.buf.addUpdateRange(r.at, r.n * N);
      this.buf.needsUpdate = true;
    }
    if (dt > 0) this.clash(dt, cam, dir);
    this.near(cam);
  }

  /** A live wire on the ground burns, jumps, and comes down again. After the second time the fuse has blown. */
  private touch(l: Loose) {
    const { p, v, long } = l;
    for (let i = 1; i < long.length; i++) {
      const k = i * 3;
      if (p[k + 1] > _g[i] + 0.04) continue;
      l.lit++;
      l.next = U.uTime.value + 1.3 + Math.random() * 1.2;
      this.onArc('earth', p[k], p[k + 1] + 0.15, p[k + 2], 0.9);
      for (let j = Math.max(1, i - 2); j < Math.min(long.length, i + 3); j++) { v[j * 3] += (Math.random() - 0.5) * 7; v[j * 3 + 1] += 3 + Math.random() * 5; v[j * 3 + 2] += (Math.random() - 0.5) * 7; }
      return;
    }
  }

  /** A moment of falling: the wind on it, its weight, the ground, and no piece longer than it was. */
  private fall(l: Loose, dt: number) {
    const { p, v, long, held } = l, n = long.length, m = (n >> 1) * 3;
    const was = p.length <= _was.length ? _was : new Float32Array(p.length);
    was.set(p);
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
      to.set(this.all.subarray(r.start * N, (r.start + r.n) * N), (r.at = n));
      n += r.n * N;
    }
    this.buf.clearUpdateRanges();
    this.buf.addUpdateRange(0, n);
    this.buf.needsUpdate = true;
    this.geo.instanceCount = n / N;
  }
}
