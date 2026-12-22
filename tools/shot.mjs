// Usage: node tools/shot.mjs <out-prefix> <view-query> [...]   One page load, one PNG per view. Needs a GPU.
import { chromium } from 'playwright-core';
const [out, ...views] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const [width, height] = (process.env.SIZE ?? '1280x720').split('x').map(Number);
const p = await b.newPage({ viewport: { width, height } });
let n = 0;
p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.text().includes('ReadPixels') && n++ < 6) console.log(`[${m.type()}]`, (m.text().match(/ERROR:.*/g)?.join(' | ') ?? m.text()).slice(0, 700)); });
p.on('pageerror', (e) => console.log('[pageerror]', e.stack?.slice(0, 800)));
await p.goto('http://127.0.0.1:5199/dev.html');
await p.waitForFunction(() => document.title.startsWith('ready'), null, { timeout: 45000 });
console.log(await p.title());
for (const [i, v] of views.entries()) {
  console.log(i, v, '|', await p.evaluate((q) => (q.includes('ca=') ? window.truckShot(q) : window.shot(q)), v));
  await p.screenshot({ path: `tools/shots/${out}-${i}.png` });
}
await b.close();
