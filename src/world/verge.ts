import * as THREE from 'three';
import { hypot, noise2, Rng } from '../core/math';
import { TELL_FRAGMENT, TELL_VERTEX } from '../render/steady';
import { GLSL_STORM, linkStorm } from '../storm/shared';
import type { Land } from './land';
import { paved, type RoadSample } from './roads';
import { wornAt, trackAt } from './terrain';
import { shadeByCorner } from './textures';

type Kind = 'stone' | 'tuft' | 'weed' | 'flower' | 'reed';
/** How far off each kind is still worth drawing, metres. */
const REACH: Record<Kind, number> = { stone: 36, tuft: 62, weed: 95, flower: 95, reed: 95 };
const KINDS = Object.keys(REACH) as Kind[];
const CAP: Record<Kind, number> = { stone: 2600, tuft: 1900, weed: 620, flower: 420, reed: 700 };

function build(kind: Kind) {
  const r = new Rng(kind.length * 31 + kind.charCodeAt(0));
  const pos: number[] = [], col: number[] = [], nor: number[] = [];
  const tri = (a: number[], b: number[], c: number[], ca: number[], cb: number[], cc: number[], n?: number[]) => { pos.push(...a, ...b, ...c); col.push(...ca, ...cb, ...cc); for (let i = 0; i < 3; i++) nor.push(...(n ?? [0, 1, 0])); };
  if (kind === 'stone') {
    // A broken pebble: a squashed octahedron with its corners knocked about.
    const g = new THREE.OctahedronGeometry(1, 0), p = g.getAttribute('position');
    const at = (i: number) => { const v = new THREE.Vector3().fromBufferAttribute(p, i), k = 0.72 + 0.5 * noise2(v.x * 3.1 + 7, v.y * 2.7 + v.z * 3.9 + 5); return v.multiplyScalar(k).setY(v.y * 0.72); };
    for (let i = 0; i < p.count; i += 3) {
      const [a, b, c] = [at(i), at(i + 1), at(i + 2)], n = b.clone().sub(a).cross(c.clone().sub(a)).normalize(), k = 0.82 + 0.3 * r.next();
      tri(a.toArray(), b.toArray(), c.toArray(), [k, k, k], [k, k, k], [k, k, k], n.toArray());
    }
  } else {
    /** A tapering, arching blade. */
    const blade = (x: number, z: number, h: number, w: number, lean: number, a: number, lo: number[], hi: number[], seg = 2) => {
      const at = (t: number, s: number) => { const l = lean * t * t, k = w * (1 - t * 0.85) * s; return [x + Math.sin(a) * l + Math.cos(a) * k, h * t * (1 - 0.18 * lean * t), z - Math.cos(a) * l + Math.sin(a) * k]; };
      const c = (t: number) => lo.map((v, i) => v + (hi[i] - v) * t);
      for (let i = 0; i < seg; i++) {
        const t = i / seg, u = (i + 1) / seg;
        if (i < seg - 1) { tri(at(t, -1), at(t, 1), at(u, 1), c(t), c(t), c(u)); tri(at(t, -1), at(u, 1), at(u, -1), c(t), c(u), c(u)); }
        else tri(at(t, -1), at(t, 1), at(1, 0), c(t), c(t), c(1));
      }
    };
    /** A leaf sticking out of a stem at height y. */
    const leaf = (y: number, a: number, l: number, w: number, c: number[], rise = 0.35) => {
      const d = [Math.sin(a), -Math.cos(a)], q = [Math.cos(a), Math.sin(a)], m = [d[0] * l * 0.5 + q[0] * w, y + l * rise, d[1] * l * 0.5 + q[1] * w], m2 = [d[0] * l * 0.5 - q[0] * w, y + l * rise, d[1] * l * 0.5 - q[1] * w], e = [d[0] * l, y + l * rise * 0.6, d[1] * l], k = c.map((v) => v * 0.7);
      // Folded along its middle, one half in the other's shade, and drooping at the tip.
      const v = [d[0] * l * 0.52, y + l * (rise - 0.1), d[1] * l * 0.52], dk = c.map((q) => q * 0.72);
      tri([0, y, 0], m, v, k, c, k); tri(m, e, v, c, c, k); tri([0, y, 0], v, m2, k, k, dk); tri(v, e, m2, k, dk, dk);
    };
    if (kind === 'tuft') for (let i = 0; i < 12; i++) blade(r.range(-0.2, 0.2), r.range(-0.2, 0.2), r.range(0.45, 1), 0.016, r.range(0.2, 0.75), r.range(0, 6.28), [0.36, 0.33, 0.2], [1, 0.95, 0.72]);
    else if (kind === 'weed') {
      // Dock and ragweed: a bushy stem, leafy most of the way up, gone brown at the top.
      for (let s = 0; s < 3; s++) blade(r.range(-0.05, 0.05), r.range(-0.05, 0.05), r.range(0.75, 1), 0.012, r.range(0.05, 0.3), r.range(0, 6.28), [0.45, 0.36, 0.2], [0.75, 0.5, 0.28]);
      for (let i = 0; i < 10; i++) { const y = 0.06 + 0.8 * (i / 10); leaf(y, i * 2.4 + r.range(-0.4, 0.4), (0.34 - y * 0.24) * r.range(0.8, 1.25), 0.055 * (1.2 - y), [0.5 + y * 0.3, 0.66, 0.26]); }
      for (let i = 0; i < 4; i++) leaf(0.82 + i * 0.04, i * 2.1, 0.07, 0.014, [0.62, 0.34, 0.16], 0.9);
    } else if (kind === 'flower') {
      // Wild sunflowers.
      blade(0, 0, 1, 0.012, 0.12, 0.4, [0.35, 0.42, 0.2], [0.5, 0.58, 0.24]);
      for (let i = 0; i < 8; i++) leaf(0.12 + i * 0.09, i * 2.4, 0.2 - i * 0.012, 0.055, [0.4, 0.55, 0.2]);
      for (const [hx, hy, hz, s] of [[0.05, 0.98, -0.11, 0.085], [0.16, 0.78, 0.07, 0.06], [-0.14, 0.7, 0.05, 0.055]]) {
        tri([0, hy - 0.2, 0], [0.008, hy - 0.2, 0], [hx, hy, hz], [0.4, 0.5, 0.2], [0.4, 0.5, 0.2], [0.4, 0.5, 0.2]);
        for (let i = 0; i < 10; i++) { const a = i * 0.628, b = a + 0.3, e = a - 0.3, y = 0.35; tri([hx, hy, hz], [hx + Math.cos(b) * s * 0.7, hy + Math.sin(b) * s * 0.7 * y, hz + Math.sin(b) * s * 0.6], [hx + Math.cos(a) * s, hy + Math.sin(a) * s * y, hz + Math.sin(a) * s * 0.9], [1.6, 1.05, 0.12], [1.9, 1.35, 0.16], [2, 1.45, 0.2]); if (i % 2) tri([hx, hy + 0.012, hz], [hx + Math.cos(b) * s * 0.36, hy + 0.012, hz + Math.sin(b) * s * 0.34], [hx + Math.cos(e) * s * 0.36, hy + 0.012, hz + Math.sin(e) * s * 0.34], [0.16, 0.1, 0.06], [0.2, 0.12, 0.07], [0.2, 0.12, 0.07]); }
      }
    } else {
      // Bluestem and wild oats: thin stalks with pale seed heads that catch the light.
      for (let i = 0; i < 9; i++) {
        const x = r.range(-0.12, 0.12), z = r.range(-0.12, 0.12), h = r.range(0.7, 1), a = r.range(0, 6.28), l = r.range(0.12, 0.4);
        blade(x, z, h, 0.007, l, a, [0.5, 0.42, 0.22], [0.95, 0.8, 0.5]);
        const tx = x + Math.sin(a) * l, tz = z - Math.cos(a) * l, ty = h * (1 - 0.18 * l);
        for (const q of [0, 1.57]) tri([tx - Math.sin(a) * 0.05, ty - 0.17, tz + Math.cos(a) * 0.05], [tx + Math.cos(q) * 0.022, ty - 0.05, tz + Math.sin(q) * 0.022], [tx + Math.sin(a) * 0.04, ty + 0.02, tz - Math.cos(a) * 0.04], [0.85, 0.7, 0.42], [1.25, 1.05, 0.72], [1.1, 0.92, 0.6]);
      }
      for (let i = 0; i < 8; i++) blade(r.range(-0.14, 0.14), r.range(-0.14, 0.14), r.range(0.3, 0.6), 0.016, r.range(0.2, 0.5), r.range(0, 6.28), [0.34, 0.33, 0.18], [0.7, 0.68, 0.38]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

interface Patch { m: Float32Array; c: Float32Array; n: number }

/** Loose stones, tufts, weeds and wildflowers on and beside the roads near the camera. The same ones are in the same place every time. */
export class Verge {
  readonly group = new THREE.Group();
  private mesh = {} as Record<Kind, THREE.InstancedMesh>;
  private known = new Map<RoadSample, Record<Kind, Patch>>();
  private at = new THREE.Vector3(1e9, 0, 0);

  constructor(private land: Land, private density: number) {
    for (const k of KINDS) {
      const stone = k === 'stone';
      const uReach = { value: new THREE.Vector2(REACH[k], REACH[k] * 0.72) };
      const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: stone ? THREE.FrontSide : THREE.DoubleSide });
      m.onBeforeCompile = (s) => {
        linkStorm(s);
        s.uniforms.uReach = uReach;
        shadeByCorner(s);
        s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${GLSL_STORM}\n${TELL_VERTEX}\nuniform vec2 uReach;`).replace('#include <begin_vertex>', `#include <begin_vertex>
{ vec2 ip = instanceMatrix[3].xz; float ds = distance(ip, cameraPosition.xz), k = smoothstep(uReach.x, uReach.y, ds);
 // Nothing is left standing where the tornado has its foot.
 k *= smoothstep(0.8, 1.2, distance(ip, uTPos.xz) / (uTR.x * 1.5 + 14.0) + 1.0 - uTR.w); transformed *= k;
 vec3 went = vec3(0.0); ${stone ? '' : `vec2 w = stormWind(ip); float sp = length(w), st = 1.0 - exp(-sp * 0.03), y = position.y; vec2 vs = shake(3.5, 8.0, ip.x * 1.7 + ip.y * 1.3, sp); float b = st * (0.55 + 0.45 * vs.x), db = st * 0.45 * vs.y * uStep.x;
 vec3 ax = normalize(instanceMatrix[0].xyz), az = normalize(instanceMatrix[2].xyz), wd = vec3(w.x, 0.0, w.y) / (sp + 0.01);
 transformed += vec3(dot(wd, ax), -b * y * 0.35, dot(wd, az)) * b * y * y * 0.9 * k; went = vec3(dot(wd, ax), -b * y * 0.7, dot(wd, az)) * db * y * y * 0.9 * k;`} tell((instanceMatrix * vec4(transformed, 1.0)).xyz, mat3(instanceMatrix) * went); }`);
        if (!stone) s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz); vec3 nonPerturbedNormal = normal; float faceDirection = 1.0;');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${TELL_FRAGMENT}\nuniform float uWet;`).replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = told();').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 1.0 - 0.3 * uWet;');
      };
      m.customProgramCacheKey = () => (stone ? 'verge-stone' : 'verge-foliage');
      const mesh = new THREE.InstancedMesh(build(k), m, Math.max(1, Math.round(CAP[k] * Math.min(1.5, density))));
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count * 3), 3);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.count = 0;
      this.mesh[k] = mesh;
      this.group.add(mesh);
    }
  }

  private plant(q: RoadSample): Record<Kind, Patch> {
    const list = Object.fromEntries(KINDS.map((k) => [k, { m: [] as number[], c: [] as number[] }])) as Record<Kind, { m: number[]; c: number[] }>;
    const r = new Rng(q.road.order * 100003 + q.i * 7 + 11), L = this.land, dirt = q.road.kind === 'dirt', half = q.road.half, D = this.density;
    const m = new THREE.Matrix4(), rot = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    const next = q.road.samples[q.i + 1];
    const put = (k: Kind, off: number, size: number, c: number[], on: boolean, tall = 1) => {
      const a = r.range(-2, 2), x = q.x + q.tx * a - q.tz * off, z = q.z + q.tz * a + q.tx * off, s = q.s + a;
      if (!on && paved(x, z)) return;
      const y = on ? q.y + (next ? ((next.y - q.y) * a) / 4 : 0) + 0.1 + (dirt ? wornAt(off, s) : 0) - (off / half) ** 2 * 0.05 : L.terrain(x, z);
      const stone = k === 'stone';
      p.set(x, y + (stone ? size * 0.22 : -0.02), z);
      rot.setFromEuler(stone ? e.set(r.range(-0.5, 0.5), r.range(0, 6.28), r.range(-0.5, 0.5)) : e.set(0, r.range(0, 6.28), 0));
      list[k].m.push(...m.compose(p, rot, stone ? sc.set(size * r.range(0.8, 1.35), size * r.range(0.6, 1), size) : sc.set(size, size * tall, size)).elements);
      list[k].c.push(...c);
    };
    if (q.bridge || q.cross > 0.02) return this.pack(list);
    const n = (k: number) => { const v = k * D; return Math.floor(v) + (r.chance(v % 1) ? 1 : 0); };
    const grey = () => { const v = r.range(0.22, 0.47), w = r.range(0.7, 1); return [v * 1.06, v * (0.86 + 0.1 * w), v * (0.68 + 0.2 * w)]; };
    const red = () => { const v = r.range(0.7, 1.15); const c = L.place.pal.dirt[1]; return [c[0] * 1.6 * v, c[1] * 1.65 * v, c[2] * 1.75 * v]; };
    const straw = () => { const v = r.range(0.75, 1.15), g = r.next(); return [(0.50 - 0.2 * g) * v, (0.42 - 0.06 * g) * v, (0.21 - 0.07 * g) * v]; };
    const side = () => (r.chance(0.5) ? 1 : -1);
    const lush = noise2(q.s * 0.021 + q.road.order * 17, 3.3), gap = noise2(q.s * 0.06, q.road.order + 9.1);
    if (dirt) {
      for (let i = n(54); i > 0; i--) {
        const u = r.next(), off = u < 0.42 ? side() * (3.25 + (r.next() - 0.5) * 1.1) : u < 0.68 ? trackAt(q.s) + (r.next() - 0.5) * 0.9 : u < 0.82 ? side() * r.range(1.6, 2.5) : r.range(-3.6, 3.6);
        put('stone', off, 0.018 + 0.06 * r.next() ** 2.4 + (r.chance(0.03) ? 0.035 : 0), r.chance(0.55) ? grey() : red(), true);
      }
      for (let i = n(5); i > 0; i--) put('stone', side() * (half + r.range(0.4, 3.2)), r.range(0.035, 0.05) + 0.13 * r.next() ** 4, grey(), false);
      if (gap > 0.36) for (let i = n(11 * (gap - 0.25) * 2.2); i > 0; i--) put('tuft', trackAt(q.s) + (r.next() - 0.5) * 0.7, r.range(0.1, 0.24), straw(), true, r.range(0.8, 1.2));
      for (let i = n(17); i > 0; i--) put('tuft', side() * (half + r.range(-0.1, 1.9)), r.range(0.2, 0.52), straw(), false, r.range(0.8, 1.2));
    } else {
      for (let i = n(16); i > 0; i--) put('stone', side() * (half + r.range(0.35, 2)), 0.012 + 0.05 * r.next() ** 3, grey(), false);
      for (let i = n(6); i > 0; i--) put('tuft', side() * (half + r.range(0.6, 2.8)), r.range(0.18, 0.4), straw(), false, r.range(0.8, 1.2));
    }
    // The ditch grows whatever nobody mows, in stands rather than evenly.
    for (const sd of [-1, 1]) {
      const wild = noise2(q.s * 0.035 + sd * 40, q.road.order * 3 + 60), out = half + (dirt ? 1.1 : 3.4), more = dirt ? 1.9 : 1.2;
      for (let i = n(more * (1 + 7 * Math.max(0, wild - 0.42))); i > 0; i--) put('reed', sd * (out + r.range(0, 5.5)), r.range(0.6, 1.15), straw(), false);
      for (let i = n(more * (0.7 + 6 * Math.max(0, lush - 0.46))); i > 0; i--) put('weed', sd * (out + r.range(0.6, 6)), r.range(0.45, 1.1), [r.range(0.24, 0.4), r.range(0.3, 0.38), r.range(0.14, 0.2)], false);
      if (wild > 0.55) for (let i = n(more * 9 * (wild - 0.5)); i > 0; i--) put('flower', sd * (out + r.range(0.8, 5.5)), r.range(0.65, 1.3), [0.36, 0.38, 0.3], false);
    }
    return this.pack(list);
  }
  private pack(list: Record<Kind, { m: number[]; c: number[] }>) {
    return Object.fromEntries(KINDS.map((k) => [k, { m: new Float32Array(list[k].m), c: new Float32Array(list[k].c), n: list[k].c.length / 3 }])) as Record<Kind, Patch>;
  }

  /** Kinds still to be laid out for the spot the camera is at. */
  private todo: Kind[] = [];
  private near: { q: RoadSample; d: number }[] = [];
  private seen = 0;

  /** Does a little each frame: works out one or two stretches ahead of time, and lays out one kind of plant at a time. */
  update(cam: THREE.Vector3) {
    const jump = this.at.distanceToSquared(cam);
    if (jump >= 25 && (!this.todo.length || jump > 900)) {
      this.at.copy(cam);
      const near = this.near;
      let n = 0;
      this.land.roads.around(cam.x, cam.z, 124, (q) => {
        if (q.road.kind === 'street') return;
        const e = (near[n++] ??= { q, d: 0 });
        e.q = q;
        e.d = hypot(q.x - cam.x, q.z - cam.z);
      });
      near.length = n;
      near.sort((a, b) => a.d - b.d);
      this.seen = 0;
      this.todo = [...KINDS];
      if (this.known.size > 1500) { const keep = new Set(near.map((v) => v.q)); for (const q of this.known.keys()) if (!keep.has(q)) this.known.delete(q); }
    }
    // Stretches further off than anything is drawn are got ready while there is time.
    for (let fresh = 0; this.seen < this.near.length && fresh < 2; this.seen++) if (!this.known.has(this.near[this.seen].q)) { this.known.set(this.near[this.seen].q, this.plant(this.near[this.seen].q)); fresh++; }
    if (jump > 900) while (this.todo.length) this.lay(this.todo.pop()!);
    else if (this.todo.length) this.lay(this.todo.pop()!);
  }

  private lay(k: Kind) {
    const mesh = this.mesh[k], most = mesh.instanceMatrix.count, M = mesh.instanceMatrix.array as Float32Array, C = mesh.instanceColor!.array as Float32Array;
    let at = 0;
    for (const { q, d } of this.near) {
      if (d > REACH[k] + 8 || at >= most) break;
      let p = this.known.get(q);
      if (!p) this.known.set(q, (p = this.plant(q)));
      const n = Math.min(p[k].n, most - at);
      if (n <= 0) continue;
      M.set(n < p[k].n ? p[k].m.subarray(0, n * 16) : p[k].m, at * 16);
      C.set(n < p[k].n ? p[k].c.subarray(0, n * 3) : p[k].c, at * 3);
      at += n;
    }
    mesh.count = at;
    mesh.visible = at > 0;
    if (!at) return;
    for (const [a, w] of [[mesh.instanceMatrix, 16], [mesh.instanceColor!, 3]] as const) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, at * w);
      a.needsUpdate = true;
    }
  }
}
