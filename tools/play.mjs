// Plays missions with a scripted driver, faster than real time, and screenshots along the way. Dev server must be up.
// Usage: node tools/play.mjs <mission-id> [--shots 5,20,40] [--secs 180] [--mode storm] [--bot good|sloppy|idle] [--q high] [--vary '{"route":1,"mood":"dust","events":["semi"],"seed":3}'] deals a varied run; '{}' leaves it all to chance
import { chromium } from 'playwright-core';
const [id, ...rest] = process.argv.slice(2);
const arg = (k, d) => (rest.includes(`--${k}`) ? rest[rest.indexOf(`--${k}`) + 1] : d);
const shots = arg('shots', '').split(',').filter(Boolean).map(Number);
const secs = Number(arg('secs', 200));
const [width, height] = (process.env.SIZE ?? '1280x720').split('x').map(Number);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width, height } });
let n = 0;
p.on('console', (m) => { if (m.text().startsWith('DEAL')) console.log(m.text()); if (['error', 'warning'].includes(m.type()) && !m.text().includes('ReadPixels') && n++ < 6) console.log(`[${m.type()}]`, (m.text().match(/ERROR:.*/g)?.join(' | ') ?? m.text()).slice(0, 700)); });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 900)));
await p.addInitScript((q) => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })), arg('q', 'high'));
const t0 = Date.now();
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu, null, { timeout: 45000 });
console.log('boot', Date.now() - t0, 'ms');
await p.addScriptTag({ path: new URL('./driver.js', import.meta.url).pathname });
if (id === 'title') {
  await p.evaluate(() => { for (let i = 0; i < 40; i++) bu.game.update(1 / 60); for (let i = 0; i < 6; i++) bu.tick(performance.now()); });
  await p.waitForTimeout(1200);
  await p.screenshot({ path: 'tools/shots/title.png' });
  await b.close();
  process.exit(0);
}
await p.evaluate(({ id, bot, mode, tk, vary }) => {
  const g = bu.game;
  const i = bu.input;
  window.log = [];
  g.ui.pop = ((o) => (t, c) => { log.push(`${g.t?.toFixed?.(0)}s ${t}`); o.call(g.ui, t, c); })(g.ui.pop);
  if (vary) { g.vary = true; g.want = JSON.parse(vary); }
  bu.menu.h.play(bu.missions.find((m) => m.id === id));
  if (vary) console.log(`DEAL ${id}: ${g.dealt.note} | ${g.mission.road} ${Math.round(g.mission.s)} ${g.mission.dir} | ${g.mission.shape} > ${g.mission.life.arc.join(' ')} | ${g.dealt.events.join(' ')} | ${g.dealt.side?.id}`);
  g.mode = mode;
  g.hit = ((o) => (...a) => { if (a[0] > 3) log.push(`${g.t.toFixed(0)}s HIT ${a[6]} ${a[0].toFixed(0)}`); return o.apply(g, a); })(g.hit);
  g.trailer.onHit = ((o) => (v) => { log.push(`${g.t.toFixed(0)}s TRAILER ${v.toFixed(0)} jack ${g.trailer.jack.toFixed(1)} off ${window.offn?.toFixed(1)}`); o(v); })(g.trailer.onHit);
  drive(bot);
}, { id, bot: arg('bot', 'good'), mode: arg("mode", "storm"), tk: Number(arg("tk", 3)), vary: arg('vary', '') });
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
      bu.world.timber?.update(1 / 60, bu.world.debris.body);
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
console.log('EVENTS', await p.evaluate(() => bu.game.surprises.done.join(' ')));
console.log((await p.evaluate(() => log)).join('; ').slice(0, 1500));
await b.close();
