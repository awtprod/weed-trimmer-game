// Contact sheets of the bystanders: every act at six moments, then the two in the truck from outside and inside. Dev server must be up.
// Usage: node tools/acts.mjs [acts|crew] [act…]
import { chromium } from 'playwright-core';
const what = process.argv[2] ?? 'acts';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1280, height: 360 } });
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('ReadPixels')) console.log(`[${m.type()}]`, m.text().slice(0, 500)); });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 700)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
await p.evaluate(() => {
  const g = bu.game; bu.menu.h.play(bu.missions[0]); for (let i = 0; i < 30; i++) g.update(1 / 60);
  document.getElementById('menu').style.opacity = 0; document.getElementById('hud').hidden = true;
  g.traffic.clear(); g.cattle.clear();
});
if (what === 'acts') {
  const acts = process.argv[3] ? process.argv.slice(3) : ['walk', 'run', 'sprint', 'nervous', 'look', 'wave', 'cheer', 'talk', 'call', 'photo', 'film', 'point', 'crouch', 'dive', 'stroll', 'stagger', 'listen', 'wait', 'text', 'sit', 'turnL', 'turnR', 'brace', 'cover'];
  console.log(await p.evaluate(() => Object.entries(bu.game.crowd.cast[0].moves.span).map(([k, s]) => `${k} ${s.n}f ${s.secs}s pace ${s.pace.toFixed(2)}`).join('\n')));
  for (const [n, act] of acts.entries()) {
    await p.evaluate(([act, n]) => {
      const g = bu.game, t = g.truck.p, h = g.truck.heading, L = bu.world.land; g.crowd.clear();
      const P = (a, s) => [t.x + Math.sin(h) * a + Math.cos(h) * s, t.z + Math.cos(h) * a - Math.sin(h) * s];
      for (let i = 0; i < 7; i++) {
        const [x, z] = P(11 + i * 1.35, 9); g.crowd.add(x, z, (n * 3 + (i % 2 ? 1 : 0) * 5 + 1) % 16); const f = g.crowd.folk.filter((q) => q.on)[i];
        f.act = act; f.h = h - (['walk', 'run', 'sprint', 'stroll', 'stagger', 'brace', 'cover'].includes(act) ? Math.PI : Math.PI / 2 - 0.4); const c = g.crowd.cast[f.who]; c.frame(act, (i / 7) * c.secs(act), f.f); f.roll = act === 'dive' ? i * 0.24 : act === 'cover' ? 1.55 : 0; if (act === 'cover') f.p.y += 0.12;
      }
      const [ex, ez] = P(15, 3.6), [ax, az] = P(15, 9); g.cam.position.set(ex, L.ground(ex, ez) + 1.5, ez); g.cam.up.set(0, 1, 0); g.cam.lookAt(ax, L.ground(ax, az) + 0.95, az); g.cam.fov = 28; g.trauma = 0; for (let i = 0; i < 3; i++) bu.draw(1 / 60);
    }, [act, n]);
    await p.screenshot({ path: `tools/shots/act-${String(n).padStart(2, '0')}.png` });
  }
} else {
  await p.setViewportSize({ width: 960, height: 600 });
  const v = [['side', [-2.6, 0.9, 1.4], [-0.3, 0.75, 0.1], 26], ['front', [0.5, 1.2, 4.4], [0, 0.8, 0.2], 22], ['driver', [2.5, 0.95, 1.3], [0.35, 0.8, 0.1], 24]];
  for (const [n, e, a, fov] of v) {
    await p.evaluate(([e, a, fov]) => { const g = bu.game, q = (k) => new bu.THREE.Vector3(...k).applyMatrix4(g.hero.root.matrixWorld); g.hero.root.updateMatrixWorld(true); g.cam.position.copy(q(e)); g.cam.up.set(0, 1, 0); g.cam.lookAt(q(a)); g.cam.fov = fov; g.trauma = 0; for (let i = 0; i < 3; i++) bu.draw(1 / 60); }, [e, a, fov]);
    await p.screenshot({ path: `tools/shots/crew-${n}.png` });
  }
  // As photo mode shows them, then the view from Weed's seat.
  await p.evaluate(() => { const g = bu.game; g.outside(true); g.hero.weed.gesture = 'point'; for (let i = 0; i < 40; i++) { g.hero.weed.open = 0.8; g.hero.weed.panic = 0.7; g.hero.weed.update(1 / 60, 3 + i / 60); g.hero.driver.update(1 / 60, 3 + i / 60); } const q = (k) => new bu.THREE.Vector3(...k).applyMatrix4(g.hero.root.matrixWorld); g.cam.position.copy(q([0.15, 1.05, 2.3])); g.cam.lookAt(q([0, 0.86, 0.1])); g.cam.fov = 34; for (let i = 0; i < 3; i++) bu.draw(1 / 60); });
  await p.screenshot({ path: 'tools/shots/crew-photo.png' });
  await p.evaluate(() => { const g = bu.game; g.outside(false); g.phase = 'play'; g.mode = 'cab'; g.cine = false; for (let i = 0; i < 20; i++) g.update(1 / 60); for (let i = 0; i < 3; i++) bu.draw(1 / 60); });
  await p.addStyleTag({ content: '#menu, #boot { display: none !important }' }); await p.waitForTimeout(300);
  await p.screenshot({ path: 'tools/shots/crew-cab.png' });
}
await b.close();
