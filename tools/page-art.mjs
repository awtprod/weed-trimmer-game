// Pictures for the itch.io page: ordinary runs of a mission, seen from any camera, without the panels.
// node tools/page-art.mjs <name> <mission:seed:seconds[+seconds…]:x,y,z,tx,ty,tz[,fov]>…   the camera stands at x,y,z and looks at tx,ty,tz, in the truck's own metres (x to the driver's side, z to the nose); a camera name, as cab or chase, works too.
// --film=<seconds> records with the panels on instead, ten pictures a second, and writes tools/shots/<name>-<n>.gif, 552 wide.  --js='…' runs once before the last second.  SIZE=1120x630  URL=…
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
const flag = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3), [name = 'page', ...runs] = process.argv.slice(2).filter((a) => !a.startsWith('--')), film = +(flag('film') ?? 0), js = flag('js') ?? '', [width, height] = (process.env.SIZE || '1120x630').split('x').map(Number);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
try {
  const p = await b.newPage({ viewport: { width, height } });
  p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
  await p.addInitScript(() => { localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })); let s = 7; Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647; window.reseed = (n) => (s = n); });
  await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 90000 });
  await p.addScriptTag({ content: readFileSync(new URL('./driver.js', import.meta.url), 'utf8') });
  await p.addStyleTag({ content: `#boot, #menu${film ? '' : ', #hud'} { display: none !important }` });
  if (!film) await p.evaluate(() => Object.defineProperty(document.getElementById('hud'), 'hidden', { get: () => true, set() {} })); // the mirror and the driver's picture are drawn wherever the panels are not hidden
  for (const [i, run] of runs.entries()) {
    const [id, seed = '1', secs = '14', cam = 'chase'] = run.split(':'), moments = secs.split('+').map(Number);
    for (const [k, at] of moments.entries()) {
      const say = await p.evaluate(({ id, seed, at, from, cam, js, film }) => {
        const g = bu.game, V = bu.THREE.Vector3, own = (window.view0 ??= g.camera.bind(g)); g.camera = own;
        if (from === null) { reseed(+seed * 7919 + 13); g.want = {}; g.vary = true; bu.menu.h.play(bu.missions.find((m) => m.id === id)); bu.scale = 1; g.openT = 9; if (film) document.getElementById('hud').hidden = false; drive('good'); }
        if (cam.includes(',')) { const [x, y, z, tx, ty, tz, fov = 58] = cam.split(',').map(Number); g.mode = 'chase'; g.camera = (dt, far) => { own(dt, far); const m = g.hero.root.matrixWorld; g.cam.up.set(0, 1, 0); g.cam.position.set(x, y, z).applyMatrix4(m); g.cam.lookAt(new V(tx, ty, tz).applyMatrix4(m)); g.cam.fov = fov; }; } else g.mode = cam;
        bu.wx.arcs.clear(); bu.wx.arcs.next = 1e9; // no power flash just then, or it paints the funnel blue
        window.step = () => { g.truck.health = Math.max(g.truck.health, 60); g.update(1 / 60); bu.world.storm(1 / 60); bu.world.debris.update(1 / 60); bu.world.timber.update(1 / 60, bu.world.debris.body); bu.U.uTime.value += 1 / 60; };
        const n = Math.max(60, Math.round((at - (from ?? 0)) * 60)); for (let q = 0; q < n; q++) { if (q === n - 60 && js) new Function(js)(); step(); if (q >= n - 40) bu.draw(1 / 60); }
        return [id, g.tornado.kind, g.truth.id, bu.world.place.id, `${Math.round(g.truth.gap)} m`, `stage ${g.stage}`, g.phase].join(' ');
      }, { id, seed, at, from: k ? moments[k - 1] : null, cam, js, film });
      const out = `tools/shots/${name}-${i}-${k}`; console.log(out, say);
      if (!film) { await p.screenshot({ path: `${out}.png` }); continue; }
      const dir = mkdtempSync('/tmp/page-art-');
      try {
        for (let f = 0; f < film * 10; f++) { await p.evaluate(() => { for (let q = 0; q < 6; q++) { step(); bu.draw(1 / 60); } }); await p.screenshot({ path: `${dir}/${String(f).padStart(3, '0')}.png` }); }
        execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-framerate', '10', '-i', `${dir}/%03d.png`, '-vf', 'scale=552:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=112:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle', `${out}.gif`]);
      } finally { rmSync(dir, { recursive: true, force: true }); }
    }
  }
} finally { await b.close(); }
