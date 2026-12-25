import * as THREE from 'three';
import { clamp, hypot } from '../core/math';
import { FX } from '../render/pipeline';
import { U } from '../storm/shared';
import type { Hero } from './hero';

/** Foot and head of the glass in the truck's own space, and its height along the slope. */
const Y0 = 0.712, Z0 = 1.17, RISE = 0.467, RUN = 0.387, TALL = hypot(RISE, RUN), HALF = 0.98;
/** The same for whoever wants to know what can be seen through it. */
export const GLASS = { y: Y0, z: Z0, rise: RISE, run: RUN, half: HALF };
const MAX = 24;
/** Where the wipers turn, how long they are, and how far they swing. */
const PIV = [0.55, -0.38], ARM = 0.57, REST = 0.07, SWING = 1.95;

/**
 * What is on the windshield: cracks, rain, and the wipers that clear it. It lies on the truck's own glass and bends with it, so the frame,
 * the dashboard and the crew cover it like anything else, and it is right from every camera.
 */
export class Windshield {
  readonly mesh: THREE.Mesh;
  private list: { x: number; y: number; r: number; R: number }[] = [];
  private readonly at = Array.from({ length: MAX }, () => new THREE.Vector4());
  private readonly uN = { value: 0 };
  private readonly uWet = { value: 0 };
  /** x where the wipers are in their stroke, 0..1, y seconds a stroke takes. */
  private readonly uWipe = { value: new THREE.Vector2(0, 1.6) };
  private readonly uDry = { value: 0 };

  constructor(private hero: Hero, scene: THREE.Scene) {
    let pane!: THREE.Mesh;
    hero.body.traverse((o) => { if ((o as THREE.Mesh).material === hero.glass) pane = o as THREE.Mesh; });
    const src = pane.geometry, p = src.getAttribute('position'), n = src.getAttribute('normal'), ix = src.index!.array, keep: number[] = [];
    const on = (i: number) => p.getZ(i) > 0.77 && p.getZ(i) < 1.2 && p.getY(i) > 0.7 && Math.abs(p.getX(i)) < 1 && n.getZ(i) > 0.5;
    for (let i = 0; i < ix.length; i += 3) if (on(ix[i]) && on(ix[i + 1]) && on(ix[i + 2])) keep.push(ix[i], ix[i + 1], ix[i + 2]);
    const g = new THREE.BufferGeometry(), flat = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) {
      flat[i * 2] = p.getX(i);
      flat[i * 2 + 1] = ((p.getY(i) - Y0) * RISE + (Z0 - p.getZ(i)) * RUN) / TALL;
    }
    // The same corners the crash damage moves, so the cracks follow the bent glass.
    g.setAttribute('position', p);
    g.setAttribute('aFlat', new THREE.BufferAttribute(flat, 2));
    g.setIndex(keep);
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { ...FX, uTime: U.uTime, uHorizon: U.uHorizon, uCloudLight: U.uCloudLight, uFlash: U.uFlash, uAt: { value: this.at }, uN: this.uN, uWetGlass: this.uWet, uWipe: this.uWipe, uDry: this.uDry },
      vertexShader: `attribute vec2 aFlat; varying vec2 vP; varying float vZ; varying vec4 vAx;
void main(){ vP = aFlat; vec4 mv = modelViewMatrix * vec4(position, 1.0); vZ = mv.z;
  vAx = vec4(normalize((modelViewMatrix * vec4(1.0, 0.0, 0.0, 0.0)).xy + 1e-5), normalize((modelViewMatrix * vec4(0.0, ${(RISE / TALL).toFixed(4)}, ${(-RUN / TALL).toFixed(4)}, 0.0)).xy + 1e-5));
  gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `precision highp float;
uniform mat4 projectionMatrix; uniform sampler2D uDepthTex; uniform sampler2D uBack; uniform vec2 uRes; uniform float uFlat;
uniform vec4 uAt[${MAX}]; uniform int uN; uniform float uWetGlass; uniform vec2 uWipe; uniform float uDry; uniform float uTime; uniform vec3 uHorizon; uniform vec3 uCloudLight; uniform float uFlash;
varying vec2 vP; varying float vZ; varying vec4 vAx;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 h2(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
// A line as wide as it is, or a pixel each way and that much fainter. Its shape adds up to the same wherever it falls between the pixels, so it does not crawl as the truck shakes.
float line(float d, float w, float px){ float r = max(w, px); return max(0.0, 1.0 - abs(d) / r) * min(1.0, 1.5 * w / r + 0.12); }
// x light caught by the break, y dark edge beside it, z crushed glass.
vec3 crack(vec2 p, vec4 c, float px){
  vec2 d = p - c.xy; float r = length(d), R = c.z; if (r > R) return vec3(0.0);
  float sd = c.w, n = floor(6.0 + 5.0 * h(vec2(sd, 1.0)) + min(R, 0.8) * 9.0), w = 0.0013;
  float a = atan(d.y, d.x) / 6.28318 + 0.5; a += (sin(r * 31.0 + sd) * 0.55 + sin(r * 83.0 + sd * 3.0) * 0.25 + sin(r * 211.0 + sd * 7.0) * 0.12) * 0.011 / (0.35 + r * 3.0);
  float s = fract(a) * n, id = floor(s), j = 0.25 + 0.5 * h(vec2(id, sd)), da = (s - id - j) / n * 6.28318 * r;
  float len = R * (0.28 + 0.72 * h(vec2(id, sd + 3.0))), g = 0.35 + 0.65 * h(vec2(id + floor(r * 26.0 + 3.0 * h(vec2(id, sd))), sd + 5.0));
  float on = smoothstep(len, len * 0.9, r), k = line(da, w, px) * on * g, dk = line(da - 1.2 * max(w, px), w, px) * on;
  // Farther out the long ones fork.
  float s2 = fract(a + 0.013 * (r / max(R, 0.01))) * n * 2.0, i2 = floor(s2), d2 = (s2 - i2 - 0.25 - 0.5 * h(vec2(i2, sd + 9.0))) / n * 3.14159 * r;
  float o2 = smoothstep(R * 0.22, R * 0.27, r) * step(r, R * (0.3 + 0.5 * h(vec2(i2, sd + 11.0)))) * step(0.45, h(vec2(i2, sd + 13.0)));
  k = max(k, line(d2, w * 0.8, px) * o2 * 0.7);
  // Rings run straight from one ray to the next, so they are a web and not circles.
  float s3 = s - j, side = floor(s3), f3 = fract(s3) - 0.5, rr = r * (1.0 - 1.6 * f3 * f3 / n), q = pow(rr / (R * 0.55), 0.62) * 5.0 + 0.35 * h(vec2(side, sd)), ri = floor(q + 0.5);
  float grow = 0.62 * 5.0 * pow(max(rr, 1e-4) / (R * 0.55), -0.38) / (R * 0.55);
  k = max(k, line((q - ri) / grow, w, px) * step(ri, 5.0) * step(0.5, ri) * step(0.3 + 0.09 * ri, h(vec2(side * 3.0 + ri, sd + 17.0))) * (0.3 + 0.7 * h(vec2(side, ri + sd))));
  float core = 0.004 + 0.018 * min(R, 1.0), pw = smoothstep(core + px * 0.5, core * 0.35, r * mix(1.0, 0.75 + 0.5 * h(floor(p * 900.0) + sd), clamp(1.5 - px * 900.0, 0.0, 1.0)));
  return vec3(k, dk * 0.5, pw);
}
// How long since a blade last passed, in strokes; -1 beyond its reach. z is the distance to the blade.
vec3 wipe(vec2 p, float x){
  vec2 d = p - vec2(x, -0.012); float r = length(d), a = atan(d.y, -d.x), k = (a - ${REST}) / ${SWING};
  float now = ${REST} + ${SWING} * (0.5 - 0.5 * cos(uWipe.x * 6.28318)); vec2 u = vec2(-cos(now), sin(now)); vec2 q = vec2(dot(d, u), dot(d, vec2(-u.y, u.x)));
  float bl = q.x > 0.1 && q.x < ${ARM} ? abs(q.y) : 1.0, arm = q.x > 0.0 && q.x < 0.4 ? abs(q.y - 0.006 * (1.0 - q.x / 0.4)) : 1.0;
  if (r > ${ARM} || r < 0.1 || k < 0.0 || k > 1.0) return vec3(-1.0, bl, arm);
  float t = acos(1.0 - 2.0 * k) / 6.28318; return vec3(min(fract(uWipe.x - t), fract(uWipe.x + t)), bl, arm);
}
// Water: xy which way it bends the view, z how much of it there is, w how big a pixel is beside the drop. A drop smaller than a dot of the picture is as faint as it is small, or the glass would sparkle.
vec4 water(vec2 p, float age, float px){
  vec4 o = vec4(0.0); float fill = clamp(age, 0.0, 1.0);
  for (int l = 0; l < 4; l++){
    float s = l == 0 ? 215.0 : l == 1 ? 128.0 : l == 2 ? 78.0 : 44.0; if (px * s > 1.6) continue;
    // Every size lies on a grid of its own, turned and bent a different way, or the drops would stand in rows.
    float t = 0.55 + float(l) * 1.1; mat2 turn = mat2(cos(t), sin(t), -sin(t), cos(t)); vec2 g = turn * p * s + float(l) * 7.3; g += 0.55 * sin(g.yx * 0.71 + float(l)) + 0.16 * sin(g.yx * 1.9 + 1.3);
    vec2 id = floor(g), f = fract(g) - 0.5, r = h2(id);
    float life = floor(uTime * 0.21 + r.x * 9.0); r = h2(id + life * 3.1);
    float most = (l == 0 ? 0.8 : l == 1 ? 0.62 : l == 2 ? 0.42 : 0.24) * (0.4 + uWetGlass), born = r.y * (l == 0 ? 0.8 : 1.25); if (r.x > most || fill < born) continue;
    float size = fract(r.x * 17.3), rad = (0.13 + 0.27 * size * size + 0.06 * r.y) * min(1.0, 0.5 + (fill - born) * 6.0); vec2 d = (f - (h2(id + 5.0 + life) - 0.5) * (1.0 - 2.0 * rad)) * turn; d.y *= 0.82 + 0.2 * r.y;
    float q = length(d) / rad, e = px * s / rad, m = smoothstep(1.0 + 0.45 * e, 1.0 - max(0.25, 0.55 * e), q) * min(1.0, 1.5 / (e * e + 0.5));
    if (m > o.z) o = vec4(d / rad * (0.4 + 0.6 * min(q, 1.0)), m, e);
  }
  // Drops grown heavy enough to run, each leaving a wet trail.
  { vec2 g = vec2(p.x * 34.0, p.y); float id = floor(g.x), r = h(vec2(id, 2.0)), sp = 0.10 + 0.22 * h(vec2(id, 4.0)), t = uTime * sp + r * 9.0, y = 0.72 - fract(t) * 0.8;
    float on = step(h(vec2(id, floor(t))), uWetGlass * 0.42), x = fract(g.x) - 0.5 - 0.22 * sin(p.y * 40.0 + r * 20.0) - 0.1 * sin(p.y * 97.0 + r * 9.0); vec2 d = vec2(x / 34.0, p.y - y); d.y *= d.y > 0.0 ? 0.45 : 1.0; float q = length(d) / 0.0052, e = px / 0.0052;
    if (on > 0.5 && fill > 0.1 && e < 2.0){ float wt = max(0.0016, px * 0.5), tr = smoothstep(wt + max(0.0003, px * 0.4), wt - max(0.0004, px * 0.4), abs(d.x)) * min(1.0, 0.0016 / wt) * step(0.0, d.y) * smoothstep(0.16, 0.0, p.y - y), m = smoothstep(1.0 + 0.45 * e, 1.0 - max(0.25, 0.55 * e), q) * min(1.0, 1.5 / (e * e + 0.5));
      if (m > o.z) o = vec4(d / 0.0052, m, e); else if (tr > o.z) o = vec4(d.x / 0.0019 * 0.6, 0.0, tr * 0.8, 9.0); } }
  return o;
}
void main(){
  vec2 uv = gl_FragCoord.xy / uRes; float ds = texture2D(uDepthTex, uv).r, zs = uFlat > 0.5 ? -1.0 / max(ds, 1e-5) : -projectionMatrix[3][2] / (ds * 2.0 - 1.0 + projectionMatrix[2][2]); if (vZ < zs - 0.001 + 0.0008 * vZ) discard;
  vec2 p = vP; float px = max(length(dFdx(p)), length(dFdy(p))); vec3 sky = uCloudLight * 1.3 + uHorizon * 0.65 + uFlash * 0.5; vec4 o = vec4(0.0);
  vec3 a = wipe(p, ${PIV[0].toFixed(3)}), b = wipe(p, ${PIV[1].toFixed(3)});
  if (uWetGlass > 0.01){
    float age = a.x < 0.0 && b.x < 0.0 ? 1.5 : min(a.x < 0.0 ? 9.0 : a.x, b.x < 0.0 ? 9.0 : b.x) * uWipe.y * (0.45 + uWetGlass * 1.1); age = mix(age, 1.5, uDry);
    vec4 w = water(p, age, px); vec2 n = w.x * vAx.xy + w.y * vAx.zw;
    // Water left standing at the edges, out of the blades' reach, blurs what is behind it.
    float film = smoothstep(0.35, 1.4, age) * uWetGlass * 0.55, l = length(w.xy);
    vec2 wav = (h2(floor(p * 70.0)) - 0.5) * 0.004 * clamp(1.5 - px * 100.0, 0.0, 1.0);
    o = vec4(texture2D(uBack, uv + wav + vec2(0.0, 0.006)).rgb * 0.94, film);
    // The glint on a drop is a third of its width. Too small to see, it is spread over a pixel and as much fainter, or it would blink on and off.
    float gr = max(0.35, w.w * 0.9), glint = smoothstep(gr, 0.0, length(w.xy - vec2(-0.25, 0.5))) * 0.1225 / (gr * gr);
    vec3 dr = texture2D(uBack, clamp(uv - n * 0.13, 0.003, 0.997)).rgb * (1.12 - 0.55 * l * l * l) + sky * 0.35 * glint;
    o = mix(o, vec4(dr, 1.0), w.z * 0.92);
  }
  vec3 c = vec3(0.0); for (int i = 0; i < ${MAX}; i++){ if (i >= uN) break; c = max(c, crack(p, uAt[i], px)); }
  o = mix(o, vec4(vec3(0.015), 1.0), c.y * 0.6);
  o = mix(o, vec4(sky * 0.85, 1.0), clamp(c.x * 0.95, 0.0, 1.0)); o = mix(o, vec4(sky * 0.72, 1.0), c.z * 0.85);
  float bl = min(a.y, b.y), ar = min(a.z, b.z);
  float wb = max(0.0065, px * 0.6), eb = max(0.001, px * 0.5), k = max(smoothstep(wb + eb, wb - eb, bl), smoothstep(wb + eb, wb - eb, ar)) * min(1.0, 0.0065 / wb); o = mix(o, vec4(vec3(0.012) + sky * 0.05 * smoothstep(0.004, 0.0, abs(bl - 0.003)), 1.0), k);
  if (o.a < 0.004) discard; gl_FragColor = o;
}`,
      transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 6;
    scene.add(this.mesh);
  }

  /** A blow at a point in the world. One to the front stars the glass there; one to the back has to be hard enough to wring the frame. */
  hit(at: THREE.Vector3, speed: number) {
    const p = this.hero.body.worldToLocal(at.clone());
    if (p.z < 0.3 && speed < 13) return;
    const R = clamp((speed - 5) * 0.045, 0.16, 0.95);
    if (p.z < 0.3) this.add((Math.random() < 0.5 ? -1 : 1) * (0.7 + Math.random() * 0.27), Math.random() < 0.6 ? 0.01 : TALL - 0.01, R * 0.7);
    else this.add(clamp(p.x + (Math.random() - 0.5) * 0.7, -0.85, 0.85), 0.08 + Math.random() * 0.42, R);
  }
  /** A stone lands on the glass: a small star, bigger for a bigger stone. x is where across the glass, y how far up, both 0..1. */
  star(x: number, y: number, cm: number) {
    this.add((x * 2 - 1) * HALF * 0.96, y * TALL, 0.012 + 0.0045 * cm ** 1.35);
  }
  private add(x: number, y: number, R: number) {
    // Damaged glass breaks further instead of again.
    const near = this.list.find((q) => hypot(q.x - x, q.y - y) < 0.05);
    if (near) near.R = Math.min(1.2, hypot(near.R, R));
    else {
      if (this.list.length >= MAX) this.list.splice(this.list.reduce((b, q, i, l) => (q.R < l[b].R ? i : b), 0), 1);
      this.list.push({ x, y, r: 0.004, R });
    }
  }
  get broken() {
    return this.list.length;
  }
  /** Reach of the longest crack, and of all of them together, metres. */
  get worst() {
    return this.list.reduce((m, q) => Math.max(m, q.R), 0);
  }
  get all() {
    return this.list.reduce((n, q) => n + q.R, 0);
  }
  /** Where in the world the worst of it is. */
  middle(out: THREE.Vector3) {
    const q = this.list.reduce((a, b) => (b.R > a.R ? b : a), { x: 0, y: TALL / 2, r: 0, R: 0 });
    return this.hero.body.localToWorld(out.set(q.x, Y0 + (q.y * RISE) / TALL, Z0 - (q.y * RUN) / TALL));
  }
  repair() {
    this.list = [];
  }

  update(dt: number, rain: number) {
    this.uN.value = this.list.length;
    this.list.forEach((q, i) => {
      q.r += (q.R - q.r) * Math.min(1, dt * 16);
      this.at[i].set(q.x, q.y, q.r, (q.x * 37 + q.y * 91) % 23 + 30);
    });
    const w = this.uWipe.value;
    this.uWet.value += (Math.min(1, rain * 1.1) - this.uWet.value) * Math.min(1, dt * 0.9);
    const going = rain > 0.04 || w.x > 0.01;
    w.y += ((rain > 0.6 ? 0.95 : 1.7) - w.y) * Math.min(1, dt * 2);
    if (going) w.x += dt / w.y;
    if (w.x >= 1) w.x = rain > 0.04 ? w.x - 1 : 0;
    this.uDry.value = going ? 0 : Math.min(1, this.uDry.value + dt * 0.1);
    this.mesh.matrix.copy(this.hero.body.matrixWorld);
    this.mesh.matrixWorldNeedsUpdate = true;
  }
  /** Whether it needs a copy of the picture behind it to look through its water. */
  see(cam: THREE.Vector3) {
    const m = this.mesh.matrix.elements, d = hypot(m[12] - cam.x, m[13] - cam.y, m[14] - cam.z);
    this.mesh.visible = d < 45;
    return this.mesh.visible && d < 14 && this.uWet.value > 0.01;
  }
}
