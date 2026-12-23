// Puts cows on the roof and looks at them from four sides. node tools/cows.mjs [prefix] [count]
import { chromium } from 'playwright-core';
const pre = process.argv[2] ?? 'cows', count = +(process.argv[3] ?? 4);
const [width, height] = (process.env.SIZE ?? '960x540').split('x').map(Number);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width, height } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
p.on('console', (m) => m.type() === 'error' && console.log(m.text().match(/ERROR:.*/g)?.slice(0, 5).join(' | ') ?? m.text().slice(0, 300)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
console.log(await p.evaluate((count) => {
  const g = bu.game; bu.menu.h.play(bu.missions.find((m) => m.id === 'cows')); document.getElementById('menu').style.display = 'none'; bu.scale = 1; g.openT = 9; g.dropT = 1e9;
  for (let k = 0; k < 60; k++) g.update(1 / 60);
  for (let n = 0; n < count; n++) {
    const c = g.cattle.spawn(g.truck.p.x, g.truck.p.z); c.state = 'roof'; c.landed = 0; c.from.set(0.6, 2.3, -1); g.roof.push(c);
    for (let k = 0; k < 40; k++) g.update(1 / 60);
  }
  return `belly ${g.cattle.belly.toFixed(3)}, roof ${g.roof.length}`;
}, count));
for (const [i, o] of [[0, 3.6, -8.5], [-5.5, 3, 1.5], [4.5, 4.5, -5], [5, 1.6, 5]].entries()) {
  await p.evaluate((o) => {
    const g = bu.game, V = bu.THREE.Vector3; g.phase = 'paused'; g.cine = false; g.hero.root.updateMatrixWorld(true); document.getElementById('hud').hidden = true;
    g.cam.position.copy(new V(...o).applyMatrix4(g.hero.root.matrixWorld)); g.cam.up.set(0, 1, 0); g.cam.lookAt(new V(0, 1.7, -0.7).applyMatrix4(g.hero.root.matrixWorld)); g.cam.fov = 45; g.trauma = 0; for (let k = 0; k < 8; k++) bu.draw(1 / 60);
  }, o);
  await p.screenshot({ path: `tools/shots/${pre}-${i}.png` });
}
await b.close();
