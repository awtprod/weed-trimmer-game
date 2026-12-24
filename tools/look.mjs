// Close-up stills of the truck, cast, traffic and cattle inside the running game. Dev server must be up.
// Usage: node tools/look.mjs [truck,face,cars,folk,cow] [mood]
import { chromium } from 'playwright-core';
const want = (process.argv[2] ?? 'truck,face,cars,folk,cow').split(',');
const [width, height] = (process.env.SIZE ?? '1600x900').split('x').map(Number);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width, height } });
let n = 0;
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('ReadPixels') && n++ < 8) console.log(`[${m.type()}]`, (m.text().match(/ERROR:.*/g)?.join(' | ') ?? m.text()).slice(0, 900)); });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 900)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
const t0 = Date.now();
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu || /failed|did not/.test(document.getElementById('boot-msg')?.textContent ?? ''), null, { timeout: 60000 });
console.log('boot', Date.now() - t0, 'ms');
await p.evaluate(() => {
  const g = bu.game;
  bu.menu.h.play(bu.missions[0]);
  for (let i = 0; i < 30; i++) g.update(1 / 60);
  bu.scale = 1;
  document.getElementById('menu').style.opacity = 0;
  document.getElementById('hud').hidden = true;
  // Free camera in the truck's own frame, or the world's.
  window.view = (eye, at, fov, world) => {
    const v = (a) => { const q = new bu.THREE.Vector3(...a); return world ? q : q.applyMatrix4(g.hero.root.matrixWorld); };
    g.hero.root.updateMatrixWorld(true);
    g.cam.position.copy(v(eye)); g.cam.up.set(0, 1, 0); g.cam.lookAt(v(at)); g.cam.fov = fov; g.trauma = 0;
    for (let i = 0; i < 3; i++) bu.draw(1 / 60);
  };
});
const snap = async (name, eye, at, fov, world) => {
  await p.evaluate((a) => view(...a), [eye, at, fov, world]);
  await p.screenshot({ path: `tools/shots/look-${name}.png` });
};
if (want.includes('truck')) {
  await snap('truck1', [4.6, 1.5, 5.6], [0, 0.1, 0.2], 38);
  await snap('truck2', [-4.4, 1.9, -5.8], [0, 0.1, -0.3], 38);
  await snap('truck3', [1.7, 1.0, 2.6], [-0.1, 0.8, 0.2], 40);
}
if (want.includes('face')) {
  await p.evaluate(() => { document.getElementById('hud').hidden = false; bu.game.cine = false; for (let i = 0; i < 8; i++) bu.draw(1 / 60); document.getElementById('hud').hidden = true; });
  for (const [i, o] of [[0, 0.02], [1, 0.95]]) {
    const png = await p.evaluate(async ([o, i]) => {
      const g = bu.game, f = g.face;
      f.weed.gesture = i ? 'hands' : 'point';
      for (let k = 0; k < 50; k++) { f.weed.lookYaw = 0.1; f.update(1 / 60, 3 + k / 60, 10, o, i ? 1 : 0.2, 0, 0); }
      const c = f.cam.clone(); const v = bu.view; const a = c.aspect; f.cam.aspect = innerWidth / innerHeight; f.cam.updateProjectionMatrix();
      f.render(v, bu.r, true); v.present({ ...bu.light.mood.look, bloom: 0, exposure: 1.05, tint: [1, 1, 1] }, null); f.cam.aspect = a; f.cam.updateProjectionMatrix();
      return bu.r.domElement.toDataURL('image/png');
    }, [o, i]);
    (await import('node:fs')).writeFileSync(`tools/shots/look-face${i}.png`, Buffer.from(png.split(',')[1], 'base64'));
  }
}
if (want.includes('cars') || want.includes('folk') || want.includes('cow')) {
  const at = await p.evaluate(() => {
    const g = bu.game, t = g.truck.p, L = bu.world.land, h = g.truck.heading;
    const fx = Math.sin(h), fz = Math.cos(h);
    const P = (a, s) => [t.x + fx * a + fz * s, t.z + fz * a - fx * s];
    g.traffic.clear(); g.crowd.clear(); g.cattle.clear();
    const kinds = ['sedan', 'pickup', 'suv', 'police', 'tour', 'news', 'tractor', 'sedan', 'sedan', 'pickup', 'semi'];
    const used = new Set();
    kinds.forEach((k, i) => {
      const c = g.traffic.cars.find((q) => q.kind === k && !used.has(q)); used.add(c);
      const [x, z] = P(-14 - (i % 4) * 7.5 - Math.floor(i / 4) * 1.5, 10 + Math.floor(i / 4) * 5.5 + (k === 'semi' ? 4 : 0));
      c.group.visible = true; c.group.position.set(x, L.ground(x, z) + 0.03, z); c.group.rotation.set(0, h - 0.5, 0);
    });
    // Everyone in the cast, each doing something else, facing the lens.
    const acts = ['film', 'photo', 'nervous', 'call', 'look', 'talk', 'film', 'wave', 'cheer', 'point', 'nervous', 'film', 'wave', 'look', 'talk', 'film'];
    for (let i = 0; i < 16; i++) {
      const [x, z] = P(12 + (i % 8) * 1.15, 9 + Math.floor(i / 8) * 1.7); g.crowd.add(x, z, 'film', i);
      const f = g.crowd.folk.filter((q) => q.on).at(-1); f.h = h - Math.PI / 2 + (i % 3 - 1) * 0.35; f.act = window.ACT ?? acts[i]; f.secs = 1.1 + i * 0.7; g.crowd.cast[i].frame(f.act, f.secs, f.f);
    }
    for (let i = 0; i < 5; i++) { const [x, z] = P(28 + i * 2.6, 9 + (i % 2) * 2); const c = g.cattle.spawn(x, z); c.speed = 3; g.cattle.pose(c, 1.3); }
    g.cattle.flush();
    const e = (a, s, y) => { const [x, z] = P(a, s); return [x, L.ground(x, z) + y, z]; };
    return { cars: [e(-24, -3, 2.6), e(-26, 14, 0.6)], cars2: [e(-14, 4, 1.7), e(-15.5, 10, 0.8)], folk: [e(16, 3.4, 1.6), e(15.9, 10, 0.95)], folk2: [e(13.2, 7.1, 1.6), e(13.3, 9, 1.4)], folk3: [e(17.2, 7.1, 1.6), e(17.3, 9, 1.4)], cow: [e(31, 3, 1.5), e(32.5, 10, 0.8)] };
  });
  if (want.includes('cars')) { await snap('cars', ...at.cars, 58, true); await snap('cars2', ...at.cars2, 48, true); }
  if (want.includes('folk')) { await snap('folk', ...at.folk, 48, true); await snap('folk2', ...at.folk2, 45, true); await snap('folk3', ...at.folk3, 45, true); }
  if (want.includes('cow')) await snap('cow', ...at.cow, 50, true);
}
await b.close();
