# Where the physics numbers come from

What the game uses, what was measured in the real world, and where the two differ on purpose. "Read" means the full text was read, "abstract" means the published abstract, and "second-hand" means the number was found quoted elsewhere and the original was not available to check.

## The tornado's wind (`windAt` in `src/world/debris.ts`)

| What | Real world | In the game | Source |
|---|---|---|---|
| Direction | Rotating updrafts turn cyclonically (counter-clockwise from above in the northern hemisphere) almost everywhere | Everything turns counter-clockwise: funnel, second funnel, debris, dust, scud, wall cloud, rain, wind. Streaks and inflow arms are wound to match: they climb to the right on the near side | [1] abstract |
| Fall-off outside the core | Speed falls as r^-a. a = 0.5 to 0.7 (Dimmitt), 0.67 (Spencer), 0.5 to 0.6 (Mulhall) | r^-0.67. Inside the core, speed rises in step with distance | [2] read |
| Peak speed | Median 55 to 60 m/s, middle half 50 to 85, highest 135 | 55 m/s for a rope, 59 for a cone, 70 for multi-vortex, 84 for the wedge, rising and falling by a tenth | [3] read, [4] abstract |
| Wide ones are stronger | More likely, not certain | Peak grows with width | [5] abstract |
| Height of the strongest wind | About 5 m up, possibly lower. 15% weaker by 10 m, about 20% weaker by 40 m | 12% weaker by 10 m, 19% by 40 m | [6] read |
| Inflow | 1 to 7 m/s in a small tornado, nearly all of it below 10 to 14 m. Up to 23 m/s and deeper in a very large one | 7 to 10 m/s just outside the core at 3 m, 2 to 3 at 30 m; deeper in wide ones | [6], [7] read |
| Up and down | Air sinks down the middle of a big tornado, spreads out along the ground, meets the inflow about two thirds of the way to the strongest wind and goes up there: 35 to 41 m/s aloft but only about 6 near the ground | The same pattern in wide ones: 21 m/s down the middle and 38 up round it, 100 m above the ground, building from nothing at the surface. Small ones rise throughout | [7] read |
| Moving storm | A moving vortex's own travel adds to the wind on one side | Travel speed is added, so the right-hand side is stronger | textbook; no source checked |
| Core widens with height | About 16 degrees off vertical | The same | [7] read |
| Strength comes and goes | Over 2 to 3 minutes. It shrinks as it strengthens, after a surge of inflow. About a minute before it dies the air at the ground turns outward | The same order of events, squeezed into about 24 seconds | [6], [7] read |
| Suction vortices | Several at once, bunched on one side; each about a fifth of the core across; just inside the strongest wind; travelling at 0.5 to 0.9 of it; gusts 1.2 to 1.5 times the average; half of each one's change of wind within 50 m of its middle; over 50 m/s of change in under a second when one hits; at least 40 s each; some merge; half as strong 500 m up | 4 to 5 at once, bunched; the same sizes and places; 0.7 of the peak; gusts 1.4 times the average; half the change within a quarter of the radius; 57 m/s inside a second; 16 to 40 s each; they merge; the same fall with height. The ones you see are the ones that hit you | [8] read |
| Pressure | About 80 hPa lower in the middle at 80 m/s | What the probes report comes from the same formula: 48 hPa at 59 m/s, 88 at 80 | [7] read |

## Things the wind hits

| What | Real world | In the game | Source |
|---|---|---|---|
| Parked cars, by the strongest wind that reached them: stayed / shifted / rolled, % | 959 vehicles. EF0 90/10/0, EF1 72/24/4, EF2 56/39/5, EF3 33/52/16, EF4 40/46/14, EF5 0/69/31 | Storms driven over 1,300 parked cars: EF0 95/5/0, EF1 82/12/5, EF2 58/33/9, EF3 40/46/14, EF4 23/63/15, EF5 6/75/19 | [10] read |
| Which way it faces | Sedan goes over at 51 to 67 m/s, minivan at 58 to 80. Easiest at 45 degrees to the wind, about 20% harder side on, hardest end on. 291 vehicles beside damaged houses: 28% moved and 4% tipped in F1 and F2, 50% and 18% in F3 and F4 | The same angles and weights. It skids first, swings end on like a weathervane, and only then may roll. Every car has its own luck | [9] read |
| Truck in a crosswind | A parked chase pickup took a 47 m/s gust and a research car 44 m/s without moving | 4.6 t; pushed with 42% of the real side force, so wind alone never slides it. At full force it would go at just under 90 m/s on dry road, 75 on wet. Other drivers hold their cars up to 47 | [9] read, plus drag arithmetic |
| Barn roof panels, walls | 33 to 40 m/s, 43 | 31 to 34, 40 | [11] read |
| House roof cover, roof, outer walls | 35, 55, 59 m/s | 34 to 36, 44, up to 62 | [11] read |
| Mobile home roof, whole unit | 33 to 40, 44 to 49 | 36, 46 | [11] read |
| Wooden power poles, crossarms | 53, 44 | 53, 44 | [11] read |
| Fuel station canopy sheets | 41 | 41 | [11] read |
| Trees uprooted, snapped | 39 to 42, 46 to 48 | From 40, likelier the stronger it blows | [11] read |
| Flying debris | Acceleration = 0.6 x drag coefficient x area / mass x speed squared | The same, from each piece's own size and weight, plus lift for tumbling sheets | standard drag law |

## What gives before it breaks

| What | Real world | In the game | Source |
|---|---|---|---|
| How fast a tree swings | A sycamore: 0.26 times a second. Taller and thinner ones are slower | 4.5 / height in metres, so 0.3 for 15 m, between 0.27 and 1.5 | [18] abstract, [19] second-hand |
| How a tree gives | Its crown is pressed together and streams out behind, as far as it will go by 17 to 21 m/s in one study and 25 to 28 in another | The side facing the wind is pressed in and the rest streams out. Later than that: a third of the way at 20 m/s, two thirds at 30, nine tenths at 45, so you can see it get worse | [20] read |
| Wooden houses | One storey 7 to 14 times a second, two storeys 4 to 8, dying down by 8 to 10% | 4.5 times, 8% | [21] second-hand |
| Wooden power poles | From about twice a second | 1.6 times, 3% | [22] second-hand for the rate, damping chosen |
| Lamp posts | Very tall ones 0.3 to 0.6 times a second, dying down by 0.5 to 0.8% | Short ones: 2.6 times, 1.2% | [23] second-hand |

How far things go over (the top of a tree by up to a third of its height, a power pole by about half a metre), how roof sheets, awnings and signs flap, how cars rock on their springs (six degrees at most) and all that tumbles past were chosen by eye. We found no measurements of those.

## People

| What | Real world | In the game | Source |
|---|---|---|---|
| In a wind | It gets in the way from about 9 m/s, walking is hard from 15, dangerous from 20. A gust of 12 from the side can take your balance | They go for shelter once it blows 12 to 19 m/s where they stand, brace from 17, stagger in gusts from 19 and cannot get anywhere past 29 | [24], [25] second-hand; the exact limits chosen |
| Leaning into it | | As far as the push of the wind asks of somebody of ordinary size: 7 degrees at 15 m/s, 20 at 25 | drag arithmetic |
| What to do | Get into a sturdy building or a cellar, not a shed or a mobile home. With a car, drive to shelter if there is time. Otherwise get down, cover your head, or lie in a ditch | That. Chasers by the road stay to film for as long as their nerve holds, then drive off, or lie down in the ditch if the storm is too near for that | [26] read, the ditch second-hand |

## The truck

| What | Real world | In the game | Source |
|---|---|---|---|
| Grip | Dry asphalt 0.76 sliding to 1.17 peak, wet about 0.8 peak falling to 0.5, gravel 0.55 to 0.6, grass 0.35 to 0.45 dry and 0.15 to 0.25 wet | 1.0, 0.7, 0.62, 0.47 dry and 0.33 wet | second-hand |
| Weight | HUMMER H2 about 2,900 kg | 4,600 kg with armour | second-hand |
| Reverse speed | 2.29 reverse gear x 4.10 axle on the game's tyres gives 28 m/s at 4,500 rpm | 29 m/s (65 mph) | gear ratios second-hand, then arithmetic |
| Rolling drag | 0.02 on rolled gravel, 0.05 unpaved, 0.10 to 0.35 in a field | 0.016 road, 0.036 dirt, 0.09 grass | second-hand |
| Bounce in a crash | 0.33 at a crawl, falling to 0.15 | Same | [12] abstract |

## The parent storm

| What | Real world | In the game | Source |
|---|---|---|---|
| Kinds of supercell | Classic: a large, flat base with heavy rain beside the updraft. Low-precipitation: a corkscrew or barber pole with little rain near it. High-precipitation: rain and hail wrap round and hide the tornado. A storm can change from one to the next | Classic, low-precip, high-precip and three smooth ones named after their looks: mothership, stack of plates, bell. Each has its own base, rain, hook, hail, anvil and flanking towers. A new storm in an open chase and each stage of the endless one is another kind | [16] second-hand; the smooth ones from photographs |
| Rear-flank downdraft | Air sinks behind the storm and wraps round the wall cloud, which shows as a clear or bright slot beside it [27]. The rain and dry air can go at least two thirds of the way round the tornado, like a horseshoe [28] | The slot is cut out of the base right up to the wall cloud, counter-clockwise from the rain: widest at the rear and narrowing to a hook on the near side. It is full in a classic storm, about half in a high-precipitation one and slight in a low-precipitation one | [27] read, [28] second-hand. How many metres wide it is: chosen by eye, no measurement found |
| Where the rain is | Carried counter-clockwise round the north side of the updraft. Low-precipitation: a small, light core well away from it. Classic: a heavy core that ends abruptly short of the rain-free base. High-precipitation: it can wrap the whole rotating updraft [16] | Same, with a hard edge on the classic core and curtains swinging round the back of the tornado in the wet ones | second-hand |
| Smooth storms | Moist air lifted in layers makes a stack of plates, each wider than the one below, with a ridged tower on top | Up to seven plates of uneven size and spacing, none quite centred on the one below, torn at the rim and reaching out toward the rain | photographs |
| Downdraft surge | Peak 1-second winds of 40 m/s at two stations beside a violent tornado, the average up by 14 m/s | A gust event of 13 to 29 m/s for about eight seconds, across the road, with dust | [17] abstract, and the passage on winds |

## Rain, hail and lightning

| What | Real world | In the game | Source |
|---|---|---|---|
| Rain | 9.65 - 10.3 e^(-0.6 D) m/s: 8 to 9.4 for 3 to 6 mm drops | 7.6 to 9.2 | [13] formula second-hand |
| Drops as streaks | A camera at 1/60 s smears a 9 m/s drop over 15 cm, more in wind or from a moving truck | Each streak is as long as the drop goes in 26 ms, past the truck and with the wind on it | arithmetic |
| How far you can see | 1.4, 0.9, 0.6 and 0.46 km in 25, 50, 100 and 150 mm/h of rain, so a tornado 170 m off keeps a third to a quarter of its contrast in the last two | In a downpour the veil of rain leaves it half, and the streaks in front take a part of that. It comes and goes behind sheets of rain | worked out from the usual (Marshall-Palmer) drop counts, not from a measurement |
| Hail | 8.39 D^0.67 m/s with D in cm: 17.5 at 3 cm, 31 at 7 cm | Same formula, 3 to 7 cm stones | [14] formula second-hand |
| Lightning | Three to five strokes a flash, about 60 ms apart | Same | [15] abstract for the gap, count second-hand |
| Kinks in the channel | It turns by about 17° from one stretch to the next [30], and looks as jagged close up as from afar | 14 to 17° as seen from the side, in pieces from under a metre close by to some 25 m on the horizon | Hill (1968) as quoted in [30] |
| Thunder | Sound travels 343 m/s | Arrives after distance / 343 seconds | textbook |

## The radar

| What | Real world | In the game | Source |
|---|---|---|---|
| What rain gives back | Z = 300 R^1.4 with R in mm/h, the weather service's rule for storms: 25 dBZ at 1 mm/h, 53 at 100 | Same formula. The heaviest rain in the game counts as 100 mm/h | general knowledge, not looked up |
| Hail | Mostly above 55 to 60 dBZ | 57 for pea size to 68 for softballs, most of it next to the updraft | general knowledge; the numbers were chosen |
| Colours | One every 5 dBZ: blues, greens, yellow and orange, reds, magenta from 65 | Same, a little darker, with nothing shown under 10 dBZ. Each square differs a little from the next, as the cells of a real one do | general knowledge |
| Shape | A wing of rain with a sharp edge toward the inflow, heaviest at its root beside the updraft and ragged at the far end. From the root a hook runs counter-clockwise round the tornado, with a clear notch inside it and a tight ball of debris at its tip | Same, laid over the rain the sky draws, and always one piece: the hook is drawn out of the core, comes further round as the storm winds up and draws back when it dies. A wet storm has a thick hook, a dry one a thin one. When rain closes round the tornado it comes round after the hook, counter-clockwise. A wide tornado's ball has a weak middle | looked at beside published radar pictures of about a dozen storms, among them Moore 1999, Mayfield 2021 and Barnsdall 2024; matched by eye, not measured |
| How it is made | The beam goes round and replaces the picture as it passes | The laptops do that, once in about 3 s. A real one takes minutes. The corner map has a new picture two to four times a second | chosen |
| Rain over the road | Showers and hail are let out along the edge of the storm, and it takes minutes for them to form and rain out | They come out of the core, over the road and back into the rain ahead of the storm, joined to it all the way. They take about 5 s to form and 6 s to rain out, so nothing on the map comes or goes from one picture to the next | the pictures above, by eye; times chosen |

## Power lines

| What | Real world | In the game | Source |
|---|---|---|---|
| What flashes | Lines that touch, are pushed onto the ground or hang from broken poles, and transformers. A point near the ground, blue-green, white or orange, that lights the funnel from below. Several in a row mean damage on the ground [29] | The same four: wires thrown together, a pole giving way, a live wire on the ground, a transformer. Blue-white to green, and a transformer burns out orange. They light the funnel, cloud, rain, road and everything near. Within 75 m of the camera they are held back, or one across the road would white out the picture | [29] read |
| How long | Not found | 0.3 s for a clash, 0.4 s for a pole, about 1 s for a wire on the ground or a transformer | chosen |
| Wires in wind | They swing out sideways and gallop up and down, by up to about their own sag | They begin at 8 m/s and are at it in full by about 24 m/s. Wires clash where it blows more than 20 m/s | general knowledge, not looked up; the 20 m/s was chosen |
| How often | Not found | 15 to 20 a minute, some seconds apart. A tornado running along a line would snap a pole a second, and if each lit up the sky it would strobe | chosen |

## Different on purpose

- **Crosswind on the truck.** The side push is under half of what it should be. At full strength, the wind 500 ft from the widest tornado used up the grip the truck needed to get round a bend.
- **Size and speed of the storm.** The median tornado has its strongest wind about 150 m from the centre [3]. Most of ours are smaller so they fit on a road, and they keep pace with you.
- **Shape changes.** A typical tornado lasts about 10 minutes [3]. Ours goes through its life in about two.
- **Cars on your way out** hold on until 75 m/s. With the survey's odds alone, the road behind you fills up with sliding cars and nobody gets through.
- **Cloud base** is about 450 m up, lower than most, so the storm fits in view.
- **Cows** feel about six times the wind a real 670 kg cow would. They are supposed to fly.
- **Being picked up.** The core lifts the truck whenever it reaches you. A 4.6 tonne truck would often stay down in a weaker one.
- **Boost** takes the engine past its limit.
- **Everybody lives.** People dive clear and cows walk it off.
- **Traffic in the core.** Any car, van or semi the core reaches is picked up, carried round and thrown. By the survey above even an EF5 leaves about three in ten where they stood. How high they go (14 to 110 m, semis lowest) was chosen for looks.
- **The places.** The roads are the same ones bent and mirrored, with the ground, crops, trees and landmarks of each region around them. Hills and bluffs are the right kind of shape, not a map of anywhere.
- **The radar trailer.** Nobody backs a trailer up at 60 mph. Its tyres slip more with speed than real ones, so it swings slowly enough to steer, and a folded trailer straightens by itself because the gearbox cannot pull forward. These numbers were chosen for play, not measured. When the tornado takes the truck, the trailer and then its dish fly as loose boxes in the same wind field, with 75% of their weight carried like the truck's; when the hitch and the dish let go is set by a timer, not by a breaking strength.

## What the tornadoes look like

The twelve shapes follow footage of real ones, mainly "Every Type of Tornado Explained" by Pecos Hank (https://www.youtube.com/watch?v=z_WiMgPClW4). Nothing from the video is in the game; it was used to look at. What it changed: most funnels end in a point inside a wider ring of dust, their skin is soft and nearly smooth, a landspout is a tube of dust with little cloud in it, a dust column can hide everything under a pale collar, and a multi-vortex shows separate legs that come, go and merge.

`node tools/wind.mjs 160` measures the wind and the parked cars again.

## Sources

1. "A Global Survey of Rotating Convective Updrafts in the GFDL X-SHiELD 2021 Global Storm Resolving Model" (2023). https://doi.org/10.1029/2022jd037823
2. Bělík, Dahl, Dokken, Potvin, Scholz, Shvartsman, "Possible implications of self-similarity for tornadogenesis and maintenance". https://arxiv.org/abs/1806.04505 (table 1 collects the radar studies)
3. Rotunno (2013), "The Fluid Dynamics of Tornadoes", Annual Review of Fluid Mechanics 45. https://doi.org/10.1146/annurev-fluid-011212-140639
4. Wurman, Kosiba, White, Robinson (2021), "Supercell tornadoes are much stronger and wider than damage-based ratings indicate", PNAS. https://doi.org/10.1073/pnas.2021535118
5. Brooks (2004), "On the Relationship of Tornado Path Length and Width to Intensity". https://doi.org/10.1175/1520-0434(2004)019<0310:otrotp>2.0.co;2
6. Kosiba, Wurman (2013), "The Three-Dimensional Structure and Evolution of a Tornado Boundary Layer". https://doi.org/10.1175/waf-d-13-00070.1
7. Lee, Wurman (2005), "Diagnosed Three-Dimensional Axisymmetric Structure of the Mulhall Tornado on 3 May 1999". https://doi.org/10.1175/jas3489.1
8. Wurman (2002), "The Multiple-Vortex Structure of a Tornado". https://doi.org/10.1175/1520-0434(2002)017<0473:tmvsoa>2.0.co;2
9. Schmidlin and others (2002), "Unsafe at Any (Wind) Speed? Testing the Stability of Motor Vehicles in Severe Winds". https://doi.org/10.1175/bams-83-12-1821
10. Paulikas, Schmidlin, Marshall (2016), "The Stability of Passenger Vehicles at Tornado Wind Intensities of the (Enhanced) Fujita Scale". https://doi.org/10.1175/wcas-d-15-0051.1
11. Texas Tech University (2006), "A Recommendation for an Enhanced Fujita Scale". https://www.spc.noaa.gov/efscale/ef-ttu.pdf (expected failure speeds, 3-second gusts, converted from mph)
12. "Front and Rear Car Crush Coefficients for Energy Calculations" (2010), SAE 2010-01-0069. https://doi.org/10.4271/2010-01-0069
13. Atlas and others (1973), "Doppler radar characteristics of precipitation at vertical incidence". https://doi.org/10.1029/rg011i001p00001
14. Heymsfield and others (2018), "A Comprehensive Observational Study of Graupel and Hail Terminal Velocity, Mass Flux, and Kinetic Energy", with its later correction. https://doi.org/10.1175/jas-d-18-0035.1
15. "High-speed video observations of positive lightning flashes to ground" (2010). https://doi.org/10.1029/2010jd014330
16. National Weather Service and NOAA JetStream pages on supercell types. https://www.weather.gov/ama/supercell and https://www.noaa.gov/jetstream/tstrmtypes
17. Lee, Finley, Karstens (2012), "The Bowdle, South Dakota, Cyclic Tornadic Supercell of 22 May 2010: Surface Analysis of Rear-Flank Downdraft Evolution and Multiple Internal Surges", Monthly Weather Review. https://training.weather.gov/wdtd/courses/woc/severe/storm-structures-hazards/storm-modes/anticipating-tor-motion/story_content/external_files/Lee_etal_2012.pdf
18. Jackson and others (2019), "An architectural understanding of natural sway frequencies in trees", Journal of the Royal Society Interface. https://doi.org/10.1098/rsif.2019.0116 (trees in leaf die down by 8.6% and bare ones by 3.9%; ours never come to rest while it blows, so that is not in use)
19. Moore, Maguire (2004), "Natural sway frequencies and damping ratios of trees". https://doi.org/10.1007/s00468-003-0295-6
20. Cullen (2005), "Trees and Wind: A Practical Consideration of the Drag Equation Velocity Exponent for Urban Tree Risk Management", Arboriculture & Urban Forestry 31(3), which quotes both. https://doi.org/10.48044/jauf.2005.013
21. "Establishing the Fundamental Period of Light-Frame Wood Buildings on the Basis of Ambient Vibration Tests". https://www.researchgate.net/publication/324667995
22. "Monitoring wood decay in poles by the vibro-acoustic response method", University of Strathclyde. https://strathprints.strath.ac.uk/5440/6/strathprints005440.pdf
23. "Wind-Induced Vibration Monitoring of High-Mast Illumination Poles" (2024), Sensors 24(8). https://doi.org/10.3390/s24082506
24. "Research Based Guidelines for Decision Making in Hurricane Conditions", US Fire Administration, which quotes Penwarden. https://apps.usfa.fema.gov/pdf/efop/tr_04ef.pdf
25. Jordan and others (2008), quoted in "Evaluating and modelling the response of an individual to a sudden change in wind speed". https://www.researchgate.net/publication/223323571
26. National Weather Service, "Tornado: During". https://www.weather.gov/safety/tornado-during
27. NOAA National Severe Storms Laboratory, "Severe Weather 101: Tornadoes". https://www.nssl.noaa.gov/education/svrwx101/tornadoes/
28. Wikipedia, "Rear flank downdraft". https://en.wikipedia.org/wiki/Rear_flank_downdraft
29. NOAA Storm Prediction Center, "What are power flashes?", The Online Tornado FAQ. https://www.spc.noaa.gov/faq/tornado/pwrflash.htm
30. Cooray, "Origin of the Fine Scale Tortuosity in Sparks and Lightning Channels", Atmosphere 9 (2018) 205. https://www.mdpi.com/2073-4433/9/6/205
