import * as THREE from 'three';
import { clamp, damp, hypot, Rng } from '../core/math';
import { FX } from '../render/pipeline';
import { windAt } from '../world/debris';
import type { World } from '../world/world';
import { Arcs, GLSL_ARC } from './arcs';
import { Blown } from './blown';
import { DUST, GLSL_FELL } from './dust';
import { GLSL_STORM, U } from './shared';
import { strikeAt } from './state';

/** How fast something at p that flies at v crosses the view, which moves and turns itself. Whatever is drawn out along its way goes by this, or it would seem to hang there while the camera swings past. */
const PASSES = /* glsl */ `
uniform vec3 uVel; uniform vec3 uTurn;
vec3 passes(vec3 v, vec3 p){ vec3 r = v - uVel - cross(uTurn, p - cameraPosition); return r * min(1.0, 45.0 / (length(r) + 0.01)); }
`;
const DEPTH = /* glsl */ `
uniform sampler2D uDepthTex; uniform vec2 uRes; uniform float uFlat;
float sceneZ(){ float d = texture2D(uDepthTex, gl_FragCoord.xy / uRes).r; return uFlat > 0.5 ? -1.0 / max(d, 1e-5) : projZ(d); }
`;
const PROJ = /* glsl */ `uniform mat4 projectionMatrix; float projZ(float d){ return -projectionMatrix[3][2] / (d * 2.0 - 1.0 + projectionMatrix[2][2]); }`;

const stormU = () => ({ uTime: U.uTime, uTPos: U.uTPos, uTTop: U.uTTop, uTR: U.uTR, uTShape: U.uTShape, uTRot: U.uTRot, uTV: U.uTV, uLife: U.uLife, uSub: U.uSub, uWind: U.uWind, uGust: U.uGust, uTMove: U.uTMove, uCell: U.uCell });
const arcU = { uArc: U.uArc, uArcCol: U.uArcCol, uMurk: U.uMurk };
const litU = () => ({ uHorizon: U.uHorizon, uCloudLight: U.uCloudLight, uFlash: U.uFlash, uDust: U.uDust, uCloudDark: U.uCloudDark, uGlow: U.uGlow });

/** `sorted` puts the fourth random number in order, so that drawing the first so many leaves out the highest ones. */
function quads(n: number, seed: number, sorted = false) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const r = new Rng(seed);
  const a = new Float32Array(n * 4);
  for (let i = 0; i < a.length; i++) a[i] = sorted && i % 4 === 3 ? ((i >> 2) + r.next()) / n : r.next();
  g.setAttribute('aRnd', new THREE.InstancedBufferAttribute(a, 4));
  g.instanceCount = n;
  return g;
}

/** Long strips of `seg` pieces: x how far along, y which side. */
function strips(n: number, seg: number, seed: number) {
  const g = quads(n, seed), at: number[] = [], ix: number[] = [];
  for (let i = 0; i <= seg; i++) {
    at.push(i / seg, -1, 0, i / seg, 1, 0);
    if (i < seg) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setIndex(ix);
  return g;
}

export type Puff = 'smoke' | 'soot' | 'dust' | 'mud' | 'spark' | 'splash' | 'chip' | 'blue' | 'spray' | 'drops' | 'ice' | 'leaf' | 'drip' | 'sheet';
const MAXP = 900;
/** Big stones that can be in the air at once. */
export const BIG = 1000;
/** Pieces one strike of lightning may be made of. */
const BOLT = 5000;
const _air = new THREE.Vector3();
const _go = new THREE.Vector3();
const _turn = new THREE.Quaternion();
const _spot = { x: 0, z: 0 };
const driftTake = (v: THREE.Vector2, x: number, z: number, dt: number, most = 1e9) => {
  const k = Math.min(1, most / (hypot(x, z) + 0.01)) * dt;
  v.x += x * k;
  v.y += z * k;
};
const setCount = (m: THREE.Mesh, amt: number) => {
  const g = m.geometry as THREE.InstancedBufferGeometry;
  if ((m.visible = amt > 0.01)) g.instanceCount = Math.ceil(g.attributes.aRnd.count * Math.min(1, amt * 1.002));
};

/** Rain, hail, what the wind blows along (blown.ts), orbiting debris, soft particles and lightning. Drawn after the volumetrics. */
export class Weather {
  readonly scene = new THREE.Scene();
  private rain: THREE.Mesh;
  private rainFar: THREE.Mesh;
  private hail: THREE.Mesh;
  readonly blown: Blown;
  /** Power flashes. */
  readonly arcs: Arcs;
  private orbit: THREE.Mesh;
  private scud: THREE.Mesh;
  private inflow: THREE.Mesh;
  private ribbons: THREE.Mesh;
  private pm: THREE.Mesh;
  /**
   * How far the wind has carried rain, straw, the far curtains and hail since the start, and how far a 1 cm stone has fallen. It has to be added up: the wind changes, and
   * the wind of the moment times all the time gone by would throw everything somewhere else with every change.
   */
  private uDrift = { value: Array.from({ length: 4 }, () => new THREE.Vector2()) };
  private uFell = { value: 0 };
  private uRainAmt = { value: 0 };
  private uHailAmt = { value: 0 };
  /** How the view itself moves, m/s, and turns, radians a second about each axis of the world. */
  private uVel = { value: new THREE.Vector3() };
  private uTurn = { value: new THREE.Vector3() };
  private readonly eye = new THREE.Vector3();
  private readonly gaze = new THREE.Quaternion();
  /** The wind the rain rides on, m/s. */
  private uBlow = { value: new THREE.Vector2() };
  private pGeo: THREE.InstancedBufferGeometry;
  private pPos = new THREE.InstancedBufferAttribute(new Float32Array(MAXP * 4), 4);
  private pCol = new THREE.InstancedBufferAttribute(new Float32Array(MAXP * 4), 4);
  private pVel = new THREE.InstancedBufferAttribute(new Float32Array(MAXP * 3), 3);
  private parts = Array.from({ length: MAXP }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 1, grow: 0, g: 0, r: 1, gr: 1, b: 1, a: 1, add: 0, drag: 0, wind: 0 }));
  private pi = 0;
  private readonly pf = new THREE.Vector3(0, 0, 1);
  private bolt: THREE.Mesh;
  /** The pieces of the last strike: from where, how thick; to where, how bright. */
  private boltA = new THREE.InstancedBufferAttribute(new Float32Array(BOLT * 4), 4);
  private boltB = new THREE.InstancedBufferAttribute(new Float32Array(BOLT * 4), 4);
  private boltT = 0;
  private boltSeq = 0;
  private strokes = [0];
  private nextBolt = 5;
  /** Mean seconds between strikes; 0 for none. */
  boltEvery = 0;
  onThunder: (dist: number) => void = () => {};
  rainAmount = 0;
  hailAmount = 0;
  /** How much of either is in the air by now, 0..1. What is asked for above comes and goes over a few seconds. */
  get raining() { return this.uRainAmt.value; }
  get hailing() { return this.uHailAmt.value; }
  /** How big the small hail is, cm. */
  hailCm = 1.8;
  private uHailCm = { value: 1.8 };
  private uNow = { value: 0 };
  private uTruckI = { value: new THREE.Matrix4() };
  private body = new THREE.Matrix4();
  /** The big stones that are falling: where each is and its radius, and how fast it goes. hail.ts fills it in. */
  readonly big = { at: new THREE.InstancedBufferAttribute(new Float32Array(BIG * 4), 4), go: new THREE.InstancedBufferAttribute(new Float32Array(BIG * 3), 3), mesh: null as unknown as THREE.Mesh };
  private sheets: THREE.Mesh;
  private patter: THREE.Mesh;
  private patGeo: THREE.InstancedBufferGeometry;
  private patAt!: THREE.InstancedBufferAttribute;
  private patV!: THREE.InstancedBufferAttribute;
  private patEnd!: Float32Array;

  constructor(private world: World, density: number) {
    const common = `${GLSL_STORM}${PASSES}\nattribute vec4 aRnd;\n`;
    const fragHead = `precision highp float;\n${PROJ}\n${DEPTH}\nuniform vec3 uHorizon; uniform vec3 uCloudLight; uniform float uFlash; uniform vec3 uDust; varying float vZ; varying vec2 vQ; varying float vA;\n`;
    const mk = (geo: THREE.BufferGeometry, vs: string, fs: string, extra: Record<string, THREE.IUniform>) => {
      const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
        uniforms: { ...stormU(), ...litU(), ...FX, uVel: this.uVel, uTurn: this.uTurn, ...extra }, vertexShader: common + vs, fragmentShader: fragHead + fs, transparent: true, depthTest: false, depthWrite: false,
      }));
      m.frustumCulled = false;
      this.scene.add(m);
      return m;
    };
    this.rain = mk(quads(Math.round(10500 * density), 1, true), `
uniform float uRainAmt; uniform vec2 uBlow; uniform mat4 uTruckI; uniform vec2 uRes; uniform vec2 uDrift[4]; varying float vZ; varying vec2 vQ; varying float vA; varying vec3 vL; ${GLSL_ARC}
void main(){
  if (aRnd.w * 0.999 > uRainAmt) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 S = vec3(34.0, 22.0, 34.0); float sp = 7.6 + aRnd.w * 1.6; // drops of 3 to 6 mm
  vec3 fall = vec3(uBlow.x, -sp, uBlow.y);
  vec3 p = aRnd.xyz * S + vec3(uDrift[0].x, -sp * uTime, uDrift[0].y);
  p = cameraPosition + mod(p - cameraPosition + S * 0.5, S) - S * 0.5;
  float dp = length(p - cameraPosition);
  if (dp > 17.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // None of it falls inside the cab.
  { vec3 b = (uTruckI * vec4(p, 1.0)).xyz; if (abs(b.x) < 1.06 && b.y > -0.5 && b.y < 1.25 && b.z > -2.5 && b.z < 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } }
  vec3 rel = passes(fall, p), dir = normalize(rel);
  vec3 toC = normalize(cameraPosition - p); vec3 side = cross(dir, toC); float slant = length(side); side /= slant + 1e-5;
  float len = 0.026 * length(rel);
  // Drawn thinner than a pixel a streak breaks into dots. So it is never thinner, and fainter instead.
  float thin = max(0.0052 * clamp(dp / 6.0, 0.3, 1.0), dp * 0.00062), wide = max(thin, dp * 2.0 / (projectionMatrix[1][1] * uRes.y));
  vec3 q = p + side * position.x * wide + dir * position.y * (len * 0.5 + wide);
  vec4 mv = viewMatrix * vec4(q, 1.0); vZ = mv.z; vQ = position.xy;
  vA = smoothstep(17.0, 9.0, dp) * smoothstep(0.6, 2.0, -mv.z) * pow(thin / wide, 0.8) * min(1.0, 0.62 / len) * (0.3 + 0.7 * smoothstep(0.05, 0.7, slant));
  if (vA < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vL = arcs() ? min(arcLight(p, vec3(0.0), 1.0) * 1.5, vec3(3.0)) : vec3(0.0); gl_Position = projectionMatrix * mv;
}`, `varying vec3 vL; void main(){ if (vA < 0.01 || vZ < sceneZ()) discard; float a = (1.0 - abs(vQ.x)) * (1.0 - vQ.y * vQ.y); gl_FragColor = vec4(uCloudLight * 0.95 + uHorizon * 0.42 + uFlash * 0.4 + vL, a * vA * 0.32); }`, { uRainAmt: this.uRainAmt, uTruckI: this.uTruckI, uBlow: this.uBlow, uDrift: this.uDrift, ...arcU });
    // Past the drops you can pick out, two dozen fall together on one small sheet. That is what makes a downpour look solid. Where they are on it goes by vS, which has to be flat:
    // blended across the sheet it is off by a hair from pixel to pixel, and to a random number that is all the difference, so each streak would be a scatter of dots.
    this.rainFar = mk(quads(Math.round(1900 * density), 10), `
uniform vec2 uBlow; uniform vec2 uRes; uniform vec2 uDrift[4]; flat varying vec4 vS; varying float vZ; varying vec2 vQ; varying float vA; varying vec3 vL; ${GLSL_ARC}
void main(){
  vec3 S = vec3(90.0, 30.0, 90.0), C = cameraPosition + vec3(0.0, 8.5, 0.0); float sp = 7.8 + fract(aRnd.w * 53.0);
  vec3 p = aRnd.xyz * S + vec3(uDrift[0].x, -sp * uTime, uDrift[0].y); p = C + mod(p - C + S * 0.5, S) - S * 0.5;
  float dp = length(p - cameraPosition); vec3 rel = passes(vec3(uBlow.x, -sp, uBlow.y), p), dir = normalize(rel), side = cross(dir, normalize(cameraPosition - p)); float slant = length(side); side /= slant + 1e-5; // coming straight at you it is hardly there
  float px = dp * 2.0 / (projectionMatrix[1][1] * uRes.y), thin = 0.006 + dp * 0.0004, wide = max(thin, px); // a pixel to either side, or the streaks come and go along their length
  vA = smoothstep(9.0, 16.0, dp) * smoothstep(45.0, 34.0, dp) * pow(thin / wide, 0.8) * min(1.0, 24.0 / length(rel)) * smoothstep(0.05, 0.75, slant);
  if (vA < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vQ = position.xy * vec2(1.25, 1.7); vS = vec4(wide, 0.013 * length(rel) + wide, aRnd.x * 97.0, aRnd.z * 61.0);
  vL = arcs() ? min(arcLight(p, vec3(0.0), 1.0) * 1.5, vec3(3.0)) : vec3(0.0);
  vec4 mv = viewMatrix * vec4(p + side * vQ.x + dir * vQ.y, 1.0); vZ = mv.z; gl_Position = projectionMatrix * mv;
}`, `flat varying vec4 vS; varying vec3 vL; uniform float uRainAmt; void main(){ if (vA < 0.01 || vZ < sceneZ()) discard; float c = floor(vQ.x / 0.2), a = 0.0; // less rain is fewer drops on every sheet, not fewer sheets, or it would come in clumps
  for (int k = 0; k < 2; k++){ vec2 h = fract(sin(vec2(c * 12.9898 + vS.z + float(k) * 37.7, c * 78.233 + vS.w + float(k) * 11.3)) * 43758.5453); if (fract(h.x * 91.7 + h.y * 13.3) > uRainAmt) continue; vec2 q = abs(vQ - vec2((c + 0.5) * 0.2 + (h.x - 0.5) * 0.09, (h.y * 2.0 - 1.0) * (1.7 - vS.y))) / vS.xy; a = max(a, max(0.0, 1.0 - q.x) * max(0.0, 1.0 - q.y * q.y)); }
  if (a < 0.01) discard; gl_FragColor = vec4(uCloudLight * 0.92 + uHorizon * 0.42 + uFlash * 0.4 + vL, a * vA * 0.34); }`, { uRainAmt: this.uRainAmt, uBlow: this.uBlow, uDrift: this.uDrift, ...arcU });

    this.hail = mk(quads(Math.round(2400 * density), 2, true), `
uniform float uHailAmt; uniform float uHailCm; uniform mat4 uTruckI; uniform vec2 uRes; uniform vec2 uDrift[4]; uniform float uFell; varying float vZ; varying vec2 vQ; varying float vA;
void main(){
  if (aRnd.w * 0.999 > uHailAmt) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 S = vec3(46.0, 26.0, 46.0); float big = 0.6 + 0.6 * fract(aRnd.w * 37.0), cm = uHailCm * big; vec3 fall = vec3(uWind.x * 1.2, -8.39 * pow(cm, 0.67), uWind.y * 1.2);
  vec3 p = cameraPosition + mod(aRnd.xyz * S + vec3(uDrift[3].x, -uFell * pow(big, 0.67), uDrift[3].y) - cameraPosition + S * 0.5, S) - S * 0.5;
  float dp = length(p - cameraPosition);
  if (dp > 23.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  { vec3 b = (uTruckI * vec4(p, 1.0)).xyz; if (abs(b.x) < 1.06 && b.y > -0.5 && b.y < 1.25 && b.z > -2.5 && b.z < 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; } }
  vec4 mv = viewMatrix * vec4(p, 1.0); float r0 = cm * 0.0058, r = max(r0, dp * 1.7 / (projectionMatrix[1][1] * uRes.y));
  // It is a blur as long as it goes in a hundredth of a second, or a pellet would be a dot nobody sees.
  vec3 go = (viewMatrix * vec4(passes(fall, p) * 0.0055, 0.0)).xyz; vec2 far = go.xy - mv.xy * go.z / mv.z; float l = length(far); vec2 along = l > 1e-4 ? far / l : vec2(0.0, 1.0);
  mv.xy += vec2(along.y, -along.x) * position.x * r + along * position.y * (r + l); vZ = mv.z; vQ = position.xy;
  vA = smoothstep(23.0, 16.0, dp) * smoothstep(0.5, 1.6, -mv.z) * pow(r0 / r, 0.9) * mix(1.0, 0.72, smoothstep(0.0, 8.0, l / r));
  gl_Position = projectionMatrix * mv;
}`, `void main(){ float r = length(vQ); if (vA < 0.01 || r > 1.0 || vZ < sceneZ()) discard; float n = sqrt(1.0 - r * r); gl_FragColor = vec4((uCloudLight * 1.3 + uHorizon * 0.57) * (0.4 + 0.68 * n * (0.6 + 0.4 * vQ.y)) + uFlash * 0.3, vA * 0.95 * smoothstep(1.0, 0.55, r)); }`, { uTruckI: this.uTruckI, uHailCm: this.uHailCm, uHailAmt: this.uHailAmt, uDrift: this.uDrift, uFell: this.uFell });

    // Big stones on their way down, each one real, see hail.ts. One falls half a metre from picture to picture. Drawn sharp it would hang in a different place every time, so it is blurred along
    // its way, as a camera would see it.
    const falling = quads(BIG, 12);
    falling.setAttribute('aP', this.big.at);
    falling.setAttribute('aV', this.big.go);
    this.big.mesh = mk(falling, `
attribute vec4 aP; attribute vec3 aV; uniform vec2 uRes; varying float vZ; varying vec2 vQ; varying float vA; varying float vL;
void main(){
  vec4 mv = viewMatrix * vec4(aP.xyz, 1.0); float r = max(aP.w, -mv.z * 1.5 / (projectionMatrix[1][1] * uRes.y));
  vec3 go = (viewMatrix * vec4(passes(aV, aP.xyz) * 0.0036, 0.0)).xyz; vec2 far = go.xy - mv.xy * go.z / mv.z; float l = length(far); vec2 along = l > 1e-4 ? far / l : vec2(0.0, 1.0);
  vL = l / r; vQ = vec2(position.x, position.y * (1.0 + vL)); mv.xy += (vec2(along.y, -along.x) * vQ.x + along * vQ.y) * r; vZ = mv.z;
  vA = smoothstep(0.4, 1.2, -mv.z) * pow(aP.w / r, 0.8); gl_Position = projectionMatrix * mv;
}`, `varying float vL; void main(){ if (vA < 0.01 || abs(vQ.x) > 1.0 || vZ < sceneZ()) discard;
  // For how much of that time the stone was in front of this spot. It shows a little more than it should, or the big ones would be too faint against a pale sky.
  float c = mix(sqrt(1.0 - vQ.x * vQ.x), 1.0 - vQ.x * vQ.x, min(vL, 1.0)), l = vL + 0.01, a = clamp((min(vQ.y + c, l) - max(vQ.y - c, -l)) / (2.0 * l), 0.0, 1.0); a = 1.0 - pow(1.0 - a, 1.6); if (a < 0.01) discard;
  float n = sqrt(max(1.0 - dot(vQ, vQ), 0.0)); gl_FragColor = vec4((uCloudLight * 1.15 + uHorizon * 0.5) * mix(0.5 + 0.45 * n * (0.8 + 0.2 * vQ.y), 0.95, smoothstep(0.0, 1.5, vL)) + uFlash * 0.3, a * vA); }`, {});

    // Curtains of heavier rain blowing past further out.
    this.sheets = mk(quads(Math.round(34 * Math.min(1, density)), 8), `
uniform float uRainAmt; uniform vec2 uDrift[4]; varying vec4 vS; varying float vZ; varying vec2 vQ; varying float vA;
void main(){
  vec2 w = uWind + uGust * 1.5; vec3 S = vec3(120.0, 1.0, 120.0); vec3 p = vec3(aRnd.x, 0.0, aRnd.y) * S + vec3(uDrift[2].x, 0.0, uDrift[2].y) * (0.8 + 0.4 * aRnd.z);
  p = cameraPosition + mod(p - cameraPosition + S * 0.5, S) - S * 0.5; float d = length(p.xz - cameraPosition.xz);
  vA = smoothstep(0.25, 0.9, uRainAmt) * smoothstep(9.0, 22.0, d) * smoothstep(60.0, 42.0, d) * (0.5 + 0.5 * sin(uTime * (0.5 + aRnd.z) + aRnd.w * 40.0));
  if (vA < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float W = 12.0 + 12.0 * aRnd.z, H = 30.0; vec3 side = normalize(vec3(cameraPosition.z - p.z, 0.0, p.x - cameraPosition.x));
  // It leans the way the wind takes it.
  vec3 q = vec3(p.x, cameraPosition.y - 5.0, p.z) + side * position.x * W + vec3(-w.x * 0.11, 1.0, -w.y * 0.11) * (position.y * 0.5 + 0.5) * H;
  vec4 mv = viewMatrix * vec4(q, 1.0); vZ = mv.z; vQ = position.xy; vS = vec4(aRnd.xz * 50.0, W, H); gl_Position = projectionMatrix * mv;
}`, `varying vec4 vS; uniform float uTime;
float hs(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5); }
float ns(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hs(i), hs(i + vec2(1, 0)), f.x), mix(hs(i + vec2(0, 1)), hs(i + 1.0), f.x), f.y); }
void main(){ float z = sceneZ(); if (vA < 0.02 || vZ < z) discard; vec2 m = vQ * vS.zw * 0.5 + vS.xy; m.y += uTime * 9.0;
  float n = ns(m * vec2(5.0, 0.22)) * 0.5 + ns(m * vec2(13.0, 0.4) + 7.0) * 0.5, b = ns(vec2(m.x * 0.16, m.y * 0.05) + 3.0);
  float e = 1.0 - vQ.x * vQ.x, a = (0.74 + 0.26 * smoothstep(0.3, 0.75, n)) * smoothstep(0.15, 0.8, b) * e * e * (1.0 - smoothstep(0.1, 0.95, vQ.y)) * clamp((vZ - z) * 0.35, 0.0, 1.0);
  gl_FragColor = vec4(uCloudLight * 0.95 + uHorizon * 0.42 + uFlash * 0.35, a * vA * 0.27); }`, { uRainAmt: this.uRainAmt, uDrift: this.uDrift });
    // Where it lands: a crown of water for each drop, a white pellet hopping for each small stone.
    this.patGeo = quads(Math.round(1300 * Math.min(1.2, density)), 9);
    const np = this.patGeo.instanceCount;
    this.patAt = new THREE.InstancedBufferAttribute(new Float32Array(np * 4), 4);
    this.patV = new THREE.InstancedBufferAttribute(new Float32Array(np * 4), 4);
    this.patEnd = new Float32Array(np);
    this.patGeo.setAttribute('aAt', this.patAt);
    this.patGeo.setAttribute('aVel', this.patV);
    this.patter = mk(this.patGeo, `
attribute vec4 aAt; attribute vec4 aVel; uniform float uNow; uniform float uHailCm; uniform vec2 uRes; varying float vZ; varying vec2 vQ; varying float vA; varying float vAge; varying float vIce; varying float vDot;
void main(){
  float t = uNow - aAt.w; vIce = step(0.5, aVel.w); float T = vIce > 0.5 ? 0.62 : 0.17; vAge = t / T;
  if (t < 0.0 || vAge >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 p = aAt.xyz + vec3(aVel.x, 0.0, aVel.z) * t; float r;
  if (vIce > 0.5) { p.y += max(aVel.y * t - 4.9 * t * t, 0.0); r = uHailCm * 0.0052 * (0.7 + 0.6 * aRnd.x); p.y += r * 0.6; } else { r = 0.016 + 0.024 * aRnd.x + 0.04 * vAge; p.y += r * 0.45; }
  // The walls of a small crown are thinner than a pixel and would be two loose dots. So it is a soft glint instead, never less than a pixel across, only fainter.
  vec4 mv = viewMatrix * vec4(p, 1.0); float px = -mv.z * 2.0 / (projectionMatrix[1][1] * uRes.y); vec2 h = r * (vIce > 0.5 ? vec2(1.0) : vec2(1.0, 0.5)), wide = max(h, vec2(1.1 * px)); vDot = smoothstep(9.0, 4.0, r / px);
  // The road under it is smeared by the speed of the truck, so the glint is drawn out the same way.
  vec3 go = (viewMatrix * vec4(passes(vec3(aVel.x, vIce * max(aVel.y - 9.8 * t, 0.0), aVel.z), p) * 0.004 * vDot, 0.0)).xyz; vec2 far = go.xy - mv.xy * go.z / mv.z; if (far.y < 0.0) far = -far;
  float l = length(far); vec2 along = normalize(vec2(0.0, 0.3 * px) + far), over = vec2(along.y, -along.x);
  mv.xy += over * position.x * wide.x + along * position.y * (wide.y + l); vZ = mv.z; vQ = position.xy;
  vA = smoothstep(26.0, 14.0, -mv.z) * smoothstep(0.35, 0.9, -mv.z) * pow(h.x * h.y / (wide.x * (wide.y + l)), 0.5); gl_Position = projectionMatrix * mv;
}`, `varying float vAge; varying float vIce; varying float vDot;
void main(){ if (vA < 0.02 || vZ < sceneZ() - 0.02) discard; vec3 l = uCloudLight * 1.2 + uHorizon * 0.55 + uFlash * 0.4;
  if (vIce > 0.5) { float r = length(vQ); if (r > 1.0) discard; float n = sqrt(1.0 - r * r); gl_FragColor = vec4(l * (0.36 + 0.66 * n * (0.62 + 0.38 * vQ.y)), vA * smoothstep(1.0, 0.78, r) * smoothstep(1.0, 0.9, vAge)); return; }
  // Thin walls of water leaning out from a ring.
  float w = mix(0.35, 0.95, vAge), y = vQ.y * 0.5 + 0.5, h = (1.0 - vAge * vAge) * (0.55 + 0.45 * abs(sin(vQ.x * 9.0))); float ring = smoothstep(0.22, 0.02, abs(abs(vQ.x) - w * (0.65 + 0.35 * y))) * step(y, h) + 0.6 * smoothstep(0.16, 0.0, abs(length(vec2(vQ.x, (y - 0.08) * 5.0)) - w)); 
  gl_FragColor = vec4(l, mix(clamp(ring, 0.0, 1.0), 1.25 * max(1.0 - dot(vQ, vQ), 0.0), vDot) * (1.0 - vAge) * vA * 0.3); }`, { uNow: this.uNow, uHailCm: this.uHailCm });

    this.blown = new Blown(mk, quads, world, density, this.uDrift);
    this.arcs = new Arcs(mk, quads);

    // The small stuff: thousands of scraps too far off or too little to have a shape. The big things are real objects, see world/orbit.ts.
    this.orbit = mk(quads(Math.round(1500 * density), 4), `
varying vec4 vS; varying float vZ; varying vec2 vQ; varying float vA; varying float vDot; uniform vec2 uRes;
void main(){
  float rate = 0.035 + 0.05 * aRnd.w, turns = aRnd.x + uTime * rate, life = fract(turns), top = uTShape.w * 1.6 + 190.0 * aRnd.y, h = life * top;
  float R = funnelRadius(h) * (1.05 + aRnd.z * 0.6) + uTShape.z * 0.75 * aRnd.w * (1.0 - life);
  // How far round it has come is added up over its own flight, see world/orbit.ts.
  float w0 = 62.0 / (funnelRadius(0.0) * (1.05 + aRnd.z * 0.6) + uTShape.z * 0.75 * aRnd.w + 16.0), w1 = 62.0 / (funnelRadius(top) * (1.05 + aRnd.z * 0.6) + 16.0);
  float ang = aRnd.y * 6.283 + aRnd.z * 30.0 + floor(turns) * 2.4 + life * (w0 + (w1 - w0) * life * 0.5) / rate;
  vec2 c = funnelCenter(h);
  vec3 p = vec3(c.x + cos(ang) * R, uTPos.y + h + 1.0, c.y - sin(ang) * R);
  float d = length(p - cameraPosition);
  vA = min(uTR.w, uLife.y * 1.4) * smoothstep(0.0, 0.06, life) * smoothstep(1.0, 0.75, life) * smoothstep(1500.0, 700.0, d);
  if (vA < 0.05) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float a = uTime * (5.0 + aRnd.w * 9.0) + aRnd.x * 60.0;
  vec3 ax = normalize(vec3(cos(a), sin(a * 0.8), sin(a * 0.6))); vec3 ay = normalize(cross(ax, vec3(0.2, 0.9, 0.4)));
  float s = max(mix(0.06, 0.34, aRnd.w * aRnd.w * aRnd.w), d * mix(0.00035, 0.0008, aRnd.x));
  // Out of sight behind the funnel.
  { vec2 v = p.xz - cameraPosition.xz, f = c - cameraPosition.xz; float k = dot(f, v) / max(dot(v, v), 1.0); if (k < 1.0 && k > 0.0) vA *= smoothstep(0.7, 1.0, length(f - v * k) / funnelRadius(h)); }
  // Too small to have a shape it is a soft dot, as faint as it is small, or it would twinkle.
  float px = d * 2.0 / (projectionMatrix[1][1] * uRes.y); vec2 hs = vec2(s, s * (0.25 + aRnd.z * 0.6)); vDot = smoothstep(2.2, 1.2, s / px); vec2 hw = mix(hs, max(hs, vec2(px)), vDot); vA *= mix(1.0, min(1.0, 3.2 * hs.x * hs.y / (hw.x * hw.y)), vDot);
  vec3 across = normalize(cross(ax, cameraPosition - p) + 1e-5); float seen = dot(ay, across);
  vec3 q = p + ax * position.x * hw.x + across * (seen < 0.0 ? -position.y : position.y) * max(hw.y * abs(seen), 0.9 * px);
  vec4 mv = viewMatrix * vec4(q, 1.0); vZ = mv.z; vQ = vec2(aRnd.z, abs(ax.y)); vS = vec4(position.xy, aRnd.xw);
  gl_Position = projectionMatrix * mv;
}`, `varying vec4 vS; varying float vDot; void main(){ if (vA < 0.02 || vZ < sceneZ()) discard; vec2 e = vS.xy; float k = vS.z * 40.0, soft = mix(1.0, (1.0 - abs(e.x)) * (1.0 - abs(e.y)), vDot); if (vDot < 0.5 && (abs(e.x) > 0.8 + 0.2 * sin(e.y * 5.0 + k) || abs(e.y) > 0.72 + 0.28 * sin(e.x * 4.0 + k * 1.7) || e.x + e.y * sin(k) > 1.05 + 0.4 * sin(k * 3.1))) discard; vec3 c = mix(vec3(0.03, 0.027, 0.024), uDust * 0.24, vQ.x); c *= 0.25 + min(uCloudLight * 2.6, vec3(0.9)); c += uCloudLight * 0.16 * vQ.y * step(0.8, vQ.x); gl_FragColor = vec4(c + uFlash * 0.06, vA * soft); }`, { uDust: U.uSoil });

    const soft = `
uniform vec3 uCloudDark; uniform vec4 uGlow; varying vec4 vS; varying float vD;
float h2(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5); }
float vn2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + 1.0), f.x), f.y); }
`;
    // Ragged scraps of low cloud, drawn in around the wall cloud and up into it.
    this.scud = mk(quads(Math.round(64 * Math.min(1, density)), 6), `
uniform vec4 uCell; uniform vec4 uForm; varying vec4 vS; varying float vD; varying float vZ; varying vec2 vQ; varying float vA; varying vec3 vL; ${GLSL_ARC}
void main(){
  float life = fract(aRnd.x + uTime * (0.045 + 0.03 * aRnd.y)), k = life * life * (3.0 - 2.0 * life);
  vec2 c = uTPos.xz + uTTop; float R = mix(uCell.x * (1.7 + 1.3 * aRnd.z), uCell.x * 0.95, k);
  // The nearer in, the faster around.
  float ang = aRnd.w * 6.283 + floor(aRnd.x + uTime * (0.045 + 0.03 * aRnd.y)) * 2.4 + life * (1.4 + 1.5 * aRnd.y) + k * k * 1.1;
  float y = mix(uTR.z * (0.62 + 0.3 * aRnd.w), uCell.y + 25.0, k * k);
  vec3 p = vec3(c.x + cos(ang) * R, uTPos.y + y, c.y - sin(ang) * R);
  float d = length(p - cameraPosition);
  vec2 f = normalize(c - cameraPosition.xz), o = p.xz - c;
  float behind = smoothstep(-0.1, 0.35, dot(o, f) / R) * smoothstep(1.25, 0.85, abs(o.x * f.y - o.y * f.x) / uCell.x);
  vA = uTR.w * smoothstep(0.0, 0.22, life) * smoothstep(1.0, 0.72, life) * (1.0 - behind) * smoothstep(90.0, 240.0, d) * smoothstep(30.0, 130.0, length(cameraPosition.xz - uTPos.xz) - uTR.x) * step(aRnd.w, 1.0 - 0.6 * uForm.x) * (1.0 - 0.35 * uForm.x); // little of it under a smooth storm
  if (vA < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float s = mix(20.0, 56.0, aRnd.z) * (0.6 + 0.9 * sin(life * 3.1416));
  vec4 mv = viewMatrix * vec4(p, 1.0); { float t = (aRnd.y - 0.5) * 0.9; mv.xy += mat2(cos(t), sin(t), -sin(t), cos(t)) * (position.xy * s * vec2(2.0, 0.72)); } vZ = mv.z; vQ = position.xy; vS = vec4(aRnd.xzw * 40.0, uTime * 0.16); vD = d; vL = arcs() ? arcGlow(cameraPosition, (p - cameraPosition) / d, d) + min(arcLight(p, vec3(0.0), 1.0), vec3(1.0)) : vec3(0.0);
  gl_Position = projectionMatrix * mv;
}`, `${soft}varying vec3 vL; void main(){
  float r = length(vQ); if (vA < 0.01 || r > 1.0 || vZ < sceneZ()) discard;
  vec2 q = vQ * vec2(2.6, 1.5) + vS.xy; float n = vn2(q + vec2(vS.w, -vS.w * 2.0)) * 0.55 + vn2(q * 2.7 - vS.w * 1.6) * 0.3 + vn2(q * 6.1 + vS.w) * 0.15;
  float a = smoothstep(0.34, 1.0, n + 0.5 - r * 0.95); if (a < 0.01) discard;
  vec3 k = uHorizon * 0.5 + uCloudLight * 0.5, c = mix(mix(vec3(dot(uCloudDark, vec3(0.3, 0.6, 0.1))), uCloudDark, 0.25) * 0.5, uCloudLight * 0.9, clamp(0.12 + n * 0.55 + vQ.y * 0.10, 0.0, 1.0) * 0.52) * mix(vec3(1.0), k / max(dot(k, vec3(0.3, 0.6, 0.1)), 0.01), 0.24); c = mix(c, uHorizon * 0.45, 1.0 - exp(-vD * 0.00022));
  gl_FragColor = vec4(c + vL + vec3(0.5, 0.55, 0.8) * (uFlash + uGlow.w * 0.5) * 0.14, a * vA * 0.62); }`, { uCell: U.uCell, uForm: U.uForm, ...arcU });
    // Dust streaming in over the ground toward the foot of the funnel.
    this.inflow = mk(quads(Math.round(80 * Math.min(1, density)), 7), `
varying vec4 vS; varying float vD; varying float vZ; varying vec2 vQ; varying float vA;
void main(){
  float life = fract(aRnd.x + uTime * (0.16 + 0.12 * aRnd.y)), k = 1.0 - pow(1.0 - life, 0.75);
  float R0 = uTShape.z * (1.8 + 2.4 * aRnd.z) + 60.0, R1 = uTR.x + uTShape.z * 0.45, R = mix(R0, R1, k);
  float ang = aRnd.w * 6.283 + floor(aRnd.x + uTime * (0.16 + 0.12 * aRnd.y)) * 2.4 + log(R0 / R) * 1.5;
  vec2 u = vec2(cos(ang), -sin(ang)); vec3 p = vec3(uTPos.x + u.x * R, uTPos.y + 1.0 + 2.5 * aRnd.y + life * life * 4.0, uTPos.z + u.y * R);
  vD = length(p - cameraPosition);
  // Nothing right in front of the funnel, where it would only veil it.
  vec2 f = normalize(uTPos.xz - cameraPosition.xz), o = p.xz - uTPos.xz; float front = smoothstep(0.0, -20.0, dot(o, f)) * smoothstep(1.6, 0.7, abs(o.x * f.y - o.y * f.x) / (uTR.x + 25.0));
  vA = min(1.0, uLife.y * 1.2) * smoothstep(0.0, 0.2, life) * smoothstep(1.0, 0.7, life) * smoothstep(12.0, 45.0, vD) * smoothstep(1400.0, 800.0, vD) * (1.0 - 0.75 * front);
  if (vA < 0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 dir = normalize(vec3(-u.x + u.y * 1.5, 0.12, -u.y - u.x * 1.5));
  vec4 mv = viewMatrix * vec4(p, 1.0); vec2 sd = (viewMatrix * vec4(dir, 0.0)).xy; float sl = length(sd); sd = sl > 0.05 ? sd / sl : vec2(1.0, 0.0);
  float s = mix(3.0, 8.0, aRnd.y) * (0.6 + life);
  mv.xy += sd * position.x * s * (1.0 + 3.2 * sl) + vec2(-sd.y, sd.x) * position.y * s * 0.62; vZ = mv.z; vQ = position.xy; vS = vec4(aRnd.xzw * 40.0, uTime * 1.6);
  gl_Position = projectionMatrix * mv;
}`, `${soft}void main(){
  float r = length(vQ), z = sceneZ(); if (vA < 0.01 || r > 1.0 || vZ < z) discard;
  vec2 q = vQ * vec2(1.6, 2.4) + vS.xy; q.x -= vS.w; float n = vn2(q) * 0.6 + vn2(q * 2.9) * 0.4;
  float a = smoothstep(0.25, 0.85, n + 0.45 - r) * clamp((vZ - z) * 0.12, 0.0, 1.0);
  vec3 c = uDust * (0.35 + 0.9 * n) * (0.25 + uCloudLight * 1.1); c = mix(c, uHorizon * 0.42, 1.0 - exp(-vD * 0.0006));
  gl_FragColor = vec4(c + uFlash * 0.05, a * vA * 0.3); }`, { uDust: U.uSoil });
    // And ribbons of it: each runs in along a spiral, low over the ground and faster all the way, and lifts off at the foot, where it is lost in the rest. They lie along their own path, so they bend with it.
    this.ribbons = mk(strips(Math.round(76 * Math.min(1.2, density)), 14, 9), `
varying vec4 vS; varying float vD; varying float vZ; varying vec2 vQ; varying float vA; ${GLSL_FELL}
vec3 way(float u, float R0, float R1, float a0, float up){
  float R = mix(R0, R1, 1.0 - pow(1.0 - u, 0.72)), ang = a0 + log(R0 / R) * 1.7, k = smoothstep(0.55, 1.0, u); vec2 q = uTPos.xz + vec2(cos(ang), -sin(ang)) * R;
  return vec3(q.x, fell(q) + 0.6 + 1.2 * up + k * k * min(uTShape.w * 0.4, 15.0) * (0.25 + 0.75 * up), q.y);
}
void main(){
  float rate = 0.13 + 0.10 * aRnd.y, turn = aRnd.x * 7.0 + uTime * rate, life = fract(turn), n = floor(turn), a0 = aRnd.w * 6.283 + n * 2.4;
  float R0 = uTShape.z * (1.7 + 2.6 * aRnd.z) + 70.0, R1 = uTR.x + uTShape.z * 0.35, len = 0.20 + 0.16 * aRnd.y, u = life * (1.0 + len) - len * (1.0 - position.x);
  vA = min(1.0, uLife.y * 1.2) * smoothstep(0.0, 0.10, u) * smoothstep(1.0, 0.82, u); u = clamp(u, 0.0, 0.999);
  vec3 p = way(u, R0, R1, a0, aRnd.z), dir = way(min(u + 0.012, 1.0), R0, R1, a0, aRnd.z) - way(u - 0.012 * step(0.012, u), R0, R1, a0, aRnd.z); vec3 to = cameraPosition - p; vD = length(to);
  vec2 f = normalize(uTPos.xz - cameraPosition.xz), o = p.xz - uTPos.xz; float front = smoothstep(0.0, -20.0, dot(o, f)) * smoothstep(1.6, 0.7, abs(o.x * f.y - o.y * f.x) / (uTR.x + 25.0));
  vA *= smoothstep(10.0, 40.0, vD) * smoothstep(1100.0, 600.0, vD) * (1.0 - 0.6 * front) * smoothstep(20.0, 7.0, abs(fell(p.xz) - uTPos.y)); // none over a ridge, where they would hang against the sky like string
  // Its flat side lies on the ground, and where it climbs it is as broad as it is deep. Never seen quite from the edge.
  vec3 side = cross(normalize(dir), to / vD); float sl = length(side); side = sl > 0.05 ? side / sl : vec3(0.0, 1.0, 0.0);
  float w = mix(1.8, 4.6, aRnd.y) * (0.7 + 1.3 * smoothstep(0.35, 1.0, u)) * (0.8 + 0.2 * sin(u * 23.0 + aRnd.w * 40.0)); vA *= mix(0.62, 0.34, aRnd.y) * (1.0 - 0.55 * smoothstep(0.6, 1.0, u));
  vQ = vec2(position.x, position.y); vS = vec4(aRnd.xz * 40.0, (u * (R0 - R1)) * 0.075, uTime * 0.8);
  vec4 mv = viewMatrix * vec4(p + side * position.y * w, 1.0); vZ = mv.z; gl_Position = projectionMatrix * mv;
}`, `${soft}void main(){
  float z = sceneZ(); if (vA < 0.01 || vZ < z) discard;
  vec2 q = vec2(vS.z - vS.w, vQ.y * 1.3) + vS.xy; float n = vn2(q) * 0.55 + vn2(q * vec2(2.3, 2.9)) * 0.45, r = abs(vQ.y), e = smoothstep(0.0, 0.3, vQ.x) * smoothstep(1.0, 0.8, vQ.x);
  float a = smoothstep(0.32, 1.12, n + 0.62 * (1.0 - r * r)) * (1.0 - r * r) * e * clamp((vZ - z) * 0.25, 0.0, 1.0);
  vec3 c = uDust * (0.45 + 0.9 * n) * (0.27 + uCloudLight * 1.2); c = mix(c, uHorizon * 0.42, 1.0 - exp(-vD * 0.0006));
  gl_FragColor = vec4(c + uFlash * 0.05, a * vA); }`, { uDust: U.uSoil, uFells: DUST.uFells });
    this.scud.renderOrder = -2;
    this.inflow.renderOrder = this.ribbons.renderOrder = -1;

    this.pGeo = quads(MAXP, 5);
    this.pGeo.setAttribute('aP', this.pPos);
    this.pGeo.setAttribute('aC', this.pCol);
    this.pGeo.setAttribute('aV', this.pVel);
    this.pGeo.instanceCount = 0;
    this.pm = mk(this.pGeo, `
attribute vec4 aP; attribute vec4 aC; attribute vec3 aV; uniform vec2 uRes; varying float vZ; varying vec2 vQ; varying float vA; varying vec4 vC; varying float vR; varying float vAdd;
void main(){
  if (aP.w <= 0.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 mv = viewMatrix * vec4(aP.xyz, 1.0); float a = aRnd.x * 6.28 + uTime * (aRnd.y - 0.5) * 1.5; vAdd = step(1.5, aC.a);
  // Chips and sparks far off are smaller than a pixel. Drawn like that they would twinkle, so they are a pixel across and fainter.
  vec2 q = position.xy; float px = -mv.z * 1.5 / (projectionMatrix[1][1] * uRes.y), r = max(aP.w, px); vA = aP.w / r;
  if (vAdd > 0.5){ vec2 d = normalize((viewMatrix * vec4(aV, 0.0)).xy + 1e-4); float w = max(aP.w * 0.35, px * 0.8); vA = aP.w * 0.35 / w; q = d * position.y * (1.0 + length(aV) * 0.12) + vec2(-d.y, d.x) * position.x * w / r; }
  else { vA *= vA; q = mat2(cos(a), -sin(a), sin(a), cos(a)) * q; }
  mv.xy += q * r; vZ = mv.z; vQ = position.xy; vC = aC; vR = aRnd.z; gl_Position = projectionMatrix * mv;
}`, `varying vec4 vC; varying float vR; varying float vAdd;
float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.0), f.x), f.y); }
void main(){
  float r = length(vQ); if (r > 1.0) discard; float z = sceneZ(); if (vZ < z) discard;
  if (vAdd > 0.5){ gl_FragColor = vec4(vC.rgb * (1.0 - r) * 6.0, (1.0 - r) * (vC.a - 2.0) * vA); return; }
  float n = vn(vQ * 2.2 + vR * 37.0) * 0.65 + vn(vQ * 5.3 + vR * 17.0) * 0.35;
  float a = smoothstep(1.0, 0.25, r + (n - 0.5) * 0.9) * vC.a * vA * clamp((vZ - z) * 0.9, 0.0, 1.0) * smoothstep(0.4, 1.8, -vZ);
  vec3 l = vC.rgb * (uCloudLight * 0.85 + uHorizon * 0.34) * (0.45 + 0.75 * n + 0.3 * vQ.y) + uFlash * 0.12 * vC.rgb; gl_FragColor = vec4(l, a); }`, {});
    this.pm.renderOrder = 2;
    this.pm.visible = false;

    const bg = new THREE.InstancedBufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0]), 3));
    bg.setIndex([0, 1, 2, 1, 3, 2]);
    bg.setAttribute('aFrom', this.boltA);
    bg.setAttribute('aTo', this.boltB);
    bg.instanceCount = 0;
    this.bolt = new THREE.Mesh(bg, new THREE.ShaderMaterial({
      uniforms: { ...FX, uK: { value: 0 } }, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
      // Brightest wins, so overlapping pieces of the channel do not add up into beads.
      blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendEquationAlpha: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: `attribute vec4 aFrom; attribute vec4 aTo; uniform vec2 uRes; varying float vB; varying float vZ; varying float vW; varying vec2 vP; varying float vL;
void main(){ vec3 a = (viewMatrix * vec4(aFrom.xyz, 1.0)).xyz, b = (viewMatrix * vec4(aTo.xyz, 1.0)).xyz; gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
 // What reaches behind the camera is cut off just in front of it.
 if (a.z > -1.0 && b.z > -1.0) return;
 if (a.z > -1.0) a = mix(b, a, (b.z + 1.0) / (b.z - a.z)); else if (b.z > -1.0) b = mix(a, b, (a.z + 1.0) / (a.z - b.z));
 // Laid out on the screen, in pixels, so that the pieces meet whichever way they run.
 vec2 px = uRes * 0.5; vec4 ca = projectionMatrix * vec4(a, 1.0), cb = projectionMatrix * vec4(b, 1.0); vec2 A = ca.xy / ca.w * px, B = cb.xy / cb.w * px, d = B - A; float l = length(d); d = l > 0.001 ? d / l : vec2(0.0, 1.0);
 // Never thinner than about a pixel, however far off; what would be thinner is dimmer instead, though not by as much, for it is far brighter than anything else in sight.
 float least = uRes.y / 720.0 * mix(0.75, 1.2, smoothstep(0.3, 0.9, aTo.w)); vec2 w = aFrom.w * projectionMatrix[1][1] * px.y / -vec2(a.z, b.z), W = max(w, vec2(least)); float h = max(W.x, W.y) * 7.0; vec2 n = vec2(-d.y, d.x);
 vec2 p = mix(A, B, position.y) + n * position.x * h + d * (position.y * 2.0 - 1.0) * h; vP = vec2(position.x * h, mix(-h, l + h, position.y)); vL = l; vW = mix(W.x, W.y, position.y);
 vZ = mix(a.z, b.z, position.y); vB = aTo.w * sqrt(mix(w.x / W.x, w.y / W.y, position.y)); gl_Position = vec4(p / px, 0.0, 1.0); }`,
      fragmentShader: `precision highp float; ${PROJ} ${DEPTH} uniform float uK; varying float vB; varying float vZ; varying float vW; varying vec2 vP; varying float vL;
void main(){ if (vZ < sceneZ()) discard; float d = length(vec2(vP.x, vP.y - clamp(vP.y, 0.0, vL))) / vW, e = max(0.0, 1.0 - d / 7.0);
 float core = smoothstep(1.3, 0.5, d), halo = e * e / (1.0 + d * d) * 0.4; gl_FragColor = vec4((vec3(0.80, 0.86, 1.0) * core * 11.0 + vec3(0.5, 0.58, 1.0) * halo) * vB * uK, 0.0); }`,
    }));
    this.bolt.frustumCulled = false;
    this.bolt.visible = false;
    this.scene.add(this.bolt);
  }

  /** `tint` is for dust: what the ground it comes off is like against red dirt. */
  puff(kind: Puff, x: number, y: number, z: number, vx = 0, vy = 0, vz = 0, scale = 1, tint?: { r: number; g: number; b: number }) {
    const p = this.parts[this.pi];
    this.pi = (this.pi + 1) % MAXP;
    const r = Math.random;
    Object.assign(p, { x, y, z, vx: vx + (r() - 0.5) * 1.5, vy: vy + r() * 0.8, vz: vz + (r() - 0.5) * 1.5, life: 0, add: 0, g: 0, drag: 1.2, wind: 0.6 });
    if (kind === 'soot') Object.assign(p, { max: 1.7 + r(), s: 0.4 * scale, grow: 2.2 * scale, r: 0.07, gr: 0.066, b: 0.062, a: 0.3 });
    else if (kind === 'smoke') Object.assign(p, { max: 1.4 + r(), s: 0.35 * scale, grow: 1.9 * scale, r: 0.55, gr: 0.54, b: 0.53, a: 0.4 });
    else if (kind === 'dust') Object.assign(p, { max: 1.6 + r() * 1.4, s: 0.45 * scale, grow: 2.4 * scale, r: 0.72, gr: 0.5, b: 0.34, a: 0.3 });
    else if (kind === 'mud') Object.assign(p, { max: 0.9, s: 0.06 * scale, grow: 0.05, r: 0.16, gr: 0.1, b: 0.07, a: 1, g: 9.8, drag: 0.2, wind: 0.05 });
    else if (kind === 'splash') Object.assign(p, { max: 0.5 + r() * 0.3, s: 0.22 * scale, grow: 1.7 * scale, r: 0.85, gr: 0.88, b: 0.9, a: 0.34, g: 6, drag: 1, wind: 0.3 });
    else if (kind === 'sheet') Object.assign(p, { max: 0.5 + r() * 0.3, s: 0.13 * scale, grow: 1.9 * scale, r: 0.9, gr: 0.93, b: 0.96, a: 0.5, g: 8, drag: 0.7, wind: 0.2 });
    else if (kind === 'spray') Object.assign(p, { max: 0.9 + r() * 0.8, s: 0.35 * scale, grow: 1.5 * scale, r: 0.8, gr: 0.84, b: 0.88, a: 0.15, g: 1.4, drag: 2.2, wind: 0.8 });
    else if (kind === 'drops') Object.assign(p, { max: 0.55, s: 0.028 * scale, grow: 0.02, r: 1, gr: 1.05, b: 1.1, a: 0.75, g: 9.8, drag: 0.25, wind: 0.1 });
    else if (kind === 'ice') Object.assign(p, { max: 0.7, s: 0.012 * scale + r() * 0.012, grow: 0, r: 1.25, gr: 1.3, b: 1.34, a: 1, g: 9.8, drag: 0.3, wind: 0.05 });
    else if (kind === 'leaf') Object.assign(p, { max: 1.6 + r() * 1.6, s: 0.045 * scale + r() * 0.03, grow: 0, r: 0.16 + r() * 0.1, gr: 0.24 + r() * 0.1, b: 0.07, a: 1, g: 3.2, drag: 2.4, wind: 0.9 });
    else if (kind === 'chip') Object.assign(p, { max: 1.1, s: 0.05 * scale, grow: 0, r: 0.6, gr: 0.5, b: 0.36, a: 1, g: 9.8, drag: 0.3, wind: 0.1 });
    else if (kind === 'spark') Object.assign(p, { max: 0.35 + r() * 0.5, s: 0.035 * scale, grow: 0, r: 1, gr: 0.62, b: 0.22, a: 1, add: 1, g: 9.8, drag: 0.6, wind: 0 });
    else if (kind === 'drip') Object.assign(p, { max: 0.9 + r() * 0.9, s: 0.03 * scale, grow: 0, r: 1, gr: 0.72 + 0.2 * r(), b: 0.4 + 0.3 * r(), a: 1, add: 1, g: 9.8, drag: 0.35, wind: 0.12 });
    else Object.assign(p, { max: 0.3 + r() * 0.5, s: 0.09 * scale, grow: 0, r: 0.35, gr: 0.75, b: 1, a: 1, add: 1, g: 8, drag: 0.4, wind: 0 });
    if (tint) { p.r *= tint.r; p.gr *= tint.g; p.b *= tint.b; }
  }
  burst(kind: Puff, n: number, x: number, y: number, z: number, sp: number, up: number, vx = 0, vz = 0, scale = 1) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28;
      const s = sp * (0.3 + Math.random() * 0.8);
      this.puff(kind, x, y, z, vx + Math.cos(a) * s, up * (0.3 + Math.random()), vz + Math.sin(a) * s, scale);
    }
  }

  /** Where the truck is, so rain stays out of the cab and lands on the roof. */
  truck(inv: THREE.Matrix4, world: THREE.Matrix4, look: THREE.Vector3) {
    const l = hypot(look.x, look.z);
    if (l > 0.2) this.pf.set(look.x / l, 0, look.z / l);
    this.uTruckI.value.copy(inv);
    this.body.copy(world);
  }

  private readonly pv = new THREE.Vector3();
  /** Replaces the splashes that are over with new ones in front of the camera. */
  private land(dt: number, cam: THREE.Vector3, vel: THREE.Vector3, facing: THREE.Vector3) {
    const now = (this.uNow.value = (this.uNow.value + dt) % 1000), rain = this.uRainAmt.value, hail = this.uHailAmt.value, n = this.patEnd.length, wet = rain > 0.03, ice = hail > 0.03;
    if ((this.patter.visible = wet || ice) === false) return;
    if (now < dt * 2) this.patEnd.fill(0);
    const R = Math.random, share = ice ? (wet ? 0.45 : 1) : 0, fill = Math.max(rain, hail), at = this.patAt.array as Float32Array, v = this.patV.array as Float32Array;
    for (let i = 0; i < n * fill; i++) {
      if (this.patEnd[i] > now) continue;
      const q = i * 4, stone = R() < share, life = stone ? 0.62 : 0.17, a = (R() - 0.5) * 2.1, d = 1.2 + 20 * R() ** 1.4, c = Math.cos(a), s = Math.sin(a);
      let x = cam.x + (facing.x * c - facing.z * s) * d, z = cam.z + (facing.z * c + facing.x * s) * d, y: number, up = 0.7, vx = (R() - 0.5) * 1.6, vz = (R() - 0.5) * 1.6;
      if (R() < 0.16) {
        // On the hood and the roof. From the hood it hops away from the glass, or it would go through it.
        const lz = R() < 0.5 ? 1.25 + R() * 1.15 : -2.2 + R() * 2.9, p = this.pv.set((R() - 0.5) * 1.8, lz > 1 ? 0.75 : 1.26, lz).applyMatrix4(this.body), e = this.body.elements, on = lz > 1 ? R() * 1.1 : (R() - 0.5) * 1.2, off = (R() - 0.5) * 1.4;
        x = p.x; y = p.y; z = p.z;
        vx = e[0] * off + e[8] * on; vz = e[2] * off + e[10] * on;
        if (!stone) vx = vz = 0;
        vx += vel.x; vz += vel.z;
      } else {
        y = this.world.land.ground(x, z) + 0.01;
        if (!stone) vx = vz = 0;
        // Grass and soil swallow nearly all of it.
        else if (!this.world.land.roads.nearest(x, z, 4.6)) { up = 0.24; vx *= 0.4; vz *= 0.4; }
      }
      at[q] = x; at[q + 1] = y; at[q + 2] = z; at[q + 3] = now + R() * 0.12;
      v[q] = vx; v[q + 1] = stone ? (0.9 + R() * 2.1) * up : 0; v[q + 2] = vz; v[q + 3] = stone ? 1 : 0;
      this.patEnd[i] = at[q + 3] + life;
    }
    this.patAt.needsUpdate = this.patV.needsUpdate = true;
  }

  /** Strikes now, `dist` metres from the camera in a given bearing. */
  strike(cam: THREE.Vector3, bearing: number, dist: number) {
    const x0 = cam.x + Math.sin(bearing) * dist;
    const z0 = cam.z + Math.cos(bearing) * dist;
    const g = this.world.land.terrain(clamp(x0, -3000, 3000), clamp(z0, -3000, 3000));
    const A = this.boltA.array, B = this.boltB.array, R = Math.random;
    let n = 0;
    // Every leg is split and split again, each time kinked by a share of its length, down to what can be told apart from here.
    const jag = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, w: number, br: number, fine: number) => {
      const l = hypot(bx - ax, by - ay, bz - az), x = (ax + bx) / 2, y = (ay + by) / 2, z = (az + bz) / 2;
      if (l > Math.max(0.7, hypot(x - cam.x, y - cam.y, z - cam.z) * 0.012) * fine) {
        const k = l * 0.21, mx = x + (R() - 0.5) * k, my = y + (R() - 0.5) * k * 0.5, mz = z + (R() - 0.5) * k;
        jag(ax, ay, az, mx, my, mz, w, br, fine);
        jag(mx, my, mz, bx, by, bz, w, br, fine);
      } else if (n < BOLT) {
        const i = n++ * 4;
        A[i] = ax; A[i + 1] = ay; A[i + 2] = az; A[i + 3] = w;
        B[i] = bx; B[i + 1] = by; B[i + 2] = bz; B[i + 3] = br;
      }
    };
    // It comes out of the cloud, so the top of the channel fades in. The branches leave enough pieces for the channel itself to get to the ground.
    const top = g + 760 + Math.max(0, dist - 700) * 0.35, sx = Math.cos(bearing), sz = -Math.sin(bearing);
    const walk = (x: number, y: number, z: number, dx: number, w: number, br: number, depth: number, left: number) => {
      while (y > g && left-- > 0 && n < (depth ? BOLT - 1200 : BOLT)) {
        const x1 = x + (R() - 0.5) * 60 + sx * dx * 44, y1 = y - (depth ? 16 + R() * 46 : 34 + R() * 46), z1 = z + (R() - 0.5) * 60 + sz * dx * 44;
        jag(x, y, z, x1, y1, z1, w, br * Math.min(1, 0.02 + ((top - y) / 330) ** 2), depth ? 1.5 : 1);
        if (depth < 3 && R() < (depth ? 0.24 : 0.42)) walk(x1, y1, z1, (R() < 0.5 ? -1 : 1) * (0.6 + R()), w * 0.55, br * (depth ? 0.55 : 0.34), depth + 1, 2 + Math.floor(R() * (depth ? 4 : 8)));
        x = x1; y = y1; z = z1;
        if (depth) br *= 0.86;
      }
    };
    walk(x0 + (R() - 0.5) * 200, top, z0, 0, 0.11 + dist * 0.0005, 1, 0, 40);
    for (const a of [this.boltA, this.boltB]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; }
    (this.bolt.geometry as THREE.InstancedBufferGeometry).instanceCount = n;
    this.boltT = 0.001;
    this.boltSeq = Math.random();
    // Three to five strokes, about 60 ms apart.
    this.strokes = [0];
    for (let i = 2 + Math.floor(Math.random() * 3); i > 0; i--) this.strokes.push(this.strokes[this.strokes.length - 1] + 0.06 * Math.exp((Math.random() + Math.random() - 1) * 1.1));
    U.uFlashDir.value.set(Math.sin(bearing), 0.35, Math.cos(bearing)).normalize();
    this.onThunder(dist);
  }

  /** How the view moves and turns. The hand on the mouse is never quite even, so it is taken a little slower, and a jump to another camera is no movement at all. */
  private follow(dt: number, cam: THREE.Camera, vel: THREE.Vector3) {
    if (dt < 1e-4) return;
    _go.subVectors(cam.position, this.eye).divideScalar(dt);
    _turn.copy(cam.quaternion).multiply(this.gaze.invert());
    this.eye.copy(cam.position);
    this.gaze.copy(cam.quaternion);
    const s = hypot(_turn.x, hypot(_turn.y, _turn.z)), a = (2 * Math.atan2(s, Math.abs(_turn.w))) / dt, k = s > 1e-7 ? (Math.sign(_turn.w || 1) * a) / s : 0;
    if (_go.distanceTo(vel) > 110 || a > 16) {
      this.uVel.value.copy(vel);
      this.uTurn.value.set(0, 0, 0);
      return;
    }
    const f = 1 - Math.exp(-28 * dt);
    this.uVel.value.lerp(_go, f);
    this.uTurn.value.lerp(_go.set(_turn.x, _turn.y, _turn.z).multiplyScalar(k), f);
  }

  /** `vel` is how fast the truck goes. */
  update(dt: number, view: THREE.Camera, vel: THREE.Vector3, facing: number) {
    const cam = view.position;
    this.follow(dt, view, vel);
    this.uRainAmt.value += (this.rainAmount - this.uRainAmt.value) * Math.min(1, dt * 0.8);
    this.uHailAmt.value += (this.hailAmount - this.uHailAmt.value) * Math.min(1, dt * 1.2);
    this.uHailCm.value = this.hailCm;
    const air = windAt(cam.x, U.uTPos.value.y + 4, cam.z, _air), W = U.uWind.value, G = U.uGust.value, D = this.uDrift.value;
    driftTake(D[0], air.x, air.z, dt, 34);
    driftTake(D[1], air.x, air.z, dt, 45);
    driftTake(D[2], W.x + G.x * 1.5, W.y + G.y * 1.5, dt);
    driftTake(D[3], W.x * 1.2, W.y * 1.2, dt);
    this.uFell.value += 8.39 * this.hailCm ** 0.67 * dt;
    this.blown.update(dt, cam);
    this.arcs.update(dt);
    this.sheets.visible = this.uRainAmt.value > 0.26;
    this.land(dt, cam, vel, this.pf);
    { const k = Math.min(1, 34 / (hypot(air.x, air.z) + 0.01)); this.uBlow.value.set(air.x * k, air.z * k); }
    setCount(this.rain, (U.uPour.value = this.uRainAmt.value));
    this.rainFar.visible = this.rain.visible;
    setCount(this.hail, this.uHailAmt.value);
    this.orbit.visible = U.uTR.value.w > 0.05;
    // Inside the finale's eye there is only clear air.
    this.inflow.visible = this.ribbons.visible = this.scud.visible = this.orbit.visible && U.uEye.value < 0.05;
    if (this.boltEvery > 0) {
      this.nextBolt -= dt;
      if (this.nextBolt < 0) {
        this.nextBolt = this.boltEvery * (0.35 + Math.random() * 1.3);
        // In the rain beside the storm, or out from under its cloud. Of a few such spots, one that is in front of the camera, if there is any.
        const q = _spot;
        for (let i = 0; i < 4; i++) { strikeAt(q); const turn = Math.atan2(q.x - cam.x, q.z - cam.z) - facing; if (Math.cos(turn) > 0.55 && hypot(q.x - cam.x, q.z - cam.z) > 420) break; }
        this.strike(cam, Math.atan2(q.x - cam.x, q.z - cam.z), clamp(hypot(q.x - cam.x, q.z - cam.z), 420, 3400));
      }
    }
    if (this.boltT > 0) {
      this.boltT += dt;
      const t = this.boltT;
      // Return strokes down the same channel, the last one often glowing on.
      let f = 0;
      const last = this.strokes.length - 1;
      for (let i = 0; i <= last; i++) {
        const at = this.strokes[i];
        if (t >= at) f = Math.max(f, Math.exp(-(t - at) * (i === last && this.boltSeq > 0.7 ? 7 : 20)) * (i ? 0.75 : 1));
      }
      // The light of it comes up over two or three pictures. All at once it is a slap in the face, at night most of all.
      U.uFlash.value = damp(U.uFlash.value, f, 38, dt);
      this.bolt.visible = f > 0.12;
      // At night everything is exposed for the dark, and at full strength the channel would drown in its own glow.
      (this.bolt.material as THREE.ShaderMaterial).uniforms.uK.value = f * clamp(0.3 + (U.uLit.value - 0.04) * 4.5, 0.3, 1);
      if (t > 1.2) {
        this.boltT = 0;
        U.uFlash.value = 0;
        this.bolt.visible = false;
      }
    } else if (U.uFlash.value > 0) U.uFlash.value = U.uFlash.value < 0.01 ? 0 : U.uFlash.value * Math.exp(-9 * dt);
    const tw = U.uTPos.value;
    let high = 0;
    for (let i = 0; i < MAXP; i++) {
      const p = this.parts[i];
      if (p.life >= p.max) {
        if (this.pPos.array[i * 4 + 3] !== 0) this.pPos.setW(i, 0);
        continue;
      }
      p.life += dt;
      const k = Math.exp(-p.drag * dt);
      const dx = p.x - tw.x, dz = p.z - tw.z;
      const r = hypot(dx, dz) + 1;
      const sw = (U.uTR.value.w * 1100 * p.wind) / (r + 30);
      p.vx = p.vx * k + ((dz / r) * sw - (dx / r) * sw * 0.7 + (U.uWind.value.x + U.uGust.value.x * 2) * p.wind * 0.5) * dt;
      p.vz = p.vz * k + ((-dx / r) * sw - (dz / r) * sw * 0.7 + (U.uWind.value.y + U.uGust.value.y * 2) * p.wind * 0.5) * dt;
      p.vy = p.vy * k - p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.s += p.grow * dt;
      const f = p.life / p.max;
      this.pPos.setXYZW(i, p.x, p.y, p.z, f >= 1 ? 0 : p.s);
      const a = p.a * (p.add ? 1 - f : Math.min(1, f * 9) * (1 - f) ** 1.3);
      this.pCol.setXYZW(i, p.r, p.gr, p.b, p.add ? 2 + a : a);
      this.pVel.setXYZ(i, p.vx, p.vy, p.vz);
      if (f < 1) high = i + 1;
    }
    this.pGeo.instanceCount = high;
    this.pm.visible = high > 0;
    if (high > 0) {
      this.pPos.clearUpdateRanges();
      this.pPos.addUpdateRange(0, high * 4);
      this.pCol.clearUpdateRanges();
      this.pCol.addUpdateRange(0, high * 4);
      this.pVel.clearUpdateRanges();
      this.pVel.addUpdateRange(0, high * 3);
      this.pPos.needsUpdate = this.pCol.needsUpdate = this.pVel.needsUpdate = true;
    }
  }
}
