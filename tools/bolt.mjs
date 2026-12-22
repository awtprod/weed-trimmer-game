// Lightning, and the tree hand-over distance, on one visit. node tools/bolt.mjs <prefix>
import { chromium } from 'playwright-core';
const pre = process.argv[2] ?? 'b';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
p.on('console', (m) => m.type() === 'error' && console.log(m.text().match(/ERROR:.*/g)?.slice(0, 5).join(' | ') ?? m.text().slice(0, 300)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto('http://127.0.0.1:5199/?manual');
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
for (const [i, m, dist] of [[0, 5, 700], [1, 6, 1500], [2, 0, 2400]]) {
  await p.evaluate(({ m, dist }) => {
    const g = bu.game; bu.menu.h.play(bu.missions[m]); g.openT = 9; document.getElementById('hud').hidden = true; bu.scale = 1; bu.input.back = 1;
    for (let i = 0; i < 300; i++) { g.update(1 / 60); bu.U.uTime.value += 1 / 60; }
    for (let i = 0; i < 10; i++) bu.draw(1 / 60);
    const d = g.cam.getWorldDirection(new bu.THREE.Vector3());
    g.wx.strike(g.cam.position, Math.atan2(d.x, d.z) + 0.25, dist); g.update(1 / 60); bu.draw(1 / 60);
  }, { m, dist });
  await p.screenshot({ path: `tools/shots/${pre}-${i}.png` });
}
await b.close();
