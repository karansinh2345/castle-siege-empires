# WORLD — "The Crown Basin" Open World Campaign (design, Phase 0)

Mount & Blade-style campaign, light-weight. **Explore Village replace nahi hota**: Overworld (naya `OverworldScene`) + settlement me "Enter" -> existing isometric Explore (`GameScene`).
Rule: sim = PURE logic (`src/systems/world-sim.js`, no Phaser/DOM, seeded `rng()`, no Date/Math.random). Render = `OverworldScene.js`. UI = DOM.

## 0. Status
Phase 1C DONE (time control 0/1/2/4/8x, auto-travel + event hook stub, region/location names in worldmap.json, travel speed SPEED_K -> corner-to-corner ~3.8 min @1x). Phase 1B DONE (OverworldScene + world-nav.js + GKOW HUD; chunk pool is 40 slots / tex LRU 56 = 14 MB max, plus 1.6 MB overview LOD for far zoom -- pool 24 was too small for 1080p). Phase 1A DONE: `tools/build_worldmap.py` (seed 722) -> data/worldmap.json+bin, assets/worldmap/ (100 chunks + minimap), `docs/worldmap_preview.png`, viewer `worldmap-debug.html`. Spare naam list JSON `spare` me.

## 1. Map design
- **160x160 cell** continent, 1 cell = 16 px -> 2560x2560 px world. Original fantasy geography (real-world map nahi).
- Centre = **The Crossing** (neutral free town, purana plaza/crossroads). Iske charon taraf 8 civ regions (pie-slice jaisa ring), har ek ka biome:
  Indian jungle/plains - Arab desert - Japanese mountain+islands - Roman grassland - English forest - Spanish river valley/coast - Egyptian river(Nile) valley - Persian steppe.
- Features: rivers, mountain ridges, forests, roads, **passes/chokepoints** (mountain gaps = 1-3 cell wide). Plus neutral **Hollow Vale** (Hollow King ka hint, STORY.md ch.7).
- **Settlements ~50**: har civ = 1 capital + 1 town + 1-2 castles + 3 villages (~6) = 48, + Crossing + Hollow Vale = 50. Hard cap `MAXS = 56`.
  *Note:* tumhari naam-list me har civ ke ~9 naam hain (capital+3 town+2 castle+3-4 village = ~75), ye "~48 settlements" cap se takrata hai. Main har civ ke pehle naam rakhunga: capital, 1 town, 1-2 castle, 3 village; baaki naam `spare` list me (data/worldmap.json) -- baad me zarurat par add ho sakte hain.
- **Road graph**: node = settlement, edge = road (polyline cells). ~73 edges (generated). Capital <-> Crossing trunk roads (4 raste), region ke andar mesh.

## 2. Data layout (sab typed arrays / fixed pools, hot path me alloc nahi)
| Data | Layout | Size |
|---|---|---|
| `terrain` (ground type) | Uint8Array(160*160) | 25.6 KB |
| `cost` (move cost/blocked: water/mountain=255) | Uint8Array(160*160) | 25.6 KB |
| `owner` region map (fog/borders, optional) | Uint8Array(160*160) | 25.6 KB |
| Settlement SoA (x,y,civ,kind,owner,hearth,prosp,food,militia,garrison,loyalty,raidT,stock[6],demand[6]) | Int16/Float32, MAXS=56 | ~6 KB |
| Road graph: edges CSR (`edgeStart`,`edgeTo`,`edgeLen`) + next-hop table `hop[S*S]` Uint8 | precomputed at load | ~4 KB |
| Parties SoA (x,y,tx,ty,speed,size,morale,state,faction,hideout) | MAXP=80 + free-list | ~4 KB |
| Troops per party: tier counts `Uint16[P*5*roles]` (tier 1-5) -- individual unit objects nahi | MAXP*15 | ~2.4 KB |
| Quests | MAXQ=6 active (struct-of-arrays) | <1 KB |
| Ground **chunk PNGs** (baked by `tools/build_worldmap.py`): 16x16 cells = 256x256 px, 10x10=100 chunks, lazy load + LRU pool **24 textures** | 256 KB each | **6 MB GPU** |
| Static `data/worldmap.json` (16 KB: names, graph, spare names; quests alag `data/quests.json`) + `data/worldmap.bin` (51 KB: terrain byte [bit7=road] + owner byte) | once load | ~70 KB RAM |

Texture budget: chunk pool 6 MB + settlement/party icons atlas (<=1024x512 = 2 MB) + minimap canvas 160x160 (100 KB) = **~9 MB** (Explore scene ke 22+9 MB se bahut kam; dono scenes ek saath nahi chalte, Overworld pause par `textures.remove`). Koi 2048+ sheet nahi.

## 3. Systems + complexity (S=56 settlements, P<=80 parties, E~110 edges)
| System | Time | Space / note |
|---|---|---|
| Fixed sim step 10 Hz (overworld ko 20 Hz nahi chahiye), max 3 catch-up | O(P_moving) per step | |
| Party movement | O(P_visible) full rate; off-screen **1-2 Hz** (stagger `(id+tick)%N`) | ~80 pe ~0.01 ms |
| Pathfinding (road) | precompute `hop[]` = S x Dijkstra O(S*E log S) ~ 56*110*6 < 40k ops **once at load**; runtime query O(path len) | hop 3 KB |
| Off-road leg (tap point -> nearest road/settlement, <=12 cells) | straight-line sample <=24 (npc LOS jaisa) + slide fallback, **no A\*** | |
| Daily tick `onNewDay()` | O(S + P + Q) ~ <300 ops (hearth, prosperity, food, militia, wages, quest timers, bandit/caravan spawn) | 0 alloc |
| Trade price re-eval (daily) | O(S*6) = 336 | price = base*clamp((demand+1)/(stock+1), .5, 2.5) |
| AI parties | <=12 active AI lords, state machine patrol/raid/besiege/return; target pick O(S) at 1 Hz stagger | no planning |
| Bandits | <=6 hideouts x <=3 parties; size cap 40; respawn cooldown 14 d | pools inside MAXP |
| Quests | <=6 active; template eligibility check O(10 templates * notables) daily | |
| Auto-resolve | O(rounds<=8 * tiers 5) | no per-unit loop |
| Optional "Play battle" | existing battle-sim reuse, **cap ~40 sprites/side** (MAXU=512 ke andar) | |
| Capture / loyalty / favor | event-driven O(1) / daily O(S) | favor Int16[8] |
| Render culling | chunk-visible O(<=12) + icons O(visible parties+settlements) | koi per-frame add/destroy |
| HUD DOM | ~4 Hz, `setTxt` sirf changed value | |

## 4. Caps (hard)
`MAXS=56` settlements | `MAXP=80` parties (moving) | AI lords <=12 | hideouts <=6 (x<=3 parties, size<=40) | active quests 6 | perks <=10 | war/peace orders 3-4 | off-screen party update 1-2 Hz | **save < 60 KB** (estimate: settlements 56x~120 B = 7 KB + parties 80x~70 B = 6 KB + quests/relations/inventory/clock ~3 KB = **~16-20 KB**).

## 5. Time & speed
1 game-day = 100 s real (settings 90-120). Party speed formula: `5*(1+0.6*mountedRatio)*(1-min(0.4,size/500))*(night?0.8:1)*moraleMod`. Calibration (Phase 2 me tune): speed 5 ~ 0.57 cell/s -> kone se kone (~200 cell road) ~ 3.5 game-day.

## 6. Overworld <-> Explore
Enter settlement -> `GameScene` ko params `{civ, kind, seed}` (settlement id se). Abhi `GameScene` fixed 120x120 / 6 gaon hai; Phase 1 me `world-map.js` me chhota parametrized variant (kind=village ~48x48, town ~72x72, civ-style houses/banner) banega -- **extra art nahi**, existing `tools/world_open.py` civ houses reuse. Explore se exit -> Overworld wahi position par.

## 7. Save (Phase 6)
`localStorage` key `gk-campaign-v1`, JSON `{v, seed, day, clock, S:[...], P:[...], Q:[...], rel, favor, inv, hero}` -- sirf mutable state (static map seed + `worldmap.json` se rebuild). Autosave har game-day, corrupt/`v` mismatch par safe fallback (new game, purani save backup key me). Settings alag key `gk-settings-v1` (touch nahi).

## 8. Determinism
`world-sim.js` me sirf `this.rng()` (mulberry32). Daily tick order fixed: settlements id order -> parties id order -> quests. Check: `tools/bench-world.js` (same seed, 2 run, 30 game-day, state hash equal) + `bench-sim.js` se call.

## 9. Phases
0 Design (ye file) - 1 Map + OverworldScene - 2 World sim core - 3 Trade/Recruit UI - 4 Quests + Bandits - 5 Battle/Capture/Factions - 6 Save/Load. Har phase ke baad bench + headless Chrome (desktop + 844x390) + commit.
