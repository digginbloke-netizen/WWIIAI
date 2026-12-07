# Publishing on itch.io

## Files to upload

**First release: browser only.** Upload just `dist/RoadToBerlin44-web.zip` and tick **"This file will be played in the browser"**. The Windows download (`dist/RoadToBerlin44.exe`) can be added later as a second upload on the same page.

Rebuild everything with `./build.sh` (see `build.sh` for the Go 1.20 note for Windows 7).

## Settings on the project's edit page

- **Kind of project:** HTML
- **Viewport dimensions:** 1280 × 720
- **Embed options:**
  - tick **Click to launch in fullscreen**, or at least **Fullscreen button**
  - leave **Automatically start on page load** off: the click also unlocks sound and the mouse
- **Mobile friendly:** off (needs a mouse and keyboard)
- **Pricing:** start with **"No payments"**
  - later, switch to "Donations" (or pay what you want with $0 minimum and a suggested amount) on the same page, with no need to re-upload
  - itch prices are in US dollars: about US$3 is A$5
- **Community:** turn on **Comments** (or a Community board) so players can leave feedback
- **Genre:** Shooter / Strategy
- **Tags:** world-war-ii, fps, strategy, tactical, 3d, singleplayer, browser, prototype
- **AI disclosure:** the edit page asks whether the project uses generative AI. Say yes and describe how (see the note on the page below).
- **Cover image:** 630 × 500. A screenshot of a village fight or the landing craft run-in works well.
- **Screenshots:** campaign map, D-Day boat, a house fight, a tank, the debrief.

---

## Page text (copy from here)

**Road to Berlin '44** is a prototype: a real-time Western Front campaign from D-Day to Berlin, with first-person Ranger missions behind the lines.

The war fights itself. Allied and German commanders move armies, reinforce, fortify and attack across a map of France, the Low Countries and Germany, one day every few seconds. You lead a squad of Army Rangers. Pick operations from the mission board, go in on foot, and what you destroy changes how the battles around you turn out.

### What's in it
- **D-Day:** every campaign opens in a landing craft with the first assault wave. Get off the beach and knock out the bunkers on the bluff.
- **Eight kinds of mission:**
  - sabotage
  - strategic raids on factories, rail yards and fuel plants
  - reconnaissance
  - convoy ambushes
  - snatching a staff officer's documents
  - rescuing captured airmen
  - holding a position against German assault waves
  - the landing
- **A living sector:** each mission is a full square kilometre with villages, farms, woods, hedgerows and trench lines. Both armies have their own squads and objectives in it, independent of yours.
- **Walk-in buildings:** soldiers on both sides garrison houses, fight from the windows and take the stairs.
- **Armour:** Shermans, Panzer IVs and half-tracks. Bazooka and Panzerschreck teams hunt them.
- **No magic alarm:** a German who spots you shouts, and only soldiers within earshot react. Artillery fires at whatever its observers can see, including you.
- **The strategic layer:**
  - supply lines and cut-off pockets
  - weather
  - the winter counteroffensive
  - captured German plans that warn you of attacks
  - major offensives you can call in with your career points
- **Your Rangers** gain experience, earn medals, get promoted, and can be killed.

### Controls
WASD move · Mouse aim · Left click fire · Right click aim down sights · Shift sprint · C crouch · Z lie down / crawl · Space jump · R reload · G grenade · F demolition charge · E interact / extract · Q squad hold / follow · H medkit · B radio for artillery (if issued) · M sector map · Tab score · Esc pause

### Older computers
On the title screen, set:
- **Graphics:** Very low
- **Army size:** Small
- **Frame limit:** 30 fps

Chrome-based browsers usually run it faster than Firefox. On Windows 7, use Chrome 109 or Supermium.

### Saves
Your campaign is saved in your browser for this page. Clearing the browser's site data, or playing in a private window, starts you over.

### About this prototype
This is a proof of concept: a playable sketch of the kind of WWII game I'd love to see made. It was built with the help of an AI coding assistant (Claude, by Anthropic), which wrote most of the code to my design and direction. Expect rough edges. Feedback on what's fun and what isn't is very welcome.

All soldiers' names are fictional.

### Credits
- Photo textures: [Poly Haven](https://polyhaven.com), CC0
- Weather sounds and particles: PSX Weather & Atmosphere by Retro Dimensions
- 3D engine: [three.js](https://threejs.org), MIT licence
- Everything else (3D models and sound effects) is generated in code
