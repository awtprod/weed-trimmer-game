import * as THREE from 'three';
import { clamp, hypot } from '../core/math';
import { windAt } from '../world/debris';
import type { Tree } from '../world/flora';
import { GLSL_LAND } from '../world/terrain';
import type { World } from '../world/world';
import { ALONG, DUST, RUN, TILE, TILES } from './dust';
import { U } from './shared';

/** Adds a mesh to the effects: its points, how they are moved and coloured, and what those shaders need beyond the storm itself. */
export type Make = (geo: THREE.BufferGeometry, vs: string, fs: string, extra: Record<string, THREE.IUniform>) => THREE.Mesh;

/** Trees that leaves are streaming off at one time. */
const CROWNS = 14;
const _w = new THREE.Vector3();

/**
 * What the wind drives along close to the ground, from about 15 m/s: dust and spray in thin fast snakes over road and field (dust.ts draws those), leaves, straw and paper, and
 * the leaves it strips off trees. Without it the ground beside a tornado looks like that of any other day.
 */
export class Blown {
  private readonly bits: THREE.Mesh;
  private readonly torn: THREE.Mesh;
  /** For each square its wind: which way, and how hard. A square keeps its place in the picture however the camera moves. */
  private readonly air = new Float32Array(TILES * TILES * 4);
  private readonly map: THREE.DataTexture;
  /** How high the ground is. Another one in every place, so it is looked up each frame. */
  private readonly uHeight = { value: null as THREE.Texture | null };
  private readonly uCrown = { value: Array.from({ length: CROWNS }, () => new THREE.Vector4()) };
  private readonly uSpread = { value: new Float32Array(CROWNS) };
  private readonly crowns: (Tree | undefined)[] = Array.from({ length: CROWNS });
  private turn = 0;
  private hard = 0;
  private from = new THREE.Vector2(1e9, 0);

  /** `uDrift` is how far the wind at the camera has carried things since the start. */
  constructor(mk: Make, quads: (n: number, seed: number) => THREE.BufferGeometry, private world: World, density: number, uDrift: THREE.IUniform, uVel: THREE.IUniform) {
    DUST.uAir.value = this.map = new THREE.DataTexture(this.air, TILES, TILES, THREE.RGBAFormat, THREE.FloatType);
    this.map.needsUpdate = true;
    DUST.uGone.value = uDrift.value[1];
    const land = { uHeight: this.uHeight, uLand: { value: null } };

    /** Straw, leaves and scraps have the same outline wherever they come from. vKind: 0 straw, 1 leaf, 2 scrap. */
    const flat3 = `flat varying float vKind; flat varying float vTone; flat varying float vSmear; varying vec2 vPx;`, shape = `${flat3}
void main(){ if (vA < 0.02 || vZ < sceneZ()) discard; vec2 e = (1.0 - abs(vQ)) * vPx; float k = min(e.x, e.y); vec3 c = mix(vec3(0.42, 0.33, 0.16), vec3(0.34, 0.31, 0.13), vTone);
  if (vKind > 1.5) { // Torn paper, foam and shingle: no two alike all round, torn in big bites and small ones, and crumpled.
    float an = atan(vQ.y, vQ.x), q = vTone * 40.0, box = 0.9 / max(max(abs(cos(an)), abs(sin(an))), 0.8), R = box * (0.8 + 0.11 * sin(an * 2.0 + q) + 0.08 * sin(an * 3.0 + q * 1.7) + 0.05 * sin(an * 7.0 + q * 2.9) + 0.035 * sin(an * 13.0 + q * 5.3) + 0.02 * sin(an * 29.0 + q * 3.1)), r = length(vQ); if (r > R) discard; k = (R - r) * min(vPx.x, vPx.y);
    float fold = sin(vQ.x * 2.6 + vQ.y * 1.7 + q) + 0.6 * sin(vQ.y * 4.3 - vQ.x * 2.2 + q * 2.0) + 0.3 * sin(vQ.x * 9.0 + vQ.y * 7.0 + q);
    c = (vTone < 0.45 ? vec3(0.56, 0.54, 0.49) : vTone < 0.7 ? vec3(0.55, 0.38, 0.35) : vTone < 0.86 ? vec3(0.10, 0.095, 0.09) : vec3(0.36, 0.27, 0.17)) * (0.78 + 0.17 * fold);
  } else if (vKind > 0.5) { // A leaf: pointed at both ends, a pale rib down the middle, one half in shade.
    float w = (1.0 - vQ.x * vQ.x) * (0.75 + 0.25 * vQ.x), y = abs(vQ.y); if (y > w) discard; k = (w - y) * vPx.y; c = mix(mix(vec3(0.10, 0.135, 0.045), vec3(0.17, 0.2, 0.08), fract(vTone * 7.0)), vec3(0.27, 0.17, 0.06), step(0.8, vTone)) * (vQ.y > 0.0 ? 1.0 : 0.68) * (0.85 + 0.3 * sin(vQ.x * 22.0 + y * 9.0)); c = mix(c, vec3(0.3, 0.3, 0.15), 1.0 - smoothstep(0.04, 0.12, y)); }
  // The faster it goes by, the less of an outline it has.
  gl_FragColor = vec4(c * (0.06 + uCloudLight * 2.4), min(vA, 1.0) * min(k, 1.0) * mix(1.0, smoothstep(1.0, 0.15, dot(vQ, vQ)), vSmear)); }`;
    // Turns the corner of one that is at p, flies at v and is half s long and half t wide. Never thinner than a pixel can show, only fainter, also when it turns its edge this way. What flies past fast is drawn out, as it would be on film.
    const turn = `uniform vec3 uVel; uniform vec2 uRes; varying float vZ; varying vec2 vQ; varying float vA; ${flat3}
void show(vec3 p, vec3 v, float s, float t, float a, float on){
  float dp = length(p - cameraPosition), px = dp * 2.0 / (projectionMatrix[1][1] * uRes.y); vec3 ax = normalize(vec3(cos(a), 0.8 * sin(a * 0.7), sin(a))), ay = normalize(cross(ax, vec3(0.3, 1.0, 0.2))), across = normalize(cross(ax, cameraPosition - p) + 1e-5); float seen = dot(ay, across), wide = max(vKind > 0.5 ? t * abs(seen) : t, 1.2 * px), l = max(s, 1.2 * px);
  vec3 d = ax * position.x * l + across * (seen < 0.0 ? -position.y : position.y) * wide, r = (v - uVel) * (vKind > 1.5 ? 0.0085 : 0.0032); float blur = length(r); vSmear = blur / (blur + s); d += r * clamp(dot(d, r) / max(blur * s, 1e-6), -1.0, 1.0);
  vec4 mv = viewMatrix * vec4(p + d, 1.0); vZ = mv.z; vQ = position.xy; vPx = vec2(l, wide) / px;
  vA = on * smoothstep(0.5, 1.5, -mv.z) * pow(min(1.0, (s * max(t, 0.02)) / (l * wide)), 0.55) * s / (s + 0.5 * blur); if (vA < 0.02) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  gl_Position = projectionMatrix * mv; }`;

    // All through the air close by, most of it low. A good third hops and slides along the ground.
    this.bits = mk(quads(Math.round(2600 * density), 3), `${GLSL_LAND}${turn}
uniform vec2 uDrift[4];
void main(){
  vec2 w = stormWind(cameraPosition.xz); float sp = length(w); if (aRnd.w * 0.97 > smoothstep(7.0, 38.0, sp)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float a = fract(aRnd.w * 91.7), b = fract(aRnd.w * 37.3), up = aRnd.y * aRnd.y * aRnd.y, fast = 0.42 + 0.3 * a + 0.28 * min(1.0, up * 4.0); const float S = 68.0;
  vec2 xz = cameraPosition.xz + mod(aRnd.xz * S + uDrift[1] * fast - cameraPosition.xz + S * 0.5, S) - S * 0.5; vec3 p = vec3(xz.x, 0.0, xz.y); float dp = distance(xz, cameraPosition.xz); if (dp > 34.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 g = heightAt(xz); float t = uTime * (2.6 + 3.4 * b) + aRnd.x * 40.0; p.y = g.x + 0.15 * smoothstep(1.4, 0.2, g.y) + (aRnd.y < 0.4 ? 0.03 + 0.34 * a * abs(sin(t)) : 0.15 + up * 7.0 + 0.45 * sin(t) * min(1.0, up * 6.0 + 0.2));
  vKind = a < 0.36 ? 0.0 : a < 0.86 ? 1.0 : 2.0; vTone = b; float s = vKind < 0.5 ? 0.03 + 0.045 * b : vKind < 1.5 ? 0.034 + 0.026 * b : 0.06 + 0.12 * b * b, th = vKind < 0.5 ? 0.0028 : s * (vKind < 1.5 ? 0.62 : 0.7);
  show(p, vec3(w.x, 0.0, w.y) * fast, s, th, uTime * (9.0 + 16.0 * b) + aRnd.z * 50.0, smoothstep(34.0, 24.0, dp) * (vKind < 0.5 ? 0.8 : 1.0));
}`, shape, { uDrift, uVel, ...land });

    // Stripped off the trees round about, bough by bough, and away with the wind. Each keeps to its tree, sets off slowly, and is soon as fast as the air.
    this.torn = mk(quads(Math.round(CROWNS * 64 * Math.min(1.3, density)), 11), `${turn}
uniform vec4 uCrown[${CROWNS}]; uniform float uSpread[${CROWNS}];
void main(){
  int i = gl_InstanceID % ${CROWNS}; vec4 c = uCrown[i]; vec2 w = stormWind(c.xz); float sp = length(w), t0 = uTime * (0.42 + 0.2 * aRnd.x) + aRnd.y, run = floor(t0), life = t0 - run; vec4 r = fract(aRnd + run * vec4(0.31, 0.57, 0.73, 0.19));
  // It comes in bursts, now off one tree, now off another.
  float burst = 0.5 + 0.5 * sin((uTime - life / 0.5) * 1.3 + float(i) * 2.4); if (c.w < 1.0 || r.w > smoothstep(17.0, 44.0, sp) * (0.35 + 0.65 * burst)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec2 d = w / sp; float T = life / (0.42 + 0.2 * aRnd.x), go = sp * 0.82 * (T - (1.0 - exp(-2.6 * T)) / 2.6), an = r.x * 6.283, y = 0.32 + 0.63 * r.y, R = uSpread[i] * sqrt(r.z) * (1.15 - abs(y - 0.6));
  vec3 p = c.xyz + vec3(cos(an) * R, y * c.w, sin(an) * R); p.xz += d * 0.27 * c.w * pow(y, 1.8);
  // Its way bends round the storm with the wind.
  vec2 w2 = stormWind(p.xz + d * go * 0.55); w2 /= length(w2) + 0.01; p.xz += w2 * go; p.y += (0.5 - 1.5 * r.z) * T * 1.4 + 0.5 * sin(T * (3.0 + 3.0 * r.x) + r.y * 6.0) * T; p.y = max(p.y, c.y - 0.4);
  vKind = 1.0; vTone = r.w * 0.79 / max(smoothstep(17.0, 44.0, sp), 0.01); float s = 0.045 + 0.03 * aRnd.z;
  show(p, vec3(w2.x, 0.0, w2.y) * sp * 0.82 * (1.0 - exp(-2.6 * T)), s, s * 0.62, uTime * (8.0 + 15.0 * r.z) + aRnd.z * 50.0, smoothstep(0.0, 0.05, life) * smoothstep(1.0, 0.8, life) * smoothstep(150.0, 90.0, distance(p, cameraPosition)));
}`, shape, { uVel, uCrown: this.uCrown, uSpread: this.uSpread });
    this.torn.visible = false;
  }

  update(dt: number, cam: THREE.Vector3) {
    const y = U.uTPos.value.y + 2, A = this.air, i0 = Math.floor(cam.x / TILE) - TILES / 2, j0 = Math.floor(cam.z / TILE) - TILES / 2, jump = hypot(cam.x - this.from.x, cam.z - this.from.y) > 60;
    DUST.uRun.value = (DUST.uRun.value + dt * RUN * ALONG) % 1;
    DUST.uFells.value = this.uHeight.value = this.world.land.heightTex;
    // A quarter of the squares each frame is enough, unless the view has jumped.
    const part = jump ? 1 : 4;
    this.from.set(cam.x, cam.z);
    this.turn++;
    let most = 0;
    for (let j = 0; j < TILES; j++) for (let i = 0; i < TILES; i++) {
      const tx = i0 + i, tz = j0 + j, o = ((tz & (TILES - 1)) * TILES + (tx & (TILES - 1))) * 4;
      if ((tz + this.turn) % part === 0) {
        const w = windAt((tx + 0.5) * TILE, y, (tz + 0.5) * TILE, _w), v = hypot(w.x, w.z);
        A[o] = v > 0.01 ? w.x / v : 1; A[o + 1] = v > 0.01 ? w.z / v : 0; A[o + 2] = v;
      }
      if (A[o + 2] > most) most = A[o + 2];
    }
    this.hard = most;
    DUST.uDusty.value = most > 15 ? 1 : 0;
    if (most > 15) this.map.needsUpdate = true;
    this.bits.visible = windAt(cam.x, y, cam.z, _w).lengthSq() > 49;
    this.shed(cam);
  }

  /** Goes through the trees close by, one place a frame, so a tree keeps the leaves it has in the air. */
  private shed(cam: THREE.Vector3) {
    const i = this.turn % CROWNS, F = this.world.forest, was = this.crowns[i], C = this.uCrown.value[i], far = (t: Tree) => hypot(t.x - cam.x, t.z - cam.z);
    this.torn.visible = this.hard > 17 && this.crowns.some(Boolean);
    if (was && was.alive && far(was) < 130) return;
    let best: Tree | undefined, d0 = this.hard > 17 ? 110 : 0;
    if (d0) F.around(cam.x, cam.z, d0, (t) => {
      const m = F.size(t.model), d = far(t) + (m.h * t.s < 4 ? 45 : 0);
      if (t.alive && m.leaf >= 0 && d < d0 && !this.crowns.includes(t)) { best = t; d0 = d; }
    });
    this.crowns[i] = best;
    if (best) { const m = F.size(best.model); C.set(best.x, best.y, best.z, m.h * best.s); this.uSpread.value[i] = clamp(m.r * best.s * 0.8, 0.4, 7); } else C.w = 0;
  }
  /** The place starts again, with other trees. */
  clear() {
    this.crowns.fill(undefined);
    for (const c of this.uCrown.value) c.w = 0;
    this.from.x = 1e9;
  }
}
