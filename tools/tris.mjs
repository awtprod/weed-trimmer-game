// Lists what the triangles in a frame are spent on. Dev server must be up.
import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.addInitScript((q) => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })), process.argv[2] ?? 'high');
await p.goto('http://127.0.0.1:5199/?manual');
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
console.log(await p.evaluate(() => {
  const g = bu.game; bu.menu.h.play(bu.missions[5]);
  for (let i = 0; i < 240; i++) g.update(1 / 60);
  bu.draw(1 / 60);
  const rows = {};
  const orig = bu.r.renderBufferDirect.bind(bu.r);
  bu.r.renderBufferDirect = (cam, sc, geo, mat, obj, grp) => {
    const n = ((geo.index ?? geo.attributes.position).count / 3) * (obj.isInstancedMesh ? obj.count : geo.isInstancedBufferGeometry ? Math.min(geo.instanceCount, 1e6) : 1);
    let o = obj, path = []; while (o && path.length < 4) { path.push(o.name || o.type); o = o.parent; }
    const k = `${cam.isOrthographicCamera ? 'shadow' : cam === g.cam ? 'main' : 'mirror'} ${path.join('<')} ${mat.type.slice(0, 12)} ${Math.round((geo.index ?? geo.attributes.position).count / 3)}`;
    (rows[k] ??= [0, 0]); rows[k][0] += n; rows[k][1]++;
    return orig(cam, sc, geo, mat, obj, grp);
  };
  for (let i = 0; i < 4; i++) { g.update(1 / 60); bu.draw(1 / 60); }
  return Object.entries(rows).sort((a, b) => b[1][0] - a[1][0]).slice(0, 34).map(([k, v]) => `${(v[0] / 4e3).toFixed(0)}k x${v[1] / 4} ${k}`).join('\n');
}));
await b.close();
