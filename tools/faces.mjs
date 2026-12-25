// Weed's face camera in every gesture, twice each. node tools/faces.mjs
import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto('http://127.0.0.1:5199/?manual');
await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
await p.evaluate(() => { bu.menu.h.play(bu.missions[0]); bu.game.openT = 9; for (let i = 0; i < 60; i++) bu.game.update(1 / 60); });
for (const g of ['brace', 'point', 'hands', 'radar', 'cheer', 'side', 'across', 'back']) for (const t of [0, 1]) {
  await p.evaluate(({ g, t }) => { const f = bu.game.face; for (let i = 0; i < 50; i++) { f.weed.gesture = g; f.update(1 / 60, 5 + t * 1.37 + i / 60, 20, t ? 0.9 : 0.2, t, 0.1, 0); } for (let i = 0; i < 8; i++) bu.draw(1 / 60); }, { g, t });
  await p.screenshot({ path: `tools/shots/face-${g}${t}.png`, clip: { x: 20, y: 680, width: 345, height: 205 } });
}
await b.close();
