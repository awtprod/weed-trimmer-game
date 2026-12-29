// Trees knocked over beside and across the road: does each go over, come to rest, and lie on the surface? node tools/felled.mjs [url]
import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 960, height: 540 } }); const bad = [];
p.on('pageerror', (e) => bad.push('page error ' + e.message)); p.on('console', (m) => /error|warn/i.test(m.type()) && !/GL Driver|GPU stall|favicon|404/.test(m.text()) && console.log('  console:', m.text().slice(0, 500)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto((process.argv[2] || process.env.URL || 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 90000 });
const shots = [];
const rows = await p.evaluate(async () => {
  const g = bu.game, w = bu.world, T = bu.THREE; bu.menu.h.play(bu.missions[0]); await new Promise((d) => setTimeout(d, 300));
  bu.input.poll = () => {}; g.openT = 9; for (let i = 0; i < 30; i++) g.update(1 / 60);
  const road = g.road, out = []; window.F = [];
  // One of every kind that is not a bush, all along the road, some falling across it.
  for (let m = 0, k = 0; m < 11; m++) { if (m === 7 || m === 8) continue; for (const side of [1, -1]) { const s = g.s + (40 + k * 24) * g.mission.dir, a = w.road(road.id)?.samples ? w.land.roads.at(road, s) : null; const off = (road.half + 1.5) * side, x = a.x - a.tz * off, z = a.z + a.tx * off;
    const t = { x, y: w.land.ground(x, z), z, s: 0.9 + 0.05 * k % 0.4, rot: k, kind: 0, model: m, alive: true }; w.timber.fell(t, new T.Vector3(a.tx, 0, a.tz).multiplyScalar(18 * g.mission.dir), k % 2 ? 1 : -1); F.push({ x, z, side }); k++; } }
  const body = { x: 0, y: -999, z: 0, s: 0, c: 1, vx: 0, vz: 0 }, at = [];
  let low = 0; for (let i = 0; i < 60 * 14; i++) { w.timber.update(1 / 60, body); if (i % 6 === 0) for (const r of w.timber.report()) low = Math.min(low, r.low); if (i === 40 || i === 100) at.push(w.timber.report().map((r) => Math.round(r.lean)).join(' ')); }
  // The same trees taken by the wind: tipped out with their roots, or snapped part way up.
  const rows = w.timber.report(), wind = []; w.timber.clear();
  for (let m = 0; m < 11; m++) { if (m === 7 || m === 8) continue; const a = w.land.roads.at(road, g.s + (40 + m * 30) * g.mission.dir), t = { x: a.x, y: w.land.ground(a.x, a.z), z: a.z, s: 1, rot: m, kind: 0, model: m, alive: true }; w.timber.uproot(t); wind.push(t); }
  for (let i = 0; i < 60 * 14; i++) { w.timber.update(1 / 60, body); if (i % 6 === 0) for (const r of w.timber.report()) low = Math.min(low, r.low); }
  const blown = w.timber.report(), snags = wind.filter((t) => t.stub > 0).length; w.timber.clear();
  if (wind.some((t) => t.stub)) throw new Error('stems left after a restart');
  for (const f of F) { const a = { ...f, y: w.land.ground(f.x, f.z), s: 1.1, rot: 1, kind: 0, model: [0, 3, 9, 10][F.indexOf(f) % 4], alive: true }; w.timber.fell(a, new T.Vector3(road.half, 0, 9), f.side); if (F.indexOf(f) > 9) break; }
  for (let i = 0; i < 300; i++) w.timber.update(1 / 60, body);
  return { rows: rows.concat(blown), low, at, snags, plates: blown.filter((r) => r.plate).length };
});
console.log(`blown down: ${rows.snags} snapped, ${rows.plates} with their roots`);
console.log('lean at 0.7 s', rows.at[0], '\nlean at 1.7 s', rows.at[1]);
for (const r of rows.rows) { const ok = r.asleep && (r.lean > 60 || r.on) && r.low > -0.12 && (r.low < 1.2 + r.plate || r.on > 0); if (!ok) bad.push(`model ${r.model} lean ${r.lean.toFixed(0)} low ${r.low.toFixed(2)} asleep ${r.asleep} v ${r.v.toFixed(2)}`); console.log(`model ${r.model} ${r.height.toFixed(1)} m lean ${r.lean.toFixed(0)} foot ${r.foot.toFixed(2)} tip ${r.tip.toFixed(2)} lowest ${r.low.toFixed(2)} ${r.asleep ? 'at rest' : 'MOVING'} after ${r.age.toFixed(1)} s`); }
console.log('deepest any trunk went while falling', rows.low.toFixed(2));
const shot = async (f, i, up = 2.2, d = 13, a = 0.7) => { await p.evaluate(({ i, up, d, a }) => { const r = bu.world.timber.report()[i], c = bu.game.cam; document.getElementById('hud').hidden = true; bu.game.pipCam; c.position.set(r.x + Math.sin(a) * d, bu.world.land.ground(r.x + Math.sin(a) * d, r.z + Math.cos(a) * d) + up, r.z + Math.cos(a) * d); c.up.set(0, 1, 0); c.lookAt(r.x, bu.world.land.ground(r.x, r.z) + 0.8, r.z); c.fov = 55; for (let k = 0; k < 10; k++) bu.draw(1 / 60); }, { i, up, d, a }); await p.screenshot({ path: `tools/shots/${f}.png` }); shots.push(f); };
await shot('fell-0', 0); await shot('fell-1', 3, 1.4, 11, 2.2); await shot('fell-2', 6, 5, 16, 4); await shot('fell-3', 15, 2, 14, 5.2);
await b.close();
console.log(bad.length ? 'FAILED\n  ' + bad.join('\n  ') : 'ok: every tree lies on the surface'); process.exit(bad.length ? 1 : 0);
