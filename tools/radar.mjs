// The radar pictures. node tools/radar.mjs [name] [form…] makes tools/shots/<name>.png, one row a storm: the corner map in a dry spell, a downpour and hail, then the laptop in each.
// node tools/radar.mjs --cost: what all the radar work takes. node tools/radar.mjs --agree: whether the radar shows rain and hail at the truck when they fall on it, and nothing when they do not.
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';
const flags = process.argv.slice(2).filter((a) => a.startsWith('--')), [name = 'radar', ...only] = process.argv.slice(2).filter((a) => !a.startsWith('--')), forms = only.length ? only : ['classic', 'hp', 'lp', 'mothership'];
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 960, height: 540 } }); p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'low' })));
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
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
