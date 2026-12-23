// Pictures of the storm from the driver's seat view at chosen shapes, properly settled. node tools/road.mjs <prefix> [mission] [shapes]
import { chromium } from 'playwright-core';
const pre = process.argv[2] ?? 'road', id = process.argv[3] ?? 'backup', want = (process.argv[4] ?? 'cone,trunk,stovepipe,multi').split(',');
const [width, height] = (process.env.SIZE ?? '960x540').split('x').map(Number);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width, height } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
p.on('console', (m) => m.type() === 'error' && console.log(m.text().match(/ERROR:.*/g)?.slice(0, 5).join(' | ') ?? m.text().slice(0, 300)));
await p.addInitScript((q) => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })), process.env.Q ?? 'high');
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
for (const [i, s] of want.entries()) {
  await p.evaluate(({ s, id }) => {
    const g = bu.game; bu.menu.h.play(bu.missions.find((m) => m.id === id)); document.getElementById('menu').style.display = 'none'; bu.scale = 1; g.openT = 9;
    bu.input.poll = () => Object.assign(bu.input, { back: 0.8, steer: 0, brake: 0, boost: false });
    const st = () => { g.truck.health = 100; g.update(1 / 60); bu.U.uTime.value += 1 / 60; bu.world.storm?.(1 / 60); bu.world.debris.update(1 / 60); };
    for (let k = 0; k < 120; k++) st();
    g.tornado.live?.(null); g.tornado.morph(s); for (let k = 0; k < 900; k++) st();
    for (let k = 0; k < 24; k++) { st(); bu.draw(1 / 60); }
  }, { s, id });
  await p.screenshot({ path: `tools/shots/${pre}-${i}.png` });
}
await b.close();
