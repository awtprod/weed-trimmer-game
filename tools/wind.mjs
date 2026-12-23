// Measures the game's own wind and what it does to parked cars, to hold against the papers in docs/physics.md. No pictures. About a minute.
// node tools/wind.mjs [passes=60]
import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 320, height: 200 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'low' })));
await p.goto('http://127.0.0.1:5199/?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
const out = await p.evaluate(async (passes) => {
  const { windAt } = await import('/src/world/debris.ts'), g = bu.game, U = bu.U, V = bu.THREE.Vector3, L = [], w = new V(), dt = 1 / 60;
  bu.menu.h.play(bu.missions.find((m) => m.id === 'shot')); g.wx.boltEvery = 0; g.phase = 'paused';
  const T = g.tornado, far = { x: 9999, z: 9999, v: 0 }, amb = U.uWind.value.clone();
  const set = (s, x, z) => { T.place(x, z, s, 1); T.live(null); T.want = 1; for (let i = 0; i < 240; i++) T.update(dt, far); };
  const spd = (dx, y, dz) => { const c = U.uTPos.value; windAt(c.x + dx, c.y + y, c.z + dz, w); return Math.hypot(w.x - amb.x, w.z - amb.y); };
  // Rings of air, averaged, so vortices and travel cancel out.
  const ring = (r, y) => { let t = 0, o = 0, u = 0; const c = U.uTPos.value; for (let i = 0; i < 72; i++) { const a = i * Math.PI / 36, x = Math.cos(a), z = Math.sin(a); windAt(c.x + x * r, c.y + y, c.z + z * r, w); w.x -= amb.x; w.z -= amb.y; t += w.x * z - w.z * x; o += w.x * x + w.z * z; u += w.y; } return [t / 72, o / 72, u / 72]; };
  for (const s of ['rope', 'cone', 'multi', 'wedge']) {
    set(s, 0, 0); const rc = U.uTR.value.x * 1.4 + 12, m = (y) => { let b = 0; for (let r = 4; r < rc * 2; r += rc / 40) b = Math.max(b, ring(r, y)[0]); return b; };
    U.uTTop.value.set(0, 0); const v5 = m(5);
    L.push(`${s.padEnd(6)} strongest at ${rc.toFixed(0)} m, ${v5.toFixed(0)} m/s 5 m up; 10 m ${(m(10) / v5).toFixed(2)}, 40 m ${(m(40) / v5).toFixed(2)}, 1 m ${(m(1) / v5).toFixed(2)} of that; in/out just outside at 3 m ${ring(rc * 1.2, 3)[1].toFixed(1)}, 30 m ${ring(rc * 1.2, 30)[1].toFixed(1)}; middle up/down at 100 m ${ring(rc * 0.25, 100)[2].toFixed(1)}, ring ${ring(rc, 100)[2].toFixed(1)}`);
  }
  // Suction vortices: how many, how fast, how much stronger, how sudden.
  { set('multi', 0, 0); let n = 0, N = 0, mx = 0, jump = 0, mean = 0, trav = 0, tn = 0; const prev = [], hist = []; const rc = U.uTR.value.x * 1.4 + 12;
    for (let k = 0; k < 60 * 90; k++) { T.update(dt, far); U.uTTop.value.set(0, 0); const live = U.uSub.value.filter((q) => q.w > 0.3); n += live.length; N++; U.uSub.value.forEach((q, i) => { const o = prev[i]; if (o && q.w > 0.3 && o.w > 0.3) { const d = Math.hypot(q.x - o.x, q.y - o.y) / dt; if (d < 200) { trav += d; tn++; } } prev[i] = q.clone(); });
      const v = spd(rc * 0.95, 5, 0); mean += v; mx = Math.max(mx, v); hist.push([w.x, w.z]); const h = hist[hist.length - 60]; if (h) jump = Math.max(jump, Math.hypot(w.x - h[0], w.z - h[1])); }
    L.push(`multi  ${(n / N).toFixed(1)} vortices at a time, travelling ${(trav / tn).toFixed(0)} m/s (${(trav / tn / T.peak).toFixed(2)} of the peak); standing in their path: mean ${(mean / N).toFixed(0)}, top ${mx.toFixed(0)} m/s (${(mx / (mean / N)).toFixed(2)}x), biggest change inside a second ${jump.toFixed(0)} m/s`); }
  // Storms driven over parked cars.
  const bins = {}, EF = [[29, 'EF0'], [38, 'EF1'], [50, 'EF2'], [61, 'EF3'], [74, 'EF4'], [89, 'EF5'], [999, '']], road = bu.world.land.roads.get('loop'), P = g.traffic;
  for (let k = 0; k < passes; k++) {
    for (const c of P.cars) P.drop(c);
    const s0 = 900 + k * 37, a = bu.world.land.roads.at(road, s0), cars = []; for (let i = 0; i < 9; i++) { const c = P.place(road, s0 + (i - 4) * 13, 1, 'parked', 0, ['sedan', 'suv', 'pickup']); if (c) cars.push({ c, x: c.p.x, z: c.p.z, top: 0, roll: false }); }
    const nx = -a.tz, nz = a.tx, s = ['rope', 'needle', 'cone', 'landspout', 'stovepipe', 'bowl', 'multi', 'wedge'][k % 8], off = (k % 5 - 2) * 25, tr = { p: new V(a.x - nx * 560, 0, a.z - nz * 560), v: new V(), heading: 0, long: 0, vsCircle: () => null };
    T.place(a.x + nx * 420 + a.tx * off, a.z + nz * 420 + a.tz * off, s, 1); T.aim = { x: a.x - nx * 600, z: a.z - nz * 600, v: 24 }; T.live(null);
    for (let i = 0; i < 60 * 34; i++) { T.update(dt, far); P.update(dt, tr); for (const q of cars) { windAt(q.c.p.x, q.c.p.y + 1, q.c.p.z, w); if (q.c.state !== 'loose' || q.c.skid) q.top = Math.max(q.top, Math.hypot(w.x, w.z) * 1.09); if (q.c.state === 'loose' && !q.c.skid) q.roll = true; } }
    for (const q of cars) { const i = EF.findIndex((e) => q.top < e[0]) - 1; if (i < 0) continue; const e = (bins[EF[i][1]] ??= { n: 0, still: 0, slid: 0, roll: 0, far: 0 }); const d = Math.hypot(q.c.p.x - q.x, q.c.p.z - q.z); e.n++; if (q.roll) e.roll++; else if (d > 0.3) { e.slid++; e.far += d; } else e.still++; }
  }
  const real = { EF0: '90/10/0', EF1: '72/24/4', EF2: '56/39/5', EF3: '33/52/16', EF4: '40/46/14', EF5: '0/69/31' };
  for (const [k, e] of Object.entries(bins).sort()) L.push(`${k}  ${String(e.n).padStart(3)} cars: ${[e.still, e.slid, e.roll].map((v) => Math.round(v / e.n * 100)).join('/')} still/shifted/rolled, survey ${real[k]}; the shifted ones went ${(e.far / Math.max(1, e.slid)).toFixed(1)} m`);
  return L;
}, Number(process.argv[2] ?? 60));
console.log(out.join('\n')); await b.close();
