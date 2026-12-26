// Nothing in the sky may jump: plays whole runs without drawing and finds the largest change from one frame to the next of the storm's place and size, the light, and the rain.
// node tools/jumps.mjs [free|endless|gone …]   Every line says what changed most, by how much, and when. One worse than the limit fails.   URL=…
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const runs = process.argv.length > 2 ? process.argv.slice(2) : ['free', 'endless', 'gone'];
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 320, height: 180 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => { localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'low' })); let s = 7; Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647; window.reseed = (n) => (s = n); });
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 90000 });
await p.addScriptTag({ content: readFileSync(new URL('./driver.js', import.meta.url), 'utf8') });
let bad = 0;
for (const run of runs) {
  const r = await p.evaluate((run) => {
    const g = bu.game, U = bu.U, L = bu.light, V = bu.THREE.Vector3, id = run === 'gone' ? 'backup' : run; reseed(4242); g.want = {}; g.vary = true; bu.menu.h.play(bu.missions.find((m) => m.id === id)); g.mode = 'storm'; drive('good');
    // What may change by how much in a sixtieth of a second.
    const MOST = { place: 2.4, size: 0.012, tower: 0.012, light: 0.012, sun: 0.03, haze: 0.03, rain: 0.03, core: 0.02, wall: 0.02 };
    const sunAt = new V(), look = () => {
      const c = U.uCell.value, h = U.uHorizon.value, z = U.uZenith.value, d = U.uCloudDark.value, l = U.uCloudLight.value; sunAt.copy(L.from);
      return { place: [U.uTPos.value.x + U.uTTop.value.x, U.uTPos.value.z + U.uTTop.value.y], size: [Math.log(c.x), Math.log(c.y), Math.log(c.z)], tower: [U.uForm.value.x, U.uForm.value.y, U.uForm.value.w, U.uBands.value.x, U.uBands.value.y, U.uBands.value.z, U.uBands.value.w],
        light: [h.r, h.g, h.b, z.r, z.g, z.b, d.r, l.r, l.g, l.b, L.hemi.intensity - U.uFlash.value * 0.77], sun: [sunAt.x * L.sun.intensity, sunAt.y * L.sun.intensity, sunAt.z * L.sun.intensity], haze: [Math.log(U.uFog.value)], core: [U.uRain.value, Math.log(U.uStormR.value)], rain: [bu.wx.rainAmount], wall: [U.uLife?.value.x ?? 0] };
    };
    const top = Object.fromEntries(Object.keys(MOST).map((k) => [k, { by: 0, t: 0 }])); let was = null, seen = 0, stages = 0, downs = 0, on = false;
    for (let k = 0; k < (run === 'free' ? 330 : run === 'endless' ? 190 : 60) * 60 && !bu.menu.open; k++) {
      if (run === 'gone' && (k === 900 || k === 2300)) { g.surprises.list.unshift('gone'); g.surprises.wait = 0; }
      if (run === 'free' && g.freeT > 30) g.freeT = 30; // the wait for the next one is not what is looked at
      g.truck.health = 100; g.update(1 / 60); bu.world.storm(1 / 60); bu.world.debris.update(1 / 60);
      const now = look(); if (was && k > 6) for (const q in now) { const by = Math.hypot(...now[q].map((v, i) => v - was[q][i])); if (by > top[q].by) top[q] = { by, t: +g.t.toFixed(1) }; }
      was = now; seen++; if (g.tornado.want > 0.5 !== on) { on = !on; if (on) downs++; } stages = Math.max(stages, g.endless ?? 0);
    }
    return { seen, stages, downs, out: Object.entries(top).map(([q, v]) => ({ q, ...v, most: MOST[q], bad: v.by > MOST[q] })) };
  }, run);
  for (const o of r.out) if (o.bad) bad++;
  console.log(`${run}: ${(r.seen / 60).toFixed(0)} s, ${r.downs} touchdowns, stage ${r.stages + 1} | ${r.out.map((o) => `${o.bad ? 'FAIL ' : ''}${o.q} ${o.by.toFixed(3)}${o.bad ? ` (most ${o.most}) at ${o.t} s` : ''}`).join(', ')}`);
}
console.log(bad ? `${bad} jumps in the sky` : 'ok: nothing in the sky jumps');
await b.close();
