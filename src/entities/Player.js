/* Player.js -- Pelayo (controllable knight).
 * KYA KARTA HAI: WASD/Arrow input leke 8 directions mein chalata hai, sahi idle/walk animation chalata hai,
 * aur solid tiles (houses/stalls/trees) se takrata hai.
 * UPDATE (Open World): collision ab map.isSolid(i,j) se (WorldMap ka Uint8Array, map ke bahar = solid) -- pehle map.blocked[j][i] + GK.MAP_W/H tha.
 * KAISE KAAM KARTA HAI: movement screen-space mein hota hai (vertical speed aadhi, taaki iso mein barabar lage),
 * phir ground coords mein convert karke collision check hota hai (x aur y alag alag -> walls par slide karta hai).
 * Sprite sheet rows = directions [S,SE,E,NE,N,NW,W,SW], depth = feet ka y (Y-sorting). */
class Player {
  constructor(scene, map, spawn) {
    this.scene = scene; this.map = map;
    const sh = window.ASSET_MANIFEST.sheets.pelayo_walk;
    const p = Iso.toScreen(spawn.gx, spawn.gy);
    this.sprite = scene.add.sprite(p.x, p.y, 'pelayo_idle', 0).setOrigin(sh.anchorX / sh.frameW, sh.anchorY / sh.frameH);
    this.dir = 0;                                                    // 0 = South (neeche) -- start mein camera ki taraf
    this.keys = scene.input.keyboard.addKeys({
      up: 'W', down: 'S', left: 'A', right: 'D', uArr: 'UP', dArr: 'DOWN', lArr: 'LEFT', rArr: 'RIGHT', shift: 'SHIFT'
    });
    this._makeAnims();
    this.sprite.play('idle_0');
  }

  _makeAnims() {
    const a = this.scene.anims, n = window.ASSET_MANIFEST.sheets;
    for (let d = 0; d < 8; d++) {
      // FIX: anims global hote hain -- scene dobara start hone par (a) "key already exists" warning aati thi, aur (b) GameScene shutdown par Pelayo ke textures hat jaate hain,
      // to purani anim ke frames destroyed texture ko pakde rehte (TypeError sourceSize). Isliye pehle remove, phir naye texture se dobara create.
      if (a.exists('idle_' + d)) a.remove('idle_' + d); if (a.exists('walk_' + d)) a.remove('walk_' + d);
      a.create({ key: 'idle_' + d, frames: a.generateFrameNumbers('pelayo_idle', { start: d * n.pelayo_idle.frames, end: d * n.pelayo_idle.frames + n.pelayo_idle.frames - 1 }), frameRate: 3, repeat: -1 });
      a.create({ key: 'walk_' + d, frames: a.generateFrameNumbers('pelayo_walk', { start: d * n.pelayo_walk.frames, end: d * n.pelayo_walk.frames + n.pelayo_walk.frames - 1 }), frameRate: 10, repeat: -1 });
    }
  }

  // ground point (feet) blocked hai? radius ke 4 corners check karta hai
  isBlocked(gx, gy) {
    const r = GK.PLAYER_RADIUS;
    for (const [dx, dy] of [[-r, -r], [r, -r], [-r, r], [r, r]]) {
      const i = Math.floor(gx + dx), j = Math.floor(gy + dy);
      if (this.map.isSolid(i, j)) return true;                        // map ke bahar bhi solid
    }
    return false;
  }

  update(dtMs) {
    const k = this.keys;
    let dx = (k.right.isDown || k.rArr.isDown ? 1 : 0) - (k.left.isDown || k.lArr.isDown ? 1 : 0);
    let dy = (k.down.isDown || k.dArr.isDown ? 1 : 0) - (k.up.isDown || k.uArr.isDown ? 1 : 0);
    const J = (typeof GKUI !== 'undefined') ? GKUI.joy : null, joy = !!(J && J.active);       // MOBILE: touch joystick (screen-space x,y) keyboard ko override karta hai
    if (joy) { dx = J.x; dy = J.y; }
    const run = this.keys.shift.isDown || !!(J && J.run);
    const moving = dx !== 0 || dy !== 0;
    if (moving) {
      // direction row: angle 0=S, 90=E, 180=N, 270=W (sheet rows 45 degree steps)
      const ang = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360;
      this.dir = Math.round(ang / 45) % 8;
      // iso feel: vertical screen speed half (change 0.5 -> 1 to move equally fast up/down)
      const len = Math.hypot(dx, dy * 0.5);
      const sp = GK.WALK_SPEED * (run ? GK.RUN_MULT : 1) * dtMs / 1000;
      const vx = dx / len * sp, vy = dy * 0.5 / len * sp;
      const s = this.sprite;
      // FIX: pehle screen-x/y par slide hota tha, to gate/tower ke corner par atak jaata tha.
      // Ab movement ko ground axes (gx, gy) mein todke alag alag try karte hain -> walls par smoothly slide karta hai.
      const g0 = Iso.toGround(s.x, s.y), g1 = Iso.toGround(s.x + vx, s.y + vy);
      let gx = g0.gx, gy = g0.gy;
      if (!this.isBlocked(gx + (g1.gx - g0.gx), gy)) gx += g1.gx - g0.gx;   // gx axis par chalo agar free
      if (!this.isBlocked(gx, gy + (g1.gy - g0.gy))) gy += g1.gy - g0.gy;   // gy axis par chalo agar free
      const np = Iso.toScreen(gx, gy);
      s.setPosition(np.x, np.y);
    }
    const key = (moving ? 'walk_' : 'idle_') + this.dir;
    if (this.sprite.anims.currentAnim.key !== key) this.sprite.play(key);
    this.sprite.anims.timeScale = moving && run ? 1.5 : 1;
    this.sprite.setDepth(this.sprite.y + 0.5);                        // Y-sorting: jiska y bada, wo aage
  }
}
// end of Player.js
