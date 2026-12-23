# AWAY-RUN REPORT (autonomous run)

## Changes made (files + exact knobs)
- `assets/raw/strips/{english,roman}_{inf,rng,cav}/` + `README.md` (khaali folders, fake data nahi). `tools/register-strips.py`: naya `--check` (checklist, abhi 0/60), README ko unit folder samajhne ka bug fix, strips na hon to manifest untouched (clean fallback).
- `src/systems/battle-sim.js` (pure): ENG stats ram 360HP / tower 440 / trebuchet 200 / ballista 150; engine base armor 3 -> 6; ESCORT rule (ek_ target na ho to army centroid se 5 tile se aage nahi); counters stat2[9] (engine kills), stat2[10] (rout-deaths).
- `src/scenes/BattleScene.js`: siege engines ka HP bar hamesha (28 px, team rang). `src/core/art16.js`: perCiv a16stat counts fixed (Spanish/Hollow bhi ginte hain).
- `tools/bench-sim.js`: arena seed 4 -> 1 (capture + 4 breaches + 4 ladders). `TASKS.md` synced (English/Roman strips status, next civ = Persian + Arab, engine tuning).
- Intact (verify hua): art16 Test D (FEET_DY 4, CMD_DY 5, knight 40/79, hollow tint 0x8a78b0), `art16=0` hatch, walls WT, _breach (+24 / 1.15x), unblend_star.

## English/Roman strip status
Registered: 0 / 6 units (real PNG koi nahi mili). `a16stat` (relic view, teams=english+roman+japanese): English 420 voxel / 0 16-bit = 100% voxel; Roman 149 / 0 = 100% voxel; Hollow King 286 16-bit / 0 voxel. Spanish (default view) 270 16-bit vs 78 voxel (22% voxel, back-facing angles).

## Bench numbers (5 runs, 5/5 pass, 0 flaky)
army100      avg-step 0.160 ms | max-step min/avg/max 1.30/1.81/2.30 ms
human        avg-step 0.150 ms | max-step min/avg/max 1.61/2.16/2.42 ms
relic bots   avg-step 0.075 ms | max-step min/avg/max 1.24/1.42/1.76 ms
relic human  avg-step 0.122 ms | max-step min/avg/max 1.11/1.49/1.94 ms
arena        avg-step 0.212 ms | max-step min/avg/max 1.70/2.15/2.61 ms
phase6: save 19689 B (limit 61440) | load hash match OK | co
heap MB @100/200/365: 5.4 / 5.4 / 5.4 (no leak)
wall<->pathfinding sync: 204 wall cells intact-unreachable OK=true, debugBreach -> 16 breached (16 events), reachable 16/16, mismatches 0; after full battle mismatches 0
determinism lines all OK per run: [True, True, True, True, True]
arena 72x72: avg 0.210 ms max 2.29 ms battle 167s winner 3 | relic cap2 ring5 dest1 | breaks 130 rec 107 | wall breaches 4 ladders 4 engines spawned 24 | units inside blocked tiles 0/22936 samples

## Verification (16 headless runs: default, art16=0, teams, relic, wreck, Explore, Campaign, keep0..3 breach x zoom 1.2/3.5)
Console/network errors = 0, warnings = 0.

## Remaining blockers
1. English/Roman real strips (walk 4 + attack 3, S/SE/E/NE/N) -- art chahiye.
2. Persian + Arab: roster frames hi nahi hain (next art pass).
3. Voxel pop ~22% Spanish team par jab tak 8-dir art na ho; walk/attack sirf 2 frames (motion headless mein dekhi nahi).
4. Engines abhi bhi 61% combat mein mar jaate hain; breaches/battle ~1.4 (seed ke hisaab se 0-7) -- agar zyada siege chahiye to ENG HP/escort aur badhao.
