/* chapters.js -- STORY CAMPAIGN DATA: "Pelayo's Last Stand", Chapters 1-8 (docs/STORY.md).
 * KYA KARTA HAI: har chapter ka title, civ, unlocks, cutscene (3-4 lines intro + outro), banner art (civ banner key) aur BATTLE config
 *   (civs, army composition, allies, weather, terrain, scenario = objective/time limit/ambush/relic) -- GKStory (src/ui/story.js) isse BattleSim cfg banata hai.
 * KAISE KAAM KARTA HAI: plain data (koi logic nahi) => naya chapter / balance = yahin edit. comp = [inf, ranged, cav, special] per team (0 = team nahi).
 *   Team slots: 0 = player (South keep), 1 = West, 2 = North, 3 = East. allies = groups jo aapas mein nahi ladte. hollowMask = Hollow King ke teams (dark tint).
 *   unlock = jeetne par khulne wale civs (Battle mode + agle chapters). world = Crown Basin story milestone index (data/campaign.json story[]) -- sync ke liye.
 * Balance tip: player comp badhao = aasaan; enemy keepMul/statMul badhao = mushkil. Time limits seconds mein. */
window.CHAPTERS = [
  { id: 1, title: 'Last Stand', civ: 'spanish', banner: 'banner_spanish', unlock: [], world: 0,
    intro: ['Night falls on Asturias. The Relic of Dawn, the old bell of your fort, is gone.', 'By morning a lie runs on every road: "Spain has broken the peace."', 'Three empires march on your walls at once.', 'Pelayo does not step back. Where he stands, the army stands.'],
    outro: ['The three banners fall back from your walls.', 'Among the dead you find no thief, only paid men with no colours.', 'The bell was taken by someone else. The road leads to the Crossing.'],
    battle: { civs: ['spanish', 'roman', 'english', 'japanese'], comp: [[40, 22, 16, 0], [18, 8, 6, 0], [18, 8, 6, 0], [18, 8, 6, 0]], weather: 0,
      scenario: { goal: 'Defend your castle and break the three armies', tips: [[2, 'Orders: 1 = Follow (army stays with Pelayo). Move with WASD / joystick.'], [14, '2 = Hold: your selected group stands its ground.'], [26, '3 = Charge: the selected group attacks the nearest enemy.'],
        [38, 'F (or the buttons) changes formation: Line, Shieldwall (arrows hurt less), Wedge.'], [52, 'Q / E / R / T select Infantry / Archers / Cavalry / All -- orders go only to the selected group.']] } } },
  { id: 2, title: 'The Stolen Bell', civ: 'spanish', banner: 'banner_spanish', unlock: ['english'], world: 1,
    intro: ['Raiders with masked faces ride east toward the Crossing.', 'Their captain carries the Relic of Dawn.', 'Catch him before he slips away -- and watch the hills.'],
    outro: ['The raider captain falls, but the relic is not on him.', 'A note in his saddlebag: "Pay is waiting at Hollow Vale."', 'English scouts saw the whole fight. Their lord asks to speak with you.'],
    battle: { civs: ['spanish', 'persian', 'english', 'roman'], comp: [[30, 14, 14, 0], [18, 8, 10, 0], [18, 10, 4, 0], [0, 0, 0, 0]], weather: 0,
      scenario: { goal: 'Kill the raider captain (red West army) before he escapes', targetCmd: 1, timeLimit: 150, onTime: 'lose', hollowMask: 2, ambush: { team: 2, at: 12 },
        tips: [[2, 'The raider captain leads the West army. Kill him before the timer runs out!'], [9, 'Something moves in the hills... keep your formation tight.']] } } },
  { id: 3, title: 'Longbow Winter', civ: 'english', banner: 'banner_english', unlock: ['roman'], world: 2,
    intro: ['Snow buries the ridge. The English lord offers his longbows to your cause.', 'Two empires, still believing the lie, climb toward the keep.', 'Hold the ridge until the storm breaks.'],
    outro: ['The storm breaks and the attackers retreat into the white.', 'English and Spanish banners stand side by side for the first time.', 'A Roman envoy arrives: the roads to the Crossing are in danger.'],
    battle: { civs: ['english', 'roman', 'spanish', 'japanese'], comp: [[24, 26, 8, 0], [30, 12, 10, 0], [18, 8, 6, 0], [28, 12, 12, 0]], weather: 2, allies: [[0, 2]],
      scenario: { goal: 'Survive the winter assault', timeLimit: 240, onTime: 'win',
        tips: [[2, 'Winter Snow: everyone is slower and arrows fly shorter. Your longbows pierce armour when they stand still.'], [20, 'Spain (North) fights beside you. Hold your keep until the timer ends.']] } } },
  { id: 4, title: 'Iron Roads', civ: 'roman', banner: 'banner_roman', unlock: ['persian'], world: 3,
    intro: ['Four roads meet at the stone junction in the heart of the Basin.', 'Whoever holds it holds every supply line to the Crossing.', 'The enemy comes in tight shieldwalls. Take the junction and keep it.'],
    outro: ['The junction is yours. Supply wagons roll again.', 'Captured orders bear the same masked seal as the raiders\'.', 'In the east, Persia gathers its Immortals... and its war elephants.'],
    battle: { civs: ['roman', 'spanish', 'japanese', 'english'], comp: [[40, 20, 16, 0], [15, 7, 2, 0], [0, 0, 0, 0], [15, 7, 2, 0]], weather: 0,
      scenario: { goal: 'Hold the road junction (centre) for 60 seconds', capture: { x: 22, y: 22, r: 3.5, need: 60 }, formation: [0, 2, 0, 2],
        tips: [[2, 'Move your army onto the stone junction in the centre and keep more men there than the enemy.'], [16, 'Press F for Shieldwall: Roman Testudo blocks 40% more arrows from the front but marches 30% slower.']] } } },
  { id: 5, title: 'Sands of Ctesiphon', civ: 'persian', banner: 'banner_persian', unlock: ['arab', 'egyptian'], world: 4,
    intro: ['Heat shimmers over the desert of Ctesiphon.', 'War elephants and chariots thunder out of the dust.', 'Break them, and Persia will listen to your words.'],
    outro: ['The great beasts lie still in the sand.', 'Persia\'s satrap bows: "We were told Spain paid the raiders."', 'Egypt and Arabia send riders. The river crossing is next.'],
    battle: { civs: ['persian', 'indian', 'roman', 'egyptian'], comp: [[32, 18, 12, 10], [16, 6, 4, 6], [0, 0, 0, 0], [16, 6, 4, 6]], weather: 3, allies: [[1, 3]],
      scenario: { goal: 'Defeat the elephant and chariot armies', tips: [[2, 'Desert Heat: foreign troops recover morale slowly. Elephants trample packed infantry -- spread out or use archers.'], [20, 'Your own elephants (Cavalry group, R) break enemy blobs. Charge them into packed lines.']] } } },
  { id: 6, title: 'River and Flame', civ: 'egyptian', banner: 'banner_egyptian', unlock: ['indian', 'japanese'], world: 5,
    intro: ['The river splits the valley; only two fords and the far banks can be crossed.', 'Egypt\'s archers dip their arrows in naphtha. Arabia\'s camels wait on the north bank.', 'Hold the fords. Let fire do the rest.'],
    outro: ['Smoke drifts over the red water.', 'A dying enemy captain laughs: "The Hollow King thanks you for every soldier you kill."', 'Now you know his name. India and Japan answer your call.'],
    battle: { civs: ['egyptian', 'indian', 'arab', 'roman'], comp: [[28, 22, 8, 8], [20, 10, 6, 4], [20, 10, 4, 8], [24, 10, 6, 0]], weather: 0, terrain: 'river', allies: [[0, 2], [1, 3]],
      scenario: { goal: 'Defeat both armies across the river', tips: [[2, 'The river blocks movement -- units cross only at the two fords or the land at each end.'], [18, 'Fire arrows burn: enemies lose health and morale. Camels scare horses (-15% cavalry attack).']] } } },
  { id: 7, title: 'The Bell\'s Song', civ: 'indian', banner: 'banner_indian', unlock: [], world: 6,
    intro: ['In the shadow of Hollow Vale you hear it, faint on the wind: the bell.', 'The Hollow King\'s men guard the Relic of Dawn on an old stone altar.', 'Reach it and ring it. Its song turns every enemy horse to flight.'],
    outro: ['The bell sings across the valley and the Hollow cavalry scatters.', 'The Relic of Dawn is home in Pelayo\'s hands.', 'Every empire now knows the truth. Only the Hollow King\'s fortress remains.'],
    battle: { civs: ['indian', 'persian', 'japanese', 'arab'], comp: [[30, 16, 8, 10], [20, 8, 10, 4], [24, 12, 10, 0], [20, 8, 10, 4]], weather: 1, allies: [[0, 2], [1, 3]],
      scenario: { goal: 'Reach the Relic (centre), ring it, then destroy the Hollow armies', capture: { x: 22, y: 22, r: 3, need: 20, bell: true }, hollowMask: 10,
        tips: [[2, 'Autumn Rain: mud slows cavalry and weakens their charge (1.25x). Japan (North) fights with you.'], [15, 'Hold the altar in the centre for 20 seconds to ring the Relic of Dawn!']] } } },
  { id: 8, title: 'Crossing of Empires', civ: 'spanish', banner: 'banner_spanish', unlock: [], world: 7,
    intro: ['Eight empires march under one banner: Pelayo\'s.', 'Before you rises the Hollow King\'s fortress at the Crossing.', 'End his war, and the Basin will name you Emperor of Empires.'],
    outro: ['The Hollow King\'s fortress falls. His mask lies broken in the dust.', 'At the Crossing, eight banners are raised around one bell.', 'They call Pelayo the Emperor of Empires. He only rings the bell, and goes home.'],
    battle: { civs: ['spanish', 'english', 'persian', 'roman'], comp: [[34, 20, 14, 0], [26, 18, 8, 0], [36, 18, 14, 12], [30, 14, 10, 0]], weather: 0, allies: [[0, 1, 3]],
      scenario: { goal: 'Destroy the Hollow King\'s fortress (North)', hollowMask: 4, keepMul: [1, 1, 1.6, 1], statMul: [1, 1, 1.1, 1],
        tips: [[2, 'Final battle! England (West) and Rome (East) fight beside you against the Hollow King (North).'], [25, 'His fortress is strong (1.6x walls). Bring the whole army and use Charge (3) on his keep.']] } } },
];
window.STORY_CIVS = ['spanish'];   // shuru mein khule civs; baaki chapters jeet kar (Battle mode + Story). Dev / Sandbox -> "Unlock all civs".
// end of chapters.js -- naya chapter: array mein object (id = position+1). Balance: comp / keepMul / statMul / timeLimit. world = campaign.json story index.
