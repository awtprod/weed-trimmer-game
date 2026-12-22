// Shoots clean stills for the store page and lays out the 630x500 cover (at 2x). Dev server must be up.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1260, height: 1000 } });
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto('http://127.0.0.1:5199/?manual');
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
await p.evaluate(() => {
  const g = bu.game; bu.menu.h.play(bu.missions[0]); bu.input.back = 1;
  for (let i = 0; i < 420; i++) { g.update(1 / 60); bu.world.debris.update(1 / 60); }
  bu.scale = 1; document.getElementById('menu').style.display = 'none'; document.getElementById('hud').hidden = true;
});
const views = { a: [[3.4, 0.75, -6.2], [-0.3, 1.9, 2], 46], b: [[-3.4, 0.55, -6.6], [-0.55, 2.75, 2], 54], c: [[1.6, 0.4, -7.2], [0, 2.3, 3], 44] };
for (const [k, [e, a, f]] of Object.entries(views)) {
  await p.evaluate(([e, a, f]) => {
    const g = bu.game; g.hero.root.updateMatrixWorld(true);
    const v = (q) => new bu.THREE.Vector3(...q).applyMatrix4(g.hero.root.matrixWorld);
    g.cam.position.copy(v(e)); g.cam.up.set(0, 1, 0); g.cam.lookAt(v(a)); g.cam.fov = f; g.trauma = 0; g.speedBlur = 0;
    for (let i = 0; i < 4; i++) bu.draw(1 / 60);
  }, [e, a, f]);
  await p.screenshot({ path: `tools/shots/cover-${k}.png` });
}
const pick = process.argv[2];
if (pick) {
  const img = fs.readFileSync(`tools/shots/cover-${pick}.png`).toString('base64');
  const font = fs.readFileSync('node_modules/@fontsource-variable/overpass/files/overpass-latin-wght-normal.woff2').toString('base64');
  await p.setContent(`<style>@font-face{font-family:O;src:url(data:font/woff2;base64,${font});font-weight:100 900}body{margin:0;width:1260px;height:1000px;background:url(data:image/png;base64,${img}) center/cover;position:relative;font-family:O}
.s{position:absolute;left:54px;top:54px;background:#00674b;color:#f7f7f0;border-radius:26px;padding:10px;box-shadow:0 14px 40px #0008}.i{border:7px solid #f7f7f0;border-radius:18px;padding:30px 36px 6px}h1{margin:0;font-size:176px;line-height:.86;font-weight:850;letter-spacing:-6px}</style><div class="s"><div class="i"><h1>Back up!</h1></div></div>`);
  await p.waitForTimeout(500);
  await p.screenshot({ path: 'release/itch/cover.png' });
}
await b.close();
