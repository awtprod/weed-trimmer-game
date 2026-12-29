# Back up!

![Reversing down a highway with a cone tornado close behind](docs/bigcone.jpg)

A browser game about reversing away from tornadoes while storm chaser Weed Trimmer screams "back up!" at you. three.js, TypeScript, Vite. The county, storm, damage, music and effects are generated in code. Vehicles, people and cows are models in `public/models/`; voice lines are files in `public/audio/vo/`.

| | |
|---|---|
| ![A wedge tornado under a dark green storm](docs/wedge.jpg) | ![Five cows on a mattress on the roof of the truck](docs/cows.jpg) |
| ![Separate vortices circling under a golden storm](docs/vortices.jpg) | ![A second, thinner tornado beside the first](docs/twin.jpg) |

Eight places, from the Texas Caprock to the Iowa corn, and six kinds of supercell. Every mission starts in its own and moves on after that, or you pick:

![The eight places, each under a different kind of storm](docs/places.jpg)

A tornado starts as a cloud lowering under the storm. Dust goes round on the ground next, the funnel reaches down to meet it, and in the end it ropes out and the storm makes another. What it kicks up depends on what it stands on.

Rain and hail come out of the dark core beside the storm as bands that cross the road, so you can see them coming, in the sky and on the radar, and drive out of them. Behind most storms there is a clear slot with sun on the road. Dry storms are clear and sharp; wet ones close in round the tornado. You can look around in all three cameras, and nothing but you and the truck ever moves the view.

![Downpour, softball hail on the windshield, a rainbow, hail bouncing on the road, blowing rain, baseball hail](docs/weather.jpg)

Power lines swing in the wind until they clash, and the flash lights up the funnel.

Weed has about 500 lines, and only says what is true at that moment and can be seen in the picture.

![A power flash beside the road lighting a tornado turquoise at night](docs/flash.jpg)

## Run it

    npm ci
    npm run dev        # http://127.0.0.1:5199
    npm run build      # static site in dist/, works from any folder or host
    tools/publish.sh   # build and copy it to a web folder; copy tools/local.env.example to tools/local.env first

Needs WebGL 2. If it runs slowly it lowers its own resolution; Settings has four graphics levels.

## Where things are

| Path | What |
|---|---|
| `src/game/game.ts` | Rules, scoring, camera, what Weed reacts to |
| `src/game/truth.ts` | When each spoken line is true. Checked when it is picked and again when it is about to be heard |
| `src/game/eye.ts` | What can be seen from the camera and in the mirror, past trees, houses, hills, dust and the frame of the windshield; `src/render/gauge.ts` measures how well the tornado stands out |
| `src/game/missions.ts` | The eight missions, endless and open chase: goals, storm, traffic, medal scores |
| `src/render/` | How a frame is put together; `steady.ts` gathers it over several, so wires, aerials and leaves hold still, and `limbs.ts` keeps heads, hands and the steering wheel sharp in that |
| `src/storm/` | Tornado movement and life, cloud and funnel ray-marcher, rain, hail, lightning, dust and leaves on the wind, light moods |
| `src/storm/state.ts` | The one account of the storm: what falls where, what the radar gets back, where lightning strikes. Sky, radar, sound, truck and lines all go by it |
| `src/storm/shine.ts` | What lamps and lightning do in a wet road, and the wakes of wheels in puddles |
| `src/world/` | Terrain, roads, buildings, crops, trees, wires, and how they break |
| `src/world/country.ts` | Gates, tractors, pylons, ponds, old barns and the rest of the countryside |
| `src/world/sway.ts` | How poles, signs, roofs and houses give in the wind before they break |
| `src/world/posts.ts` | Every spot where somebody has a reason to be, and the way from there to a door |
| `src/game/crowd.ts` | The people: what they do, when they have seen enough, and where they run |
| `src/game/skies.ts` | What the weather does during a run |
| `src/world/places.ts` | The eight locations: ground, roads, crops, trees, colours, landmarks |
| `src/storm/forms.ts` | The kinds of parent storm: plates, tower, clear slot, rain |
| `src/storm/arcs.ts` | Power flashes: what sets them off, whose turn it is, and the light they throw on everything |
| `src/vehicle/` | Truck physics and model, traffic, trailer. `cab.ts` says where everything in the cab is |
| `src/chars/` | The people, and how a hand finds and takes hold of a grab bar, a steering wheel or a laptop |
| `src/audio/` | Engine and storm sound, music, voice director |
| `tools/art/` | Scripts that build every file in `public/models/` and `public/tex/` |
| `tools/shoot.sh`, `tools/round.sh` | Stills and gameplay frames, tiled into one sheet for judging the art |
| `tools/cost.mjs` | What each part of a frame costs |
| `tools/view.mjs` | Points a free camera at the storm, a road or flying debris, several views on one sheet |
| `tools/pieces.mjs` | One of every broken shape, close up |
| `src/ui/credits.ts` | Model authors and licences. Must stay reachable by players (CC BY 4.0) |
| `tools/voice/` | The script (`lines.json`) and the generator for the voice files |

To rename the chaser, change `Weed` in `src/ui/menu.ts`, `src/game/missions.ts` and `tools/voice/lines.json`, then regenerate the lines that say it.

## Physics

Winds, damage, hail, rain, lightning and tyre grip were checked against published research. [docs/physics.md](docs/physics.md) lists each number beside the measured one, with its source, and says where the game differs on purpose.

## Voices

Synthetic. Weed is an original voice designed from a text prompt with Qwen3-TTS (Apache-2.0); the radio voices were made with Chatterbox (MIT) from stock Kokoro voices. No recording of a real person was used. See `tools/voice/README.md`.

## Tests

These drive the real game in Chrome with a GPU. Start the dev server first.

    node tools/play.mjs backup                  # a scripted driver plays a mission; --bot sloppy steers like a keyboard
    node tools/ui.mjs d                         # walks every menu; SIZE=390x844 for a phone
    URL=http://… node tools/careless.mjs        # corrupt save, key mashing, resize, pause, fail, retry
    node tools/hold.mjs                         # does anything but the player and the truck move the view? every camera, clumsy driving and a crash
    node tools/look.mjs                         # looking around with the mouse, keys and a finger, and that it stays where it is left
    node tools/arms.mjs                         # does any part of an arm or leg go through anything in the cab? every pose, and all round the wheel
    node tools/cab.mjs                          # every pose from the driver's seat, on one sheet; faces.mjs for the live picture
    node tools/perf.mjs high,medium             # real-time frame rate
    node tools/settle.mjs                       # how a slow machine finds the picture size it can hold, and how many frames come late
    node tools/stalls.mjs                       # nothing may still be built once play has begun, or the picture stops for a moment
    node tools/human.mjs backup 60 full,off ok  # late, clumsy key presses: share of time on the road per steering help
    node tools/wind.mjs 160                     # measures the wind and what it does to parked cars, against the papers
    node tools/speed.mjs                        # speed and storm distance for each pedal
    node tools/deals.mjs                       # starts every mission 12 times and says how alike the goes are
    node tools/vary.mjs trailer routes         # plays a mission on every road it can use; also: events, or a number of random goes
    node tools/look-deal.mjs events            # pictures of the surprises, or skies
    node tools/forward.mjs                      # the forward gear in every mission, and that it is still a bad way to escape
    node tools/mirror.mjs out.png               # flicker in the mirror over a long drive
    node tools/flicker.mjs now title,drive      # how much the picture shimmers, against a very fine drawing of the same moments
    node tools/folk.mjs count                   # is anybody in the road, in a wall, on top of somebody else, or here or gone all at once in plain sight? films them too
    node tools/still.mjs name mulch/shop@60     # paints what moves and what stands still beside the tornado
    node tools/sky.mjs sky backup:300:low       # stills of the storm at a set distance
    node tools/film.mjs storm backup 8          # films the storm and measures how much it moves; --every 6 for a time lapse of its life
    node tools/road.mjs road backup cone,multi  # each tornado shape from the driver's view
    node tools/cows.mjs                         # cows on the roof from four sides
    node tools/cowride.mjs                      # how far roof cows slide at an uneven frame rate, the catch ring, and every loss message
    node tools/topspeed.mjs                     # top speed in every mission, holding S and nothing else
    node tools/portrait.mjs <name>              # every tornado shape as the player sees it, on one sheet
    node tools/probes.mjs                       # throwing a probe and the storm taking it, in pictures
    node tools/wreck.mjs                        # what crashes cost and do to the bodywork, in pictures
    node tools/scraps.mjs                       # torn-off pieces have to land on the ground
    node tools/daylight.mjs                     # the light in each kind of weather, facing the sun and away from it
    node tools/carloft.mjs cone                 # cars and a semi taken by the storm, and the camera when you hit a semi
    node tools/places.mjs                       # builds every location: time, bends, grades, memory
    node tools/tour.mjs                         # picking a place and a storm, the drive there, the opening card
    node tools/loft.mjs                         # the tornado taking the truck and the radar trailer, in pictures
    node tools/radar.mjs                        # the radar pictures of four storms; --agree checks them against what falls on the truck, --cost times them
    node tools/radar.mjs --steady               # nothing on the radar may come or go all at once, and the hook is always joined to the storm; --film shows a run
    node tools/close.mjs name door cow cliff    # pictures from close up of one thing each, to compare surfaces before and after a change
    node tools/tow.mjs full,some,off            # radar trailer: straight line, speed, folding, and whether clumsy drivers get it there
    node tools/spin.mjs                         # which way the tornado and the cloud above it turn; they must match
    node tools/weather.mjs w pour@hp:cab        # any rain or hail in any storm from any camera; --flash=slap sets off a power flash, --film=6 films it
    node tools/bolt.mjs name 70@night 700@dusk  # the same strikes of lightning every time, from near to far
    node tools/versus.mjs <old url> <new url>   # what a frame costs the graphics card in two versions, scene by scene
    node tools/grade.mjs name                   # how the picture is graded, in numbers: 24 scenes over every sky, storm, place and funnel
    node tools/real.mjs name cows:9:8+14        # pictures out of ordinary runs: mission, seed, seconds
    node tools/jumps.mjs                        # nothing in the sky may change all at once: place, size, light, rain
    node tools/leans.mjs                        # do falling trees go through each other, a house or their own stump?
    node tools/pulse.mjs backup:cone:420 24 now # does the storm breathe? films it and measures how steady it holds
    node tools/talk.mjs 60 backup,cows          # how much he says, how much of it is new, and how often he is cut off
    node tools/lines.mjs                        # every line has a recording and a rule for when it is true, and every rule a line; needs no server
    node tools/says.mjs backup,cows 85          # plays badly on purpose and takes a picture at every line, to hold what he says against what there is to see
    node tools/rules.mjs backup,cows 85         # a picture at the first moment each line is allowed, which is the worst it can be
    node tools/listen.mjs backup 20 out.webm    # records the sound
    tools/pictures.sh hero places weather store # takes the pictures on this page and the store page again

## Licences

Vehicles and cows are CC BY 4.0, by the people listed in `src/ui/credits.ts`. People and their motion capture are from Microsoft Rocketbox (MIT, notice in `public/LICENSES.txt`). Ground textures are CC0. The tree generator is EZ-Tree (MIT). The game's own code has no licence yet, so ask before reusing it.
