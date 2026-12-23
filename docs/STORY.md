# STORY — Pelayo's Last Stand (v2: Relic arc + commander reputation sandbox)

**Tone:** grounded medieval, light fantasy (omens, relics). *My General*-jaisa sandbox: tum ek chhote commander ho jo **naam (renown) kamaata hai** -- ladai, siege, vyapar aur gathbandhan se -- sirf cutscene dekhne wale nahi.
Story ka sach (data) `data/campaign.json -> story[]`, trigger code `world-sim-ext.js -> storyCheck`, screens `campaign-screens.js -> X.story`.

## Setting
Purane **Emperor of the Crossing** ki maut ke baad aath saamrajya (Spanish Crown, English, Roman, Persian, Egyptian, Arab, Indian, Japanese) **Crown Basin** mein kamzor sandhi par jee rahe hain. Beech ka maidan **the Crossing** (chaar raste, purana pathar ka chowk) jo rakhta hai wahi agla "Emperor of Empires". Do aur dhaagi: **Vikings** (Norse Host) aur **Xin Dynasty** -- expansion factions, battle mode mein khel sakte ho.

## Hero — Pelayo
Chhote Asturian qile ka rakhwala. Laal cape, plume wala steel helm, broadsword, laal dhaal par sunehra cross. Jahan wo khada hota hai wahan sena tikti hai (Follow / Hold / Charge = uski "voice"). Battle mein uska hero art `pelayo_*` atlas frames hain; HUD portrait bhi wahi.

## Inciting event
Ek raat **Relic of Dawn** (prachin war-bell cart; bajne par dushman ke ghode bhaagte hain) qile se chori. Jhooth: *"Spain ne sandhi tod di."* Teen saamrajya chadh aate hain. Asli chor: **the Hollow King** -- naqaabposh "chhatha paksh", jo chahta hai ki saare saamrajya aapas mein ladkar khatam ho jaayein; wohi bandits ko paisa deta hai.

## 5 chapters (campaign milestones + battle mode ka dhaancha)
| # | Chapter | Trigger (campaign) | Battle-mode hook | Kya sikhata hai |
|---|---|---|---|---|
| 1 | **Last Stand** (Spanish) | Day 0 | Grand Arena: apna fortress, teen hamlawar | Follow / Hold / Charge, formation, morale + retreat |
| 2 | **The Crossing** (Spanish + English/Roman) | The Crossing ke paas ya renown 50 | Nadi + pul (bridge choke-points), chowk par Relic cart | Pul par ladna, Relic capture |
| 3 | **Sands & Fire** (Persian / Arab / Egyptian) | Renown 150 ya Day 45 | Siege engines (ram, trebuchet, ballista, tower), diwar breach | Elephants/chariots/camels ka darr, fire & siege |
| 4 | **The Bell's Song** (Indian / Japanese) | Hollow Vale ke paas ya renown 350 | Relic bell cart: capture + escort + **bell ring** (dost morale +25, dushman -18, cavalry -35) | Sachchai: ghanta Hollow King ne churaya |
| 5 | **Hollow Vale Siege** (coalition, final) | Clan rank 3 ya 3 fiefs | Multi-faction assault, walled stronghold | Coalition ke saath aakhri ghera |
(JSON mein `ch` field = chapter number; array order purane saves ke bits ke liye same rakha gaya hai -- 4th bit = rank/final, 5th = Sands & Fire.)

## Commander reputation loop (sandbox)
Renown tiers 50 / 150 / 350 / 900 -> clan tier -> party cap + favor. Har jeet, quest, hideout clear, aur fief renown deta hai; haar mein "captured / escaped" (game over nahi). Reputation hi story ko aage badhaata hai (chapter triggers upar).

## Battle-mode ke in-scene story beats (lightweight)
Arena start par 3 speech-bubble + camera pan (Relic -> dushman keep -> Pelayo): *Skip = click/tap/Esc*. Relic capture/ring/destroy par toast + camera shake. Hero gire to `pelayo_defeat` frame.

## Themes
Chhota sipahi vs bada saamrajya; ekta vs jhooth; "commander ki jagah sena ke beech hai"; reputation = asli taaqat.

## Gameplay hooks (story -> mechanics) -- STATUS
- **Relic of Dawn:** DONE (cart, capture, escort, bell aura, destroy + wreck).
- **Morale/Rout:** DONE. **Walls/trees/river obstacles + siege engines:** DONE (Grand Arena).
- **Hollow King (boss):** 5th AI team / special units -- baaki (TASKS.md).
- Har civ ki unique ability (JSON `abilityCatalog`) -- sim mein abhi nahi (TASKS.md).
