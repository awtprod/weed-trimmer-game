// Grows the game's trees with the MIT-licensed ez-tree generator and packs two detail levels of each into one file.
// node tools/art/trees.mjs <unpacked @dgreenheck/ez-tree package> <public/models/trees.bin>
import { registerHooks } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
const [src, out] = process.argv.slice(2);
registerHooks({
  resolve(s, c, n) {
    if (s === 'three') return n(s, { ...c, parentURL: import.meta.url });
    if (s.startsWith('.') && !/\.\w+$/.test(s)) { const u = new URL(`${s}.js`, c.parentURL); if (existsSync(fileURLToPath(u))) return { url: u.href, shortCircuit: true, format: 'module' }; }
    if (/\.(jpg|png)$/.test(s)) return { url: 'data:text/javascript,export default ""', shortCircuit: true };
    return n(s, c);
  },
  load(u, c, n) {
    if (u.endsWith('/textures.js')) return { format: 'module', shortCircuit: true, source: 'export const getBarkTexture=()=>null,getLeafTexture=()=>null;' };
    if (u.endsWith('.json')) return { format: 'module', shortCircuit: true, source: `export default ${readFileSync(fileURLToPath(u))}` };
    if (u.startsWith('file:') && u.includes('/src/lib/')) return { format: 'module', shortCircuit: true, source: readFileSync(fileURLToPath(u), 'utf8') };
    return n(u, c);
  },
});
const lib = pathToFileURL(`${src}/src/lib/`).href;
const { Tree } = await import(`${lib}tree.js`);
const P = (n) => JSON.parse(readFileSync(`${src}/src/lib/presets/${n}.json`));
const merge = (a, b) => { for (const k in b) a[k] = b[k] && typeof b[k] === 'object' ? merge(a[k] ?? {}, b[k]) : b[k]; return a; };
/** What the two growers below work with: a run of random numbers, a little vector arithmetic, sticks, and sprays of leaves. */
function kit(seed) {
  let at = seed >>> 0;
  const R = (a, b) => { at = (at + 0x6d2b79f5) | 0; let t = Math.imul(at ^ (at >>> 15), 1 | at); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return a + (((t ^ (t >>> 14)) >>> 0) / 4294967296) * (b - a); };
  const add = (a, b, k = 1) => a.map((x, i) => x + b[i] * k), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
  const B = { verts: [], normals: [], uvs: [], indices: [] }, L = { verts: [], uvs: [], n: [], ao: [] }, wood = [];
  /** A round stick through `pts` ([x, y, z, radius]). `far` says whether the thin model has it as well: whole, for rings left out of it would shrink to beads on the way there. */
  const stick = (pts, sides, far) => {
    const o = B.verts.length / 3, ring = sides + 1, i0 = B.indices.length;
    pts.forEach((q, i) => {
      const a = norm(add(pts[Math.min(i + 1, pts.length - 1)].slice(0, 3), pts[Math.max(i - 1, 0)], -1)), u = norm(cross(a, Math.abs(a[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), v = cross(a, u);
      for (let j = 0; j <= sides; j++) { const w = (j % sides) / sides * 6.28318, n = add(u.map((x) => x * Math.cos(w)), v, Math.sin(w)); B.verts.push(...add(q.slice(0, 3), n, q[3])); B.normals.push(...n); B.uvs.push(j / sides, i % 2); }
    });
    for (let i = 0; i < pts.length - 1; i++) for (let j = 0; j < sides; j++) { const a = o + i * ring + j, b = a + ring; B.indices.push(a, b, a + 1, b, b + 1, a + 1); }
    wood.push({ level: far ? 0 : 2, i: i0, n: B.indices.length - i0 });
  };
  /** Two crossed pictures of one spray, foot at `p`, growing along `d`. `lit` gives the way a point of it faces and how much light gets there. */
  const spray = (p, d, size, lit) => {
    const s1 = norm(cross(d, Math.abs(d[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0])), s2 = cross(d, s1), roll = R(-0.6, 0.6);
    for (const w of [roll, roll + 1.571]) {
      const s = add(s1.map((x) => x * Math.cos(w)), s2, Math.sin(w));
      for (const [u, v] of [[0, 1], [0, 0], [1, 0], [1, 1]]) { const q = add(add(p, d, v * size), s, (u - 0.5) * size), [n, ao] = lit(q, v); L.verts.push(...q); L.uvs.push(u, v); L.n.push(...n); L.ao.push(Math.max(0.05, Math.min(1, ao))); }
    }
  };
  /** The place `f` of the way along some points, and which way they run there. */
  const along = (pts, f) => { const N = pts.length, x = Math.min(N - 1.001, f * (N - 1)), k = Math.floor(x), u = x - k; return { p: pts[k].slice(0, 3).map((v, q) => v + (pts[k + 1][q] - v) * u), d: norm(add(pts[k + 1].slice(0, 3), pts[k], -1)) }; };
  return { R, add, cross, norm, stick, spray, along, done: (r0, brush) => ({ branches: B, leaves: L, wood, options: { leaves: { size: brush }, branch: { radius: [r0] } } }) };
}
/**
 * A southern pine: a bare pole, and from somewhere past the middle up whorls of limbs with sky between them. Limbs low in the crown lie flat and turn up at the end, those near the
 * top point up, some are missing. Needles stand only in brushes at the ends of the twigs, so every limb carries a flat cloud of its own, lit on top and dark below.
 * ez-tree grows conifers as closed cones. `H` metres tall, the first `bare` of it without live limbs, `reach` the longest limb, `lost` how many limbs are missing, `peak` how high in the crown
 * it is widest, `lean` how far the top is off to one side, `r` the trunk, `brush` the size of one spray, `gap` how far they stand apart along a limb.
 */
function pine({ seed, H, bare, reach, whorls, limbs, lost, peak, lean, r: r0, brush, gap }) {
  const { R, add, cross, norm, stick, spray, along, done } = kit(seed);
  // The stem.
  const way = R(0, 6.283), bend = R(0.4, 1) * lean, kink = R(-0.5, 0.5) * lean, stem = (t) => [Math.cos(way) * bend * t * t * H + Math.sin(way) * kink * Math.sin(t * 5) * H * 0.3, t * H, Math.sin(way) * bend * t * t * H - Math.cos(way) * kink * Math.sin(t * 5) * H * 0.3], thick = (t) => r0 * (1 - 0.9 * t ** 1.15) * (1 + 0.45 * Math.exp(-t * H / 0.5));
  stick(Array.from({ length: 12 }, (_, i) => { const t = (i / 11) ** 1.15; return [...stem(t), thick(t)]; }), 8, true);
  // Dead stubs of limbs that the shade killed.
  for (let i = 0; i < 6; i++) { const t = bare * R(0.5, 0.98), a = R(0, 6.283), l = R(0.35, 1.3), p = stem(t), d = [Math.cos(a), R(-0.15, 0.3), Math.sin(a)]; stick([[...p, 0.035], [...add(p, d, l * 0.6), 0.022], [...add(add(p, d, l), [0, R(-0.12, 0.1), 0]), 0.006]], 3, false); }
  const crown = [0, H * (bare + (1 - bare) * 0.45), 0], cr = [reach, H * (1 - bare) * 0.62, reach];
  /** Round the middle of the cloud a spray belongs to, `big` across, and a little round the whole crown. */
  const lit = (heart, big) => (q, v) => { const out = q.map((x, i) => (x - crown[i]) / cr[i]), own = q.map((x, i) => (x - heart[i]) / (i === 1 ? 0.7 : big)); return [norm(add(add(norm(own), norm(out), 0.55), [0, 1, 0], 0.3)), (0.5 + 0.34 * Math.min(1.1, Math.hypot(...out)) + 0.16 * Math.max(-1, Math.min(1, own[1]))) * (0.86 + 0.14 * v)]; };
  const shape = (t) => (t < peak ? 0.62 + 0.38 * Math.sin((t / peak) * 1.571) : Math.cos(((t - peak) / (1.06 - peak)) * 1.571) ** 0.8);
  let turn = R(0, 6.283);
  for (let j = 0; j < whorls; j++) {
    const n = Math.round(R(limbs[0], limbs[1])); turn += 2.4 + R(-0.4, 0.4);
    for (let i = 0; i < n; i++) {
      const c = Math.min(0.97, (j + R(-0.28, 0.28) + 0.3) / whorls);
      if (R(0, 1) < lost * (1.25 - 0.6 * c)) continue;
      const t = bare + (1 - bare) * c, a = turn + (i / n) * 6.283 + R(-0.35, 0.35), len = Math.max(0.7, reach * shape(c) * R(0.62, 1.12)), e0 = -0.12 + 0.95 * c ** 1.4 + R(-0.14, 0.14), up = R(0.35, 0.8) * (1 - 0.5 * c), drift = R(-0.3, 0.3), pts = [], N = 4;
      let p = stem(t);
      for (let k = 0; k < N; k++) { const f = k / (N - 1), e = e0 - 0.16 * Math.sin(f * 3.1) * (1 - c) + up * f * f, h = a + drift * f; pts.push([...p, Math.max(0.012, thick(t) * 0.42 * (1 - 0.88 * f))]); p = add(p, [Math.cos(h) * Math.cos(e), Math.sin(e), Math.sin(h) * Math.cos(e)], len / (N - 1)); }
      stick(pts, 3, true);
      const from = Math.max(0.3, 1 - 2.6 / len), m = Math.max(2, Math.round((len * (1 - from)) / gap)), by = lit(add(along(pts, (1 + from) / 2).p, [0, -0.15, 0]), Math.max(0.8, len * (1 - from) * 0.5 + 0.7));
      for (let q = 0; q < m; q++) {
        const f = from + (1 - from) * ((q + R(0.1, 0.9)) / m), { p: b, d } = along(pts, f), w = R(0.55, 1.15) * (q % 2 ? 1 : -1), lift = R(-0.1, 0.85), sd = norm(cross(d, [0, 1, 0]));
        spray(b, norm(add(add(d.map((x) => x * Math.cos(w)), sd, Math.sin(w)), [0, 1, 0], lift)), brush * R(0.78, 1.12) * (1.1 - 0.35 * f), by);
      }
      const { p: b, d } = along(pts, 0.93); spray(b, norm(add(d, [0, 1, 0], R(0.15, 0.5))), brush * R(0.85, 1.05), by);
    }
  }
  for (let i = 0; i < 4; i++) { const t = 0.95 + i * 0.013, a = turn + i * 2.4; spray(stem(t), norm([Math.cos(a) * (0.75 - i * 0.22), 1, Math.sin(a) * (0.75 - i * 0.22)]), brush * (0.8 - i * 0.06), lit(stem(0.95), 0.8)); }
  return done(r0, brush);
}
/**
 * A shrub: stems fanning out of the ground, leafy nearly from the foot, the outer ones arching over until their ends hang near the grass. Some reach higher than the rest and some
 * are missing, so it has a ragged top and holes. ez-tree makes a solid block. `reach` is how far it spreads, `stems` how many, the rest as above.
 */
function shrub({ seed, H, reach, stems, lost, r: r0, brush, gap }) {
  const { R, add, cross, norm, stick, spray, along, done } = kit(seed), heart = [0, H * 0.3, 0], big = [reach, H * 0.75, reach];
  const lit = (q, v) => { const o = q.map((x, i) => (x - heart[i]) / big[i]), l = Math.hypot(...o); return [norm(add(norm(o), [0, 1, 0], 0.35)), (0.26 + 0.52 * Math.min(1.1, l) ** 1.3 + 0.24 * Math.min(1, q[1] / H)) * (0.84 + 0.16 * v)]; };
  for (let i = 0; i < stems; i++) {
    if (R(0, 1) < lost) continue;
    const out = Math.sqrt((i + 0.5) / stems), a = i * 2.39996 + R(-0.4, 0.4), tall = H * (1.02 - 0.55 * out ** 2) * R(0.74, 1.08), far = reach * out * R(0.75, 1.1), foot = [Math.cos(a) * 0.12 * out, -0.03, Math.sin(a) * 0.12 * out], N = 4, pts = [];
    for (let k = 0; k < N; k++) { const f = k / (N - 1), up = Math.sin(f * (1.571 + 0.75 * out)) / Math.sin(Math.min(1.571, 1.571 + 0.75 * out)); pts.push([foot[0] + Math.cos(a) * far * f ** 1.25, foot[1] + tall * up, foot[2] + Math.sin(a) * far * f ** 1.25, Math.max(0.005, r0 * (1 - 0.8 * f))]); }
    stick(pts, 3, i % 2 === 0);
    const len = Math.hypot(far, tall), m = Math.max(3, Math.round((len * 0.9) / gap));
    for (let q = 0; q < m; q++) {
      const f = 0.06 + 0.9 * ((q + R(0.15, 0.85)) / m), { p, d } = along(pts, f), w = R(0, 6.283), side = norm(cross(d, [Math.cos(w), 0.3, Math.sin(w)]));
      spray(p, norm(add(add(d.map((x) => x * R(0.35, 0.9)), side, R(0.5, 1)), [0, 1, 0], R(0, 0.35))), brush * R(0.75, 1.1) * (1.08 - 0.3 * f), lit);
    }
    const { p, d } = along(pts, 0.94); spray(p, d, brush * R(0.7, 0.95), lit);
  }
  return done(r0, brush);
}
// name, preset, height in metres (no more than 21.8, see the 1500 below), twig picture (0 oak, 1 elm, 2 cottonwood, 3 small-leaved, 4 cedar, 5 pine; two of each in twigs.webp), overrides
const MODELS = [
  ['oakA', 'oak_medium', 10.5, 0, { seed: 35729, branch: { children: { 0: 7, 1: 5, 2: 3 }, segments: { 0: 8, 1: 5, 2: 3, 3: 3 } }, leaves: { count: 4, size: 7.0 } }],
  ['oakB', 'oak_large', 12.5, 0, { seed: 911, branch: { segments: { 0: 8, 1: 5, 2: 3, 3: 3 }, sections: { 3: 1 } }, leaves: { count: 4, size: 7.4 } }],
  ['elm', 'ash_medium', 11.5, 1, { seed: 36330, branch: { segments: { 0: 8, 1: 5, 2: 3, 3: 3 }, sections: { 0: 8, 1: 6, 2: 3, 3: 1 } }, leaves: { count: 4, size: 7.4 } }],
  ['cottonA', 'ash_large', 17, 2, { seed: 77, branch: { segments: { 0: 9, 1: 5, 2: 3, 3: 3 }, sections: { 0: 8, 1: 6, 2: 3, 3: 1 } }, leaves: { count: 4, size: 7.6 } }],
  ['cottonB', 'ash_medium', 15, 2, { seed: 4242, branch: { angle: { 1: 38 }, length: { 1: 32 }, segments: { 0: 9, 1: 5, 2: 3, 3: 3 }, sections: { 0: 8, 1: 6, 2: 3, 3: 1 } }, leaves: { count: 4, size: 7.6 } }],
  ['cedar', 'pine_medium', 6.5, 4, { seed: 13977, branch: { children: { 0: 105 }, angle: { 1: 72 }, start: { 1: 0.05 }, length: { 1: 20 }, segments: { 0: 6, 1: 3 }, sections: { 0: 8, 1: 3 }, force: { strength: 0.01 } }, leaves: { count: 8, size: 6.8, start: 0.12 } }],
  ['dead', 'oak_medium', 8.5, -1, { seed: 5150, branch: { gnarliness: { 1: 0.18, 2: 0.25, 3: 0.2 }, segments: { 0: 8, 1: 5, 2: 4, 3: 3 }, sections: { 3: 3 }, children: { 0: 7, 1: 4, 2: 4 } }, leaves: { count: 0 } }],
  ['bushA', shrub, 1.45, 3, { seed: 45590, reach: 1.2, stems: 19, lost: 0.14, r: 0.015, brush: 0.48, gap: 0.22 }],
  ['bushB', shrub, 2.3, 3, { seed: 88, reach: 1.25, stems: 17, lost: 0.12, r: 0.019, brush: 0.55, gap: 0.26 }],
  // Loblolly pines: one in its prime, a young one still limbed far down, and an old one with a flat, thin top.
  ['pineA', pine, 20.5, 5, { seed: 40, bare: 0.52, reach: 4.2, whorls: 10, limbs: [4, 6], lost: 0.24, peak: 0.36, lean: 0.03, r: 0.26, brush: 1.5, gap: 0.36 }],
  ['pineB', pine, 14, 5, { seed: 7131, bare: 0.28, reach: 2.9, whorls: 11, limbs: [4, 6], lost: 0.2, peak: 0.12, lean: 0.02, r: 0.19, brush: 1.35, gap: 0.38 }],
  ['pineC', pine, 21.4, 5, { seed: 1203, bare: 0.62, reach: 4.9, whorls: 7, limbs: [4, 6], lost: 0.24, peak: 0.55, lean: 0.06, r: 0.3, brush: 1.55, gap: 0.36 }],
];
/** Where a twig picture sits in twigs.webp, 4 across and 3 down, a little inside its edge. */
const cellUv = (leaf, q, u, v) => { const c = leaf * 2 + (q % 2), m = 0.006; return [(c % 4 + m + u * (1 - 2 * m)) / 4, 1 - (Math.floor(c / 4) + 1 - m - v * (1 - 2 * m)) / 3]; };
const bufs = [], models = [];
let at = 0;
for (const [name, preset, H, leaf, over] of MODELS) {
  let t;
  if (typeof preset === 'function') t = preset({ H, ...over });
  else {
    t = new Tree();
    t.options.copy(merge(P(preset), over));
    t.wood = [];
    const gb = t.generateBranch.bind(t);
    t.generateBranch = (b) => { const i = t.branches.indices.length; gb(b); t.wood.push({ level: b.level, i, n: t.branches.indices.length - i }); };
    t.createBranchesGeometry = t.createLeavesGeometry = t.createTrellis = () => {};
    t.generate();
  }
  const L = t.leaves, B = t.branches;
  const all = [...B.verts, ...L.verts];
  let top = 0; for (let i = 1; i < all.length; i += 3) top = Math.max(top, all[i]);
  const k = H / top;
  // Crown centre and size, from the leaves.
  const V = L.verts.length ? L.verts : B.verts;
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < V.length; i++) { lo[i % 3] = Math.min(lo[i % 3], V[i]); hi[i % 3] = Math.max(hi[i % 3], V[i]); }
  const c = lo.map((v, i) => ((v + hi[i]) / 2) * k), r = lo.map((v, i) => Math.max(0.01, ((hi[i] - v) / 2) * k));
  const lods = [];
  for (const lod of [0, 1]) {
    const vs = [], ix = [], map = new Map();
    for (const w of t.wood) {
      if (w.level > (leaf < 0 ? (lod ? 2 : 9) : preset === 'pine_medium' ? 0 : lod ? 1 : 2)) continue;
      for (let i = w.i; i < w.i + w.n; i++) {
        const j = B.indices[i];
        if (!map.has(j)) {
          map.set(j, vs.length);
          const p = [B.verts[j * 3] * k, B.verts[j * 3 + 1] * k, B.verts[j * 3 + 2] * k];
          const d = Math.hypot((p[0] - c[0]) / r[0], (p[1] - c[1]) / r[1], (p[2] - c[2]) / r[2]);
          vs.push({ p, n: [B.normals[j * 3], B.normals[j * 3 + 1], B.normals[j * 3 + 2]], uv: [B.uvs[j * 2], (p[1] / 1.6) % 1 * 0 + B.uvs[j * 2 + 1]], ao: leaf < 0 || p[1] < c[1] - r[1] ? 1 : Math.min(1, 0.45 + 0.5 * d), l: 0 });
        }
        ix.push(map.get(j));
      }
    }
    // Far model: every fifth card (every third of those grown here, which have few), grown to cover the same area. Grown on the spot they would stick out of the crown, and the tree would swell where this model
    // takes over from the other. So each is drawn in towards the middle by as much as it has grown outwards, the more so the nearer it is to the rim.
    const Q = leaf < 0 ? 0 : L.verts.length / 12, of = typeof preset === 'function' ? 3 : 5, step = lod ? of : 1, grow = lod ? (of === 3 ? 1.45 : 1.75) : 1;
    for (let q = 0; q < Q; q += step) {
      const o = vs.length, cx = [0, 1, 2].map((a) => (L.verts[q * 12 + a] + L.verts[q * 12 + 3 + a] + L.verts[q * 12 + 6 + a] + L.verts[q * 12 + 9 + a]) / 4 * k);
      const corner = [0, 1, 2, 3].map((e) => [0, 1, 2].map((a) => (L.verts[q * 12 + e * 3 + a] * k - cx[a]) * grow));
      const rim = cx.map((x, a) => (x - c[a]) / r[a]), out = rim.map((x, a) => x / r[a]), ol = Math.hypot(...out) || 1;
      const by = (1 - 1 / grow) * Math.max(...corner.map((q) => q.reduce((s, x, a) => s + (x * out[a]) / ol, 0))) * Math.min(1, Math.hypot(...rim)) ** 2;
      for (let e = 0; e < 4; e++) {
        const p = [0, 1, 2].map((a) => cx[a] + corner[e][a] - (out[a] / ol) * by);
        const v = [0, 1, 2].map((a) => (p[a] - c[a]) / r[a]), d = Math.hypot(...v);
        const n = L.n ? L.n.slice((q * 4 + e) * 3, (q * 4 + e) * 3 + 3) : [v[0], v[1] * 0.9 + 0.3, v[2]], nl = Math.hypot(...n) || 1;
        vs.push({ p, n: n.map((x) => x / nl), uv: cellUv(leaf, q + (q >> 2), L.uvs[q * 8 + e * 2], L.uvs[q * 8 + e * 2 + 1]), ao: L.ao ? L.ao[q * 4 + e] : Math.min(1, 0.42 + 0.46 * Math.min(1.1, d) ** 1.6 + 0.14 * Math.max(0, v[1])), l: 0.6 + 0.4 * L.uvs[q * 8 + e * 2 + 1] });
      }
      ix.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    const vb = Buffer.alloc(vs.length * 16), big = vs.length > 65535, ib = Buffer.alloc(ix.length * (big ? 4 : 2));
    vs.forEach((v, i) => {
      v.p.forEach((x, a) => vb.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(x * 1500))), i * 16 + a * 2));
      vb.writeUInt8(Math.round(v.ao * 255), i * 16 + 6); vb.writeUInt8(v.l * 255, i * 16 + 7);
      v.n.forEach((x, a) => vb.writeInt8(Math.round(Math.max(-1, Math.min(1, x)) * 127), i * 16 + 8 + a));
      vb.writeUInt16LE(Math.round(v.uv[0] * 65535), i * 16 + 12); vb.writeUInt16LE(Math.round(v.uv[1] * 65535), i * 16 + 14);
    });
    ix.forEach((x, i) => (big ? ib.writeUInt32LE(x, i * 4) : ib.writeUInt16LE(x, i * 2)));
    const pad = Buffer.alloc((4 - (ib.length % 4)) % 4);
    lods.push({ v: at, nv: vs.length, i: at + vb.length, ni: ix.length, big });
    bufs.push(vb, ib, pad); at += vb.length + ib.length + pad.length;
  }
  models.push({ name, h: H, leaf, step: typeof preset === 'function' ? 3 : 5, r: Math.max(r[0] + Math.abs(c[0]), r[2] + Math.abs(c[2])), trunk: t.options.branch.radius[0] * k, lods });
  console.log(name, 'tris', lods.map((l) => l.ni / 3).join(' / '), 'radius', models.at(-1).r.toFixed(1), 'twig', (t.options.leaves.size * k).toFixed(2) + ' m', 'cards', L.verts.length / 12, 'trunk', models.at(-1).trunk.toFixed(2));
}
const head = Buffer.from(JSON.stringify({ models })), len = Buffer.alloc(4), padH = Buffer.alloc((4 - (head.length % 4)) % 4, 32);
len.writeUInt32LE(head.length + padH.length);
writeFileSync(out, Buffer.concat([len, head, padH, ...bufs]));
console.log('KB', Math.round((at + head.length) / 1024));
