// The storm as the player sees it from behind the truck, one picture per shape on one sheet. node tools/portrait.mjs <name> [shape:mission:gap,...]
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
const [name = 'p', list = 'cone:backup:120,stovepipe:shot:150,rope:trailer:150,wedge:finale:200,trunk:probes:130,drill:backup:300'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
p.on('console', (m) => m.type() === 'error' && console.log(m.text().match(/ERROR:.*/g)?.slice(0, 5).join(' | ') ?? m.text().slice(0, 300)));
await p.addInitScript((q) => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })), process.env.Q || 'high');
await p.goto('http://127.0.0.1:5199/?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
const files = [];
for (const [i, it] of list.split(',').entries()) {
  const [s, m, gap] = it.split(':');
  await p.evaluate(({ s, m, gap }) => {
    const g = bu.game, V = bu.THREE.Vector3; bu.menu.h.play(bu.missions.find((x) => x.id === m)); g.openT = 9; document.getElementById('hud').hidden = true; bu.scale = 1;
    g.tornado.live(null); g.tornado.want = g.tornado.strength = 1; g.tornado.chase = null; g.wx.boltEvery = 0; g.tornado.split = () => {};
    const f = g.truck.forward(new V()), hold = () => { const d = gap + g.tornado.core; g.tornado.x = g.truck.p.x + f.x * d; g.tornado.z = g.truck.p.z + f.z * d; g.tornado.aim = { x: g.tornado.x, z: g.tornado.z, v: 0 }; g.tornado.speed = 0; };
    bu.input.poll = () => Object.assign(bu.input, { back: 0, steer: 0, brake: 1, boost: false });
    g.tornado.morph(s); for (const k of ['r0', 'r1', 'h', 'tip', 'rope', 'debris', 'dh', 'power', 'ground', 'sub', 'spin']) g.tornado.shape[k] = g.tornado.target[k];
    for (let k = 0; k < 420; k++) { hold(); g.update(1 / 60); bu.U.uTime.value += 1 / 60; bu.world.debris.update(1 / 60); if (g.phase !== 'play') break; if (k > 400) bu.draw(1 / 60); }
  }, { s, m, gap: +gap });
  files.push(`tools/shots/${name}-${s}${i}.png`); await p.screenshot({ path: files.at(-1) });
}
await b.close();
const n = files.length;
execFileSync('ffmpeg', ['-v', 'error', '-y', ...files.flatMap((f) => ['-i', f]), '-filter_complex', `${files.map((_, i) => `[${i}]scale=960:-1[a${i}]`).join(';')};${files.map((_, i) => `[a${i}]`).join('')}xstack=inputs=${n}:layout=${files.map((_, i) => `${i % 2 ? 'w0' : '0'}_${['0', 'h0', 'h0+h1', 'h0+h1+h2'][i >> 1]}`).join('|')}`, '-frames:v', '1', `tools/shots/${name}.jpg`]);
