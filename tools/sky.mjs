// Stills of the storm itself. node tools/sky.mjs <prefix> [mission:gap[:look],…]  look: play (default), low (wide from the ground, no HUD), side
import { chromium } from 'playwright-core';
const pre = process.argv[2] ?? 'sky', jobs = (process.argv[3] ?? 'backup:120,backup:400:low,backup:900:low').split(',');
const [width, height] = (process.env.SIZE ?? '1280x720').split('x').map(Number);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width, height } });
let n = 0;
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('ReadPixels') && n++ < 6) console.log(`[${m.type()}]`, (m.text().match(/ERROR:.*/g)?.join(' | ') ?? m.text()).slice(0, 1200)); });
await p.addInitScript((q) => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })), process.env.Q ?? 'high');
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
for (const [i, j] of jobs.entries()) {
  const [id, gap, look = 'play'] = j.split(':');
  const ms = await p.evaluate(({ id, gap, look }) => {
    const g = bu.game, m = bu.missions.find((x) => x.id === id), V = bu.THREE.Vector3;
    bu.menu.h.play(m); g.openT = 9; g.tornado.want = g.tornado.strength = 1;
    for (let k = 0; k < 30; k++) g.update(1 / 60);
    // Hold the storm at a set distance down the road and let its shape settle.
    const f = g.truck.forward(new V()), d = +gap + g.tornado.core;
    g.tornado.chase = null; g.tornado.wander = false;
    for (let k = 0; k < 420; k++) { g.tornado.x = g.truck.p.x + f.x * d; g.tornado.z = g.truck.p.z + f.z * d; g.tornado.aim = { x: g.tornado.x, z: g.tornado.z, v: 0 }; g.tornado.speed = 0; g.update(1 / 60); bu.U.uTime.value += 1 / 60; }
    bu.scale = 1; g.phase = 'paused'; g.cine = false;
    document.getElementById('hud').style.visibility = look === 'play' ? '' : 'hidden';
    if (look !== 'play') {
      g.hero.root.updateMatrixWorld(true);
      const eye = new V(...(look === 'side' ? [-300, 2, -100] : [-5, 0.5, -7])).applyMatrix4(g.hero.root.matrixWorld); eye.y = Math.max(eye.y, bu.world.land.ground(eye.x, eye.z) + 1.4);
      g.cam.position.copy(eye); g.cam.up.set(0, 1, 0); g.cam.lookAt(g.tornado.x, eye.y + d * 0.26, g.tornado.z); g.cam.fov = 66; g.trauma = 0; g.speedBlur = 0;
    }
    document.getElementById('menu').style.display = 'none';
    const px = new Uint8Array(4), rd = () => bu.r.getContext().readPixels(0, 0, 1, 1, 6408, 5121, px);
    for (let k = 0; k < 14; k++) bu.draw(1 / 60); rd();
    const t = performance.now(); for (let k = 0; k < 6; k++) bu.draw(1 / 60); rd();
    return (performance.now() - t) / 6;
  }, { id, gap, look });
  await p.screenshot({ path: `tools/shots/${pre}-${i}.png` });
  console.log(j, ms.toFixed(1), 'ms');
}
await b.close();
