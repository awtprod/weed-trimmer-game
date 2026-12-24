// What a full street of people costs, and what they look like at driving distance. node tools/crowdcost.mjs [quality]
import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 700)));
await p.addInitScript((q) => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })), process.argv[2] ?? 'high');
const t0 = Date.now(); await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`); await p.waitForFunction(() => window.bu, null, { timeout: 60000 }); console.log('boot', Date.now() - t0, 'ms');
console.log(await p.evaluate(async () => {
  const g = bu.game; bu.menu.h.play(bu.missions.find((m) => m.id === 'convoy') ?? bu.missions[0]); for (let i = 0; i < 60; i++) g.update(1 / 60);
  document.getElementById('menu').style.opacity = 0; const c = g.crowd, t = g.truck.p, h = g.truck.heading, L = bu.world.land; c.clear();
  for (let i = 0; i < 34; i++) { const a = -10 - (i % 17) * 5, s = (i < 17 ? 7 : -7) + (i % 3); c.add(t.x + Math.sin(h) * a + Math.cos(h) * s, t.z + Math.cos(h) * a - Math.sin(h) * s, i % 3 ? 'film' : 'run'); }
  const gl = bu.r.getContext(), px = new Uint8Array(4), frames = (n) => { const t0 = performance.now(); for (let i = 0; i < n; i++) { bu.draw(1 / 60); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); } return (performance.now() - t0) / n; };
  frames(10); const on = [], off = [], shade = [], cpu = []; const key = g.face.key;
  for (let k = 0; k < 5; k++) {
    c.group.visible = true; on.push(frames(10)); c.group.visible = false; off.push(frames(10)); c.group.visible = true;
    const q = g.face.render; g.face.render = function (v, r) { return q.call(this, v, r, false); }; shade.push(frames(10)); g.face.render = q;
    const a = performance.now(); for (let i = 0; i < 200; i++) { c.update(0.0001, g.truck); c.place(g.cam); } cpu.push((performance.now() - a) / 200);
  }
  void key; const m = (a) => a.sort((x, y) => x - y)[2].toFixed(2); bu.r.info.autoReset = false; bu.r.info.reset(); bu.draw(1 / 60);
  return `with crowd ${m(on)} ms, without ${m(off)} ms, no cab shadow ${m(shade)} ms, crowd cpu ${m(cpu)} ms, draws ${bu.r.info.render.calls}, tris ${bu.r.info.render.triangles}, people ${c.folk.filter((f) => f.on).length}`;
}));
await p.evaluate(() => {
  const g = bu.game, c = g.crowd, L = bu.world.land, t = g.truck.p, h = g.truck.heading; g.cine = false; document.querySelectorAll('.title, #title, .bars, .card').forEach((e) => (e.style.display = 'none')); document.getElementById('hud').hidden = true;
  for (const f of c.folk) if (f.on) { f.secs = Math.random() * 9; f.h = f.batch ? h + Math.PI : h + Math.PI * 0.5 * Math.sign(Math.random() - 0.5) + Math.random(); f.fade = 1; g.crowd.cast[f.who].frame(f.act, f.secs, f.f); }
  const at = (a, s) => [t.x + Math.sin(h) * a + Math.cos(h) * s, t.z + Math.cos(h) * a - Math.sin(h) * s], [ex, ez] = at(-4, 1), [ax, az] = at(-30, 6); g.cam.position.set(ex, L.ground(ex, ez) + 1.9, ez); g.cam.up.set(0, 1, 0); g.cam.lookAt(ax, L.ground(ax, az) + 1.2, az); g.cam.fov = 45; for (let i = 0; i < 3; i++) bu.draw(1 / 60);
});
await p.addStyleTag({ content: 'body > *:not(canvas):not(#game) { opacity: 0 !important }' }); await p.screenshot({ path: 'tools/shots/crowd-street.png' }); await b.close();
