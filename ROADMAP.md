# ROADMAP — Castle Siege: Empires

## v0.2 (ab) — Battle prototype
4-castle battle vs 3 bots, 8 civs x 3 roles, commander + Follow/Hold/Charge, keeps+towers shoot, minimap, touch controls, perf-first sim (bench-sim), Open World explore (v0.3: 120x120 map, 6 gaon, NPC system).

## v0.3 — Feel & polish
Hit sparks/dust, dying animation, screen shake on charge, sound (battle ambience, sword, bow, horn), commander abilities (rally cry), unit formations (line/wedge), walls+trees blocking, castle gates opening animation.

## v0.4 — Depth
Elephants/chariots/camels (new art + trample/charge abilities), civ-unique abilities (fire arrows, testudo, swarm...), army builder UI (budget points), morale + routing, relic capture objective.

## v0.4.0 — Open World Campaign (DONE)
Crown Basin overworld, world-sim (parties/economy/factions), trade+recruit+party UI, quests+bandits, battle/siege/capture/favor, save/load (3 slots + autosave), time control, tips. See `docs/WORLD.md`, `TASKS.md`. Next: balance tuning, sound, new civ units (elephant/chariot/camel), story chapters 2-8 as campaign scenarios.

## v0.5 — Campaign chapters
Chapters from `docs/STORY.md`, cutscene text screens, civ unlock + save (localStorage, compact), difficulty levels (bot aggression/economy).

## v0.6 — Mobile release prep
PWA (installable, offline cache), performance pass on real 4 GB device, battery/thermal check, UI scale, haptics, store assets.

## v1.0 — Online
Deterministic lockstep (sim already seeded + fixed-step): WebSocket relay, lobby, 4 players, reconnect/desync detection (state hash per second), replays = seed + inputs.

## Always
Time/space complexity budget (CLAUDE.md). Har feature ke saath bench + mobile estimate.
