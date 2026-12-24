// Pictures of trees coming apart: snapped by the truck, snapped and uprooted by the wind, and loose limbs. node tools/breaks.mjs [model…]
import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 960, height: 540 } }); let bad = 0;
p.on('pageerror', (e) => { bad++; console.log('PAGE ERROR', e.stack.slice(0, 500)); }); p.on('console', (m) => { if (/error/i.test(m.type()) && !/404|favicon/.test(m.text())) { bad++; console.log((m.text().match(/ERROR:.*/g)?.join('\n') ?? m.text()).slice(0, 900)); } });
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto('http://127.0.0.1:5199/?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 90000 });
await p.evaluate(async () => { bu.menu.h.play(bu.missions[0]); await new Promise((d) => setTimeout(d, 600)); bu.input.poll = () => {}; bu.game.openT = 9; for (let i = 0; i < 30; i++) bu.game.update(1 / 60); document.getElementById('hud').hidden = true; });
const only = process.env.Q; const models = process.argv.slice(2).length ? process.argv.slice(2).map(Number) : [1, 9];
let n = 0;
for (const m of models) for (const how of only ? [only] : ['truck', 'snap', 'root']) {
  const r = await p.evaluate(({ m, how }) => { const w = bu.world, T = bu.THREE, g = bu.game, W = w.timber; W.clear(); const a = w.land.roads.at(g.road, g.s + 60 * g.mission.dir), off = g.road.half + 3, x = a.x - a.tz * off, z = a.z + a.tx * off;
    const t = { x, y: w.land.ground(x, z), z, s: 1.1, rot: 1, kind: 0, model: m, alive: true }, R = Math.random;
    if (how === 'truck') W.fell(t, new T.Vector3(a.tx, 0, a.tz).multiplyScalar(18), -1); else { Math.random = () => (how === 'snap' ? 0.3 : 0.9); W.uproot(t); Math.random = R; }
    window.O = { x, z, y: t.y }; for (let i = 0; i < 420; i++) W.update(1 / 60, { x: 0, y: -999, z: 0, s: 0, c: 1, vx: 0, vz: 0 }); const q = W.report().filter((l) => !l.limb)[0], L = W.kinds[m].logs.find((l) => l?.on), u = new T.Vector3(0, 1, 0).applyQuaternion(L.q), e = L.base - L.c; window.E = { x: L.p.x + u.x * e, y: L.p.y + u.y * e, z: L.p.z + u.z * e }; return `${how} ${m} stub ${(t.stub ?? 0).toFixed(1)} lean ${q.lean.toFixed(0)} low ${q.low.toFixed(2)} rest ${q.asleep} limbs ${W.report().filter((l) => l.limb).length}`; }, { m, how });
  console.log(r);
  for (const [k, d, up, a] of [['O', 3.6, 1.6, 0.7], ['E', 3.4, 1.2, 3.9], ['O', 17, 4, 1.2]]) { await p.evaluate(({ k, d, up, a, how }) => { const o = window[k], c = bu.game.cam, x = o.x + Math.sin(a) * d, z = o.z + Math.cos(a) * d; bu.world.grass.group.visible = d > 9; c.position.set(x, bu.world.land.ground(x, z) + up, z); c.up.set(0, 1, 0); c.lookAt(o.x, o.y + (k === 'O' && how === 'snap' ? 1.4 : 0.35), o.z); c.fov = 55; for (let i = 0; i < 10; i++) bu.draw(1 / 60); }, { k, d, up, a, how }); await p.screenshot({ path: `tools/shots/break-${String(n++).padStart(2, '0')}.png` }); }
}
await b.close(); process.exit(bad ? 1 : 0);
