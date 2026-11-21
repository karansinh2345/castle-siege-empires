# Castle Siege: Empires

2.5D isometric medieval pixel-art game (Phaser 3, plain HTML5). 8 civilizations, hero Pelayo.

## Modes
- **Battle — 4 Castles**: apna civ chuno, 3 bot civs aapke castle par aate hain. Commander (aap) ke peeche army chalti hai: **1 Follow / 2 Hold / 3 Charge**. Dushman ke castles girao.
- **Explore Open World**: 120x120 tiles ki duniya — 6 gaon (alag civ ke ghar), beech mein main route, border par jungle/kheti, bazaar stalls. Villagers kharidari/kheti karte hain, bachche khelte hain, ghode par savaar, aur border se travellers/merchants route par aate-jaate hain; paas jao to NPC baat karte hain (Esc = menu, F2 = debug).

## Chalane ka tareeka
1. `start-server.bat` double-click (ya `python -m http.server 8000` -> http://localhost:8000). index.html seedha double-click mat karo.
2. Controls: WASD/Arrows = move, Shift = run, 1/2/3 = orders, P/Esc = pause, F3 = perf stats, Mouse wheel = zoom. Mobile: joystick + RUN + order buttons.
3. VS Code mein folder kholo, `claude` chalao — **CLAUDE.md** automatically padha jayega (performance rules + project guide).

## Docs
`CLAUDE.md` (Claude Code ke liye rules: time/space complexity, 4 GB mobile) · `docs/STORY.md` · `ROADMAP.md` · `TASKS.md`

## Tools
- `node tools/bench-sim.js` — sim benchmark + determinism check
- `python tools/build_assets.py` / `python tools/build_roster.py` — assets + roster dobara banao (pillow, numpy chahiye)
- Dev shortcut: `http://localhost:8000/index.html#explore@60,60,debug` — menu chhod ke seedha Open World, us tile par teleport + F2 overlay

## Folder guide
`src/systems/battle-sim.js` battle logic · `src/systems/world-map.js` + `npc-sim.js` + `src/data/npc-data.js` open world · `src/scenes/` Menu/Game/Battle · `src/ui/` DOM UI · `assets/` generated art · `data/` civ stats · `tools/` generators
