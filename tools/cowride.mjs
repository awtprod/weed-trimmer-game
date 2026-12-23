// Rides along with cows on the roof at an uneven frame rate. node tools/cowride.mjs [prefix]
// Prints how far each cow slides against the roof as drawn, then takes pictures of one falling, as the player sees it.
import { chromium } from 'playwright-core';
const pre = process.argv[2] ?? 'ride';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const [width, height] = (process.env.SIZE ?? '1280x720').split('x').map(Number);
const p = await b.newPage({ viewport: { width, height }, hasTouch: width < 1000, isMobile: width < 1000 });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'medium' })));
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
console.log(await p.evaluate(() => {
  const g = bu.game, V = bu.THREE.Vector3; bu.menu.h.play(bu.missions.find((m) => m.id === 'cows')); g.openT = 9; g.dropT = 1e9; let brake = 0;
  bu.input.poll = () => Object.assign(bu.input, { back: brake ? 0 : 1, brake, steer: 0, boost: false, hand: false, anchor: false, glance: false });
  for (let n = 0; n < 5; n++) { const c = g.cattle.spawn(g.truck.p.x, g.truck.p.z); c.state = 'roof'; c.landed = 0; c.from.set(0.6, 2.3, -1); g.roof.push(c); }
  for (let k = 0; k < 420; k++) g.update(1 / 60);
  const lo = g.roof.map(() => new V(9, 9, 9)), hi = g.roof.map(() => new V(-9, -9, -9)), last = g.roof.map(() => null); let jump = 0; const q = new bu.THREE.Quaternion(); const turn = g.roof.map(() => null); let spin = 0;
  for (let k = 0; k < 300; k++) {
    brake = k > 200 ? 0.6 : 0;
    g.update([1 / 60, 1 / 60, 1 / 30, 1 / 60, 1 / 45][k % 5]); g.hero.root.updateMatrixWorld(true); const inv = g.hero.root.matrixWorld.clone().invert(), iq = g.hero.root.quaternion.clone().invert();
    g.roof.forEach((c, i) => { const o = c.p.clone().applyMatrix4(inv); lo[i].min(o); hi[i].max(o); if (last[i]) jump = Math.max(jump, o.distanceTo(last[i])); last[i] = o; q.copy(iq).multiply(c.q); if (turn[i]) spin = Math.max(spin, turn[i].angleTo(q)); turn[i] = q.clone(); });
  }
  const m = (a) => Math.max(...lo.map((l, i) => hi[i][a] - l[a])) * 100;
  return `at ${(g.truck.speed * 2.237).toFixed(0)} mph: slides ${m('z').toFixed(1)} cm lengthways, ${m('x').toFixed(1)} sideways, ${m('y').toFixed(1)} up and down; biggest jump in one frame ${(jump * 100).toFixed(1)} cm, ${(spin * 57.3).toFixed(2)} degrees`;
}));
console.log(await p.evaluate(() => { const g = bu.game; bu.menu.h.play(bu.missions.find((m) => m.id === 'cows')); g.openT = 9;
  bu.input.poll = () => Object.assign(bu.input, { back: 1, brake: 0, steer: 0, boost: false, hand: false, anchor: false, glance: false }); g.dropT = 7;
  for (let k = 0; k < 1200 && !g.drops.length; k++) { g.update(1 / 60); bu.world.debris.update(1 / 60); } return `drop at ${g.t.toFixed(1)} s, ${(g.truck.speed * 2.237).toFixed(0)} mph`; }));
for (const [i, s] of [0.6, 1.8, 2.8, 3.3].entries()) {
  await p.evaluate((s) => { const g = bu.game; if (g.drops[0] && s < 2) g.drops[0].lat = s < 1 ? 3 : -3; while (g.drops[0] && g.drops[0].t < s) { g.update(1 / 60); bu.world.debris.update(1 / 60); } for (let k = 0; k < 4; k++) bu.draw(1 / 60); }, s);
  await p.screenshot({ path: `tools/shots/${pre}-${i}.png` });
}
await p.evaluate(() => { const g = bu.game; g.missed = 8; for (let k = 0; k < 90; k++) g.update(1 / 60); bu.draw(1 / 60); }); await p.screenshot({ path: `tools/shots/${pre}-lost.png` });
await p.evaluate(() => { const g = bu.game; for (let k = 0; k < 120; k++) g.update(1 / 60); bu.draw(1 / 60); }); await p.waitForTimeout(700); await p.screenshot({ path: `tools/shots/${pre}-end.png` });
// The other ways to lose have to say so too.
for (const [id, how] of [['backup', 'tornado'], ['shot', 'truck']]) {
  console.log(await p.evaluate(([id, how]) => { const g = bu.game; bu.menu.h.play(bu.missions.find((m) => m.id === id)); g.openT = 9; for (let k = 0; k < 60; k++) g.update(1 / 60); if (how === 'truck') g.damage(1e4); else for (let k = 0; k < 900 && g.phase === 'play'; k++) { g.tornado.x = g.truck.p.x; g.tornado.z = g.truck.p.z; g.tornado.strength = 1; g.update(1 / 60); } for (let k = 0; k < 70; k++) g.update(1 / 60); bu.draw(1 / 60); return `${how}: ${g.phase}, "${document.querySelector('#card').innerText.replace(/\n+/g, ' / ')}"`; }, [id, how]));
  await p.waitForTimeout(700); await p.screenshot({ path: `tools/shots/${pre}-${how}.png` });
}
await b.close();
