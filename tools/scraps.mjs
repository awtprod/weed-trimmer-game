// Pieces torn off the truck must come to rest on the ground. Prints how far each is from lying on it, second by second, and takes a picture.
import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); p.on('pageerror', (e) => console.log('[pageerror]', e.message));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto('http://127.0.0.1:5199/?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
console.log(await p.evaluate(() => {
  const g = bu.game, V = bu.THREE.Vector3, w = g.hero.wreck; bu.scale = 1; bu.menu.h.play(bu.missions.find((m) => m.kind === 'free')); g.openT = 9; bu.input.poll = () => {}; for (let i = 0; i < 30; i++) g.update(1 / 60);
  const f = g.truck.forward(new V()), at = g.truck.p.clone(); g.truck.v.set(0, 0, 0);
  for (let k = 0; k < 2; k++) { g.hero.dent(at.clone().addScaledVector(f, -3), f.clone(), 24, 1.5, 9); g.update(1 / 60); }
  const row = [];
  for (let k = 0; k < 360; k++) {
    g.update(1 / 60);
    if (k % 60 === 59) row.push(w.scraps.map((s) => { const e = [s.half.x, s.half.y, s.half.z], t = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].reduce((n, a, i) => n + e[i] * Math.abs(new V(...a).applyQuaternion(s.g.quaternion).y), 0); return (s.g.position.y - bu.world.land.ground(s.g.position.x, s.g.position.z) - t).toFixed(2); }).join(' '));
  }
  g.phase = 'paused'; document.getElementById('hud').hidden = true;
  g.cam.position.set(g.truck.p.x - f.x * 9 + f.z * 4, g.truck.p.y + 2.5, g.truck.p.z - f.z * 9 - f.x * 4); g.cam.up.set(0, 1, 0); g.cam.lookAt(g.truck.p.x - f.x, g.truck.p.y - 0.4, g.truck.p.z - f.z); g.cam.fov = 75; g.speedBlur = 0; for (let k = 0; k < 6; k++) bu.draw(1 / 60);
  return 'metres off the ground, each second:\n' + row.join('\n');
}));
await p.screenshot({ path: 'tools/shots/scraps.png' });
await b.close();
