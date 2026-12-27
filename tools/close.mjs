// What surfaces look like from a step or two away. The same doors, poles, cars and so on every time, so that two versions can be laid side by side.
// node tools/close.mjs <name> [what…]   what = door window shop garage pole post tank car truck cow trunk asphalt dirt cliff cab. Writes tools/shots/<name>-<what>.jpg.   URL=…  SIZE=800x600  Q=high
import { chromium } from 'playwright-core';
const [name = 'close', ...list] = process.argv.slice(2), all = ['door', 'window', 'shop', 'garage', 'pole', 'post', 'tank', 'car', 'truck', 'cow', 'trunk', 'asphalt', 'dirt', 'cliff', 'cab'], [width, height] = (process.env.SIZE || '800x600').split('x').map(Number);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width, height } });
let bad = 0;
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
p.on('console', (m) => { if (m.type() === 'error' && bad++ < 4) console.log((m.text().match(/ERROR:.*/g)?.join(' | ') ?? m.text()).slice(0, 900)); });
await p.addInitScript((q) => { localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })); let s = 7; Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647; window.reseed = () => (s = 7); }, process.env.Q || 'high');
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 90000 });
await p.addStyleTag({ content: '#boot, #menu, #hud { display: none !important }' });
await p.evaluate(() => Object.defineProperty(document.getElementById('hud'), 'hidden', { get: () => true, set() {} })); // the mirror and the live picture are drawn wherever the panels are not hidden
for (const what of list.length ? list : all) {
  const say = await p.evaluate((what) => {
    reseed(); const g = bu.game, V = bu.THREE.Vector3, L = bu.world.land, id = what === 'cow' ? 'cows' : what === 'dirt' ? 'trailer' : 'backup', place = what === 'cliff' ? 'caprock' : 'mulch';
    if (window.was !== id + place) { window.was = id + place; g.want = { place, form: 'classic', mood: 'supercell' }; g.vary = false; bu.menu.h.play(bu.missions.find((m) => m.id === id)); g.openT = 9; g.dropT = 1e9; g.surprises.update = () => {}; g.wx.strike = () => {}; bu.input.poll = () => Object.assign(bu.input, { back: 0, brake: 0, steer: 0 }); }
    bu.scale = 1; g.phase = 'play'; g.cine = false; g.mode = 'chase'; for (let k = 0; k < 30; k++) { g.tornado.speed = 0; g.tornado.x = g.truck.p.x + 700; g.phase = 'play'; g.update(1 / 60); }
    const c = g.cam, tr = g.truck.p, tex = { window: 12, door: 13, shop: 14, garage: 15 }[what], at = new V(), eye = new V(); let fov = 45;
    const all = bu.world.structures ?? bu.world.list, near = (l, f) => l.reduce((a, q) => { const [x, z] = f(q), d = Math.hypot(x - tr.x, z - tr.z); return d < a[0] ? [d, q] : a; }, [1e9, null])[1];
    if (tex || ['pole', 'post', 'tank'].includes(what)) {
      const kind = { pole: 'pole', post: 'gate', tank: 'propane' }[what], parts = all.flatMap((s) => (tex ? s.parts.filter((q) => q.tex === tex && q.live !== false && q.size.y > (tex > 12 ? 1.8 : 0.9)) : s.kind === kind ? [s.parts[0]] : [])); if (!parts.length) return `none: ${[...new Set(all.map((s) => s.kind))].join(' ')}`;
      const q = near(parts, (r) => [r.pos.x, r.pos.z]), thinX = q.size.x < q.size.z, n = new V(thinX ? 1 : 0, 0, thinX ? 0 : 1).applyQuaternion(q.quat), s = all.find((r) => r.parts.includes(q)); if (tex && n.dot(new V(q.pos.x - s.x, 0, q.pos.z - s.z)) < 0) n.negate();
      at.copy(q.pos); if (what === 'pole') at.y = L.terrain(at.x, at.z) + 1.9; const d = tex ? Math.max(q.size.y, q.size.x, q.size.z) * 1.15 : what === 'pole' ? 1.7 : 2.4; eye.copy(at).addScaledVector(n, d).add(new V(n.z, 0, -n.x).multiplyScalar(d * 0.35)); eye.y += 0.1;
    } else if (what === 'trunk') { const t = near(bu.world.forest.trees.filter((q) => q.alive && q.kind < 3), (q) => [q.x, q.z]); at.set(t.x, L.terrain(t.x, t.z) + 1.5, t.z); eye.copy(at).add(new V(1.9, 0.2, 1.2)); }
    else if (what === 'car') { const k = g.traffic.cars.filter((q) => q.on && !q.farm).sort((a, b) => Math.hypot(a.p.x - tr.x, a.p.z - tr.z) - Math.hypot(b.p.x - tr.x, b.p.z - tr.z))[0]; at.set(k.p.x, k.p.y + 0.3, k.p.z); const q = new V(1, 0, 0).applyQuaternion(k.q ?? k.root?.quaternion ?? k.mesh.quaternion), f = new V(-q.z, 0, q.x); eye.copy(at).addScaledVector(q, 3).addScaledVector(f, 2.6); eye.y += 0.7; }
    else if (what === 'cliff') { let best = [0, 0, 0]; for (let a = 0; a < 6.28; a += 0.05) for (let d = 60; d < 700; d += 15) { const x = tr.x + Math.cos(a) * d, z = tr.z + Math.sin(a) * d, s = Math.abs(L.terrain(x + 4, z) - L.terrain(x - 4, z)) + Math.abs(L.terrain(x, z + 4) - L.terrain(x, z - 4)); if (s > best[0]) best = [s, x, z]; } at.set(best[1], L.terrain(best[1], best[2]), best[2]); const gx = L.terrain(at.x + 4, at.z) - L.terrain(at.x - 4, at.z), gz = L.terrain(at.x, at.z + 4) - L.terrain(at.x, at.z - 4), l = Math.hypot(gx, gz) || 1; eye.set(at.x - (gx / l) * 55, 0, at.z - (gz / l) * 55); eye.y = L.terrain(eye.x, eye.z) + 4; }
    else { const o = { truck: [1.9, 0.9, -4.4, 0.3, 0.7, -1.5], cow: [-2.1, 2.7, 0.9, 0, 2.15, -0.7], asphalt: [0.3, 1.3, -4.5, 0, -0.4, -8.5], dirt: [0.3, 1.3, -11, 0, -0.4, -15], cab: [0.47, 0.98, -0.1, 0.25, 0.72, 1.2] }[what];
      if (what === 'cow') while (g.roof.length < 2) { const q = g.cattle.spawn(tr.x, tr.z); q.state = 'roof'; q.landed = 0; q.from.set(0.6 - g.roof.length, 2.3, -1); g.roof.push(q); for (let k = 0; k < 40; k++) g.update(1 / 60); }
      if (what === 'cab') fov = 62; const m = g.hero.root.matrixWorld; g.hero.root.updateMatrixWorld(true); eye.set(o[0], o[1], o[2]).applyMatrix4(m); at.set(o[3], o[4], o[5]).applyMatrix4(m); }
    g.phase = 'paused'; if (bu.U.uShutter) bu.U.uShutter.value = 0;
    for (let k = 0; k < 24; k++) { c.position.copy(eye); c.up.set(0, 1, 0); c.lookAt(at); c.fov = fov; c.updateProjectionMatrix(); bu.world.update(1 / 60, c.position, c.getWorldDirection(new V()), 500); bu.draw(1 / 60); }
    return `at ${at.toArray().map((v) => v.toFixed(1)).join(' ')}`;
  }, what);
  await p.screenshot({ path: `tools/shots/${name}-${what}.jpg`, type: 'jpeg', quality: 92 }); console.log(what, say);
}
await b.close();
