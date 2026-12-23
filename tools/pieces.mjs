// One of every broken shape, turning in front of the camera, to judge what loose debris looks like close up. node tools/pieces.mjs [name]
import { chromium } from 'playwright-core';
const name = process.argv[2] ?? 'pieces';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto('http://127.0.0.1:5199/?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
await p.evaluate(async () => {
  const T = bu.THREE, g = bu.game, W = bu.world, V = T.Vector3;
  bu.menu.h.play(bu.missions[0]); g.phase = 'paused'; bu.scale = 1; g.cine = false; g.trauma = 0; g.speedBlur = 0; document.getElementById('hud').hidden = true; document.getElementById('menu').style.display = 'none';
  const o = g.truck.p.clone(), f = g.truck.forward(new V()), r = new V(-f.z, 0, f.x); const e = o.clone().addScaledVector(f, 30); e.y = W.land.ground(e.x, e.z) + 6;
  // [prim, size, colour, texture]
  const P = [['box', [2.6, 0.14, 0.05], '#a58a68', 5], ['box', [1.6, 0.1, 0.1], '#8a7660', 5], ['box', [2, 1, 0.03], '#b9bdb9', 4], ['box', [1.6, 1.6, 0.03], '#a37a5a', 3], ['box', [2, 1.5, 0.3], '#cfcabd', 1], ['box', [0.03, 1.6, 2.4], '#7f3a2f', 5], ['box', [0.8, 0.6, 0.5], '#8d4a38', 2], ['box', [0.5, 0.5, 0.5], '#999488', 7], ['cyl', [0.24, 3, 0.24], '#6a5140', 8], ['box', [1.1, 1.3, 0.12], '#ffffff', 12], ['ball', [1.2, 1.2, 1.2], '#4d6630', 0], ['cone', [1, 1.4, 1], '#8d8d8d', 4]];
  P.forEach(([prim, s, c, tex], i) => { const at = e.clone().addScaledVector(f, 11).addScaledVector(r, ((i % 6) - 2.5) * 2.9); at.y += i < 6 ? 2 : -1.6;
    W.debris.spawn({ prim, tex, size: new V(...s), pos: at, quat: new T.Quaternion().setFromEuler(new T.Euler(0.5, Math.atan2(f.x, f.z) + 0.6, 0.35)), color: new T.Color(c), mass: 5 }, new V(), new V()); });
  W.debris.flush?.(); W.debris.update(0.0001);
  g.cam.position.copy(e); g.cam.fov = 60; g.cam.lookAt(e.clone().add(f)); bu.light.update(e); bu.U.uFlash.value = 0;
  for (let k = 0; k < 14; k++) { g.cam.position.copy(e); g.cam.fov = 60; g.cam.lookAt(e.clone().add(f)); bu.draw(1 / 60); }
  
});
await p.screenshot({ path: `tools/shots/${name}.png` }); await b.close();
