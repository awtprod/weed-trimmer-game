// Builds every location and checks it: how long it takes, whether the roads can be driven as fast as the ones at home, that old ones are really freed,
// and that nothing goes on by the ground of the place before it (dust once hung in the treetops everywhere but in the first).
// node tools/places.mjs [place…]
import { chromium } from 'playwright-core';
const only = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
p.on('console', (m) => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 400)); });
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
const ids = only.length ? only : ['mulch', 'caprock', 'panhandle', 'flint', 'sandhills', 'corn', 'pines', 'badlands', 'mulch'];
let bad = 0;
for (const id of ids) { const said = await p.evaluate(async (id) => {
  const { ROUTES } = await import('/src/game/deal.ts'), W = bu.world, g = bu.game, px = new Uint8Array(4), gl = bu.r.getContext(), end = () => gl.readPixels(0, 0, 1, 1, 6408, 5121, px);
  document.getElementById('menu').style.display = 'none';
  let t = performance.now(); W.load(id); const made = performance.now() - t; g.title(); g.update(1 / 60);
  const ms = []; for (let i = 0; i < 14; i++) { t = performance.now(); bu.draw(1 / 60); end(); ms.push(performance.now() - t); }
  const last = new Set(); for (const root of [W.scene, bu.wx.scene]) root.traverse((o) => { for (const m of [o.material ?? []].flat()) { const h = m.uniforms?.uHeight?.value ?? bu.r.properties.get(m).uniforms?.uHeight?.value; if (h && h !== W.land.heightTex) last.add(o.name || `${o.type} ${m.type} ${o.renderOrder}`); } });
  if ((bu.view.pComp.u.uFells.value ?? W.land.heightTex) !== W.land.heightTex) last.add('dust on the ground');
  if (last.size) return `BAD ${id}: still by the ground of the last place: ${[...last].join(', ')}`;
  const N = W.land.roads, bends = [], steep = [];
  // The stretches missions are played on, from the start to three kilometres on or the end of the job.
  for (const m of bu.missions) for (const q of [{ road: m.road, s: m.s, dir: m.dir }, ...(ROUTES[m.id] ?? [])]) {
    const r = N.get(q.road), a = N.here(r, q.s), e = N.here(r, q.s + q.dir * (m.length || 3000)); let c = 0, st = 0;
    for (let s = Math.min(a, e); s < Math.max(a, e); s += 8) { if (!r.closed && (s < 10 || s > r.length - 20)) continue; const k = Math.abs(N.curvature(r, s)), x = N.at(r, s), y = N.at(r, s + 8); if (k > c) c = k; st = Math.max(st, Math.abs(y.y - x.y) / 8); if (!(x.y > -200 && x.y < 400)) return `${id}: road ${q.road} is nowhere at ${s}`; }
    bends.push([1 / c, `${m.id} ${q.road} ${q.s}`, r.kind]); steep.push([st, `${m.id} ${q.road} ${q.s}`]);
  }
  bends.sort((a, b) => a[0] - b[0]); steep.sort((a, b) => b[0] - a[0]);
  const paved = bends.filter((x) => x[2] !== 'dirt'), dirt = bends.filter((x) => x[2] === 'dirt'), f = (l, d = 0, k = 1) => l.slice(0, 3).map((x) => `${(x[0] * k).toFixed(d)} (${x[1]})`).join(', '), i = bu.r.info;
  return `${id}: built in ${made.toFixed(0)} ms, first frames ${ms.slice(0, 2).map((x) => x.toFixed(0)).join('+')} ms, then ${(ms.slice(8).reduce((a, b) => a + b) / 6).toFixed(1)} ms; trees ${W.forest.trees.length}, parts ${W.partCount}; gpu ${i.memory.geometries} meshes ${i.memory.textures} textures ${i.programs.length} programs; js ${(performance.memory.usedJSHeapSize / 1e6).toFixed(0)} MB\n   tightest paved m: ${f(paved)}\n   tightest dirt m: ${f(dirt)}\n   steepest %: ${f(steep, 1, 100)}`;
}, id); console.log(said); if (/^BAD|is nowhere/.test(said)) bad++; }
await b.close(); console.log(bad ? 'FAILED' : 'all ok'); process.exit(bad ? 1 : 0);
