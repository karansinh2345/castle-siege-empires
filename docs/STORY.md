# STORY — Pelayo's Last Stand (v3: Ordara-Inspired "My General" Arc)

**Tone:** grounded medieval, light fantasy (omens, relics, weathered warbands). *My General / Ordara*-inspired sandbox framing: you begin as a humble levy with a borrowed spear and earn the title **"My General"** through battle, supply discipline, sieges, trade, and coalition diplomacy — not cutscenes alone.
**Original identity preserved:** All civilizations (Spanish Crown, English, Roman, Persian, Egyptian, Arab, Indian, Japanese, Vikings, Xin Dynasty, and the Hollow King) and maps (Crown Basin, Asturia Regia, the Crossing, Hollow Vale) remain *Castle Siege: Empires*' own.
Story data lives in `data/campaign.json -> story[]`, triggers in `world-sim-ext.js -> storyCheck`, screens in `campaign-screens.js -> X.story`.

## Setting — After the Last Emperor
The last **Emperor of the Crossing** has fallen, leaving the **Crown Basin** — four roads, shifting borderlands, and distant coastal fronts — fractured under a brittle truce. Eight great empires (Spanish Crown, English, Roman, Persian, Egyptian, Arab, Indian, Japanese) eye the ruined stone plaza of **the Crossing**; whoever holds it claims the mantle of Emperor of Empires. Expansion hosts **Vikings** (Norse Host) and **Xin Dynasty** remain playable in battle mode.

## Protagonist — Pelayo ("My General")
Once a farmer's son from the hills below **Asturia Regia**, Pelayo marched as an ordinary levy carrying a borrowed ash spear and a patched crimson cloak. When the garrison broke during the night raid, he rallied the survivors, held the gate, and earned the soldiers' quiet salute: *"My General."* Where he stands, the regiment holds — Follow, Hold, Charge, formations, and War Cries carry his voice. Hero art uses `pelayo_*` atlas frames and HUD portrait.

## Inciting Event
Under a rain-soaked dusk, the **Relic of Dawn** (an ancient war-bell cart whose toll panics enemy cavalry) is stolen from the Asturian keep. A rumor spreads fast: *"Spain broke the truce."* Three rival empires descend upon the borderlands. The true thief waits in shadow: **the Hollow King**, a masked lord financing bandits and proxy wars so the empires bleed each other dry.

## 5 Chapters (campaign milestones + battle-mode arc)
| # | Chapter | Trigger (campaign) | Battle-mode hook | Core lesson |
|---|---|---|---|---|
| 1 | **Last Stand** (Spanish Crown) | Day 0 | Grand Arena: defend Asturia Regia with a borrowed spear | Follow / Hold / Charge, formations, morale, camp resupply & War Cries |
| 2 | **The Crossing** (Spanish + English/Roman) | Near the Crossing or renown 50 | River + bridge choke-points, weather & churned mud | Crossing warfare, ammo economy, Relic capture |
| 3 | **Sands & Fire** (Persian / Arab / Egyptian) | Renown 150 or Day 45 | Siege engines (ram, trebuchet, ballista, tower), breaches & camp fire | Protecting supply camps, anti-cavalry Pike/Hold, breaching walls |
| 4 | **The Bell's Song** (Indian / Japanese) | Near Hollow Vale or renown 350 | Relic bell cart: escort + **bell ring** (ally morale +25, foe -18, cav -35) | Truth revealed: the Hollow King stole the bell |
| 5 | **Hollow Vale Siege** (Coalition, final) | Clan rank 3 or 3 fiefs | Multi-faction assault, walled stronghold | Coalitions, merged regiments, breaking the Hollow King |
(JSON `ch` keeps chapter number; array order is preserved for save `storyFlags` bit compatibility — bit 3 = ch5, bit 4 = ch3.)

## Commander Reputation Loop (Sandbox)
Renown tiers `50 / 150 / 350 / 900` grow your clan tier, party cap, and faction favor. Battles, quests, hideouts, trade, and fiefs build reputation; defeat leads to capture or escape (never game over). Custom regiment banner name, coat-of-arms tint, and emblem persist safely in compact saves (`< 60 KB`).

## Battle-Mode In-Scene Story Beats (Lightweight)
Arena start triggers 3 speech bubbles + camera pan (Relic -> rival keep -> Pelayo); *skip via click/tap/Space*. Relic capture/ring/destroy, wall breaches, supply-camp fire, regiment merge, and War Cries surface crisp toasts + subtle camera shake. Hero defeat displays `pelayo_defeat`.

## Lore & Mechanics Status
- **Ordara-style framing & "My General" arc:** DONE (text-only, zero asset bloat).
- **Relic of Dawn, Morale/Rout, Grand Arena, Siege Engines:** DONE.
- **Lite Tactical Hooks (Ammo/Resupply, Camp Fire, Weather/Mud, Merge, Pike/Feint, 5 War Cries):** DONE (`battle-sim.js`, pure & deterministic).
- **Regiment / Coat-of-Arms metadata:** DONE (`save.js` backward-compatible).
- **Hollow King boss AI / JSON civ abilities:** Roadmap (`TASKS.md`).

## Credits & Transparency Note
*Castle Siege: Empires* uses its own original civilizations, maps, pixel art, and deterministic simulation. Narrative pacing (fallen Emperor, regional fronts, humble levy rising to "My General") and tactical concepts (supply runners, weather/mud attrition, war cries, squad merging) draw loose inspiration from classic indie medieval command sandboxes (*My General / Ordara*). No external factions, trademarks, or asset packs are imported.
