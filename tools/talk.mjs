// Counts what is said over several runs with somebody at the wheel who makes mistakes: how often, how much of it is new, and how often a sentence is cut off.
// node tools/talk.mjs [wall seconds] [mission,mission]. URL points it at another version.
import { chromium } from 'playwright-core';
const wall = Number(process.argv[2] ?? 50), ids = (process.argv[3] ?? 'backup').split(','), t0 = Date.now();
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 320, height: 180 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'low' })));
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`); await p.waitForFunction(() => window.bu, null, { timeout: 90000 });
await p.addScriptTag({ path: new URL('./driver.js', import.meta.url).pathname });
await p.evaluate(async () => {
  const v = bu.voice, g = bu.game, i = bu.input, R = Math.random, dur = await (await fetch('audio/vo/manifest.json')).json(), len = (l) => dur[l.id]?.dur ?? l.text.length * 0.055 + 0.4;
  Object.assign(window, { said: [], cuts: 0, early: 0, secs: 0, talk: 0, mood: 'drive', moodT: 9, way: 1, last: null }); g.vary = true;
  const st = v.update.bind(v); let cur = null; v.update = (dt) => { if (v.speaking && v.speaking !== cur) { cur = v.speaking; v.until = v.now + len(cur) + 0.12; } st(dt); if (!v.speaking) cur = null; };
  const o = v.onLine; v.onLine = (l) => { if (last) { const done = v.now - last.at; talk += Math.min(done, last.len); if (last.len - done > 0.25 && g.phase === 'play') { cuts++; if (done < 0.7 * last.len) early++; } } last = l && { at: v.now, len: len(l) }; if (l) said.push(l.id); o(l); };
  window.begin = (id) => { bu.menu.h.play(bu.missions.find((m) => m.id === id)); drive('good'); const d = i.poll; mood = 'drive'; moodT = 9;
    i.poll = () => { d(); if (mood === 'slow') i.back = 0.3; else if (mood === 'stop') Object.assign(i, { back: 0, brake: g.truck.long < -1 ? 1 : 0 }); else if (mood === 'field') i.steer = moodT > 3.6 ? way : 0; else if (mood === 'boost') i.boost = true; }; };
  window.go = (k) => { for (; k > 0 && !bu.menu.open; k--) {
    if ((moodT -= 1 / 60) < 0) { const r = R(); mood = g.mission.kind === 'trailer' || g.stage ? 'drive' : r < 0.62 ? 'drive' : r < 0.74 ? 'boost' : r < 0.86 ? 'slow' : r < 0.91 ? 'stop' : 'field'; moodT = mood === 'field' ? 4.6 : mood === 'stop' ? 4 : 5 + R() * 6; way = R() < 0.5 ? -1 : 1; }
    g.truck.health = Math.max(g.truck.health, 24); g.update(1 / 60); bu.world.storm(1 / 60); bu.world.debris.update(1 / 60); bu.U.uTime.value += 1 / 60; if (g.phase === 'play') secs += 1 / 60;
  } return bu.menu.open; };
});
let runs = 0;
while (Date.now() - t0 < wall * 1000) { await p.evaluate((id) => begin(id), ids[runs++ % ids.length]); for (let s = 0; s < 40 && Date.now() - t0 < wall * 1000; s++) if (await p.evaluate(() => go(300))) break; }
console.log(JSON.stringify(await p.evaluate((runs) => ({ runs, min: +(secs / 60).toFixed(2), lines: said.length, perMin: +(said.length / (secs / 60)).toFixed(1), different: new Set(said).size, cut: cuts, early, talking: +(talk / secs).toFixed(2) }), runs))); await b.close();
