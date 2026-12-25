// Is anything still being built once play has begun? A drawing program made in the middle of it stops the picture for 40 ms or more. Plays as a player would: straight for a while,
// then all over the place into whatever is there, with trees coming down round the truck, going through the cameras and looking about in each. node tools/stalls.mjs [mission,mission…] [seconds]
import { chromium } from 'playwright-core';
const list = (process.argv[2] || 'backup,trailer,night').split(','), secs = +(process.argv[3] || 40);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
let bad = 0;
await Promise.all(list.map(async (id) => {
  const c = await b.newContext({ viewport: { width: 640, height: 360 } }), p = await c.newPage(); p.on('pageerror', (e) => { bad++; console.log('ERROR:', e.message); });
  await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
  await p.goto(process.env.URL || 'http://127.0.0.1:5199/'); await p.waitForFunction(() => window.bu && document.getElementById('boot').classList.contains('gone'), null, { timeout: 90000 });
  const r = await p.evaluate(async ([id, secs]) => {
    const g = bu.game, r = bu.r, W = bu.world.timber, late = [], views = new Set(), V = bu.THREE.Vector3, wait = (ms) => new Promise((d) => setTimeout(d, ms)); bu.scale = 0.4; await wait(2500);
    await bu.menu.h.play(bu.missions.find((m) => m.id === id)); await wait(300);
    const P = r.info.programs, first = P.length, t0 = performance.now(), raw = r.renderBufferDirect; let t = 0, trees = 0, frames = 0;
    r.renderBufferDirect = (cam, scene, geo, mat, o, grp) => { const had = new Set(P); raw(cam, scene, geo, mat, o, grp); const n = P.find((q) => !had.has(q)); if (n) late.push(`${t.toFixed(0)} s: ${mat.type} for ${Object.keys(geo.attributes).join(' ')}`); };
    bu.input.poll = () => { t = (performance.now() - t0) / 1000; frames++; g.truck.health = 100; bu.input.back = 1; bu.input.steer = t < secs / 3 ? 0 : Math.sin(t * 0.9) * 0.8;
      const v = ['storm', 'cab', 'road'][Math.floor(t / 4) % 3]; if (t > 4 && g.mode !== v) { g.mode = v; views.add(v); } bu.input.look.x = t % 4 > 1 ? Math.sin((t % 4 - 1) * 2) * 2.6 : 0; bu.input.look.y = t % 4 > 1 ? Math.sin((t % 4 - 1) * 3) * 0.7 : 0; };
    while ((performance.now() - t0) / 1000 < secs && g.phase === 'play') {
      await wait(1500); const near = [], at = g.hero.root.position; W.around.tree(at.x, at.z, 90, (q) => { if (q.alive && !q.stub) near.push(q); });
      for (const q of near.slice(0, 2)) if (trees++ % 2) W.uproot(q); else W.fell(q, new V(9, 0, 4), 1);
    }
    return { first, late, t, trees, frames, phase: g.phase, views: views.size }; }, [id, secs]);
  if (r.late.length) bad++; console.log(`${r.late.length ? 'FAIL' : 'ok  '} ${id}: ${r.first} programs, ${r.late.length} built during ${r.t.toFixed(0)} s of play (${r.phase}, ${r.frames} frames), ${r.trees} trees brought down, ${r.views} cameras gone through${r.late.map((l) => '\n     ' + l).join('')}`); await c.close();
}));
console.log(bad ? 'FAILED: something is built during play' : 'all ok, nothing is built during play'); await b.close(); process.exit(bad ? 1 : 0);
