// Starts the same mission again and again with real key presses, as a player would, and takes a picture of each opening and drive.
// [URL=…] node tools/replay.mjs [goes=4]   writes tools/shots/replay-*.png
import { chromium } from 'playwright-core';
const goes = +(process.argv[2] ?? 4);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const errs = [];
p.on('pageerror', (e) => errs.push(e.message)); p.on('response', (r) => r.status() >= 400 && errs.push(`${r.status()} ${r.url()}`));
await p.goto(process.env.URL || 'http://127.0.0.1:5199/'); await p.waitForSelector('[data-do=play]', { timeout: 60000 });
await p.click('[data-do=play]'); await p.waitForTimeout(400); await p.keyboard.press('Enter');
for (let k = 0; k < goes; k++) {
  await p.waitForTimeout(1500); await p.screenshot({ path: `tools/shots/replay-${k}a.png` });
  const card = await p.evaluate(() => document.querySelector('#card').innerText.replace(/\n+/g, ' / '));
  await p.keyboard.down('KeyS'); await p.waitForTimeout(6000); await p.screenshot({ path: `tools/shots/replay-${k}b.png` });
  console.log(`go ${k + 1}: ${card} | ${await p.textContent('#goal h2')} | ${await p.textContent('#goal .side')} | ${await p.textContent('#gap span')}`);
  await p.keyboard.up('KeyS'); await p.keyboard.press('KeyR');
}
console.log('errors', errs.length ? [...new Set(errs)] : 'none'); await b.close();
