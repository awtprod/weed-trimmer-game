// What each thing standing in the scene costs the graphics card, by its own clock: each is hidden in turn. node tools/gpuparts.mjs [mission] [quality]
import { chromium } from 'playwright-core';
const [mission = 'town', quality = 'high'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const [width, height] = (process.env.SIZE || '1280x720').split('x').map(Number);
const p = await b.newPage({ viewport: { width, height } });
p.on('pageerror', (e) => console.log('ERROR', e.message));
await p.addInitScript((q) => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })), quality);
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual');
await p.waitForFunction(() => window.bu, null, { timeout: 90000 });
console.log(mission, quality, '\n' + await p.evaluate(async (mission) => {
  const m = bu.missions.find((q) => q.id === mission) ?? bu.missions[0], g = bu.game, r = bu.r, gl = r.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  bu.menu.h.play(m); await new Promise((d) => setTimeout(d, 1200)); bu.input.back = 1; bu.input.poll = () => {};
  for (let i = 0; i < 420; i++) { g.update(1 / 60); bu.U.uTime.value += 1 / 60; }
  for (let i = 0; i < 8; i++) bu.draw(1 / 60);
  document.getElementById('hud').hidden = true;
  const w = bu.world, scene = w.scene, cam = g.cam, T = bu.view.scene;
  const px = new Uint8Array(4);
  // Only the opaque scene, straight into its own target, several times inside one query.
  const once = async (shadow) => { const q = gl.createQuery(), t0 = performance.now(); r.shadowMap.needsUpdate = false; gl.beginQuery(ext.TIME_ELAPSED_EXT, q); let c = 0, n = 0;
    for (let k = 0; k < 3; k++) { r.info.reset(); r.shadowMap.needsUpdate = shadow; r.setRenderTarget(T); r.clear(true, true, false); r.render(scene, cam); c = r.info.render.calls; n = r.info.render.triangles; }
    gl.endQuery(ext.TIME_ELAPSED_EXT); gl.flush(); while (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) await new Promise((d) => setTimeout(d, 2)); return [gl.getQueryParameter(q, gl.QUERY_RESULT) / 3e6, c, n / 1e6]; };
  const med = async (s = false) => { const a = []; for (let i = 0; i < 7; i++) a.push(await once(s)); a.sort((x, y) => x[0] - y[0]); return a[3]; };
  // The card's clock wanders, so every reading is set against one taken with nothing hidden just before it.
  const pair = async (off, on) => { const d = []; let c = 0, n = 0; for (let i = 0; i < 5; i++) { const x = await once(false); off(); const y = await once(false); on(); d.push(x[0] - y[0]); c = x[1] - y[1]; n = x[2] - y[2]; } d.sort((x, y) => x - y); return [d[2], c, n]; };
  const row = (n, a) => rows.push([a[0], `${n} ${a[0].toFixed(2)}ms ${a[1]} calls ${a[2].toFixed(3)}M`]);
  for (let i = 0; i < 40; i++) await once(false);
  const base = await med(), out = [`scene alone ${base[0].toFixed(2)}ms ${base[1]} calls ${base[2].toFixed(2)}M`], sh = await med(true); out.push(`with shadows ${sh[0].toFixed(2)}ms ${sh[1]} calls ${sh[2].toFixed(2)}M`);
  const names = new Map(); for (const k of ['grass', 'verge', 'orbit', 'debris', 'forest', 'terrain', 'field']) names.set(w[k].group, k);
  names.set(g.hero.root, 'truck'); names.set(g.crowd.group, 'crowd');
  const rows = [];
  const test = async (n, o) => { if (!o.visible) return; row(n, await pair(() => (o.visible = false), () => (o.visible = true))); };
  // The big group holds the land and everything built on it: each of those by itself too.
  for (const o of scene.children) if (o.visible && o.children.length > 8 && o !== g.hero.root) for (const [i, c] of o.children.entries()) await test(`    in ${names.get(o) ?? o.type}: ${names.get(c) ?? `${i} ${c.type} ${c.name || c.material?.type || c.children[0]?.material?.type || ''} x${c.children.length}`}`, c);
  for (const o of scene.children) if (o.visible && !o.isLight) await test(names.get(o) ?? `${o.type} ${o.name || o.material?.type || o.children[0]?.material?.type || ''} ${o.children?.length ?? 0}`, o);
  const f = w.forest; for (const k of ['near', 'mid']) { const on = f[k].map((q) => q.visible); row(`  trees ${k} n=${f[k].reduce((s, q) => s + (q.visible ? q.count : 0), 0)}`, await pair(() => f[k].forEach((q) => (q.visible = false)), () => f[k].forEach((q, i) => (q.visible = on[i])))); }
  await test('  trees cards n=' + f.cards.count, f.cards);
  for (const [i, x] of w.terrain.rings.entries()) await test('  terrain ring ' + i, x.mesh);
for (const [i, x] of w.grass.layers.entries()) { await test('  grass ring ' + i, x.mesh); await (async () => { const a = x.mesh.receiveShadow; row(`  grass ring ${i} without shadows`, await pair(() => (x.mesh.receiveShadow = false), () => (x.mesh.receiveShadow = a))); })(); }
  rows.sort((x, y) => y[0] - x[0]); return out.concat(rows.filter((x) => x[0] > 0.12 || /  /.test(x[1])).map((x) => x[1])).join('\n');
}, mission));
await b.close();
