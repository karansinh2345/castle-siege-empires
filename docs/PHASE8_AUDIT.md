# PHASE 8 AUDIT — saboot (commands + output)

Branch `claude/project-thread-matc03` (PR #1). Sab output is session mein chalaye gaye commands ka hai (2026-12-18). Headless = Chromium + software GL (emulation), asli phone nahi.

## 0. Repo state (start of Phase 8)
```
$ git status   -> nothing to commit, working tree clean (HEAD cdd07fd)
cdd07fd Phase 7: abilities, weather, obstacles, audio, clan banner, 8 story chapters, campaign fixes
62795ec Phase 7 step 2: 16D art pipeline (cav/cmd/special 9 rows + mirror), elephant/chariot/camel sprites, roster specials + ability params, check_sprites.py
be2ce7d phase 6 save/load, settings, tips, docs, v0.4.0
edb3143 phase 5 battle capture factions
b6ff747 phase 4 quests+bandits
fce8ab3 phase 3 trade+recruit+party UI
fb9a5c1 phase 2 world sim
4d5d7a7 phase 1C time-control + location names
da21d17 phase 1B overworld: OverworldScene, world-nav, GKOW HUD, map fixes (hills, Crossing, island decor)
cf9e165 phase 1A: Crown Basin world map generator + baked chunks + debug viewer
96dbb59 phase 0: world design docs
e109bbe mobile pass
8342de1 Castle Siege: Empires - battle mode + village prototype
PR #1 (before Phase 8): 53 files, +2024 -350
```

## 1. Art — `python tools/verify_assets.py`
```
civ       units (rows inf/rng/cav)     cmd        special            GPU MB
indian    units_indian.png 8/8/9       9r/16D     elephant 9r/16D    4.19
arab      units_arab.png 8/8/9         9r/16D     camel 9r/16D       4.19
japanese  units_japanese.png 8/8/9     9r/16D     -                  3.21
roman     units_roman.png 8/8/9        9r/16D     -                  3.21
english   units_english.png 8/8/9      9r/16D     -                  3.21
spanish   units_spanish.png 8/8/9      9r/16D     -                  3.21
egyptian  units_egyptian.png 8/8/9     9r/16D     chariot 9r/16D     4.19
persian   units_persian.png 8/8/9      9r/16D     elephant 9r/16D    4.19

BATTLE GPU TEXTURES (w*h*4, worst case 4 civs = indian, arab, egyptian, persian)
  ground RenderTexture 2944x1568    17.61 MB   (RT framebuffer, PNG sheet nahi; side > 2048)
  props (17 images)              0.19 MB
  4 civs units+cmd+special+keep+tower  16.76 MB
  clan flag 24x32                    0.00 MB
  TOTAL                             34.56 MB  (budget 40 MB) OK

frames checked: 2444 | problems: 0
```
Horse archer = cavalry role (same 9-row 16D sheet as heavy cav); foot soldiers 8 rows (8D). Ground RT 2944 px chauda framebuffer hai (Phase 1 se), PNG sheet nahi; saari PNG sheets <= 2048.

## 2. PWA — `python tools/build_pwa.py` (v0.8.0) + sw.js diff vs main
```
+const CACHE = 'cse-v0.8.0-02bec293';
+"src/data/chapters.js"
+"src/systems/audio.js"
+"src/systems/world-sim-p7.js"
+"src/ui/banner.js"
+"src/ui/story.js"
+"assets/characters/arab/spritesheets/special_arab.png"
+"assets/characters/egyptian/spritesheets/special_egyptian.png"
+"assets/characters/indian/spritesheets/special_indian.png"
+"assets/characters/persian/spritesheets/special_persian.png"
  OK   OFFLINE: SW active, cache cse-v0.8.0-02bec293 255 files, reload offline -> menu + battle run, errors 0
```

## 3. Save — `node tools/test-save.js` (fixture: tools/fixtures/save-v1.json, main branch v1 code se bana)
```
v1 fixture: v1 19652 B day 60 storyFlags 3 -> migrated v2, storyFlags 3 (want 3), held lords 0, pRng OK, state same (day/troops/renown/pos) OK, +30 days NaN none, re-save 20500 B, reload hash OK
worst case: day 200, quests 6, held lords 4, prisoners 200, chapters 8/8 + banner -> 20730 B (20.2 KB, limit 60 KB) OK | write OK | chapters+banner restore OK | hash OK
day-0 save: write OK read OK | old buggy save (no fiefs) read OK (migrated)
corrupt saves: 9/9 safe (truncated=null+backup, garbage=null+backup, empty=null+backup, nullv=null+backup, future=null+backup, shortArr=apply-throw(caught), nanScalar=null+backup, wrongType=null+backup, noSeed=null+backup)
test-save: OK
```
Naya bug mila + fix: naya campaign din 0 par save => `fiefs` undefined => JSON se key gayab => Continue par 'corrupt' => naya campaign. Fix: save.js make() + migrate + world-sim-ext init.

## 4. Unlocks
Pehle (Phase 7): Battle grid mein sirf story-unlocked civs (shuru mein sirf Spanish) -- 7 civs locked. Campaign mein koi lock nahi tha. Ab `UNLOCK_GATES_BATTLE = false` (src/ui/story.js): Battle + Campaign mein saari 8 civs khuli; chapters jeetne par unlock record hota hai (ch2 English, ch3 Roman, ch4 Persian, ch5 Arab+Egyptian, ch6 Indian+Japanese) -- `true` karo to purana gate.

## 5. window.GK* guards
```
     19 window.GKAudio
     15 window.ASSET_MANIFEST
      8 window.ROSTER
      8 window.NPC_DATA
      7 window.GKCampX
      6 window.GKStory
      6 window.GKBanner
      5 window.GKUI
      5 window.GKMobile
      4 window.GKOW
      3 window.GKCamp
      3 window.ABILITY_PARAMS
      2 window.STORY_CIVS
      2 window.CHAPTERS
      1 window.AudioContext
```
Har `const GKx` module ab `window.GKx = GKx` export karta hai (audio, banner, campaign-ui, mobile, overworld-ui, story, ui; campaign-screens pehle se). ROSTER/ASSET_MANIFEST/CHAPTERS/NPC_DATA/ABILITY_PARAMS/STORY_CIVS seedhe window par. AudioContext = browser builtin. smoke-test.js src/ khud scan karta hai; export hatane par FAIL dikhata hai (test kiya: 'UNDEFINED: GKAudio').

## 6-7, 10. Headless — `node tools/smoke-test.js --full` (1280x720, 844x390, 740x360)
```
  OK   1280x720 globals defined (24)
  OK   1280x720 window.* guards resolve (14 names scanned in src/: ABILITY_PARAMS ASSET_MANIFEST CHAPTERS GKAudio GKBanner GKCamp GKCampX GKMobile GKOW GKStory GKUI NPC_DATA ROSTER STORY_CIVS)
  OK   1280x720 script order (30 scripts, 15 rules)
  OK   1280x720 menu visible
  OK   1280x720 console/page errors + failed requests = 0
  OK   844x390 globals defined (24)
  OK   844x390 window.* guards resolve (14 names scanned in src/: ABILITY_PARAMS ASSET_MANIFEST CHAPTERS GKAudio GKBanner GKCamp GKCampX GKMobile GKOW GKStory GKUI NPC_DATA ROSTER STORY_CIVS)
  OK   844x390 script order (30 scripts, 15 rules)
  OK   844x390 menu visible
  OK   844x390 console/page errors + failed requests = 0
  OK   740x360 globals defined (24)
  OK   740x360 window.* guards resolve (14 names scanned in src/: ABILITY_PARAMS ASSET_MANIFEST CHAPTERS GKAudio GKBanner GKCamp GKCampX GKMobile GKOW GKStory GKUI NPC_DATA ROSTER STORY_CIVS)
  OK   740x360 script order (30 scripts, 15 rules)
  OK   740x360 menu visible
  OK   740x360 console/page errors + failed requests = 0
  OK   1280x720 ch1 intro cutscene fits
  OK   1280x720 ch1 order tutorial hints: 2 ("Orders: 1 = Follow (army stays with Pela", "2 = Hold: your selected group stands its")
  OK   1280x720 ch1 outro cutscene fits
  OK   1280x720 ch1 win -> saved -> reload -> done + ch2 available
  OK   1280x720 ch2 intro cutscene fits
  OK   1280x720 ch2 outro cutscene fits
  OK   1280x720 ch2 win -> saved -> reload -> done + ch3 available
  OK   1280x720 ch3 intro cutscene fits
  OK   1280x720 ch3 outro cutscene fits
  OK   1280x720 ch3 win -> saved -> reload -> done + ch4 available
  OK   1280x720 ch4 intro cutscene fits
  OK   1280x720 ch4 outro cutscene fits
  OK   1280x720 ch4 win -> saved -> reload -> done + ch5 available
  OK   1280x720 ch5 intro cutscene fits
  OK   1280x720 ch5 outro cutscene fits
  OK   1280x720 ch5 win -> saved -> reload -> done + ch6 available
  OK   1280x720 ch6 intro cutscene fits
  OK   1280x720 ch6 outro cutscene fits
  OK   1280x720 ch6 win -> saved -> reload -> done + ch7 available
  OK   1280x720 ch7 intro cutscene fits
  OK   1280x720 ch7 outro cutscene fits
  OK   1280x720 ch7 win -> saved -> reload -> done + ch8 available
  OK   1280x720 ch8 intro cutscene fits
  OK   1280x720 ch8 outro cutscene fits
  OK   1280x720 ch8 win -> saved -> reload -> done (all 8)
  OK   1280x720 chapters flow console errors = 0
  OK   844x390 ch1 intro cutscene fits
  OK   844x390 ch1 order tutorial hints: 2 ("Orders: 1 = Follow (army stays with Pela", "2 = Hold: your selected group stands its")
  OK   844x390 ch1 outro cutscene fits
  OK   844x390 ch1 win -> saved -> reload -> done + ch2 available
  OK   844x390 ch2 intro cutscene fits
  OK   844x390 ch2 outro cutscene fits
  OK   844x390 ch2 win -> saved -> reload -> done + ch3 available
  OK   844x390 ch3 intro cutscene fits
  OK   844x390 ch3 outro cutscene fits
  OK   844x390 ch3 win -> saved -> reload -> done + ch4 available
  OK   844x390 ch4 intro cutscene fits
  OK   844x390 ch4 outro cutscene fits
  OK   844x390 ch4 win -> saved -> reload -> done + ch5 available
  OK   844x390 ch5 intro cutscene fits
  OK   844x390 ch5 outro cutscene fits
  OK   844x390 ch5 win -> saved -> reload -> done + ch6 available
  OK   844x390 ch6 intro cutscene fits
  OK   844x390 ch6 outro cutscene fits
  OK   844x390 ch6 win -> saved -> reload -> done + ch7 available
  OK   844x390 ch7 intro cutscene fits
  OK   844x390 ch7 outro cutscene fits
  OK   844x390 ch7 win -> saved -> reload -> done + ch8 available
  OK   844x390 ch8 intro cutscene fits
  OK   844x390 ch8 outro cutscene fits
  OK   844x390 ch8 win -> saved -> reload -> done (all 8)
  OK   844x390 chapters flow console errors = 0
  OK   740x360 ch1 intro cutscene fits
  OK   740x360 ch1 order tutorial hints: 2 ("Orders: 1 = Follow (army stays with Pela", "2 = Hold: your selected group stands its")
  OK   740x360 ch1 outro cutscene fits
  OK   740x360 ch1 win -> saved -> reload -> done + ch2 available
  OK   740x360 ch2 intro cutscene fits
  OK   740x360 ch2 outro cutscene fits
  OK   740x360 ch2 win -> saved -> reload -> done + ch3 available
  OK   740x360 ch3 intro cutscene fits
  OK   740x360 ch3 outro cutscene fits
  OK   740x360 ch3 win -> saved -> reload -> done + ch4 available
  OK   740x360 ch4 intro cutscene fits
  OK   740x360 ch4 outro cutscene fits
  OK   740x360 ch4 win -> saved -> reload -> done + ch5 available
  OK   740x360 ch5 intro cutscene fits
  OK   740x360 ch5 outro cutscene fits
  OK   740x360 ch5 win -> saved -> reload -> done + ch6 available
  OK   740x360 ch6 intro cutscene fits
  OK   740x360 ch6 outro cutscene fits
  OK   740x360 ch6 win -> saved -> reload -> done + ch7 available
  OK   740x360 ch7 intro cutscene fits
  OK   740x360 ch7 outro cutscene fits
  OK   740x360 ch7 win -> saved -> reload -> done + ch8 available
  OK   740x360 ch8 intro cutscene fits
  OK   740x360 ch8 outro cutscene fits
  OK   740x360 ch8 win -> saved -> reload -> done (all 8)
  OK   740x360 chapters flow console errors = 0
  OK   campaign save (20534 B) -> reload -> load: day 0/0 gold 4321/4321 men 30/30
  OK   campaign flow console errors = 0
  OK   ?cam=fight tactical after 10 s: on=true zoom 1 units in view 104/115 button "⌖ Tactical" 44 px
  OK   tactical HUD button >= 44 px
  OK   V toggles tactical off (commander follow)
  OK   camera test console errors = 0
  OK   OFFLINE: SW active, cache cse-v0.8.0-02bec293 255 files, reload offline -> menu + battle run, errors 0
smoke-test --full: OK in 347 s
exit 0
```

## 10. `node tools/bench-sim.js` (+ bench-nav, bench-world, test-save, smoke-test)
```
army 40: avg 0.171 ms  max 4.19 ms  peak units 148  battle 39s  winner 3
army 100: avg 0.099 ms  max 2.81 ms  peak units 274  battle 84s  winner 3
determinism: OK
p7 specials clear+river: avg 0.046 ms max 1.44 ms | 202s winner 1 | cues charge 172 trample 150 fire 15 | units in blocked cells 0 | det OK
p7 specials rain+river: avg 0.049 ms max 1.69 ms | 190s winner 0 | cues charge 208 trample 164 fire 17 | units in blocked cells 0 | det OK
p7 specials snow+river: avg 0.051 ms max 0.55 ms | 152s winner 0 | cues charge 172 trample 127 fire 11 | units in blocked cells 0 | det OK
p7 specials heat+river: avg 0.059 ms max 0.53 ms | 115s winner 0 | cues charge 170 trample 132 fire 25 | units in blocked cells 0 | det OK
p7 testudo/longbow/bushido rain (human): avg 0.170 ms max 3.28 ms | winner -2 | blocked 0 | det OK
p7 chapter 1 Last Stand: avg 0.057 ms max 0.50 ms | 42s winner 0 (conquest) | blocked 0 | det OK
p7 chapter 2 The Stolen Bell: avg 0.046 ms max 0.23 ms | 14s winner 0 (target) | blocked 0 | det OK
p7 chapter 3 Longbow Winter: avg 0.065 ms max 0.49 ms | 41s winner 0 (alliance) | blocked 0 | det OK
p7 chapter 4 Iron Roads: avg 0.078 ms max 1.47 ms | 37s winner 0 (conquest) | blocked 0 | det OK
p7 chapter 5 Sands of Ctesiphon: avg 0.028 ms max 0.24 ms | 88s winner 0 (conquest) | blocked 0 | det OK
p7 chapter 6 River and Flame: avg 0.066 ms max 1.81 ms | 44s winner 0 (alliance) | blocked 0 | det OK
p7 chapter 7 The Bell's Song: avg 0.042 ms max 0.44 ms | 73s winner 0 (alliance) | blocked 0 | det OK
p7 chapter 8 Crossing of Empires: avg 0.080 ms max 0.50 ms | 53s winner 0 (alliance) | blocked 0 | det OK
p7 chapters: bot-player wins 8/8 (balance info, fail nahi)
human+formations: avg 0.144 ms  max 0.41 ms  peak units 276  battle 73s  winner -2
determinism (human+formations): OK
open world: build 13 ms (2152 objects) | NPC step avg 0.005 ms  max 0.36 ms  peak NPC 74
determinism (open world): OK
crossing (longest route Per-Hapi -> Hollow Vale): 1x 226 s (3.8 min), 4x 56 s | avg trip 1x 117 s
determinism (nav): OK
world-sim build 3.6 ms | 365 days: 221 ms total, 0.60 ms/day (0.6 us/step), worst step 0.73 ms (budget 100 ms @10 Hz)
parties @day 365: lords 12 caravans 14 villagers 1 patrols 8 bandits 18 | avg over run: lord 12.0 caravan 9.0 villager 0.9 patrol 7.9 bandit 18.0
hideouts 6 (alive 6), quest offers open 14, defend-events 0, hideout-clears 0
events: wars 17 peace 13 raids 375 captures 0 desert 79 bandit 0 | wars now 4 | hearth min/max 15/688
invariants: OK | heap MB @100/200/365: 4.6 / 4.7 / 4.7 (no leak)
determinism (world-sim): OK (hash -888702831 == -888702831, other seed 555693312)
phase4: hideouts 6, bandit parties @60d 18, quest offer found+accepted (Train 7 troops to tier 3 or better, reward 123g, ends day 110), auto-resolve win loss 2/6, hideout cleared cooldown 14 | OK
phase5: siege started -> capture OK (owner 0->0), sack loot 631g, rebellion rule OK, favor/join OK, declare war true, defeat -> volunteers OK (no game over), story events 6, AI captures over 365d 0 | OK
phase6: save 20398 B (limit 61440) | load hash match OK | continue 25 days same as original OK | corrupt fallback OK | slots 1 | OK
campaign: arbitrage best margin 375% -> 10-unit round trip profit 903g | recruit OK | upgrade OK | OK
phase7: compOf mismatches 0 | skirmish comp P [11,7,0,2] (20) E [19,12,9,0] (40) | lords held @120d 0, caps total 1 | capture+ransom 700g rel OK | role-wise loss OK (20 archers) | prisoners OK | v1->v2 migrate OK | OK
v1 fixture: v1 19652 B day 60 storyFlags 3 -> migrated v2, storyFlags 3 (want 3), held lords 0, pRng OK, state same (day/troops/renown/pos) OK, +30 days NaN none, re-save 20500 B, reload hash OK
worst case: day 200, quests 6, held lords 4, prisoners 200, chapters 8/8 + banner -> 20730 B (20.2 KB, limit 60 KB) OK | write OK | chapters+banner restore OK | hash OK
day-0 save: write OK read OK | old buggy save (no fiefs) read OK (migrated)
corrupt saves: 9/9 safe (truncated=null+backup, garbage=null+backup, empty=null+backup, nullv=null+backup, future=null+backup, shortArr=apply-throw(caught), nanScalar=null+backup, wrongType=null+backup, noSeed=null+backup)
test-save: OK
  OK   1280x720 globals defined (24)
  OK   1280x720 window.* guards resolve (14 names scanned in src/: ABILITY_PARAMS ASSET_MANIFEST CHAPTERS GKAudio GKBanner GKCamp GKCampX GKMobile GKOW GKStory GKUI NPC_DATA ROSTER STORY_CIVS)
  OK   1280x720 script order (30 scripts, 15 rules)
  OK   1280x720 menu visible
  OK   1280x720 console/page errors + failed requests = 0
smoke-test: OK in 2 s
exit 0
```

## 9. Screenshots
`previews/` (`node tools/smoke-test.js --shots previews`, ?cam=fight): 1280x720 + 844x390 x (menu, story cutscene, Sands of Ctesiphon, Winter Snow, Clan Banner, Crown Basin).

<!-- end of PHASE8_AUDIT.md -- dobara banana: upar ke commands chalao -->
