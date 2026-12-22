// The view from inside the finale's tornado, second by second. node tools/eye.mjs <prefix> [secs,secs]
import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
await p.evaluate(() => {
  const g = bu.game, i = bu.input; bu.menu.h.play(bu.missions.find((m) => m.id === 'finale')); g.openT = 9;
  i.poll = () => Object.assign(i, { back: g.stage ? 0 : 1, brake: g.stage ? 1 : 0, steer: g.stage === 2 ? Math.max(-1, Math.min(1, -(g.strain * 3 + g.strainV * 1.6))) : 0, boost: false, hand: false, anchor: g.stage > 0, glance: false });
  // Straight to the anchoring spot.
  g.prog = g.mission.length + 5; for (let k = 0; k < 3000 && g.stage < 2; k++) { g.update(1 / 60); bu.world.debris.update(1 / 60); bu.U.uTime.value += 1 / 60; }
});
for (const s of (process.argv[3] ?? '3,8,12').split(',')) {
  console.log(await p.evaluate((s) => { const g = bu.game; while (g.insideT < s && g.stage === 2) { g.update(1 / 60); bu.world.debris.update(1 / 60); bu.U.uTime.value += 1 / 60; } for (let k = 0; k < 8; k++) bu.draw(1 / 60); return `stage ${g.stage} inside ${g.insideT.toFixed(1)} eye ${bu.U.uEye.value.toFixed(2)}`; }, +s));
  await p.screenshot({ path: `tools/shots/${process.argv[2]}-${s}.png` });
}
await b.close();
