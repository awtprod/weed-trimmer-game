// The worst case of the rules in src/game/truth.ts: a picture a sixth of a second after the first moment a rule allows a line, with the line on it, so that words and picture can be held against each
// other. What cannot be seen there has no business in the line. Writes pictures and one list with the facts of each. Needs the dev server.
// node tools/rules.mjs <mission[,mission]> [wall seconds] [folder] [view] [ids, * at the end stands for any] ['{"place":"flint","form":"hp","mood":"night"}'] [events] [--again=20] [--most=3] [--mark]
// --again: seconds until the same line is taken once more, --most: pictures of each, --mark: a second picture with a ring round every loose piece, person, car or cow that was counted.
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(2), flag = (k, d) => args.find((a) => a.startsWith(`--${k}`))?.split('=')[1] ?? (args.includes(`--${k}`) ? '1' : d), [ids = 'backup', wall = '60', dir = 'tools/shots/rules', view = 'storm', only = '*', want = '{}', events = ''] = args.filter((a) => !a.startsWith('--'));
const t0 = Date.now(), tag = `${ids.split(',')[0]}-${view}-${process.pid % 1000}`, left = () => +wall * 1000 - (Date.now() - t0); mkdirSync(dir, { recursive: true });
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); p.on('pageerror', (e) => console.log('ERROR', e.message));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'medium', mouse: false })));
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`); await p.waitForFunction(() => window.bu, null, { timeout: 90000 });
await p.addStyleTag({ content: '#boot { display: none !important } .ring { position: fixed; border: 1px solid #f0f; border-radius: 50%; z-index: 9999 }' });
await p.addScriptTag({ path: 'tools/driver.js' });
const n = await p.evaluate(async ({ view, want, events, only, again, most }) => {
  const m = await import('/src/audio/voice.ts'), g = bu.game, T = g.truth, text = Object.fromEntries((await (await fetch('/tools/voice/lines.json')).json()).lines.map((l) => [l.id, l])), count = {};
  const list = m.IDS.filter((i) => only.split(',').some((k) => (k.endsWith('*') ? i.startsWith(k.slice(0, -1)) : i === k)));
  let T0 = performance.now(), last = {}, asked = -9, drawn = -9, show = null;
  bu.voice.onLine = () => {}; g.want = want; g.vary = true;
  window.begin = (id) => { bu.menu.h.play(bu.missions.find((q) => q.id === id)); g.mode = view; drive('good'); last = {}; asked = drawn = -9; show = null; if (events) g.surprises.start(events.split(','), true, 5); };
  window.go = () => {
    for (let k = 0; k < 400; k++) {
      if (bu.menu.open) return 'over';
      g.truck.health = Math.max(g.truck.health, 40);
      if (g.phase === 'play' && !show && !g.cine && !(g.time - asked < 0.2 && g.time >= asked)) {
        asked = g.time;
        for (const id of list) if (T.ok(id)) {
          if (g.time - (last[id] ?? -99) > again) { if (show || (count[id] ?? 0) >= most) continue; show = { id, n: 0 }; count[id] = (count[id] ?? 0) + 1; }
          last[id] = g.time;
        }
      }
      if (show || !(g.time - drawn < 0.4 && g.time >= drawn)) { drawn = g.time; bu.draw(1 / 60); }
      if (show && show.n++ > 9) {
        const l = text[show.id], c = T.view.eye.clear, r = (v) => +v.toFixed(2);
        g.ui.say({ ...l, scream: l.scream ?? 0 }); bu.tick((T0 += 1000 / 60));
        window.res = { id: show.id, text: l.text, still: T.ok(show.id), t: r(g.t), gap: Math.round(T.gap), rain: r(T.rain), hail: r(g.wx.hailAmount), stones: T.stones, veil: r(g.light.veil), strength: r(g.tornado.strength), shape: T.id, form: g.tornado.kind, place: T.place, mood: T.mood, seen: T.seen, plain: T.plain, hidden: T.hidden, most: c && r(c.most), funnel: c?.funnel.map(r), dust: c?.dust.map(r), parts: c?.parts.map(r) };
        show = null;
        return 'line';
      }
      g.update(1 / 60); bu.world.storm(1 / 60); bu.world.debris.update(1 / 60); bu.world.timber.update(1 / 60, bu.world.debris.body); bu.U.uTime.value += 1 / 60;
    }
    return '';
  };
  window.rings = () => {
    const V = new bu.THREE.Vector3(), P = g.truck.p, e = g.eye, k = innerHeight / 1080, near = (q, r) => Math.hypot(q.x - P.x, q.z - P.z) < r;
    const ring = (x, y, z, size) => { V.set(x, y, z).project(g.cam); if (V.z > 1) return; const w = Math.max(10, size * k) + 8, el = document.createElement('div'); el.className = 'ring'; Object.assign(el.style, { left: `${((V.x + 1) * innerWidth - w) / 2}px`, top: `${((1 - V.y) * innerHeight - w) / 2}px`, width: `${w}px`, height: `${w}px` }); document.body.append(el); };
    if (/^debris/.test(res.id)) for (const d of g.world.debris.pieces) if (d.on && !d.rest && T.piece(d) >= 10) ring(d.p.x, d.p.y, d.p.z, T.piece(d));
    if (/^(folk|town|jam_02)/.test(res.id)) g.crowd.near(P.x, P.z, 60, (q) => (T.plainly(q, 1.7, 1.7, 48, 1e9) && ring(q.x, q.y + 0.9, q.z, 60), false));
    if (/^jam/.test(res.id)) for (const c of g.traffic.cars) if (c.on && !c.farm && near(c.p, 130) && T.isCar(c)) ring(c.p.x, c.p.y + 0.7, c.p.z, e.size(c.p.x, c.p.y, c.p.z, 3));
    if (/^(haz_cow_air|m3_)/.test(res.id)) for (const c of g.cattle.cows) if (c.on && T.aloft(c)) ring(c.p.x, c.p.y, c.p.z, e.size(c.p.x, c.p.y, c.p.z, 2.4 * c.size));
    if (/^(moo|offroad_08|haz_cow|ev_herd)/.test(res.id)) for (const c of g.cattle.cows) if (c.on && T.isCow(c)) ring(c.p.x, c.p.y + 0.7, c.p.z, e.size(c.p.x, c.p.y, c.p.z, 2));
  };
  return list.length;
}, { view, want: JSON.parse(want), events, only, again: +flag('again', 20), most: +flag('most', 3) });
const list = ids.split(','), out = []; let runs = 0;
while (left() > 0) {
  const job = list[runs++ % list.length]; await p.evaluate((id) => begin(id), job);
  while (left() > 0) {
    const r = await p.evaluate(() => go()); if (r === 'over') break; if (r !== 'line') continue;
    const f = `${tag}-${String(out.length).padStart(2, '0')}`, shot = (name) => p.screenshot({ path: `${dir}/${name}.jpg`, type: 'jpeg', quality: 85 });
    await shot(f); out.push({ f, job, ...(await p.evaluate(() => res)) });
    if (flag('mark')) { await p.evaluate(() => rings()); await shot(`${f}-m`); await p.evaluate(() => document.querySelectorAll('.ring').forEach((e) => e.remove())); }
  }
}
writeFileSync(`${dir}/${tag}.json`, JSON.stringify(out)); console.log(tag, n, 'rules', runs, 'runs', out.length, 'pictures of', new Set(out.map((q) => q.id)).size, 'lines'); await b.close();
