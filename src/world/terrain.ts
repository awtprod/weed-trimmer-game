import * as THREE from 'three';
import { clamp, hypot } from '../core/math';
import { GLSL_GRAIN, GLSL_HAIL, GLSL_STORM, hollowAt, linkStorm, U } from '../storm/shared';
import { CELL, GRID, Land } from './land';
import { GLSL_SURF, Surfaces, Tex } from './textures';
import { HALF, Road, RoadSample, WORLD } from './roads';

export const GLSL_LAND = /* glsl */ `
uniform highp sampler2D uHeight; uniform highp sampler2D uLand;
vec4 heightAt4(vec2 p){
  vec2 f = clamp((p + ${HALF.toFixed(1)}) / ${CELL.toFixed(4)}, 0.0, ${(GRID - 1.001).toFixed(3)});
  return texture(uHeight, (f + 0.5) / ${GRID.toFixed(1)});
}
vec2 heightAt(vec2 p){ return heightAt4(p).rg; }
vec4 landAt(vec2 p){ return texture(uLand, (p + ${HALF.toFixed(1)}) / ${WORLD.toFixed(1)}); }
// Every pass of a planter or a combine comes out a little lighter or darker than the next, and so does every row in it. row: metres across them; wide: how wide one is; px: how much of
// that a pixel covers, for they go before they get too thin to draw. -0.5 to 0.5.
float strip(float row, float wide, float px){ return (fract(sin(floor(row / wide) * 12.9898) * 43758.5453) - 0.5) * (1.0 - smoothstep(0.3, 0.8, px / wide)); }
// The two together for a crop: 1 wheat, 2 corn, 3 turned soil, 4 stubble.
float rows(int t, float row, float px){ return 1.0 + (t == 1 ? 0.16 * strip(row, 12.0, px) : t == 2 ? 0.2 * strip(row, 9.5, px) + 0.16 * strip(row, 0.95, px) : t == 3 ? 0.13 * strip(row, 8.8, px) : t == 4 ? 0.12 * strip(row, 7.0, px) : 0.0); }
`;

/** Cells across one ring, and slices round it. */
const N = 96, SLICES = 48;
/** Half the width of the middle of the finest grid, which is always drawn, in cells. */
const CORE = 14;
const _c = new THREE.Vector3();
const _corners = new Float64Array(8);
const _aheadOut: [number, number] = [0, SLICES];
/** Nested grids that follow the camera, each ring twice as coarse, with heights read from a texture. */
export class TerrainMesh {
  readonly group = new THREE.Group();
  private rings: { mesh: THREE.Mesh; cell: number; /** Where each slice starts among the triangles, twice round. */ from: number[] }[] = [];

  constructor(land: Land, surf: Surfaces, low = false) {
    const levels = 6;
    const gridN = low ? 64 : N;
    const core = low ? 10 : CORE;
    for (let l = 0; l < levels; l++) {
      const cell = CELL * 2 ** l;
      const mat = this.material(land, surf, cell, gridN, low);
      const from: number[] = [];
      const m = new THREE.Mesh(TerrainMesh.ring(l > 0, gridN, core, from), mat);
      if (!l) m.add(new THREE.Mesh(TerrainMesh.ring(false, gridN, core), mat));
      for (const o of [m, ...(m.children as THREE.Mesh[])]) {
        o.frustumCulled = false;
        o.receiveShadow = true;
        o.renderOrder = 5; // last, so everything standing on it hides it first
      }
      m.scale.set(cell, 1, cell);
      this.rings.push({ mesh: m, cell, from });
      this.group.add(m);
    }
  }

  /** One grid, cut into slices like a cake if `from` is given, so that only the slices ahead need drawing. Otherwise only its middle, where the camera is and slices are no use. */
  private static ring(hole: boolean, gridN: number, core: number, from?: number[]) {
    const pos = new Float32Array((gridN + 1) * (gridN + 1) * 3);
    const nor = new Float32Array((gridN + 1) * (gridN + 1) * 3);
    let k = 0;
    for (let j = 0; j <= gridN; j++)
      for (let i = 0; i <= gridN; i++) {
        pos[k] = i - gridN / 2;
        pos[k + 2] = j - gridN / 2;
        nor[k + 1] = 1;
        k += 3;
      }
    const slices: number[][] = Array.from({ length: SLICES }, () => []);
    const q = hole ? gridN / 4 : gridN / 2 - core;
    for (let j = 0; j < gridN; j++)
      for (let i = 0; i < gridN; i++) {
        const inside = hole ? i >= q + 1 && i < gridN - q - 1 && j >= q + 1 && j < gridN - q - 1 : i >= q && i < gridN - q && j >= q && j < gridN - q;
        if (inside === !!from) continue;
        const a = j * (gridN + 1) + i, turn = Math.atan2(j + 0.5 - gridN / 2, i + 0.5 - gridN / 2) / (Math.PI * 2);
        slices[Math.floor((turn < 0 ? turn + 1 : turn) * SLICES) % SLICES].push(a, a + gridN + 1, a + 1, a + 1, a + gridN + 1, a + gridN + 2);
      }
    const idx: number[] = [];
    // Twice round, so that whatever is ahead is always in one piece.
    for (const s of from ? [...slices, ...slices] : slices) {
      from?.push(idx.length);
      for (const v of s) idx.push(v);
    }
    from?.push(idx.length);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setIndex(idx);
    return g;
  }

  private material(land: Land, surf: Surfaces, cell: number, gridN: number, low: boolean) {
    const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
    m.onBeforeCompile = (s) => {
      linkStorm(s);
      s.uniforms.uHeight = { value: land.heightTex };
      s.uniforms.uLand = { value: land.landTex };
      s.uniforms.uNoise3 = U.uNoise3;
      s.uniforms.uSunDir = U.uSunDir;
      s.uniforms.uCell = { value: cell };
      s.uniforms.uSurf = { value: surf.col };
      s.uniforms.uSurfN = { value: surf.nrm };
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\n${GLSL_LAND}\nuniform float uCell; uniform vec4 uVeg; varying vec3 vW; varying float vRoad;
// Ledges too narrow for the triangles this far off are averaged into the slope, or their edges turn into saw teeth.
float smoothed(vec2 p, float c, float h){
  if (c < 6.0) return h; float s = 0.0, k = c * 0.6;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) s += heightAt(p + vec2(x, y) * k).x;
  return s / 9.0; }`)
        .replace('#include <beginnormal_vertex>', `vec3 objectNormal = vec3(0.0, 1.0, 0.0);`)
        .replace('#include <begin_vertex>', `
vec2 gp = position.xz; vec2 e = abs(gp) / ${(gridN / 2).toFixed(1)};
float mk = smoothstep(0.78, 0.96, max(e.x, e.y));
gp -= fract(gp * 0.5) * 2.0 * mk;
vec2 wp = gp * uCell + modelMatrix[3].xz;
vec2 hr = heightAt(wp);
if (uVeg.z > 0.01 && uCell * 2.0 > 6.0 && hr.y > 34.0) hr.x = mix(hr.x, mix(smoothed(wp, uCell, hr.x), smoothed(wp, uCell * 2.0, hr.x), mk), smoothstep(34.0, 58.0, hr.y));
vec3 transformed = vec3(gp.x, hr.x, gp.y);
vW = vec3(wp.x, hr.x, wp.y); vRoad = hr.y;`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\nprecision highp sampler3D;\n${GLSL_LAND}\n${GLSL_STORM}\n${GLSL_SURF}
${GLSL_HAIL}
uniform sampler3D uNoise3; ${GLSL_GRAIN}
 uniform float uWet; uniform vec3 uPal[23]; uniform vec4 uVeg; varying vec3 vW; varying float vRoad; float gRough; float gPud; vec3 gN; vec2 gFar = vec2(0.0); uniform vec3 uSunDir;
vec2 gdx, gdy; const mat2 TURN = mat2(0.79, 0.61, -0.61, 0.79);
// Two rotated samples at unrelated scales break up the repeat. Only fetched where the layer shows.
void lay(vec2 p, float L, float sc, float k, bool dual, out vec3 c, out vec4 nr){
  if (!dual){ c = sColG(p / sc, L, gdx / sc, gdy / sc); nr = sNrmG(p / sc, L, gdx / sc, gdy / sc); return; }
  float s2 = sc * 1.37; vec2 u = p / sc, q = TURN * p / s2; float w = smoothstep(0.38, 0.62, k); c = vec3(0.0); nr = vec4(0.0);
  if (w < 0.99){ c += sColG(u, L, gdx / sc, gdy / sc) * (1.0 - w); nr += sNrmG(u, L, gdx / sc, gdy / sc) * (1.0 - w); }
  if (w > 0.01){ vec2 a = TURN * gdx / s2, b = TURN * gdy / s2; c += sColG(q, L, a, b) * w; vec4 n = sNrmG(q, L, a, b); n.xy = n.xy * TURN; nr += n * w; } }
vec3 fieldCol(int t, vec2 p, float dir, float n, float n2, float fine, float dist){
  float row = dir > 0.5 ? p.x : p.y, px = fwidth(row), own = rows(t, row, px);
  float near = clamp(1.0 - dist / 160.0, 0.0, 1.0);
  if (t == 0) return mix(uPal[0], uPal[1], n2) * (0.65 + 0.6 * fine);
  if (t == 1) return own * mix(uPal[2], uPal[3], n) * (0.7 + 0.45 * fine) * (1.0 - 0.22 * near * step(0.5, fract(row / 0.9)));
  if (t == 2) return own * mix(uPal[4], uPal[5], n) * (0.6 + 0.6 * fine) * mix(0.72 + 0.38 * smoothstep(0.2, 0.5, abs(fract(row / 0.95) - 0.5)), 0.85, smoothstep(0.25, 0.7, px / 0.95));
  if (t == 3) { float f = abs(fract(row / 1.1) - 0.5) * 2.0; return own * mix(uPal[6], uPal[7], mix(0.5, f, (0.35 + 0.65 * near) * (1.0 - smoothstep(0.3, 0.8, px / 1.1)))) * (0.65 + 0.55 * fine); }
  if (t == 4) return own * mix(uPal[8], uPal[9], n) * (0.7 + 0.5 * fine) * (0.86 + 0.2 * step(0.5, fract(row / 7.0)));
  // Mown once, then left: dead thatch showing through the green.
  return mix(mix(uPal[10], uPal[11], n), uPal[12], 0.7 * smoothstep(0.42, 0.72, fine * 0.65 + n * 0.45)) * (0.72 + 0.5 * fine);
}`)
        .replace('#include <map_fragment>', `
float dist = length(vViewPosition);
vec2 p = vW.xz; grainFor(p);
float n = grainN(p, 0.0061, 0.1).r;
float n2 = grainN(p, 0.00093, 0.6).r;
float fine = grainN(p, 0.13, 0.3).r;
float vfine = 0.5;
if (dist < 60.0) {
  vfine = grainN(p, 0.71, 0.8).g;
  fine = mix(fine, vfine, 0.4 * (1.0 - dist / 60.0));
}
vec2 wob = (vec2(n, grainN(p, 0.031, 0.45).r) - 0.5) * 11.0;
// Fields meet in a ragged fringe, not along a line.
if (dist < 224.0) wob += (vec2(vfine, grainN(p, 0.37, 0.05).r) - 0.5) * 4.6 * clamp(1.4 - dist / 160.0, 0.0, 1.0);
vec4 ld = landAt(p + wob);
int ty = int(ld.r * 255.0 + 0.5);
vec3 col = fieldCol(ty, p, ld.a, n, n2, mix(0.5, fine, 0.35), dist);
// Photo ground under the crop colour: a main layer, and bare earth or weeds showing through by height.
float LA = ty == 1 || ty == 3 || ty == 4 ? ${Tex.Soil}.0 : ty == 2 ? ${Tex.Dirt}.0 : ty == 0 ? ${Tex.Weeds}.0 : ${Tex.Grass}.0;
float LB = ty == 1 || ty == 4 ? ${Tex.Dirt}.0 : ty == 3 ? ${Tex.Dirt}.0 : ty == 0 ? ${Tex.Grass}.0 : ${Tex.Weeds}.0;
gdx = dFdx(p); gdy = dFdy(p); bool det = dist < ${low ? '80.0' : '140.0'}; bool dual = ${low ? 'false' : 'dist < 65.0'};
float k1 = dual ? grainN(p, 0.047, 0.22).r : 0.5;
vec3 pc = vec3(1.0), t3; vec4 pn = vec4(0.0, 0.0, 0.6, 0.5), t4;
if (det) { lay(p, LA, 2.7, k1, dual, pc, pn); float m0 = fine * 0.55 + n * 0.45; if (m0 > 0.36) { lay(p + 7.3, LB, 2.3, k1, dual, t3, t4); float mb = smoothstep(0.42, 0.6, m0 + (t4.w - pn.w) * 0.22); pc = mix(pc, t3, mb); pn = mix(pn, t4, mb); } float df = smoothstep(${low ? '52.0, 80.0' : '95.0, 140.0'}, dist); pc = mix(pc, vec3(1.0), df); }
// No two fields are quite the same colour, even with the same thing growing in them.
if (ty != 5) col *= mix(vec3(0.76, 0.84, 0.78), vec3(1.2, 1.08, 0.96), mod(ld.a * 255.0, 128.0) / 120.0);
// Wheels have gone the same way through the wheat every time it was sprayed.
if (ty == 1) { float rw = ld.a > 0.5 ? p.x : p.y, fw = max(length(gdx), length(gdy)) + 0.05, t = abs(abs(mod(rw, 21.0) - 10.5) - 1.0); col = mix(col, uPal[13] * 0.8, (1.0 - smoothstep(0.32 - fw, 0.32 + fw, t)) * min(1.0, 0.5 / fw) * 0.8); }
// Cattle walk in single file.
if (ty == 0 && dist > 30.0) { float tr = abs(grainN(p, 0.0057, 0.37).r - 0.5); col = mix(col, mix(uPal[13], uPal[14], fine) * 0.85, smoothstep(0.0075, 0.003, tr) * smoothstep(30.0, 80.0, dist) * smoothstep(700.0, 300.0, dist) * 0.75 * smoothstep(0.4, 0.55, n)); }
col *= mix(vec3(1.0), pc, 0.9);
float lawn = ty == 5 ? smoothstep(0.05, 0.1, ld.g) * (1.0 - smoothstep(0.2, 0.3, ld.g)) * smoothstep(2.0, 4.0, vRoad) : 0.0;
// Between standing plants the ground is in their shade. Further off, ground and grass are one colour.
if (ty != 3 && ty != 4) col *= mix(vec3(0.60, 0.56, 0.48), vec3(1.0), max(smoothstep(35.0, 100.0, dist), smoothstep(4.5, 1.0, vRoad)));
col = mix(col, uPal[22] * vec3(0.62, 0.80, 0.58) * (0.6 + 0.65 * fine) * mix(vec3(1.0), pc, 0.45), lawn * 0.85);
vec3 dc = vec3(1.0); vec4 dn = vec4(0.0, 0.0, 0.6, 0.5); if (det && (uVeg.z > 0.01 || ld.b > 0.2 || ld.g > 0.01 || uTR.w > 0.0 && length(p - uTPos.xz) < uTR.x * 3.0 + 40.0)) lay(p, ${Tex.Dirt}.0, 3.1, k1, dual, dc, dn);
vec3 dirtC = mix(uPal[13], uPal[14], fine) * dc;
float d1 = smoothstep(0.55, 0.95, ld.b + (fine - 0.5) * 0.5 + (dn.w - 0.5) * 0.2), d2 = clamp(ld.g * 1.4 * (0.5 + fine), 0.0, 1.0) * (1.0 - lawn);
col = mix(col, dirtC * 0.72, d1);
col = mix(col, dirtC * 1.05 + 0.03, d2);
pn = mix(pn, dn, max(d1, d2));
// Where it is too steep for grass the rock shows, in bands.
if (uVeg.z > 0.01){
  float stp = length(heightAt4(p).zw), rk = uVeg.z * smoothstep(uVeg.w, uVeg.w + 0.22, stp + (fine - 0.5) * 0.28 + (n - 0.5) * 0.2);
  if (rk > 0.01){
    float by = vW.y + (n - 0.5) * 5.0, b1 = texture(uNoise3, vec3(0.31, by * 0.041, 0.7)).r, b2 = texture(uNoise3, vec3(0.77, by * 0.17, 0.2)).r, gul = texture(uNoise3, vec3(p * 0.055, by * 0.012)).r;
    vec3 rc = mix(uPal[15], uPal[16], smoothstep(0.36, 0.62, b1 * 0.62 + b2 * 0.38)); // Hard beds stand out as ledges: a lit lip, and a line of shade under it.
    float bed = by * 0.23 + b2 * 1.3 + gul * 0.35, fb1 = fract(bed), bw = clamp(fwidth(bed) * 1.5, 0.0, 1.0); rc *= mix(1.0, mix(0.60, 1.06, smoothstep(0.0, 0.16 + bw, fb1)) + 0.22 * smoothstep(0.80 - bw, 0.97, fb1), (1.0 - smoothstep(0.3, 0.8, bw)) * smoothstep(0.36, 0.52, gul * 0.6 + b1 * 0.4) * smoothstep(uVeg.w + 0.08, uVeg.w + 0.32, stp));
    rc *= (0.72 + 0.5 * smoothstep(0.35, 0.62, gul)) * (0.78 + 0.4 * fine) * mix(vec3(1.0), dc, det ? 0.6 : 0.0);
    col = mix(col, rc, rk); pn = mix(pn, dn, rk);
  }
}
vec3 gc = vec3(1.0); vec4 gn = vec4(0.0, 0.0, 0.6, 0.5); if (det && vRoad < 5.0) lay(p, ${Tex.Gravel}.0, 2.1, k1, dual, gc, gn);
float sh = 1.0 - smoothstep(0.2, 2.6, vRoad + (fine - 0.5) * 2.4 + (0.5 - gn.w) * 1.1);
col = mix(col, vec3(0.27, 0.232, 0.19) * gc * (0.55 + 0.5 * gc), sh); pn = mix(pn, gn, sh);
// Ground scoured by the vortex.
float scour = (1.0 - smoothstep(0.5, 1.25, length(p - uTPos.xz) / (uTR.x * 1.5 + 14.0) + (n - 0.5))) * uTR.w;
col = mix(col, dirtC * 0.7, scour * 0.85); pn = mix(pn, dn, scour);
float low = smoothstep(0.62, 0.3, n) ;
col = mix(vec3(dot(col, vec3(0.3, 0.6, 0.1))), col, ty == 5 ? 0.7 : 0.84);
float tuft = grainN(p, 0.024, 0.52).r, clump = grainN(p, 0.09, 0.13).r;
col *= 0.62 + 0.42 * smoothstep(0.3, 0.68, tuft) + 0.36 * smoothstep(0.3, 0.7, clump) * (1.0 - 0.6 * sh);
col = mix(col, col * vec3(1.22, 1.06, 0.78), smoothstep(0.45, 0.7, grainN(p, 0.0031, 0.9).r) * 0.7);
// Past where the photographs give out, ground that is not smooth still has a lit side and a shaded one: told from how the noise already read here changes from dot to dot.
float rel = smoothstep(35.0, 100.0, dist) * smoothstep(1500.0, 500.0, dist) * (1.0 - sh);
{ float det2 = gdx.x * gdy.y - gdx.y * gdy.x, h = tuft * 2.6 + clump * 1.5 + n * 5.0, hx = dFdx(h), hy = dFdy(h);
  if (rel > 0.0 && abs(det2) > 1e-6) { vec2 g = clamp(vec2(hx * gdy.y - hy * gdx.y, hy * gdx.x - hx * gdy.x) / det2, vec2(-0.6), vec2(0.6)) * rel; gFar = g; col *= clamp(1.0 - 1.1 * dot(g, normalize(uSunDir.xz)), 0.6, 1.4); } }
// Rain stands in the ditch, and it is damp there on any day.
float dit = vRoad > 5.0 && vRoad < 12.0 && max(abs(p.x), abs(p.y)) > 290.0 ? smoothstep(5.0, 7.2, vRoad) * smoothstep(12.0, 8.6, vRoad) * smoothstep(0.44, 0.56, grainN(p, 0.0071, 0.28).r) : 0.0;
col *= 1.0 - 0.35 * dit;
float puddle = uWet * low * smoothstep(0.75, 0.55, fine + (pn.w - 0.45) * 0.35); puddle = max(puddle, dit * smoothstep(0.62, 0.44, fine * 0.7 + clump * 0.3 - 0.12 * uWet) * clamp(uWet * 1.25 - 0.1, 0.0, 1.0)); gPud = puddle; gN = vec3(pn.x, 0.0, pn.y);
col *= 1.0 - 0.38 * uWet;
float ice = hailOn(p, max(length(gdx), length(gdy)), 0.45 + 1.1 * smoothstep(0.35, 0.65, fine * 0.5 + clump * 0.5)); col = mix(col, vec3(0.60, 0.64, 0.66) * min(ice * 1.6, 1.0), clamp(ice * 1.4, 0.0, 0.95)); puddle *= 1.0 - ice; gPud = puddle;
gRough = mix(0.98 - 0.25 * uWet * pn.z, 0.08, puddle * 0.85);
diffuseColor.rgb = col;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
        .replace('#include <normal_fragment_begin>', `
vec2 sl = heightAt4(vW.xz).zw;
vec3 wn = normalize(vec3(sl.x, 1.0, sl.y));
float bf = clamp(1.0 - dist / ${low ? '65.0' : '110.0'}, 0.0, 1.0) * (1.0 - puddle);
wn = normalize(wn + gN * 1.15 * bf + vec3(-gFar.x, 0.0, -gFar.y) * 0.7);
vec3 normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz); vec3 nonPerturbedNormal = normal;`)
        .replace('#include <normal_fragment_maps>', '')
        .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = 1.0 + gPud * 0.3;');
    };
    m.customProgramCacheKey = () => (low ? 'terrain-low' : 'terrain');
    return m;
  }

  update(cam: THREE.Vector3, frustum?: THREE.Frustum) {
    const ahead = frustum && this.ahead(frustum);
    const i = ahead ? ahead[0] : 0, n = ahead ? ahead[1] : SLICES;
    for (let k = 0; k < this.rings.length; k++) {
      const r = this.rings[k], s = r.cell * 2;
      r.mesh.position.set(Math.round(cam.x / s) * s, 0, Math.round(cam.z / s) * s);
      r.mesh.geometry.setDrawRange(r.from[i], r.from[i + n] - r.from[i]);
    }
  }
  /** Which slices can be in view: the first one and how many. Nothing if the ground right below or the sky right above is in view, because then it is all of them. */
  private ahead({ planes: p }: THREE.Frustum): [number, number] | undefined {
    let allPos = true, allNeg = true;
    for (let i = 0; i < 4; i++) {
      const y = p[i].normal.y;
      if (y < 0) allPos = false;
      if (y > 0) allNeg = false;
    }
    if (allPos || allNeg) return;
    // The four corners of the view, by the compass. The right side is 0, the left 1, the bottom 2 and the top 3.
    let sx = 0, sz = 0, ci = 0;
    for (let a = 0; a < 2; a++) {
      for (let b = 2; b < 4; b++) {
        _c.crossVectors(p[a].normal, p[b].normal);
        const flip = _c.dot(p[1 - a].normal) < 0 ? -1 : 1;
        const x = _c.x * flip, z = _c.z * flip, inv = 1 / (hypot(x, z) || 1);
        _corners[ci++] = x;
        _corners[ci++] = z;
        sx += x * inv;
        sz += z * inv;
      }
    }
    const mid = Math.atan2(sz, sx);
    let lo = 0, hi = 0;
    for (let k = 0; k < 8; k += 2) {
      const ang = Math.atan2(_corners[k + 1], _corners[k]) - mid;
      const d = Math.atan2(Math.sin(ang), Math.cos(ang));
      if (d < lo) lo = d;
      if (d > hi) hi = d;
    }
    // The camera is up to a cell and a half off the middle, and points slide over by a cell where one ring hands over to the next: at the hole's edge that is 9 degrees.
    const step = (Math.PI * 2) / SLICES, a = Math.floor((mid + lo - 0.16) / step), n = Math.ceil((mid + hi + 0.16) / step) - a;
    if (n >= SLICES) return;
    _aheadOut[0] = ((a % SLICES) + SLICES) % SLICES;
    _aheadOut[1] = n;
    return _aheadOut;
  }
}

/** Where the wheel tracks of a dirt road wander to, metres off its middle, and how the surface is worn: ruts, a loose crown and banks of gravel at the sides. */
export const trackAt = (s: number) => 0.26 * Math.sin(s * 0.047) + 0.13 * Math.sin(s * 0.131 + 1.7);
export function wornAt(x: number, s: number) {
  const q = Math.abs(x - trackAt(s)), g = (v: number) => Math.exp(-v * v);
  return -0.055 * g((q - 0.95) * 2.7) + 0.05 * g(q * 1.9) + 0.035 * g((q - 2.0) * 1.9) + 0.095 * g((Math.abs(x) - 3.25) * 2.1);
}
/** How much water stands in a puddle at a spot on a road, 0..1, as its shader has it. */
export function puddleAt(land: Land, x: number, z: number) {
  const q = U.uWet.value > 0.05 && land.roads.nearest(x, z, 5);
  if (!q) return 0;
  const e = (v: number) => Math.exp(-v * v), dirt = q.road.kind === 'dirt', t = Math.abs(q.side - trackAt(q.s)), a = Math.abs(q.side), sag = land.roads.sag(q.road, Math.round((q.s / q.road.length) * (q.road.samples.length - 1)));
  const low = dirt ? 0.16 * (0.55 * e((t - 0.95) * 2.7) - 0.5 * e(t * 1.9) - 0.5 * e((a - 3.25) * 1.7)) : 0.055 * e((Math.abs(a - 2.1) - 0.85) * 2.2), k = clamp((0.5 - (hollowAt(x * 0.035, z * 0.035) - 0.09 * sag - low)) / 0.1, 0, 1);
  return U.uWet.value * k * k * (3 - 2 * k);
}
const GLSL_WORN = /* glsl */ `
float sq(float v){ return v * v; }
float trackAt(float s){ return 0.26 * sin(s * 0.047) + 0.13 * sin(s * 0.131 + 1.7); }
vec2 h2r(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5); }
// Fine relief on top of the shaped ribbon, metres: washboard and tread prints in the tracks, potholes, pebbles heaped up between. bare is how packed the ground is here.
float relief(vec2 q, float bad, out float bare, out float hole){
  float x = q.x, s = q.y, t = abs(x - trackAt(s)), rut = exp(-sq((t - 0.95) * 2.7)); bare = rut;
  float h = 0.013 * sin(s * 8.6 + 0.8 * sin(x * 1.7)) * rut * bad; // washboard, about 70 cm apart
  // Tread blocks where tyres went last.
  float in1 = smoothstep(0.17, 0.12, abs(t - 0.95 - 0.05 * sin(s * 0.21))), c = abs(fract(s * 5.2 + abs(t - 0.95) * 4.0) - 0.5); in1 *= 0.25 + 0.75 * smoothstep(-0.5, 0.5, sin(s * 0.037 + sign(x - trackAt(s)) * 0.8) + 0.6 * sin(s * 0.013)); h -= in1 * (0.006 + 0.010 * smoothstep(0.18, 0.3, c));
  hole = 0.0; vec2 g = vec2(x * 0.42, s * 0.30), i = floor(g);
  for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++){ vec2 o = i + vec2(a, b), r = h2r(o); if (r.x > 0.30 + 0.25 * bad) continue; vec2 d = (o + 0.25 + 0.5 * h2r(o + 7.0) - g) / vec2(0.42, 0.30); float R = 0.16 + 0.42 * r.y * r.y, e = length(d * vec2(1.0, 0.8)) / R; e *= 1.0 + 0.13 * sin(2.0 * atan(d.y, d.x + 1e-4) + r.x * 40.0) + 0.07 * sin(5.0 * atan(d.y, d.x + 1e-4) + r.y * 40.0); hole = max(hole, smoothstep(1.0, 0.5, e)); h += 0.016 * exp(-sq((e - 1.1) * 6.0)); }
  return h - 0.06 * hole;
}
`;

/** Road ribbons with painted lines, cracks, patches, tyre polish and puddles in the shader. */
export function buildRoads(land: Land, surf: Surfaces, low = false) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  mat.customProgramCacheKey = () => (low ? 'road-low' : 'road');
  mat.onBeforeCompile = (s) => {
    linkStorm(s);
    s.uniforms.uSunDir = U.uSunDir;
    s.uniforms.uNoise3 = U.uNoise3;
    s.uniforms.uSurf = { value: surf.col };
    s.uniforms.uSurfN = { value: surf.nrm };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aRoad; attribute float aSag; varying vec4 vRoad; varying vec3 vW; varying float vSag;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = aRoad; vW = position; vSag = aSag;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nprecision highp sampler3D; uniform sampler3D uNoise3; ${GLSL_GRAIN}
 uniform float uWet; uniform vec3 uPal[23]; varying vec4 vRoad; varying vec3 vW; varying float vSag; float gR; float gPud; vec2 gNx; uniform vec3 uSunDir;
${GLSL_SURF}
${GLSL_HAIL}
${GLSL_WORN}
float crkE(vec2 p){ // how far from the edges of warped cells
  vec2 i = floor(p), f = fract(p); float a = 9.0, b = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){ vec2 g = vec2(x, y); vec2 o = fract(sin(vec2(dot(i + g, vec2(127.1, 311.7)), dot(i + g, vec2(269.5, 183.3)))) * 43758.5); float d = length(g + o - f); if (d < a){ b = a; a = d; } else b = min(b, d); }
  return b - a; }
float crk(vec2 p, float w){ float e = crkE(p); return 1.0 - smoothstep(w, w + fwidth(e) + 0.01, e); }
// The share of a pixel that a stripe w metres to either side of d = 0 takes up, f being how wide a pixel is there.
float bar(float d, float w, float f){ return clamp((min(d + 0.5 * f, w) - max(d - 0.5 * f, -w)) / f, 0.0, 1.0); }
// Two tyres that left something behind, on one stretch in so many: how strong it is here. L: how long such a stretch is, k: the share of them that have any.
float tracks(float x, float s, float L, float k, float seed, float w, float f, out float t){
  float u = s / L, b = floor(u); vec2 h = h2r(vec2(b, seed)), q = h2r(vec2(b, seed + 5.4)); t = ((u - b) * L - 0.12 * L) / (L * (0.2 + 0.5 * h.y));
  if (h.x > k || t < 0.0 || t > 1.0) return 0.0;
  return bar(abs(x - (q.x > 0.5 ? 2.1 : -2.1) - (q.y - 0.5) * 1.3 - (h.y - 0.5) * 3.4 * t * t) - 0.76, w, f); }
float aaL(float d, float w){ float f = fwidth(d) + 1e-4; return 1.0 - smoothstep(w - f, w + f, abs(d)); }`)
      .replace('#include <map_fragment>', `
float x = vRoad.x, s = vRoad.y; int kind = int(floor(vRoad.z + 0.5)); float cr = vRoad.w;
float hw = kind == 0 ? 4.6 : 3.6;
vec2 p = vW.xz; grainFor(p);
float m = grainN(p, 0.16, 0.9).r;
float edge = smoothstep(hw + 0.55, hw - 0.12, abs(x) + (m - 0.5) * (kind == 1 ? 1.5 : 0.8) + (kind == 1 ? (grainN(p, 0.7, 0.3).r - 0.5) * 0.7 : 0.0));
if (edge < 0.5) discard;
float rdist = length(vViewPosition);
float n = grainN(p, 0.021, 0.2).r, g = grainN(p, 1.9, 0.6).g;
vec3 col; float L0 = kind == 1 ? ${Tex.Dirt}.0 : ${Tex.Asphalt}.0; float ts = kind == 1 ? 2.9 : 2.3;
${low ? `vec3 tc = sCol(p / ts, L0); vec4 tn = sNrm(p / ts, L0);` : `vec2 q2 = mat2(0.79, 0.61, -0.61, 0.79) * p / (ts * 1.41); float tw = smoothstep(0.4, 0.6, m);
// Two pictures at unrelated scales, but only where both show.
vec3 tc = vec3(0.0); vec4 tn = vec4(0.0); { vec2 a = dFdx(p) / ts, b = dFdy(p) / ts; const mat2 M = mat2(0.79, 0.61, -0.61, 0.79);
  if (tw < 0.99) { tc += sColG(p / ts, L0, a, b) * (1.0 - tw); tn += sNrmG(p / ts, L0, a, b) * (1.0 - tw); }
  if (tw > 0.01) { vec2 c = M * a / 1.41, d = M * b / 1.41; tc += sColG(q2, L0, c, d) * tw; tn += sNrmG(q2, L0, c, d) * tw; } }`} gNx = tn.xy * (kind == 1 ? 1.0 : 0.7);
float low = 0.0, ruts = 0.0;
if (kind == 1) {
  float big = grainN(p, 0.0083, 0.37).r, mid = grainN(p, 0.055, 0.66).r, bad = smoothstep(0.42, 0.6, big + (mid - 0.5) * 0.4), bare, hole, t2 = abs(x - trackAt(s));
  float crown = exp(-sq(t2 * 1.9)), bank = exp(-sq((abs(x) - 3.25) * 1.7));
  // How loose it is: thick in the middle and at the sides, scattered elsewhere, swept clean by tyres.
  float close = smoothstep(${low ? '22.0, 6.0' : '50.0, 10.0'}, rdist), h0 = 0.0; bare = exp(-sq((t2 - 0.95) * 2.7)); hole = 0.0;
  vec2 slopeW = vec2(0.0);
  if (rdist < ${low ? '22.0' : '50.0'}){
    h0 = relief(vec2(x, s), bad, bare, hole);
    vec2 dpx = dFdx(p), dpy = dFdy(p); float det = dpx.x * dpy.y - dpx.y * dpy.x;
    if (abs(det) > 1e-6) {
      float dhx = dFdx(h0), dhy = dFdy(h0);
      slopeW = clamp(vec2(dhx * dpy.y - dhy * dpx.y, dhy * dpx.x - dhx * dpy.x) / det, vec2(-1.8), vec2(1.8));
      gNx += -slopeW * 1.5 * close;
    }
  }
  float grit = clamp(0.75 * crown + 1.05 * bank + 0.5 * exp(-sq((t2 - 2.0) * 1.5)) + (mid - 0.5) * 1.3 + (n - 0.5) * 0.8 - bare * 0.75, 0.0, 1.0);
  // Red clay, darker where it stays damp, paler and smoother where it is packed.
  vec3 clay = mix(uPal[13] * 1.13, uPal[14] * 1.23, clamp(big * 0.9 + mid * 0.5 - 0.2, 0.0, 1.0));
  col = clay * mix(tc, vec3(dot(tc, vec3(0.33))), 0.3) * mix(1.0, 1.22, bare * smoothstep(0.3, 0.6, mid));
  vec2 gp = p / 1.55${low ? '' : ', gq = mat2(0.6, 0.8, -0.8, 0.6) * p / 0.83'}; vec3 gv = sCol(gp, ${Tex.Gravel}.0); vec4 gn = sNrm(gp, ${Tex.Gravel}.0);
  ${low ? '' : `if (rdist < 45.0){ float k = 0.5 * smoothstep(45.0, 20.0, rdist); vec4 g2 = sNrm(gq, ${Tex.Gravel}.0); gv = mix(gv, sCol(gq, ${Tex.Gravel}.0), k); gn = mix(gn, g2, k); }`}
  // Stones sit proud of the dirt, so they show first where they are tallest.
  float st = smoothstep(0.0, 0.22, grit * 1.15 - (1.0 - gn.w) * 0.95); 
  col = mix(col, mix(vec3(0.33, 0.27, 0.22), clay * 1.2, 0.35) * gv, st * 0.9); gNx = mix(gNx, gn.xy * 1.7 + gNx * 0.6, st);
  // Hollows gather shade and fine dark silt; the lips of ruts and holes are dusty.
  col *= 1.0 - 0.42 * hole - 0.16 * bare * (1.0 - smoothstep(0.35, 0.65, mid)) - 0.22 * exp(-sq((t2 - 0.62) * 7.0)) * close - 0.18 * exp(-sq((t2 - 1.3) * 7.0)) * close;
  col *= 0.86 + 0.28 * smoothstep(0.35, 0.65, grainN(p, 0.33, 0.12).r);
  // Even flat grey light has a side it comes from.
  { float sl = dot(-slopeW * close, normalize(uSunDir.xz)); col *= clamp(1.0 + 1.7 * sl, 0.55, 1.5); }
  // Straw and dead weeds caught on the crown and along the banks.
  float weed = (crown * smoothstep(0.50, 0.66, mid + (g - 0.5) * 0.5) + 0.8 * smoothstep(3.0, 3.9, abs(x) + (m - 0.5) * 1.4)) * (0.5 + 0.5 * g); col = mix(col, mix(vec3(0.155, 0.15, 0.062), vec3(0.30, 0.245, 0.125), g) * (0.55 + 0.7 * tn.w), clamp(weed * 0.8, 0.0, 0.8));
  low = 0.55 * bare + 1.1 * hole - 0.5 * crown - 0.5 * bank;
  gR = 0.97;
} else {
  float worn = exp(-pow((abs(abs(x) - 2.1) - 0.85) * 2.2, 2.0));
  col = vec3(0.098, 0.097, 0.096) * (0.8 + 0.4 * n) * tc;
  col *= 1.0 + 0.2 * worn;
  // Oil line down the middle of each lane, then repairs and cracking.
  col *= 1.0 - 0.22 * exp(-pow((abs(x) - 2.1) * 1.6, 2.0));
  float ck = 0.0, tar = 0.0, fx = fwidth(x) + 0.004; ruts = worn;
  // Some stretches have had their cracks poured shut: wide black smooth lines that wander over the road.
  float poured = smoothstep(0.50, 0.53, grainN(p, 0.0067, 0.81).r);
  if (rdist < ${low ? '20.0' : '50.0'}) {
    vec2 wp = p + (vec2(m, grainN(p, 0.16, 0.4).r) - 0.5) * 1.6;
    float bad = smoothstep(0.52, 0.66, grainN(p, 0.012, 0.55).r + (m - 0.5) * 0.25);
    float w1 = smoothstep(0.25, 0.8, worn) * bad * 0.7;
    if (w1 > 0.01) ck += crk(wp * 2.1, 0.012) * w1;
    if (n >= 0.45 || poured > 0.0) { float e = crkE(wp * 0.13), fe = fwidth(e) + 0.002; ck += (1.0 - smoothstep(0.004, 0.014 + fe, e)) * (1.0 - poured) * step(0.45, n); tar = (1.0 - smoothstep(0.006 + 0.007 * g, 0.009 + 0.007 * g + fe, e)) * poured * smoothstep(${low ? '20.0, 12.0' : '50.0, 36.0'}, rdist); }
  }
  float jt = abs(fract(s / 13.7 + 0.012 * sin(x * 2.3 + s)) - 0.5) * 13.7, jd = abs(jt - 6.8), jw = fwidth(s) + 0.4 * fwidth(x) + 0.018; // thinner than a pixel from a few cars' lengths on, and then its share of one
  ck = max(ck, bar(jd, 0.021, jw));
  tar = max(tar, bar(jd, 0.05 + 0.03 * g, jw) * step(0.5, fract(floor(s / 13.7 + 0.5) * 0.618)) * smoothstep(0.38, 0.5, m + 0.2 * n));
  col *= 1.0 - 0.5 * clamp(ck, 0.0, 1.0) * clamp(1.0 - rdist / 60.0, 0.25, 1.0);
  vec2 pc = floor(vec2(x / 2.3, s / 7.0)); float ph = fract(sin(dot(pc, vec2(12.9, 78.2))) * 43758.5); if (ph > 0.93) col *= 0.66;
  float paintWear = smoothstep(0.2, 0.5, tn.w * 0.35 + g * 0.3 + m * 0.42) * (1.0 - 0.6 * clamp(ck, 0.0, 1.0));
  float lines = 0.0; vec3 lc = vec3(0.0);
  if (kind == 0) {
    float dash = step(fract(s / 12.0), 0.28); float pass = step(0.5, fract(s / 720.0));
    float yl = max(aaL(x - 0.17, 0.055) * mix(dash, 1.0, pass), aaL(x + 0.17, 0.055)); 
    float wl = aaL(abs(x) - (hw - 0.55), 0.06);
    lc = mix(vec3(0.62, 0.40, 0.055), vec3(0.62, 0.61, 0.57), step(0.5, wl)); lines = max(yl, wl);
  }
  // Paint wears thin sooner on some stretches than on others.
  paintWear *= mix(1.0, 0.42, smoothstep(0.48, 0.60, grainN(p, 0.0041, 0.4).r));
  col = mix(col, lc, lines * paintWear * (1.0 - cr) * 0.92);
  col = mix(col, vec3(0.017, 0.017, 0.019), 0.9 * tar);
  // Rubber where somebody braked hard or got away in a hurry, and mud off a tractor.
  float t; float rub = tracks(x, s, 61.0, 0.5, 3.7, 0.11, fx, t); rub *= smoothstep(0.0, 0.3, t) * smoothstep(1.0, 0.9, t) * smoothstep(0.30, 0.55, g * 0.5 + m * 0.5);
  float mud = kind == 0 ? tracks(x, s, 149.0, 0.55, 8.2, 0.24, fx, t) : 0.0; mud *= smoothstep(0.0, 0.05, t) * smoothstep(1.0, 0.25, t) * smoothstep(0.36, 0.56, g * 0.62 + m * 0.42 - 0.18 * t);
  col *= 1.0 - 0.6 * rub;
  // Dirt blown in from the side lies along the edge, over the line.
  float side = smoothstep(hw - 1.35, hw + 0.25, abs(x) + (m - 0.5) * 1.8 + (g - 0.5) * 0.5) * (0.25 + 0.6 * smoothstep(0.42, 0.62, n));
  col = mix(col, mix(uPal[13], uPal[14], g) * (0.55 + 0.3 * tn.w), clamp(max(side * 0.75, mud * 0.85), 0.0, 1.0));
  gR = mix(0.72 + 0.25 * tn.z, 0.46, tar);
}
float dip = uWet > 0.01 ? grainN(p, 0.035, 0.75).r : 0.5;
// It stands where the ground is low: in the ruts that wheels have worn, and wherever the road dips.
gPud = uWet * smoothstep(0.50, 0.40, dip - 0.09 * vSag - (kind == 1 ? low * 0.16 : 0.055 * ruts)) * (kind == 1 ? 1.0 : 0.85);
col *= 1.0 - uWet * 0.42 - gPud * 0.25;
gR = mix(mix(gR, 0.42, uWet * 0.8), 0.045, gPud);
{ float ice = hailOn(p, max(length(dFdx(p)), length(dFdy(p))), (0.35 + 0.9 * smoothstep(0.35, 0.65, m)) * (kind == 1 ? 1.0 : 1.0 - 0.6 * exp(-pow((abs(abs(x) - 2.1) - 0.85) * 2.2, 2.0)))); col = mix(col, vec3(0.62, 0.66, 0.68) * min(ice * 1.6, 1.0), clamp(ice * 1.4, 0.0, 0.95)); gPud *= 1.0 - ice; gR = mix(gR, 0.5, ice); }
diffuseColor.rgb = col;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gR;')
      .replace('#include <normal_fragment_maps>', `
{ float nf = clamp(1.0 - rdist / 70.0, 0.0, 1.0);
  if (nf > 0.0) { vec3 wn = vec3(gNx.x, 0.0, gNx.y) * (1.0 - gPud) * (1.0 - 0.45 * uWet) * nf;
  normal = normalize(normal + (viewMatrix * vec4(wn, 0.0)).xyz); } }`)
      // A lamp close over a wet road would burn a white hole in the picture. What it looks like in there is drawn with the reflections, see shine.ts.
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular /= 1.0 + 10.0 * reflectedLight.directSpecular;')
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = 1.0 + max(gPud, uWet * 0.42) * 0.95;');
  };
  const kindId = { highway: 0, dirt: 1, street: 2 } as const;
  const CHUNK = 60;
  const plain = [-1.14, -0.72, -0.3, 0, 0.3, 0.72, 1.14];
  // Dirt roads get enough strips across to carry their ruts and banks.
  const rough = [-4.15, -3.7, -3.25, -2.8, -2.3, -1.75, -1.4, -1.15, -0.95, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 0.95, 1.15, 1.4, 1.75, 2.3, 2.8, 3.25, 3.7, 4.15];
  for (const road of land.roads.roads) {
    const ss = road.samples, dirt = road.kind === 'dirt', across = dirt ? rough.map((v) => v / 3.6) : plain;
    for (let c = 0; c < ss.length - 1; c += CHUNK) {
      const end = Math.min(ss.length - 1, c + CHUNK);
      const pos: number[] = [], nor: number[] = [], att: number[] = [], sag: number[] = [], idx: number[] = [];
      for (let i = c; i <= end; i++) {
        const q: RoadSample = ss[i];
        const prev = ss[Math.max(0, i - 1)];
        const next = ss[Math.min(ss.length - 1, i + 1)];
        const slope = (next.y - prev.y) / Math.max(1, next.s - prev.s), low = land.roads.sag(road, i);
        for (const a of across) {
          const wob = dirt && Math.abs(a) < 0.6 ? trackAt(q.s) : 0, off = a * road.half + wob, fade = dirt ? 1 - q.cross : 0;
          const up = fade * wornAt(off, q.s), tilt = fade * (wornAt(off + 0.1, q.s) - wornAt(off - 0.1, q.s)) * 5;
          pos.push(q.x - q.tz * off, q.y + 0.1 + up + road.order * 0.004 * (road.kind === 'street' ? 0 : 1) - Math.abs(a) ** 2 * 0.05, q.z + q.tx * off);
          const nl = hypot(slope, 1);
          nor.push((-q.tx * slope) / nl - q.tz * (a * 0.03 - tilt), 1 / nl, (-q.tz * slope) / nl + q.tx * (a * 0.03 - tilt));
          sag.push(low);
          att.push(off, q.s, kindId[road.kind], q.cross);
        }
      }
      // Three goes at the same strip, one after the other: with all its ruts for close by, and twice more with fewer pieces.
      const w = across.length, last = end - c, from = [0];
      for (const [skip, step] of [[1, 1], [dirt ? 3 : 2, 1], [dirt ? 6 : 3, 2]]) {
        for (let i = 0; i < last; i += step) {
          const a = i * w, b = Math.min(last, i + step) * w;
          for (let k = 0; k < w - 1; k += skip) idx.push(a + k, a + k + skip, b + k, a + k + skip, b + k + skip, b + k);
        }
        from.push(idx.length);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('aSag', new THREE.Float32BufferAttribute(sag, 1));
      g.setAttribute('aRoad', new THREE.Float32BufferAttribute(att, 4));
      g.setIndex(idx);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat), { center: mid, radius } = g.boundingSphere!;
      m.receiveShadow = true;
      m.renderOrder = -20 + road.order;
      m.onBeforeRender = (_r, _s, cam) => {
        const e = cam.matrixWorld.elements, d = hypot(e[12] - mid.x, e[14] - mid.z) - radius, l = d < 170 ? 0 : d < 500 ? 1 : 2;
        g.setDrawRange(from[l], from[l + 1] - from[l]);
      };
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
    const l = hypot(b.x - a.x, b.z - a.z);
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
  for (const p of land.ponds) {
    const c = pos.length / 3, n = 28;
    pos.push(p.x, p.y, p.z);
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; pos.push(p.x + Math.cos(a) * p.r * 1.12, p.y, p.z + Math.sin(a) * p.r * 1.12); idx.push(c, c + 1 + ((i + 1) % n), c + 1 + i); }
  }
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
      .replace('#include <common>', `#include <common>\nprecision highp sampler3D; uniform sampler3D uNoise3; ${GLSL_STORM} varying vec3 vW;`)
      // The nearer the storm, the darker and choppier the water, until the tops of the waves are torn off it.
      .replace('#include <color_fragment>', `#include <color_fragment>
float gust = length(stormWind(vW.xz)), chop = smoothstep(7.0, 36.0, gust), foam = smoothstep(0.58, 0.68, texture(uNoise3, vec3(vW.xz * 0.11, uTime * 0.19)).r * 0.55 + texture(uNoise3, vec3(vW.xz * 0.47 + 0.3, uTime * 0.44)).r * 0.45) * smoothstep(15.0, 42.0, gust);
diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.3 * chop), vec3(0.78, 0.77, 0.73), 0.8 * foam);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = min(1.0, roughness + 0.22 * chop + 0.6 * foam);')
      .replace('#include <normal_fragment_maps>', `{ vec2 q = vW.xz; vec3 wn = (vec3(texture(uNoise3, vec3(q * 0.09, uTime * 0.06)).r + 0.5 * texture(uNoise3, vec3(q * 0.33, uTime * 0.13)).r - 0.78, 0.0, texture(uNoise3, vec3(q * 0.09 + 0.5, uTime * 0.05)).r + 0.5 * texture(uNoise3, vec3(q * 0.33 + 0.5, uTime * 0.12)).r - 0.78) * (0.5 + 0.7 * chop) + chop * 1.1 * vec3(texture(uNoise3, vec3(q * 0.61, uTime * 0.62)).r - 0.52, 0.0, texture(uNoise3, vec3(q * 0.61 + 0.5, uTime * 0.58)).r - 0.52)) / (1.0 + length(vViewPosition) * 0.035); normal = normalize((viewMatrix * vec4(normalize(vec3(0.0, 1.0, 0.0) + wn), 0.0)).xyz); }`);
  };
  const mesh = new THREE.Mesh(g, m);
  mesh.receiveShadow = true;
  return mesh;
}

export type { Road };
