import * as THREE from 'three';
import { clamp, Rng } from '../core/math';
import { FX } from '../render/pipeline';
import type { World } from '../world/world';
import { GLSL_STORM, U } from './shared';

const DEPTH = /* glsl */ `
uniform sampler2D uDepthTex; uniform vec2 uRes;
float sceneZ(){ float d = texture2D(uDepthTex, gl_FragCoord.xy / uRes).r; return projZ(d); }
`;
const PROJ = /* glsl */ `uniform mat4 projectionMatrix; float projZ(float d){ return -projectionMatrix[3][2] / (d * 2.0 - 1.0 + projectionMatrix[2][2]); }`;

const stormU = () => ({ uTime: U.uTime, uTPos: U.uTPos, uTTop: U.uTTop, uTR: U.uTR, uTShape: U.uTShape, uTRot: U.uTRot, uWind: U.uWind });
const litU = () => ({ uHorizon: U.uHorizon, uCloudLight: U.uCloudLight, uFlash: U.uFlash, uDust: U.uDust });

function quads(n: number, seed: number) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const r = new Rng(seed);
  const a = new Float32Array(n * 4);
  for (let i = 0; i < a.length; i++) a[i] = r.next();
  g.setAttribute('aRnd', new THREE.InstancedBufferAttribute(a, 4));
  g.instanceCount = n;
  return g;
}

export type Puff = 'smoke' | 'dust' | 'mud' | 'spark' | 'splash' | 'chip' | 'blue';
const MAXP = 700;

/** Rain, hail, blown straw, orbiting debris, soft particles and lightning. Drawn after the volumetrics. */
export class Weather {
  readonly scene = new THREE.Scene();
  private rain: THREE.Mesh;
  private hail: THREE.Mesh;
  private straw: THREE.Mesh;
  private orbit: THREE.Mesh;
  private uRainAmt = { value: 0 };
  private uHailAmt = { value: 0 };
  private uVel = { value: new THREE.Vector3() };
  private pGeo: THREE.InstancedBufferGeometry;
  private pPos = new THREE.InstancedBufferAttribute(new Float32Array(MAXP * 4), 4);
  private pCol = new THREE.InstancedBufferAttribute(new Float32Array(MAXP * 4), 4);
  private pVel = new THREE.InstancedBufferAttribute(new Float32Array(MAXP * 3), 3);
  private parts = Array.from({ length: MAXP }, () => ({ life: 0, max: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 1, grow: 0, g: 0, r: 1, gr: 1, b: 1, a: 1, add: 0, drag: 0, wind: 0 }));
  private pi = 0;
  private bolt: THREE.Mesh;
  private boltT = 0;
  private boltSeq = 0;
  private nextBolt = 5;
  /** Mean seconds between strikes; 0 for none. */
  boltEvery = 0;
  onThunder: (dist: number) => void = () => {};
  rainAmount = 0;
  hailAmount = 0;

  constructor(private world: World, density: number) {
    const common = `${GLSL_STORM}\nattribute vec4 aRnd;\n`;
    const fragHead = `precision highp float;\n${PROJ}\n${DEPTH}\nuniform vec3 uHorizon; uniform vec3 uCloudLight; uniform float uFlash; uniform vec3 uDust; varying float vZ; varying vec2 vQ; varying float vA;\n`;
    const mk = (geo: THREE.BufferGeometry, vs: string, fs: string, extra: Record<string, THREE.IUniform>) => {
      const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
        uniforms: { ...stormU(), ...litU(), ...FX, ...extra }, vertexShader: common + vs, fragmentShader: fragHead + fs, transparent: true, depthTest: false, depthWrite: false,
      }));
      m.frustumCulled = false;
      this.scene.add(m);
      return m;
    };
    this.rain = mk(quads(Math.round(7000 * density), 1), `
uniform float uRainAmt; uniform vec3 uVel; varying float vZ; varying vec2 vQ; varying float vA;
void main(){
  vec3 S = vec3(34.0, 22.0, 34.0); float sp = 15.0 + aRnd.w * 5.0;
  vec2 w = stormWind(cameraPosition.xz); w *= min(1.0, 34.0 / (length(w) + 0.01));
  vec3 fall = vec3(w.x, -sp, w.y);
  vec3 p = aRnd.xyz * S + fall * uTime;
  p = cameraPosition + mod(p - cameraPosition + S * 0.5, S) - S * 0.5;
  vec3 rel = fall - uVel; vec3 dir = normalize(rel);
  vec3 toC = normalize(cameraPosition - p); vec3 side = normalize(cross(dir, toC));
  float len = 0.013 * length(rel);
  vec3 q = p + side * position.x * 0.0042 * clamp(length(p - cameraPosition) / 6.0, 0.3, 1.0) + dir * position.y * len * 0.5;
  vec4 mv = viewMatrix * vec4(q, 1.0); vZ = mv.z; vQ = position.xy;
  vA = step(aRnd.w * 0.999, uRainAmt) * smoothstep(17.0, 9.0, length(p - cameraPosition)) * smoothstep(0.6, 2.0, -mv.z);
  gl_Position = projectionMatrix * mv;
}`, `void main(){ if (vA < 0.01 || vZ < sceneZ()) discard; float a = (1.0 - abs(vQ.x)) * (1.0 - vQ.y * vQ.y); gl_FragColor = vec4(uCloudLight * 1.2 + uHorizon * 0.5 + uFlash * 0.4, a * vA * 0.24); }`, { uRainAmt: this.uRainAmt, uVel: this.uVel });

    this.hail = mk(quads(Math.round(1100 * density), 2), `
uniform float uHailAmt; varying float vZ; varying vec2 vQ; varying float vA;
void main(){
  vec3 S = vec3(46.0, 26.0, 46.0); vec3 fall = vec3(uWind.x * 1.2, -24.0 - aRnd.w * 6.0, uWind.y * 1.2);
  vec3 p = cameraPosition + mod(aRnd.xyz * S + fall * uTime - cameraPosition + S * 0.5, S) - S * 0.5;
  vec4 mv = viewMatrix * vec4(p, 1.0); float r = 0.035 + aRnd.w * 0.05;
  vec4 mv2 = viewMatrix * vec4(p + fall * 0.012, 1.0);
  mv.xy += position.xy * r; mv.xy += (mv2.xy - mv.xy) * (position.y * 0.5 + 0.5) * 0.35; vZ = mv.z; vQ = position.xy;
  vA = step(aRnd.w * 0.999, uHailAmt) * smoothstep(23.0, 16.0, length(p - cameraPosition));
  gl_Position = projectionMatrix * mv;
}`, `void main(){ float r = length(vQ); if (vA < 0.01 || r > 1.0 || vZ < sceneZ()) discard; float n = sqrt(1.0 - r * r); gl_FragColor = vec4((uCloudLight * 1.6 + uHorizon * 0.7) * (0.45 + 0.75 * n * (0.6 + 0.4 * vQ.y)) + uFlash * 0.3, vA * 0.95); }`, { uHailAmt: this.uHailAmt });

    // Straw and leaves racing along the ground toward the inflow.
    this.straw = mk(quads(Math.round(1300 * density), 3), `
uniform vec3 uVel; varying float vZ; varying vec2 vQ; varying float vA;
void main(){
  vec3 S = vec3(60.0, 7.0, 60.0);
  vec2 w = stormWind(cameraPosition.xz); float sp = length(w); w *= min(1.0, 45.0 / (sp + 0.01));
  vec3 drift = vec3(w.x, 0.0, w.y) * (0.55 + 0.6 * aRnd.w);
  vec3 p = aRnd.xyz * S + drift * uTime; p.y += sin(uTime * (3.0 + aRnd.w * 5.0) + aRnd.x * 40.0) * 0.6;
  p = cameraPosition + mod(p - cameraPosition + S * 0.5, S) - S * 0.5;
  float a = uTime * (8.0 + aRnd.y * 14.0) + aRnd.z * 50.0;
  vec3 ax = normalize(vec3(cos(a), sin(a * 0.7), sin(a))); vec3 ay = normalize(cross(ax, vec3(0.3, 1.0, 0.2)));
  float leaf = step(0.7, aRnd.x);
  vec3 q = p + ax * position.x * mix(0.09, 0.05, leaf) + ay * position.y * mix(0.007, 0.035, leaf);
  vec4 mv = viewMatrix * vec4(q, 1.0); vZ = mv.z; vQ = position.xy;
  vA = smoothstep(9.0, 30.0, sp) * smoothstep(30.0, 20.0, length(p - cameraPosition)) * smoothstep(0.5, 1.5, -mv.z) * step(aRnd.w, smoothstep(6.0, 40.0, sp)) * (0.55 + leaf);
  gl_Position = projectionMatrix * mv;
}`, `void main(){ if (vA < 0.02 || vZ < sceneZ()) discard; vec3 c = vA > 0.9 ? vec3(0.13, 0.15, 0.05) : vec3(0.42, 0.33, 0.16); gl_FragColor = vec4(c * (0.06 + uCloudLight * 2.4), min(vA, 1.0) * 0.9); }`, { uVel: this.uVel });

    // Boards and sheet metal circling the core, entirely on the GPU.
    this.orbit = mk(quads(Math.round(1500 * density), 4), `
varying vec4 vS; varying float vZ; varying vec2 vQ; varying float vA;
void main(){
  float life = fract(aRnd.x + uTime * (0.035 + 0.05 * aRnd.w));
  float h = life * (uTShape.w * 1.6 + 190.0 * aRnd.y);
  float R = funnelRadius(h) * (1.05 + aRnd.z * 0.6) + uTShape.z * 0.75 * aRnd.w * (1.0 - life);
  float ang = aRnd.y * 6.283 + uTime * (62.0 / (R + 16.0)) + aRnd.z * 30.0;
  vec2 c = funnelCenter(h);
  vec3 p = vec3(c.x + cos(ang) * R, uTPos.y + h + 1.0, c.y + sin(ang) * R);
  float a = uTime * (5.0 + aRnd.w * 9.0) + aRnd.x * 60.0;
  vec3 ax = normalize(vec3(cos(a), sin(a * 0.8), sin(a * 0.6))); vec3 ay = normalize(cross(ax, vec3(0.2, 0.9, 0.4)));
  float s = mix(0.35, 2.6, aRnd.w * aRnd.w * aRnd.w) ;
  float d = length(p - cameraPosition); s = max(s, d * 0.0009);
  vec3 q = p + ax * position.x * s + ay * position.y * s * (0.25 + aRnd.z * 0.6);
  vec4 mv = viewMatrix * vec4(q, 1.0); vZ = mv.z; vQ = vec2(aRnd.z, abs(ax.y)); vS = vec4(position.xy, aRnd.xw);
  vA = uTR.w * smoothstep(0.0, 0.06, life) * smoothstep(1.0, 0.75, life) * smoothstep(1500.0, 700.0, d);
  gl_Position = projectionMatrix * mv;
}`, `varying vec4 vS; void main(){ if (vA < 0.05 || vZ < sceneZ()) discard; vec2 e = vS.xy; float k = vS.z * 40.0; if (abs(e.x) > 0.8 + 0.2 * sin(e.y * 5.0 + k) || abs(e.y) > 0.72 + 0.28 * sin(e.x * 4.0 + k * 1.7) || e.x + e.y * sin(k) > 1.05 + 0.4 * sin(k * 3.1)) discard; vec3 c = mix(vec3(0.035, 0.03, 0.026), uDust * 0.55, vQ.x); c *= 0.25 + min(uCloudLight * 2.6, vec3(0.9)); c += uCloudLight * 0.35 * vQ.y * step(0.7, vQ.x); gl_FragColor = vec4(c + uFlash * 0.06, vA); }`, {});

    this.pGeo = quads(MAXP, 5);
    this.pGeo.setAttribute('aP', this.pPos);
    this.pGeo.setAttribute('aC', this.pCol);
    this.pGeo.setAttribute('aV', this.pVel);
    const pm = mk(this.pGeo, `
attribute vec4 aP; attribute vec4 aC; attribute vec3 aV; varying float vZ; varying vec2 vQ; varying float vA; varying vec4 vC; varying float vR; varying float vAdd;
void main(){
  vec4 mv = viewMatrix * vec4(aP.xyz, 1.0); float a = aRnd.x * 6.28 + uTime * (aRnd.y - 0.5) * 1.5; vAdd = step(1.5, aC.a);
  vec2 q = position.xy;
  if (vAdd > 0.5){ vec2 d = normalize((viewMatrix * vec4(aV, 0.0)).xy + 1e-4); q = d * position.y * (1.0 + length(aV) * 0.12) + vec2(-d.y, d.x) * position.x * 0.35; }
  else q = mat2(cos(a), -sin(a), sin(a), cos(a)) * q;
  mv.xy += q * aP.w; vZ = mv.z; vQ = position.xy; vC = aC; vA = 1.0; vR = aRnd.z; gl_Position = projectionMatrix * mv;
}`, `varying vec4 vC; varying float vR; varying float vAdd;
float h(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.0), f.x), f.y); }
void main(){
  float r = length(vQ); if (r > 1.0) discard; float z = sceneZ(); if (vZ < z) discard;
  if (vAdd > 0.5){ gl_FragColor = vec4(vC.rgb * (1.0 - r) * 6.0, (1.0 - r) * (vC.a - 2.0)); return; }
  float n = vn(vQ * 2.2 + vR * 37.0) * 0.65 + vn(vQ * 5.3 + vR * 17.0) * 0.35;
  float a = smoothstep(1.0, 0.25, r + (n - 0.5) * 0.9) * vC.a * clamp((vZ - z) * 0.9, 0.0, 1.0) * smoothstep(0.4, 1.8, -vZ);
  vec3 l = vC.rgb * (uCloudLight * 0.85 + uHorizon * 0.34) * (0.45 + 0.75 * n + 0.3 * vQ.y) + uFlash * 0.12 * vC.rgb; gl_FragColor = vec4(l, a); }`, {});
    pm.renderOrder = 2;

    this.bolt = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      uniforms: { ...FX, uK: { value: 0 } }, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      vertexShader: 'attribute float aB; varying float vB; varying float vZ; void main(){ vec4 mv = viewMatrix * vec4(position, 1.0); vZ = mv.z; vB = aB; gl_Position = projectionMatrix * mv; }',
      fragmentShader: `precision highp float; ${PROJ} ${DEPTH} uniform float uK; varying float vB; varying float vZ; void main(){ if (vZ < sceneZ()) discard; gl_FragColor = vec4(vec3(0.75, 0.82, 1.0) * 9.0 * vB, uK); }`,
    }));
    this.bolt.frustumCulled = false;
    this.bolt.visible = false;
    this.scene.add(this.bolt);
  }

  puff(kind: Puff, x: number, y: number, z: number, vx = 0, vy = 0, vz = 0, scale = 1) {
    const p = this.parts[this.pi];
    this.pi = (this.pi + 1) % MAXP;
    const r = Math.random;
    Object.assign(p, { x, y, z, vx: vx + (r() - 0.5) * 1.5, vy: vy + r() * 0.8, vz: vz + (r() - 0.5) * 1.5, life: 0, add: 0, g: 0, drag: 1.2, wind: 0.6 });
    if (kind === 'smoke') Object.assign(p, { max: 1.4 + r(), s: 0.35 * scale, grow: 1.9 * scale, r: 0.55, gr: 0.54, b: 0.53, a: 0.4 });
    else if (kind === 'dust') Object.assign(p, { max: 1.6 + r() * 1.4, s: 0.45 * scale, grow: 2.4 * scale, r: 0.72, gr: 0.5, b: 0.34, a: 0.3 });
    else if (kind === 'mud') Object.assign(p, { max: 0.9, s: 0.06 * scale, grow: 0.05, r: 0.16, gr: 0.1, b: 0.07, a: 1, g: 9.8, drag: 0.2, wind: 0.05 });
    else if (kind === 'splash') Object.assign(p, { max: 0.5 + r() * 0.3, s: 0.22 * scale, grow: 1.7 * scale, r: 0.85, gr: 0.88, b: 0.9, a: 0.34, g: 6, drag: 1, wind: 0.3 });
    else if (kind === 'chip') Object.assign(p, { max: 1.1, s: 0.05 * scale, grow: 0, r: 0.6, gr: 0.5, b: 0.36, a: 1, g: 9.8, drag: 0.3, wind: 0.1 });
    else if (kind === 'spark') Object.assign(p, { max: 0.35 + r() * 0.5, s: 0.035 * scale, grow: 0, r: 1, gr: 0.62, b: 0.22, a: 1, add: 1, g: 9.8, drag: 0.6, wind: 0 });
    else Object.assign(p, { max: 0.3 + r() * 0.5, s: 0.09 * scale, grow: 0, r: 0.35, gr: 0.75, b: 1, a: 1, add: 1, g: 8, drag: 0.4, wind: 0 });
  }
  burst(kind: Puff, n: number, x: number, y: number, z: number, sp: number, up: number, vx = 0, vz = 0, scale = 1) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28;
      const s = sp * (0.3 + Math.random() * 0.8);
      this.puff(kind, x, y, z, vx + Math.cos(a) * s, up * (0.3 + Math.random()), vz + Math.sin(a) * s, scale);
    }
  }

  /** Strikes now, `dist` metres from the camera in a given bearing. */
  strike(cam: THREE.Vector3, bearing: number, dist: number) {
    const x0 = cam.x + Math.sin(bearing) * dist;
    const z0 = cam.z + Math.cos(bearing) * dist;
    const g = this.world.land.terrain(clamp(x0, -3000, 3000), clamp(z0, -3000, 3000));
    const pos: number[] = [], b: number[] = [], idx: number[] = [];
    const sx = Math.cos(bearing);
    const sz = -Math.sin(bearing);
    const seg = (p: number[], q: number[], w0: number, w1: number, br: number) => {
      const n = pos.length / 3;
      pos.push(p[0] - sx * w0, p[1], p[2] - sz * w0, p[0] + sx * w0, p[1], p[2] + sz * w0, q[0] - sx * w1, q[1], q[2] - sz * w1, q[0] + sx * w1, q[1], q[2] + sz * w1);
      b.push(br, br, br, br);
      idx.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
    };
    const walk = (x: number, y: number, z: number, dx: number, w: number, br: number, depth: number) => {
      const step = 34;
      while (y > g && pos.length < 9000) {
        const nx = x + (Math.random() - 0.5) * 40 + dx * 16;
        const nz = z + (Math.random() - 0.5) * 40;
        const ny = y - step * (0.5 + Math.random());
        seg([x, y, z], [nx, ny, nz], w, w * 0.97, br);
        if (depth < 3 && Math.random() < 0.17) walk(nx, ny, nz, (Math.random() < 0.5 ? -1 : 1) * (1 + Math.random()), w * 0.45, br * 0.4, depth + 1);
        [x, y, z] = [nx, ny, nz];
        if (depth && Math.random() < 0.11) return;
      }
    };
    walk(x0 + (Math.random() - 0.5) * 200, g + 720, z0, 0, Math.max(0.9, dist * 0.0016), 1, 0);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aB', new THREE.Float32BufferAttribute(b, 1));
    geo.setIndex(idx);
    this.bolt.geometry.dispose();
    this.bolt.geometry = geo;
    this.boltT = 0.001;
    this.boltSeq = Math.random();
    U.uFlashDir.value.set(Math.sin(bearing), 0.35, Math.cos(bearing)).normalize();
    this.onThunder(dist);
  }

  update(dt: number, cam: THREE.Vector3, vel: THREE.Vector3, facing: number) {
    this.uRainAmt.value += (this.rainAmount - this.uRainAmt.value) * Math.min(1, dt * 0.8);
    this.uHailAmt.value += (this.hailAmount - this.uHailAmt.value) * Math.min(1, dt * 1.2);
    this.rain.visible = this.uRainAmt.value > 0.01;
    this.hail.visible = this.uHailAmt.value > 0.01;
    this.orbit.visible = U.uTR.value.w > 0.05;
    this.straw.visible = true;
    this.uVel.value.copy(vel);
    if (this.boltEvery > 0) {
      this.nextBolt -= dt;
      if (this.nextBolt < 0) {
        this.nextBolt = this.boltEvery * (0.35 + Math.random() * 1.3);
        this.strike(cam, facing + (Math.random() - 0.5) * 1.8, 500 + Math.random() * 2200);
      }
    }
    if (this.boltT > 0) {
      this.boltT += dt;
      const t = this.boltT;
      // A few return strokes, then a fade.
      const f = Math.max(Math.exp(-t * 16), t > 0.09 ? Math.exp(-(t - 0.09) * 13) * 0.8 : 0, t > 0.2 && this.boltSeq > 0.4 ? Math.exp(-(t - 0.2) * 7) : 0);
      U.uFlash.value = f;
      this.bolt.visible = f > 0.12;
      (this.bolt.material as THREE.ShaderMaterial).uniforms.uK.value = f;
      if (t > 1.2) {
        this.boltT = 0;
        U.uFlash.value = 0;
        this.bolt.visible = false;
      }
    }
    const tw = U.uTPos.value;
    for (let i = 0; i < MAXP; i++) {
      const p = this.parts[i];
      if (p.life >= p.max) {
        if (this.pPos.array[i * 4 + 3] !== 0) this.pPos.setW(i, 0);
        continue;
      }
      p.life += dt;
      const k = Math.exp(-p.drag * dt);
      const dx = p.x - tw.x, dz = p.z - tw.z;
      const r = Math.hypot(dx, dz) + 1;
      const sw = (U.uTR.value.w * 1100 * p.wind) / (r + 30);
      p.vx = p.vx * k + ((-dz / r) * sw - (dx / r) * sw * 0.7 + U.uWind.value.x * p.wind * 0.5) * dt;
      p.vz = p.vz * k + ((dx / r) * sw - (dz / r) * sw * 0.7 + U.uWind.value.y * p.wind * 0.5) * dt;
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
    }
    this.pPos.needsUpdate = this.pCol.needsUpdate = this.pVel.needsUpdate = true;
  }
}
