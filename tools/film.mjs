// Films the storm from a parked camera and measures how much it moves. node tools/film.mjs <name> [mission] [seconds] [--at 10] [--gap 420] [--every 0] [--drive]
// Writes tools/shots/film-<name>.mp4 and a contact sheet .jpg. "moves" is the average change in sky brightness between pictures a second apart.
// --every N keeps one picture per N seconds of game time instead of 15 a second: a time lapse of the storm's life. --life lets it change shape.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
const [name, id = 'backup', secs = '8', ...rest] = process.argv.slice(2);
const arg = (k, d) => (rest.includes(`--${k}`) ? Number(rest[rest.indexOf(`--${k}`) + 1]) : d);
const [width, height] = (process.env.SIZE ?? '960x540').split('x').map(Number);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width, height } });
let n = 0;
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('ReadPixels') && n++ < 6) console.log(`[${m.type()}]`, (m.text().match(/ERROR:.*/g)?.join(' | ') ?? m.text()).slice(0, 1200)); });
await p.addInitScript((q) => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })), process.env.Q ?? 'high');
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
const every = arg('every', 0), fps = every ? 1 / every : 15, N = Math.round(Number(secs) * fps);
const drive = rest.includes('--drive');
await p.evaluate(({ id, at, gap, drive }) => {
  const g = bu.game, V = bu.THREE.Vector3;
  bu.menu.h.play(bu.missions.find((x) => x.id === id)); g.openT = 9; g.tornado.want = g.tornado.strength = 1; document.getElementById('menu').style.display = 'none'; bu.scale = 1;
  if (!drive) document.getElementById('hud').style.visibility = 'hidden';
  const f = g.truck.forward(new V());
  window.step = () => {
    if (drive) { g.scream = 1; g.truck.health = 100; bu.input.back = 0.8; g.update(1 / 30); }
    else {
      const d = gap + g.tornado.core; g.tornado.chase = null; g.tornado.wander = false; g.tornado.aim = { x: g.tornado.x, z: g.tornado.z, v: 0 }; g.tornado.speed = 0; g.update(1 / 60); g.tornado.x = g.truck.p.x + f.x * d; g.tornado.z = g.truck.p.z + f.z * d; g.update(1 / 60); g.phase = 'play';
      const e = new V(-5, 0.5, -7).applyMatrix4(g.hero.root.matrixWorld); e.y = Math.max(e.y, bu.world.land.ground(e.x, e.z) + 1.4);
      g.cam.position.copy(e); g.cam.up.set(0, 1, 0); g.cam.lookAt(g.tornado.x, e.y + d * 0.3, g.tornado.z); g.cam.fov = 66; g.trauma = 0; g.speedBlur = 0; g.cam.updateProjectionMatrix();
    }
    bu.U.uTime.value += 1 / 30; bu.world.storm?.(1 / 30); bu.world.debris.update(1 / 30);
  };
  if (drive) bu.input.poll = () => Object.assign(bu.input, { back: 0.8, steer: 0, brake: 0, boost: false });
  for (let k = 0; k < at * 30; k++) step();
}, { id, at: arg('at', 10), gap: arg('gap', 420), drive });
const dir = mkdtempSync('/tmp/film-');
const lum = [];
for (let i = 0; i < N; i++) {
  const r = await p.evaluate(({ k, drive }) => {
    for (let q = 0; q < k; q++) { step(); if (q >= k - 8) bu.draw(1 / 30); }
    const s = bu.r.domElement, c = (window.cv ??= document.createElement('canvas')), w = (c.width = s.clientWidth), h = (c.height = s.clientHeight), x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(s, 0, 0, w, h);
    const t = (window.ct ??= document.createElement('canvas')); t.width = 96; t.height = 54; const y = t.getContext('2d', { willReadFrequently: true }); y.drawImage(c, 0, 0, 96, 54);
    const d = y.getImageData(0, 0, 96, 34).data, L = []; for (let q = 0; q < d.length; q += 4) L.push(d[q] * 0.3 + d[q + 1] * 0.6 + d[q + 2] * 0.1);
    return { j: c.toDataURL('image/jpeg', 0.9), L, s: drive ? '' : `${bu.game.hud.stormName}` };
  }, { k: Math.max(1, Math.round(30 / fps)), drive });
  lum.push(r.L); writeFileSync(`${dir}/${String(i).padStart(4, '0')}.jpg`, Buffer.from(r.j.split(',')[1], 'base64'));
  if (every) process.stdout.write(`${r.s}; `);
}
const lag = every ? 1 : 15; let s = 0, m = 0;
for (let i = lag; i < N; i++) for (let k = 0; k < lum[i].length; k++) { s += Math.abs(lum[i][k] - lum[i - lag][k]); m++; }
console.log(`${name}: moves ${(s / m).toFixed(2)} of 255 per ${every || 1}s`);
const out = `tools/shots/film-${name}`, ff = (a) => execFileSync('ffmpeg', ['-nostdin', '-loglevel', 'error', '-y', ...a]);
ff(['-framerate', every ? '6' : '15', '-i', `${dir}/%04d.jpg`, '-c:v', 'libx264', '-crf', '21', '-pix_fmt', 'yuv420p', `${out}.mp4`]);
const cells = 12, st = Math.max(1, Math.floor(N / cells));
ff(['-framerate', '1', '-i', `${dir}/%04d.jpg`, '-vf', `select=not(mod(n\\,${st})),scale=640:-1,tile=3x4`, '-frames:v', '1', `${out}.jpg`]);
await b.close();
