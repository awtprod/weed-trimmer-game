// What a tornado does to cars on the road, and what you see when you back into a semi. Numbers, and a sheet of pictures for each.
// node tools/carloft.mjs [shape] [gap]   writes tools/shots/carloft.jpg and tools/shots/semi.jpg
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
const [shape = 'cone', gap = '70'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 960, height: 540 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto('http://127.0.0.1:5199/?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
const sheet = (name, n) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...Array.from({ length: n }, (_, i) => ['-i', `tools/shots/${name}-${i}.jpg`]).flat(), '-filter_complex', `xstack=inputs=${n}:fill=black:layout=${Array.from({ length: n }, (_, i) => `${['0', 'w0', 'w0+w0'][i % 3]}_${Array(Math.floor(i / 3)).fill('h0').join('+') || 0}`).join('|')}`, '-frames:v', '1', `tools/shots/${name}.jpg`]);
await p.evaluate(({ shape, gap }) => {
  const g = bu.game, i = bu.input, T = g.traffic; bu.menu.h.play(bu.missions.find((m) => m.id === 'shot')); g.openT = 9;
  window.go = 0; i.poll = () => Object.assign(i, { back: go, brake: go ? 0 : 1, steer: 0, boost: false, hand: false, anchor: false, glance: false });
  window.run = (s) => { for (let k = 0; k < s * 60; k++) { g.truck.health = 100; g.update(1 / 60); bu.U.uTime.value += 1 / 60; bu.world.storm(1 / 60); bu.world.debris.update(1 / 60); } };
  g.spawnT = 1e9; g.fillRoad = () => {}; T.clear(); g.tornado.live(null); g.tornado.morph(shape); for (const k of ['r0', 'r1', 'h', 'tip', 'rope', 'debris', 'dh', 'power', 'ground', 'sub', 'spin']) g.tornado.shape[k] = g.tornado.target[k];
  // A line of traffic between the truck and the storm, which then drives over it and stops short.
  g.tornado.chase.gap = 1000; g.tornado.chase.lunge = 0; g.tornado.s = g.s - g.mission.dir * (gap + 130); const a = bu.world.land.roads.at(g.road, g.tornado.s); g.tornado.x = a.x; g.tornado.z = a.z; g.tornado.chase = null;
  const near = bu.world.land.roads.at(g.road, g.s - g.mission.dir * (gap + g.tornado.core)); g.tornado.aim = { x: near.x, z: near.z, v: 12 };
  window.cs = []; ['sedan', 'pickup', 'suv', 'semi', 'police', 'sedan', 'news'].forEach((k, n) => { const c = T.place(g.road, g.s - g.mission.dir * (gap + n * 11 - 4), n % 2 ? 1 : -1, n % 3 ? 'parked' : 'drive', 0, [k]); if (c) cs.push(c); });
  window.up = cs.map(() => 0); window.far = cs.map((c) => [c.p.x, c.p.z]);
}, { shape, gap: +gap });
for (let n = 0; n < 9; n++) {
  console.log(await p.evaluate((n) => { for (let k = 0; k < 90; k++) { run(1 / 60); cs.forEach((c, i) => (up[i] = Math.max(up[i], c.p.y - bu.world.land.ground(c.p.x, c.p.z)))); } for (let k = 0; k < 6; k++) bu.draw(1 / 60); return `${((n + 1) * 1.5).toFixed(1)}s  ` + cs.map((c, i) => `${c.kind} ${c.on ? c.ride ? 'UP' : c.state : 'gone'} ${up[i].toFixed(0)}m moved ${Math.hypot(c.p.x - far[i][0], c.p.z - far[i][1]).toFixed(0)}`).join(' | '); }, n));
  await p.screenshot({ path: `tools/shots/carloft-${n}.jpg`, type: 'jpeg', quality: 85 });
}
sheet('carloft', 9);
// The semi: across the road, backed into at speed.
await p.evaluate(() => {
  const g = bu.game, T = g.traffic; bu.menu.h.play(bu.missions.find((m) => m.id === 'shot')); g.openT = 9; g.fillRoad = () => {}; T.clear(); g.surprises.stop();
  const half = g.road.half, c = T.place(g.road, g.s + g.mission.dir * 62, 1, 'parked', 0, ['semi'], half); c.yaw = Math.PI / 2 - 0.12; c.lane = c.model.len / 2 - (half - 1); window.c = c; go = 0.9; window.worst = 9; window.hid = 0;
});
for (let n = 0; n < 9; n++) {
  console.log(await p.evaluate((n) => { const g = bu.game; for (let k = 0; k < (n ? 7 : 318); k++) { run(1 / 60); if (!c.group.visible) hid++; } for (let k = 0; k < 4; k++) bu.draw(1 / 60); const q = g.cam.position.clone().sub(c.p).applyQuaternion(c.q.clone().invert()); return `cam in semi frame ${q.toArray().map((v) => v.toFixed(1))} (box ${c.model.wid} x ${c.model.hgt} x ${(c.model.len / 2).toFixed(1)})  hidden frames ${hid} truck ${g.truck.speed.toFixed(1)} m/s health ${g.truck.health.toFixed(0)}`; }, n));
  await p.screenshot({ path: `tools/shots/semi-${n}.jpg`, type: 'jpeg', quality: 85 });
}
sheet('semi', 9);
await b.close();
