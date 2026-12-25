// Lightning from near to far, the same strikes every time so two versions can be laid side by side; 0 metres for none. node tools/bolt.mjs <name> [metres[@mood]…]   URL SIZE
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
const [name = 'bolt', ...list] = process.argv.slice(2), [width, height] = (process.env.SIZE || '1280x720').split('x').map(Number), shots = list.length ? list : ['70@night', '130@night', '260@night', '130@supercell', '700@supercell', '2000@dusk'];
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width, height } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
p.on('console', (m) => m.type() === 'error' && console.log(m.text().match(/ERROR:.*/g)?.slice(0, 5).join(' | ') ?? m.text().slice(0, 300)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
await p.addStyleTag({ content: '#boot, #menu, #hud { display: none !important }' });
await p.evaluate(() => Object.defineProperty(document.getElementById('hud'), 'hidden', { get: () => true, set() {} }));
for (const [i, q] of shots.entries()) {
  const [dist, mood = 'night'] = q.split('@'), ms = await p.evaluate(({ dist, mood, i }) => {
    const g = bu.game, was = Math.random; let s = 77 + i * 101; g.want = { place: 'mulch' }; g.vary = false; bu.menu.h.play(bu.missions.find((m) => m.id === 'backup')); g.openT = 9; bu.scale = 1; g.surprises.update = () => {}; g.wx.boltEvery = 0; bu.light.set(mood); bu.input.poll = () => (bu.input.back = 1);
    for (let k = 0; k < 240; k++) { g.update(1 / 60); bu.U.uTime.value += 1 / 60; }
    for (let k = 0; k < 24; k++) { g.update(1 / 60); bu.U.uTime.value += 1 / 60; bu.draw(1 / 60); }
    Math.random = () => ((s = (s * 48271) % 2147483647) / 2147483647);
    const d = g.cam.getWorldDirection(new bu.THREE.Vector3()), t0 = performance.now(); if (dist) g.wx.strike(g.cam.position, Math.atan2(d.x, d.z) + 0.2, dist); const ms = performance.now() - t0; Math.random = was;
    g.update(1 / 60); bu.draw(1 / 60); return [ms, g.wx.bolt.geometry.instanceCount];
  }, { dist: +dist, mood, i });
  console.log(q, 'made in', ms[0].toFixed(1), 'ms,', ms[1], 'pieces'); await p.screenshot({ path: `tools/shots/${name}-${i}.png` });
}
await b.close();
if (shots.length > 1) execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...shots.flatMap((_, i) => ['-i', `tools/shots/${name}-${i}.png`]), '-filter_complex', `${shots.map((_, i) => `[${i}]scale=960:-2[a${i}]`).join(';')};${shots.map((_, i) => `[a${i}]`).join('')}xstack=inputs=${shots.length}:fill=black:layout=${shots.map((_, i) => `${i % 2 ? 'w0' : '0'}_${Array.from({ length: i >> 1 }, () => 'h0').join('+') || 0}`).join('|')}`, '-frames:v', '1', '-q:v', '3', `tools/shots/${name}.jpg`]);
