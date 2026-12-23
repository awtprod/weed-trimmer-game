// How bright the light is in each kind of weather. For each mission: the chase view facing the sun and with the sun behind, plus the
// brightness of sky, road and truck as they come out on screen. node tools/daylight.mjs [prefix] [mission,…]
import { chromium } from 'playwright-core';
const pre = process.argv[2] ?? 'light', ids = (process.argv[3] ?? 'backup,shot,cows,probes,night').split(',');
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
p.on('console', (m) => { if (m.type() === 'error') console.log('[error]', (m.text().match(/ERROR:.*/g)?.join(' | ') ?? m.text()).slice(0, 900)); });
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto('http://127.0.0.1:5199/?manual');
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
for (const id of ids) for (const way of ['play', 'to', 'from']) {
  const r = await p.evaluate(({ id, way }) => {
    const g = bu.game, m = bu.missions.find((x) => x.id === id), V = bu.THREE.Vector3;
    if (way === 'play') { bu.menu.h.play(m); g.openT = 9; g.tornado.strength = 1; for (let k = 0; k < 90; k++) g.update(1 / 60); g.phase = 'paused'; }
    bu.scale = 1; document.getElementById('menu').style.display = 'none'; document.getElementById('hud').style.visibility = 'hidden';
    const t = g.truck.p, d = bu.U.uSunDir.value;
    if (way !== 'play') {
      const q = way === 'to' ? -1 : 1, l = Math.hypot(d.x, d.z);
      const eye = new V(t.x + (d.x / l) * 9 * q, 0, t.z + (d.z / l) * 9 * q); eye.y = Math.max(bu.world.land.ground(eye.x, eye.z) + 1.5, t.y + 1.4);
      g.cam.position.copy(eye); g.cam.up.set(0, 1, 0); g.cam.lookAt(t.x, t.y + 1.6, t.z); g.cam.fov = 62; g.trauma = 0; g.speedBlur = 0;
    }
    for (let k = 0; k < 12; k++) bu.draw(1 / 60);
    const c = document.createElement('canvas'); c.width = 64; c.height = 36; const x = c.getContext('2d'); x.drawImage(bu.r.domElement, 0, 0, 64, 36);
    const a = x.getImageData(0, 0, 64, 36).data, row = (y0, y1) => { let s = 0, top = 0, n = 0; for (let y = y0; y < y1; y++) for (let u = 0; u < 64; u++) { const i = (y * 64 + u) * 4, v = a[i] * 0.21 + a[i + 1] * 0.72 + a[i + 2] * 0.07; s += v; n++; top = Math.max(top, v); } return `${(s / n).toFixed(0)}/${top.toFixed(0)}`; };
    return `sky ${row(0, 14)} middle ${row(14, 22)} ground ${row(22, 36)}`;
  }, { id, way });
  await p.screenshot({ path: `tools/shots/${pre}-${id}-${way}.png` });
  console.log(id.padEnd(8), way.padEnd(5), r, '(average/brightest of 255)');
}
await b.close();
