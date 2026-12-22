// Real-time frame rate over a few seconds of play, per graphics setting. node tools/perf.mjs high,medium
import { chromium } from 'playwright-core';
const [width, height] = (process.env.SIZE ?? '1920x1080').split('x').map(Number);
for (const q of (process.argv[2] ?? 'high').split(',')) {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
  const p = await b.newPage({ viewport: { width, height } });
  await p.addInitScript((q) => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: q })), q);
  await p.goto('http://127.0.0.1:5199/');
  await p.waitForFunction(() => window.bu, null, { timeout: 45000 });
  await p.click('[data-do=play]');
  await p.keyboard.down('KeyS');
  const r = await p.evaluate(async () => {
    const out = [];
    for (let k = 0; k < 4; k++) {
      let n = 0, w = 0, cpu = 0;
      const t0 = performance.now();
      let l = t0;
      await new Promise((d) => { const f = () => { const t = performance.now(); w = Math.max(w, t - l); l = t; n++; t - t0 > 3000 ? d() : requestAnimationFrame(f); }; requestAnimationFrame(f); });
      const c0 = performance.now(); for (let i = 0; i < 5; i++) bu.game.update(1 / 60); cpu = (performance.now() - c0) / 5;
      out.push(`${(n / 3).toFixed(0)}fps worst ${w.toFixed(0)}ms scale ${bu.scale.toFixed(2)} sim ${cpu.toFixed(1)}ms`);
    }
    return out.join(' | ') + ` calls ${bu.r.info.render.calls} tris ${(bu.r.info.render.triangles / 1e6).toFixed(2)}M`;
  });
  console.log(q, r);
  await p.screenshot({ path: `tools/shots/perf-${q}.png` });
  await b.close();
}
