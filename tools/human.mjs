// Drives the way a person does: key presses only, a third of a second late, and looking at the mirror now and then.
// node tools/human.mjs <mission> [secs] [help=full,some,off] [skill=ok|poor|hands-off]  prints time on the road, speed range and gap range.
import { chromium } from 'playwright-core';
const [id = 'backup', secs = '60', helps = 'full,off', skill = 'ok'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'low' })));
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
for (const help of helps.split(',')) for (const seed of [1, 2, 3]) {
  const r = await p.evaluate(({ id, secs, help, skill, seed }) => {
    const g = bu.game, i = bu.input, R = bu.world.land.roads, V = new bu.THREE.Vector3();
    let q = seed * 7919; const rnd = () => ((q = (q * 16807) % 2147483647) / 2147483647);
    bu.save.help = help; bu.menu.h.play(bu.missions.find((m) => m.id === id));
    const past = []; let key = 0, next = 0, on = 0, all = 0, far = 0, hits = 0, flips = 0; const vs = [], gaps = [];
    const h0 = g.hit; if (!g._h) { g._h = h0; g.hit = (...a) => { if (a[0] > 4) window.hits++; return g._h.apply(g, a); }; } window.hits = 0;
    i.poll = () => {
      Object.assign(i, { back: 1, brake: 0, steer: 0, boost: false, hand: false, anchor: false, glance: false });
      const t = g.truck, n = R.nearest(t.p.x, t.p.z, 60, g.road); if (!n) return;
      const f = t.forward(V), look = 8 + t.speed * 0.8, a = R.at(g.road, g.s + g.mission.dir * look);
      // How far the road ahead sits to one side of where the tail points.
      const L = g.drops[0] ? g.drops[0].lat : g.mission.dir * 2.3, dx = a.x - a.tz * L - t.p.x, dz = a.z + a.tx * L - t.p.z, err = Math.atan2(dx * f.z - dz * f.x, -(dx * f.x + dz * f.z));
      past.push(err); const seen = past[Math.max(0, past.length - (skill === 'poor' ? 30 : 20))];
      if (g.t > next) { next = g.t + 0.12 + rnd() * (skill === 'poor' ? 0.35 : 0.2); const dead = skill === 'poor' ? 0.09 : 0.06, e = seen + (rnd() - 0.5) * 0.06; const k = Math.abs(e) > dead ? -Math.sign(e) : 0; if (k !== key) flips++; key = k; }
      i.steer = skill === 'hands-off' ? 0 : key;
    };
    for (let k = 0; k < secs * 60 && g.phase === 'play' && !bu.menu.open; k++) {
      g.update(1 / 60); bu.world.debris.update(1 / 60);
      const t = g.truck, n = R.nearest(t.p.x, t.p.z, 80, g.road); all++; const d = n ? n.dist : 80; if (d < g.road.half) on++; far = Math.max(far, d); if (g.t > 5) { vs.push(-t.long * 2.237); gaps.push(g.tornado.gapTo(t.p.x, t.p.z) * 3.28); }
    }
    vs.sort((a, b) => a - b); gaps.sort((a, b) => a - b); const at = (l, k) => Math.round(l[Math.floor(l.length * k)] ?? 0);
    return `on road ${Math.round((on / all) * 100)}%  furthest off ${far.toFixed(1)} m  mph ${at(vs, 0.05)}-${at(vs, 0.95)}  gap ft ${at(gaps, 0.05)}-${at(gaps, 0.95)}  big hits ${window.hits}  hp ${g.truck.health.toFixed(0)}  ${id === 'cows' ? `cows ${g.roof.length} missed ${g.missed}  score ${Math.round(g.score)}  ` : ''}key changes ${flips}  ${g.phase} ${g.prog.toFixed(0)} m in ${g.t.toFixed(0)} s`;
  }, { id, secs: +secs, help, skill, seed });
  console.log(`${id} ${skill} help=${help} #${seed}: ${r}`);
}
await b.close();
