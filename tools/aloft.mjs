// Do the cows that fly do so evenly? Plays a mission by itself, and for every cow in the air tells how much its movement changes from one frame to the next.
// node tools/aloft.mjs [mission] [seconds]     Exit 1 if any of them shakes.
import { chromium } from 'playwright-core';
const [mission = 'cows', secs = '30'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'medium' })));
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu, null, { timeout: 90000 });
let bad = 0;
// By an even clock and by an uneven one.
for (const [name, steps] of [['even', [1 / 60]], ['uneven', [1 / 60, 1 / 60, 1 / 30, 1 / 60, 1 / 45]]]) {
  const out = await p.evaluate(({ mission, secs, steps }) => {
    const g = bu.game; bu.menu.h.play(bu.missions.find((m) => m.id === mission)); g.openT = 9;
    bu.input.poll = () => Object.assign(bu.input, { back: 1, brake: 0, steer: 0, boost: false, hand: false, anchor: false, glance: false });
    const was = new Map(), turn = { circling: [], falling: [], loose: [] };
    for (let k = 0, t = 0; t < secs; k++) {
      const dt = steps[k % steps.length]; t += dt; g.missed = 0; g.update(dt);
      const falling = new Set(g.drops.map((d) => d.cow)), circling = new Set(g.circling.map((q) => q.cow));
      for (const c of g.cattle.cows) {
        const kind = !c.on || c.state !== 'air' ? '' : falling.has(c) ? 'falling' : circling.has(c) ? 'circling' : 'loose', o = was.get(c);
        if (!kind) { was.delete(c); continue; }
        const n = { kind, p: c.p.clone(), v: o ? c.p.clone().sub(o.p).divideScalar(dt) : null };
        // Speed as seen, this frame against the last: metres a second.
        if (o?.v && o.kind === kind && n.v.length() < 90) turn[kind].push([n.v.distanceTo(o.v), n.v.length()]);
        was.set(c, n);
      }
    }
    return turn;
  }, { mission, secs: +secs, steps });
  for (const [kind, a] of Object.entries(out)) {
    if (!a.length) continue;
    const at = (i, k) => a.map((r) => r[i]).sort((x, y) => x - y)[Math.floor(a.length * k)], mid = at(0, 0.5), hi = at(0, 0.95), shakes = hi > 6;
    if (shakes) bad++;
    console.log(`${shakes ? 'FAIL' : 'ok'} ${name} clock, ${kind}: at ${at(1, 0.5).toFixed(1)} m/s, speed jumps ${mid.toFixed(2)} m/s a frame, 95 % under ${hi.toFixed(2)} (${a.length} frames)`);
  }
}
await b.close();
process.exit(bad ? 1 : 0);
