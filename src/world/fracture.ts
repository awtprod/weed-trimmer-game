import * as THREE from 'three';
import { clamp, hypot, Rng } from '../core/math';
import { linkStorm } from '../storm/shared';
import { GLSL_SURF, Tex, type Surfaces } from './textures';

/**
 * How trees come apart. Green wood does not cut, it tears: the trunk lets go strip by strip along its grain, so both halves end in long pale splinters with the bark
 * hanging in rags round them. In soft ground it does not break at all, and the roots come up with a plate of earth and leave a hole.
 */

/** Where the middle of a trunk is at some height, and how thick it is there, in the model's own metres. */
export interface Ring { x: number; z: number; r: number }
export interface Trunk { step: number; rings: Ring[]; /** Height of the lowest limb. */ limb: number }

/** Slices the bark of a model from the bottom up until the trunk divides. */
export function measure(g: THREE.BufferGeometry, h: number, r0: number): Trunk {
  const pos = g.attributes.position.array, leaf = g.attributes.aLeaf.array, idx = g.index!.array, step = h / 40, rings: Ring[] = [{ x: 0, z: 0, r: r0 }];
  const bark: number[] = [];
  for (let t = 0; t < idx.length; t += 3) if (leaf[idx[t] * 2] < 0.5) bark.push(idx[t] * 3, idx[t + 1] * 3, idx[t + 2] * 3);
  for (let k = 1; k < 20; k++) {
    const y = k * step, was = rings[k - 1], at: number[] = [];
    let x = 0, z = 0;
    for (let t = 0; t < bark.length; t += 3) for (let e = 0; e < 3; e++) {
      const a = bark[t + e], b = bark[t + ((e + 1) % 3)], ya = pos[a + 1], yb = pos[b + 1];
      if (ya < y === yb < y) continue;
      const u = (y - ya) / (yb - ya), px = pos[a] + (pos[b] - pos[a]) * u, pz = pos[a + 2] + (pos[b + 2] - pos[a + 2]) * u;
      at.push(px, pz);
    }
    const near = at.length / 2;
    let n = 0;
    for (let i = 0; i < near; i++) if (hypot(at[i * 2] - was.x, at[i * 2 + 1] - was.z) < was.r * 1.45) { x += at[i * 2]; z += at[i * 2 + 1]; n++; }
    // Anything well outside the trunk is a limb.
    if (!n || near - n > 4) return { step, rings, limb: (k - 1) * step };
    x /= n; z /= n;
    let r = 0;
    for (let i = 0; i < near; i++) { const d = hypot(at[i * 2] - x, at[i * 2 + 1] - z); if (d < was.r * 1.6) r += d; }
    rings.push({ x, z, r: r / n });
  }
  return { step, rings, limb: 19 * step };
}
export function ringAt(t: Trunk, y: number): Ring {
  const f = clamp(y / t.step, 0, t.rings.length - 1), i = Math.min(Math.floor(f), t.rings.length - 2), a = t.rings[Math.max(0, i)], b = t.rings[i + 1] ?? a, u = f - i;
  return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, r: a.r + (b.r - a.r) * u };
}

/** The same without making anything, all the way to the tip of a tree `h` metres tall: past the lowest limb the stem tapers off. */
export function wood(t: Trunk, y: number, h: number, out: Ring) {
  const top = t.rings.length - 1, f = clamp(y / t.step, 0, top), i = Math.min(Math.floor(f), Math.max(0, top - 1)), a = t.rings[i], b = t.rings[i + 1] ?? a, u = f - i, end = top * t.step;
  out.x = a.x + (b.x - a.x) * u;
  out.z = a.z + (b.z - a.z) * u;
  out.r = (a.r + (b.r - a.r) * u) * (y > end ? 1 - 0.85 * clamp((y - end) / (h - end), 0, 1) : 1);
  return out;
}

/** The part of a trunk that stays standing, a little too long: the shader tears the top off along the grain. */
export function stub(g: THREE.BufferGeometry, cut: THREE.Vector4) {
  const idx = g.index!.array, src = ['position', 'normal', 'uv', 'aLeaf'].map((k) => [k, g.attributes[k].array, g.attributes[k].itemSize] as const), pos = g.attributes.position.array, leaf = g.attributes.aLeaf.array, keep: number[] = [];
  const top = cut.w + cut.z * 2.4;
  for (let t = 0; t < idx.length; t += 3) {
    const v = [idx[t], idx[t + 1], idx[t + 2]];
    if (leaf[v[0] * 2] > 0.5 || Math.min(...v.map((i) => pos[i * 3 + 1])) > top || v.some((i) => hypot(pos[i * 3] - cut.x, pos[i * 3 + 2] - cut.y) > cut.z * (pos[i * 3 + 1] > cut.w ? 1.45 : 2.4))) continue;
    keep.push(...v);
  }
  const out = new THREE.BufferGeometry();
  for (const [k, a, n] of src) {
    const b = new Float32Array(keep.length * n);
    keep.forEach((v, i) => { for (let j = 0; j < n; j++) b[i * n + j] = a[v * n + j]; });
    out.setAttribute(k, new THREE.BufferAttribute(b, n));
  }
  const c = new Float32Array(keep.length * 4);
  for (let i = 0; i < keep.length; i++) cut.toArray(c, i * 4);
  out.setAttribute('aCut', new THREE.BufferAttribute(c, 4));
  out.computeBoundingSphere();
  return out;
}

/** In the shader: how far past the break each strip of bark reaches, and whether a dot of the trunk is still there. `side` is 1 for what stands, -1 for what fell. */
export const GLSL_BREAK = /* glsl */ `
float bh(float n){ return fract(sin(n * 127.1 + 3.7) * 43758.5453); }
float strip(float a, float sd){
  float t = fract(a * 0.1591549 + 1.0), c1 = t * 9.0, i1 = floor(c1), c2 = t * 31.0, i2 = floor(c2);
  float A = bh(i1 + sd * 17.0) * (1.0 - 0.8 * abs(fract(c1) * 2.0 - 1.0)), B = bh(i2 + sd * 41.0) * (1.0 - 0.7 * abs(fract(c2) * 2.0 - 1.0));
  return A * A * 2.1 + B * 0.55 + 0.35 * cos(a - sd * 6.2832); }
// Metres of bark left between here and the torn edge. Below nothing it is gone.
float barkLeft(vec3 p, vec4 cut, float side){
  vec2 d = p.xz - cut.xy; if (cut.w < -50.0 || length(d) > cut.z * 2.3 + 0.05) return 9.0;
  float sd = fract(cut.w * 7.31 + cut.z * 53.7) + (side < 0.0 ? 0.5 : 0.0), s = strip(atan(d.y, d.x), sd) * cut.z; if (side < 0.0) s *= min(1.0, cut.w / (cut.z * 2.6));
  return s - (p.y - cut.w) * side; }
`;

type V3 = [number, number, number];
class Build {
  pos: number[] = []; nor: number[] = []; col: number[] = []; soil: number[] = [];
  private a = new THREE.Vector3(); private b = new THREE.Vector3(); private c = new THREE.Vector3();
  tri(p: V3, q: V3, r: V3, cp: V3, cq: V3, cr: V3, soil = 0) {
    this.a.set(...p); this.b.set(...q).sub(this.a); this.c.set(...r).sub(this.a);
    const n = this.b.cross(this.c).normalize();
    this.pos.push(...p, ...q, ...r); this.col.push(...cp, ...cq, ...cr);
    for (let i = 0; i < 3; i++) { this.nor.push(n.x, n.y, n.z); this.soil.push(soil); }
  }
  /** A tapering bent stick through points, `n` sides, ending in a point. */
  stick(pts: V3[], r: number[], n: number, c0: V3, c1: V3, flat = 1, turn = 0, late = 1) {
    const ring = (i: number): V3[] => {
      const p = new THREE.Vector3(...pts[i]), d = new THREE.Vector3(...pts[Math.min(i + 1, pts.length - 1)]).sub(new THREE.Vector3(...pts[Math.max(i - 1, 0)])).normalize();
      const u = new THREE.Vector3(Math.abs(d.y) > 0.8 ? 1 : 0, Math.abs(d.y) > 0.8 ? 0 : 1, 0).cross(d).normalize(), v = d.clone().cross(u);
      return Array.from({ length: n }, (_, k) => { const a = turn + (k / n) * 6.283; return p.clone().addScaledVector(u, Math.cos(a) * r[i]).addScaledVector(v, Math.sin(a) * r[i] * flat).toArray() as V3; });
    };
    let was = ring(0);
    const mix = (i: number): V3 => { const t = (i / (pts.length - 1)) ** late; return [0, 1, 2].map((k) => c0[k] + (c1[k] - c0[k]) * t) as V3; };
    for (let i = 1; i < pts.length; i++) {
      const now = ring(i), ca = mix(i - 1), cb = mix(i);
      for (let k = 0; k < n; k++) {
        const j = (k + 1) % n;
        this.tri(was[k], was[j], now[k], ca, ca, cb);
        if (r[i] > 1e-4) this.tri(was[j], now[j], now[k], ca, cb, cb);
      }
      was = now;
    }
  }
  /** `round`: faces that share a corner are shaded as one curved surface. */
  geo(round = false) {
    if (round) {
      const at = new Map<string, number[]>(), n = this.nor;
      for (let i = 0; i < n.length; i += 3) { const k = [0, 1, 2].map((a) => Math.round(this.pos[i + a] * 900)).join() + (this.soil[i / 3] > 0 ? 's' : ''); const l = at.get(k); if (l) l.push(i); else at.set(k, [i]); }
      for (const l of at.values()) { const m = [0, 0, 0]; for (const i of l) for (let a = 0; a < 3; a++) m[a] += n[i + a]; const h = hypot(m[0], m[1], m[2]) || 1; for (const i of l) for (let a = 0; a < 3; a++) n[i + a] = m[a] / h; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aSoil', new THREE.Float32BufferAttribute(this.soil, 1));
    return g;
  }
}

/** The torn end of a trunk one metre in radius, splinters up. `plain` is for seeing it from afar: every third of them, thicker. */
export function splinters(plain = false) {
  const r = new Rng(31), b = new Build(), pale: V3 = [1.02, 0.98, 0.92], deep: V3 = [0.52, 0.44, 0.35];
  let made = 0;
  const shard = (a: number, d: number, w: number, len: number, lean: number) => {
    const x = Math.cos(a) * d, z = Math.sin(a) * d, ox = Math.cos(a) * lean, oz = Math.sin(a) * lean, k = r.range(0.78, 1.1), kink = r.range(-0.05, 0.05), flat = r.range(0.35, 0.6), turn = a + 1.57 + r.range(-0.3, 0.3);
    if (plain && made++ % 3) return;
    if (plain) w *= 1.7;
    b.stick([[x, -1.1, z], [x + ox * 0.15 + kink, len * 0.45, z + oz * 0.15 - kink], [x + ox * 0.55, len * 0.8, z + oz * 0.55], [x + ox, len, z + oz]], [w, w * 0.92, w * 0.5, 0], plain ? 3 : 4, deep.map((v) => v * k) as V3, pale.map((v) => v * k) as V3, flat, turn);
  };
  // Long at one side, where it held on to the last, short where it gave first.
  const reach = (a: number) => 0.55 + 0.45 * Math.cos(a);
  for (let i = 0; i < 30; i++) { const a = (i / 30) * 6.283 + r.range(-0.08, 0.08); shard(a, r.range(0.76, 0.9), r.range(0.09, 0.17), 0.15 + reach(a) * 0.7 + 2.3 * r.next() ** 4, r.range(-0.05, 0.24)); }
  for (let i = 0; i < 24; i++) { const a = r.range(0, 6.283); shard(a, r.range(0.35, 0.72), r.range(0.1, 0.2), 0.1 + reach(a) * 0.8 + 1.5 * r.next() ** 3, r.range(-0.1, 0.16)); }
  for (let i = 0; i < 12; i++) shard(r.range(0, 6.283), r.range(0, 0.35), r.range(0.12, 0.22), r.range(0.0, 0.8), r.range(-0.08, 0.08));
  // What is left between them.
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * 6.283, c = ((i + 1) / 18) * 6.283, y = (q: number) => 0.12 * Math.sin(q * 5) + reach(q) * 0.25 - 0.1;
    b.tri([0, 0, 0], [Math.cos(c) * 0.93, y(c), Math.sin(c) * 0.93], [Math.cos(a) * 0.93, y(a), Math.sin(a) * 0.93], deep, pale, pale);
  }
  return b.geo();
}

/** Lumps at several sizes, the same all the way round. */
const lumps = (r: Rng) => { const w = Array.from({ length: 14 }, (_, i) => [r.range(1.5, 3) * 1.32 ** i, r.range(0, 6.283), r.range(0, 6.283), r.range(0, 6.283), 0.75 ** i]); return (x: number, y: number, z: number) => { let s = 0; for (const [f, a, b, c, k] of w) s += Math.sin(x * f + a) * Math.sin(y * f + b + z) * Math.sin(z * f + c) * k; return s; }; };
const ROOT: V3 = [0.06, 0.038, 0.024], TORN: V3 = [0.3, 0.205, 0.12];

/** Roots and the earth they came up with, for a tree standing at the middle. One metre in radius, top level with the ground it was in. `plain` leaves out the hair-thin roots. */
export function rootPlate(plain = false) {
  const r = new Rng(77), b = new Build(), N = plain ? 20 : 44, M = plain ? 5 : 11, q = lumps(r);
  const at = (i: number, j: number, under: boolean): V3 => {
    const a = ((j % N) / N) * 6.283, f = i / M, c = Math.cos(a), s = Math.sin(a), d = f * (0.9 + 0.2 * q(c * 1.3, 0.4, s * 1.3)), y = under ? -0.3 * (1 - f ** 2.6) - 0.08 : 0.05 - 0.13 * f ** 3, w = q(c * d * 2, under ? 2 : 5, s * d * 2) * (under ? 0.085 : 0.025) * (i === M && !under ? 0.4 : 1);
    return [c * d, y + w, s * d];
  };
  const shade = (p: V3, under: boolean): V3 => { const k = under ? clamp(0.72 + 2.2 * q(p[0] * 2, 2, p[2] * 2) * 0.12 - 0.25 * (1 - hypot(p[0], p[2])), 0.35, 1) : 0.85; return [k, k, k]; };
  for (const under of [false, true]) for (let i = 0; i < M; i++) for (let j = 0; j < N; j++) {
    const p = at(i, j, under), t = at(i, j + 1, under), u = at(i + 1, j, under), v = at(i + 1, j + 1, under), c = (x: V3) => shade(x, under), k = under ? 1 : 2;
    if (under) { if (i) b.tri(p, t, u, c(p), c(t), c(u), k); b.tri(t, v, u, c(t), c(v), c(u), k); } else { if (i) b.tri(p, u, t, c(p), c(u), c(t), k); b.tri(t, u, v, c(t), c(u), c(v), k); }
  }
  for (let j = 0; j < N; j++) { const p = at(M, j, false), t = at(M, j + 1, false), u = at(M, j, true), v = at(M, j + 1, true), c: V3 = [0.6, 0.6, 0.6]; b.tri(p, u, t, c, c, c, 1); b.tri(t, u, v, c, c, c, 1); }
  // Roots wander, fork and taper, and end where they tore.
  const root = (x: number, y: number, z: number, a: number, len: number, w: number, dip: number, forks: number) => {
    const pts: V3[] = [], rs: number[] = [], n = Math.max(5, Math.round(len * 9));
    let h = a, v = -dip * 0.5, dh = 0;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      pts.push([x, y, z]);
      rs.push(w * (1 - 0.86 * t ** 0.6) * r.range(0.85, 1.12));
      dh = dh * 0.5 + r.range(-0.26, 0.26); h += dh; v = v * 0.75 + r.range(-0.36, 0.26) - dip * 0.1;
      x += (Math.cos(h) * len) / n; z += (Math.sin(h) * len) / n; y += (v * len) / n;
      if (forks && i > n * 0.35 && i < n && r.chance(0.4)) { const f = r.pick([-1, 1]) * r.range(0.4, 0.9); root(x, y, z, h + f, len * r.range(0.3, 0.6), rs[i] * 0.7, dip + r.range(-0.4, 0.6), 0); }
    }
    if (!plain) b.stick(pts, rs, 6, ROOT, TORN, 1, 0, 14);
    else if (w > 0.03) { const some = <T>(l: T[]) => l.filter((_, i) => i % 2 === 0 || i === n); b.stick(some(pts), some(rs), 4, ROOT, TORN, 1, 0, 14); }
  };
  const from = (a: number, d: number, y: number, len: number, w: number, dip: number, forks: number) => root(Math.cos(a) * d, y, Math.sin(a) * d, a, len, w, dip, forks);
  for (let i = 0; i < 13; i++) from((i / 13) * 6.283 + r.range(-0.2, 0.2), 0.12, -0.1 - r.next() * 0.16, r.range(0.85, 1.5), r.range(0.045, 0.085), r.range(-0.1, 0.5), 1);
  for (let i = 0; i < 90; i++) from(r.range(0, 6.283), r.range(0.2, 0.9), -0.12 - r.next() * 0.2, r.range(0.25, 0.8), r.range(0.004, 0.015), r.range(-0.3, 1.8), 0);
  for (let i = 0; i < 12; i++) from(r.range(0, 6.283), r.range(0.05, 0.5), -0.3, r.range(0.25, 0.5), r.range(0.012, 0.035), r.range(2, 5), 0);
  return b.geo(true);
}

/** The hole that leaves: a dark hollow with the earth heaved up round it. */
export function pit(plain = false) {
  const r = new Rng(5), b = new Build(), N = plain ? 20 : 48, q = lumps(r), R = [0, 0.25, 0.5, 0.7, 0.84, 0.95, 1.05, 1.17, 1.32, 1.55], Y = [0.045, 0.045, 0.05, 0.065, 0.1, 0.15, 0.13, 0.075, 0.02, -0.12], K = [0.07, 0.08, 0.13, 0.24, 0.42, 0.72, 0.85, 0.9, 0.85, 0.8];
  const v = (plain ? [0, 2, 4, 5, 6, 8, 9] : R.map((_, i) => i)).map((i) => Array.from({ length: N }, (_, j) => { const d = R[i], a = (j / N) * 6.283, c = Math.cos(a), s = Math.sin(a), e = i ? d * (1 + 0.12 * q(c, 1, s)) : 0, l = i > 3 ? q(c * e * 2.4, 3, s * e * 2.4) * 0.05 : 0; return { p: [c * e, Y[i] + l, s * e] as V3, c: [0, 0, 0].fill(clamp(K[i] + l * 1.5, 0.05, 1)) as V3 }; }));
  for (let i = 0; i + 1 < v.length; i++) for (let j = 0; j < N; j++) {
    const p = v[i][j], t = v[i][(j + 1) % N], u = v[i + 1][j], w = v[i + 1][(j + 1) % N];
    if (i) b.tri(p.p, t.p, u.p, p.c, t.c, u.c, 1);
    b.tri(t.p, w.p, u.p, t.c, w.c, u.c, 1);
  }
  if (plain) return b.geo(true);
  // Clods thrown out, and torn root ends still in the ground.
  for (let i = 0; i < 26; i++) {
    const a = r.range(0, 6.283), d = r.range(1, 2), w = r.range(0.018, 0.075), x = Math.cos(a) * d, z = Math.sin(a) * d, c: V3 = [0.75, 0.75, 0.75], g = (u: number, h: number): V3 => { const k = w * (0.8 + 0.3 * q(u + i, h, i)); return [x + Math.cos(u) * Math.cos(h) * k, Math.max(0, w * 0.4 + Math.sin(h) * k * 0.8), z + Math.sin(u) * Math.cos(h) * k]; };
    for (let j = 0; j < 7; j++) for (const h of [-0.3, 0.5]) { const u0 = (j / 7) * 6.283, u1 = ((j + 1) / 7) * 6.283, h1 = h + (h > 0 ? 1.07 : 0.8); b.tri(g(u0, h), g(u0, h1), g(u1, h), c, c, c, 1); b.tri(g(u1, h), g(u0, h1), g(u1, h1), c, c, c, 1); }
  }
  for (let i = 0; i < 14; i++) { const a = r.range(0, 6.283), d = r.range(0.85, 1), l = r.range(0.15, 0.4), y = r.range(0.06, 0.22), w = r.range(0.01, 0.026), k = r.range(-0.2, 0.2); b.stick([[Math.cos(a) * d * 1.1, 0.02, Math.sin(a) * d * 1.1], [Math.cos(a + k * 0.4) * (d - l * 0.35), y, Math.sin(a + k * 0.4) * (d - l * 0.35)], [Math.cos(a + k) * (d - l * 0.7), y * 1.3, Math.sin(a + k) * (d - l * 0.7)], [Math.cos(a + k) * (d - l), y, Math.sin(a + k) * (d - l)]], [w, w * 0.8, w * 0.55, w * 0.3], 6, ROOT, TORN, 1, 0, 9); }
  return b.geo(true);
}

/** Fresh wood, or earth of the colour it is round here. */
export function tornMaterial(surf: Surfaces) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    linkStorm(s);
    s.uniforms.uSurf = { value: surf.col };
    s.uniforms.uSurfN = { value: surf.nrm };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aSoil; varying float vSoil; varying vec3 vO; varying vec3 vSn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSoil = aSoil; vO = position; vSn = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform vec3 uPal[23]; uniform float uWet; varying float vSoil; varying vec3 vO; varying vec3 vSn;\n${GLSL_SURF}\nfloat gh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{ // Grain runs the long way.
 float a = atan(vO.z, vO.x) * 21.0 + length(vO.xz) * 17.0, g = mix(gh(vec2(floor(a), 1.0)), gh(vec2(floor(a) + 1.0, 1.0)), smoothstep(0.0, 1.0, fract(a)));
 if (vSoil < 0.5) diffuseColor.rgb *= 0.74 + 0.4 * g;
 else {
  // Damp earth: the ground's own photograph, laid on from above and from two sides.
  vec3 w = abs(vSn); w = w * w; w /= w.x + w.y + w.z; vec3 q = vO * 0.8;
  vec3 e = sCol(q.xz, ${Tex.Dirt}.0) * w.y + sCol(q.xy + 0.3, ${Tex.Dirt}.0) * w.z + sCol(q.zy + 0.6, ${Tex.Dirt}.0) * w.x;
  vec3 so = mix(uPal[13], uPal[14], 0.3); so = mix(so, vec3(dot(so, vec3(0.33))), 0.3) * 0.48 * e * vColor.rgb;
  vec3 gr = mix(uPal[10], uPal[11], 0.5) * 0.8 * sCol(vO.xz * 0.7, ${Tex.Grass}.0);
  diffuseColor.rgb = mix(so, gr, smoothstep(1.4, 1.9, vSoil + (e.g - 0.9) * 0.5));
 }
 diffuseColor.rgb *= (1.0 - 0.3 * uWet); }`);
  };
  m.customProgramCacheKey = () => 'torn';
  return m;
}

/** A limb that has come off: a crooked stick with twigs, dressed in leaves taken from the tree it belongs to. `plain` has three-sided wood and none of the finest twigs. */
export function bough(tree: THREE.BufferGeometry, seed: number, plain = false) {
  const r = new Rng(seed), pos: number[] = [], nor: number[] = [], uv: number[] = [], leaf: number[] = [], idx: number[] = [], tips: THREE.Vector3[] = [];
  const LEN = 2.7, E = plain ? 3 : 6, d = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), n = new THREE.Vector3();
  const limb = (from: THREE.Vector3, dir: THREE.Vector3, len: number, w: number, deep: number) => {
    const S = deep ? 3 : 7, p = from.clone(), base = pos.length / 3;
    d.copy(dir).normalize();
    const kids: [THREE.Vector3, THREE.Vector3, number, number][] = [];
    for (let i = 0; i <= S; i++) {
      const t = i / S, k = w * (1 - 0.82 * t);
      u.set(Math.abs(d.y) > 0.8 ? 1 : 0, Math.abs(d.y) > 0.8 ? 0 : 1, 0).cross(d).normalize(); v.crossVectors(d, u);
      for (let j = 0; j <= E; j++) { const a = (j / E) * 6.283; n.copy(u).multiplyScalar(Math.cos(a)).addScaledVector(v, Math.sin(a)); pos.push(p.x + n.x * k, p.y + n.y * k, p.z + n.z * k); nor.push(n.x, n.y, n.z); uv.push((j / E) * 0.4, t); leaf.push(0, 0.85); }
      if (i > 1 && i < S && deep < 2) { const c = u.clone().multiplyScalar(Math.cos(i * 2.4)).addScaledVector(v, Math.sin(i * 2.4)).addScaledVector(d, 0.75); kids.push([p.clone(), c, len * r.range(0.3, 0.5) * (deep ? 0.8 : 1), k * 0.6]); }
      if (i > 0 && (deep || t > 0.45)) tips.push(p.clone());
      p.addScaledVector(d, len / S);
      d.x += r.range(-0.17, 0.17); d.y += r.range(-0.1, 0.1); d.z += r.range(-0.17, 0.17); d.normalize();
    }
    if (!plain || deep < 2) for (let i = 0; i < S; i++) for (let j = 0; j < E; j++) { const a = base + i * (E + 1) + j; idx.push(a, a + 1, a + E + 1, a + 1, a + E + 2, a + E + 1); }
    for (const k of kids) limb(k[0], k[1], k[2], k[3], deep + 1);
  };
  limb(new THREE.Vector3(), new THREE.Vector3(0, 1, 0), LEN, 0.062, 0);
  // Leaves come on cards. Each card is a patch of the tree's mesh joined by its corners.
  const T = tree.index!.array, A = tree.attributes, P = A.position.array, up = new Int32Array(A.position.count).map((_, i) => i), top = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let t = 0; t < T.length; t += 3) if (A.aLeaf.array[T[t] * 2] > 0.5) { up[top(T[t + 1])] = top(T[t]); up[top(T[t + 2])] = top(T[t]); }
  const cards = new Map<number, number[]>();
  for (let t = 0; t < T.length; t += 3) if (A.aLeaf.array[T[t] * 2] > 0.5) { const k = top(T[t]); let l = cards.get(k); if (!l) cards.set(k, (l = [])); l.push(T[t], T[t + 1], T[t + 2]); }
  const all = [...cards.values()].filter((l) => l.length < 60);
  let used = 0;
  for (let i = 0; i < 90 && all.length && used < 900; i++) {
    const l = r.pick(all), at = tips[i % tips.length], c = new THREE.Vector3(), to = new Map<number, number>(), turn = r.range(0, 6.283), ca = Math.cos(turn), sa = Math.sin(turn);
    let m = 0;
    for (const q of l) { c.x += P[q * 3]; c.y += P[q * 3 + 1]; c.z += P[q * 3 + 2]; m++; }
    c.divideScalar(m);
    let far = 0; for (const q of l) far = Math.max(far, hypot(P[q * 3] - c.x, P[q * 3 + 1] - c.y, P[q * 3 + 2] - c.z));
    const k = Math.min(1, 0.62 / far) * r.range(0.8, 1.1);
    for (const q of l) {
      let j = to.get(q);
      if (j === undefined) {
        to.set(q, (j = pos.length / 3));
        const x = (P[q * 3] - c.x) * k, y = (P[q * 3 + 1] - c.y) * k, z = (P[q * 3 + 2] - c.z) * k, N = A.normal.array;
        pos.push(at.x + x * ca - z * sa, at.y + y, at.z + x * sa + z * ca);
        nor.push(N[q * 3] * ca - N[q * 3 + 2] * sa, N[q * 3 + 1], N[q * 3] * sa + N[q * 3 + 2] * ca);
        uv.push(A.uv.array[q * 2], A.uv.array[q * 2 + 1]);
        leaf.push(A.aLeaf.array[q * 2], A.aLeaf.array[q * 2 + 1]);
      }
      idx.push(j);
    }
    used += l.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aLeaf', new THREE.Float32BufferAttribute(leaf, 2));
  g.setIndex(idx);
  return g;
}
export const BOUGH = { h: 2.9, r: 0.95, trunk: 0.062 };
