// The weather as the player gets it: driving away from the storm, from the chase camera or the cab, in any kind of rain or hail.
// node tools/weather.mjs <name> <view> [view…]   view = sky[@form[@mood[@place]]][:cam[:gap[:secs]]]
// sky is an entry of SPELL in src/game/skies.ts (drops shower pour sheets pea cover golf base soft core dry sun), or `-` for what falls between them; cam chase, cab, hood, road…; gap metres to
// the edge of the core. --flash=slap|snap|earth|can sets off a power flash on the span nearest to a spot 45 m ahead (--flash=can,90 for another distance) and takes the picture
// in it, so --film shows it whole. --film writes tools/shots/<name>-<n>.mp4 as well, 2.5 s or --film=<seconds>; --js='…' changes anything before the pictures are taken, --hud leaves the panels on.
// --eye=x,y,z,tx,ty,tz[,fov] stands the camera at x,y,z and points it at tx,ty,tz, both in the truck's own metres (x to the driver's side, z to the nose); --mission=cows for another mission. SIZE=960x540
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
const flags = process.argv.slice(2).filter((a) => a.startsWith('--')), [name = 'weather', ...views] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const [width, height] = (process.env.SIZE || '960x540').split('x').map(Number), js = flags.find((f) => f.startsWith('--js='))?.slice(5), film = flags.some((f) => f.startsWith('--film')), long = +(flags.find((f) => f.startsWith('--film='))?.slice(7) ?? 2.5), flash = flags.find((f) => f.startsWith('--flash='))?.slice(8).split(','), eye = flags.find((f) => f.startsWith('--eye='))?.slice(6).split(',').map(Number), mission = flags.find((f) => f.startsWith('--mission='))?.slice(10) ?? 'backup';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width, height } });
let n = 0;
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('ReadPixels') && n++ < 6) console.log(`[${m.type()}]`, (m.text().match(/ERROR:.*/g)?.join(' | ') ?? m.text()).slice(0, 1200)); });
await p.addInitScript((q) => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })), process.env.Q || 'high');
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
await p.addScriptTag({ content: readFileSync('tools/driver.js', 'utf8') });
await p.addStyleTag({ content: `#boot, #menu${flags.includes('--hud') ? '' : ', #hud'} { display: none !important }` }); // they come and go in their own time
if (!flags.includes('--hud')) await p.evaluate(() => Object.defineProperty(document.getElementById('hud'), 'hidden', { get: () => true, set() {} })); // the mirror and the driver's picture are drawn wherever the panels are not hidden
const files = [];
for (const [i, v] of views.entries()) {
  const [what, cam = 'chase', gap = '170', secs = '6'] = v.split(':'), [sky, form = 'classic', mood = 'supercell', place = 'mulch'] = what.split('@');
  await p.evaluate(({ sky, form, mood, place, cam, gap, secs, js, hud, flash, film, eye, mission }) => {
    const g = bu.game, V = bu.THREE.Vector3; g.want = { place }; g.vary = false; bu.menu.h.play(bu.missions.find((x) => x.id === mission)); bu.scale = 1; g.openT = 9;
    if (hud) document.getElementById('hud').hidden = false; const t = g.tornado;
    t.live(null); t.chase = null; t.wander = false; t.want = t.strength = 1; t.split = () => {}; t.flicker = 1e9; g.surprises.update = () => {}; g.wx.boltEvery = 0; g.wx.strike = () => {};
    t.become(form, true, true); bu.light.set(mood); bu.light.form = { rain: t.form.rain, wet: t.form.wet, anvil: t.form.anvil }; t.morph(form === 'hp' ? 'wedge' : 'cone'); for (const k of Object.keys(t.shape)) if (typeof t.shape[k] === 'number') t.shape[k] = t.target[k];
    g.mode = cam; g.camYaw = cam === 'cab' ? 0 : g.truck.heading; if (sky !== '-') g.skies.force(sky, 999, true); else g.skies.live = false;
    drive('good'); if (!window.poll0) window.poll0 = bu.input.poll; const was = bu.input.poll; bu.input.poll = () => { was(); if (g.truck.speed > 14) bu.input.back = 0; };
    const f = new V(); window.step = () => { g.truck.health = 100; g.truck.forward(f); const d = gap + t.core; t.x = g.truck.p.x + f.x * d; t.z = g.truck.p.z + f.z * d; t.aim = { x: t.x, z: t.z, v: 0 }; t.speed = 0; g.phase = 'play'; g.caughtT = 0; g.update(1 / 60); bu.U.uTime.value += 1 / 60; bu.world.debris.update(1 / 60); };
    if (eye) { const own = (window.view0 ??= g.camera.bind(g)); g.camera = (dt, far) => { own(dt, far); const [x, y, z, tx, ty, tz, fov = 50] = eye, m = g.hero.root.matrixWorld; g.cam.up.set(0, 1, 0); g.cam.position.set(x, y, z).applyMatrix4(m); g.cam.lookAt(new V(tx, ty, tz).applyMatrix4(m)); g.cam.fov = fov; }; }
    for (let k = 0; k < secs * 60; k++) step(); if (js) new Function(js)();
    for (let k = 0; k < 40; k++) { step(); bu.draw(1 / 60); }
    if (bu.wx.arcs && !window.arcs0) { window.arcs0 = bu.wx.arcs.fire.bind(bu.wx.arcs); bu.wx.arcs.fire = (kind, x, y, z, k, d, kept) => { const ok = arcs0(kind, x, y, z, k, d, kept), c = g.cam.position; (window.arcLog ??= []).push(`${kind}${ok ? '' : ' (no)'} ${Math.hypot(x - c.x, z - c.z).toFixed(0)} m off at ${(bu.U.uTime.value - window.t0).toFixed(2)} s`); return ok; }; }
    window.arcLog = []; window.t0 = bu.U.uTime.value;
    if (flash) {
      const w = bu.world.wires, far = +(flash[1] ?? 45), c = g.cam.position, d = g.cam.getWorldDirection(new V()), r = w.span(c.x + d.x * far, c.z + d.z * far), s = r.b; w.hunt = 1e9;
      window.go = () => (bu.wx.arcs.next = 0, flash[0] === 'slap' ? w.slap(r, true) : flash[0] === 'earth' ? (s.parts.forEach((q, i) => { if (i > 1 && i < 5) { bu.world.field.hide(q); s.alive--; } }), w.check(s)) : g.arc(flash[0], s.x, s.y + (flash[0] === 'can' ? 7.6 : 8.7), s.z));
      if (!film) { go(); let k = 0; for (; k < 200 && !bu.U.uArc.value.some((a) => a.w > 60); k++) { step(); if (k % 2) bu.draw(1 / 60); } for (let i = 0; i < 4; i++) { step(); bu.draw(1 / 60); } }
    }
  }, { sky, form, mood, place, cam, gap: +gap, secs: +secs, js, hud: flags.includes('--hud'), flash, film, eye, mission });
  files.push(`tools/shots/${name}-${i}.png`); await p.screenshot({ path: files.at(-1) }); console.log(v, await p.evaluate(() => `rain ${bu.wx.rainAmount.toFixed(2)} core ${bu.U.uRain.value.toFixed(2)} veil ${bu.U.uVeil.value.toFixed(2)} hail ${bu.wx.hailAmount.toFixed(2)}`));
  if (film) {
    const dir = mkdtempSync('/tmp/weather-'), fr = await p.evaluate((n) => { const o = []; for (let k = 0; k < n; k++) { if (k === 12) window.go?.(); step(); bu.draw(1 / 60); if (k % 2) o.push(bu.r.domElement.toDataURL('image/jpeg', 0.88)); } return o; }, long * 60);
    fr.forEach((q, k) => writeFileSync(`${dir}/${String(k).padStart(4, '0')}.jpg`, Buffer.from(q.split(',')[1], 'base64')));
    execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-framerate', '30', '-i', `${dir}/%04d.jpg`, '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', `tools/shots/${name}-${i}.mp4`]);
  }
  const lit = await p.evaluate(() => window.arcLog); if (lit.length) console.log('  flashes:', lit.join('; '));
}
await b.close();
const c = files.length < 2 ? 1 : 2, W = Math.min(960, width);
if (files.length > 1) execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...files.flatMap((f) => ['-i', f]), '-filter_complex', `${files.map((_, i) => `[${i}]scale=${W}:-2[a${i}]`).join(';')};${files.map((_, i) => `[a${i}]`).join('')}xstack=inputs=${files.length}:fill=black:layout=${files.map((_, i) => `${i % c ? 'w0' : '0'}_${Array.from({ length: Math.floor(i / c) }, () => 'h0').join('+') || 0}`).join('|')}`, '-frames:v', '1', `tools/shots/${name}.jpg`]);
