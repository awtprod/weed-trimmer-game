#!/bin/bash
# pictures.sh [part…]: takes the pictures in the README and on the store page again, from the game as it is now. Parts: hero places weather store. Look at every one before you keep it.
# Dev server must be up. Needs WORK in tools/local.env, as suite.sh does.
cd "$(dirname "$0")/.."; [ -f tools/local.env ] && . tools/local.env; G=${WORK:?set WORK in tools/local.env}/gpu-run.sh; S=tools/shots; parts=" ${*:-hero places weather store} "
want(){ [[ $parts == *" $1 "* ]]; }
calm='bu.wx.arcs.clear();bu.wx.arcs.next=1e9;' # no power flash just then, or it paints the funnel blue
jpg(){ ffmpeg -nostdin -v error -y -i "$S/$1.png" -vf "scale=${3:-1600}:-2" -q:v 3 "docs/$2.jpg"; }
if want hero; then
  (SIZE=1600x900 $G tools/weather.mjs ph '-@classic@golden@flint:chase:170:10' --hud --js="$calm" | grep -i error; jpg ph-0 bigcone) &
  (SIZE=1600x900 $G tools/weather.mjs pf 'drops@classic@night@mulch:chase:190:9' --flash=slap,110 | grep -i error; jpg pf-0 flash) &
  (SIZE=1600x900 $G tools/view.mjs pw 'backup@hp@green@mulch:wedge:420:-6:13:72' | grep -i error; jpg pw-0 wedge) &
  (SIZE=1600x900 $G tools/view.mjs pv 'backup@classic@golden@flint:multi:170:-3:13:62' 'backup@classic@supercell@sandhills:trunk+twin:200:-6:13:62' | grep -i error; jpg pv-0 vortices; jpg pv-1 twin) &
  wait
fi
if want places; then
  v=(caprock:lp:golden:rope panhandle:mothership:steel:stovepipe flint:classic:supercell:cone sandhills:plates:dusk:cone corn:bell:golden:needle pines:classic:green:cone:trailer:260 badlands:classic:dust:dusty mulch:classic:supercell:multi)
  n=("Texas Caprock, low-precip corkscrew" "Oklahoma Panhandle, mothership" "Kansas Flint Hills, classic with the clear slot" "Nebraska Sandhills, stack of plates" "Iowa Corn Belt, bell" "Mississippi pines, classic" "Dakota Badlands, classic" "Mulch County, classic")
  a=(); for q in "${v[@]}"; do IFS=: read -r p f m s k g <<< "$q"; a+=("${k:-backup}@$f@$m@$p:$s:${g:-520}:-2:15:76"); done
  for i in 0 2 4 6; do (SIZE=1400x788 $G tools/view.mjs pp$i "${a[@]:i:2}" | grep -i error) & done; wait
  f=(); g=""; l=""; for i in 0 1 2 3 4 5 6 7; do f+=(-i "$S/pp$((i / 2 * 2))-$((i % 2)).png"); g+="[$i]scale=700:394,drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf:text='${n[i]}':x=14:y=h-34:fontsize=19:fontcolor=white:borderw=2[v$i];"; l+="[v$i]"; done
  ffmpeg -nostdin -v error -y "${f[@]}" -filter_complex "$g${l}xstack=inputs=8:layout=0_0|w0_0|0_h0|w0_h0|0_h0+h1|w0_h0+h1|0_h0+h1+h2|w0_h0+h1+h2" -frames:v 1 -q:v 3 docs/places.jpg
fi
if want weather; then
  v=('pour@hp@supercell@corn:chase:210' 'soft@plates@supercell@mulch:cab:190:9' 'sun@lp@golden@mulch:chase:260' 'cover@mothership@steel@mulch:chase:200:12' 'sheets@hp@steel@flint:chase:150' 'base@classic@dusk@sandhills:chase:200:8')
  for i in 0 2 4; do (SIZE=1600x900 $G tools/weather.mjs px$i "${v[@]:i:2}" | grep -i error) & done; wait
  f=(); g=""; l=""; for i in 0 1 2 3 4 5; do f+=(-i "$S/px$((i / 2 * 2))-$((i % 2)).png"); g+="[$i]scale=800:450[v$i];"; l+="[v$i]"; done
  ffmpeg -nostdin -v error -y "${f[@]}" -filter_complex "$g${l}xstack=inputs=6:layout=0_0|w0_0|0_h0|w0_h0|0_h0+h1|w0_h0+h1" -frames:v 1 -q:v 3 docs/weather.jpg
fi
if want store; then
  (SIZE=1600x900 $G tools/weather.mjs ps0 '-@classic@supercell@corn:chase:170:13' --hud | grep -i error; jpg ps0-0 backup) &
  (SIZE=1600x900 $G tools/weather.mjs ps1 'drops@classic@night@panhandle:chase:170:7' --hud --flash=slap,120 | grep -i error; jpg ps1-0 night) &
  (SIZE=1600x900 $G tools/weather.mjs ps2 '-@lp@golden@caprock:chase:150:7' --hud --js="bu.game.tornado.morph('trunk');for(const k of Object.keys(bu.game.tornado.shape))if(typeof bu.game.tornado.shape[k]==='number')bu.game.tornado.shape[k]=bu.game.tornado.target[k]" | grep -i error; jpg ps2-0 trunk) &
  ($G tools/cover.mjs classic@golden@flint 190 8 --pick=${COVER:-b} | grep -i error) &
  wait
  (SIZE=1600x900 $G tools/weather.mjs ps3 '-@classic@supercell@flint:chase:170:8' --eye=-4.4,0.7,-8.6,2,4.6,6,56 | grep -i error; jpg ps3-0 truck) &
  (SIZE=1600x900 $G tools/weather.mjs ps4 '-@classic@supercell@sandhills:chase:210:8' --mission=cows --eye=-4.6,3.9,-7.6,1.1,3.5,3,54 --js="$calm const g=bu.game;g.dropT=1e9;g.win=()=>{};for(let n=0;n<5;n++){const c=g.cattle.spawn(g.truck.p.x,g.truck.p.z);c.state='roof';c.landed=0;c.from.set(0.6,2.3,-1);g.roof.push(c)}for(let k=0;k<360;k++)step()" | grep -i error; jpg ps4-0 cows) &
  (SIZE=1600x900 $G tools/weather.mjs ps5 '-@classic@supercell@mulch:cab:70:8' --js="bu.input.look.x=0.98;bu.input.look.y=-0.12;Object.defineProperty(bu.voice,'level',{get:()=>0.9,set(){},configurable:true});for(let k=0;k<200;k++)step()" | grep -i error; jpg ps5-0 weed) &
  wait; mkdir -p release/itch; cp docs/{backup,trunk,bigcone,night,truck,cows,weed}.jpg release/itch/
fi
ls -la docs/*.jpg | awk '{print $5, $6, $7, $8, $9}'
