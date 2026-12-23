// Counts what Weed says over several runs, fast-forwarded with real line lengths, to see how soon anything repeats. node tools/talk.mjs [runs] [mission]
import { chromium } from 'playwright-core';
const runs = Number(process.argv[2] ?? 6), id = process.argv[3] ?? 'backup';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 320, height: 180 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'low' })));
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
console.log(await p.evaluate(async ({ runs, id }) => {
  const dur = await (await fetch('audio/vo/manifest.json')).json(), v = bu.voice, g = bu.game, said = [], out = [];
  const o = v.onLine; v.onLine = (l) => { if (l) { said.push({ id: l.id, who: l.who, t: g.t }); v.until = v.now + (dur[l.id]?.dur ?? 2) + 0.12; } o(l); };
  // The line's length is set right after play() starts it, so set it again on the next step.
  const st = v.update.bind(v); let cur = null; v.update = (dt) => { if (v.speaking && v.speaking !== cur) { cur = v.speaking; v.until = v.now + (dur[cur.id]?.dur ?? 2) + 0.12; } st(dt); if (!v.speaking) cur = null; };
  bu.input.poll = () => Object.assign(bu.input, { back: 0.85, steer: 0, brake: 0, boost: g.t % 20 > 17 });
  for (let r = 0; r < runs; r++) {
    const from = said.length; bu.menu.h.play(bu.missions.find((m) => m.id === id));
    for (let k = 0; k < 60 * 110 && !bu.menu.open; k++) { g.truck.health = 100; g.update(1 / 60); bu.U.uTime.value += 1 / 60; }
    const now = said.slice(from).map((l) => l.id), before = new Set(said.slice(0, from).map((l) => l.id)), uniq = new Set(now);
    out.push(`run ${r + 1}: ${now.length} lines in ${g.t.toFixed(0)}s, ${uniq.size} different, ${[...uniq].filter((i) => before.has(i)).length} heard in an earlier run${r === 0 ? '\n   ' + said.map((l) => `${l.t.toFixed(0)} ${l.id}`).join(', ') : ''}`);
  }
  return out.join('\n');
}, { runs, id }));
await b.close();
