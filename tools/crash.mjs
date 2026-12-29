// Drives into things on purpose. node tools/crash.mjs hits   -> speed, damage and a still for each crash
//                                node tools/crash.mjs soak <seed>  -> a careless minute-long rampage through town, checking nothing jams
import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 500)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual');
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
await p.evaluate(() => {
  const g = bu.game, i = bu.input; bu.world.scene.updateMatrixWorld(true);
  window.fresh = () => { bu.menu.h.play(bu.missions.find((m) => m.kind === 'free')); i.poll = () => {}; i.update = () => {}; i.back = i.brake = i.steer = 0; i.boost = i.hand = false; g.freeT = 1e9; if (!window.opening) g.openT = 9; };
  window.clear = () => { const e = new bu.THREE.Vector3(g.truck.p.x, g.truck.p.y + 1.25, g.truck.p.z); return bu.world.sight(e, g.cam.position, 0); };
  window.tick = () => { g.update(1 / 60); bu.world.debris.update(1 / 60); };
  // Lines the truck up a run-up away from a building, tail or nose first.
  window.ram = (kind, n, v, gap, nose, ang = 0) => {
    fresh();
    const s = bu.world.structures.filter((q) => q.kind === kind)[n], c = s.colliders[0] ?? { hz: 5, s: 0, c: 1 };
    // Out of the front door, which every kit builds on its +Z side.
    const fx = c.s, fz = c.c, d = (c.hz || c.hx) + gap + 3;
    const x = s.x + fx * d, z = s.z + fz * d, h = Math.atan2(fx, fz) + (nose ? Math.PI : 0) + ang;
    g.truck.reset(x, z, h); g.camYaw = h; g.camPos.copy(g.truck.p); g.camY = g.truck.p.y + 2.35; g.traffic.clear(); g.crowd.clear();
    for (let k = 0; k < 20; k++) tick();
    const f = nose ? 1 : -1; g.truck.v.set(Math.sin(g.truck.heading) * v * f, 0, Math.cos(g.truck.heading) * v * f);
    i[nose ? 'brake' : 'back'] = 1;
    return s;
  };
});
if (process.argv[2] === 'hits') {
  const cases = [['shop', 6, 6, 5, 0], ['shop', 6, 14, 6, 0], ['shop', 6, 27, 8, 0], ['house', 3, 20, 6, 0], ['barn', 1, 24, 8, 0], ['trailer', 0, 20, 6, 0], ['silo', 1, 20, 8, 0], ['shop', 9, 20, 6, 0, 0.6], ['gas', 0, 20, 14, 0], ['shed', 0, 16, 6, 1]];
  let n = 0;
  await p.exposeFunction('still', (k) => p.screenshot({ path: `tools/shots/crash-${n}${k}.png` }).then(() => 1));
  for (const [kind, i, v, gap, nose, ang] of cases) {
    const r = await p.evaluate(async ([kind, i, v, gap, nose, ang]) => {
      window.firstHit = undefined; window.bad = []; const s = ram(kind, i, v, gap, nose, ang); const g = bu.game, t = g.truck, live = s.alive, at = t.p.clone(); let pop = ''; const o = g.ui.pop; g.ui.pop = (m, ...a) => { pop += m + ';'; return o.call(g.ui, m, ...a); };
      let up = 0, lean = 1, hits = [], hp = 100, back = 0, seen = 1; const row = [];
      for (let k = 0; k < 210; k++) {
        tick(); { const q = clear(); if (q < 0.97) { const b = bu.world.blocker, e = g.cam.position; (window.bad ??= []).push(`${k}:${q.toFixed(2)} ${b.prim}${b.size.toArray().map((v) => v.toFixed(1))}@${(b.pos.y - s.y).toFixed(1)} cam ${Math.hypot(e.x - t.p.x, e.z - t.p.z).toFixed(1)}/${(e.y - t.p.y).toFixed(1)} k${g.camK.toFixed(2)}`); } seen = Math.min(seen, q); }
        if (t.health < hp - 0.5) { hits.push(`${(k / 60).toFixed(1)}s -${(hp - t.health).toFixed(0)}`); } hp = t.health;
        up = Math.max(up, t.p.y - bu.world.land.ground(t.p.x, t.p.z)); lean = Math.min(lean, t.upright);
        back = Math.max(back, t.long * (nose ? -1 : 1));
        if (k % 30 === 0) row.push((-t.long * 2.237 * (nose ? -1 : 1)).toFixed(0));
        const first = hits.length && window.firstHit === undefined ? (window.firstHit = k) : window.firstHit;
        if (first !== undefined && k === first + 14) { bu.scale = 1; bu.draw(1 / 60); bu.draw(1 / 60); await window.still('a'); }
        if (first !== undefined && k === first + 80) {
          const c = g.cam, q = c.position.clone(), r = c.quaternion.clone(); const a = Math.atan2(at.x - s.x, at.z - s.z) + 0.5; document.getElementById('hud').hidden = true;
          c.position.set(s.x + Math.sin(a) * (s.r + 13), s.y + 5, s.z + Math.cos(a) * (s.r + 13)); c.up.set(0, 1, 0); c.lookAt(s.x, s.y + 2.5, s.z); bu.draw(1 / 60); bu.draw(1 / 60); await window.still('b'); c.position.copy(q); c.quaternion.copy(r); document.getElementById('hud').hidden = false;
        }
      }
      g.ui.pop = o; bu.draw(1 / 60); bu.draw(1 / 60);
      return `${kind} at ${(v * 2.237).toFixed(0)} mph${ang ? ' angled' : ''}: speed ${row.join(' ')} | bounce ${(back * 2.237).toFixed(1)} mph | rise ${(up - 1.06).toFixed(2)} m tilt ${(Math.acos(Math.min(1, lean)) * 57.3).toFixed(0)} deg | hp ${hp.toFixed(0)} (${hits.join(', ')}) | parts ${live}>${s.alive} | camera clear ${seen.toFixed(2)} ${bad.length} [${bad.slice(0, 3).join(' | ')}] ${pop}`;
    }, [kind, i, v, gap, nose, ang]);
    n++;
    console.log(r);
  }
} else {
  const r = await p.evaluate((seed) => {
    window.opening = true; fresh(); const g = bu.game, i = bu.input, t = g.truck; let x = seed * 7919 + 1; const rnd = () => ((x = (x * 16807) % 2147483647) / 2147483647);
    const shops = bu.world.structures.filter((q) => ['shop', 'house', 'shed', 'trailer', 'barn', 'church', 'gas', 'silo'].includes(q.kind));
    let wins = 0, stuck = 0, worst = 0, blocked = 0, frames = 0, nan = 0, air = 0, hits = 0; const o = g.ui.pop; g.ui.pop = (m) => { if (/Winched/.test(m)) wins++; };
    const oh = t.onHit; t.onHit = (h) => { hits++; oh(h); };
    const why = []; let dir = 'back', st = 0, change = 0, aim = shops[Math.floor(rnd() * shops.length)];
    t.reset(0, 0, 0);
    for (let k = 0; k < 60 * 150; k++) {
      if (k % 900 === 0) { aim = shops[Math.floor(rnd() * shops.length)]; const a = rnd() * 6.28; t.reset(aim.x + Math.sin(a) * (aim.r + 14), aim.z + Math.cos(a) * (aim.r + 14), a); }
      t.health = 100; if (g.phase !== 'play') { fresh(); }
      if (--change < 0) { change = 30 + rnd() * 120; dir = rnd() < 0.75 ? 'back' : 'brake'; st = rnd() < 0.3 ? 0 : rnd() * 2 - 1; }
      i.back = i.brake = 0; i[dir] = 1; i.steer = st; i.boost = rnd() < 0.3;
      tick(); frames++;
      if (clear() < 0.97) { blocked++; if (blocked % 40 === 1) why.push([g.camK.toFixed(2), clear().toFixed(2), Math.hypot(g.cam.position.x - t.p.x, g.cam.position.z - t.p.z).toFixed(1), (g.cam.position.y - t.p.y).toFixed(1), aim.kind].join('/')); }
      stuck = t.speed < 0.6 ? stuck + 1 / 60 : 0; worst = Math.max(worst, stuck);
      if (!Number.isFinite(t.p.x + t.p.y + t.v.x + g.cam.position.x)) { nan++; break; }
      if (t.p.y - bu.world.land.ground(t.p.x, t.p.z) > 5) air++;
    }
    return { seed, minutes: +(frames / 3600).toFixed(1), hits, winched: wins, longestStuckSeconds: +worst.toFixed(1), cameraBlockedFrames: blocked, flyingFrames: air, nan, why: why.slice(0, 8), wrecked: bu.world.structures.filter((s) => s.touched && s.kind !== 'fence').length };
  }, Number(process.argv[3] ?? 1));
  console.log(JSON.stringify(r));
}
await b.close();
