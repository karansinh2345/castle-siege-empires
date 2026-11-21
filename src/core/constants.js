/* constants.js -- game-wide numbers in ek jagah.
 * KYA KARTA HAI: tile size, map size, speed, zoom jaise settings rakhta hai.
 * KAISE KAAM KARTA HAI: baaki saari files GK.* se values padhti hain, isliye yahan badalne se sab jagah badalta hai. */
const GK = {
  TILE_W: 64,          // iso tile width  (assets 64x32 hain, ise mat badalna jab tak tiles re-generate na karo)
  TILE_H: 32,          // iso tile height
  MAP_W: 30,           // (purana village size -- ab sirf Iso ka default offset; Open World ka size = NPC_DATA.world.size = 120)
  MAP_H: 30,           // map kitne tiles lambi
  ZOOM: 2,             // camera zoom -- 2 = pixel art 2x bada; 3 karo to aur close
  WALK_SPEED: 95,      // pixels/sec (screen) -- badhao to Pelayo tez chalega
  RUN_MULT: 1.7,       // Shift dabane par speed multiplier
  PLAYER_RADIUS: 0.22  // collision radius in tiles -- chhota karo to walls ke paas tak ja sakta hai
};
// end of constants.js
