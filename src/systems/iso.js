/* iso.js -- isometric projection helpers.
 * KYA KARTA HAI: ground (tile) coordinates <-> screen pixel coordinates convert karta hai.
 * KAISE KAAM KARTA HAI: 2:1 isometric: screen.x = ox + (gx-gy)*32 , screen.y = oy + (gx+gy)*16.
 * gx badhne par screen par neeche-right, gy badhne par neeche-left jaata hai. */
const Iso = {
  ox: GK.MAP_H * (GK.TILE_W / 2) + 64,   // x-offset taaki map ka left corner negative x par na jaye
  oy: 96,                                // y-offset (upar thodi jagah chhodi hai tall walls ke liye)
  setMap(n) { this.ox = n * (GK.TILE_W / 2) + 64; },   // map size badalne par x-offset dobara set karo (village=30, battle=44)
  toScreen(gx, gy) {
    return { x: this.ox + (gx - gy) * (GK.TILE_W / 2), y: this.oy + (gx + gy) * (GK.TILE_H / 2) };
  },
  toGround(sx, sy) {
    const a = (sx - this.ox) / (GK.TILE_W / 2), b = (sy - this.oy) / (GK.TILE_H / 2);
    return { gx: (a + b) / 2, gy: (b - a) / 2 };
  }
};
// end of iso.js
