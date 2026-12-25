// The store page's cover, 630x500 drawn at twice that: the truck, a tornado close behind it and the name on a road sign.
// node tools/cover.mjs [storm@mood@place] [metres to the tornado] [seconds driven]   Saves tools/shots/cover-a|b|c.png from three spots.   --pick=a lays the sign over that one: release/itch/cover.png and .jpg
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
const pick = process.argv.find((a) => a.startsWith('--pick='))?.slice(7), [what = 'classic@supercell@mulch', gap = '120', secs = '7'] = process.argv.slice(2).filter((a) => !a.startsWith('--')), [form, mood, place] = what.split('@');
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1260, height: 1000 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
await p.addScriptTag({ content: readFileSync('tools/driver.js', 'utf8') });
await p.addStyleTag({ content: '#boot, #menu, #hud { display: none !important }' });
await p.evaluate(() => Object.defineProperty(document.getElementById('hud'), 'hidden', { get: () => true, set() {} }));
await p.evaluate(({ form, mood, place, gap, secs }) => {
  const g = bu.game, t = g.tornado, f = new bu.THREE.Vector3(); g.want = { place }; g.vary = false; bu.menu.h.play(bu.missions[0]); bu.scale = 1; g.openT = 9; g.mode = 'chase'; g.pipMirror = false; g.skies.live = false; drive('good');
  t.live(null); t.chase = null; t.wander = false; t.want = t.strength = 1; t.split = () => {}; t.flicker = 1e9; g.surprises.update = () => {}; g.wx.boltEvery = 0; g.wx.strike = () => {};
  t.become(form, true, true); bu.light.set(mood); bu.light.form = { rain: t.form.rain, wet: t.form.wet, anvil: t.form.anvil }; t.morph('cone'); for (const k of Object.keys(t.shape)) if (typeof t.shape[k] === 'number') t.shape[k] = t.target[k];
  window.step = () => { g.truck.health = 100; g.truck.forward(f); const d = gap + t.core; t.x = g.truck.p.x + f.x * d; t.z = g.truck.p.z + f.z * d; t.aim = { x: t.x, z: t.z, v: 0 }; t.speed = 0; g.phase = 'play'; g.caughtT = 0; g.update(1 / 60); bu.U.uTime.value += 1 / 60; bu.world.debris.update(1 / 60); };
  for (let k = 0; k < secs * 60; k++) step(); for (let k = 0; k < 8; k++) { step(); bu.draw(1 / 60); }
}, { form, mood, place, gap: +gap, secs: +secs });
// Where the camera is and what it looks at, as seen from the truck, and how wide it sees.
const views = { a: [[3.4, 0.75, -6.2], [-0.3, 1.9, 2], 46], b: [[-3.6, 0.6, -7.6], [0.5, 3.05, 2], 56], c: [[2.6, 0.9, -7.4], [-0.6, 3.1, 3], 52] };
for (const [k, [e, a, fov]] of Object.entries(views)) {
  await p.evaluate(([e, a, fov]) => {
    const g = bu.game; g.phase = 'paused'; g.hero.root.updateMatrixWorld(true);
    const v = (q) => new bu.THREE.Vector3(...q).applyMatrix4(g.hero.root.matrixWorld);
    for (let i = 0; i < 24; i++) { g.cam.position.copy(v(e)); g.cam.up.set(0, 1, 0); g.cam.lookAt(v(a)); g.cam.fov = fov; g.trauma = 0; bu.U.uTime.value += 1 / 60; bu.draw(1 / 60); } // held still a moment, so the picture gathers
  }, [e, a, fov]);
  await p.screenshot({ path: `tools/shots/cover-${k}.png` });
}
if (pick) {
  const img = readFileSync(`tools/shots/cover-${pick}.png`).toString('base64'), font = readFileSync('node_modules/@fontsource-variable/overpass/files/overpass-latin-wght-normal.woff2').toString('base64');
  await p.setContent(`<style>@font-face{font-family:O;src:url(data:font/woff2;base64,${font});font-weight:100 900}body{margin:0;width:1260px;height:1000px;background:url(data:image/png;base64,${img}) center/cover;position:relative;font-family:O}
.s{position:absolute;left:54px;top:54px;background:#00674b;color:#f7f7f0;border-radius:26px;padding:10px;box-shadow:0 14px 40px #0008}.i{border:7px solid #f7f7f0;border-radius:18px;padding:30px 36px 6px}h1{margin:0;font-size:176px;line-height:.86;font-weight:850;letter-spacing:-6px}</style><div class="s"><div class="i"><h1>Back up!</h1></div></div>`);
  await p.waitForTimeout(500); mkdirSync('release/itch', { recursive: true });
  await p.screenshot({ path: 'release/itch/cover.png' });
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', 'release/itch/cover.png', '-q:v', '3', 'release/itch/cover.jpg']);
}
await b.close();
