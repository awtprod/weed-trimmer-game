// Portraits of every tornado shape from the road. node tools/twister.mjs <prefix> [shapes]
import { chromium } from 'playwright-core';
const pre = process.argv[2] ?? 't', want = (process.argv[3] ?? 'rope,cone,stovepipe,drill,multi,wedge').split(',');
const mood = { rope: 3, cone: 0, stovepipe: 6, drill: 4, multi: 5, wedge: 7 };
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('console', (m) => m.type() === 'error' && console.log(m.text().match(/ERROR:.*/g)?.slice(0, 5).join(' | ') ?? m.text().slice(0, 300)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto('http://127.0.0.1:5199/?manual');
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
for (const s of want) {
  await p.evaluate(({ s, m }) => {
    const g = bu.game, V = bu.THREE.Vector3; bu.menu.h.play(bu.missions[m]);
    document.getElementById('hud').hidden = true; document.getElementById('menu').style.display = 'none'; bu.scale = 1; bu.input.back = 1;
    for (let i = 0; i < 500; i++) { g.update(1 / 60); bu.U.uTime.value += 1 / 60; bu.world.debris.update(1 / 60); }
    const t = bu.U.uTPos.value, a = g.truck.p, d = new V(a.x - t.x, 0, a.z - t.z).normalize(), D = { rope: 300, cone: 380, stovepipe: 330, drill: 300, multi: 520, wedge: 640 }[s];
    const e = new V(t.x + d.x * D, 0, t.z + d.z * D); e.y = bu.world.land.ground(e.x, e.z) + 2.4;
    g.cam.position.copy(e); g.cam.up.set(0, 1, 0); g.cam.fov = 62; g.cam.lookAt(t.x, e.y + D * 0.24, t.z); g.trauma = 0; g.speedBlur = 0; bu.light.update(e);
    for (let i = 0; i < 16; i++) { bu.U.uTime.value += 1 / 60; bu.draw(1 / 60); }
  }, { s, m: mood[s] });
  await p.screenshot({ path: `tools/shots/${pre}-${s}.png` });
}
await b.close();
