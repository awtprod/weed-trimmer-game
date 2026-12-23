// Which way does each part of the storm turn, and how fast? Follows the near side of it between rendered frames. node tools/spin.mjs [shapes]
// Counter-clockwise from above means the near side moves to the right.
import { chromium } from 'playwright-core';
const want = (process.argv[2] ?? 'cone,stovepipe,wedge').split(',');
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
for (const s of want) console.log(await p.evaluate((s) => {
  const g = bu.game, V = bu.THREE.Vector3, U = bu.U, cv = bu.r.domElement;
  bu.menu.h.play(bu.missions[0]); g.openT = 9; document.getElementById('hud').hidden = true; g.tornado.live?.(null); g.tornado.want = g.tornado.strength = 1; g.tornado.chase = null; g.wx.boltEvery = 0;
  const f = g.truck.forward(new V()), d = 420 + g.tornado.core, hold = () => { g.tornado.x = g.truck.p.x + f.x * d; g.tornado.z = g.truck.p.z + f.z * d; g.tornado.aim = { x: g.tornado.x, z: g.tornado.z, v: 0 }; g.tornado.speed = 0; };
  g.tornado.morph(s); for (let k = 0; k < 700; k++) { hold(); g.update(1 / 60); U.uTime.value += 1 / 60; }
  bu.scale = 1; g.phase = 'paused'; g.cine = false; g.cam.position.set(g.truck.p.x, g.truck.p.y + 3, g.truck.p.z); g.cam.up.set(0, 1, 0); g.cam.lookAt(g.tornado.x, g.truck.p.y + 130, g.tornado.z); g.cam.fov = 60; g.trauma = 0; g.speedBlur = 0;
  bu.wx && (bu.wx.scene.visible = false);
  const W = 1280, H = 720, c2 = document.createElement('canvas'); c2.width = W; c2.height = H; const x2 = c2.getContext('2d', { willReadFrequently: true });
  const step = () => { U.uTime.value += 1 / 60; U.uTRot.value.x += g.tornado.shape.spin / 60; bu.draw(1 / 60); };
  for (let k = 0; k < 30; k++) step();
  const grab = () => { x2.drawImage(cv, 0, 0, W, H); const a = x2.getImageData(0, 0, W, H).data, o = new Float32Array(W * H); for (let i = 0; i < W * H; i++) o[i] = a[i * 4] * 0.3 + a[i * 4 + 1] * 0.6 + a[i * 4 + 2] * 0.1; return o; };
  const T = U.uTPos.value, top = U.uTTop.value, HH = U.uTR.value.z, at = (h, near) => { const t = Math.min(1, h / HH), k = t ** 1.1; const v = new V(T.x + top.x * k - f.x * near, T.y + h, T.z + top.y * k - f.z * near).project(g.cam); return [(v.x * 0.5 + 0.5) * W, (0.5 - v.y * 0.5) * H]; };
  const spots = { 'funnel low': at(70, 20), 'funnel high': at(170, 40), 'parent cloud': at(HH + 40, U.uCell.value.x * 0.9) }, sum = {};
  for (let r = 0; r < 12; r++) {
    const A = grab(); for (let k = 0; k < 4; k++) step(); const B = grab();
    for (const [n, [cx, cy]] of Object.entries(spots)) {
      const hw = n === 'parent cloud' ? 90 : 22, hh = 14; let best = 1e18, bs = 0; const E = {};
      for (let sx = -30; sx <= 30; sx++) { let e = 0, ma = 0, mb = 0, N = 0; for (let y = -hh; y <= hh; y += 2) for (let x = -hw; x <= hw; x += 2) { const ia = (Math.round(cy) + y) * W + Math.round(cx) + x, d0 = A[ia] - B[ia + sx]; ma += d0; N++; e += d0 * d0; } e = e / N - (ma / N) ** 2; if (e < best) { best = e; bs = sx; } }
      (sum[n] ??= []).push(bs);
    }
  }
  return s.padEnd(10) + Object.entries(sum).map(([n, a]) => { const q = [...a].sort((x, y) => x - y), m = (q[5] + q[6]) / 2; return `${n}: ${m > 0 ? 'right' : m < 0 ? 'LEFT' : 'still'} ${Math.abs(m)}px (${a.filter((v) => v > 0).length} of 12 right)`; }).join('   ');
}, s));
await b.close();
