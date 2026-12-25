// The view belongs to the player: does anything else move it? Drives real missions in every camera with nobody at the mouse, and reads off which way the view looks,
// how it is tilted, how far off it stands and how wide it is, in every picture. node tools/hold.mjs [mission/camera/driver …]   e.g. backup/storm convoy/road/sloppy, or
// `look` for what the player does with it.
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const want = process.argv.slice(2), all = ['backup/road', 'backup/cab', 'convoy/storm/sloppy', 'trailer/storm'], runs = want.length ? want.filter((q) => q !== 'look') : all, SECS = +(process.env.SECS || 24);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } }), errs = []; p.on('pageerror', (e) => errs.push(e.message)); let bad = 0; const ok = (n, v, d = '') => { console.log(v ? 'ok  ' : 'FAIL', n, d); if (!v) bad++; };
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'low' })));
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
await p.evaluate(readFileSync('tools/driver.js', 'utf8'));
/** Drives for a while and hands back the least and the most of everything about the view: turn, tilt and roll against the truck or the world in degrees, metres, and the share of the time a building held it in. For two seconds after a crash the truck slides any way it likes and the view does not follow: that is not counted as being off its way, and how fast the view comes round then is told apart, as `spun`. */
const go = (o) => p.evaluate(({ id, mode, secs, look, follow, fresh, kick, bot }) => {
  const g = bu.game, V = bu.THREE.Vector3, d = new V(), u = new V(), f = new V(), D = 180 / Math.PI, wr = (a) => Math.atan2(Math.sin(a), Math.cos(a)); bu.save.follow = follow;
  if (fresh) { g.vary = false; bu.menu.h.play(bu.missions.find((m) => m.id === id)); g.mode = mode; g.behind(g.truck.heading); drive(bot || 'good'); }
  if (look) [bu.input.look.x, bu.input.look.y] = look;
  const r = {}, inv = new bu.THREE.Quaternion(), note = (k, v) => { const q = (r[k] ??= [1e9, -1e9]); q[0] = Math.min(q[0], v); q[1] = Math.max(q[1], v); }; const path = [], was = new V(); let n = 0, held = 0, turns = 0, side = 0, last = 0, rate = 0, spun = 0, jolt = 0;
  for (let i = 0; i < secs * 60 && g.phase === 'play'; i++) {
    if (kick && i === 240) { const s = g.truck.forward(f).clone(); g.truck.v.set(s.z * 11, 1, -s.x * 11).addScaledVector(s, -5); g.truck.w.y = 4; } g.truck.health = 100; g.update(1 / 60); bu.U.uTime.value += 1 / 60; if (g.phase !== 'play') break; n++; const c = g.cam, t = g.truck; jolt = n > 1 && t.v.distanceTo(was) > 2.5 ? 120 : jolt - 1; was.copy(t.v); c.updateMatrixWorld(); c.getWorldDirection(d); t.forward(f);
    if (mode === 'cab') { inv.copy(g.hero.root.quaternion).invert(); d.applyQuaternion(inv); u.set(1, 0, 0).applyQuaternion(c.quaternion).applyQuaternion(inv); note('turn', Math.atan2(d.x, d.z) * D); note('tilt', Math.asin(d.y) * D); note('roll', Math.asin(u.y) * D); const q = c.position.clone().sub(g.hero.root.position).applyQuaternion(inv); note('stand', q.x); note('high', q.y); note('off', q.z); note('fov', c.fov); continue; }
    const turn = wr(Math.atan2(d.x, d.z) - Math.atan2(f.x, f.z) + bu.input.look.x + (mode === 'road' ? Math.PI : 0)) * D; note('turn', turn); if (n > 1) { const v = Math.abs(wr(Math.atan2(d.x, d.z) - last)) * D * 60; if (jolt < 0) rate = Math.max(rate, v); else spun = Math.max(spun, v); } if (t.speed > 5 && jolt < 0) path.push(Math.abs(wr(Math.atan2(d.x, d.z) + bu.input.look.x + (mode === 'road' ? Math.PI : 0) - Math.atan2(t.long < 0 ? -t.v.x : t.v.x, t.long < 0 ? -t.v.z : t.v.z))) * D); last = Math.atan2(d.x, d.z); if (Math.abs(turn) > 2 && Math.sign(turn) !== side) { side = Math.sign(turn); turns++; }
    note('way', wr(Math.atan2(d.x, d.z) + bu.input.look.x + (mode === 'road' ? Math.PI : 0) - (r.way0 ??= Math.atan2(d.x, d.z) + bu.input.look.x + (mode === 'road' ? Math.PI : 0))) * D);
    if (g.camK < 0.98) { held++; continue; } note('tilt', Math.asin(d.y) * D); note('roll', Math.asin(u.set(1, 0, 0).applyQuaternion(c.quaternion).y) * D); note('off', Math.hypot(c.position.x - t.p.x, c.position.z - t.p.z)); note('fov', c.fov);
  }
  return { r, n, held: held / Math.max(1, n), turns: (turns / n) * 3600, look: [bu.input.look.x, bu.input.look.y], phase: g.phase, rate, spun, off: path.sort((a, b) => a - b)[Math.floor(path.length * 0.97)] ?? 0, end: wr(g.camYaw - g.truck.heading) * D };
}, { secs: SECS, follow: true, fresh: true, ...o });
const span = (r, k) => (r[k] ? r[k][1] - r[k][0] : 0), say = (r, ks) => ks.map((k) => (r[k] ? `${k} ${r[k][0].toFixed(2)}..${r[k][1].toFixed(2)}` : '')).join(', ');
for (const run of runs) {
  const [id, mode, bot] = run.split('/'), { r, n, held, turns, phase, rate, spun, off } = await go({ id, mode, bot }), s = (n / 60).toFixed(0);
  if (mode === 'cab') ok(`${run}: fixed to the seat for ${s} s`, n > 300 && ['turn', 'tilt', 'roll'].every((k) => span(r, k) < 0.05) && ['stand', 'high', 'off'].every((k) => span(r, k) < 0.002) && !span(r, 'fov'), say(r, ['turn', 'tilt', 'roll']));
  else {
    ok(`${run}: no tilting, rolling, zooming or coming closer in ${s} s`, n > 300 && span(r, 'tilt') < 0.05 && span(r, 'roll') < 0.05 && span(r, 'off') < 0.05 && !span(r, 'fov'), `${say(r, ['tilt', 'roll', 'off', 'fov'])}${held ? `, held in by a wall ${(held * 100).toFixed(1)}% of the time` : ''} (${phase})`);
    ok(`${run}: goes round bends with the truck and does not swing about`, off < 12 && rate < 40 && spun < 60 && held < 0.05, `within ${off.toFixed(1)} degrees of the way it goes, turning ${rate.toFixed(0)} degrees a second at most${spun ? ` and ${spun.toFixed(0)} when a crash spins it` : ''}, ${turns.toFixed(1)} changes of side a minute`);
  }
}
if (!want.length || want.includes('look')) {
  for (const mode of ['storm', 'road', 'cab']) {
    const { r, look } = await go({ id: 'backup', mode, look: [0.8, -0.2], secs: 8 });
    ok(`${mode}: turned, it stays where it was left while driving`, Math.abs(look[0] - 0.8) + Math.abs(look[1] + 0.2) < 1e-6, `${say(r, ['tilt'])}`);
  }
  await p.evaluate(() => bu.input.onAction('centre')); const { look } = await go({ id: 'backup', mode: 'cab', secs: 1.2, fresh: false }); ok('V looks straight ahead again', !look[0] && !look[1], String(look));
  { const { rate: calm, spun, end, r } = await go({ id: 'backup', mode: 'storm', secs: 9, kick: true }), rate = Math.max(calm, spun); ok('knocked sideways and spun round, the truck does the spinning and not the view', rate < 60 && Math.abs(end) < 15, `turning ${rate.toFixed(0)} degrees a second at most, ${say(r, ['turn'])}, ${end.toFixed(0)} at the end`); }
  const { r } = await go({ id: 'backup', mode: 'storm', follow: false, secs: 12 }); ok('"Camera turns with the truck" off: it looks the same way all the time', span(r, 'way') < 0.05, `${say(r, ['way', 'turn'])}`);
}
ok('no errors', !errs.length, errs.join('; ').slice(0, 300)); await b.close(); process.exitCode = bad ? 1 : 0;
