// Does the storm breathe? Holds the camera and tornado still, lets time run, and watches broad patches of the cloud.
// node tools/pulse.mjs [mission@form:shape:gap] [seconds]. "swing" is how far a patch's brightness strays from its own mean, "outline" how much the share of
// dark sky goes up and down, both percent. Lower is steadier. "drift" is how far the picture's detail moves, so a frozen storm cannot pass: higher is livelier.
// Saves twelve moments as tools/shots/pulse-<name>.jpg and a film as .mp4.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
const [spec = 'backup:cone:420', secs = '36', name = 'now'] = process.argv.slice(2), [[mission, form = 'classic'], shape = 'cone', gap = 420] = spec.split(':').map((q, i) => (i ? q : q.split('@')));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const [width, height] = (process.env.SIZE || '960x540').split('x').map(Number), p = await b.newPage({ viewport: { width, height } }); setTimeout(() => { console.log('out of time'); process.exit(2); }, 150000).unref();
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 400)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
await p.evaluate(({ mission, form, shape, gap }) => {
  const g = bu.game, V = bu.THREE.Vector3, T = g.tornado; g.want = { place: 'mulch' }; bu.menu.h.play(bu.missions.find((x) => x.id === mission)); bu.scale = 1; g.openT = 9; document.getElementById('hud').hidden = true; document.getElementById('menu').style.display = 'none';
  T.live(null); T.chase = null; T.wander = false; T.want = T.strength = 1; T.split = () => {}; g.wx.boltEvery = 0; g.wx.strike = () => {}; T.become(form, true, true); T.morph(shape); for (const k of ['r0', 'r1', 'h', 'tip', 'rope', 'debris', 'dh', 'power', 'ground', 'sub', 'spin']) T.shape[k] = T.target[k];
  const f = g.truck.forward(new V()), o = g.truck.p.clone(), d = gap + T.core; T.flicker = 1e9;
  window.step = (dt) => { T.x = o.x + f.x * d; T.z = o.z + f.z * d; T.aim = { x: T.x, z: T.z, v: 0 }; T.speed = 0; T.update(dt, { x: o.x, z: o.z, v: 0 }); bu.U.uGlow.value.w = bu.U.uFlash.value = 0; bu.U.uTime.value += dt; };
  window.show = () => { const e = o.clone(); e.y = bu.world.land.ground(e.x, e.z) + 2.4; g.cam.position.copy(e); g.cam.up.set(0, 1, 0); g.cam.fov = 70; g.cam.lookAt(e.x + f.x, e.y + 0.30, e.z + f.z); g.trauma = 0; g.phase = 'paused'; bu.draw(1 / 30); };
  for (let k = 0; k < 200; k++) step(0.05); for (let k = 0; k < 12; k++) { step(1 / 30); show(); }
}, { mission, form, shape, gap: +gap });
const N = 72, dir = mkdtempSync('/tmp/pulse-'), W = 96, H = 54, all = [];
for (let i = 0; i < N; i++) {
  const r = await p.evaluate(({ dt, W, H }) => {
    const n = Math.max(4, Math.round(dt * 12)); for (let k = 0; k < n; k++) { step(dt / n); show(); }
    const c = (window.cv ??= document.createElement('canvas')), s = bu.r.domElement; c.width = s.clientWidth; c.height = s.clientHeight; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(s, 0, 0, c.width, c.height);
    const t = (window.ct ??= document.createElement('canvas')); t.width = W; t.height = H; const y = t.getContext('2d', { willReadFrequently: true }); y.imageSmoothingQuality = 'high'; y.drawImage(c, 0, 0, W, H); const q = y.getImageData(0, 0, W, 30).data, L = []; for (let k = 0; k < q.length; k += 4) L.push(q[k] * 0.3 + q[k + 1] * 0.6 + q[k + 2] * 0.1);
    return { L, j: c.toDataURL('image/jpeg', 0.92) };
  }, { dt: +secs / N, W, H });
  all.push(r.L); writeFileSync(`${dir}/${String(i).padStart(3, '0')}.jpg`, Buffer.from(r.j.split(',')[1], 'base64'));
}
const sd = (v) => { const m = v.reduce((a, x) => a + x, 0) / v.length; return [Math.sqrt(v.reduce((a, x) => a + (x - m) ** 2, 0) / v.length), m]; };
let swing = 0, n = 0; const P = 12; for (let y = 0; y + P <= 30; y += P) for (let x = 0; x + P <= W; x += P) { const [d, m] = sd(all.map((L) => { let s = 0; for (let a = 0; a < P; a++) for (let c = 0; c < P; c++) s += L[(y + a) * W + x + c]; return s / P / P; })); swing += d / m; n++; }
const mid = all.flat().sort((a, c) => a - c)[Math.floor(all.length * 15 * W)], [o] = sd(all.map((L) => L.filter((v) => v < mid).length / L.length)); let drift = 0; for (let i = 1; i < N; i++) for (let k = 0; k < all[i].length; k++) drift += Math.abs(all[i][k] - all[i - 1][k]);
console.log(`${name} ${spec}: swing ${((swing / n) * 100).toFixed(2)}  outline ${(o * 100).toFixed(2)}  drift ${(drift / (N - 1) / all[0].length).toFixed(2)}`);
const out = `tools/shots/pulse-${name}`, ff = (a) => execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-framerate', '12', '-i', `${dir}/%03d.jpg`, ...a]);
ff(['-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', `${out}.mp4`]); ff(['-vf', `select=not(mod(n\\,6)),scale=640:-1,tile=3x4`, '-frames:v', '1', `${out}.jpg`]);
await b.close();
