// How fast does each mission really let you go? Holds S with the help on full and never touches the wheel.
// node tools/topspeed.mjs [mission ids] [help]
import { chromium } from 'playwright-core';
const [ids = '', help = 'full'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'low' })));
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
for (const id of ids ? ids.split(',') : await p.evaluate(() => bu.missions.map((m) => m.id))) console.log(await p.evaluate(({ id, help }) => {
  const g = bu.game, i = bu.input; bu.save.help = help; bu.menu.h.play(bu.missions.find((m) => m.id === id));
  i.poll = () => Object.assign(i, { back: 1, brake: 0, steer: 0, boost: false, hand: false, anchor: false, glance: false });
  const vs = [], eased = []; for (let k = 0; k < 45 * 60 && g.phase === 'play' && !bu.menu.open; k++) { g.update(1 / 60); bu.world.debris.update(1 / 60); vs.push(-g.truck.long * 2.237); eased.push(g.ease); }
  const at = (n) => Math.round(vs[n * 60] ?? NaN);
  return `${id.padEnd(9)} mph at 5s ${at(5)} 10s ${at(10)} 15s ${at(15)} 20s ${at(20)} 30s ${at(30)} | best ${Math.round(Math.max(...vs))} | throttle held back ${Math.round((eased.filter((e) => e < 0.95).length / eased.length) * 100)}% | ${g.phase} after ${(vs.length / 60).toFixed(0)} s ${g.reason} limit ${(g.truck.spec.reverse * 2.237).toFixed(0)}`;
}, { id, help }));
await b.close();
