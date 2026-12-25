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
// name, preset, height in metres, twig picture (0 oak, 1 elm, 2 cottonwood, 3 small-leaved, 4 cedar, 5 pine; two of each in twigs.webp), overrides
const MODELS = [
  ['oakA', 'oak_medium', 10.5, 0, { seed: 35729, branch: { children: { 0: 7, 1: 5, 2: 3 }, segments: { 0: 8, 1: 5, 2: 3, 3: 3 } }, leaves: { count: 4, size: 7.0 } }],
  ['oakB', 'oak_large', 12.5, 0, { seed: 911, branch: { segments: { 0: 8, 1: 5, 2: 3, 3: 3 }, sections: { 3: 1 } }, leaves: { count: 4, size: 7.4 } }],
  ['elm', 'ash_medium', 11.5, 1, { seed: 36330, branch: { segments: { 0: 8, 1: 5, 2: 3, 3: 3 }, sections: { 0: 8, 1: 6, 2: 3, 3: 1 } }, leaves: { count: 4, size: 7.4 } }],
  ['cottonA', 'ash_large', 17, 2, { seed: 77, branch: { segments: { 0: 9, 1: 5, 2: 3, 3: 3 }, sections: { 0: 8, 1: 6, 2: 3, 3: 1 } }, leaves: { count: 4, size: 7.6 } }],
  ['cottonB', 'ash_medium', 15, 2, { seed: 4242, branch: { angle: { 1: 38 }, length: { 1: 32 }, segments: { 0: 9, 1: 5, 2: 3, 3: 3 }, sections: { 0: 8, 1: 6, 2: 3, 3: 1 } }, leaves: { count: 4, size: 7.6 } }],
  ['cedar', 'pine_medium', 6.5, 4, { seed: 13977, branch: { children: { 0: 105 }, angle: { 1: 72 }, start: { 1: 0.05 }, length: { 1: 20 }, segments: { 0: 6, 1: 3 }, sections: { 0: 8, 1: 3 }, force: { strength: 0.01 } }, leaves: { count: 8, size: 6.8, start: 0.12 } }],
  ['dead', 'oak_medium', 8.5, -1, { seed: 5150, branch: { gnarliness: { 1: 0.18, 2: 0.25, 3: 0.2 }, segments: { 0: 8, 1: 5, 2: 4, 3: 3 }, sections: { 3: 3 }, children: { 0: 7, 1: 4, 2: 4 } }, leaves: { count: 0 } }],
  ['bushA', 'bush_1', 1.7, 3, { seed: 45590, branch: { sections: { 1: 3, 2: 2, 3: 1 }, segments: { 0: 3, 1: 3, 2: 3, 3: 3 } }, leaves: { count: 7, size: 4.6 } }],
  ['bushB', 'bush_2', 2.3, 3, { seed: 88, branch: { sections: { 1: 3, 2: 2, 3: 1 }, segments: { 0: 3, 1: 3, 2: 3, 3: 3 } }, leaves: { count: 6, size: 4.6 } }],
  // Loblolly pine: a tall bare trunk and a loose, open crown.
  ['pineA', 'pine_large', 21, 5, { seed: 40, branch: { children: { 0: 44 }, angle: { 1: 66 }, start: { 1: 0.5 }, length: { 1: 17 }, gnarliness: { 0: 0.02, 1: 0.16 }, segments: { 0: 8, 1: 4 }, sections: { 0: 10, 1: 5 }, force: { strength: 0.012 } }, leaves: { count: 11, size: 7.0, start: 0.2 } }],
  ['pineB', 'pine_large', 17, 5, { seed: 7131, branch: { children: { 0: 40 }, angle: { 1: 62 }, start: { 1: 0.42 }, length: { 1: 19 }, gnarliness: { 0: 0.03, 1: 0.18 }, segments: { 0: 8, 1: 4 }, sections: { 0: 10, 1: 5 }, force: { strength: 0.012 } }, leaves: { count: 11, size: 7.2, start: 0.2 } }],
];
/** Where a twig picture sits in twigs.webp, 4 across and 3 down, a little inside its edge. */
const cellUv = (leaf, q, u, v) => { const c = leaf * 2 + (q % 2), m = 0.006; return [(c % 4 + m + u * (1 - 2 * m)) / 4, 1 - (Math.floor(c / 4) + 1 - m - v * (1 - 2 * m)) / 3]; };
const bufs = [], models = [];
let at = 0;
for (const [name, preset, H, leaf, over] of MODELS) {
  const t = new Tree();
  t.options.copy(merge(P(preset), over));
  t.wood = [];
  const gb = t.generateBranch.bind(t);
  t.generateBranch = (b) => { const i = t.branches.indices.length; gb(b); t.wood.push({ level: b.level, i, n: t.branches.indices.length - i }); };
  t.createBranchesGeometry = t.createLeavesGeometry = t.createTrellis = () => {};
  t.generate();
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
      const max = preset.startsWith('pine') ? 0 : lod ? 1 : 2;
      if (w.level > max && leaf >= 0) continue;
      if (lod && leaf < 0 && w.level > 2) continue;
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
    // Far model: every fifth card, grown to cover the same area. Grown on the spot they would stick out of the crown, and the tree would swell where this model
    // takes over from the other. So each is drawn in towards the middle by as much as it has grown outwards, the more so the nearer it is to the rim.
    const Q = leaf < 0 ? 0 : L.verts.length / 12, step = lod ? 5 : 1, grow = lod ? 1.75 : 1;
    for (let q = 0; q < Q; q += step) {
      const o = vs.length, cx = [0, 1, 2].map((a) => (L.verts[q * 12 + a] + L.verts[q * 12 + 3 + a] + L.verts[q * 12 + 6 + a] + L.verts[q * 12 + 9 + a]) / 4 * k);
      const corner = [0, 1, 2, 3].map((e) => [0, 1, 2].map((a) => (L.verts[q * 12 + e * 3 + a] * k - cx[a]) * grow));
      const rim = cx.map((x, a) => (x - c[a]) / r[a]), out = rim.map((x, a) => x / r[a]), ol = Math.hypot(...out) || 1;
      const by = (1 - 1 / grow) * Math.max(...corner.map((q) => q.reduce((s, x, a) => s + (x * out[a]) / ol, 0))) * Math.min(1, Math.hypot(...rim)) ** 2;
      for (let e = 0; e < 4; e++) {
        const p = [0, 1, 2].map((a) => cx[a] + corner[e][a] - (out[a] / ol) * by);
        const v = [0, 1, 2].map((a) => (p[a] - c[a]) / r[a]), d = Math.hypot(...v);
        const n = [v[0], v[1] * 0.9 + 0.3, v[2]], nl = Math.hypot(...n) || 1;
        vs.push({ p, n: n.map((x) => x / nl), uv: cellUv(leaf, q + (q >> 2), L.uvs[q * 8 + e * 2], L.uvs[q * 8 + e * 2 + 1]), ao: Math.min(1, 0.42 + 0.46 * Math.min(1.1, d) ** 1.6 + 0.14 * Math.max(0, v[1])), l: 0.6 + 0.4 * L.uvs[q * 8 + e * 2 + 1] });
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
  models.push({ name, h: H, leaf, r: Math.max(r[0] + Math.abs(c[0]), r[2] + Math.abs(c[2])), trunk: t.options.branch.radius[0] * k, lods });
  console.log(name, 'tris', lods.map((l) => l.ni / 3).join(' / '), 'radius', models.at(-1).r.toFixed(1), 'twig', (t.options.leaves.size * k).toFixed(2) + ' m', 'cards', L.verts.length / 12, 'trunk', models.at(-1).trunk.toFixed(2));
}
const head = Buffer.from(JSON.stringify({ models })), len = Buffer.alloc(4), padH = Buffer.alloc((4 - (head.length % 4)) % 4, 32);
len.writeUInt32LE(head.length + padH.length);
writeFileSync(out, Buffer.concat([len, head, padH, ...bufs]));
console.log('KB', Math.round((at + head.length) / 1024));
