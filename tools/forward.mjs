// Can you drive forward, and is it still a bad way to win? node tools/forward.mjs [gear|cheat|wall|tow|finale]
import { chromium } from 'playwright-core';
const only = process.argv[2];
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'low' })));
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
await p.evaluate(() => {
  const g = bu.game, i = bu.input;
  window.go = (id, over = {}) => { bu.save.help = 'full'; bu.menu.h.play({ ...bu.missions.find((m) => m.id === id), ...over }); g.openT = 9; };
  window.run = (secs, c, each) => { i.poll = () => Object.assign(i, { back: 0, brake: 0, steer: 0, boost: false, hand: false, anchor: false, glance: false }, typeof c === 'function' ? c() : c); for (let k = 0; k < secs * 60 && !bu.menu.open; k++) { g.update(1 / 60); bu.world.debris.update(1 / 60); each?.(); } };
  window.mph = () => Math.round(g.truck.long * 2.237);
});
const parts = {
  gear: () => bu.missions.map((m) => { const g = bu.game; go(m.id, { traffic: 0, oncoming: 0, parked: 0 }); run(4, { back: 1 }); const a = mph(), v = []; for (let k = 0; k < 7; k++) { run(1, { brake: 1 }); v.push(mph()); } const d = g.hud.gear; run(3, { back: 1 }); return `${m.id.padEnd(9)} S 4 s: ${a} mph | W each second: ${v.join(' ')} gear ${d} | S 3 s: ${mph()} | ${g.phase} ${g.reason}`; }).join('\n'),
  cheat: () => ['backup', 'night', 'convoy', 'endless'].map((id) => { const g = bu.game, R = bu.world.land.roads; go(id, { traffic: 0, oncoming: 0, parked: 0 }); const t = g.truck, V = new bu.THREE.Vector3(); t.q.setFromAxisAngle(V.set(0, 1, 0), t.heading + Math.PI);
    run(150, () => { const m = g.mission, a = R.at(g.road, g.s + m.dir * (8 + t.speed)), f = t.forward(V), L = 2.3 * m.dir, dx = a.x - a.tz * L - t.p.x, dz = a.z + a.tx * L - t.p.z; return { brake: 1, steer: Math.max(-1, Math.min(1, -4 * Math.atan2(dx * f.z - dz * f.x, dx * f.x + dz * f.z))) }; }); return `turned round and driven forward, ${id}: ${g.phase} ${g.reason} at ${g.prog.toFixed(0)} m of ${g.mission.length}, ${g.t.toFixed(0)} s, score ${g.score.toFixed(0)}`; }).join('\n'),
  wall: () => { const g = bu.game, t = g.truck; go('backup', { traffic: 0, oncoming: 0, parked: 0, gap0: 900 }); const x0 = t.p.x, z0 = t.p.z, f = t.forward(new bu.THREE.Vector3()); bu.world.colliders; const real = t.step.bind(t), w = { x: x0 - f.x * 8, z: z0 - f.z * 8 };
    t.step = (dt, c) => { real(dt, c); const d = (t.p.x - w.x) * f.x + (t.p.z - w.z) * f.z; if (d < 0) { t.p.x -= f.x * d; t.p.z -= f.z * d; const v = t.v.dot(f); if (v < 0) t.v.addScaledVector(f, -v); } };
    run(4, { back: 1 }, () => { if (g.pinT > 0.6) window.hint ??= g.hud.hint; }); g.pinT = 0; run(2, { brake: 1 }); const d = Math.hypot(t.p.x - w.x, t.p.z - w.z); t.step = real; return `held against a wall: "${window.hint}" then W for 2 s: ${d.toFixed(1)} m clear, ${mph()} mph`; },
  tow: () => { const g = bu.game, out = []; for (const st of [0, 0.5, -0.5]) { go('trailer', { gap0: 700 }); run(5, { back: 1 }); run(2.5, { back: 0.5, steer: 1 }); const a = g.trailer.angle; let m = 0; run(6, { brake: 1, steer: st }, () => (m = Math.max(m, Math.abs(g.trailer.angle)))); const e = g.trailer.angle, v = mph(); run(5, { back: 1 }); out.push(`trailer, wheel ${st}: angle ${a.toFixed(2)} -> ${e.toFixed(2)} (most ${m.toFixed(2)}) at ${v} mph, then backing ${mph()} mph angle ${g.trailer.angle.toFixed(2)} radar ${g.trailer.health}%`); } return out.join('\n'); },
  finale: () => { const g = bu.game; go('finale'); run(3, { back: 1 }); g.stage = 1; run(4, { brake: 1, anchor: true }); const v = g.truck.speed, a = g.truck.anchored; return `finale, W and F held together: ${v.toFixed(1)} m/s, spikes ${a.toFixed(2)}`; },
};
for (const [k, f] of Object.entries(parts)) if (!only || only === k) console.log(await p.evaluate(f));
await b.close();
