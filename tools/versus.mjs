// What a frame costs the graphics card in two versions of the game, scene by scene, both in the same browser and in turn, so that whatever else the machine does hits them alike.
// node tools/versus.mjs <old url> <new url> [view…]   view as in weather.mjs: sky[@form[@mood[@place]]][:cam[:gap]].   Q=high|medium|low  SIZE=1280x720
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const [old, now, ...list] = process.argv.slice(2), views = list.length ? list : ['-@classic@supercell:chase:200', 'pour@hp@supercell:chase:200', 'cover@mothership@steel:chase:400', '-@classic@night:cab:170'];
const [width, height] = (process.env.SIZE || '1280x720').split('x').map(Number);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan', '--enable-webgl-developer-extensions', '--enable-privileged-webgl-extension'] });
const open = async (url) => {
  const p = await b.newPage({ viewport: { width, height } });
  p.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await p.addInitScript((q) => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })), process.env.Q || 'high');
  await p.goto(url + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 90000 });
  await p.addScriptTag({ content: readFileSync('tools/driver.js', 'utf8') });
  return p;
};
const pages = await Promise.all([open(old), open(now)]);
const measure = (v) => {
  const [what, cam = 'chase', gap = '170'] = v.split(':'), [sky, form = 'classic', mood = 'supercell', place = 'mulch'] = what.split('@');
  return { sky, form, mood, place, cam, gap: +gap };
};
const run = (p, q) => p.evaluate(async ({ sky, form, mood, place, cam, gap }) => {
  const g = bu.game, r = bu.r, V = bu.THREE.Vector3, t = g.tornado, gl = r.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  g.want = { place }; g.vary = false; bu.menu.h.play(bu.missions.find((x) => x.id === 'backup')); bu.scale = 1; g.openT = 9; document.getElementById('menu').style.display = 'none';
  t.live(null); t.chase = null; t.wander = false; t.want = t.strength = 1; t.split = () => {}; t.flicker = 1e9; g.surprises.update = () => {}; g.wx.boltEvery = 0; g.wx.strike = () => {};
  t.become(form, true, true); bu.light.set(mood); bu.light.form = { rain: t.form.rain, wet: t.form.wet, anvil: t.form.anvil }; t.morph(form === 'hp' ? 'wedge' : 'cone'); for (const k of Object.keys(t.shape)) if (typeof t.shape[k] === 'number') t.shape[k] = t.target[k];
  g.mode = cam; g.camYaw = cam === 'cab' ? 0 : g.truck.heading; if (sky !== '-') g.skies.force(sky, 999, true); else g.skies.live = false;
  drive('good'); if (!window.poll0) window.poll0 = bu.input.poll; const was = bu.input.poll; bu.input.poll = () => { was(); if (g.truck.speed > 14) bu.input.back = 0; };
  const f = new V(), step = () => { g.truck.health = 100; g.truck.forward(f); const d = gap + t.core; t.x = g.truck.p.x + f.x * d; t.z = g.truck.p.z + f.z * d; t.aim = { x: t.x, z: t.z, v: 0 }; t.speed = 0; g.phase = 'play'; g.caughtT = 0; g.update(1 / 60); bu.U.uTime.value += 1 / 60; };
  for (let k = 0; k < 240; k++) step();
  const name = new Map(), real = (window.real0 ??= r.render.bind(r)), asked = []; let frame = 0;
  r.render = (s, c) => {
    if (r.shadowMap.busy) return real(s, c);
    for (const k of ['pAtmos', 'pComp', 'pAo', 'pHist', 'pDown', 'pUp', 'pFinal', 'pBack', 'pClear']) if (bu.view[k]) name.set(bu.view[k].scene, k.slice(1));
    if (bu.view.steady) name.set(bu.view.steady.pass.scene, 'Gather');
    const n = name.get(s) ?? (s === bu.world.scene ? (c === g.cam ? 'scene' : 'mirror') : s === bu.wx.scene ? 'effects' : 'small views'), q = gl.createQuery();
    gl.beginQuery(ext.TIME_ELAPSED_EXT, q); real(s, c); gl.endQuery(ext.TIME_ELAPSED_EXT); asked.push([n, q, frame]);
  };
  const cpu = [];
  for (; frame < 100; frame++) { step(); const a = performance.now(); bu.draw(1 / 60); cpu.push(performance.now() - a); if (frame % 5 === 4) await new Promise((d) => setTimeout(d, 0)); }
  gl.flush(); await new Promise((d) => setTimeout(d, 400)); r.render = real;
  const T = {}; for (const [n, q, k] of asked) if (k >= 30 && gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) { const a = ((T[n] ??= {})[k] ??= 0); T[n][k] = a + gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; }
  const med = (a) => a.sort((x, y) => x - y)[a.length >> 1] ?? 0, out = {}; for (const [n, o] of Object.entries(T)) out[n] = med(Object.values(o)); out.cpu = med(cpu.slice(30));
  // The card's clock says nothing took the storm any time at all. So that is drawn over and over instead, and timed until the last one is there.
  const px = new Uint8Array(4), v = bu.view, laps = []; for (let k = 0; k < 8; k++) { const a = performance.now(); for (let j = 0; j < 6; j++) v.pAtmos.draw(r, v.atmos); r.setRenderTarget(null); gl.readPixels(0, 0, 1, 1, 6408, 5121, px); laps.push((performance.now() - a) / 6); }
  delete out.Atmos; out.storm = Math.min(...laps); return out;
}, q);
for (const v of views) {
  const q = measure(v), a = [[], []];
  for (let k = 0; k < 2; k++) for (const i of k ? [1, 0] : [0, 1]) a[i].push(await run(pages[i], q));
  const best = a.map((l) => Object.fromEntries([...new Set(l.flatMap(Object.keys))].map((n) => [n, Math.min(...l.map((o) => o[n] ?? 0))]))), sum = (o) => Object.entries(o).reduce((s, [n, x]) => s + (n === 'cpu' ? 0 : x), 0);
  console.log(`${v}\n  all ${sum(best[0]).toFixed(1)} -> ${sum(best[1]).toFixed(1)} ms   ` + [...new Set(best.flatMap(Object.keys))].map((n) => [n, best[0][n] ?? 0, best[1][n] ?? 0]).filter(([, x, y]) => Math.max(x, y) > 0.3).sort((x, y) => Math.abs(y[2] - y[1]) - Math.abs(x[2] - x[1])).map(([n, x, y]) => `${n} ${x.toFixed(1)}->${y.toFixed(1)}`).join('  '));
}
await b.close();
