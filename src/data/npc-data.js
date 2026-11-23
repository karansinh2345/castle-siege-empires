/* npc-data.js -- Open World ka DATA (logic nahi): gaon, NPC archetypes, behaviour weights, chat lines.
 * KYA KARTA HAI: WorldMap (map banana) aur NpcSim (NPC chalana) dono yahin se padhte hain. Naya gaon / naya NPC type / nayi chat line = sirf yahan edit.
 * KAISE KAAM KARTA HAI:
 *   world.villages  : har gaon ka civ (house style), centre tile (x,y) aur role ('town' = bada bazaar wala, 'village' = chhota).
 *   world.roles     : role ke hisaab se plaza size, lane length, houses/ring radii, kheton ki ginti.
 *   archetypes      : NPC ke prakar. style = sprite sheet (farmer/merchant/child/rider, tools/units.py), speed tiles/sec,
 *                     quota = ek gaon ke paas hone par kitne NPC chahiye ({town, village} ya 'stalls' = har stall par 1 vendor),
 *                     acts = [behaviour, weight] (weighted random), dur = har behaviour ka [min,max] seconds, wander/leash = tiles.
 *                     route:true = border se main route par aane-jaane wale (global quota, sim spawn karta hai).
 *   chat            : har archetype ki idle chat lines (paas aane par random ek line bubble mein).
 * Hard cap: NpcSim.MAXN = 80 NPC ek saath (CLAUDE.md perf rules). Quota badhane se pehle bench-sim chalao. */
window.NPC_DATA = {
  styles: ['farmer', 'merchant', 'child', 'rider'],            // sprite sheet key = 'npc_' + style + '_' + variant (variants 0..2)
  world: {
    size: 120, seed: 20260, chunk: 16, borderMin: 8, borderVar: 7,   // map NxN tiles; border (jungle) chaudai 8..15 tiles
    spawn: { x: 60, y: 69 },                                          // Pelayo yahan shuru (central bazaar ke dakshin mein)
    route: { y: 60, amp: 6, half: 1.6 },                              // main route: west edge -> east edge, beech mein seedha (town par), baaki jagah halka mod
    roles: {
      town:    { plazaHalf: 4, lane: 14, rings: [7, 10.5, 14], houses: 12, fields: 4, radius: 16 },
      village: { plazaHalf: 2, lane: 10, rings: [6, 9.5],      houses: 7,  fields: 3, radius: 12 }
    },
    villages: [                                                        // 6 gaon, har ek alag civ ke ghar
      { name: 'Covadonga Market', civ: 'spanish',  x: 60, y: 60, role: 'town' },
      { name: 'Pushkar',          civ: 'indian',   x: 60, y: 24, role: 'village' },
      { name: 'Ashford',          civ: 'english',  x: 26, y: 36, role: 'village' },
      { name: 'Takeda',           civ: 'japanese', x: 94, y: 36, role: 'village' },
      { name: 'Castra Nova',      civ: 'roman',    x: 26, y: 86, role: 'village' },
      { name: 'Al-Wadi',          civ: 'arab',     x: 94, y: 86, role: 'village' }
    ]
  },
  sim: { chatRange: 6, chatTime: 3.6, chatCd: [8, 20], routeQuota: 9, routeEvery: 1.5 },   // chat range (tiles), bubble kitni der, agli line tak gap, border travellers ki max ginti
  archetypes: [
    { id: 'villager', style: 'farmer', speed: 0.85, quota: { town: 10, village: 5 }, wander: 8,
      acts: [['wander', 45], ['shop', 25], ['work', 20], ['rest', 10]], dur: { idle: [1.5, 4], rest: [3, 8], shop: [4, 9], work: [8, 16] },
      chat: ['Fine weather today.', 'The harvest looks good this year.', 'Have you seen the new stall in the bazaar?', 'My back aches from the fields...',
             'Stay a while, traveller!', 'They say a hero walks these lands.', 'Mind the road after dark.', 'Sweetest water in the land, from our well.'] },
    { id: 'child', style: 'child', speed: 1.15, quota: { town: 4, village: 2 }, wander: 4, leash: 5,
      acts: [['play', 80], ['wander', 20]], dur: { idle: [0.5, 1.5], play: [3, 7] },
      chat: ['Catch me if you can!', 'Look, a butterfly!', 'I am the king of the hill!', 'Race you to the well!', 'Are you a real knight?', 'Mama says no sweets before supper.'] },
    { id: 'vendor', style: 'merchant', speed: 0.7, quota: 'stalls', wander: 0,
      acts: [['vend', 100]], dur: { vend: [4, 6] },
      chat: ['Fresh goods! Best prices!', 'Come, come, take a look!', 'Apples sweet as honey!', 'Cloth from distant lands!', 'Warm bread, just baked!', 'Only the finest here, friend!'] },
    { id: 'horseman', style: 'rider', speed: 2.3, quota: { town: 2, village: 1 }, wander: 0,
      acts: [['ride', 100]], dur: { idle: [2, 6] },
      chat: ['Make way! Make way!', 'Hup! Hup!', 'The road is long today.'] },
    { id: 'traveller', style: 'merchant', speed: 1.0, route: true, weight: 70, wander: 0,
      acts: [['route', 100]], dur: { idle: [1, 2] },
      chat: ['Long road from the border...', 'Is this the way to the market?', 'Spices and silk for sale, friend!', 'Bandits were about. Be careful.'] },
    { id: 'courier', style: 'rider', speed: 2.6, route: true, weight: 30, wander: 0,
      acts: [['route', 100]], dur: { idle: [1, 2] },
      chat: ['Message for the town!', 'No time to talk!', 'Ride on!'] }
  ]
};
/* forSettlement(st): Campaign Overworld se "Enter" par chhota Explore map ka config banata hai (WorldMap + NpcSim dono isi se chalte hain).
 * st = { civ, kind: 'village' (48x48) | 'town' (72x72), seed, name }. Ek hi gaon (us civ ke ghar/banner), route north se, NPC quota wahi roles ke hisaab se,
 * route travellers kam (3). Return = NPC_DATA ki copy jisme sirf world + sim.routeQuota badle (archetypes/chat shared, allocation sirf Enter par). */
window.NPC_DATA.forSettlement = function (st) {
  const B = window.NPC_DATA, town = st.kind === 'town', size = town ? 72 : 48, c = size >> 1;
  const world = { size, seed: st.seed >>> 0, chunk: 16, borderMin: town ? 7 : 5, borderVar: town ? 5 : 3,           // size/border badlo to map ka size/jungle badlega
    spawn: { x: c, y: c + (town ? 9 : 7) }, route: { y: town ? c : c - 11, amp: 3, half: 1.6 }, roles: B.world.roles,
    villages: [{ name: st.name, civ: st.civ, x: c, y: c, role: town ? 'town' : 'village' }] };
    return Object.assign({}, B, { world: world, sim: Object.assign({}, B.sim, { routeQuota: 3 }) });
};
// end of npc-data.js -- naya gaon: villages mein ek row (civ ke house sprites manifest mein hone chahiye: house_<civ>_0/1). Naya NPC look: tools/units.py NPC_LOOK + style yahan.
