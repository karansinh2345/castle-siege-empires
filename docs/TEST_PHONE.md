# TEST_PHONE — real phone checklist (v0.8.0: Campaign + Story + Battle)

Ab tak sab testing headless Chrome (1280x720, 844x390, 740x360 emulation, software GL) mein hui hai: `node tools/smoke-test.js --full`. **Asli phone par neeche ki cheezein check karo** aur result likho.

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

## Phase 8 (v0.8.0) checklist (OK / FAIL / note)
| # | Test | Target |
|---|---|---|
| 18 | Story button -> Chapter 1 cutscene -> "To battle!" | text + button poora dikhe (koi line kati nahi), Esc = skip |
| 19 | Chapter 1: pehle 15 s mein orders tutorial toasts (1 Follow / 2 Hold / 3 Charge) | padhne layak, buttons ke upar nahi |
| 20 | Chapter 1 jeeto -> outro -> Chapters list: Ch 2 khula; app band karke kholo | Ch 1 done (tick) bacha rahe |
| 21 | Chapter 2 (Stolen Bell: chor commander, time limit, ambush) aur Chapter 3 (Longbow Winter: snow, 4 min survive) | objective line + timer HUD mein, snow particles, 30+ fps |
| 22 | Clan Banner: rang + emblem badlo -> battle | shields, Pelayo cape, keep/tower flag naye rang mein |
| 23 | Audio: menu par pehla tap ke BAAD awaaz shuru (pehle nahi) | clash/arrow/horn/hooves; 8 se zyada aawaazein ek saath nahi |
| 24 | Battery saver ON -> Campaign map | hawa (ambient) band, SFX chalu; OFF karo -> hawa wapas |
| 25 | Tab/app background -> wapas | audio ruk jaye (pause), wapas aane par chale |
| 26 | Keys (BT keyboard ho to): Esc / P / M / V | Esc: popup band ya pause (ek dabane par ek kaam), P pause, M mute, V tactical |
| 27 | Battle HUD "View" button (Tactical) | 44 px+, dabane par camera ladai par + zoom out (dono armies dikhe), dobara = commander follow; blur nahi |
| 28 | `index.html?cam=fight` se battle | ~10 s baad camera khud fight par ruke |
| 29 | Campaign save -> app/tab band -> Continue | wahi day/gold/troops (naye campaign ke turant baad save bhi) |
| 30 | F3 (battle) 5 min | fps (30+), sim ms (< 2), heap (< 150 MB, flat) note karo |

## Known (emulation-only) limits
- fps/heap real GPU par measure nahi hue; software GL numbers (~20-60 fps) sirf relative hain.
- Haptics, fullscreen lock, PWA install, audio (procedural Web Audio, v0.7) ki awaaz/latency real device par hi verify honge. Offline PWA sirf headless (localhost ?pwa) mein test hua.
- Battle "Fight": v0.7 se party ki asli army composition (inf/ranged/cav/special) jaati hai.

<!-- end of TEST_PHONE.md -- naya feature = naya row (#), result phone se likho -->
