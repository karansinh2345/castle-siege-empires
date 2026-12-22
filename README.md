# Castle Siege: Empires

2.5D isometric medieval pixel-art game (Phaser 3, plain HTML5). 8 civilizations, hero Pelayo.

## Modes
- **Battle — 4 Castles**: apna civ chuno, 3 bot civs aapke castle par aate hain. Commander (aap) ke peeche army chalti hai: **1 Follow / 2 Hold / 3 Charge**. Dushman ke castles girao.
- **Explore Open World**: 120x120 tiles ki duniya — 6 gaon (alag civ ke ghar), beech mein main route, border par jungle/kheti, bazaar stalls. Villagers kharidari/kheti karte hain, bachche khelte hain, ghode par savaar, aur border se travellers/merchants route par aate-jaate hain; paas jao to NPC baat karte hain (Esc = menu, F2 = debug).

- **Campaign (Open World)** (v0.4.0): "The Crown Basin" 160x160 overworld, 50 settlements, 8 civ regions. Tap-to-move party, 12 AI lords + caravans + bandits, trade (6 goods), recruit, quests, battles (auto-resolve ya real Fight), siege/capture, factions + favor, story milestones, 3 save slots + autosave, time control (pause/1x-8x). Menu: Continue / New Campaign / Load. Design: `docs/WORLD.md`, phone checklist: `docs/TEST_PHONE.md`.

- **Story — Pelayo's Last Stand** (v0.8.0): 8 chapters (cutscene + scripted battle: weather, river, allies, ambush, capture zone, bell). Jeetne par agla chapter + civ unlock record. Crown Basin milestones par "Fight: Chapter N".
- **Clan Banner**: apne rang + emblem (Golden Cross, Lion, Sun, Crescent, Lotus, Dragon, Wolf) -- shields, Pelayo ka cape, castle flags par.
- Battle extras (v0.7/0.8): morale + rout, civ abilities (testudo, trample, fire arrows, camel spook, longbow, bushido), weather, trees/palisade/river obstacles, elephants/chariots/camels, procedural audio, **Tactical view (V)**.

## Chalane ka tareeka
1. `start-server.bat` double-click (ya `python -m http.server 8000` -> http://localhost:8000). index.html seedha double-click mat karo.
2. Controls: WASD/Arrows = move, Shift = run, 1/2/3 = orders, Q/E/R/T = groups, F = formation, P/Esc = pause, **V = tactical view** (camera ladai par), M = sound, F3 = perf stats, Mouse wheel = zoom. Mobile: joystick + RUN + order buttons + HUD View/Sound buttons. Testing: `index.html?cam=fight` = battle ke ~10 s baad camera khud fight par.
3. VS Code mein folder kholo, `claude` chalao — **CLAUDE.md** automatically padha jayega (performance rules + project guide).

## Docs
`CLAUDE.md` (Claude Code ke liye rules: time/space complexity, 4 GB mobile) · `docs/STORY.md` · `ROADMAP.md` · `TASKS.md`

## Tools
- `node tools/bench-sim.js` — sim benchmark + determinism check (battle, abilities/weather, 8 chapters, open world, + `bench-nav.js` + `bench-world.js` + `test-save.js` + `smoke-test.js`)
- `node tools/smoke-test.js [--full] [--shots previews]` — headless Chromium (Playwright, dev-only): globals, script order, console errors 0; `--full` = 3 screen sizes, 8 chapters start->win->save->reload, campaign save reload, tactical camera, offline PWA
- `node tools/test-save.js` — save v1 fixture -> v2 migration, worst-case size, corrupt fallback
- `python tools/verify_assets.py` — zero missing frames, 16D/8D check, battle GPU texture table (<= 40 MB)
- `python tools/build_worldmap.py` — Crown Basin map dobara (seed 722); `python tools/build_pwa.py` — service worker cache list
- `python tools/build_assets.py` / `python tools/build_roster.py` — assets + roster dobara banao (pillow, numpy chahiye)
- Dev shortcut: `http://localhost:8000/index.html#explore@60,60,debug` — menu chhod ke seedha Open World, us tile par teleport + F2 overlay

## Folder guide
`src/systems/battle-sim.js` battle logic · `src/systems/world-map.js` + `npc-sim.js` + `src/data/npc-data.js` open world · `src/scenes/` Menu/Game/Battle · `src/ui/` DOM UI · `assets/` generated art · `data/` civ stats · `tools/` generators
