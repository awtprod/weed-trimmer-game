// Slivers too small for the texture bake never got any paint: they come out black and mirror smooth. This gives each of them the paint of the nearest piece that did.
// node tools/art/mend.mjs <node_modules with gltf-transform, sharp and meshoptimizer> [--write] <file.glb …>   Without --write it only counts.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { readFileSync, writeFileSync } from 'node:fs';
const [mods, ...rest] = process.argv.slice(2), write = rest.includes('--write'), need = createRequire(`${mods}/x.js`), get = (n) => import(pathToFileURL(need.resolve(n)).href);
const { NodeIO } = await get('@gltf-transform/core'), { ALL_EXTENSIONS, EXTMeshoptCompression } = await get('@gltf-transform/extensions'), { MeshoptDecoder, MeshoptEncoder } = await get('meshoptimizer'), sharp = need('sharp');
await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const pixels = async (t) => { const { data, info } = await sharp(t.getImage()).removeAlpha().raw().toBuffer({ resolveWithObject: true }), { width: w, height: h, channels: c } = info; return (u, v) => { const o = (Math.min(h - 1, Math.floor((v - Math.floor(v)) * h)) * w + Math.min(w - 1, Math.floor((u - Math.floor(u)) * w))) * c; return Math.max(data[o], data[o + 1], data[o + 2]); }; };
for (const file of rest.filter((f) => !f.startsWith('--'))) {
  const doc = await io.readBinary(readFileSync(file)); let mended = 0;
  for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) {
    const mat = prim.getMaterial(), ct = mat?.getBaseColorTexture(), rt = mat?.getMetallicRoughnessTexture(), U = prim.getAttribute('TEXCOORD_0'), P = prim.getAttribute('POSITION'), I = prim.getIndices();
    if (!ct || !rt || !U || !I) { console.log(`${file} ${mesh.getName()}: nothing to go by`); continue; }
    const c = await pixels(ct), r = await pixels(rt), n = I.getCount() / 3, ix = I.getArray(), e = [0, 0, 0], pos = new Float64Array(P.getCount() * 3), uv = new Float64Array(P.getCount() * 2);
    for (let i = 0; i < P.getCount(); i++) { P.getElement(i, e); pos.set(e, i * 3); U.getElement(i, e); uv[i * 2] = e[0]; uv[i * 2 + 1] = e[1]; }
    const mid = new Float64Array(n * 3), nor = new Float64Array(n * 3), muv = new Float64Array(n * 2), area = new Float64Array(n), bare = new Uint8Array(n);
    for (let t = 0; t < n; t++) { const [a, b, d] = [ix[t * 3], ix[t * 3 + 1], ix[t * 3 + 2]], p = (i, k) => pos[i * 3 + k], u = [0, 1, 2].map((k) => p(b, k) - p(a, k)), v = [0, 1, 2].map((k) => p(d, k) - p(a, k)), x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...x) || 1e-12;
      for (let k = 0; k < 3; k++) { mid[t * 3 + k] = (p(a, k) + p(b, k) + p(d, k)) / 3; nor[t * 3 + k] = x[k] / l; } area[t] = l / 2; for (let k = 0; k < 2; k++) muv[t * 2 + k] = (uv[a * 2 + k] + uv[b * 2 + k] + uv[d * 2 + k]) / 3;
      const at = [[muv[t * 2], muv[t * 2 + 1]], ...[a, b, d].map((i) => [uv[i * 2] * 0.7 + muv[t * 2] * 0.3, uv[i * 2 + 1] * 0.7 + muv[t * 2 + 1] * 0.3])]; bare[t] = at.filter(([q, w]) => c(q, w) <= 2 && r(q, w) <= 6).length >= 3 ? 1 : 0; }
    // Bare triangles that share corners belong together and get one colour, or it would run across the whole texture between them.
    const up = Int32Array.from({ length: P.getCount() }, (_, i) => i), top = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, own = new Uint8Array(P.getCount());
    for (let t = 0; t < n; t++) for (let j = 0; j < 3; j++) { if (bare[t]) up[top(ix[t * 3 + j])] = top(ix[t * 3]); else own[ix[t * 3 + j]] = 1; }
    const lots = new Map(); let shared = 0, A = 0, B = 0;
    for (let t = 0; t < n; t++) { A += area[t]; if (!bare[t]) continue; B += area[t]; const k = top(ix[t * 3]), g = lots.get(k) ?? { t: [], shared: false }; g.t.push(t); if ([0, 1, 2].some((j) => own[ix[t * 3 + j]])) g.shared = true; lots.set(k, g); }
    let far = 0;
    for (const g of lots.values()) { if (g.shared) { shared += g.t.length; continue; } const m = [0, 0, 0], q = [0, 0, 0]; let w = 0; for (const t of g.t) { const a = area[t] + 1e-12; w += a; for (let k = 0; k < 3; k++) { m[k] += mid[t * 3 + k] * a; q[k] += nor[t * 3 + k] * a; } } const l = Math.hypot(...q) || 1; for (let k = 0; k < 3; k++) { m[k] /= w; q[k] /= l; }
      let best = 1e9, who = -1; for (let t = 0; t < n; t++) { if (bare[t]) continue; const d = Math.hypot(mid[t * 3] - m[0], mid[t * 3 + 1] - m[1], mid[t * 3 + 2] - m[2]) * (2.2 - (nor[t * 3] * q[0] + nor[t * 3 + 1] * q[1] + nor[t * 3 + 2] * q[2])); if (d < best) { best = d; who = t; } }
      far = Math.max(far, best); for (const t of g.t) for (let j = 0; j < 3; j++) U.setElement(ix[t * 3 + j], [muv[who * 2], muv[who * 2 + 1]]); mended += g.t.length; }
    console.log(`${file.split('/').pop()} ${mesh.getName()}: ${bare.reduce((a, b) => a + b, 0)} of ${n} triangles bare, ${((100 * B) / A).toFixed(2)}% of the surface, in ${lots.size} bits; ${shared} share corners with painted ones and stay`);
  }
  if (write && mended) { doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE }); const out = await io.writeBinary(doc); console.log(`  ${file}: ${mended} mended, ${readFileSync(file).length} -> ${out.length} bytes`); writeFileSync(file, out); }
}
