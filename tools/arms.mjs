// Does any part of an arm or a leg go through anything in the cab? Checks both people's skin and clothes against every surface in there: in every pose, on the way from each pose
// to each other one, all round the steering wheel, and in a real run. node tools/arms.mjs [poses|wheel|run …]
// SHOW=40 lists more of them, MOST=0.02 allows two centimetres.
import { chromium } from 'playwright-core';
const want = process.argv.slice(2), b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 480, height: 270 } }); p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'low' })));
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
await p.evaluate(async () => { window.CAB = (await import('/src/vehicle/cab.ts')).CAB; });
await p.evaluate(() => {
  const g = bu.game, H = g.hero, T = bu.THREE, V = () => new T.Vector3();
  let s = 7; window.rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  bu.menu.h.play(bu.missions[0]); g.openT = 9; g.mode = 'cab'; bu.input.poll = () => Object.assign(bu.input, { back: 0.6, steer: 0, brake: 0, boost: false }); for (let i = 0; i < 40; i++) g.update(1 / 60);
  H.root.updateMatrixWorld(true);
  // Everything solid in there, in the truck's own space, in a grid of four-centimetre cells. The steering wheel turns, so it has its own.
  const inv = new T.Matrix4(), C = 0.04, key = (x, y, z) => ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512);
  const grid = () => ({ t: [], n: [], cells: new Map() });
  const put = (G, name, a, b, c) => { const i = G.t.length / 9; G.t.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z); G.n.push(name);
    const lo = [Math.min(a.x, b.x, c.x), Math.min(a.y, b.y, c.y), Math.min(a.z, b.z, c.z)].map((v) => Math.floor(v / C)), hi = [Math.max(a.x, b.x, c.x), Math.max(a.y, b.y, c.y), Math.max(a.z, b.z, c.z)].map((v) => Math.floor(v / C));
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) { const k = key(x, y, z), l = G.cells.get(k); l ? l.push(i) : G.cells.set(k, [i]); } };
  const fill = (G, m, M, name) => { const q = m.geometry, P = q.getAttribute('position'), I = q.index, n = I ? I.count : P.count, v = [V(), V(), V()]; let k = 0;
    for (let i = 0; i < n; i += 3) { for (let j = 0; j < 3; j++) v[j].fromBufferAttribute(P, I ? I.getX(i + j) : i + j).applyMatrix4(M); if (G === fixed && (v.every((a) => a.x > 1.15 || a.x < -1.15) || v.every((a) => a.y < 0.05) || v.every((a) => a.y > 1.35) || v.every((a) => a.z < -0.5) || v.every((a) => a.z > 1.35))) continue; put(G, name, ...v); k++; } return k; };
  const fixed = grid(), wheel = grid(), names = [], people = new Set([H.weed.root, H.driver.root]); inv.copy(H.root.matrixWorld).invert();
  const walk = (o, tag, on) => { if (people.has(o) || !o.visible) return; const t = o === H.helm ? 'wheel' : o === H.cabin ? 'cabin' : o === H.freshener ? 'tree' : tag; if (o.isMesh && o.geometry?.getAttribute('position') && t !== 'tree' && o.material.colorWrite !== false && o.name !== 'shade') {
      const M = new T.Matrix4().multiplyMatrices(t === 'wheel' ? new T.Matrix4().copy(H.helm.matrixWorld).invert() : inv, o.matrixWorld), name = `${t}.${o.parent.children.indexOf(o)}`, k = fill(t === 'wheel' ? wheel : fixed, o, M, name); if (k) names.push(`${name}:${k}`); }
    for (const c of o.children) walk(c, t, on); };
  walk(H.root, 'truck');
  window.solids = names.join(' ');
  /** How far along a..b the first surface comes, 1 when there is none. */
  const cross = (G, ax, ay, az, bx, by, bz) => { let best = 1, who = -1; const dx = bx - ax, dy = by - ay, dz = bz - az, f = Math.floor, x0 = f(Math.min(ax, bx) / C), x1 = f(Math.max(ax, bx) / C), y0 = f(Math.min(ay, by) / C), y1 = f(Math.max(ay, by) / C), z0 = f(Math.min(az, bz) / C), z1 = f(Math.max(az, bz) / C), t = G.t;
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) { const l = G.cells.get(key(x, y, z)); if (!l) continue; for (const i of l) { const o = i * 9, e1x = t[o + 3] - t[o], e1y = t[o + 4] - t[o + 1], e1z = t[o + 5] - t[o + 2], e2x = t[o + 6] - t[o], e2y = t[o + 7] - t[o + 1], e2z = t[o + 8] - t[o + 2];
      const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz; if (Math.abs(det) < 1e-12) continue; const q = 1 / det, sx = ax - t[o], sy = ay - t[o + 1], sz = az - t[o + 2], u = (sx * px + sy * py + sz * pz) * q; if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = (dx * qx + dy * qy + dz * qz) * q; if (v < 0 || u + v > 1) continue; const h = (e2x * qx + e2y * qy + e2z * qz) * q; if (h > 0 && h < best) { best = h; who = i; } } } cross.who = who; return best; };
  // The skin and cloth of each arm and leg, each spot with the bone it belongs to.
  const FING = ['thumb', 'index', 'middle', 'ring', 'pinky'], prep = (P) => { const arms = [], bone = (n) => P.rig.bones.get(n), at = P.rig.at;
    const own = (sd) => { const L = [['upper', `upperarm_${sd}`, `lowerarm_${sd}`], ['fore', `lowerarm_${sd}`, `hand_${sd}`]]; for (const f of FING) { L.push(['palm', `hand_${sd}`, `${f}_01_${sd}`]); L.push([f, `${f}_01_${sd}`, `${f}_02_${sd}`], [f, `${f}_02_${sd}`, `${f}_03_${sd}`], [f, `${f}_03_${sd}`, null]); } return L.map(([part, a, z]) => ({ part, a: bone(a), z: z && bone(z), name: a, ext: null })); };
    const legs = (sd) => [['thigh', `thigh_${sd}`, `calf_${sd}`], ['calf', `calf_${sd}`, `foot_${sd}`], ['foot', `foot_${sd}`, null]].map(([part, a, z]) => ({ part, a: bone(a), z: z && bone(z), name: a, ext: null }));
    for (const [sd, seg] of [['l', own('l')], ['r', own('r')], ['l', legs('l')], ['r', legs('r')]]) { const arm = { sd, seg, m: [] };
      for (const q of P.rig.meshes) { const G = q.geometry, sk = q.skeleton, si = G.getAttribute('skinIndex'), sw = G.getAttribute('skinWeight'), ps = G.getAttribute('position'), list = [], of = sk.bones.map((b0) => { let o = b0; while (o?.isBone) { const n = o.name; if (seg.some((e) => e.name === n)) return n; o = o.parent; } return null; });
        for (let i = 0; i < ps.count; i++) { let w = -1, k = 0, arms = 0; for (let j = 0; j < 4; j++) { const a = sw.getComponent(i, j), n = of[si.getComponent(i, j)]; if (n) arms += a; if (a > w) { w = a; k = si.getComponent(i, j); } } const n = of[k]; if (!n || arms < 0.9) continue; list.push({ i, n, p: V().fromBufferAttribute(ps, i).applyMatrix4(q.bindMatrix), si: [0, 1, 2, 3].map((j) => si.getComponent(i, j)), sw: [0, 1, 2, 3].map((j) => sw.getComponent(i, j)) }); }
        if (list.length) arm.m.push({ q, list }); }
      arms.push(arm); } return arms; };
  const A = { weed: prep(H.weed), driver: prep(H.driver) }, M4 = new T.Matrix4(), R = new T.Matrix4(), Q = new T.Quaternion(), hv = V(), a = V(), z = V(), v = V(), c = V(), u = V();
  window.arms = A; const SINK = 0.045;  // a thigh may press that far into the cushion under it
  /** Every spot on the wrong side of something, deepest first. */
  window.check = (who, step = 1) => { const P = H[who], out = []; P.root.updateMatrixWorld(true); H.helm.updateMatrixWorld(true); inv.copy(H.root.matrixWorld).invert(); const wi = new T.Matrix4().copy(H.helm.matrix).invert();
    for (const arm of A[who]) { for (const e of arm.seg) { (e.p ??= V()).setFromMatrixPosition(e.a.matrixWorld).applyMatrix4(inv); e.q ??= V(); if (e.z) e.q.setFromMatrixPosition(e.z.matrixWorld).applyMatrix4(inv); }
      for (const e of arm.seg) if (e.part === 'foot') e.q.copy(e.p).add(u.set(0, -0.045, 0.14)); else if (!e.z) { const back = arm.seg.find((o) => o.z === e.a); e.q.copy(e.p).sub(back.p).setLength(0.02).add(e.p); }
      const hit = (G, ax, by, tag, e, M) => { a.copy(ax); z.copy(by); if (M) a.applyMatrix4(M), z.applyMatrix4(M); const k = cross(G, a.x, a.y, a.z, z.x, z.y, z.z); return k < 1 ? { k, who: G.n[cross.who] } : null; };
      // The bones themselves.
      for (const e of arm.seg) { if (e.part === 'palm') continue; for (const [G, M] of [[fixed, null], [wheel, wi]]) { const h = hit(G, e.p, e.q, '', e, M); if (h) out.push({ d: 0.03 + e.p.distanceTo(e.q) * (1 - h.k), arm: arm.sd, part: `${e.part} bone`, on: h.who, at: e.p.clone().lerp(e.q, h.k).toArray().map((n) => +n.toFixed(3)) }); } }
      for (const { q, list } of arm.m) { const sk = q.skeleton, B = sk.bones.map((b0, i) => new T.Matrix4().multiplyMatrices(inv, b0.matrixWorld).multiply(sk.boneInverses[i]));
        for (let n = 0; n < list.length; n += step) { const s = list[n]; v.set(0, 0, 0); for (let j = 0; j < 4; j++) if (s.sw[j]) v.addScaledVector(hv.copy(s.p).applyMatrix4(B[s.si[j]]), s.sw[j]);
          let best = 1e9, e0 = null; for (const e of arm.seg) if (e.name === s.n) { u.copy(e.q).sub(e.p); const L2 = u.lengthSq(), t = Math.min(1, Math.max(0, hv.copy(v).sub(e.p).dot(u) / L2)), d = hv.copy(e.p).addScaledVector(u, t).distanceTo(v); if (d < best) { best = d; e0 = e; c.copy(hv); if ((e.part === 'upper' && t < 0.45) || (e.part === 'thigh' && t < 0.55)) e0 = null; } }
          if (!e0) continue; for (const [G, M] of [[fixed, null], [wheel, wi]]) { const h = hit(G, c, v, '', e0, M); if (h) out.push({ d: best * (1 - h.k) - (e0.part === 'thigh' ? SINK : 0), arm: arm.sd, part: e0.part, on: h.who, at: v.toArray().map((n) => +n.toFixed(3)) }); } } } }
    return out.sort((x, y) => y.d - x.d); };
});
console.log(await p.evaluate(() => window.solids)); console.log(await p.evaluate(() => Object.entries(window.arms).map(([k, l]) => `${k}: ${l.map((a) => `${a.sd} ${a.m.map((m) => `${m.q.name} ${m.list.length}`).join(', ')}`).join('; ')}`).join('\n')));
const show = (t, l) => { console.log(`\n${t}`); for (const [k, q] of Object.entries(l).sort((a, b) => b[1].d - a[1].d).slice(0, +(process.env.SHOW || 14))) console.log(`  ${(q.d * 1000).toFixed(0).padStart(3)} mm  ${String(q.n).padStart(5)} spots  ${k.padEnd(44)} at ${q.at.join(', ')}${q.note ? `  ${q.note}` : ''}`); };
await p.evaluate(() => { window.tally = (R, tag, l, note) => { for (const q of l) if (q.d > 0.004) { const k = `${tag} ${q.arm} ${q.part} / ${q.on}`, o = (R[k] ??= { d: 0, n: 0 }); o.n++; if (q.d > o.d) Object.assign(o, { d: q.d, at: q.at, note }); } }; });
const POSES = ['brace', 'point', 'hands', 'radar', 'cheer', 'side', 'across', 'back'], on = (k) => !want.length || want.includes(k); let bad = 0; const worst = (l) => { for (const q of Object.values(l)) bad = Math.max(bad, q.d); };
if (on('poses')) {
  const r = await p.evaluate((POSES) => { const w = bu.game.hero.weed, R = {}; let t = 3; w.setDetail('full'); for (const g of POSES) for (const mood of [0, 1]) { w.gesture = g; w.push.x = w.push.z = 0; w.toward = mood ? 0.5 : -0.5; w.open = mood * 0.9; w.panic = mood; for (let i = 0; i < 90; i++) { w.update(1 / 60, (t += 1 / 60)); if (i > 60 && i % 5 === 0) tally(R, g, check('weed'), ''); } } return R; }, POSES); show('Weed, settled in each pose', r); worst(r);
  const m = await p.evaluate((POSES) => { const w = bu.game.hero.weed, R = {}; let t = 3, n = 0; const t0 = performance.now(); for (const a of POSES) for (const z of POSES) { if (a === z) continue; w.gesture = a; for (let i = 0; i < 50; i++) w.update(1 / 60, (t += 1 / 60)); w.toward = rnd() * 2 - 1; w.push.x = (rnd() - 0.5) * 16; w.push.z = (rnd() - 0.5) * 16; w.open = rnd(); w.panic = rnd(); w.gesture = z; for (let i = 0; i < 54; i++) { w.update(1 / 60, (t += 1 / 60)); if (i % 4 === 1) { tally(R, `${a} to ${z}`, check('weed', 3), `${(i / 60).toFixed(2)} s in`); n++; } } } w.push.x = w.push.z = 0; window.took = `${n} looks, ${((performance.now() - t0) / 1000).toFixed(0)} s`; return R; }, POSES); show(`Weed, from pose to pose (${await p.evaluate(() => window.took)})`, m); worst(m);
}
if (on('wheel')) {
  const r = await p.evaluate(() => { const d = bu.game.hero.driver, H = bu.game.hero, R = {}; let t = 3; d.setDetail('full'); for (let k = -12; k <= 12; k++) for (const push of [[0, 0], [9, 4], [-9, -4]]) { d.helm = (k / 12) * CAB.helm.most; H.helm.quaternion.setFromAxisAngle(CAB.helm.face, d.helm); [d.push.x, d.push.z] = push; for (let i = 0; i < 30; i++) d.update(1 / 60, (t += 1 / 60)); tally(R, 'wheel', check('driver', 2), `turned ${(d.helm * 57.3).toFixed(0)} degrees`); } d.push.x = d.push.z = 0; return R; }); show('The driver, all round the wheel', r); worst(r);
}
if (on('run')) {
  const r = await p.evaluate(() => { const g = bu.game, R = {}; let n = 0; g.vary = false; bu.menu.h.play(bu.missions[1]); g.openT = 9; g.mode = 'cab'; const lv = { v: 0 }; for (let i = 0; i < 1500; i++) { g.truck.health = 100; bu.input.back = 1; g.update(1 / 60); if (i % 10 === 0) { tally(R, 'weed', check('weed', 4), g.hero.weed.gesture); tally(R, 'driver', check('driver', 4), ''); n++; } } window.took = n; return R; }); show('Both, in 25 s of a real run', r); worst(r);
}
console.log(`\nworst ${(bad * 1000).toFixed(0)} mm`); await b.close(); process.exit(bad > +(process.env.MOST || 0.008) ? 1 : 0);
