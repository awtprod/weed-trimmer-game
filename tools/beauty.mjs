// Full-resolution stills from fixed spots, for judging the art. node tools/beauty.mjs <prefix> [spot,spot]
import { chromium } from 'playwright-core';
const pre = process.argv[2] ?? 'b', want = process.argv[3]?.split(',');
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
let n = 0;
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('ReadPixels') && n++ < 6) console.log(`[${m.type()}]`, (m.text().match(/ERROR:.*/g)?.join(' | ') ?? m.text()).slice(0, 900)); });
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
const spots = {
  street: { m: 0, eye: [-60, 2.2, 4], at: [40, 4, -6], fov: 55 },
  house: { m: 0, find: 'house', n: 4, off: [13, 2.4, 15], fov: 50 },
  ranch: { m: 0, find: 'house', n: 9, off: [12, 2.2, 14], fov: 50 },
  farm: { m: 0, find: 'barn', n: 1, off: [24, 2.6, 30], fov: 50 },
  road: { m: 0, truck: [0.4, 1.7, 12], look: [0, 1.6, -40], fov: 50 },
  tree: { m: 0, tree: 40, off: [9, 2, 10], fov: 50 },
  storm: { m: 5, truck: [-6, 1.2, -9], look: [4, 14, 60], fov: 62 },
  night: { m: 6, truck: [3.5, 1.6, -9], look: [0, 3, 40], fov: 60 },
  field: { m: 3, truck: [-9, 1.5, 6], look: [40, 0, 40], fov: 50 },
};
let last = -1;
for (const [k, s] of Object.entries(spots)) {
  if (want && !want.includes(k)) continue;
  await p.evaluate(({ s, fresh }) => {
    const g = bu.game, V = bu.THREE.Vector3;
    if (fresh) { bu.menu.h.play(bu.missions[s.m]); bu.input.back = 1; for (let i = 0; i < 300; i++) { g.update(1 / 60); bu.world.debris.update(1 / 60); } document.getElementById('hud').hidden = true; document.getElementById('menu').style.display = 'none'; bu.scale = 1; }
    let eye, at;
    if (s.truck) { g.hero.root.updateMatrixWorld(true); eye = new V(...s.truck).applyMatrix4(g.hero.root.matrixWorld); at = new V(...s.look).applyMatrix4(g.hero.root.matrixWorld); }
    else if (s.find) { const q = bu.world.structures.filter((x) => x.kind === s.find)[s.n]; at = new V(q.x, q.y + 2.5, q.z); eye = new V(q.x + s.off[0], q.y + s.off[1], q.z + s.off[2]); }
    else if (s.tree) { const q = bu.world.forest.trees[s.tree]; at = new V(q.x, q.y + 4, q.z); eye = new V(q.x + s.off[0], q.y + s.off[1], q.z + s.off[2]); }
    else { const y = bu.world.land.ground(s.eye[0], s.eye[2]); eye = new V(s.eye[0], y + s.eye[1], s.eye[2]); at = new V(s.at[0], y + s.at[1], s.at[2]); }
    g.cam.position.copy(eye); g.cam.up.set(0, 1, 0); g.cam.lookAt(at); g.cam.fov = s.fov; g.trauma = 0; g.speedBlur = 0;
    bu.light.update?.(eye.clone().lerp(at, 0.3)); 
    for (let i = 0; i < 14; i++) bu.draw(1 / 60);
  }, { s, fresh: last !== s.m });
  last = s.m;
  await p.screenshot({ path: `tools/shots/${pre}-${k}.png` });
}
await b.close();
