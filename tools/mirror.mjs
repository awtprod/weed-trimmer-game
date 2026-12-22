// Drives at speed with uneven frame times and watches the bottom of the mirror for anything popping in and out. node tools/mirror.mjs <out.png>
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
const r = await p.evaluate(() => {
  const g = bu.game, R = bu.world.land.roads, V = new bu.THREE.Vector3(); bu.save.help = 'off'; bu.menu.h.play(bu.missions[0]); g.openT = 9;
  bu.input.poll = () => { const t = g.truck, f = t.forward(V), a = R.at(g.road, g.s + 9 + t.speed * 0.75), dx = a.x - a.tz * 2.4 - t.p.x, dz = a.z + a.tx * 2.4 - t.p.z;
    Object.assign(bu.input, { back: 1, brake: 0, boost: false, hand: false, anchor: false, glance: false, steer: Math.max(-1, Math.min(1, (-2 * (dx * f.z - dz * f.x) * 3.4) / (dx * dx + dz * dz) / (0.62 / (1 + t.speed * 0.066)))) }); };
  const c = bu.r.domElement, e = document.querySelector('#pip').getBoundingClientRect(), W = 240, H = Math.round((W * e.height) / e.width), o = new OffscreenCanvas(W * 4, H * 3), x = o.getContext('2d', { willReadFrequently: true });
  const k = c.width / innerWidth, s0 = g.prog; let bad = 0, n = 0, kept = 0, lag = 0;
  // Every mirror picture for the length of the drive; rows that are black from edge to edge are something across the lens.
  while (n < 330 && g.phase === 'play') {
    for (let j = 0; j < 3; j++) { const dt = [1 / 60, 1 / 60, 1 / 30, 1 / 72, 1 / 24, 1 / 60][(n * 3 + j * 5) % 6]; g.truck.health = 100; g.update(dt); bu.draw(dt); }
    g.hero.root.updateMatrixWorld(true); lag = Math.max(lag, Math.abs(g.pipCam.position.clone().applyMatrix4(g.hero.root.matrixWorld.clone().invert()).z + 2.9));
    const X = (Math.min(kept, 11) % 4) * W, Y = Math.floor(Math.min(kept, 11) / 4) * H; x.drawImage(c, e.x * k, e.y * k, e.width * k, e.height * k, X, Y, W, H); n++;
    const d = x.getImageData(X, Y, W, H).data; let rows = 0; for (let q = 4; q < H - 4; q++) { let l = 0; for (let w = 10; w < W - 10; w++) l += d[(q * W + w) * 4 + 1]; if (l / (W - 20) < 24) rows++; }
    if (rows > 1) { bad++; kept++; }
  }
  return o.convertToBlob().then((q) => q.arrayBuffer()).then((a) => ({ png: btoa(new Uint8Array(a).reduce((t, v) => t + String.fromCharCode(v), '')), bad, n, lag, m: g.prog - s0 }));
});
writeFileSync(process.argv[2], Buffer.from(r.png, 'base64'));
console.log(`${r.n} mirror pictures over ${r.m.toFixed(0)} m: ${r.bad} with a black bar across them; mirror camera slips up to ${r.lag.toFixed(2)} m on the truck`);
await b.close();
