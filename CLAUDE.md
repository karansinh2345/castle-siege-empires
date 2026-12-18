# CLAUDE.md — Castle Siege: Empires

Claude Code, yeh file har session ki shuruaat mein padho. Owner = **Mis** (Windows PC, project `E:\GameKnox`, VS Code).
**Mis se Hinglish mein baat karo, chhota aur seedha; paste-ready code do.**

## Project kya hai
2.5D isometric medieval pixel-art game (Phaser 3, plain HTML5, **no bundler**). Hero **Pelayo**, 8 civilizations.
Abhi playable: (1) **Battle mode** = 4 castles, player + 3 bots, army sath ladti hai (Shieldwall style) (2) **Open World** (Explore) = 120x120 map, 6 gaon, jeete-jaagte NPC (quests agla step).
Story: `docs/STORY.md`. Plan: `ROADMAP.md`. Kaam ki list: `TASKS.md`.

## Chalana / test karna
- Game: `start-server.bat` (ya `python -m http.server 8000`) -> http://localhost:8000  (file:// se nahi chalega)
- **Sim benchmark (har sim change ke baad zaroor):** `node tools/bench-sim.js`  — budget cross hua to fail hoga.
- Phase 8 tests (bench-sim inhe bhi chalata hai): `node tools/test-save.js` (v1 fixture migrate, worst-case size, corrupt), `node tools/smoke-test.js` (headless: globals, script order, console errors; `--full` = chapters/camera/offline/3 sizes, `--shots previews`). Assets: `python tools/verify_assets.py` (frames, 16D/8D, battle GPU table). Naya `const GKx` UI module = file ke end mein `window.GKx = GKx` + smoke-test GLOBALS.
- Assets dobara banana: `python tools/build_assets.py` (sprites + `src/core/manifest.js`), `python tools/build_roster.py` (`src/data/roster.js`). Python needs: `pip install pillow numpy`.
- In-game perf overlay: **F3** (battle: fps, sim ms, units, heap). Open World mein **F2** (tile, fps, chunks, objs, NPC, sim ms).
- Campaign: menu 'Campaign (Open World)' ya `index.html#campaign@x,y,debug` (cell x,y + F3 overlay). Overworld nav test + crossing-time check: `node tools/bench-nav.js` (speed tune = `SPEED_K` in world-nav.js). Campaign keys: Space pause, 1-4 = 1x/2x/4x/8x, C recenter, F3 perf. Map dobara: `python tools/build_worldmap.py` (+ `python tools/build_pwa.py`).
- Dev shortcut: `index.html#explore@x,y,debug` = menu chhod ke seedha Open World, us tile par teleport + overlay on.
- Python 3 + pillow + numpy chahiye (assets). Windows par `python` Store-stub ho sakta hai: asli exe `%LOCALAPPDATA%\Programs\Python\Python312\python.exe`.

## Folder map
```
src/systems/battle-sim.js   PURE logic (no Phaser/DOM). SoA typed arrays, spatial grid, AI, castles, win/lose.
src/scenes/BattleScene.js   Rendering + input for battle (sprite pool, camera, arrows, corpses, HP bars)
src/systems/world-map.js    PURE logic: Open World map generator (ground/solid typed arrays, chunk-sorted objects, gaon, roads, paths)
src/systems/world-sim.js + world-sim-ext.js PURE logic: Campaign world sim (settlements economy, 80 parties, factions, hideouts/bandits, quests, capture/siege, favor, story) -- `node tools/bench-world.js`
src/systems/campaign.js     PURE logic: player actions (trade/recruit/party/quests/battle result); save.js = CampaignSave (compact versioned save); data/campaign.json + quests.json
src/ui/campaign-ui.js, campaign-screens.js  GKCamp modal (Trade/Recruit/Party/Quests/Journal/Factions/Save + encounter/siege/capture/story)
src/systems/world-sim-p7.js PURE logic (Phase 7): party composition compOf, lord capture/ransom, prisoners (save v2 fields pRng/pHeld/pHeldT)
src/systems/audio.js        GKAudio: procedural Web Audio synth (clash/arrow/hooves/horn/bell/ambient), 8 voices, mute = M / HUD button
src/ui/story.js + src/data/chapters.js  GKStory: 8 story chapters (cutscene -> BattleScene scenario), civ unlocks, Crown Basin milestone sync; src/ui/banner.js = GKBanner (clan banner recolor)
src/systems/world-nav.js    PURE logic: Campaign overworld nav (road-graph route, party speed) -- `node tools/bench-nav.js`
src/scenes/OverworldScene.js Campaign overworld (Crown Basin 160x160): chunk streaming, icons, tap-to-move; UI = src/ui/overworld-ui.js (GKOW) + overworld.css; map = tools/build_worldmap.py -> data/worldmap.*, assets/worldmap/ ; design = docs/WORLD.md
src/systems/npc-sim.js      PURE logic: NPC sim (80 pool, streaming spawn, LOD, behaviours, chat) -- bench-sim.js isse bhi chalata hai
src/data/npc-data.js        Open World DATA: gaon, NPC archetypes (quota/acts/dur), chat lines (naya gaon/NPC = yahin edit)
src/scenes/GameScene.js     Open World render: chunk RenderTextures, object/NPC pools, DOM chat bubbles;  MenuScene.js = DOM menu only
src/ui/ui.js, ui.css        Menu, HUD, minimap, touch joystick, pause/result (sab DOM)
src/ui/mobile.js, mobile.css  GKMobile: haptics, fullscreen, pinch-zoom, battery saver (30 fps), PWA install/SW register; safe-area + touch layout
tools/build_pwa.py          icons/ + manifest.webmanifest + sw.js generate (kuch bhi badlo -> dobara chalao, warna phone purana cache dikhayega)
src/data/roster.js          AUTO-GENERATED from data/civilizations-data.json (haath se edit mat karo)
src/core/manifest.js        AUTO-GENERATED asset manifest (tools/build_assets.py)
tools/*.py                  Voxel -> pixel-art generators (knight.py, units.py [soldiers + civilian NPCs], world.py, world_open.py [farm/forest tiles, stalls, civ houses], vox.py)
assets/                     Generated PNGs (characters/<civ>/spritesheets, buildings/<civ>/core, tiles, props)
data/civilizations-data.json  Source of truth for stats/economy/abilities
```

## PERFORMANCE RULES (sabse zaroori — target: 4 GB RAM mobile par smooth 30+ fps, desktop 60 fps)
Game ko low-end Android (4 GB RAM, weak GPU) par chalna hai. Har change se pehle **time complexity** aur **space complexity** sochो.

### Time complexity
1. **Koi O(n²) nahi.** Units ke beech "sab vs sab" loop kabhi nahi. Neighbour/enemy queries **spatial hash grid** se (`_nearestEnemy`, `_moveAndSeparate`) — cost ~O(k), k = paas ke units.
2. **Stagger karo.** Mehnga kaam (target search, pathing, AI re-plan) har tick sab units ke liye nahi: `(id + tick) % N`. Team-level AI ~5 s mein ek baar.
3. **Fixed timestep** sim = 20 Hz (`SIM_DT`), render alag se interpolate karta hai. Max 3 catch-up steps/frame (spiral of death nahi). Sim ko 60 Hz mat banao.
4. **Caps (hard limits):** `MAXU=512` total units, `FIELD_CAP=100`/team, neighbour checks ≤10/unit, arrows pool 96, corpses pool 128. Cap badhane se pehle `bench-sim` + mobile estimate do.
5. Hot loops mein: `Math.sqrt` sirf zaroorat par (d² compare karo), koi `Array.prototype.map/filter/forEach/sort`, koi `Object.keys`, koi closure creation, koi `{}`/`[]` literal.
6. **Rendering:** camera-culling (screen ke bahar ke units skip), `setFrame` sirf change par, depth = feet y. Ground **ek baar RenderTexture mein bake**. HP bars ek Graphics, kam rate par, sirf damaged+visible. Naye per-frame `add.*` / `destroy()` mat karo.
7. DOM/HUD ~4 Hz, aur sirf changed value likho (`setTxt`). `getBoundingClientRect`/layout reads per-frame nahi.

### Space complexity
1. **Zero allocation in hot path** (sim step, render loop). Typed arrays (`Float32Array`, `Uint8Array`, `Int16Array`) fixed size, ek baar bante hain. Dead unit = free-list mein, naya `new` nahi. Events/shots = preallocated ring buffers.
2. **Texture budget ≲ 40 MB GPU** ek battle mein. Abhi: ground RT ≈ 18 MB (44x44 map), 4 civs x (units 336x1152 + cmd 704x512) ≈ 8 MB, props chhote. Naya texture/atlas jodne se pehle hisaab likho (w*h*4 bytes).
3. **Sirf zaroori assets load karo:** battle mein sirf chune hue 4 civs. Scene shutdown par un textures ko `textures.remove`. Menu mein koi texture nahi.
4. Sprite frames chhote rakho (soldier 48x48, commander 64x64). Nayi animation = sirf zaroori frames (walk 4, attack 3). Bade PNG sheets (>2048px side) low-end GPUs par fail ho sakte hain — 2048 se upar mat jao.
5. Naye map-size / unit caps ke liye **MAXU, grid cells, pools** sab ek saath dekho. JS heap target < 150 MB (F3 se `heap` dekho).
6. Audio (jab aaye): chhote OGG/MP3, lazy-load, max ~8 simultaneous voices, sprite-sheet audio.
7. Save/replay data compact rakho (seed + inputs, positions nahi).

### Open World (GameScene / WorldMap / NpcSim) -- perf design
- **Ground = chunk RenderTextures** (16x16 tiles = 1024x512 px = 2 MB). RT pool screen ke hisaab se (`_calcPool`: phone ~8 = 16 MB, 1080p ~15 = 30 MB, cap 16), LAZY; frame mein max 1 chunk bake; near margin 128 px, keep 384 px. Poori duniya kabhi texture nahi.
- **Objects** (trees/houses/stalls) = Image pool (500 -> lazy 2400), chunk active hone par assign, hatne par wapas. Map data typed arrays + chunk counting-sort (`chunkStart`).
- **NPC: MAXN = 80 hard cap**, SoA typed arrays + free-list. STREAMING: sirf player ke paas ke gaon mein spawn (viewR+14), door (viewR+24) par despawn, spawn sirf screen ke bahar. LOD: fullR ke andar har tick, bahar har 4th tick dt*4. Goal chunne mein LOS (<=24 samples). NPC-vs-NPC separation nahi.
- **Chat bubbles = DOM** (4 elements, transform-only, camera POST_RENDER par). Texture budget (720p desktop): textures ~9 MB + RT pool ~22 MB. Naya object/NPC type = pehle yahan budget likho.
- Open World sim bhi deterministic (seeded; Math.random nahi) -- `bench-sim.js` "determinism (open world)" check karta hai.

### Quality / mobile
- `cfg.quality`: auto/high/low. Auto = 2 s avg fps < 38 par LOW (HP bars + extra corpses band). Naya costly effect = LOW mode mein band hona chahiye.
- Touch controls: joystick + RUN + order buttons; `pointer:coarse` par auto-show. Minimum tap target ≈ 44 px.
- Mobile par zoom 1.5, desktop 2. Pixel art = `pixelArt:true`, `roundPixels:true` (blur nahi).

## DETERMINISM (online lockstep ke liye — abhi mat todna)
- `battle-sim.js` mein **`Math.random` / `Date.now` / `performance.now` KABHI nahi**. Sirf `this.rng()` (mulberry32, seeded).
- Sim ke andar Phaser/DOM mat chhuo. Render-side randomness (trees etc.) alag seeded RNG se.
- Float order matter karta hai: unit iteration order = id order. Naya system bhi isi order mein.
- Check: `node tools/bench-sim.js` "determinism: OK" dikhaye.

## Code style (Mis ki preference)
- **Har script ke upar comment:** kya karta hai + kaise kaam karta hai. **Aakhir mein bhi** ek end comment.
- Important lines par inline comment: "yeh badlo to X hoga".
- Fix/update karte waqt comment mein likho kaunsa error/issue fix hua.
- Hinglish comments theek hain. Variable names English. Chhote functions, ek file = ek zimmedari.
- Koi bundler/npm runtime dependency nahi (sirf `lib/phaser.min.js`). Plain `<script>` order `index.html` mein.

## Art pipeline (code-art, koi API key nahi)
Voxel model -> 4x supersample z-buffer -> downsample -> outline+shadow -> 8 directions (S,SE,E,NE,N,NW,W,SW).
- `tools/knight.py` Pelayo/commander (`build_knight(p, pal)`: palette swap `cloth/cloth_d/trim/cross`).
- `tools/units.py` 8 civs x (infantry, ranged, cavalry) -> `units_<civ>.png` (7 cols = 4 walk + 3 attack; rows = role*8+dir). `STYLE` dict mein civ look.
- `tools/world.py` tiles, walls, towers, keeps, banners, trees. Naya building = function + `build_assets.py` mein `save_sprite`.
- Naya role/unit (elephant, chariot): `ROLES` + builder in `units.py`, stat table in `battle-sim.js`, row mapping `BattleScene._render`.

## Game design numbers (tune yahan se)
`_setupTeams()` in battle-sim.js: reach, speed (stat.speed*1.25 tiles/s), aggro radius, commander = 4x HP / 1.8x atk.
Keep/tower: `KEEP_RANGE`, `TOWER_RANGE`, damage in `_turrets`. Spawn: `SPAWN_EVERY`, `SQUAD`, `INITIAL_FRAC`. Cavalry charge = first-hit x1.75 after 4 tiles run.
Win: sab dushman teams khatam (keep destroyed ya army gone). Defeat: player ka keep gira ya army khatam.

## Known v1 limits (todo `TASKS.md` mein)
Battle: trees/palisade/river (blk bitmap) obstacles hain, palisade gate routing `_wallGoal`.  Open World mein abhi touch joystick, minimap aur quests nahi (agla prompt). Special role (ROLE_SPC) sirf indian/persian/egyptian/arab. Abilities sim mein (ABILITY_PARAMS = roster.js). Commanders = palette-swapped Pelayo. Audio = synth (samples nahi). UI modules `window.GKx = GKx` export karte hain (top-level const window par nahi hota). Online mode postponed.

## Kaam karne ka tareeka
1. Chhota change -> `node tools/bench-sim.js` -> browser mein F3 se check.
2. Bada feature = pehle `TASKS.md` mein complexity note (time/space) likho, phir implement.
3. Mis ko end mein 2-3 line Hinglish summary: kya hua, kaise test kare, next step.
