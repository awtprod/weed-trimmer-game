// The sign across the top of the itch.io page: release/itch/banner.png, 960 wide at twice the size. node tools/itch-banner.mjs
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const f = readFileSync('node_modules/@fontsource-variable/overpass/files/overpass-latin-wght-normal.woff2').toString('base64');
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }); 
const p = await b.newPage({ viewport: { width: 960, height: 226 }, deviceScaleFactor: 2 });
await p.setContent(`<style>@font-face{font-family:O;src:url(data:font/woff2;base64,${f});font-weight:100 900}*{box-sizing:border-box}body{margin:0;background:#00674b;font-family:O;color:#f7f7f0}
.s{position:absolute;left:20px;right:20px;top:20px;bottom:0;border:6px solid #f7f7f0;border-radius:24px;display:flex;align-items:center;justify-content:space-between;padding:0 24px 0 32px}
h1{margin:0;font-size:138px;white-space:nowrap;line-height:1;font-weight:850;letter-spacing:-6px;transform:translateY(10px)}
.y{background:#ffc72c;color:#17211d;border-radius:12px;height:146px;width:300px;flex:none;display:flex;align-items:center;justify-content:center;gap:14px;font-weight:800;font-size:33px;letter-spacing:-.3px}.y span{transform:translateY(3px)}</style>
<div class="s"><h1>Back up!</h1><div class="y"><span>Reverse</span><svg width="54" height="94" viewBox="0 0 54 94"><path d="M18 0h18v48h18L27 94 0 48h18z" fill="#17211d"/></svg><span>only</span></div></div>`);
await p.waitForTimeout(300); await p.screenshot({ path: 'release/itch/banner.png' }); await b.close();
