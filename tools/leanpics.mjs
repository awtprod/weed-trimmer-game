// Close pictures of trees at rest against things: over a stem, against a standing tree, across another log, on a house. node tools/leanpics.mjs
import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1200, height: 800 } });
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto((process.argv[2] ?? 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 90000 });
await p.evaluate(async () => { bu.menu.h.play(bu.missions[0]); await new Promise((d) => setTimeout(d, 600)); bu.input.poll = () => {}; bu.game.openT = 9; for (let i = 0; i < 30; i++) bu.game.update(1 / 60); document.getElementById('hud').hidden = true; });
for (const how of ['stem', 'tree', 'log', 'roof']) {
  const r = await p.evaluate((how) => { const w = bu.world, W = w.timber, g = bu.game, T = bu.THREE; let best = null;
    for (let go = 0; go < 24 && !best; go++) { W.clear(); if (window.WAS) W.around.tree = WAS; else window.WAS = W.around.tree;
      const a = w.land.roads.at(g.road, g.s + (60 + go * 9) * g.mission.dir), off = g.road.half + 5, X = a.x - a.tz * off, Z = a.z + a.tx * off, h = go * 1.1;
      const tree = (x, z, model, s = 1.05) => ({ x, y: w.land.ground(x, z), z, s, rot: go, kind: 0, model, alive: true }), R = Math.random;
      const drop = (t, k, dx, dz, v) => { let n = 0; Math.random = () => (n++ ? R() : k); W.uproot(t); Math.random = R; const L = W.kinds[t.model].logs.filter((l) => l?.on).at(-1); L.v.set(dx * v, 0.6, dz * v); L.w.set(dz * 0.9, 0, -dx * 0.9); return L; };
      const still = { x: 0, y: -999, z: 0, s: 0, c: 1, vx: 0, vz: 0 }, go14 = (n = 700) => { for (let i = 0; i < n; i++) W.update(1 / 60, still); }; let L, look;
      if (how === 'stem') { L = drop(tree(X, Z, 9), 0.1, Math.cos(h), Math.sin(h), 1.2 + go * 0.3); go14(); if (L.on1.length && L.on1[0].stub > 1.6) best = [X, w.land.ground(X, Z) + 2.6, Z, 15, 3]; }
      if (how === 'tree') { const c = w.forest.trees.filter((t) => t.alive && w.forest.size(t.model).h > 10 && Math.hypot(t.x - X, t.z - Z) < 700)[go * 5]; if (!c) continue; L = drop(tree(c.x - 8 * Math.cos(h), c.z - 8 * Math.sin(h), 10), 0.9, Math.cos(h), Math.sin(h), 1.5); go14(); if (L.on1.includes(c)) best = [c.x - 3 * Math.cos(h), c.y + 4, c.z - 3 * Math.sin(h), 17, 2.5]; }
      if (how === 'log') { drop(tree(X, Z, 10), 0.9, a.tx, a.tz, 2); go14(500); L = drop(tree(X + a.tx * 7 - a.tz * 5, Z + a.tz * 7 + a.tx * 5, 9), 0.9, a.tz, -a.tx, 2); go14(); if (L.on3.some((o) => !o.limb)) best = [X + a.tx * 7, w.land.ground(X, Z) + 0.8, Z + a.tz * 7, 11, 3]; }
      if (how === 'roof') { const H = w.structures.filter((s) => s.kind === 'house')[go]; if (!H) continue; L = drop(tree(H.x + (H.r + 1) * Math.cos(h), H.z + (H.r + 1) * Math.sin(h), 9), 0.9, -Math.cos(h), -Math.sin(h), 2.5); go14(); if (L.on2.length) { best = [H.x, H.y + 3, H.z, 22, 7]; } }
      if (best) window.D = Math.atan2(L.p.x - best[0], L.p.z - best[2]); }
    window.B = best; return how + ' ' + (best ? 'found' : 'none'); }, how);
  console.log(r); if (r.endsWith('none')) continue;
  for (const [i, a] of [1.2, -1.3].entries()) { await p.evaluate((a) => { const [x, y, z, d, up] = B, c = bu.game.cam, cx = x + Math.sin(D + a) * d, cz = z + Math.cos(D + a) * d; c.position.set(cx, bu.world.land.ground(cx, cz) + up, cz); c.up.set(0, 1, 0); c.lookAt(x, y, z); c.fov = 55; for (let i = 0; i < 12; i++) bu.draw(1 / 60); }, a); await p.screenshot({ path: `tools/shots/rest-${how}${i}.png` }); }
}
await b.close();
