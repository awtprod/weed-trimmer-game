// Plays missions badly on purpose, the way people do, and takes a picture at every line that is spoken, with the facts of that moment, so that words and picture can be held
// against each other. With - for a folder it takes no pictures and only counts. Needs the dev server. node tools/says.mjs <mission[,mission]> [wall seconds] [folder] [view] ['{"place":"flint","form":"hp","mood":"night"}'] [ids to wait for, comma separated] ['{"events":["block"],"mortal":true,"after":0.5}'], where after is how long into the line the picture is taken
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
const [ids = 'backup', wall = '55', dir = 'tools/shots/says', view = 'storm', want = '{}', only = '', more = '{}'] = process.argv.slice(2), t0 = Date.now(), tag = `${ids.split(',')[0]}-${view}-${process.pid % 1000}`;
const pics = dir !== '-';
if (pics) mkdirSync(dir, { recursive: true });
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: pics ? { width: 960, height: 540 } : { width: 1280, height: 720 } }), errs = [];
p.on('pageerror', (e) => errs.push(e.stack?.slice(0, 500)));
await p.addInitScript(() => { if (!localStorage.getItem('back-up-save')) localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'low', mouse: false })); });
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`); await p.waitForFunction(() => window.bu, null, { timeout: 90000 });
// Only what they say, the mirror and what pops up: the rest stands in the way of the picture.
await p.addStyleTag({ content: '#goal,#radar,#gap,#chat,#face,#dash,#pads,#turn,.bars,#card { display: none !important }' });
await p.addScriptTag({ path: new URL('./driver.js', import.meta.url).pathname });
await p.evaluate(async ({ view, want, more }) => {
  const g = bu.game, v = bu.voice, f = g.truth, i = bu.input, R = Math.random, dur = await (await fetch('audio/vo/manifest.json')).json();
  Object.assign(window, { T: performance.now(), due: [], cuts: [], spoken: 0, life: 0, mood: 'drive', moodT: 0, way: 1 });
  g.vary = true; g.want = { ...want, seed: undefined }; if (!Object.keys(want).length) g.want = {};
  for (const l of Object.keys(f.constructor.when ?? {})) v.known.add(l);
  for (const l of window.IDS ?? []) v.known.add(l);
  const st = v.update.bind(v); let cur = null;
  // Without sound the length of a line is a guess, so give it the real one.
  v.update = (dt) => { if (v.speaking && v.speaking !== cur) { cur = v.speaking; v.until = v.now + (dur[cur.id]?.dur ?? cur.text.length * 0.055 + 0.4) + 0.12; } st(dt); if (!v.speaking) cur = null; };
  const o = v.onLine; let was = null; v.onLine = (l) => { if (was && g.phase === 'play' && was.end - v.now > 0.25) cuts.push({ id: was.l.id, by: l?.id ?? 'end', heard: +((v.now - was.at) / (was.end - was.at)).toFixed(2), secs: +(v.now - was.at).toFixed(2) }); if (l) spoken++; was = l && { l, at: v.now, end: v.now + (dur[l.id]?.dur ?? l.text.length * 0.055 + 0.4) }; if (l) due.push({ l, at: g.time, facts: facts() }); o(l); };
  const n = (x, d = 0) => (typeof x === 'number' ? +x.toFixed(d) : x);
  window.facts = () => ({ t: n(g.t), gap: n(f.gap), r0: n(f.shape.r0), shape: f.id, str: n(g.tornado.strength, 2), want: g.tornado.want, seen: f.seen, plain: f.plain, look: Object.values(f.view.look).map((q) => +q.toFixed(2)).join('/'), clear: f.view.eye.clear ? { f: f.view.eye.clear.funnel.map((q) => +q.toFixed(1)), both: f.view.eye.clear.both.map((q) => +q.toFixed(1)), twin: +f.view.eye.clear.twin.toFixed(1), subs: f.view.eye.clear.subs } : null, bridge: f.bridge, clouds: f.clouds, subs: f.subs, twin: n(bu.U.uTwin.value.w, 1), twins: f.twins, clos: n(f.closing, 1), spd: n(f.speed), rev: n(f.rev), off: n(f.off), hp: n(f.health), rain: n(f.rain, 1), pel: n(f.pellets, 1), st: f.stones, gust: n(f.gust), wind: n(f.wind), sky: f.mood, form: g.tornado.kind, place: f.place, job: g.mission.id, hit: f.ago('hit') < 4 ? f.hit.kind : '', broke: f.ago('fell') < 4 ? f.broke.kind : '', view: g.mode });
  window.begin = (id) => { bu.menu.h.play(bu.missions.find((m) => m.id === id)); g.mode = view; drive('good'); const d = i.poll; mood = 'drive'; moodT = 9; window.mortal = more.mortal ?? R() < 0.3; window.after = more.after ?? 0.5; if (more.events) g.surprises.start(more.events, true, 5);
    i.poll = () => { d(); if (mood === 'slow') i.back = 0.3; else if (mood === 'stop') Object.assign(i, { back: 0, brake: g.truck.long < -1 ? 1 : 0 }); else if (mood === 'forward') Object.assign(i, { back: 0, brake: 1, steer: 0 }); else if (mood === 'field') i.steer = moodT > 3.6 ? way : 0; else if (mood === 'boost') i.boost = true; }; };
  window.go = (k, pics) => { for (; k > 0; k--) {
    if (bu.menu.open) return 'over';
    if ((moodT -= 1 / 60) < 0) { const r = R(); mood = g.mission.kind === 'trailer' || g.stage ? 'drive' : r < 0.5 ? 'drive' : r < 0.62 ? 'boost' : r < 0.75 ? 'slow' : r < 0.82 ? 'stop' : r < 0.88 ? 'forward' : 'field'; moodT = mood === 'field' ? 4.6 : mood === 'stop' ? 5 : mood === 'forward' ? 3 : 5 + R() * 6; way = R() < 0.5 ? -1 : 1; }
    if (!mortal) g.truck.health = Math.max(g.truck.health, 24);
    if (due.length > 1) due.splice(0, due.length - 1); const q = due[0]; if (q && g.time > q.at + after - 0.1) { if (!pics) return 'line'; bu.tick(T += 1000 / 60); if (g.time > q.at + after) return 'line'; continue; }
    // And how often each line would have been true at all.
    if (!pics && !(g.time - (window.asked ?? -9) < 0.25 && g.time >= asked) && !g.cine) { window.asked = g.time; window.samples = (window.samples ?? 0) + 1; if (f.view.look.body > 3) ((window.bends ??= {})[f.id] ??= []).push(f.view.look.bend); for (const id of LINES) if (f.ok(id)) could[id] = (could[id] ?? 0) + 1; }
    // What can be made out in the picture is measured in the picture, so now and then there has to be one.
    if (pics && !(g.time - (window.drawn ?? -9) < 0.4 && g.time >= drawn)) { window.drawn = g.time; bu.draw(1 / 60); }
    g.update(1 / 60); bu.world.storm(1 / 60); bu.world.debris.update(1 / 60); bu.world.timber.update(1 / 60, bu.world.debris.body); bu.U.uTime.value += 1 / 60;
  } return ''; };
}, { view, want: JSON.parse(want), more: JSON.parse(more) });
const all = await p.evaluate(async () => { const m = await import('/src/audio/voice.ts'); for (const k of m.IDS) bu.voice.known.add(k); window.LINES = m.IDS; window.could = {}; return m.IDS.length; });
const out = [], list = ids.split(','); let runs = 0, n = 0;
while (Date.now() - t0 < Number(wall) * 1000) {
  await p.evaluate((id) => begin(id), list[runs++ % list.length]);
  for (let s = 0; s < 400 && Date.now() - t0 < Number(wall) * 1000; s++) {
    const r = await p.evaluate((pics) => go(pics ? 180 : 1200, pics), pics); if (r === 'over') break; if (r !== 'line') continue;
    const q = await p.evaluate(() => { const q = due.shift(); due.length = 0; return { id: q.l.id, who: q.l.who, text: q.l.text, cap: document.querySelector('#say, .say, #caption')?.textContent ?? '', still: bu.game.truth.ok(q.l.id), ...q.facts }; });
    if (only && !only.split(',').some((k) => q.id.startsWith(k))) continue;
    if (pics) { q.pic = `${tag}-${n++}.jpg`; await p.screenshot({ path: `${dir}/${q.pic}`, type: 'jpeg', quality: 78 }); }
    out.push(q);
  }
}
const cut = await p.evaluate(() => ({ cuts, spoken, could, samples: window.samples, bends: window.bends })), early = cut.cuts.filter((c) => c.heard < 0.7);
if (!pics) writeFileSync(`tools/shots/could-${tag}.json`, JSON.stringify({ n: cut.samples, could: cut.could, bends: cut.bends }));
writeFileSync(`${pics ? dir : 'tools/shots'}/${pics ? '' : 'count-'}${tag}.json`, JSON.stringify(out)); console.log(`${tag}: ${out.length} lines in ${runs} runs, ${new Set(out.map((q) => q.id)).size} different of ${all}, ${out.filter((q) => !q.still).length} no longer true half a second in; ${cut.spoken} started, ${cut.cuts.length} cut off, ${early.length} of them before 70 %: ${early.slice(0, 14).map((c) => `${c.id}<${c.by} ${c.secs}s`).join(', ')}${errs.length ? `, ERRORS ${errs[0]}` : ''}`); await b.close();
