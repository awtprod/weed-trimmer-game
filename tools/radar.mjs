// The radar pictures. node tools/radar.mjs [name] [form…] makes tools/shots/<name>.png, one row a storm: the corner map in a dry spell, a downpour and hail, then the laptop in each.
// node tools/radar.mjs --steady [mission:form:seed[:seconds] …]: plays runs and says how much of the map changes from one fifteenth of a second to the next, and whether the hook is always joined to the core.
// node tools/radar.mjs --film [name] mission:form:seed[:seconds]: the same run as a sheet, one picture every second and a half, map above and laptop below.
// node tools/radar.mjs --cost: what all the radar work takes. node tools/radar.mjs --agree: whether the radar shows rain and hail at the truck when they fall on it, and nothing when they do not.
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync } from 'node:fs';
const flags = process.argv.slice(2).filter((a) => a.startsWith('--')), words = process.argv.slice(2).filter((a) => !a.startsWith('--')), runs = words.filter((a) => a.includes(':')), [name = 'radar', ...only] = words.filter((a) => !a.includes(':')), forms = only.length ? only : ['classic', 'hp', 'lp', 'mothership'];
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 960, height: 540 } }); p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'low' })));
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
if (flags.includes('--steady') || flags.includes('--film')) {
  await p.addScriptTag({ content: readFileSync(new URL('./driver.js', import.meta.url), 'utf8') });
  for (const run of runs.length ? runs : ['trailer:lp:42', 'backup:mothership:5', 'backup:hp:6']) {
    const [id, form, seed = 7, secs = 60] = run.split(':'), r = await p.evaluate(({ id, form, seed, secs, film }) => {
      const g = bu.game, { echoAt, lookOver, storm } = bu.storm, was0 = Math.random; let q = +seed; Math.random = () => (q = (q * 16807) % 2147483647) / 2147483647;
      g.want = form ? { form } : {}; g.vary = true; bu.menu.h.play(bu.missions.find((m) => m.id === id)); drive('good');
      const n = 41, half = 1700, step = (2 * half) / (n - 1), look = (cx, cz) => { const c = lookOver(g.tornado.layers.fun * g.tornado.strength), o = new Float32Array(n * n); for (let i = 0; i < n * n; i++) o[i] = Math.max(10, echoAt(cx + (i % n) * step - half, cz + Math.floor(i / n) * step - half, c)); return o; };
      // How much of what is 24 dBZ and more within 700 m of the tornado hangs together with the core, on a fine grid.
      const whole = () => {
        const t = g.tornado, c = lookOver(t.layers.fun * t.strength), N = 73, S = 40, on = new Uint8Array(N * N), at = (i) => [t.x + ((i % N) - 36) * S, t.z + (Math.floor(i / N) - 36) * S], e = bu.U.uRainDir.value; let all = 0, got = 0, from = -1;
        for (let i = 0; i < N * N; i++) { const [x, z] = at(i); on[i] = echoAt(x, z, c) > 24 ? 1 : 0; }
        for (let r = 500; r < 1300 && from < 0; r += 40) { const i = Math.round((e.x * r) / S) + 36 + (Math.round((e.y * r) / S) + 36) * N; if (on[i]) from = i; }
        const todo = from < 0 ? [] : [from]; if (from >= 0) on[from] = 2; while (todo.length) { const i = todo.pop(); for (const j of [i - 1, i + 1, i - N, i + N, i - N - 1, i - N + 1, i + N - 1, i + N + 1]) if (j >= 0 && j < N * N && Math.abs((j % N) - (i % N)) < 2 && on[j] === 1) { on[j] = 2; todo.push(j); } }
        for (let i = 0; i < N * N; i++) if (on[i]) { const [x, z] = at(i); if (Math.hypot(x - t.x, z - t.z) < 700) { all++; if (on[i] === 2) got++; } }
        return all ? got / all : 0;
      };
      // What the picture is worked out from, to say what jumped.
      const U = bu.U, from = () => ({ truck: [g.truck.p.x, g.truck.p.z], phase: [['play', 'over', 'title'].indexOf(g.phase)], rain: U.uRain.value, cell: U.uCell.value.x, bands: U.uBands.value.toArray(), foot: [U.uTPos.value.x, U.uTPos.value.z], top: U.uTTop.value.toArray(), lie: Math.atan2(U.uRainDir.value.y, U.uRainDir.value.x), eye: U.uEye.value, drizzle: storm.drizzle, wrap: storm.wrap, fun: g.tornado.layers.fun * g.tornado.strength, band0: [storm.bands[0].x, storm.bands[0].z, storm.bands[0].k ?? 1], band1: [storm.bands[1].x, storm.bands[1].z, storm.bands[1].k ?? 1] });
      let had = from(), was = null, at = null, sum = 0, cnt = 0, worst = { by: 0 }, apart = { share: 1 }; const pics = [];
      for (let k = 0; k < secs * 60 && !bu.menu.open; k++) {
        g.truck.health = 100; g.update(1 / 60); bu.world.storm(1 / 60); if (g.phase !== 'play') break;
        if (film) { if (k % 90 === 30) for (const c of [document.querySelector('#radar canvas'), g.hero.screen]) { const s = document.createElement('canvas'); s.width = 224; s.height = Math.round((224 * c.height) / c.width); s.getContext('2d').drawImage(c, 0, 0, 224, s.height); pics.push({ t: k / 60, s }); } continue; }
        if (k % 4) continue;
        // A truck that is stuck is put back on the road, and that is a jump on any map.
        if (was && Math.hypot(g.truck.p.x - at.x, g.truck.p.z - at.z) < 40) { const v = look(at.x, at.z); let by = 0, big = 0; for (let i = 0; i < v.length; i++) { const e = Math.abs(v[i] - was[i]); by += e; if (e > 8) big++; } by /= v.length; sum += by; cnt++; if (by > worst.by) worst = { by, big: (100 * big) / v.length, t: k / 60, sky: g.skies.id, bands: storm.bands.map((b) => `${b.r}m k ${(b.k ?? 1).toFixed(2)}`).join(', '), wrap: storm.wrap, had, now: from() }; }
        had = from();
        at = { x: g.truck.p.x, z: g.truck.p.z }; was = look(at.x, at.z);
        if (k % 20 === 0) { const share = whole(); if (share < apart.share) apart = { share, t: k / 60 }; }
      }
      Math.random = was0; let png = '';
      if (film) { const W = 228, N = 10, H = 224 + 142 + 18, c = document.createElement('canvas'), x = c.getContext('2d'); c.width = W * N; c.height = H * Math.ceil(pics.length / 2 / N); x.fillStyle = '#556'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#fff'; pics.forEach(({ t, s }, i) => { const j = i >> 1, X = (j % N) * W, Y = Math.floor(j / N) * H; if (i % 2) x.drawImage(s, X, Y + 240); else { x.fillText(t.toFixed(1) + ' s', X + 4, Y + 11); x.drawImage(s, X, Y + 14); } }); png = c.toDataURL(); }
      return { png, mean: sum / cnt, worst, apart, secs: cnt / 15, kind: g.tornado.kind, place: bu.world.place.id };
    }, { id, form, seed, secs: +secs, film: flags.includes('--film') });
    if (r.png) { writeFileSync(`tools/shots/${name}.png`, Buffer.from(r.png.split(',')[1], 'base64')); console.log(`tools/shots/${name}.png`); }
    else { const w = r.worst, ok = r.secs > 20 && w.by < 0.9 && w.big < 4 && r.apart.share > 0.93; console.log(`${ok ? 'ok  ' : 'FAIL'} ${run} ${r.kind} at ${r.place}, ${r.secs.toFixed(0)} s: usually ${r.mean.toFixed(2)} dBZ a step, at most ${w.by.toFixed(2)} with ${w.big?.toFixed(1)}% of the map (${w.t?.toFixed(1)} s, sky '${w.sky}', bands ${w.bands}, wrap ${w.wrap?.toFixed(2)}); ${ok || !w.now ? '' : `[${Object.keys(w.now).map((q) => [q, [w.had[q]].flat(), [w.now[q]].flat()]).filter(([, a, b]) => a.some((v, i) => Math.abs(v - b[i]) > 0.02 + 0.01 * Math.abs(v))).map(([q, a, b]) => `${q} ${a.map((v) => +v.toFixed(2))} > ${b.map((v) => +v.toFixed(2))}`).join('; ')}] `}joined ${(100 * r.apart.share).toFixed(0)}%${r.apart.t ? ` at ${r.apart.t.toFixed(1)} s` : ''}`); }
  }
}
if (!flags.length) { const png = await p.evaluate((forms) => {
  const g = bu.game, V = bu.THREE.Vector3, U = bu.U, sheet = document.createElement('canvas'), x = sheet.getContext('2d'), skies = ['dry', 'pour', 'golf'], W = 340;
  sheet.width = W * (skies.length * 2 + 1); sheet.height = W * forms.length; x.fillStyle = '#556'; x.fillRect(0, 0, sheet.width, sheet.height); x.font = '15px sans-serif';
  g.want = { place: 'mulch' }; g.vary = false; bu.menu.h.play(bu.missions.find((q) => q.id === 'backup')); g.openT = 9;
  const t = g.tornado, f = new V(); t.live(null); t.chase = null; t.wander = false; t.want = t.strength = 1; t.split = () => {}; t.flicker = 1e9; g.surprises.update = () => {}; bu.input.poll = () => Object.assign(bu.input, { back: 0.4, steer: 0, brake: 0, boost: false });
  forms.forEach((form, j) => {
    t.become(form, true, true); bu.light.set('supercell'); bu.light.form = { rain: t.form.rain, wet: t.form.wet, anvil: t.form.anvil }; t.morph(form === 'hp' ? 'wedge' : 'cone'); for (const k of Object.keys(t.shape)) if (typeof t.shape[k] === 'number') t.shape[k] = t.target[k];
    skies.forEach((sky, i) => {
      g.skies.live = true; g.skies.form = form; g.skies.force(sky, 8, true);
      for (let k = 0; k < 360; k++) { g.truck.health = 100; g.truck.forward(f); t.x = g.truck.p.x + f.x * 260; t.z = g.truck.p.z + f.z * 260; t.aim = { x: t.x, z: t.z, v: 0 }; t.speed = 0; g.phase = 'play'; g.caughtT = 0; g.update(1 / 60); U.uTime.value += 1 / 60; }
      const hud = document.querySelector('#radar canvas'), y = j * W;
      x.drawImage(hud, 0, 0, hud.width, hud.height, i * W + 5, y + 20, W - 10, W - 20); x.drawImage(g.hero.screen, (skies.length + i) * W + 5, y + 60, W - 10, (W - 10) / 1.592); x.fillStyle = '#fff'; x.fillText(`${form} ${sky}  rain ${bu.wx.rainAmount.toFixed(2)} hail ${bu.wx.hailAmount.toFixed(2)}`, i * W + 8, y + 15);
    });
    const back = (g.face.radar.map ?? g.face.radar).image; x.drawImage(back, skies.length * 2 * W + 5, j * W + 60, W - 10, ((W - 10) * back.height) / back.width);
  });
  return sheet.toDataURL();
}, forms);
writeFileSync(`tools/shots/${name}.png`, Buffer.from(png.split(',')[1], 'base64')); console.log(`tools/shots/${name}.png`); }
if (flags.includes('--cost')) console.log(await p.evaluate(() => {
  // What all the radar work costs in the thread that runs the game, per second of play.
  const g = bu.game, one = (o, k) => { const was = o[k]; let ms = 0, n = 0; o[k] = function (...a) { const t = performance.now(); const r = was.apply(this, a); ms += performance.now() - t; n++; return r; }; return () => { o[k] = was; return `${k} ${(ms / 30).toFixed(3)} ms a second, ${n / 30} calls`; }; };
  g.want = { place: 'mulch' }; bu.menu.h.play(bu.missions.find((q) => q.id === 'backup')); g.openT = 9;
  const run = (mode) => { g.mode = mode; for (let k = 0; k < 30; k++) { bu.input.poll(); g.update(1 / 60); } const ends = [one(g.ui, 'radar'), one(g.hero, 'drawRadar'), ...(g.face.paintRadar ? [one(g.face, 'paintRadar')] : [])]; for (let k = 0; k < 1800; k++) { g.phase = 'play'; g.caughtT = 0; g.truck.health = 100; g.update(1 / 60); } return mode + ': ' + ends.map((e) => e()).join(' | '); };
  run('chase'); return [run('chase'), run('cab')].join('\n');
}));
if (flags.includes('--agree')) console.log(await p.evaluate(async () => {
  const { echoAt, lookOver } = bu.storm, g = bu.game, out = [];
  g.vary = true;
  for (const form of ['classic', 'hp', 'lp', 'bell']) {
    g.want = { place: 'mulch', form }; bu.menu.h.play(bu.missions.find((q) => q.id === 'backup')); g.openT = 9; const n = { 'wet, shown': 0, 'wet, missed': 0, 'dry, clear': 0, 'dry, rain shown': 0, 'hail, shown': 0, 'hail, missed': 0 };
    bu.input.poll = () => Object.assign(bu.input, { back: 0.5, steer: 0, brake: 0, boost: false });
    for (let k = 0; k < 5400; k++) {
      g.phase = 'play'; g.caughtT = 0; g.truck.health = 100; g.skies.murk = k > 4500 ? 1 : 0; g.update(1 / 60); bu.U.uTime.value += 1 / 60; if (k % 30) continue; // at the end rain closes right in
      const v = echoAt(g.truck.p.x, g.truck.p.z, lookOver(0)), r = bu.wx.rainAmount, h = Math.max(bu.wx.hailAmount, g.skies.stones.rate / 400);
      if (r > 0.15) n[v > 18 ? 'wet, shown' : 'wet, missed']++; if (r < 0.03 && h < 0.03) n[v < 30 ? 'dry, clear' : 'dry, rain shown']++; if (h > 0.35) n[v > 50 ? 'hail, shown' : 'hail, missed']++;
    }
    const bad = (a, b) => n[a] > 3 && n[a] > 0.3 * (n[a] + n[b]), ok = !bad('wet, missed', 'wet, shown') && !bad('hail, missed', 'hail, shown') && !bad('dry, rain shown', 'dry, clear');
    out.push(`${ok ? 'ok  ' : 'FAIL'} ${form}: ${JSON.stringify(n)}`);
  }
  return out.join('\n');
}));
await b.close();
