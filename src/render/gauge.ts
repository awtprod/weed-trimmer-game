import * as THREE from 'three';
import { U } from '../storm/shared';
import { type Look, TONE, type View } from './pipeline';
import { Pass } from './pass';

/** Lines of sight tried at once. */
export const SPOTS = 64;

const SEEN = /* glsl */ `
precision highp float; out vec4 outColor;
uniform sampler2D uTex; uniform float uExposure; uniform float uSat; uniform vec3 uTint;
${TONE}
vec3 lab(vec3 c){
  c = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
  vec3 q = mat3(0.4124, 0.2126, 0.0193, 0.3576, 0.7152, 0.1192, 0.1805, 0.0722, 0.9505) * c / vec3(0.9505, 1.0, 1.089);
  q = mix(7.787 * q + 0.13793, pow(max(q, 0.0), vec3(0.33333)), step(0.008856, q));
  return vec3(116.0 * q.y - 16.0, 500.0 * (q.x - q.y), 200.0 * (q.y - q.z));
}
vec3 at(int y){
  int x = int(gl_FragCoord.x) * 2; vec3 c = vec3(0.0);
  for (int i = 0; i < 4; i++) c += texelFetch(uTex, ivec2(x + (i & 1), y + (i >> 1)), 0).rgb * 0.25;
  c *= uExposure; c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uSat) * uTint;
  return lab(agx(c * 2.6));
}
void main(){ outColor = vec4(vec3(min(length(at(0) - at(2)) / 51.0, 1.0)), 1.0); }`;

/** Two by two pixels for each line of sight, in one of two rows, with the same places in the picture for both. */
const quads = (row: number, uv: THREE.BufferAttribute) => {
  const at = new Float32Array(SPOTS * 12), ix: number[] = [];
  for (let i = 0; i < SPOTS; i++) {
    const x0 = i / SPOTS * 2 - 1, x1 = (i + 1) / SPOTS * 2 - 1, y0 = row - 1, y1 = row;
    at.set([x0, y0, 0, x1, y0, 0, x0, y1, 0, x1, y1, 0], i * 12);
    ix.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 2, i * 4 + 1, i * 4 + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(at, 3));
  g.setAttribute('uv', uv);
  g.setIndex(ix);
  return g;
};

/**
 * How well the tornado stands out from what is behind it. A few dozen lines of sight are drawn by the storm's own rules, once as things are and once without it, and the two are
 * compared as colours on the screen (CIELAB). Below 5 or so nobody makes it out, from 10 up everybody does. It costs about as much as a thumbnail of the sky.
 */
export class Gauge {
  private uv = new THREE.BufferAttribute(new Float32Array(SPOTS * 8), 2);
  private rows = [0, 1].map((k) => new THREE.Mesh(quads(k, this.uv)));
  private scene = new THREE.Scene();
  private cam = new THREE.Camera();
  private hdr = new THREE.WebGLRenderTarget(SPOTS * 2, 4, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  private out = new THREE.WebGLRenderTarget(SPOTS, 1, { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  private open = new THREE.DataTexture(new Float32Array([1]), 1, 1, THREE.RedFormat, THREE.FloatType);
  private seen = new Pass(SEEN, { uTex: { value: this.hdr.texture }, uExposure: { value: 1 }, uSat: { value: 1 }, uTint: { value: new THREE.Vector3(1, 1, 1) } });
  private data = new Uint8Array(SPOTS * 4);
  private busy = false;
  private missed = 0;
  /** This machine does not hand pixels back. */
  get dead() { return this.missed > 3; }

  constructor(private r: THREE.WebGLRenderer) {
    this.uv.setUsage(THREE.DynamicDrawUsage);
    this.open.needsUpdate = true;
    this.scene.matrixWorldAutoUpdate = false;
    for (const m of this.rows) {
      m.frustumCulled = m.matrixAutoUpdate = m.matrixWorldAutoUpdate = false;
      this.scene.add(m);
    }
  }

  /** Right after `view` was drawn. `at` holds up to `SPOTS` places in it, two numbers each, 0..1. The answer comes a few frames later, or at once if there is no hurry. */
  take(view: View, look: Look, at: ArrayLike<number>, done: (dE: Float32Array) => void, now = false) {
    const n = Math.min(SPOTS, at.length >> 1), air = view.air, r = this.r;
    if (this.busy || this.dead || !n || !air) return;
    const u = air.u, px = u.uPx.value as THREE.Vector2, a = this.uv.array;
    for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) {
      a[i * 8 + k * 2] = at[i * 2] + px.x * (k & 1 ? 1 : -1);
      a[i * 8 + k * 2 + 1] = at[i * 2 + 1] + px.y * (k >> 1 ? 1 : -1);
    }
    this.uv.needsUpdate = true;
    const depth = u.uDepth.value, shift = u.uShift.value, one = U.uTR.value.w, two = U.uTwin.value.w, target = r.getRenderTarget();
    u.uDepth.value = this.open;
    u.uShift.value = NONE;
    for (const [i, m] of this.rows.entries()) {
      m.material = air.mat;
      m.geometry.setDrawRange(0, n * 6);
      this.rows[1 - i].visible = !(m.visible = true);
      if (i) U.uTR.value.w = U.uTwin.value.w = 0;
      r.setRenderTarget(this.hdr);
      r.render(this.scene, this.cam);
    }
    U.uTR.value.w = one;
    U.uTwin.value.w = two;
    u.uDepth.value = depth;
    u.uShift.value = shift;
    const s = this.seen.u;
    s.uExposure.value = look.exposure;
    s.uSat.value = look.saturation;
    s.uTint.value.set(...look.tint);
    this.seen.draw(r, this.out);
    r.setRenderTarget(target);
    this.data[3] = 0;
    const tell = () => {
      // The last channel is always full. If it is not, nothing came back.
      if (this.data[3] !== 255) return void this.missed++;
      this.missed = 0;
      done(Float32Array.from({ length: n }, (_, i) => this.data[i * 4] / 5));
    };
    if (now) {
      r.readRenderTargetPixels(this.out, 0, 0, SPOTS, 1, this.data);
      return tell();
    }
    this.busy = true;
    r.readRenderTargetPixelsAsync(this.out, 0, 0, SPOTS, 1, this.data).then(tell).catch(() => this.missed++).finally(() => (this.busy = false));
  }
}
const NONE = new THREE.Vector2();
