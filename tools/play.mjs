// Plays missions with a scripted driver, faster than real time, and screenshots along the way. Dev server must be up.
// Usage: node tools/play.mjs <mission-id> [--shots 5,20,40] [--secs 180] [--mode storm] [--bot good|sloppy|idle] [--q high]
import { chromium } from 'playwright-core';
const [id, ...rest] = process.argv.slice(2);
const arg = (k, d) => (rest.includes(`--${k}`) ? rest[rest.indexOf(`--${k}`) + 1] : d);
const shots = arg('shots', '').split(',').filter(Boolean).map(Number);
const secs = Number(arg('secs', 200));
const [width, height] = (process.env.SIZE ?? '1280x720').split('x').map(Number);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width, height } });
let n = 0;
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('ReadPixels') && n++ < 6) console.log(`[${m.type()}]`, (m.text().match(/ERROR:.*/g)?.join(' | ') ?? m.text()).slice(0, 700)); });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 900)));
await p.addInitScript((q) => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })), arg('q', 'high'));
const t0 = Date.now();
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu, null, { timeout: 45000 });
console.log('boot', Date.now() - t0, 'ms');
if (id === 'title') {
  await p.evaluate(() => { for (let i = 0; i < 40; i++) bu.game.update(1 / 60); for (let i = 0; i < 6; i++) bu.tick(performance.now()); });
  await p.waitForTimeout(1200);
  await p.screenshot({ path: 'tools/shots/title.png' });
  await b.close();
  process.exit(0);
}
await p.evaluate(({ id, bot, mode, tk }) => {
  const g = bu.game;
  const i = bu.input;
  const R = bu.world.land.roads;
  window.log = [];
  g.ui.pop = ((o) => (t, c) => { log.push(`${g.t?.toFixed?.(0)}s ${t}`); o.call(g.ui, t, c); })(g.ui.pop);
  bu.menu.h.play(bu.missions.find((m) => m.id === id));
  g.mode = mode;
  g.hit = ((o) => (...a) => { if (a[0] > 3) log.push(`${g.t.toFixed(0)}s HIT ${a[6]} ${a[0].toFixed(0)}`); return o.apply(g, a); })(g.hit);
  g.trailer.onHit = ((o) => (v) => { log.push(`${g.t.toFixed(0)}s TRAILER ${v.toFixed(0)} jack ${g.trailer.jack.toFixed(1)} off ${window.offn?.toFixed(1)}`); o(v); })(g.trailer.onHit);
  i.poll = () => {
    Object.assign(i, { back: 1, brake: 0, steer: 0, boost: false, hand: false, anchor: false, glance: false });
    if (bot === 'idle') { i.back = 0; return; }
    const tr = g.truck;
    const f = tr.forward(new bu.THREE.Vector3());
    const m = g.mission;
    const look = 9 + tr.speed * 0.75;
    const s = g.s + m.dir * look;
    const a = R.at(g.road, s);
    let lat = 0;
    const gap = g.tornado.gapTo(tr.p.x, tr.p.z);
    // Pick the clearer lane.
    const lanes = [-g.road.half / 2, g.road.half / 2, 0].map((l) => {
      let c = Math.abs(l - (window.lane ?? 2.4)) * 0.3;
      for (const q of g.traffic.cars) {
        if (!q.on) continue;
        const along = ((q.p.x - tr.p.x) * -f.x + (q.p.z - tr.p.z) * -f.z);
        const r = R.at(g.road, g.s + m.dir * along);
        const ql = -(q.p.x - r.x) * r.tz + (q.p.z - r.z) * r.tx;
        if (along > -3 && along < 85 && Math.abs(ql - l) < 2.7) c += 90 - along;
      }
      for (const d of g.drops) c -= 0;
      return [c, l];
    }).sort((x, y) => x[0] - y[0]);
    lat = window.lane = lanes[0][1];
    let tx = a.x - a.tz * lat, tz = a.z + a.tx * lat;
    if (m.kind === 'cows' && g.drops[0]) {
      const d = g.drops[0];
      tx = d.x; tz = d.z;
      const dd = Math.hypot(tx - tr.p.x, tz - tr.p.z);
      const left = d.T - d.t - 0.5;
      const want = dd / Math.max(0.25, left);
      i.back = tr.speed < want ? 1 : 0; i.brake = tr.speed > want + 1.5 ? 1 : 0;
      if ((tx - tr.p.x) * -f.x + (tz - tr.p.z) * -f.z < 2) { tx = a.x; tz = a.z; }
    }
    const dx = tx - tr.p.x, dz = tz - tr.p.z;
    const lx = dx * f.z - dz * f.x, d2 = dx * dx + dz * dz;
    let st = (2 * lx * 3.4) / d2 / (0.62 / (1 + tr.speed * 0.066));
    if (m.kind === 'trailer') { st = 0; const ta = g.trailer; const hd = ta.group.rotation.y; const b2 = R.at(g.road, g.s + 24); const e = Math.atan2(ta.pos.x - b2.x, ta.pos.z - b2.z); const want = Math.max(-0.4, Math.min(0.4, -Math.atan2(Math.sin(e - hd), Math.cos(e - hd)) * 1.3 - ta.angle * 0.5)); st = -want / 0.36; st = Math.abs(st) < 0.12 ? 0 : bot === 'sloppy' ? Math.sign(st) : st; }
    i.steer = Math.max(-1, Math.min(1, -st));
    if (bot === 'sloppy') { i.steer = Math.abs(i.steer) > 0.22 ? Math.sign(i.steer) : 0; i.back = Math.sin(g.t * 0.7) > -0.8 ? 1 : 0; }
    i.boost = gap < 60 && g.scream > 0.3;
    if (m.kind === 'probes') {
      if (gap < 150) window.want = 1;
      if (g.probes.every((q) => q.done || Math.hypot(q.x - tr.p.x, q.z - tr.p.z) > 60) || 0 && g.probes.length - g.probes.filter((q) => q.done).length < 2) g.action('use');
    }
    if (m.kind === 'finale' && g.stage >= 1) { i.back = 0; i.steer = 0; i.brake = tr.speed > 1 ? 1 : 0; i.anchor = true; if (g.stage === 2) { i.steer = Math.max(-1, Math.min(1, -(g.strain * 3 + g.strainV * 1.6))); if (g.insideT > 14) g.action('use'); } }
  };
}, { id, bot: arg('bot', 'good'), mode: arg("mode", "storm"), tk: Number(arg("tk", 3)) });
await p.evaluate((e) => (window.every = e), Number(arg("every", 600)));
let t = 0;
const marks = [...shots, secs].sort((x, y) => x - y);
let shot = 0;
for (const mark of marks) {
  const r = await p.evaluate(({ to, from }) => {
    const g = bu.game;
    const T = performance.now();
    const rows = [];
    let k = 0;
    for (let t = from; t < to && !bu.menu.open; t += 1 / 60) {
      g.update(1 / 60);
      bu.world.storm?.(1 / 60);
      bu.world.debris.update(1 / 60);
      { const n = bu.world.land.roads.nearest(g.truck.p.x, g.truck.p.z, 60); window.offn = n?.dist; window.latmax = Math.max(window.latmax ?? 0, n ? n.dist : 99); }
      if (k++ % (window.every ?? 600) === 0) rows.push(`t${g.t.toFixed(0)} ${g.phase} prog ${g.prog.toFixed(0)} gap ${g.tornado.gapTo(g.truck.p.x, g.truck.p.z).toFixed(0)} v ${g.truck.long.toFixed(1)} hp ${g.truck.health.toFixed(0)} score ${g.score.toFixed(0)} view ${g.viewers.toFixed(0)} cars ${g.traffic.active} lane ${(window.lane ?? 0).toFixed(1)} off ${latmax.toFixed(1)} now ${window.offn?.toFixed(1)} a ${g.trailer.angle.toFixed(2)} st ${bu.input.steer.toFixed(2)}`);
    }
    return { rows, ms: performance.now() - T, over: bu.menu.open };
  }, { from: t, to: mark });
  t = mark;
  if (rest.includes('--v')) for (const l of r.rows) console.log(l);
  if (shots.includes(mark) || r.over) {
    const ms = await p.evaluate(() => { const x = performance.now(); const px = new Uint8Array(4); for (let i = 0; i < 4; i++) { if (!bu.menu.open) bu.game.update(1 / 60); bu.draw(1 / 60); bu.r.getContext().readPixels(0, 0, 1, 1, 6408, 5121, px); } return (performance.now() - x) / 4; });
    await p.waitForTimeout(150);
    await p.screenshot({ path: `tools/shots/${id}-${arg('tag', '')}${shot++}.png` });
    console.log(`shot ${mark}s frame ${ms.toFixed(0)}ms`);
  }
  if (r.over) { console.log('END', await p.evaluate(() => document.querySelector('#menu').innerText.replace(/\n+/g, ' | '))); break; }
}
console.log((await p.evaluate(() => log)).join('; ').slice(0, 1500));
await b.close();
