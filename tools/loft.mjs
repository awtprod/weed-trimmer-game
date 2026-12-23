// What happens to the radar trailer when the tornado catches you: heights and distances, and a strip of pictures.
// node tools/loft.mjs [name] [moving]   writes tools/shots/<name>-NN.jpg
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
const [name = 'loft', moving = ''] = process.argv.slice(2);
mkdirSync('tools/shots', { recursive: true });
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 960, height: 540 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
await p.evaluate((moving) => {
  const g = bu.game, i = bu.input; bu.menu.h.play(bu.missions.find((m) => m.id === 'trailer'));
  window.go = 1; i.poll = () => Object.assign(i, { back: go, brake: 0, steer: 0, boost: false, hand: false, anchor: false, glance: false });
  window.ran = 0; window.log = [];
  window.run = (s) => { for (let k = 0; k < s * 60; k++) { g.update(1 / 60); bu.world.debris.update(1 / 60); } };
  run(9); go = moving ? 0.35 : 0;
  // Let it catch up on its own, as it would for someone who stopped.
  for (let k = 0; k < 90 * 60 && g.phase === 'play'; k++) run(1 / 60);
  console.log(g.phase);
}, moving);
for (let n = 0; n < 12; n++) {
  const s = await p.evaluate((n) => {
    if (n) run(0.42); for (let k = 0; k < 3; k++) bu.draw(1 / 60);
    const g = bu.game, t = g.truck, T = g.trailer, G = bu.world.land, h = (o) => (o.y - G.ground(o.x, o.z)).toFixed(1), d = T.dish.getWorldPosition(T.pos.clone());
    return `${(n * 0.42).toFixed(1)}s ${g.phase} truck up ${h(t.p)} | trailer up ${h(T.pos)} hitched ${T.hitched} ball gap ${T.group.localToWorld(T.pos.clone().set(0, 0.66, 5.2)).distanceTo(t.p.clone().set(0, -0.35, -3.05).applyQuaternion(t.q).add(t.p)).toFixed(2)} away ${T.pos.distanceTo(t.p).toFixed(0)} | dish up ${h(d)} off ${!!T.torn} away ${d.distanceTo(t.p).toFixed(0)}`;
  }, n);
  console.log(s);
  await p.screenshot({ path: `tools/shots/${name}-${String(n).padStart(2, '0')}.jpg`, type: 'jpeg', quality: 80 });
}
// Start again: it must be back in one piece on the ground.
console.log(await p.evaluate(() => { bu.menu.h.play(bu.missions.find((m) => m.id === 'trailer')); go = 1; run(6); for (let k = 0; k < 3; k++) bu.draw(1 / 60); const T = bu.game.trailer; return `again: hitched ${T.hitched} dish on ${T.dish.parent === T.group} at ${T.dish.position.toArray()} speed ${(-bu.game.truck.long * 2.237).toFixed(0)} trailer up ${(T.pos.y - bu.world.land.ground(T.pos.x, T.pos.z)).toFixed(2)}`; }));
await p.screenshot({ path: `tools/shots/${name}-again.jpg`, type: 'jpeg', quality: 80 });
await b.close();
