# Road to Berlin '44

A WWII game in the browser where **the war runs itself and you lead a squad of Army Rangers inside it.**

1. **The front (AI-run, real time):** every 5 seconds (adjustable to 15 or 30 on the title screen) the front advances one day. The map is divided into a lettered grid; each grid square of land is a battle sector, and the 34 provinces (Normandy, Caen, Paris, the Ruhr, Berlin…) are made up of several sectors each. Allied and German AI commanders move armies, reinforce, fortify and attack sector by sector from Normandy to Berlin, and every battle in progress fights another round until one side breaks.
2. **Ranger operations (first person):** whenever you like, you pick a sector on or behind the front and an enemy asset as your primary objective, then go in on foot with your squad. The war keeps moving while you're in the field, and everything you destroy hits the war effort the moment it blows, whether or not it was your objective.

No build step. Rendering uses [three.js](https://threejs.org) (vendored in `vendor/`) with post-processing: ambient occlusion, bloom, and a film grade with grain and vignette. The sky has procedural clouds. Surfaces use public-domain (CC0) photo textures from [Poly Haven](https://polyhaven.com) in `assets/tex/` (see `assets/tex/CREDITS.txt`). Models, foliage and props are generated in code, and every texture has a code-generated fallback. All sound is synthesized with WebAudio. The **Graphics** setting on the title screen (High / Medium / Low) scales the post-processing for slower PCs.

## Running

**Older PCs:** in Settings, set Graphics to *Very low* (no shadows or post-processing, lower resolution, less grass, shorter view) and Army size to *Small*, and Frame limit to *30 fps* (half the work for the CPU and graphics card, and quieter fans). Close other programs. On Windows 7, a Chromium-based browser (Chrome 109, or Supermium) usually runs WebGL much faster than Firefox 115 ESR.


**In a browser (itch.io):** `dist/RoadToBerlin44-web.zip` is the browser build: upload it to itch.io as an HTML game. `docs/ITCH_PAGE.md` has the upload settings and page text.

**Windows (easiest):** download [`dist/RoadToBerlin44.exe`](dist/RoadToBerlin44.exe) and double-click it. It contains the whole game and opens it in your default browser. Keep its console window open while you play and close it to quit. Windows SmartScreen may warn about an unrecognized app: click *More info*, then *Run anyway*.

To rebuild the executables (Windows, macOS, Linux), run `./build.sh`; it needs Go 1.22+.

**From source:** ES modules must be served over HTTP:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

## The front

- The front runs in real time: one front update every 5 seconds by default (15 or 30 selectable), each one game day, starting 6 June 1944. At the default speed the whole war takes about 30–40 minutes, and a single mission spans months of fighting. It pauses in menus, and you can pause it on the map.
- Battles last several days: every update, each battle fights a round with casualties on both sides until the defenders break or the attack runs out of steam.
- **News from the front:** you only hear about battles in the sector where your Ranger company is (the gold star on the map), plus anything that happens to a whole province: Allied troops breaking into it, the province liberated or lost, or its defenders cut off. The company moves to the sector of each operation you take, or you can move it to any Allied-held sector from the sector panel. Province names are on the map, and the top bar counts sectors and whole provinces held.
- Weekly: reinforcements and supplies, new enemy assets, weather (which follows the seasons and grounds air support), and random events.
- The **Allied AI** brings up reserves, reinforces the line and launches combined offensives. It keeps garrisons behind and buys artillery and air support.
- The **German AI** shifts reserves to threatened sectors, fortifies, and counterattacks weak spots. A winter counteroffensive comes in December 1944.
- **Major offensive** (1,500 career points, one every 21 days): select a German front-line sector and request it. Every neighbouring Allied sector attacks together with 40 fresh troops from the reserve, 3 artillery batteries and air support at no supply cost, and +15% in the fight; if it breaks through, it rolls on into the weakest next sector.
- Supply comes from England and captured ports; cut-off sectors wither (−10% troops a week, attacks at 75%, no reinforcements). The top bar shows the Allied supply stockpile and weekly income, and the **Allied logistics** panel lists where income comes from, what the commander spends it on (artillery and air support for offensives) and which sectors are cut off; each sector's card shows its supply line. Liberating the whole Paris province, or taking the port of Antwerp, changes the balance.
- Left alone, the front usually wins, though it sometimes stalls or collapses. Ranger operations tip the sectors you hit.

## D-Day

Every new campaign opens with the landing, and you can't skip it. You and your Rangers ride in aboard a Higgins boat with the first assault wave, other boats running in on either side while shells throw up columns of water around you. Stay down until the ramp drops; then you're in the surf with everyone else, and every soldier on the beach has the same job: breach the German defences. Cross the sand, get through the obstacles and wire, climb the bluff and knock out the concrete bunkers that cover the beach (four of the five on the bluff). More landing craft bring in follow-up waves while the bunkers hold out. However it goes, by the end of the day the whole Normandy Beaches province is in Allied hands, and the Germans can't counterattack it for two weeks while the beachhead consolidates. How strongly it's held depends on you: breach the beach and the landing force comes ashore in strength; fail and the beachhead is held thinly by a badly mauled force. The campaign clock doesn't start until the landing is over.

## Ranger operations

- **Mission board:** operations appear with deadlines and point rewards. They expire if you don't take them. Whenever the Germans attack Allied ground, a Defense mission for that sector joins the board.

| Mission | Objective | Effect on the war |
|---|---|---|
| Sabotage | Destroy an artillery/flak battery, fuel or ammo dump, command post, truck park or panzer laager | Local battle effects (see below) |
| Strategic raid | Demolish three key points of a factory, rail yard or fuel plant up to five sectors behind the lines | German production, reinforcement flow or attack capacity drops until it's repaired (28 days) |
| Reconnaissance | Observe three German positions from cover | Next Allied attack on the sector hits much harder; assets revealed |
| Convoy ambush | Stop a German convoy crossing the sector | Garrison and German stocks drop |
| Snatch & grab | Kill a staff officer and recover his documents | For 30 days every German attack is flagged on the map 2 days ahead (amber ⚠ arrow), the threatened sector is reinforced and its defenders fight 15% better |
| Rescue | Free captured airmen and bring them out | +20 Allied manpower |
| D-Day landing | The opening mission of every campaign: land with the first wave and knock out the bunkers on the bluff | The beach sector falls to the Allies; failure costs the landing force heavily |
| Defense | Hold an Allied position under German attack: a 200 m line of rifle pits and four crewed MG nests in front of an ammunition dump and a command post. Break four to seven waves, each preceded by a barrage. The Germans attack on a broad front: flank groups go for the MG nests, and sapper teams try to slip round and blow the dump (lose it and the mission fails). Losing the command post costs you artillery support | Hold it and the German attack on the sector fails; lose the position and the sector falls |

- **Full-size sectors:** every operation generates a fresh 1 km × 1 km sector to match the sector: villages and towns joined by roads, bocage or stone-walled fields, woods, telegraph lines, craters toward the front, and beach defences on the coast.
- **Fortified front lines:** sectors on the front (or heavily fortified ones) get a German trench line across the whole sector: earth parapets in zigzag bays with sandbagged crests and timber revetments, wire belts, concrete bunkers, MG nests and dugouts, with passages through the line and shell holes in no man's land. Garrisons man the firing steps facing the Allied side, and Allied platoons can be ordered to take sections of the line.
- **Artillery with its own fire missions:** a German battery (on the map if the sector has one, otherwise off-map) plans its fire missions like a real battery: groups of Allied soldiers its own troops or forward observer can see (your squad is just one group among many), with priority for troops attacking German positions, preparation fire before German counterattacks, and harassing fire on Allied roads and assembly areas when there's nothing better. It never fires within 45 m of its own men, so a close firefight is safe from shelling. When the Allies are attacking the sector, their guns work the same way: preparation barrages before platoon assaults, counter-battery fire on German guns that give themselves away, and fire on German groups Allied troops can see. You get an *INCOMING!* warning, and soldiers near the blasts go to ground. Destroying the battery silences it; if an earlier sabotage cut the sector's artillery, there is no off-map battery.
- **Armour:** M4 Shermans, Panzer IVs (with side skirts and the long 75 mm) and SdKfz 251 half-tracks. Tanks drive themselves to an objective with infantry following, and fight with the main gun (high explosive against infantry, armour-piercing against tanks) and machine guns. Half-tracks carry Panzergrenadiers to a dismount point and give them MG cover. Vehicles are solid: bullets stop on the armour and infantry shelter behind them. Armour depends on the angle, front strongest and rear weakest. Rifle fire does nothing; a bazooka or Panzerfaust rocket (some riflemen on both sides carry one), a demolition charge [F] placed against the hull, artillery, or grenades on the deck can knock them out, and the crew bails out. Shermans go in with Allied assaults, Panzer IVs lead German counterattacks, and from the third wave of a defense mission panzers join the assault.
- **Bunkers:** concrete casemates with a firing slit facing the enemy, a thick roof and a door at the back. Each has an MG crew who stays at the slit, mostly protected by the concrete, and the Germans send men to refill a bunker that loses its crew. Take them out from behind through the door, throw a grenade through the slit, or blow the bunker with a demolition charge [F], which kills everyone inside.
- **Houses you can enter:** every house has a real front door (often a back door too), open window frames with shutters and stone sills, a plank floor, and a ceiling. Two-storey houses have a staircase to the first floor. Bullets stop at the walls and pass through the windows and doors. Ruins are roofless shells with broken walls and a rubble heap inside, so they work as strongpoints too. Floors above the first are closed off.
- **Soldiers in period uniform:** GIs and Rangers wear the M1941 field jacket, olive-drab trousers, canvas leggings and the M1 helmet (some with netting, Rangers with the orange diamond), with the M1923 cartridge belt, suspenders, canteen, haversack and shovel. German soldiers wear the field-grey tunic with stand collar, collar tabs and four pockets, marching boots and the M35 Stahlhelm (or the M43 field cap), with black leather Y-straps, three-cell or MP40 pouches, bread bag, canteen, spade, bayonet and the fluted gas-mask canister.
- **Weather:** rain falls as streaks with splashes on the ground and stops at the roofs; snow drifts in the wind; fog lies in low banks over the fields, and a thin mist hangs over them at dawn. Thunderstorms (a new kind of weather in summer, spring and autumn) bring heavier, wind-driven rain and lightning that lights up the clouds, followed by thunder after the time sound takes to arrive. Rain and wind are heard all the time and muffled when you are indoors.
- **Stealth:** how far away the Germans can spot you depends on your stance and movement: lying down hides you best (30% of the normal distance), crouching helps (55%), keeping still helps more and sprinting gives you away; long grass hides a man lying in it, dawn and dusk light is poor, and firing gives your position away. The HUD shows your stance and how visible you are. Your Rangers get down and crawl when you do. Lying flat also makes you much harder to hit and shrugs off most of a blast.
- **Animation:** soldiers carry their rifles low on patrol and across the body at the run, crouch-run between cover, kneel to fire, go flat under shellfire, kick with recoil, work the action or change magazines with the weapon canted down, wind up and throw grenades, flinch when hit and shuffle when turning. Idle sentries look around. Deaths vary: knees buckle, men fall forward, backward or sideways, and explosions throw them away from the blast.
- **Battle chatter:** subtitled shouts, Americans in English and Germans in German ("Contact front!", "Reloading!", "Fire in the hole!", "Man down!", "Wer da?", "Alarm! Alarm!", "Granate!", "Sanitäter!"). A suspicious sentry calling out is your cue to freeze. The Battle chatter setting turns it off.
- **AI with hidden objectives:** German garrisons hold villages and sites and patrols walk the roads. There's no sector-wide alarm: a German who spots or hears you shouts, and only the soldiers within earshot react (an alerted patrol nearby comes looking). Everyone else carries on until they see or hear something themselves, and once nobody has had eyes on the squad for a while you're back to undetected. On top of that, an operations director keeps launching squads with their own orders for both sides throughout the mission. You aren't told what they are; you find out by running into them, from the field radio, and in the debrief.
  - *Allied:* platoon assaults on German positions (with artillery preparation), holding positions they've taken, engineer teams that blow up German depots and gun sites (which hurts the war effort just like your own demolitions), recon patrols to the German line, forward observers who speed up the Allied guns, and defensive posts when the Germans are the ones attacking. Behind the lines, the occasional OSS-style team goes after an asset.
  - *German:* reinforcement columns that refill bled garrisons, counterattacks to retake lost positions or break into the Allied side, Stosstrupp trench raids, forward observers who direct the German battery onto Allied troops, security patrols and supply parties.
  - *Houses:* both sides send squads to garrison houses near their positions. The men go in through the door, climb the stairs, and each takes a window facing the enemy, where they stay and fight instead of running for cover. Garrisons and defenders holding a position also take nearby windows. For a bigger attack, two platoons coming in from different parts of the line link up at a house first, then go in together.
  - Positions change hands. Fresh companies arrive every five minutes, and the **Army size** setting scales every force in a battle: garrisons, patrols, defenders, assault waves, landing craft and the director's squads (Small is about half the soldiers of Normal, for older PCs). Everything they win or lose moves the strategic battle.
- **The squad:** you plus four named Rangers who gain experience (Green → Regular → Veteran → Elite). They hold fire while undetected and follow or hold on command. They follow you into buildings and up the stairs, and if you give the hold order inside a house, each one takes a window. The fallen are replaced weekly. If you go down, you take over a surviving Ranger.
- **Points and the Quartermaster:** scoped M1903A4 Springfield, M1A1 Bazooka, SCR-300 radio (artillery), extra demolitions, medical kit, veteran replacements, Ranger school training.
- **Career:** promotions from 2nd Lt. to Lt. Col., medals (Purple Heart, Bronze Star, Silver Star, Distinguished Service Cross, Presidential Unit Citation) and a logbook.
- **Time:** the front runs at the chosen speed on the map. During an operation it advances a day per minute, since a raid takes hours, not months.

### Controls

| Key | Action |
|---|---|
| WASD / Mouse | Move / look |
| LMB / RMB | Fire / aim down sights |
| Shift / C / Space | Sprint / crouch / jump |
| Z | Lie down and crawl (Z or Space to get up, C to come up to a crouch) |
| R / G | Reload / throw grenade |
| F | Plant a demolition charge (near an asset or truck) |
| E | Interact: documents, prisoners, extraction |
| Q | Squad: hold position / follow me |
| H | Medical kit (if issued) |
| B | Radio for artillery (if issued) |
| M | Full sector map |
| Esc | Pause / pull the squad out |

## Code layout

```
js/main.js                   app flow: title → campaign map → mission → debrief → map
js/audio.js                  synthesized sound
js/util.js                   small helpers (random numbers, noise, clamping)

js/campaign/data.js          provinces, the sector grid built from them, terrain, weather
js/campaign/geo.js           sector adjacency and sea lanes
js/campaign/campaign.js      campaign state and save, supply, the Allied and German commanders, events, squad, assets
js/campaign/front.js         the real-time front: daily battle rounds, intel, major offensives, weekly income
js/campaign/ops.js           mission board, mission outcomes, strategic economy, points, quartermaster, career
js/campaign/mapView.js       the campaign map (canvas)
js/campaign/campaignUI.js    side panel: sector cards, logistics, mission board, squad, shop, logbook

js/battle/battle.js          the battle engine: scene, render loop, input, per-frame update, combat
js/battle/mission/           what a mission is made of (each adds its methods to Battle):
  forces.js                    who is in the sector, the Ranger squad, deployment, take-over, pruning
  objectives.js                mission goals, destroying assets, the armies' hidden objectives, result
  actions.js                   the player's keys, demolition charges, prompts
  alerts.js                    shouts, noise, who has seen whom
  artillery.js                 batteries and their fire missions
  armor.js                     tanks, half-tracks, anti-tank fire
  convoy.js, defense.js, landing.js   the ambush convoy, defense waves, the D-Day landing
  director.js                  the operations director: both armies' own squads and objectives
  common.js                    shared constants
js/battle/world.js           the battlefield core: obstacles, collision, line of sight, ray casts
js/battle/world/             the rest of the battlefield (each adds its methods to World):
  common.js                    dimensions and geometry batching
  terrain.js                   height field and ground meshes
  sector.js                    the 1 km sector layout: settlements, roads, fields, woods, trench lines, mission sites
  structures.js                walk-in houses, bunkers, sandbags, hedgerows, trees, wrecks, enemy assets
  meshes.js                    materials and the meshes that draw everything
  nav.js                       AI navigation: occupancy grid, flow fields, A*, steering, doors and firing posts
js/battle/soldier.js         soldier models and the AI soldier
js/battle/player.js          first-person controller and view model
js/battle/vehicles.js        armour: Sherman, Panzer IV, SdKfz 251 models, driving, gunnery, angled armour
js/battle/weapons.js         weapon and class stats, difficulty
js/battle/guns.js            weapon models with iron-sight geometry
js/battle/models.js          soldiers, foliage, props and enemy-asset models
js/battle/textures.js        generated and photo textures
js/battle/effects.js         particles, tracers, explosions
js/battle/weather.js         rain, snow, splashes, ground fog and dawn mist, thunderstorms with lightning, weather sounds
js/battle/hud.js             HUD, minimap, kill feed, scoreboard
js/battle/chatter.js         battle chatter: English/German shouted lines as subtitles
js/battle/gfx.js             graphics presets
```

Classes are split over several files with a "mixin" pattern: a file exports an object of methods
and `Object.assign(Battle.prototype, ...)` (or `World.prototype`) adds them to the class, so inside
those methods `this` is the battle (or the world), exactly as in the class itself.

## Third-party assets

- Photo textures (`assets/tex`): Poly Haven, CC0.
- three.js (`vendor`): MIT licence.
- Models (`assets/models`): "PSX World War Pack" by Retro Dimensions, under the same licence and conditions as the weather files below.
- three.js GLTFLoader (`vendor/jsm/loaders`, `vendor/jsm/utils`): MIT licence.
- Weather sounds and particle textures (`assets/weather`): "PSX Weather & Atmosphere" by Retro Dimensions, licensed for use in this game. These files may only be distributed as part of the game, never on their own, and they are not covered by any open licence for the rest of the code. Leave `assets/weather` out if the source is ever shared.
