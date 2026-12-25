// GPU time of every pass in a frame, from the card's own clock, plus which shaders turn up late and what makes garbage.
// node tools/gpu.mjs [mission] [quality]   SIZE=1400x700x2 (page, and pixels to a point)   Q=0.85 (picture size)   Q=0.4,2 (as small as it gets, with everything left out that can be)
import { chromium } from 'playwright-core';
const [mission = 'town', quality = 'high'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan', '--enable-webgl-developer-extensions', '--enable-privileged-webgl-extension'] });
const [width, height, dpr = 1] = (process.env.SIZE || '1280x720').split('x').map(Number);
const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: dpr });
p.on('pageerror', (e) => console.log('ERROR', e.message));
await p.addInitScript((q) => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })), quality);
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual');
await p.waitForFunction(() => window.bu, null, { timeout: 90000 });
const cdp = await p.context().newCDPSession(p);
await p.evaluate(async (mission) => {
  const m = bu.missions.find((q) => q.id === mission) ?? bu.missions[0];
  bu.seen = new Set(bu.r.info.programs.map((x) => x.id)); bu.late = [];
  bu.menu.h.play(m); await new Promise((r) => setTimeout(r, 1500)); bu.input.back = 1; bu.input.poll = () => {};
}, mission);
await cdp.send('HeapProfiler.enable'); await cdp.send('HeapProfiler.startSampling', { samplingInterval: 4096, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
if (process.env.Q) await p.evaluate(([s, trim]) => { bu.scale = s; if (trim) { bu.pace.trim = trim; bu.world.lush = [1, 0.65, 0.4][trim]; } }, process.env.Q.split(',').map(Number));
const res = await p.evaluate(async () => {
  const g = bu.game, r = bu.r, gl = r.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!ext) return { err: 'no timer' };
  const N = 300, T = {}, open = [];
  const name = new Map(); const mark = (v, pre) => { for (const k of ['pAtmos', 'pComp', 'pAo', 'pHist', 'pDown', 'pUp', 'pFinal', 'pBack']) if (v[k]) name.set(v[k].scene, pre + k.slice(1)); if (v.steady) name.set(v.steady.pass.scene, pre + 'Gather'); };
  const real = r.render.bind(r); let frame = 0;
  r.render = (s, c) => {
    if (r.shadowMap.busy) return real(s, c);
    mark(bu.view, '');
    const t = r.getRenderTarget(), n = name.get(s) ?? (s === bu.world.scene ? (c === g.cam ? 'scene' : 'MIRROR scene') : s === bu.wx.scene ? 'effects' : 'small views');
    const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); const c0 = performance.now(); real(s, c); const cpu = performance.now() - c0; gl.endQuery(ext.TIME_ELAPSED_EXT); open.push([n, q, frame, cpu, r.shadowMap.needsUpdate]);
  };
  const cpuT = [], cast = () => { const a = new Set(); bu.world.scene.traverseVisible((o) => { if (o.castShadow && o.isMesh) a.add(o); }); return a; }; let was = cast();
  const label = (o) => { const a = []; for (let q = o; q; q = q.parent) a.push((q.name || q.type) + (q === g.crowd.group ? '=crowd' : q === g.traffic.group ? '=traffic' : q === g.trailer.group ? '=trailer' : q === g.hero.root ? '=truck' : q === g.cattle.group ? '=cattle' : q === bu.world.debris.group ? '=debris' : q === bu.world.forest.group ? '=trees' : '')); return a.reverse().slice(1).join('/') + ' ' + [o.material].flat()[0].type + (o.isInstancedMesh ? ' instanced' : '') + (o.isSkinnedMesh ? ' skinned' : '') + ' side ' + [o.material].flat()[0].side; };
  for (; frame < N; frame++) {
    g.update(1 / 60); bu.U.uTime.value += 1 / 60; const a = performance.now(); bu.draw(1 / 60); cpuT.push(performance.now() - a);
    for (const x of r.info.programs) if (!bu.seen.has(x.id)) { bu.seen.add(x.id); bu.late.push(`${frame} ${x.name}${x.name ? '' : x.type} ${x.cacheKey.slice(-60).replace(/\s+/g, ' ')}`); }
    { const c = cast(); if (bu.late.length !== (bu.lateN ?? 0)) { for (const o of c) if (!was.has(o)) bu.late.push('   new shadow: ' + label(o)); bu.lateN = bu.late.length; } was = c; }
    if (frame % 6 === 5) { await new Promise((d) => setTimeout(d, 0)); }
  }
  gl.flush(); await new Promise((d) => setTimeout(d, 600));
  for (const [n, q, f, cpu] of open) { if (f < 60) continue; if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) continue; (T[n] ??= []).push([gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6, cpu, f]); }
  const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
  const F = N - 60; const rows = Object.entries(T).map(([n, a]) => ({ n, per: a.length / F, gpu: med(a.map((x) => x[0])), cpu: med(a.map((x) => x[1])), all: a.reduce((s, x) => s + x[0], 0) / F })).sort((a, b) => b.all - a.all);
  return { rows, late: bu.late, size: [bu.view.w, bu.view.h], calls: r.info.render.calls };
});
const prof = (await cdp.send('HeapProfiler.stopSampling')).profile;
if (res.err) console.log(res.err);
else {
  console.log('view', res.size.join('x'));
  for (const q of res.rows) console.log(q.n.padEnd(14), `x${q.per.toFixed(2)}`, `gpu ${q.gpu.toFixed(2)}ms`, `cpu ${q.cpu.toFixed(2)}ms`, `gpu a frame ${q.all.toFixed(2)}ms`);
  console.log('sum', res.rows.reduce((s, q) => s + q.all, 0).toFixed(2)); console.log('late shaders\n  ' + res.late.join('\n  '));
}
const by = {}; const walk = (n) => { const c = n.callFrame, k = `${c.functionName || '(anon)'} ${c.url.split('/').slice(-2).join('/').split('?')[0]}:${c.lineNumber + 1}`; by[k] = (by[k] ?? 0) + n.selfSize; n.children.forEach(walk); }; walk(prof.head);
console.log('garbage KB a frame'); for (const [k, v] of Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 28)) console.log('  ', (v / 1024 / 300).toFixed(1), k);
await b.close();
