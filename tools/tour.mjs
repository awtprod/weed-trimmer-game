// The menu's pickers, the sign shown on the way to another place, and the opening card. URL=… node tools/tour.mjs
import { chromium } from 'playwright-core';
const [width, height] = (process.env.SIZE ?? '1280x720').split('x').map(Number);
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan'] });
const p = await b.newPage({ viewport: { width, height } }), errs = [];
p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text().slice(0, 200)));
await p.addInitScript(() => localStorage.getItem('back-up-save') || localStorage.setItem('back-up-save', JSON.stringify({ v: 1, seenHelp: true, quality: 'high' })));
await p.goto(process.env.URL || 'http://127.0.0.1:5199/');
let n = 0; const shot = (k) => p.screenshot({ path: `tools/shots/tour-${process.env.TAG ?? ''}${n++}-${k}.png` });
await p.waitForSelector('[data-do=pick]', { timeout: 60000 }); await p.waitForTimeout(800); await shot('title');
await p.click('[data-do=pick]'); await p.click('[data-id=shot]'); await p.waitForTimeout(700); await shot('pick');
const go = async (place, form, k) => {
  await p.selectOption('#pl', place); await p.selectOption('#fm', form);
  const about = await p.textContent('.about'); await p.click('[data-do=go]');
  await p.waitForTimeout(150); const sign = await p.evaluate(() => (document.getElementById('boot').classList.contains('gone') ? '' : document.getElementById('boot-msg').textContent)); if (sign) await shot('drive');
  const t = Date.now(); await p.waitForFunction(() => document.getElementById('boot').classList.contains('gone') && !document.getElementById('card').hidden, null, { timeout: 30000 }); const wait = Date.now() - t;
  await p.waitForTimeout(1500); await shot(k);
  console.log(`${place || 'any'} ${form || 'any'}: "${about}" sign "${sign}" then ${wait} ms. Card: ${(await p.evaluate(() => [...document.querySelectorAll('#card > *')].map((e) => e.textContent).join(' | ')))}`);
  await p.keyboard.press('Escape'); await p.click('[data-do=quit]'); await p.waitForTimeout(400); await p.click('[data-do=pick]');
};
await go('', '', 'first'); await go('caprock', 'lp', 'caprock'); await go('sandhills', '', 'sandhills'); await go('', 'plates', 'any');
console.log('errors:', errs.length ? errs.slice(0, 5) : 'none'); await b.close();
