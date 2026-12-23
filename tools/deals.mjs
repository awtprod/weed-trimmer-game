// How different are repeats? Starts every mission many times and compares neighbours. node tools/deals.mjs [times=12] [mission to list]
import { chromium } from 'playwright-core';
const [times = '12', list = 'backup'] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 320, height: 200 } });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'low', runs: { shot: 'junk', cows: { n: 'x', last: [1, null] } } })));
await p.goto(`${process.env.URL || 'http://127.0.0.1:5199/'}?manual`);
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
console.log(await p.evaluate(({ times, list }) => {
  const g = bu.game, out = []; g.vary = true;
  for (const m of bu.missions) {
    const D = [];
    for (let k = 0; k < times; k++) { bu.menu.h.play(m); const q = g.mission; D.push({ road: `${q.road}${Math.round(q.s / 300)}${q.dir}`, sky: q.mood, storm: `${q.shape}>${q.life.arc[0]}`, events: [...g.dealt.events].sort().join('+'), side: g.dealt.side?.id ?? '-', said: [bu.voice.speaking, ...bu.voice.queue].map((l) => l?.id).join('+'), note: g.dealt.note }); }
    const same = (k) => D.slice(1).filter((d, i) => d[k] === D[i][k]).length, kinds = (k) => new Set(D.map((d) => d[k])).size;
    const alike = D.slice(1).map((d, i) => ['road', 'sky', 'storm', 'events', 'side', 'said'].filter((k) => d[k] === D[i][k]).length);
    out.push(`${m.id.padEnd(8)} different in ${times} goes: roads ${kinds('road')} skies ${kinds('sky')} storms ${kinds('storm')} surprise sets ${kinds('events')} side jobs ${kinds('side')} openings ${kinds('said')} | same as the go before: road ${same('road')} sky ${same('sky')} surprises ${same('events')} side ${same('side')} | most alike two in a row: ${Math.max(...alike)} of 6`);
    if (m.id === list) D.forEach((d, i) => out.push(`   ${i + 1}. ${d.note || 'as written'} | ${d.storm} | ${d.events} | ${d.side} | ${d.said}`));
  }
  return out.join('\n') + `\nsave ${JSON.stringify(bu.save.runs).length} bytes`;
}, { times: +times, list }));
await b.close();
