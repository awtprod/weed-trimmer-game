import * as THREE from 'three';
import { U } from './shared';

/** slap: two wires thrown together. snap: a pole or an insulator gives way. earth: a live wire on the ground. can: a transformer blows. */
export type ArcKind = 'slap' | 'snap' | 'earth' | 'can';

/** The light of whatever burns, for anything that is lit by it: surfaces, cloud, rain, and the air in between. */
export const GLSL_ARC = /* glsl */ `
uniform vec4 uArc[3]; uniform vec3 uArcCol[3]; uniform float uMurk;
bool arcs(){ return uArc[0].w + uArc[1].w + uArc[2].w > 0.5; }
/** What reaches a spot that faces n. wrap is the share that gets there from any side. */
vec3 arcLight(vec3 p, vec3 n, float wrap){
  vec3 s = vec3(0.0);
  for (int i = 0; i < 3; i++){ if (uArc[i].w < 0.5) continue; vec3 d = uArc[i].xyz - p; float q = dot(d, d); s += uArcCol[i] * uArc[i].w * (wrap + (1.0 - wrap) * max(0.0, dot(d, n)) * inversesqrt(q + 0.01)) / (q + 24.0); }
  return s;
}
/** What the air, rain and dust along the way throw back of it, up to t metres off. The sum along a ray has an exact answer. Drops throw light mostly onward, so it stays close around where it burns. */
vec3 arcGlow(vec3 ro, vec3 rd, float t){
  vec3 s = vec3(0.0);
  for (int i = 0; i < 3; i++){ if (uArc[i].w < 0.5) continue; vec3 d = uArc[i].xyz - ro; float q = dot(d, d), b = dot(d, rd), h = sqrt(max(q - b * b, 0.0) + 2.0), l = sqrt(q), k = h / (24.0 + 0.17 * l); s += uArcCol[i] * uArc[i].w * (atan((t - b) / h) + atan(b / h)) / h / (1.0 + k * k) * exp(-l * uMurk * 0.8); }
  s *= uMurk; return s / (1.0 + 0.7 * max(s.r, max(s.g, s.b)));
}`;

interface Arc { t: number; end: number; kind: ArcKind; k: number; again: number; seed: number; x: number; y: number; z: number; a: THREE.Vector3; b: THREE.Vector3 }
const KIND: Record<ArcKind, { power: number; lasts: number; again: number }> = {
  slap: { power: 420, lasts: 0.3, again: 0.35 }, snap: { power: 640, lasts: 0.42, again: 0.7 }, earth: { power: 360, lasts: 0.95, again: 0 }, can: { power: 880, lasts: 1.25, again: 0 },
};

/**
 * Power flashes. Where wires clash, a pole snaps or a live wire comes down, the current jumps the gap: blue-white to green, as bright as a welder's arc, for a fraction of a second up to about one.
 * It lights the rain, the ground, the foot of the tornado and the cloud above. Three can burn at once.
 *
 * None of it strobes: an arc comes up once, wavers a little, and strikes again at most once, half a second later. And they take turns, see `room` and `fire`.
 */
export class Arcs {
  private readonly live: (Arc | null)[] = [null, null, null];
  private now = 0;
  /** When each one lit up, and when those that strike twice will do so again; and whether that was close by. */
  private lit: { t: number; near: boolean }[] = [];

  constructor(mk: (g: THREE.BufferGeometry, vs: string, fs: string, extra: Record<string, THREE.IUniform>) => THREE.Mesh, quads: (n: number, seed: number) => THREE.InstancedBufferGeometry) {
    const g = quads(3, 21);
    g.setAttribute('aI', new THREE.InstancedBufferAttribute(new Float32Array([0, 1, 2]), 1));
    this.mesh = mk(g, `
attribute float aI; uniform vec4 uArc[3]; uniform vec3 uArcCol[3]; uniform vec2 uRes; uniform float uFog; varying float vZ; varying vec2 vQ; varying float vA; flat varying vec4 vC;
void main(){
  int i = int(aI + 0.5); vec4 A = uArc[i]; if (A.w < 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 mv = viewMatrix * vec4(A.xyz, 1.0); float px = -mv.z * 2.0 / (projectionMatrix[1][1] * uRes.y), r = max(8.0 * sqrt(A.w / 500.0), px * 22.0);
  mv.xy += position.xy * r; vQ = position.xy; vZ = mv.z + 2.2; vA = min(1.0, A.w / 260.0) * exp(mv.z * uFog * 1.5); vC = vec4(uArcCol[i], fract(uTime * 17.0) * 40.0 + aI * 7.0); gl_Position = projectionMatrix * mv;
}`, `flat varying vec4 vC; uniform float uTime;
float hs(float n){ return fract(sin(n) * 43758.5453); }
void main(){
  float d = length(vQ); if (d > 1.0 || vZ < sceneZ()) discard;
  // A white-hot heart, the lens smearing it out, and a few ragged tongues that are never the same twice.
  float a = atan(vQ.y, vQ.x) * 0.15915494 + 0.5, k = floor(a * 9.0), w = fract(a * 9.0) - 0.5 + (hs(k + vC.w) - 0.5) * 0.7, tongue = smoothstep(0.16, 0.0, abs(w)) * smoothstep(0.10 + 0.22 * hs(k * 3.1 + vC.w), 0.0, d);
  float core = exp(-d * d * 1500.0) * 26.0 + exp(-d * 30.0) * 5.0 + tongue * 4.0, halo = pow(1.0 - d, 5.0) * 0.55, star = pow(abs(cos(a * 18.8496 + 0.6)), 90.0) * exp(-d * 9.0) * 0.9;
  gl_FragColor = vec4((mix(vC.rgb, vec3(1.0), 0.75) * core + vC.rgb * (halo + star)) * vA, 0.0); }`, { uArc: U.uArc, uArcCol: U.uArcCol, uFog: U.uFog });
    const m = this.mesh.material as THREE.ShaderMaterial;
    Object.assign(m, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    this.mesh.renderOrder = 1;
  }

  readonly mesh: THREE.Mesh;

  /** When the next one is welcome, and when the last one was. */
  private next = 0;
  private then = -9;
  /** They come some seconds apart, and now and then two in quick succession. A tornado that runs along a line snaps a pole a second, and if each of those lit up the sky it would flicker like a disco. */
  private pause() { return Math.random() < 0.22 ? 0.8 + Math.random() * 0.8 : 4.5 + Math.random() * 6; }
  /** Whether one would be welcome in so many seconds. `take` keeps the place for it. */
  room(ahead: number, take = false) {
    if (this.next > this.now + ahead) return false;
    if (take) this.next = this.now + ahead + this.pause();
    return true;
  }
  /**
   * Strikes one, `d` metres from the camera, unless it is not its turn. One right beside you and a transformer need not wait so long. `kept`: `room` has kept a place for it.
   * Close by it is held back, as a camera stops down when somebody welds in front of it: at full strength one across the road would wipe out the whole picture.
   */
  fire(kind: ArcKind, x: number, y: number, z: number, k = 1, d = 0, kept = false): boolean {
    const now = this.now, near = d < 110, since = now - this.then;
    if (!kept && now < this.next && !(d < 45 && since > 5) && !(kind === 'can' && d < 400 && since > 5)) return false;
    // Whatever happens, the picture never lights up more than twice in a second close by, and three times in all.
    const may = (t: number) => {
      const l = this.lit.filter((q) => Math.abs(q.t - t) < 1);
      return near ? l.length < 3 && l.filter((q) => q.near).length < 2 : l.length < 2;
    };
    this.lit = this.lit.filter((q) => now - q.t < 1);
    if (!may(now) || this.lit.some((q) => (q.near || !near) && Math.abs(q.t - now) < 0.35)) return false;
    this.lit.push({ t: now, near });
    this.then = now;
    if (!kept) this.next = now + (d < 60 ? 4.5 + Math.random() * 6 : this.pause());
    let i = this.live.findIndex((a) => !a);
    if (i < 0) i = this.live.reduce((m, a, j) => (a!.end - a!.t < this.live[m]!.end - this.live[m]!.t ? j : m), 0);
    const q = KIND[kind], V = THREE.Vector3, lasts = q.lasts * (0.75 + 0.5 * Math.random());
    let again = d > 60 && Math.random() < q.again ? 0.5 + Math.random() * 0.25 : 0;
    if (again && !may(now + again)) again = 0;
    if (again) this.lit.push({ t: now + again, near });
    // Copper and aluminium in the arc make it green, clean air blue. What burns on the ground, and a transformer's oil, is orange.
    const cold = new V(0.34, 0.72, 1).lerp(new V(0.36, 1, 0.76), Math.random() ** 1.7), warm = new V(1, 0.6, 0.26);
    this.live[i] = { t: 0, end: Math.max(lasts, again ? again + 0.3 : 0), kind, k: k * q.power * (0.8 + 0.4 * Math.random()) * Math.min(1, Math.max(0.16, (d / 75) ** 1.3)), again, seed: Math.random() * 100, x, y, z, a: kind === 'earth' ? cold.lerp(new V(1, 0.88, 0.66), 0.55) : cold, b: kind === 'can' ? warm : kind === 'earth' ? cold.clone().lerp(warm, 0.35) : cold };
    return true;
  }
  clear() {
    this.live.fill(null);
    this.lit.length = 0;
    this.next = this.now + 3;
    for (const q of U.uArc.value) q.w = 0;
  }

  update(dt: number) {
    this.now += dt;
    U.uMurk.value = 0.0011 + U.uFog.value * 1.5 + 0.003 * U.uPour.value + 0.0008 * U.uRain.value;
    this.live.forEach((a, i) => {
      const at = U.uArc.value[i];
      if (!a) return;
      if ((a.t += dt) >= a.end + 0.25) {
        this.live[i] = null;
        at.w = 0;
        return;
      }
      const beat = (t: number, l: number) => (t < 0 ? 0 : Math.min(1, t / 0.05) * (t < l ? 1 : Math.exp(-(t - l) / 0.055))), n = (f: number) => Math.sin(a.t * f + a.seed) * Math.sin(a.t * f * 0.37 + a.seed * 3), t = a.t;
      let l: number;
      if (a.kind === 'can') l = beat(t, 0.12) + 0.75 * Math.min(1, Math.max(0, t - 0.08) / 0.12) * Math.exp(-Math.max(0, t - 0.2) / 0.38);
      else if (a.kind === 'earth') l = beat(t, a.end - 0.1) * (0.72 + 0.28 * n(13));
      else l = beat(t, a.again ? 0.26 : a.end - 0.05) + (a.again ? 0.7 * beat(t - a.again, 0.16) : 0);
      l *= 0.9 + 0.1 * n(61);
      at.set(a.x, a.y, a.z, a.k * Math.max(0, l));
      U.uArcCol.value[i].copy(a.a).lerp(a.b, Math.min(1, Math.max(0, (t - 0.08) / 0.2)));
    });
  }
}
