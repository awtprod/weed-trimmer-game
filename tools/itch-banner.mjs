// The picture across the top of the itch.io page, 960x440 drawn at twice that: the game with its name on a highway sign beside the road. Writes release/itch/banner.jpg.
// The shot under it:  SIZE=1920x880 node tools/weather.mjs banner '-@lp@golden@caprock:chase:85:12' --js='bu.wx.arcs.clear();bu.wx.arcs.next=1e9;' --eye=-3.9,0.6,-7.6,5.6,3.4,6,56
// node tools/itch-banner.mjs [shot]
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync } from 'node:fs';
const b64 = (f) => readFileSync(f).toString('base64'), shot = b64(process.argv[2] ?? 'tools/shots/banner-0.png'), font = b64('node_modules/@fontsource-variable/overpass/files/overpass-latin-wght-normal.woff2');
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
try {
  const p = await b.newPage({ viewport: { width: 960, height: 440 }, deviceScaleFactor: 2 });
  await p.setContent(`<style>@font-face{font-family:O;src:url(data:font/woff2;base64,${font});font-weight:100 900}*{box-sizing:border-box}
body{margin:0;width:960px;height:440px;overflow:hidden;position:relative;font-family:O;background:url(data:image/png;base64,${shot}) center/cover}
.post{position:absolute;top:60px;width:13px;height:281px;background:linear-gradient(90deg,#4b4842,#8d877b 45%,#3b3833);-webkit-mask:linear-gradient(#000 92%,#0000)}
.sign{position:absolute;left:24px;top:22px;width:418px;background:#00674b;color:#f7f7f0;border-radius:20px;padding:7px;box-shadow:0 10px 26px #0007}
.edge{border:4px solid #f7f7f0;border-radius:14px;overflow:hidden}h1{margin:0;font-size:95px;line-height:1;font-weight:850;letter-spacing:-4px;white-space:nowrap;text-align:center;padding:21px 0 0;height:122px}
.only{background:#ffc72c;color:#17211d;height:62px;display:flex;align-items:center;justify-content:center;gap:22px;font-weight:800;font-size:34px;margin:0 6px 6px;border-radius:7px}.only span{transform:translateY(3px)}</style>
<i class="post" style="left:96px"></i><i class="post" style="left:350px"></i><div class="sign"><div class="edge"><h1>Back up!</h1><div class="only"><span>Reverse</span><svg width="30" height="46" viewBox="0 0 30 46"><path d="M10 0h10v23h10L15 46 0 23h10z" fill="#17211d"/></svg><span>only</span></div></div></div>`);
  await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(300); mkdirSync('release/itch', { recursive: true });
  await p.screenshot({ path: 'release/itch/banner.jpg', type: 'jpeg', quality: 90 });
} finally { await b.close(); }
