"""Builds the private page with everything the itch.io form needs. Usage: itch-kit.py [--ready]  (--ready once the final zip is in release/)"""
import html, os, re, shutil, sys
ready = '--ready' in sys.argv
md = open('release/itch/page.md').read()
desc = re.sub(r'\*\*(.+?)\*\*', r'<b>\1</b>', html.escape(md.split('## Description')[1].strip(), quote=False))
out, inlist = [], False
for ln in desc.split('\n'):
    if ln.startswith('- '):
        if not inlist: out.append('<ul>'); inlist = True
        out.append(f'<li>{ln[2:]}</li>'); continue
    if inlist: out.append('</ul>'); inlist = False
    if ln.strip(): out.append(f'<p>{ln}</p>')
if inlist: out.append('</ul>')
desc = '\n'.join(out)
env = dict(l.strip().replace('export ', '').split('=', 1) for l in open('tools/local.env') if '=' in l and not l.startswith('#'))
D = env['PUBLISH_DIR'] + '/itch'
os.makedirs(D, exist_ok=True)
for f in ['cover.jpg', 'backup.jpg', 'trunk.jpg', 'bigcone.jpg', 'cows.jpg', 'night.jpg', 'truck.jpg', 'weed.jpg']: shutil.copy(f'release/itch/{f}', D)
if ready: shutil.copy('release/back-up-web.zip', D)
elif os.path.exists(f'{D}/back-up-web.zip'): os.remove(f'{D}/back-up-web.zip')
row = lambda k, v: f'<div class="f"><span>{k}</span><code>{html.escape(v)}</code><button data-c="{html.escape(v)}">Copy</button></div>'
pick = lambda k, v: f'<div class="f"><span>{k}</span><b>{v}</b></div>'
dl = lambda f, t: f'<a class="dl" href="{f}" download>{t}</a>'
game = dl('back-up-web.zip', 'Download the game (zip)') if ready else '<p class="wait">Not ready yet. The new voice is still being made. Everything else can be filled in and saved as a draft now.</p>'
shots = ''.join(f'<a href="{f}.jpg" download><img src="{f}.jpg" alt="Screenshot: {f}"></a>' for f in ['backup', 'trunk', 'bigcone', 'cows', 'night', 'truck', 'weed'])
open(f'{D}/index.html', 'w').write(f'''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Put Back up! on itch.io</title><style>
body{{margin:0;background:#e9ebe4;color:#17211d;font:18px/1.5 system-ui,sans-serif}}main{{max-width:760px;margin:0 auto;padding:36px 20px 80px}}
h1{{font-size:38px;line-height:1.1;margin:0 0 10px}}h2{{font-size:23px;margin:0 0 12px}}section{{background:#fff;border-radius:12px;padding:22px 24px;margin-top:18px}}
.f{{display:grid;grid-template-columns:170px 1fr auto;gap:14px;align-items:center;padding:10px 0;border-top:1px solid #dfe3da}}.f span{{color:#4d5a54}}code{{font:inherit;font-weight:600;overflow-wrap:anywhere}}
button,.dl{{font:inherit;font-weight:700;background:#00674b;color:#fff;border:0;border-radius:8px;padding:10px 18px;cursor:pointer;text-decoration:none;display:inline-block}}button:focus-visible,a:focus-visible{{outline:3px solid #f0b01f;outline-offset:2px}}
.shots{{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px}}.shots img,.cover{{width:100%;border-radius:8px;display:block}}.cover{{max-width:320px;margin-bottom:14px}}.wait{{background:#fff3cf;border-radius:8px;padding:12px 16px;margin:0}}
#d{{border:1px solid #dfe3da;border-radius:8px;padding:4px 18px;margin:14px 0 0;max-height:300px;overflow:auto}}a{{color:#00674b}}a.dl{{color:#fff}}@media(max-width:600px){{.f{{grid-template-columns:1fr auto}}.f span{{grid-column:1/-1}}}}</style>
<main><h1>Put Back up! on itch.io</h1><p>Go down the itch.io form and copy each piece from here.</p>
<section><h2>1. Open the form</h2><p>Log in or make a free account, then the new game page opens.</p><a class="dl" href="https://itch.io/game/new" target="_blank" rel="noopener">Open itch.io</a></section>
<section><h2>2. Top of the form</h2>{row('Title','Back up!')}{row('Short description','Drive backwards away from a tornado while a storm chaser screams at you.')}{pick('Kind of project','HTML')}{pick('Release status','Released')}{pick('Pricing','No payments')}</section>
<section><h2>3. Cover image</h2><img class="cover" src="cover.jpg" alt="Cover: the truck backing away from a tornado">{dl('cover.jpg','Download cover')}</section>
<section><h2>4. Game file</h2>{game}<p>After it uploads, tick <b>This file will be played in the browser</b>. Then set:</p>{pick('Embed','Click to launch in fullscreen')}{pick('Mobile friendly','On, landscape')}</section>
<section><h2>5. Description</h2><button id="cd">Copy description</button><div id="d">{desc}</div></section>
<section><h2>6. Details</h2>{pick('Genre','Racing')}{row('Tags','tornado, driving, funny, parody, 3d, arcade')}{pick('AI disclosure','Yes: code, graphics and sound')}</section>
<section><h2>7. Screenshots</h2><p>Click each one to download it.</p><div class="shots">{shots}</div></section>
<section><h2>8. Save, try it, then publish</h2><p>Save the page as a <b>Draft</b> and press play once to check that it runs. Then change visibility to <b>Public</b> and save again. The link works right away. A first game can take a few business days to appear in itch.io search.</p></section></main>
<script>const say=(b,t)=>{{const o=b.textContent;b.textContent=t;setTimeout(()=>b.textContent=o,1400)}};
document.querySelectorAll('[data-c]').forEach(b=>b.onclick=()=>navigator.clipboard.writeText(b.dataset.c).then(()=>say(b,'Copied'),()=>say(b,'Select it by hand')));
cd.onclick=()=>navigator.clipboard.write([new ClipboardItem({{'text/html':new Blob([d.innerHTML],{{type:'text/html'}}),'text/plain':new Blob([d.innerText],{{type:'text/plain'}})}})]).then(()=>say(cd,'Copied'),()=>say(cd,'Select it by hand'));</script></html>''')
print('kit written', 'with game' if ready else 'without game')
