// Throws a probe at speed and lets the storm take it, in pictures. node tools/probes.mjs [name] [storm|road]
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
const [name = 'probes', mode = 'storm'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto('http://127.0.0.1:5199/?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
await p.evaluate((mode) => {
  const g = bu.game; bu.menu.h.play(bu.missions.find((m) => m.id === 'probes')); g.openT = 9; g.mode = mode; g.wx.boltEvery = 0; g.tornado.live(null); window.slow = 0;
  bu.input.poll = () => Object.assign(bu.input, { back: slow ? 0.45 : 1, steer: 0, brake: 0, boost: false });
  window.run = (s) => { for (let k = 0; k < s * 60; k++) { g.update(1 / 60); bu.U.uTime.value += 1 / 60; bu.world.debris.update(1 / 60); if (k > s * 60 - 10) bu.draw(1 / 60); } };
  run(9);
}, mode);
const files = []; let t = 0;
const snap = async (s, label) => {
  t += s; const say = await p.evaluate((s) => { run(s); const g = bu.game, q = g.probes[0]; return `${(g.truck.speed * 2.237).toFixed(0)} mph, ${g.phase}, stock ${g.probeStock} on roof ${g.hero.rack.filter((r) => r.visible).length}, hits ${g.probeHits}${q ? `, probe ${q.landed ? 'down' : 'in the air'}${q.done ? ' done' : ''} ${Math.hypot(q.x - g.truck.p.x, q.z - g.truck.p.z).toFixed(0)} m away, storm ${Math.hypot(q.x - g.tornado.x, q.z - g.tornado.z).toFixed(0)} m from it` : ''}`; }, s);
  console.log(`${label}: ${say}`); files.push(`tools/shots/${name}-${files.length}.png`); await p.screenshot({ path: files.at(-1) });
};
await snap(0.2, 'before'); await p.keyboard.press('e');
await snap(0.3, 'thrown'); await snap(0.35, 'flying'); await snap(0.6, 'landed'); await snap(1.0, 'behind'); await snap(2.5, 'waiting');
await p.evaluate(() => { slow = 1; for (let k = 0; k < 40 * 60 && !bu.game.probes[0].done && bu.game.phase === 'play'; k++) { bu.game.update(1 / 60); bu.U.uTime.value += 1 / 60; bu.world.debris.update(1 / 60); } });
await snap(0.6, 'taken'); await snap(1.6, 'rising'); await snap(2, 'high');
console.log(await p.evaluate(() => { run(6); const n = bu.game.probes.filter((q) => q.balls).length; bu.menu.h.play(bu.missions[0]); run(1); return `left over: balls ${n}, on the roof in another mission ${bu.game.hero.rack.filter((r) => r.visible).length}, probes ${bu.game.probes.length}`; }));
await b.close();
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `tools/shots/${name}-%d.png`, '-vf', 'scale=640:-1,tile=3x3', '-frames:v', '1', `tools/shots/${name}.jpg`]);
