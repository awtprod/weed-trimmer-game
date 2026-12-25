// How a machine finds the picture size it can hold: every step it takes, and how many frames come late in each five seconds of play. Best run for two versions in turn,
// on a slow card. node tools/settle.mjs [mission] [seconds]   --late lists every late frame
import { chromium } from 'playwright-core';
const [mission = 'backup', secs = '26', late] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const [width, height] = (process.env.SIZE || '1280x720').split('x').map(Number), p = await b.newPage({ viewport: { width, height } }); p.on('pageerror', (e) => console.log('ERROR:', e.message));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto(process.env.URL || 'http://127.0.0.1:5199/'); await p.waitForFunction(() => window.bu && document.getElementById('boot').classList.contains('gone'), null, { timeout: 90000 }); await p.waitForTimeout(2500);
await p.evaluate((m) => bu.menu.h.play(bu.missions.find((q) => q.id === m) ?? bu.missions[0]), mission); await p.waitForFunction(() => bu.game.phase === 'play', null, { timeout: 60000 }); await p.keyboard.down('KeyS');
const r = await p.evaluate((ms) => new Promise((done) => {
  const gaps = [], steps = [], per = [], t0 = performance.now(); let last = 0, n = 0, was = '';
  const f = (t) => {
    const at = (t - t0) / 1000, s = `${bu.pace.scale.toFixed(2)}${bu.pace.trim ? ', ' + bu.pace.trim + ' left out' : ''}${bu.pace.every > 1 ? ', every ' + bu.pace.every : ''}`;
    if (s !== was) steps.push(`${Math.max(0, at).toFixed(1)} s: ${(was = s)}`);
    if (last) { n++; const k = Math.max(0, Math.floor(at / 5)); per[k] ??= 0; if (t - last > 25) { per[k]++; gaps.push(`${at.toFixed(2)} s ${(t - last).toFixed(0)}`); } }
    last = t; performance.now() - t0 > ms ? done({ gaps, steps, per, n }) : requestAnimationFrame(f);
  }; requestAnimationFrame(f); }), +secs * 1000);
console.log(`${mission}: ${r.n} frames, late in each 5 s: ${Array.from(r.per, (x) => x ?? 0).join(' ')}\n  picture size  ${r.steps.join('  |  ')}`); if (late) console.log('  late (ms)  ' + r.gaps.join(', '));
await b.close();
