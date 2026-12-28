import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Rng } from '../core/math';
import { TELL_FRAGMENT, TELL_VERTEX } from '../render/steady';
import { GLSL_STORM, linkStorm, U } from '../storm/shared';
import { BROKEN, deform } from './broken';
import { GLSL_SURF, Surfaces, Tex } from './textures';

type V3 = [number, number, number];
/** Places a piece and gives it one colour and one surface. */
function part(g: THREE.BufferGeometry, size: V3, at: V3, turn: V3, color: string, tex: Tex) {
  const n = g.getAttribute('position').count, c = new THREE.Color(color), col = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b, tex], i * 4);
  const o = new THREE.BufferGeometry(), q = g.index ? g.toNonIndexed() : g;
  o.setAttribute('position', q.getAttribute('position').clone());
  o.setAttribute('aFace', (q.getAttribute('aFace') ?? q.getAttribute('normal')).clone());
  o.setAttribute('normal', q.getAttribute('normal').clone());
  const m = q.getAttribute('position').count, col2 = m === n ? col : new Float32Array(m * 4).map((_, i) => [c.r, c.g, c.b, tex][i % 4]);
  // Texture places, in metres on the piece itself.
  const uv = new Float32Array(m * 2), p = o.getAttribute('position'), f = o.getAttribute('aFace');
  for (let i = 0; i < m; i++) {
    const x = p.getX(i) * size[0], y = p.getY(i) * size[1], z = p.getZ(i) * size[2], ax = Math.abs(f.getX(i)), ay = Math.abs(f.getY(i)), az = Math.abs(f.getZ(i));
    uv.set(az >= ax && az >= ay ? [y, x] : ay > ax ? [z, x] : [y, z], i * 2);
  }
  o.setAttribute('aUv', new THREE.BufferAttribute(uv, 2));
  o.setAttribute('aTint', new THREE.BufferAttribute(col2, 4));
  o.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(...size)));
  return o;
}
const leafy = (at: V3, s: number, r: Rng, color: string, n = 14) => {
  // A spray of separate leaves, not a ball.
  const pos: number[] = [], nor: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = new THREE.Vector3(r.range(-1, 1), r.range(-1, 1), r.range(-1, 1)).normalize(), o = a.clone().multiplyScalar(s * r.range(0.25, 1)).add(new THREE.Vector3(...at)), b = new THREE.Vector3(r.range(-1, 1), r.range(-1, 1), r.range(-1, 1)).cross(a).normalize().multiplyScalar(s * 0.17), t = a.clone().multiplyScalar(s * 0.5);
    const p = [o, o.clone().addScaledVector(t, 0.5).add(b), o.clone().add(t), o.clone().addScaledVector(t, 0.5).sub(b)], nn = a.clone().cross(b).normalize();
    for (const k of [0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]) { pos.push(p[k].x, p[k].y, p[k].z); }
    for (let k = 0; k < 12; k++) { const q = k < 6 ? 1 : -1; nor.push(nn.x * q, nn.y * q, nn.z * q); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return part(g, [1, 1, 1], [0, 0, 0], [0, 0, 0], color, Tex.Plain);
};
/** A length of limb between two points. */
const limb = (a: V3, b: V3, r0: number, r1: number) => {
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A), l = d.length(), g = new THREE.CylinderGeometry(r1, r0, l, 5, 1);
  g.translate(0, l / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  g.translate(...a);
  return part(g, [1, 1, 1], [0, 0, 0], [0, 0, 0], '#6d5c4a', Tex.Bark);
};

/** Each thing about two metres long before scaling, how many there are, how big, and how high it can be carried, 0..1. */
function things(low = false): { geo: THREE.BufferGeometry; n: number; size: [number, number]; lift: number }[] {
  const r = new Rng(404), B = BROKEN, wood = ['#a58a68', '#8a7660', '#b39a78', '#6f6254'];
  const branch = (leaves: boolean) => {
    const g = [limb([-1, 0, 0], [0.1, 0.12, 0.05], 0.055, 0.04), limb([0.1, 0.12, 0.05], [1, 0, 0.12], 0.04, 0.012)];
    const limbs = low ? 3 : 7, leafCount = low ? 3 : 5;
    for (let i = 0; i < limbs; i++) {
      const x = -0.55 + i * (low ? 0.55 : 0.22), up = (i % 2 ? 1 : -1) * r.range(0.3, 0.55), tip: V3 = [x + 0.38, up, r.range(-0.4, 0.4)];
      g.push(limb([x, 0.06, 0.02], tip, 0.022, 0.006));
      if (leaves) g.push(leafy(tip, r.range(0.2, 0.34), r, r.pick(['#4d6630', '#5b7238', '#3f562a']), leafCount));
    }
    return mergeGeometries(g);
  };
  const wall = (tex: Tex, color: string, seed: number) => mergeGeometries([
    part(B.slab(seed), [2, 1.5, 0.05], [0, 0, 0], [0, 0, 0], color, tex),
    // The studs it was nailed to, sticking out past the break.
    ...[-0.7, -0.15, 0.42, 0.8].map((x, i) => part(B.board(seed + i), [r.range(1.3, 2), 0.1, 0.045], [x, r.range(-0.15, 0.15), -0.07], [0, 0, 1.57 + r.range(-0.05, 0.05)], wood[i % 4], Tex.BarnWood)),
  ]);
  const straw = () => { const g: THREE.BufferGeometry[] = []; const n = low ? 4 : 9; for (let i = 0; i < n; i++) g.push(part(new THREE.BoxGeometry(1, 1, 1), [r.range(0.9, 1.8), 0.035, 0.012], [r.range(-0.2, 0.2), r.range(-0.14, 0.14), r.range(-0.14, 0.14)], [r.range(-0.5, 0.5), r.range(-0.6, 0.6), r.range(-0.6, 0.6)], '#c2a566', Tex.Plain)); return mergeGeometries(g); };
  return [
    { geo: part(B.board(1), [2, 0.15, 0.045], [0, 0, 0], [0, 0, 0], wood[0], Tex.BarnWood), n: 95, size: [0.35, 1.5], lift: 0.9 },
    { geo: part(B.board(2), [2, 0.1, 0.09], [0, 0, 0], [0, 0, 0], wood[1], Tex.BarnWood), n: 70, size: [0.3, 1.3], lift: 0.8 },
    { geo: part(B.sheet(1), [2, 0.85, 0.022], [0, 0, 0], [0, 0, 0], '#b9bdb9', Tex.Corrugated), n: 34, size: [0.4, 1.35], lift: 1 },
    { geo: part(B.sheet(2), [1.7, 0.9, 0.024], [0, 0, 0], [0, 0, 0], '#a37a5a', Tex.Rust), n: 26, size: [0.4, 1.3], lift: 1 },
    { geo: part(B.slab(3), [1, 0.9, 0.02], [0, 0, 0], [0, 0, 0], '#5d5a57', Tex.Shingle), n: 90, size: [0.25, 0.75], lift: 1 },
    { geo: wall(Tex.Clapboard, '#cfcabd', 5), n: 12, size: [0.6, 1.3], lift: 0.55 },
    { geo: wall(Tex.BarnWood, '#7f3a2f', 9), n: 12, size: [0.6, 1.4], lift: 0.55 },
    { geo: branch(true), n: 46, size: [0.35, 1.7], lift: 0.8 },
    { geo: branch(false), n: 26, size: [0.4, 1.6], lift: 0.7 },
    { geo: straw(), n: 55, size: [0.25, 0.7], lift: 0.7 },
    { geo: part(deform(new THREE.IcosahedronGeometry(0.6, 1), 3, (p, q) => { p.multiplyScalar(0.7 + 0.6 * q(1)); }), [1, 0.7, 0.8], [0, 0, 0], [0, 0, 0], '#c9a58c', Tex.Plain), n: 40, size: [0.15, 0.55], lift: 1 }, // attic insulation
  ];
}

const _orbitSphere = new THREE.Sphere();

/** Real objects flung round the tornado: planks, curled tin, bits of wall with the studs still on, branches. Moved entirely on the graphics card. */
export class Orbit {
  readonly group = new THREE.Group();
  constructor(surf: Surfaces, density: number) {
    const mat = new THREE.MeshLambertMaterial();
    mat.onBeforeCompile = (s) => {
      linkStorm(s);
      s.uniforms.uSurf = { value: surf.col };
      s.uniforms.uSurfN = { value: surf.nrm };
      s.uniforms.uDust = U.uDust;
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
${GLSL_STORM}
${TELL_VERTEX}
attribute vec4 aRnd; attribute vec4 aHow; attribute vec4 aTint; attribute vec2 aUv; centroid varying vec4 vTint; varying vec2 vUv2; varying float vMurk;
mat3 spin(vec3 a, float t){ float c = cos(t), s = sin(t), k = 1.0 - c; return mat3(c + a.x * a.x * k, a.y * a.x * k + a.z * s, a.z * a.x * k - a.y * s, a.x * a.y * k - a.z * s, c + a.y * a.y * k, a.z * a.y * k + a.x * s, a.x * a.z * k + a.y * s, a.y * a.z * k - a.x * s, c + a.z * a.z * k); }
// Where a piece is at a given moment, and which way up.
vec3 flung(float T, out float RR, out float hh, out float life, out vec2 cc, out vec4 rq, out mat3 tm){
  float rate = 0.045 + 0.05 * aRnd.w, turnT = T * rate + aRnd.x, run = floor(turnT); life = fract(turnT);
  rq = fract(aRnd + run * vec4(0.31, 0.57, 0.73, 0.19));
  // Most of it is carried round and up. The rest is thrown clear and comes down in the fields.
  float thrown = step(0.68, rq.y), rise = 1.0 - pow(1.0 - life, 1.6);
  float top = aHow.y * (uTShape.w * 0.9 + 170.0 * rq.z), hUp = rise * top, hOut = (26.0 + 60.0 * rq.z) * aHow.y * 4.0 * life * (1.0 - life);
  hh = mix(hUp, hOut, thrown);
  RR = mix(funnelRadius(hUp) * (1.02 + 0.5 * rq.x) + uTShape.z * 0.7 * rq.w * (1.0 - life) + 4.0, uTR.x + 8.0 + life * (uTShape.z * 1.3 + 30.0) * (0.6 + rq.x), thrown);
  // Slower as it gets farther out. How far round it is by now is added up over its own flight, not over the whole game, or it would spin wildly in the end.
  float w0 = 58.0 / (funnelRadius(0.0) + 18.0), w1 = 58.0 / (funnelRadius(top) + 18.0);
  float an = rq.z * 6.283 + mix(life * (w0 + (w1 - w0) * life * 0.5) / rate, run * 2.0 + life * (3.4 - 1.6 * life), thrown);
  cc = funnelCenter(hh);
  tm = spin(normalize(vec3(rq.x - 0.5, rq.y - 0.4, rq.z - 0.5)), T * aHow.z * (0.6 + rq.w) + rq.x * 40.0) * spin(vec3(0.0, 1.0, 0.0), rq.z * 9.0 + T * aHow.z * 0.37);
  return vec3(cc.x + cos(an) * RR, uTPos.y + hh + 0.8, cc.y - sin(an) * RR);
}`)
        .replace('#include <beginnormal_vertex>', `
float RR, hh, life; vec2 cc; vec4 rq; mat3 tm; vec3 at = flung(uTime, RR, hh, life, cc, rq, tm);
float far = distance(at, cameraPosition), sz = max(aHow.x, far * aHow.w);
// Nothing pops in or out: it grows from nothing at the ground and shrinks away at the end.
sz *= smoothstep(0.0, 0.05, life) * smoothstep(1.0, 0.86, life) * smoothstep(0.25, 0.6, min(uTR.w, uLife.y * 1.3)) * smoothstep(1300.0, 800.0, far);
// Hidden once it goes round behind the cloud wall, and dimmed inside the dust.
{ vec2 v = at.xz - cameraPosition.xz, f = cc - cameraPosition.xz; float k = dot(f, v) / max(dot(v, v), 1.0); if (k < 1.0 && k > 0.0 && length(f - v * k) < funnelRadius(hh) * 0.8) sz = 0.0; }
vMurk = clamp(0.62 * smoothstep(uTShape.w * 1.4, 0.0, hh) * smoothstep(uTShape.z * 1.7, uTShape.z * 0.4, RR) + far * 0.0004, 0.0, 0.72);
vec3 objectNormal = tm * normal;`)
        .replace('#include <begin_vertex>', `vec3 transformed = tm * position * sz + at; vTint = aTint; vUv2 = aUv * min(sz, aHow.x);
vGo = vec2(0.0); if (uStep.x > 0.0 && sz > 0.0) { float r0, h0, l0; vec2 c0; vec4 q0; mat3 t0; vec3 was = flung(uTime - uStep.x, r0, h0, l0, c0, q0, t0); if (l0 < life) tell(transformed, transformed - (t0 * position * sz + was) + vec3(uTMove.x, 0.0, uTMove.y) * uStep.x); }`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${GLSL_SURF}\n${TELL_FRAGMENT}\nuniform float uWet; uniform vec3 uDust; centroid varying vec4 vTint; varying vec2 vUv2; varying float vMurk;`)
        .replace('#include <map_fragment>', 'int li = int(vTint.a + 0.5); diffuseColor.rgb = vTint.rgb * (li == 0 ? vec3(1.0) : sCol(vUv2 / 1.6, vTint.a)) * (1.0 - 0.3 * uWet); if (!gl_FrontFacing) diffuseColor.rgb *= 0.6;')
        // Seen through blown dirt it loses its own colour and most of its light.
        .replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight * 0.8, uDust * 0.3 * dot(outgoingLight + 0.12, vec3(1.2)), vMurk);\n#include <opaque_fragment>')
        .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = told();');
    };
    mat.customProgramCacheKey = () => 'orbit';
    const r = new Rng(77);
    for (const t of things(density <= 0.45)) {
      const n = Math.max(3, Math.round(t.n * Math.min(1.4, density))), g = new THREE.InstancedBufferGeometry(), rnd = new Float32Array(n * 4), how = new Float32Array(n * 4);
      for (const k of ['position', 'normal', 'aTint', 'aUv']) g.setAttribute(k, t.geo.getAttribute(k));
      for (let i = 0; i < n; i++) {
        const s = t.size[0] + (t.size[1] - t.size[0]) * r.next() ** 2.6;
        rnd.set([r.next(), r.next(), r.next(), r.next()], i * 4);
        how.set([s, t.lift * (1 - 0.35 * ((s - t.size[0]) / (t.size[1] - t.size[0]))), (r.chance(0.5) ? 1 : -1) * r.range(1.6, 4.4) / Math.sqrt(s), 0.0011], i * 4);
      }
      g.setAttribute('aRnd', new THREE.InstancedBufferAttribute(rnd, 4));
      g.setAttribute('aHow', new THREE.InstancedBufferAttribute(how, 4));
      g.instanceCount = n;
      const m = new THREE.Mesh(g, mat);
      m.frustumCulled = false;
      this.group.add(m);
    }
  }
  update(frustum?: THREE.Frustum) {
    if (U.uTR.value.w <= 0.25) {
      this.group.visible = false;
      return;
    }
    if (frustum) {
      const p = U.uTPos.value, top = U.uTTop.value, R = U.uTR.value, sh = U.uTShape.value;
      const maxH = sh.w * 0.9 + 170;
      const rad = Math.max(maxH * 0.65, R.y * 1.6 + sh.z * 2.1 + 60);
      _orbitSphere.center.set(p.x + top.x * 0.35, p.y + maxH * 0.45, p.z + top.y * 0.35);
      _orbitSphere.radius = rad;
      this.group.visible = frustum.intersectsSphere(_orbitSphere);
    } else {
      this.group.visible = true;
    }
  }
}
