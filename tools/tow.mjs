// Radar trailer: does it hold a straight line, how fast does it go, can a person driving with keys get it there?
// node tools/tow.mjs [help=full,some,off] [old|new] [who,who]   "old" flips the keys, for builds where the wheel worked backwards with the help on.
import { chromium } from 'playwright-core';
const [helps = 'full,some,off', old = '', people = 'hands-off,left,right,ok,ok,ok,poor,poor,poor'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'low' })));
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
for (const help of helps.split(',')) for (const who of people.split(',')) {
  console.log(await p.evaluate(({ help, who, old }) => {
    const g = bu.game, i = bu.input, R = bu.world.land.roads;
    window.seed = ((window.seed ?? 77) * 16807) % 2147483647; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    bu.save.help = help; bu.menu.h.play(bu.missions.find((m) => m.id === 'trailer'));
    const past = [], vs = [], as = [], lats = [], sts = []; let key = 0, next = 0, on = 0, all = 0, far = 0, fold = 0, flips = 0, t30 = 0, hits = 0, worst = 0, near = 999, out = '';
    const o = g.trailer._o ?? (g.trailer._o = g.trailer.onHit); g.trailer.onHit = (v) => { hits++; o(v); };
    const back = help === 'off' || old === 'old' ? -1 : 1;
    i.poll = () => {
      Object.assign(i, { back: 1, brake: 0, steer: 0, boost: false, hand: false, anchor: false, glance: false });
      const T = g.trailer, th = T.group.rotation.y, a = R.at(g.road, g.s + g.mission.dir * (10 + g.truck.speed * 0.9));
      const dx = a.x - T.pos.x, dz = a.z - T.pos.z, e0 = Math.atan2(-dx, -dz) - th, err = Math.atan2(Math.sin(e0), Math.cos(e0)) + T.angle * (help === 'off' ? 0.9 : 0.5);
      past.push(err); const seen = past[Math.max(0, past.length - (who === 'poor' ? 30 : 18))];
      if (g.t > next) { next = g.t + 0.12 + rnd() * (who === 'poor' ? 0.35 : 0.2); const e = seen + (rnd() - 0.5) * 0.06, k = Math.abs(e) > (who === 'poor' ? 0.1 : 0.07) ? Math.sign(e) * back : 0; if (k !== key) flips++; key = k; }
      // Someone minding the speed: off the pedal while the trailer is out of line, and no faster than about 25.
      if (who === 'careful') { i.back = (Math.abs(err) > 0.3 && g.truck.speed > 5) || g.truck.speed > 11 ? 0 : 1; if (Math.abs(T.angle) > 0.5 && g.truck.speed > 3) i.brake = 1; }
      if (who === 'boost') i.boost = g.scream > (i.was ? 0.03 : 0.5), i.was = i.boost;
      if (who.startsWith('slow') && g.truck.speed > 11) i.back = 0;
      i.steer = who === 'hands-off' || who === 'slow-off' ? 0 : who.endsWith('left') ? (g.t > 5 ? -1 : 0) : who === 'right' ? (g.t > 5 ? 1 : 0) : key;
    };
    for (let k = 0; k < (who.endsWith('left') || who === 'right' ? 25 : 200) * 60 && g.phase === 'play' && !bu.menu.open; k++) {
      g.update(1 / 60); bu.world.debris.update(1 / 60);
      const T = g.trailer, n = R.nearest(T.pos.x, T.pos.z, 90, g.road), d = n ? n.dist : 90; all++; if (d < g.road.half) on++; far = Math.max(far, d); if (T.jack > 0.05) fold++; if (g.t > 6) near = Math.min(near, g.tornado.gapTo(g.truck.p.x, g.truck.p.z)); if (d > g.road.half + 1 && !out) out = `first off at ${g.prog.toFixed(0)} m, ${(g.truck.speed * 2.237).toFixed(0)} mph, bend ${R.curvature(g.road, g.s).toFixed(4)}, side ${n?.side.toFixed(1)}, key ${key}`;
      worst = Math.max(worst, g.truck.speed); if (!t30 && g.truck.speed * 2.237 > 30) t30 = g.t;
      if (g.t > 6) { vs.push(-g.truck.long * 2.237); as.push(Math.abs(T.angle) * 57.3); lats.push(n ? n.side * 1 : 90); sts.push(g.truck.steer); }
    }
    vs.sort((x, y) => x - y); as.sort((x, y) => x - y); const at = (l, q) => Math.round(l[Math.floor(l.length * q)] ?? 0);
    let wob = 0; for (let k = 1; k < sts.length; k++) wob += Math.abs(sts[k] - sts[k - 1]);
    return `help=${help.padEnd(4)} ${who.padEnd(9)} ${g.phase} ${g.prog.toFixed(0)}/${g.mission.length} m in ${g.t.toFixed(0)} s | mph low ${at(vs, 0.1)} mid ${at(vs, 0.5)} top ${Math.round(worst * 2.237)} (30 at ${t30.toFixed(0)}s) | on road ${Math.round((on / all) * 100)}% furthest ${far.toFixed(1)} m | hitch mid ${at(as, 0.5)}° p95 ${at(as, 0.95)}° folded ${Math.round((fold / all) * 100)}% | wheel ${((wob * 57.3) / (sts.length / 60)).toFixed(1)}°/s keys ${flips} | radar ${g.trailer.health.toFixed(0)}% truck ${g.truck.health.toFixed(0)} hits ${hits} | score ${Math.round(g.score)} | nearest storm ${Math.round(near * 3.28)} ft ${g.reason} ${out}`;
  }, { help, who, old }));
}
await b.close();
