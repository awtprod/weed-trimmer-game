// Pictures of the dealt skies and surprises. node tools/look-deal.mjs skies | events   writes tools/shots/deal-*.png
import { chromium } from 'playwright-core';
const [what = 'skies', only = ''] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
await p.addScriptTag({ path: new URL('./driver.js', import.meta.url).pathname });
const list = what === 'skies' ? ['dusk', 'dawn', 'dust', 'steel'].map((m) => [m, { mood: m, route: 4, events: [], seed: 7 }, 9, 0]) : [['flying', 2.9], ['herd', 6], ['block', 5.6], ['semi', 5.2], ['rush', 5], ['crates', 4.4], ['lines', 3.4], ['wrap', 6], ['core', 4]].map(([e, d]) => [e, { mood: 'supercell', route: 4, events: [e], seed: 9 }, 60, d]);
for (const [name, want, secs, after] of list) {
  if (only && !only.split(',').includes(name)) continue;
  await p.evaluate(({ want, secs, after }) => {
    const g = bu.game; g.vary = true; g.want = want; bu.scale = 1; bu.menu.h.play(bu.missions[0]); g.openT = 9; drive();
    const step = () => { g.update(1 / 60); bu.world.storm(1 / 60); bu.world.debris.update(1 / 60); bu.U.uTime.value += 1 / 60; };
    for (let k = 0; k < secs * 60 && !(after && g.surprises.done.length); k++) step();
    for (let k = 0; k < after * 60; k++) step();
    for (let k = 0; k < 5; k++) { g.update(1 / 60); bu.U.uTime.value += 1 / 60; bu.draw(1 / 60); }
  }, { want, secs, after });
  await p.waitForTimeout(150);
  await p.screenshot({ path: `tools/shots/deal-${name}.png` });
  if (what !== 'skies' && ['block', 'semi', 'herd', 'rush', 'crates'].includes(name)) { await p.evaluate(() => { bu.game.mode = 'road'; for (let k = 0; k < 14; k++) { bu.game.update(1 / 60); bu.draw(1 / 60); } }); await p.waitForTimeout(100); await p.screenshot({ path: `tools/shots/deal-${name}-road.png` }); await p.evaluate(() => { bu.game.mode = 'storm'; }); }
}
await b.close();
