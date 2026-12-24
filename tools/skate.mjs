// Do planted feet stay planted? Follows a walker, a runner and a sprinter for two seconds and measures how far a foot on the ground slides.
import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } });
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'low' })));
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`); await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
const r = await p.evaluate(() => {
  const g = bu.game; bu.menu.h.play(bu.missions[0]); for (let i = 0; i < 10; i++) g.update(1 / 60); const out = [], c = g.crowd, T = bu.THREE;
  for (const who of [0, 1]) for (const act of ['walk', 'run', 'sprint']) {
    const cast = c.cast[who], M = cast.moves, tex = M.tex.image, f = new T.Vector4(), H = T.DataUtils.fromHalfFloat, foot = new T.Vector3(who ? 0.14 : 0.15, 0.01, 0.13); let slide = 0, held = 0, was = null;
    const ball = 13; // left toe, in clip order
    const at = (row) => { const e = [...Array(12)].map((_, k) => H(tex.data[(row * tex.width + ball * 3) * 4 + k])); return new T.Vector3(e[0] * foot.x + e[1] * foot.y + e[2] * foot.z + e[3], e[4] * foot.x + e[5] * foot.y + e[6] * foot.z + e[7], e[8] * foot.x + e[9] * foot.y + e[10] * foot.z + e[11]); };
    let low = 9; for (let i = 0; i < M.span[act].n; i++) low = Math.min(low, at(M.span[act].at + i).y);
    for (let t = 0; t < 2; t += 1 / 60) { cast.frame(act, t, f); const q = at(f.x).lerp(at(f.y), f.z); q.z += cast.pace(act) * t; if (q.y < low + 0.02) { if (was) { slide += Math.abs(q.z - was); held += 1 / 60; } was = q.z; } else was = null; }
    out.push(`${who ? 'woman' : 'man'} ${act}: ${cast.pace(act).toFixed(2)} m/s, planted foot slides ${(slide / Math.max(held, 0.01)).toFixed(2)} m/s (toe lowest ${low.toFixed(3)} m)`);
  }
  return out;
});
const bad = r.filter((x) => +x.match(/slides ([\d.]+)/)[1] > (/sprint/.test(x) ? 1 : 0.4)); console.log(r.join('\n')); console.log(bad.length ? `${bad.length} skating` : 'feet stay put'); await b.close(); process.exit(bad.length ? 1 : 0);
