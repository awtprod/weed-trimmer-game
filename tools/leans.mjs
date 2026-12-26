// Do falling trees go through things? Trees brought down onto their own stems, standing trees, each other and a house, with the wood measured place by place.
// node tools/leans.mjs [url]   Q=off shows what it was like without contact, Q=pics takes pictures. LIMIT=wind|truck|standing|heap|house runs one part.
import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 960, height: 540 } }), bad = [], Q = process.env.Q;
p.on('pageerror', (e) => { bad.push('page error ' + e.message); console.log(e.stack.slice(0, 400)); });
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto((process.argv[2] || process.env.URL || 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 90000 });
await p.evaluate(async (off) => {
  const g = bu.game, w = bu.world, W = w.timber, T = bu.THREE; bu.menu.h.play(bu.missions[0]); await new Promise((d) => setTimeout(d, 400)); bu.input.poll = () => {}; g.openT = 9; for (let i = 0; i < 30; i++) g.update(1 / 60); document.getElementById('hud').hidden = true;
  if (off) W.meet = () => {};
  let seed = 7; Math.random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const still = { x: 0, y: -999, z: 0, s: 0, c: 1, vx: 0, vz: 0 };
  // Wood of a tree or stem that is standing, sampled the same way as report() does for a fallen one.
  const post = (t) => { const K = W.trunks[t.model], h = w.forest.size(t.model).h, up = t.stub || h * t.s * 0.9, r = (y) => { const f = Math.min(y / t.s / K.step, K.rings.length - 1), i = Math.min(Math.floor(f), K.rings.length - 2), a = K.rings[i], c = K.rings[i + 1], u = f - i, end = (K.rings.length - 1) * K.step, m = y / t.s; return [(a.x + (c.x - a.x) * u) * t.s, (a.z + (c.z - a.z) * u) * t.s, (a.r + (c.r - a.r) * u) * t.s * (m > end ? 1 - 0.85 * (m - end) / (h - end) : 1)]; };
    const C = Math.cos(t.rot), S = Math.sin(t.rot); return Array.from({ length: 41 }, (_, i) => { const y = (up * i) / 40, [x, z, q] = r(y); return [t.x + x * C + z * S, t.y + y, t.z + z * C - x * S, q]; }); };
  // Deepest overlap of two runs of wood: every piece of one against every piece of the other. Flat ends count as flat,
  // except where the foot of a fallen tree meets the top of a broken stem corner to corner: there the outer 0.4 is splinters among splinters.
  const by = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), deep = (A, B, torn) => { let m = 0; for (let i = 0; i < 40; i++) for (let k = 0; k < 40; k++) { const a = A[i], a2 = A[i + 1], c = B[k], c2 = B[k + 1], u = [a2[0] - a[0], a2[1] - a[1], a2[2] - a[2]], v = [c2[0] - c[0], c2[1] - c[1], c2[2] - c[2]], d = [a[0] - c[0], a[1] - c[1], a[2] - c[2]], dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2], uu = dot(u, u), vv = dot(v, v), uv = dot(u, v), D = uu * vv - uv * uv; if (D < 1e-9) continue; const s = (uv * dot(v, d) - dot(u, d) * vv) / D, t = (uv * s + dot(v, d)) / vv; if (s < 0 || s > 1 || t < 0 || t > 1) continue; const q = Math.hypot(...[0, 1, 2].map((j) => d[j] + u[j] * s - v[j] * t)); if (torn && q > 0.6 * (a[3] + c[3]) && by(a, A[0]) < a[3] && by(c2, B[40]) < c[3]) continue; m = Math.max(m, a[3] + c[3] - q); } return m; };
  const inside = (A, blocks) => { let m = 0; for (const [x, y, z, r] of A) for (const c of blocks) { const e = new T.Vector3(x, y, z).sub(c.c), o = Math.max(Math.abs(e.dot(c.x)) - c.h.x, Math.abs(e.dot(c.y)) - c.h.y, Math.abs(e.dot(c.z)) - c.h.z); if (o < 0) m = Math.max(m, Math.min(-o + r, 2)); } return m; };
  window.S = { run(trees, stand, blocks, secs) { let worst = 0, end = 0, where = '', last = ''; const t0 = []; for (let i = 0; i < secs * 60; i++) { const q0 = performance.now(); W.update(1 / 60, still); t0.push(performance.now() - q0);
      if (i % 3 && i < secs * 60 - 1) continue; const R = W.report().filter((r) => !r.limb); end = 0;
      const see = (d, n) => { if (d > worst) { worst = d; where = `${n} at ${(i / 60).toFixed(1)} s`; } if (d > end) { end = d; last = n; } };
      for (let a = 0; a < R.length; a++) { for (const t of trees) if (t.stub) see(deep(R[a].stem, post(t), true), 'stem'); for (const t of stand) see(deep(R[a].stem, post(t)), 'standing'); for (let c = a + 1; c < R.length; c++) see(deep(R[a].stem, R[c].stem), `log ${R[a].model}/${R[c].model}`); if (blocks.length) see(inside(R[a].stem, blocks), 'building'); } }
    // Something may have slid off just now. It gets another 20 s to come to rest.
    let more = 0; while (W.report().some((r) => !r.asleep) && more < 1200) { W.update(1 / 60, still); more++; }
    const R = W.report(); t0.sort((a, b) => a - b); return { worst, end, more: more / 60, where: where + '; end ' + last, awake: R.filter((r) => !r.asleep).map((r) => `${r.limb ? 'limb' : 'model ' + r.model} v ${r.v.toFixed(2)} w ${r.w.toFixed(2)} lean ${r.lean.toFixed(0)} on ${r.on}`), hung: R.filter((r) => !r.limb && r.on).length, trees: R.filter((r) => !r.limb).length, low: Math.min(...R.map((r) => r.low)), ms: [t0[t0.length >> 1], t0[t0.length - 1]] }; },
    tree(x, z, m, s = 1) { return { x, y: w.land.ground(x, z), z, s, rot: Math.random() * 6, kind: 0, model: m, alive: true }; }, still };
}, Q === 'off');
const shot = async (name, d, up, a) => { if (Q !== 'pics') return; await p.evaluate(({ d, up, a }) => { const c = bu.game.cam, o = window.LOOK, x = o.x + Math.sin(a) * d, z = o.z + Math.cos(a) * d; c.position.set(x, bu.world.land.ground(x, z) + up, z); c.up.set(0, 1, 0); c.lookAt(o.x, o.y, o.z); c.fov = 55; for (let i = 0; i < 10; i++) bu.draw(1 / 60); }, { d, up, a }); await p.screenshot({ path: `tools/shots/lean-${name}.png` }); };
const say = (name, r, lim = 0.12) => { const ok = r.end < lim && r.worst < lim * 2.5 && !r.awake.length && r.low > -0.15; if (!ok) bad.push(name); console.log(`${ok ? 'ok  ' : 'BAD '} ${name}: deepest ${r.worst.toFixed(2)} m (${r.where || 'none'}), at rest ${r.end.toFixed(2)} m, ${r.hung} of ${r.trees} leaning on something, step ${r.ms[0].toFixed(2)}/${r.ms[1].toFixed(1)} ms${r.awake.length ? ', STILL MOVING ' + r.awake.slice(0, 4).join('; ') : r.more ? `, all still ${r.more.toFixed(0)} s later` : ''}`); };

const part = process.env.LIMIT, want = (k) => !part || part === k;
const MODELS = [0, 1, 2, 3, 4, 5, 6, 9, 10, 11];
// Each snapped by wind from several sides, then knocked over by the truck.
for (const how of ['snapped by wind', 'hit by the truck']) {
  if (!want(how[0] === 's' ? 'wind' : 'truck')) continue;
  const r = await p.evaluate(({ how, MODELS }) => { const w = bu.world, W = w.timber, T = bu.THREE, g = bu.game, all = []; let k = 0; const sum = { worst: 0, end: 0, awake: [], hung: 0, trees: 0, low: 9, ms: [0, 0], where: '' };
    for (let round = 0; round < 3; round++) { W.clear(); const ts = []; for (const m of MODELS) { const a = w.land.roads.at(g.road, g.s + (40 + (m + round * 0.4) * 34) * g.mission.dir), off = (g.road.half + 6) * (k++ % 2 ? 1 : -1), t = S.tree(a.x - a.tz * off, a.z + a.tx * off, m, 0.9 + Math.random() * 0.4); ts.push(t);
        if (how[0] === 's') { const R = Math.random; let n = 0; Math.random = () => (n++ ? R() : 0.1); W.uproot(t); Math.random = R; const L = W.kinds[m].logs.filter((l) => l?.on).at(-1), h = Math.random() * 6.28, v = 3 + round * 5; L.v.set(Math.cos(h) * v, 1, Math.sin(h) * v); L.w.set(Math.sin(h) * 0.8, 0.2, -Math.cos(h) * 0.8); }
        else W.fell(t, new T.Vector3(a.tx, 0, a.tz).multiplyScalar((9 + round * 9) * g.mission.dir), k % 2 ? 1 : -1); }
      const q = S.run(ts, [], [], 14); if (q.worst > sum.worst) { sum.worst = q.worst; sum.where = q.where; } sum.end = Math.max(sum.end, q.end); sum.awake.push(...q.awake); sum.hung += q.hung; sum.trees += q.trees; sum.low = Math.min(sum.low, q.low); sum.ms = [Math.max(sum.ms[0], q.ms[0]), Math.max(sum.ms[1], q.ms[1])]; const h = W.report().find((l) => !l.limb && l.on); const t = ts.find((t) => h && Math.hypot(t.x - h.x, t.z - h.z) < 14); if (t) { window.LOOK = { x: t.x, y: t.y + 1.5, z: t.z }; }
        if (q.awake.length) { const L = W.moving.at(-1), s = []; for (let i = 0; i < 480; i++) { W.update(1 / 60, S.still); if (i % 60 === 0) s.push(`${L.asleep ? 'z' : L.v.length().toFixed(2)} (${L.p.y - w.land.ground(L.p.x, L.p.z) | 0} m up, on ${L.on1.length}/${L.on2.length}/${L.on3.length}${L.rests ? ' rests' : ''})`); } sum.awake.push('then ' + s.join(' ')); } }
    return sum; }, { how, MODELS });
  say(how, r); await shot(how[0] === 's' ? 'snap' : 'truck', 13, 3, 1);
}
// Into a stand of trees that is still up, and a heap of trees brought down on one another.
for (const how of ['into standing trees', 'on top of each other']) {
  if (!want(how[0] === 'i' ? 'standing' : 'heap')) continue;
  const r = await p.evaluate(({ how }) => { const w = bu.world, W = w.timber, T = bu.THREE, g = bu.game; W.clear(); const a = w.land.roads.at(g.road, g.s + 90 * g.mission.dir), off = g.road.half + 30, X = a.x - a.tz * off, Z = a.z + a.tx * off, ts = [], st = [], mix = [0, 3, 9, 10, 1, 5];
    if (how[0] === 'i') { for (let i = 0; i < 9; i++) { const h = (i / 9) * 6.283; st.push(S.tree(X + Math.cos(h) * 7, Z + Math.sin(h) * 7, mix[i % 6], 1.1)); } W.around.tree = ((was) => (x, z, r, f) => { was(x, z, r, f); for (const t of st) f(t); })((window.WAS ??= W.around.tree)); for (const t of st) { t.near = 1; }
      for (let i = 0; i < 9; i++) { const h = ((i + 0.05) / 9) * 6.283, t = S.tree(X + Math.cos(h) * 0.9 * (i % 3), Z + Math.sin(h) * 0.9 * (i % 3), mix[(i * 2 + 1) % 6], 0.9); if (i % 3 === 0 && i) continue; ts.push(t); W.fell(t, new T.Vector3(Math.cos(h), 0, Math.sin(h)).multiplyScalar(14), i % 2 ? 1 : -1); } }
    else { for (let i = 0; i < 12; i++) { const h = (i / 12) * 6.283, t = S.tree(X + Math.cos(h) * 8, Z + Math.sin(h) * 8, mix[i % 6], 0.9 + (i % 3) * 0.1); ts.push(t); W.uproot(t); const L = W.moving.at(-1), N = W.kinds[t.model].logs.filter((l) => l?.on).sort((p, q) => Math.hypot(p.p.x - t.x, p.p.z - t.z) - Math.hypot(q.p.x - t.x, q.p.z - t.z))[0]; N.v.set(-Math.cos(h) * 4, 0.6, -Math.sin(h) * 4); N.w.set(-Math.sin(h), 0, Math.cos(h)); } }
    window.LOOK = { x: X, y: w.land.ground(X, Z) + 2, z: Z }; const q = S.run(ts, st, [], 18); if (window.WAS) W.around.tree = window.WAS; return q; }, { how });
  say(how, r, 0.15); await shot(how[0] === 'i' ? 'standing' : 'heap', 20, 5, 2);
}
// Onto a house.
const house = want('house') && await p.evaluate(() => { const w = bu.world, W = w.timber, T = bu.THREE; W.clear(); const h = w.structures.find((s) => s.kind === 'house' && s.alive === s.parts.length) ?? w.structures.find((s) => /house|home|barn/.test(s.kind)); if (!h) return null; const ts = [], blocks = []; w.blocksNear(h.x, h.z, h.r + 14, (b) => blocks.push(b));
  for (let i = 0; i < 5; i++) { const a = i * 1.256 + 0.4, d = h.r + 1.5, t = S.tree(h.x + Math.cos(a) * d, h.z + Math.sin(a) * d, [0, 3, 9, 10, 5][i], 1.1); if (blocks.some((b) => b.c.distanceTo(new T.Vector3(t.x, t.y + 1, t.z)) < 1.2)) continue; ts.push(t); W.uproot(t); const N = W.kinds[t.model].logs.filter((l) => l?.on).at(-1); N.v.set(-Math.cos(a) * 3, 0.4, -Math.sin(a) * 3); N.w.set(-Math.sin(a) * 0.9, 0, Math.cos(a) * 0.9); }
  window.LOOK = { x: h.x, y: h.y + 3, z: h.z }; window.H = h; return { kind: h.kind, n: blocks.length, ...S.run(ts, [], blocks, 18) }; });
if (house) { say(`onto a ${house.kind} (${house.n} pieces)`, house, 0.2); await shot('house', 24, 7, 0.6);
  // Take the building away: what lay on it has to come down.
  const fall = await p.evaluate(() => { const W = bu.world.timber, was = W.report().filter((r) => !r.limb && r.on).length; for (const q of H.parts) if (q.live) { q.live = false; bu.world.field.hide(q); } for (const c of H.colliders) c.on = false; H.alive = 0; H.touched = true; for (let i = 0; i < 900; i++) W.update(1 / 60, S.still); return { was, up: W.report().filter((r) => r.low > 1.5 + r.plate && !r.on).map((r) => `${r.limb ? 'limb' : 'model ' + r.model} low ${r.low.toFixed(1)} plate ${r.plate.toFixed(1)} on ${r.on} asleep ${r.asleep} ` + W.kinds.flatMap((k) => k.logs).filter((l) => l?.on && Math.abs(l.p.x - r.x) + Math.abs(l.p.z - r.z) < 0.01).map((l) => `trees ${l.on1.map((t) => t.stub)} blocks ${l.on2.map((b) => b.on() + ' ' + b.c.toArray().map((q) => q.toFixed(1)) + ' h ' + b.h.toArray().map((q) => q.toFixed(1)))} logs ${l.on3.map((o) => o.limb + ' ' + o.model + ' ' + o.asleep)}`)) }; });
  console.log(`${fall.up.length ? 'BAD ' : 'ok  '} house gone: ${fall.was} were leaning, ${fall.up.length} left in the air ${fall.up}`); if (fall.up.length) bad.push('left in the air'); }
await b.close(); console.log(bad.length ? 'FAILED: ' + bad.join(', ') : 'ok: nothing falls through anything'); process.exit(bad.length ? 1 : 0);
