// Weed in the cab, seen from the driver's seat, in every pose. node tools/cab.mjs [name] [pose…]   Q=x,y turns the head (radians right, up). SIZE=960x540
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
const [name = 'cab', ...only] = process.argv.slice(2), [width, height] = (process.env.SIZE || '960x540').split('x').map(Number), [lx, ly] = (process.env.Q || '0.72,-0.2').split(',').map(Number);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width, height } }); p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 600)));
await p.addInitScript(() => localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto((process.env.URL || 'http://127.0.0.1:5199/') + '?manual'); await p.waitForFunction(() => window.bu, null, { timeout: 60000 });
await p.addStyleTag({ content: '#boot, #menu, #hud { display: none !important }' });
await p.evaluate(() => { const g = bu.game; bu.menu.h.play(bu.missions[0]); g.openT = 9; g.mode = 'cab'; bu.scale = 1; bu.input.poll = () => Object.assign(bu.input, { back: 1, steer: 0, brake: 0, boost: false }); for (let i = 0; i < 120; i++) g.update(1 / 60); });
const files = [];
for (const g of only.length ? only : ['brace', 'point', 'hands', 'radar', 'cheer', 'side', 'across', 'back']) for (const t of [0, 1]) {
  await p.evaluate(({ g, t, lx, ly }) => {
    const G = bu.game, w = G.hero.weed; Object.defineProperty(w, 'gesture', { get: () => g, set() {}, configurable: true });
    bu.voice.level = 0; const lv = t ? 0.9 : 0.15; Object.defineProperty(bu.voice, 'level', { get: () => lv, set() {}, configurable: true });
    for (let i = 0; i < 45 + t * 17; i++) { bu.input.look.x = lx; bu.input.look.y = ly; G.truck.health = 100; G.update(1 / 60); bu.U.uTime.value += 1 / 60; }
    for (let i = 0; i < 10; i++) bu.draw(1 / 60);
  }, { g, t, lx, ly });
  files.push(`tools/shots/${name}-${g}${t}.png`); await p.screenshot({ path: files.at(-1) });
}
await b.close();
const c = files.length < 2 ? 1 : 2;
execFileSync('ffmpeg', ['-v', 'error', '-y', ...files.flatMap((f) => ['-i', f]), '-filter_complex', files.length < 2 ? '[0]copy' : `xstack=inputs=${files.length}:fill=black:layout=${files.map((_, i) => `${i % c ? 'w0' : '0'}_${Array.from({ length: Math.floor(i / c) }, () => 'h0').join('+') || 0}`).join('|')}`, '-frames:v', '1', `tools/shots/${name}.jpg`]);
console.log(`tools/shots/${name}.jpg`);
