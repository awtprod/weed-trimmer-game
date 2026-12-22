import * as THREE from 'three';
import { GLSL_STORM, linkStorm, U } from '../storm/shared';
import { CELL, GRID, Land } from './land';
import { HALF, Road, RoadSample, WORLD } from './roads';

export const GLSL_LAND = /* glsl */ `
uniform highp sampler2D uHeight; uniform highp sampler2D uLand;
vec2 heightAt(vec2 p){
  vec2 f = clamp((p + ${HALF.toFixed(1)}) / ${CELL.toFixed(4)}, 0.0, ${(GRID - 1.001).toFixed(3)});
  ivec2 i = ivec2(floor(f)); vec2 u = fract(f);
  vec2 a = texelFetch(uHeight, i, 0).rg, b = texelFetch(uHeight, i + ivec2(1, 0), 0).rg;
  vec2 c = texelFetch(uHeight, i + ivec2(0, 1), 0).rg, d = texelFetch(uHeight, i + ivec2(1, 1), 0).rg;
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
vec4 landAt(vec2 p){ return texture(uLand, (p + ${HALF.toFixed(1)}) / ${WORLD.toFixed(1)}); }
`;

/** Nested grids that follow the camera, each ring twice as coarse, with heights read from a texture. */
export class TerrainMesh {
  readonly group = new THREE.Group();
  private rings: { mesh: THREE.Mesh; cell: number }[] = [];

  constructor(land: Land) {
    const N = 96;
    const levels = 6;
    for (let l = 0; l < levels; l++) {
      const cell = CELL * 2 ** l;
      const geo = TerrainMesh.ring(N, l > 0);
      const mat = this.material(land, cell, N);
      const m = new THREE.Mesh(geo, mat);
      m.frustumCulled = false;
      m.receiveShadow = true;
      m.scale.set(cell, 1, cell);
      this.rings.push({ mesh: m, cell });
      this.group.add(m);
    }
  }

  private static ring(N: number, hole: boolean) {
    const pos = new Float32Array((N + 1) * (N + 1) * 3);
    const nor = new Float32Array((N + 1) * (N + 1) * 3);
    let k = 0;
    for (let j = 0; j <= N; j++)
      for (let i = 0; i <= N; i++) {
        pos[k] = i - N / 2;
        pos[k + 2] = j - N / 2;
        nor[k + 1] = 1;
        k += 3;
      }
    const idx: number[] = [];
    const q = N / 4;
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        if (hole && i >= q + 1 && i < N - q - 1 && j >= q + 1 && j < N - q - 1) continue;
        const a = j * (N + 1) + i;
        idx.push(a, a + N + 1, a + 1, a + 1, a + N + 1, a + N + 2);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setIndex(idx);
    return g;
  }

  private material(land: Land, cell: number, N: number) {
    const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
    m.onBeforeCompile = (s) => {
      linkStorm(s);
      s.uniforms.uHeight = { value: land.heightTex };
      s.uniforms.uLand = { value: land.landTex };
      s.uniforms.uNoise3 = U.uNoise3;
      s.uniforms.uCell = { value: cell };
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\n${GLSL_LAND}\nuniform float uCell; varying vec3 vW; varying float vRoad;`)
        .replace('#include <beginnormal_vertex>', `vec3 objectNormal = vec3(0.0, 1.0, 0.0);`)
        .replace('#include <begin_vertex>', `
vec2 gp = position.xz; vec2 e = abs(gp) / ${(N / 2).toFixed(1)};
float mk = smoothstep(0.78, 0.96, max(e.x, e.y));
gp -= fract(gp * 0.5) * 2.0 * mk;
vec2 wp = gp * uCell + modelMatrix[3].xz;
vec2 hr = heightAt(wp);
vec3 transformed = vec3(gp.x, hr.x, gp.y);
vW = vec3(wp.x, hr.x, wp.y); vRoad = hr.y;`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\nprecision highp sampler3D;\n${GLSL_LAND}\n${GLSL_STORM}\nuniform sampler3D uNoise3; uniform float uWet; varying vec3 vW; varying float vRoad; float gRough;
vec3 fieldCol(int t, vec2 p, float dir, float n, float n2, float fine, float dist){
  float row = dir > 0.5 ? p.x : p.y;
  float near = clamp(1.0 - dist / 160.0, 0.0, 1.0);
  if (t == 0) return mix(vec3(0.125, 0.155, 0.045), vec3(0.23, 0.215, 0.085), n2) * (0.65 + 0.6 * fine);
  if (t == 1) return mix(vec3(0.40, 0.285, 0.105), vec3(0.52, 0.385, 0.15), n) * (0.7 + 0.45 * fine) * (1.0 - 0.22 * near * step(0.5, fract(row / 0.9)));
  if (t == 2) return mix(vec3(0.105, 0.145, 0.04), vec3(0.17, 0.20, 0.06), n) * (0.6 + 0.6 * fine) * (0.72 + 0.38 * smoothstep(0.2, 0.5, abs(fract(row / 1.6) - 0.5)) );
  if (t == 3) { float f = abs(fract(row / 1.1) - 0.5) * 2.0; return mix(vec3(0.15, 0.072, 0.042), vec3(0.27, 0.135, 0.078), mix(0.5, f, 0.35 + 0.65 * near)) * (0.65 + 0.55 * fine); }
  if (t == 4) return mix(vec3(0.33, 0.29, 0.12), vec3(0.42, 0.35, 0.165), n) * (0.7 + 0.5 * fine) * (0.86 + 0.2 * step(0.5, fract(row / 7.0)));
  return mix(vec3(0.12, 0.165, 0.05), vec3(0.19, 0.205, 0.075), n) * (0.75 + 0.45 * fine);
}`)
        .replace('#include <map_fragment>', `
float dist = length(vViewPosition);
vec2 p = vW.xz;
float n = texture(uNoise3, vec3(p * 0.0061, 0.1)).r;
float n2 = texture(uNoise3, vec3(p * 0.00093, 0.6)).r;
float fine = texture(uNoise3, vec3(p * 0.13, 0.3)).r;
float vfine = texture(uNoise3, vec3(p * 0.71, 0.8)).g;
fine = mix(fine, vfine, 0.4 * clamp(1.0 - dist / 60.0, 0.0, 1.0));
vec2 wob = (vec2(n, texture(uNoise3, vec3(p * 0.031, 0.45)).r) - 0.5) * 11.0;
vec4 ld = landAt(p + wob);
vec3 col = fieldCol(int(ld.r * 255.0 + 0.5), p, ld.a, n, n2, fine, dist);
vec3 dirtC = mix(vec3(0.24, 0.125, 0.075), vec3(0.34, 0.20, 0.125), fine);
col = mix(col, dirtC * 0.72, smoothstep(0.55, 0.95, ld.b + (fine - 0.5) * 0.5));
col = mix(col, dirtC * 1.05 + 0.03, clamp(ld.g * 1.4 * (0.5 + fine), 0.0, 1.0));
float sh = 1.0 - smoothstep(0.2, 2.6, vRoad + (fine - 0.5) * 2.4);
col = mix(col, vec3(0.27, 0.235, 0.19) * (0.55 + 0.8 * vfine), sh);
// Ground scoured by the vortex.
float scour = (1.0 - smoothstep(0.5, 1.25, length(p - uTPos.xz) / (uTR.x * 1.5 + 14.0) + (n - 0.5))) * uTR.w;
col = mix(col, dirtC * 0.7, scour * 0.85);
float low = smoothstep(0.62, 0.3, n) ;
float puddle = uWet * low * smoothstep(0.75, 0.55, fine);
col *= 1.0 - 0.38 * uWet;
gRough = mix(0.98, 0.12, puddle * 0.8);
diffuseColor.rgb = col;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
        .replace('#include <normal_fragment_begin>', `
float e = 4.0;
float hl = heightAt(vW.xz - vec2(e, 0.0)).x, hrr = heightAt(vW.xz + vec2(e, 0.0)).x, hd = heightAt(vW.xz - vec2(0.0, e)).x, hu = heightAt(vW.xz + vec2(0.0, e)).x;
vec3 wn = normalize(vec3(hl - hrr, 2.0 * e, hd - hu));
float bf = clamp(1.0 - dist / 70.0, 0.0, 1.0) * (1.0 - puddle);
wn = normalize(wn + vec3(dFdx(fine), 0.0, dFdy(fine)) * 0.0 + (vec3(texture(uNoise3, vec3(p * 0.31, 0.2)).r, 0.5, texture(uNoise3, vec3(p * 0.31, 0.7)).r) - 0.5) * vec3(1.3, 0.0, 1.3) * bf);
vec3 normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz); vec3 nonPerturbedNormal = normal;`)
        .replace('#include <normal_fragment_maps>', '');
    };
    m.customProgramCacheKey = () => 'terrain';
    return m;
  }

  update(cam: THREE.Vector3) {
    for (const r of this.rings) {
      const s = r.cell * 2;
      r.mesh.position.set(Math.round(cam.x / s) * s, 0, Math.round(cam.z / s) * s);
    }
  }
}

/** Road ribbons with painted lines, cracks, patches, tyre polish and puddles in the shader. */
export function buildRoads(land: Land) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  mat.onBeforeCompile = (s) => {
    linkStorm(s);
    s.uniforms.uNoise3 = U.uNoise3;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aRoad; varying vec4 vRoad; varying vec3 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = aRoad; vW = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nprecision highp sampler3D; uniform sampler3D uNoise3; uniform float uWet; varying vec4 vRoad; varying vec3 vW; float gR; float gPud;
float aaL(float d, float w){ float f = fwidth(d) + 1e-4; return 1.0 - smoothstep(w - f, w + f, abs(d)); }`)
      .replace('#include <map_fragment>', `
float x = vRoad.x, s = vRoad.y; int kind = int(floor(vRoad.z + 0.5)); float cr = vRoad.w;
float hw = kind == 0 ? 4.6 : 3.6;
vec2 p = vW.xz;
float n = texture(uNoise3, vec3(p * 0.021, 0.2)).r, g = texture(uNoise3, vec3(p * 1.9, 0.6)).g, m = texture(uNoise3, vec3(p * 0.16, 0.9)).r;
vec3 col;
if (kind == 1) {
  float rut = exp(-pow((abs(x) - 0.95) * 2.4, 2.0));
  col = mix(vec3(0.33, 0.185, 0.115), vec3(0.42, 0.27, 0.18), m) * (0.62 + 0.6 * g);
  col = mix(col, vec3(0.25, 0.135, 0.085), rut * 0.55);
  col = mix(col, vec3(0.17, 0.18, 0.07) * (0.6 + g), aaL(x, 0.32) * smoothstep(0.45, 0.6, m) * 0.7);
  gR = 0.97;
} else {
  float worn = exp(-pow((abs(abs(x) - 2.1) - 0.85) * 2.2, 2.0));
  col = vec3(0.105, 0.105, 0.108) * (0.72 + 0.5 * n) * (0.72 + 0.55 * g);
  col *= 1.0 + 0.16 * worn;
  // Tar snakes and transverse cracks.
  float cx = abs(texture(uNoise3, vec3(p * 0.045, 0.33)).r - 0.5);
  col *= 1.0 - 0.75 * (1.0 - smoothstep(0.0, 0.006, cx)) * step(0.47, n);
  float jt = abs(fract(s / 11.3 + 0.03 * sin(x * 1.7 + s)) - 0.5) * 11.3; col *= 1.0 - 0.6 * (1.0 - smoothstep(0.02, 0.05, abs(jt - 5.6)));
  vec2 pc = floor(vec2(x / 2.3, s / 7.0)); float ph = fract(sin(dot(pc, vec2(12.9, 78.2))) * 43758.5); if (ph > 0.93) col *= 0.62;
  float paintWear = smoothstep(0.18, 0.42, g * 0.55 + m * 0.5);
  float lines = 0.0; vec3 lc = vec3(0.0);
  if (kind == 0) {
    float dash = step(fract(s / 12.0), 0.28); float pass = step(0.5, fract(s / 720.0));
    float yl = max(aaL(x - 0.17, 0.055) * mix(dash, 1.0, pass), aaL(x + 0.17, 0.055)); 
    float wl = aaL(abs(x) - (hw - 0.55), 0.06);
    lc = mix(vec3(0.62, 0.40, 0.055), vec3(0.62, 0.61, 0.57), step(0.5, wl)); lines = max(yl, wl);
  }
  col = mix(col, lc, lines * paintWear * (1.0 - cr) * 0.92);
  gR = 0.86;
}
float edge = smoothstep(hw + 0.55, hw - 0.12, abs(x) + (m - 0.5) * 0.8);
if (edge < 0.5) discard;
float dip = texture(uNoise3, vec3(p * 0.035, 0.75)).r;
gPud = uWet * smoothstep(0.50, 0.40, dip) * (kind == 1 ? 1.0 : 0.85);
col *= 1.0 - uWet * 0.42 - gPud * 0.25;
gR = mix(mix(gR, 0.42, uWet * 0.8), 0.045, gPud);
diffuseColor.rgb = col;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gR;')
      .replace('#include <normal_fragment_maps>', `
{ vec3 wn = vec3(texture(uNoise3, vec3(vW.xz * 1.3, 0.2)).r - 0.5, 0.0, texture(uNoise3, vec3(vW.xz * 1.3, 0.7)).r - 0.5) * 0.5 * (1.0 - gPud) * clamp(1.0 - length(vViewPosition) / 40.0, 0.0, 1.0);
  normal = normalize(normal + (viewMatrix * vec4(wn, 0.0)).xyz); }`);
  };
  const kindId = { highway: 0, dirt: 1, street: 2 } as const;
  const CHUNK = 60;
  const across = [-1.14, -0.72, -0.3, 0, 0.3, 0.72, 1.14];
  for (const road of land.roads.roads) {
    const ss = road.samples;
    for (let c = 0; c < ss.length - 1; c += CHUNK) {
      const end = Math.min(ss.length - 1, c + CHUNK);
      const pos: number[] = [], nor: number[] = [], att: number[] = [], idx: number[] = [];
      for (let i = c; i <= end; i++) {
        const q: RoadSample = ss[i];
        const prev = ss[Math.max(0, i - 1)];
        const next = ss[Math.min(ss.length - 1, i + 1)];
        const slope = (next.y - prev.y) / Math.max(1, next.s - prev.s);
        for (const a of across) {
          const off = a * road.half;
          pos.push(q.x - q.tz * off, q.y + 0.1 + road.order * 0.004 * (road.kind === 'street' ? 0 : 1) - Math.abs(a) ** 2 * 0.05, q.z + q.tx * off);
          const nl = Math.hypot(slope, 1);
          nor.push((-q.tx * slope) / nl - q.tz * a * 0.03, 1 / nl, (-q.tz * slope) / nl + q.tx * a * 0.03);
          att.push(off, q.s, kindId[road.kind], q.cross);
        }
        if (i < end) {
          const w = across.length;
          const b = (i - c) * w;
          for (let k = 0; k < w - 1; k++) idx.push(b + k, b + k + 1, b + k + w, b + k + 1, b + k + w + 1, b + k + w);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('aRoad', new THREE.Float32BufferAttribute(att, 4));
      g.setIndex(idx);
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = true;
      m.renderOrder = 1 + road.order;
      group.add(m);
    }
  }
  return group;
}

export function buildRiver(land: Land) {
  const pos: number[] = [], idx: number[] = [];
  const rv = land.roads.river;
  rv.forEach((r, i) => {
    const a = rv[Math.max(0, i - 1)];
    const b = rv[Math.min(rv.length - 1, i + 1)];
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    const tx = (b.x - a.x) / l;
    const tz = (b.z - a.z) / l;
    // Smooth the water level so it never climbs a hill.
    let y = 0;
    let c = 0;
    for (let k = -14; k <= 14; k++) {
      const q = rv[i + k];
      if (q) {
        y += land.riverY(q.x, q.z);
        c++;
      }
    }
    y = y / c - 0.25;
    const w = r.w * 1.55;
    pos.push(r.x - tz * w, y, r.z + tx * w, r.x + tz * w, y, r.z - tx * w);
    if (i) idx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ color: '#4a3a28', roughness: 0.08, metalness: 0.1, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    linkStorm(s);
    s.uniforms.uNoise3 = U.uNoise3;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nprecision highp sampler3D; uniform sampler3D uNoise3; uniform float uTime; varying vec3 vW;')
      .replace('#include <normal_fragment_maps>', `{ vec2 q = vW.xz; vec3 wn = vec3(texture(uNoise3, vec3(q * 0.09, uTime * 0.06)).r + 0.5 * texture(uNoise3, vec3(q * 0.33, uTime * 0.13)).r - 0.78, 0.0, texture(uNoise3, vec3(q * 0.09 + 0.5, uTime * 0.05)).r + 0.5 * texture(uNoise3, vec3(q * 0.33 + 0.5, uTime * 0.12)).r - 0.78) * 0.5; normal = normalize((viewMatrix * vec4(normalize(vec3(0.0, 1.0, 0.0) + wn), 0.0)).xyz); }`);
  };
  const mesh = new THREE.Mesh(g, m);
  mesh.receiveShadow = true;
  return mesh;
}

export type { Road };
