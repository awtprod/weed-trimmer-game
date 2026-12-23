// What each part of a frame costs, by switching parts off one at a time. node tools/cost.mjs [quality]
import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
await p.addInitScript((q) => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })), process.argv[2] ?? 'high');
await p.goto(process.env.BASE ?? 'http://127.0.0.1:5199/?manual');
await p.waitForFunction(() => window.bu, null, { timeout: 45000 });
console.log(await p.evaluate(async () => {
  const g = bu.game, gl = bu.r.getContext(), px = new Uint8Array(4);
  bu.menu.h.play(bu.missions[5]); bu.input.back = 1; for (let i = 0; i < 300; i++) g.update(1 / 60);
  bu.scale = 0.7; for (let i = 0; i < 6; i++) bu.draw(1 / 60);
  const time = (n = 14) => { const a = []; for (let i = 0; i < n; i++) { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); const t = performance.now(); bu.draw(0); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); a.push(performance.now() - t); } a.sort((x, y) => x - y); return a[n >> 1]; };
  const w = bu.world, v = bu.view, out = []; const base = time(24); out.push(`all ${base.toFixed(1)}ms tris ${(bu.r.info.render.triangles / 1e6).toFixed(2)}M`);
  const off = (name, a, z) => { a(); for (let i = 0; i < 3; i++) bu.draw(0); const t = time(); z(); for (let i = 0; i < 2; i++) bu.draw(0); out.push(`${name} ${(base - t).toFixed(1)}ms`); };
  const vis = (n, o) => o && off(n, () => (o.visible = false), () => (o.visible = true));
  vis('grass', w.grass.group); vis('roadside', w.verge?.group); vis('flying things', w.orbit?.group); vis('loose pieces', w.debris.group); vis('trees', w.forest.group); vis('terrain', w.terrain.group); vis('buildings', w.field.group); vis('truck', g.hero.root);
  const V = v.opts, o = { ...V };
  off('ao', () => (V.ao = 0), () => (V.ao = o.ao)); off('ssr', () => (V.ssr = false), () => (V.ssr = o.ssr)); off('sky steps', () => (V.skySteps = 1), () => (V.skySteps = o.skySteps)); off('funnel', () => (V.funnelSteps = 1), () => (V.funnelSteps = o.funnelSteps));
  off('shadows', () => (bu.light.sun.castShadow = false), () => (bu.light.sun.castShadow = true)); off('hud cameras', () => (document.getElementById('hud').hidden = true), () => (document.getElementById('hud').hidden = false));
  return out.join('\n');
}));
await b.close();
