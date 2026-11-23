# TEST_PHONE — real phone checklist (v0.4.0, Campaign)

Ab tak sab testing headless Chrome (desktop 1280x720 + mobile emulation 844x390, software GL) mein hui hai. **Asli phone par neeche ki cheezein check karo** aur result likho.

## Setup
1. PC par `start-server.bat`; phone aur PC same Wi-Fi; phone Chrome mein `http://<PC-IP>:8000`.
2. Landscape mein khelo. (Service worker/PWA install sirf https ya localhost par chalta hai.)
3. Debug: menu se Campaign kholo, `F3` (keyboard) ya URL `index.html#campaign,debug` se perf overlay (fps, heap, sim ms, parties, chunks).

## Checklist (OK / FAIL / note)
| # | Test | Target |
|---|---|---|
| 1 | Menu: Campaign button bada gold, Continue/New/Load (save ke baad), Dev/Sandbox toggle | sab buttons >= 44 px, tap sahi |
| 2 | Campaign start: story popup, 5 tips, minimap, clock | koi layout overlap nahi (notch/safe-area) |
| 3 | Overworld fps (zoom 1.0, 8x speed, 12 lords + parties) | >= 30 fps (battery saver ON ho to 30 cap) |
| 4 | JS heap (F3) 10 min khelne ke baad | < 150 MB, flat (leak nahi) |
| 5 | Tap-to-move, drag-pan, pinch zoom, recenter button | smooth, galat tap nahi |
| 6 | Settlement popup (3x2 grid), Travel auto, tap se ruk jana | buttons >= 44 px |
| 7 | Trade / Recruit / Party / Quests / Journal scroll lists | touch scroll smooth, buy/sell chalta |
| 8 | Encounter -> Attack / Fight / Retreat; Fight = battle-sim skirmish | battle 30+ fps (low quality auto), Continue wapas map par |
| 9 | Siege/Assault -> capture -> Sack/Develop; Factions join | modal readable, no cut-off |
| 10 | Save to slot, kill tab, reopen -> Continue | state wahi (day, gold, troops, position) |
| 11 | Autosave: 3 din khelo, menu -> Load list me Autosave dikhe | size < 60 KB (~20 KB) |
| 12 | Corrupt save (devtools se key bigaado) -> Continue | "corrupted - new campaign" message, crash nahi |
| 13 | Time control: Pause / 1x / 2x / 4x / 8x, Space/1-4 (keyboard) | clock aur party dono scale |
| 14 | Haptics / Battery saver / Fullscreen buttons | kaam kare (iOS par Fullscreen API nahi) |
| 15 | Tab background -> wapas | auto-pause/resume, joystick atka nahi |
| 16 | PWA install + offline (https par) | offline Campaign khule (chunks cache) |
| 17 | Battery/thermal: 15 min Campaign | phone bahut garam nahi |

## Known (emulation-only) limits
- fps/heap real GPU par measure nahi hue; software GL numbers (~20-60 fps) sirf relative hain.
- Haptics, fullscreen lock, PWA install, audio (abhi audio hai hi nahi) real device par hi verify honge.
- Battle "Fight": army composition 55/28/17 split fixed (battle-sim), party ki exact troops nahi.
