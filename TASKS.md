# TASKS — next steps (priority order). Har item ke saath complexity note.

## Open World Campaign — "The Crown Basin" (design: `docs/WORLD.md`)
Caps: settlements <=56 | moving parties <=80 (off-screen 1-2 Hz) | AI lords <=12 | hideouts <=6 | quests 6 | save < 60 KB | texture ~9 MB. Sim = pure `world-sim.js`, seeded, 10 Hz fixed step.
- [x] **Phase 0 — Design**: `docs/WORLD.md` + yeh section. (map 160x160, typed-array layout, har system ka Time/Space table, caps, save estimate ~20 KB)
- [x] **Phase 1A — World map** (v0.4): `tools/build_worldmap.py` (seed 722) -> `data/worldmap.json/.bin` + 100 chunk PNG + `overview.png` + `minimap.png`; checks (BFS, area ratio 1.08, water/mountain) built-in; viewer `worldmap-debug.html`. Time: gen ~12 s (offline). Space: bin 51 KB, json 16 KB.
- [x] **Phase 1B — OverworldScene** (v0.4): `src/scenes/OverworldScene.js` + `src/systems/world-nav.js` (pure; `node tools/bench-nav.js`) + `src/ui/overworld-ui.js/.css` (GKOW). Chunk streaming (pool 40 Image slots, tex LRU 56 = 14 MB max, <=6 in-flight loads; zoom-out => overview 1.6 MB), 50 settlement icons + 22 labels pooled, tap-to-move (road-graph Floyd-Warshall 3.6 ms once, route O(1) ~20 us), day/night clock (1 day = 100 s), minimap, F3 perf, Enter -> `GameScene` village 48x48 / town 72x72 (`NPC_DATA.forSettlement`), Esc/Exit back. Menu: 'Campaign (Open World)'. Known: Attack/Trade/Recruit stubs; Crossing=roman style, Hollow Vale=english style in Explore.
- [x] **Phase 1C — polish** (v0.4.1): menu = Campaign primary + 'Dev / Sandbox' toggle (Explore sandbox andar); time control Pause/1x/2x/4x/8x (Space, 1-4; clock + movement `dt*ts`); travel tuning `SPEED_K` (longest route 1x ~226 s, 4x ~56 s, `bench-nav.js` check); settlement popup 'Travel here (auto)' (tap map = stop + 1x, `OverworldScene.eventHook` stub); location names from worldmap.json (`regions`, `kindNames`): 'Entering: <region>' toast, Explore banner 3 s -> small label. Complexity: sab O(1) / event-driven, DOM elements reuse.
- [x] **Phase 2 — World sim core** (v0.4.2): `src/systems/world-sim.js` (pure, seeded) + `data/campaign.json` + `tools/bench-world.js`. 50 settlements (pop/prosperity/loyalty/militia/garrison/hearth bands/6-goods stock-demand-price = base*clamp((d+1)/(s+1),.5,2.5)), 12 lords + caravans (<=16) + villager parties (<=20) + patrols (<=8) [MAXP 80], wages tiers 2/3/5/8/12 (gold khatam => morale -4/din, <20 => 3% desertion), factions 8 civ + neutral + player (war/peace daily), raids (-200..300 hearth, raided 14-21 din), event ring. Overworld: AI party banner icons (pool 79), tap party -> info popup, sim clock = HUD clock, timeScale se sim scale. Popup 3x2 grid. Complexity: step 10 Hz = O(MAXP/5) (party move 2 Hz, id-stagger); day = O(S*6+MAXP+S) ~1 ms. Measured: 365 din 0.8 ms/din (0.8 us/step), worst step ~4 ms, determinism OK, heap flat (5 MB). Space ~60 KB typed arrays. `node tools/bench-world.js` (bench-sim.js ise bhi chalata hai).
- [x] **Phase 3 — Trade + Recruit UI** (v0.4.3): `src/systems/campaign.js` (pure: buy/sell with +-3%/unit slippage + 5% sell spread, cargo limit 60+4*size, bestSell hint, recruit pool per settlement [village volunteers x0.8, tavern mercenary T2+ x1.5, relation +-25%, party cap 20+25*tier+5*lead], party upgrade [xp+gold] / disband; troops matrix civ x role x tier = 120 cells) + `src/ui/campaign-ui.js` (GKCamp modal: Trade/Recruit/Party tabs, green/red price hints, trend arrow, scrollable, buttons >=44 px, time pauses while open) + campaign.css. Trade/Recruit need you to be at the settlement; HUD sword button / P = Party. Stubs hata diye (Attack abhi Phase 5). Complexity: sab event-level O(S) (bestSell) / O(120) (stacks); koi per-frame cost nahi. bench-world: arbitrage 375% best margin, 10-unit round trip +903g, recruit/upgrade OK.
- [x] **Phase 4 — Quests + Bandits** (v0.4.4): `src/systems/world-sim-ext.js` (hideouts <=6 x <=3 bands, size 4+floor(day/10)+2*lvl+-3 cap 40, cooldown 14 din; looters raid low-security villages; 9 quest templates in `data/quests.json` [deliver, tools/animals, protect village, clear hideout, kill bandits, lord message, escort caravan, train troops], max 6 active, reward base+k*DM, time limit 6-60 din, relation +-5; auto-resolve (<=8 attrition rounds); village-raid Defend (25 s window); renown tiers 50/150/350/900 -> clan tier). UI: `campaign-screens.js` (Quests/Journal/Encounter/Defend/Hideout), map markers (hideouts, quest targets), minimap markers (lords/hideouts/quests), `OverworldScene.eventHook` ab REAL (hostile bands/lords within 2.2 cells -> encounter modal: Attack / Retreat). Complexity: daily O(hideouts*3 + S + 6), step O(1), encounter poll O(80) @ 20 Hz. Tested: bench-world phase4 check + headless flows (accept->journal->marker, encounter->victory, hideout clear, defend).
- [x] **Phase 5 — Battle/Capture/Factions** (v0.4.5): encounter = Attack (auto-resolve: <=8 attrition rounds) / Fight (REAL battle-sim skirmish: BattleScene 2 teams, `cfg.armies=[player,enemy,0,0]`, <=40 sprites/side, result -> casualties/loot/xp back to party) / Retreat (speed-based chance). Siege/assault (3 din wait, defenders -15%/din; +25% if assault now), capture -> Sack or Develop, fief income/day, REBELLION (loyalty<=15 AND militia>1.4*garrison), AI lords siege/capture (garrison erosion) + lord-vs-lord battles (lords rout, never die), renown 50/150/350/900 -> clan tier -> party cap, Favor (100 Vassal/400 Warlord/1000 King) + join/leave/declare war + stipend, defeat = captured(ransom)/escaped + 8 volunteers (no game over) + teleport, 4 story milestones (STORY.md: Stolen Bell, Sixth Party, Bell's Song, Crossing of Empires). UI: Factions/Siege/Capture/Story screens. Complexity: siege/assault O(8 rounds), daily +O(12^2) AI battles; capture O(1). Tested: bench-world phase5 check + headless: story modal, assault->capture->develop->owner icon, factions gift/join, Fight->BattleScene->Continue->result, defeat.
- [ ] **Phase 6 — Save/Load**: `gk-campaign-v1`, versioned, autosave daily, Continue in menu, corrupt-safe. Size < 60 KB.
- Open question: har civ ke ~9 naam (user list) vs ~48 settlements cap -> har civ 6 rakhe, baaki `spare`.

## Open World (done v0.3)
- [x] **Open World map** — 120x120, 6 gaon (civ-style houses), main route + branch roads, jungle/kheti border, stalls/well/haystack. Time: build ~20 ms (once). Space: ground+solid = 2x14.4 KB typed arrays, ~2150 objects (typed).
- [x] **Chunk rendering** — 8x8 chunks, RT pool 6..16 (lazy, 2 MB each), object pool 500->2400, max 1 bake/frame. Time: O(chunks in view) per 6 frames. Space: ~22 MB RT + ~9 MB textures @720p desktop; phone ~16 + 9.
- [x] **NPC system** — 80 pool, streaming spawn/despawn, LOD (full/4th-tick), behaviours: wander, shop (stall slots), work (fields), play (kids), vend, ride (horsemen), route travellers/couriers; DOM chat bubbles (4). Time: O(80) per tick (bench avg ~0.01 ms). Space: ~10 KB typed arrays.
- [x] **Civilian sprites** — tools/units.py: farmer/merchant/child/rider x 3 variants (12 sheets 336x384 = 0.5 MB GPU each).
- [ ] Open World follow-ups: quests (next prompt), touch joystick + minimap for Open World, NPC-vs-NPC soft separation, day/night + NPC schedules (market hours/home at night), trees/houses depth-sorted with chunk-static baking for far LOD, route-edge "gate" art, castle/keep ruin landmark, Pelayo ke liye NPC collision.

## Next up
- [ ] **Walls + trees as obstacles** — blocked-tile bitmap (Uint8Array N*N), units sliding collision; O(1) per unit. Space: N*N bytes.
- [ ] **Audio** — Phaser sound, lazy-load, max 8 voices, throttle hits (1 sound / 80 ms / type). Space: OGG < 1 MB each.
- [ ] **Hit feedback** — flash white 80 ms on damage (tint toggle only for visible units), dust puff pool (64). Time: O(visible).
- [ ] **Death anim** — 1 extra frame "fallen" per role; corpse decal already pooled (128).
- [x] **Formations** — Blob / Line / Shieldwall / Wedge (key F / HUD buttons), sirf Follow order mein, commander ke heading se rotate. Time: O(1) per unit (slot function) + 1 O(n) rank pass jo centroid loop mein merge hai. Space: rank Uint16Array(512) + roleN(16) = ~1 KB. (`_formSlot` in battle-sim.js)
- [x] **Group select** — Q Infantry / E Archers / R Cavalry / T All; per-group orders `ordR[team*4+role]`; selected units ke neeche ring (pool 128 images, texture 20x10 = 800 B). Time: O(visible). Space: negligible.
- [x] **Shieldwall ability** — infantry par ranged damage -40% (commander se 9 tiles ke andar). JSON `abilityCatalog.shieldwallFormation`; params sim mein mirror (`SHIELDWALL_*`) kyunki roster.js mein catalog nahi aata. TODO: `build_roster.py` se catalog params roster.js mein export karo taaki duplicate hat jaye.
- [ ] Formations ke follow-ups: Charge order mein bhi formation (abhi blob), bot commanders formation use karein, rank id-order se hai (spawn order) -> geometry-sorted slots se crossing kam hogi.
- [ ] **Relic of Dawn** capture point in the centre (aura buff, O(1) check per tick).

## Units & abilities
- [ ] Elephants (Indian/Persian), war chariot (Egyptian), camel (Indian/Arab): art in `tools/units.py` (ROLES + builders), 48x48 -> maybe 64x64 for elephant; stat from JSON.
- [ ] Implement `abilityCatalog`: chargeBonus (done), fireDamage, testudo, trampleSplash (AoE via grid cells), swarm.
- [ ] Army builder UI (budget points instead of fixed 40/70/100); cost from JSON `cost`.
- [ ] Balance pass: English royal knight (190 hp) overpowered vs others; normalise via budget cost.

## AI
- [ ] Bot personalities (rusher/turtle/opportunist), retreat low-HP units, focus-fire.
- [ ] Bot commanders use orders; alliances/diplomacy (2v2 mode).

## Meta
- [ ] Save/Load (localStorage): settings + campaign progress (compact JSON).
- [ ] Settings screen (volume, quality, controls), pause menu polish. (v0.3.1: menu mein Haptics + Battery saver + Fullscreen + Install -- localStorage `gk-settings-v1`; volume baaki)
- [x] PWA manifest + service worker (offline) -- `tools/build_pwa.py` (icons + manifest.webmanifest + sw.js; cache-first, versioned). Kuch bhi badlo -> `npm run pwa` dobara. SW sirf https ya `localhost/?pwa`.
- [ ] Campaign chapters (docs/STORY.md) + cutscene text.
- [ ] Online lockstep (see ROADMAP v1.0): input buffer, state hash per second.

## Perf watchlist
- [x] Mobile pass v0.3.1: Explore touch (joystick/RUN/TALK), pinch-zoom 1..3 (battle+explore), safe-area, rotate hint, fullscreen, auto-pause (visibilitychange), haptics, battery saver 30 fps. Complexity: sab O(1) / event-driven; TALK nearest = O(80) @4 Hz; naya texture 0; SW cache ~3 MB disk (RAM nahi).
- [ ] Texture atlas packing if sheets > 2048 px.
- [ ] Profile on real 4 GB phone (Chrome remote debug): target 30 fps at 270 units + low quality.
- [ ] WebGL context loss handling. (battery saver 30 fps option = done v0.3.1)
- [ ] Mobile follow-ups: battle HUD buttons landscape mein ~40% height lete hain (compact/collapsible panel), TALK ka asli kaam (quests), asli phone par haptic/fullscreen/PWA install check, iOS Safari (Fullscreen API iPhone par nahi).
