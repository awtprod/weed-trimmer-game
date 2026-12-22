// What each pedal does: speed and storm distance second by second. node tools/speed.mjs
import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } });
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'low' })));
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
console.log(await p.evaluate(() => {
  const g = bu.game, i = bu.input, out = []; bu.save.help = 'full'; bu.menu.h.play({ ...bu.missions[0], traffic: 0, oncoming: 0, parked: 0, lunge: 0 });
  for (const [name, secs, c] of [['hold S', 12, { back: 1 }], ['let go', 6, {}], ['hold S', 5, { back: 1 }], ['S + Space', 3, { back: 1, boost: true }], ['brake', 3, { brake: 1 }], ['half trigger', 9, { back: 0.5 }], ['hold S', 10, { back: 1 }]]) {
    const v = [], d = [];
    for (let k = 0; k < secs * 60; k++) { i.poll = () => Object.assign(i, { back: 0, brake: 0, steer: 0, boost: false, hand: false, anchor: false, glance: false }, c); g.update(1 / 60); if (k % 60 === 59) { v.push(Math.round(-g.truck.long * 2.237)); d.push(Math.round(g.tornado.gapTo(g.truck.p.x, g.truck.p.z) * 3.28)); } }
    out.push(`${name.padEnd(13)} mph ${v.join(' ')}   storm ft ${d[0]} > ${d.at(-1)}`);
  }
  return out.join('\n') + `\n${g.phase}`;
}));
await b.close();
