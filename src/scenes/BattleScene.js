/* BattleScene.js -- 4-castle battle: RENDERING + INPUT (logic BattleSim mein hai).
 * KYA KARTA HAI: BattleSim ko fixed 20 Hz par chalata hai, har frame units ko interpolate karke sprites par dikhata hai,
 * keeps/towers/trees/ground lagata hai, camera commander ko follow karta hai, keyboard/touch input sim ko deta hai.
 * KAISE KAAM KARTA HAI (performance):
 *   - Ground = EK baar RenderTexture mein bake (1936 tile images har frame draw nahi hote).
 *   - Sprite POOL: MAXU slots ek baar bante hain; mare/offscreen units hidden (setVisible) -- runtime mein create/destroy nahi.
 *   - Frame sirf badalne par setFrame; camera-culling manual (screen ke bahar wale units skip).
 *   - Arrows/corpses = fixed pools; HP bars = ek Graphics, sirf damaged+visible units ke liye, har 3rd frame.
 *   - Sirf chune hue 4 civs ke textures load hote hain aur scene band hone par remove ho jaate hain (RAM). */
class BattleScene extends Phaser.Scene {
  constructor() { super('BattleScene'); }

  init(cfg) { this.cfg = cfg; }

  preload() {
    const man = window.ASSET_MANIFEST, civs = this.cfg.civs;                       // civs = 4 chune hue civ ids
    const t = this.add.text(20, 20, 'Loading battle...', { color: '#fff', fontSize: '18px' });
    this.load.on('complete', () => t.destroy());
    const img = k => { if (!this.textures.exists(k)) this.load.image(k, man.images[k].path); };
    ['grass_0', 'grass_1', 'grass_2', 'grass_3', 'grass_flower_0', 'grass_flower_1', 'grass_flower_2', 'dirt_0', 'dirt_1', 'dirt_2', 'cobble_0', 'cobble_1', 'tree_0', 'tree_1', 'bush'].forEach(img);
    civs.forEach(c => {
      img('keep_' + c); img('tower_' + c);
      const cv = man.civs[c], u = 'u_' + c, m = 'c_' + c;
      if (!this.textures.exists(u)) this.load.spritesheet(u, cv.units.path, { frameWidth: cv.units.frameW, frameHeight: cv.units.frameH });
      if (!this.textures.exists(m)) this.load.spritesheet(m, cv.cmd.path, { frameWidth: cv.cmd.frameW, frameHeight: cv.cmd.frameH });
    });
  }

  create() {
    const cfg = this.cfg, man = window.ASSET_MANIFEST, C = BattleSim.C, N = cfg.mapSize;
    this.N = N; Iso.setMap(N); this.ox = Iso.ox; this.oy = Iso.oy;
    this.sim = new BattleSim({ seed: cfg.seed, mapSize: N, army: cfg.army, armies: cfg.armies, roster: window.ROSTER,   // armies = Campaign 'Fight' (per-team size; 0 = team nahi) -- FIX: pehle cfg.armies sim tak pahunchta hi nahi tha
     
      teams: cfg.civs.map((c, i) => ({ civ: c, human: i === 0 })) });
    this.acc = 0; this.paused = false; this.lowQ = cfg.quality === 'low'; this.autoQ = cfg.quality === 'auto';
    this.frameN = 0; this.fpsAcc = 0; this.fpsN = 0; this.simMs = 0; this.simMax = 0; this.showPerf = false; this.resultShown = false; this.visCount = 0;
    this.cameras.main.setBackgroundColor('#0e1a10');
    this._bakeGround(); this._buildProps(); this._buildPools(); this._buildInput();
    const w = N * 64 + 128, h = this.oy + N * 32 + 64, cam = this.cameras.main;
    cam.setBounds(0, 0, w, h);
    this.zoom = Math.min(window.innerWidth, window.innerHeight) < 600 ? 1.5 : GK.ZOOM; cam.setZoom(this.zoom).setRoundPixels(true);
    const k = this.sim.cmdId[0]; const p = this._scr(this.sim.x[k], this.sim.y[k]); cam.centerOn(p.x, p.y);
    this.events.once('shutdown', () => this._cleanup());
    GKUI.bindBattle(this);
  }

  /* ---------- helpers ---------- */
  _scr(gx, gy) { return { x: this.ox + (gx - gy) * 32, y: this.oy + (gx + gy) * 16 }; }

  _bakeGround() {                                          // poora ground ek baar RenderTexture mein
    const N = this.N, w = N * 64 + 128, h = this.oy + N * 32 + 64;
    const rt = this.add.renderTexture(0, 0, w, h).setOrigin(0, 0).setDepth(-10); this.rt = rt;
    const kx = [], ky = [], c = N / 2;
    const sim = this.sim; for (let t = 0; t < 4; t++) { kx.push(sim.keepX[t]); ky.push(sim.keepY[t]); }
    const hash = (a, b) => { let x = Math.imul(a * 374761393 + b * 668265263, 1274126177); x = (x ^ (x >>> 13)) >>> 0; return (x % 1000) / 1000; };
    rt.beginDraw();
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const gx = i + .5, gy = j + .5; let key;
      let road = false;
      for (let t = 0; t < 4; t++) {                        // keep -> centre ki dirt road (point-to-segment distance)
        const sx = kx[t], sy = ky[t], dx = c - sx, dy = c - sy, l2 = dx * dx + dy * dy;
        let u = ((gx - sx) * dx + (gy - sy) * dy) / l2; u = Math.max(0, Math.min(1, u));
        const ex = sx + dx * u - gx, ey = sy + dy * u - gy; if (ex * ex + ey * ey < 1.4) { road = true; break; }
      }
      const cc = Math.max(Math.abs(gx - c), Math.abs(gy - c));
      const r = hash(i, j);
      if (cc < 3) key = 'cobble_' + (r < .5 ? 0 : 1);
      else if (road) key = 'dirt_' + (r * 3 | 0);
      else if (r < .08) key = 'grass_flower_' + (r * 37 | 0) % 3; else key = 'grass_' + (r * 4 | 0) % 4;
      rt.batchDraw(key, this.ox + (gx - gy) * 32 - 32, this.oy + (gx + gy) * 16 - 16);
    }
    rt.endDraw();
  }

  _buildProps() {
    const man = window.ASSET_MANIFEST, sim = this.sim, cfg = this.cfg; this.keeps = [];
    const put = (key, gx, gy, w, h, tint) => {            // footprint-centre (gx,gy), size w x h tiles
      const m = man.images[key], p = this._scr(gx, gy);
      return this.add.image(p.x, p.y, key).setOrigin(m.ox / m.w, m.oy / m.h).setDepth(p.y + (w + h) * 8);
    };
    for (let t = 0; t < 4; t++) {
      const civ = cfg.civs[t];
      this.keeps.push(put('keep_' + civ, sim.keepX[t], sim.keepY[t], 2, 2));
      put('tower_' + civ, sim.towX[t * 2], sim.towY[t * 2], 1, 1); put('tower_' + civ, sim.towX[t * 2 + 1], sim.towY[t * 2 + 1], 1, 1);
    }
    // trees: seeded RNG (sim ka rng nahi -- sim deterministic rehna chahiye)
    let s = (cfg.seed ^ 0x9e3779b9) >>> 0; const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    const N = this.N, c = N / 2; let placed = 0, guard = 0;
    while (placed < 70 && guard++ < 1500) {
      const gx = 1 + rnd() * (N - 2), gy = 1 + rnd() * (N - 2); let ok = true;
      for (let t = 0; t < 4 && ok; t++) { const dx = gx - sim.keepX[t], dy = gy - sim.keepY[t]; if (dx * dx + dy * dy < 100) ok = false;
        const ex = c - sim.keepX[t], ey = c - sim.keepY[t], l2 = ex * ex + ey * ey; let u = ((gx - sim.keepX[t]) * ex + (gy - sim.keepY[t]) * ey) / l2; u = Math.max(0, Math.min(1, u));
        const fx = sim.keepX[t] + ex * u - gx, fy = sim.keepY[t] + ey * u - gy; if (fx * fx + fy * fy < 9) ok = false; }
      if (Math.abs(gx - c) < 5 && Math.abs(gy - c) < 5) ok = false;
      if (!ok) continue;
      const r = rnd(); put(r < .4 ? 'tree_0' : (r < .8 ? 'tree_1' : 'bush'), gx, gy, 1, 1); placed++;
    }
  }

  _buildPools() {
    const man = window.ASSET_MANIFEST, MAXU = BattleSim.C.MAXU, cfg = this.cfg;
    // runtime-generated tiny textures (arrow + 4 corpse blobs) -- chhote, no file needed
    if (!this.textures.exists('arrow')) { const g = this.make.graphics({ x: 0, y: 0, add: false }); g.fillStyle(0xeeeeee, 1).fillRect(0, 0, 7, 1); g.fillStyle(0x886644, 1).fillRect(0, 0, 2, 1); g.generateTexture('arrow', 7, 1); g.destroy(); }
    const tc = [0xe8c04a, 0xe74c3c, 0x3498db, 0x2ecc71];
    for (let t = 0; t < 4; t++) if (!this.textures.exists('corpse' + t)) { const g = this.make.graphics({ x: 0, y: 0, add: false });
      g.fillStyle(0x000000, .35).fillEllipse(7, 4, 13, 6); g.fillStyle(tc[t], .9).fillRect(5, 3, 4, 2); g.generateTexture('corpse' + t, 14, 8); g.destroy(); }
    this.sprites = new Array(MAXU); this.slotKey = new Int16Array(MAXU).fill(-1); this.lastFrame = new Int16Array(MAXU).fill(-1); this.vis = new Uint8Array(MAXU);
    for (let i = 0; i < MAXU; i++) this.sprites[i] = this.add.sprite(0, 0, 'u_' + cfg.civs[0], 0).setVisible(false);
    this.arrows = []; this.arrowT = new Float32Array(96); this.arrowL = new Float32Array(96); this.arrowC = new Float32Array(96 * 4);
    for (let i = 0; i < 96; i++) this.arrows.push(this.add.image(0, 0, 'arrow').setVisible(false).setDepth(1e6));
    this.corpses = []; this.corpseN = 0; for (let i = 0; i < 128; i++) this.corpses.push(this.add.image(0, 0, 'corpse0').setVisible(false).setDepth(1));
    this.bars = this.add.graphics().setDepth(2e6); this.barTeamCol = tc;
    // selection ring: 20x10 texture (800 B) + 128 image pool (team 0 max FIELD_CAP=100 + margin). Graphics ki jagah pool: har frame tessellation nahi, batch render.
    if (!this.textures.exists('ring')) { const g = this.make.graphics({ x: 0, y: 0, add: false }); g.lineStyle(1, 0xe8c04a, 1).strokeEllipse(10, 5, 17, 8); g.generateTexture('ring', 20, 10); g.destroy(); }
    this.rings = []; for (let i = 0; i < 128; i++) this.rings.push(this.add.image(0, 0, 'ring').setVisible(false));
    this.ringShown = 0;                                    // rings[0..ringShown) abhi visible hain (sirf boundary par setVisible)
  }

  _buildInput() {
    const kb = this.input.keyboard;
    this.keys = kb.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,SHIFT');
    kb.on('keydown-ONE', () => this._order(0)); kb.on('keydown-TWO', () => this._order(1)); kb.on('keydown-THREE', () => this._order(2));
    const G = BattleSim.C;                                 // group select: Q=Infantry E=Archers R=Cavalry T=All; F = formation cycle
    kb.on('keydown-Q', () => this._selectGroup(G.GRP_INF)); kb.on('keydown-E', () => this._selectGroup(G.GRP_RNG));
    kb.on('keydown-R', () => this._selectGroup(G.GRP_CAV)); kb.on('keydown-T', () => this._selectGroup(G.GRP_ALL));
    kb.on('keydown-F', () => this._setForm((this.sim.formation[0] + 1) % G.N_FORM));
    kb.on('keydown-F3', () => { this.showPerf = !this.showPerf; GKUI.showPerf(this.showPerf); });
    kb.on('keydown-P', () => this.setPaused(!this.paused)); kb.on('keydown-ESC', () => this.setPaused(!this.paused));
    kb.on('keydown-PLUS', () => this._zoomBy(.25)); kb.on('keydown-MINUS', () => this._zoomBy(-.25));
    kb.on('keydown-NUMPAD_ADD', () => this._zoomBy(.25)); kb.on('keydown-NUMPAD_SUBTRACT', () => this._zoomBy(-.25));
    this.input.on('wheel', (p, o, dx, dy) => this._zoomBy(dy < 0 ? .25 : -.25));
    GKMobile.attachPinch(this, () => this.zoom, z => this._setZoom(z));                   // MOBILE: do-ungli pinch, wheel jaisi 1..3 limit
  }
  _setZoom(z) { this.zoom = Math.max(1, Math.min(3, z)); this.cameras.main.setZoom(this.zoom); }
  _zoomBy(d) { this._setZoom(this.zoom + d); }
  _order(o) { this.sim.setOrder(0, o); GKUI.refreshControls(this); }              // order sirf selected group(s) ko jaata hai
  _selectGroup(mask) { this.sim.selectGroups(0, mask); GKUI.refreshControls(this); }
  _setForm(f) { this.sim.setFormation(0, f); GKUI.refreshControls(this); GKUI.toast('Formation: ' + GKUI.FORM_NAMES[f]); }   // UI buttons bhi yahi call karte hain
  setPaused(p) { this.paused = p; GKUI.setPaused(p); }

  /* ---------- main loop ---------- */
  update(time, delta) {
    const sim = this.sim, dtS = Math.min(delta, 100) / 1000, SD = BattleSim.C.SIM_DT;
    // input -> sim (screen direction -> ground axes)
    const k = this.keys; let sx = (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0), sy = (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0);
    const j = GKUI.joy; if (j.active) { sx = j.x; sy = j.y; }
    sim.setInput(0, sx + sy, sy - sx, k.SHIFT.isDown || j.run);
    if (!this.paused && !sim.over) {
      this.acc += dtS; let n = 0; const t0 = performance.now();
      while (this.acc >= SD && n < 3) { sim.step(); this.acc -= SD; n++; }
      if (n === 3) this.acc = 0;                           // bahut peeche = catch-up nahi (spiral of death se bachao)
      if (n) { const ms = performance.now() - t0; this.simMs = this.simMs * .9 + (ms / n) * .1; if (ms / n > this.simMax) this.simMax = ms / n; }
    }
    const ck = sim.cmdId[0]; if (ck >= 0) { const h = sim.hp[ck]; if (this.lastCmdHp > h && this.lastCmdK === ck) GKMobile.vibrate(18); this.lastCmdHp = h; this.lastCmdK = ck; }   // HAPTIC: player commander ko damage lage (O(1))
    this._events(); this._render(this.paused || sim.over ? 1 : this.acc / SD, dtS);
    this._camera(dtS);
    // adaptive quality (auto mode): 2 s ka average fps
    this.fpsAcc += delta; this.fpsN++; this.frameN++;
    if (this.fpsAcc > 2000) { const fps = this.fpsN * 1000 / this.fpsAcc; this.fps = fps;
      if (this.autoQ) { if (fps < 38 && !this.lowQ) { this.lowQ = true; this.bars.clear(); } else if (fps > 56 && this.lowQ && this.frameN > 600) this.lowQ = false; }
      this.fpsAcc = 0; this.fpsN = 0; }
    if (this.frameN % 15 === 0) GKUI.update(this);        // ~4 Hz HUD/minimap
    if (sim.over && !this.resultShown) { this.resultShown = true; GKUI.showResult(this); }
  }

  _events() {                                              // sim events -> corpses, arrows, keep fall
    const sim = this.sim, cap = this.lowQ ? 48 : 128;
    for (let e = 0; e < sim.evN; e++) {
      if (sim.evT[e] === 1) {
        if (sim.evB[e] === BattleSim.C.ROLE_CMD && sim.evA[e] === 0) { GKUI.toast('Commander fell! Respawning...'); GKMobile.vibrate([60, 40, 90]); }
        const c = this.corpses[this.corpseN++ % cap], p = this._scr(sim.evX[e], sim.evY[e]);
        c.setTexture('corpse' + sim.evA[e]).setPosition(p.x, p.y - 2).setVisible(true);
      } else if (sim.evT[e] === 2) {
        const t = sim.evA[e]; if (t === 0) GKMobile.vibrate(200); this.keeps[t].setTint(0x444444); this.cameras.main.shake(250, 0.004);
        GKUI.toast(`${window.ROSTER[this.cfg.civs[t]].name} castle has fallen!`);
      }
    }
    sim.evN = 0;
    for (let s = 0; s < sim.shN; s++) {                    // arrow pool (sirf visual)
      let a = -1; for (let q = 0; q < 96; q++) if (this.arrowL[q] <= 0) { a = q; break; }
      if (a < 0) break;
      const p0 = this._scr(sim.shX0[s], sim.shY0[s]), p1 = this._scr(sim.shX1[s], sim.shY1[s]);
      this.arrowC[a * 4] = p0.x; this.arrowC[a * 4 + 1] = p0.y - 16; this.arrowC[a * 4 + 2] = p1.x; this.arrowC[a * 4 + 3] = p1.y - 10;
      this.arrowT[a] = 0; this.arrowL[a] = sim.shK[s] ? .3 : .22;
      this.arrows[a].setVisible(true);
    }
    sim.shN = 0;
  }

  _render(alpha, dt) {
    const sim = this.sim, cam = this.cameras.main, wv = cam.worldView, ox = this.ox, oy = this.oy, C = BattleSim.C, hi = sim.hi;
    const x0 = wv.x - 40, x1 = wv.right + 40, y0 = wv.y - 60, y1 = wv.bottom + 60;
    const sp = this.sprites, civs = this.cfg.civs, man = window.ASSET_MANIFEST; let vis = 0;
    const bars = this.bars, doBars = !this.lowQ && (this.frameN % 3 === 0); if (doBars) bars.clear();
    const selMask = sim.selMask[0], rings = this.rings; let rn = 0;                 // rn = is frame mein kitne rings lage
    for (let i = 0; i < sim.hi + 1 && i < C.MAXU; i++) {
      const s = sp[i];
      if (i >= hi || !sim.alive[i]) { if (this.vis[i]) { s.setVisible(false); this.vis[i] = 0; } continue; }
      const gx = sim.px[i] + (sim.x[i] - sim.px[i]) * alpha, gy = sim.py[i] + (sim.y[i] - sim.py[i]) * alpha;
      const px = ox + (gx - gy) * 32, py = oy + (gx + gy) * 16;
      if (px < x0 || px > x1 || py < y0 || py > y1) { if (this.vis[i]) { s.setVisible(false); this.vis[i] = 0; } continue; }
      const t = sim.team[i], r = sim.role[i], key = t * 4 + r;
      if (this.slotKey[i] !== key) {                       // slot ka team/role badla -> texture+origin ek baar
        const cv = man.civs[civs[t]];
        if (r === C.ROLE_CMD) s.setTexture('c_' + civs[t]).setOrigin(cv.cmd.anchorX / cv.cmd.frameW, cv.cmd.anchorY / cv.cmd.frameH);
        else s.setTexture('u_' + civs[t]).setOrigin(cv.units.anchorX / cv.units.frameW, cv.units.anchorY / cv.units.frameH);
        this.slotKey[i] = key; this.lastFrame[i] = -1;
      }
      // frame = row(role,dir) * cols + col
      const st = sim.state[i], d = sim.dir[i]; let f;
      if (r === C.ROLE_CMD) {
        const col = (st === C.ST_ATK && sim.atkAnim[i] > 0) ? 8 + Math.min(2, ((.3 - sim.atkAnim[i]) / .1) | 0) : (st === C.ST_MOVE ? ((sim.animT[i] * 8) | 0) % 8 : 0);
        f = d * 11 + col;
      } else {
        const col = (st === C.ST_ATK && sim.atkAnim[i] > 0) ? 4 + Math.min(2, ((.3 - sim.atkAnim[i]) / .1) | 0) : (st === C.ST_MOVE ? ((sim.animT[i] * 4) | 0) % 4 : 0);
        f = (r * 8 + d) * 7 + col;
      }
      if (this.lastFrame[i] !== f) { s.setFrame(f); this.lastFrame[i] = f; }
      s.setPosition(px, py).setDepth(py);
      if (!this.vis[i]) { s.setVisible(true); this.vis[i] = 1; }
      vis++;
      if (t === 0 && r !== C.ROLE_CMD && (selMask & (1 << r)) && rn < 128) {         // selected group ke unit ke neeche ring (sirf visible units -> culling ke baad)
        if (rn >= this.ringShown) rings[rn].setVisible(true);
        rings[rn++].setPosition(px, py).setDepth(py - 0.5);                          // depth = sprite ke theek neeche
      }
      if (doBars && (sim.hp[i] < sim.mhp[i] || r === C.ROLE_CMD)) {
        const w = r === C.ROLE_CMD ? 20 : 12, h = r === C.ROLE_CMD ? 54 : (r === C.ROLE_CAV ? 38 : 32), fr = sim.hp[i] / sim.mhp[i];
        bars.fillStyle(0x000000, .7).fillRect(px - w / 2 - 1, py - h - 1, w + 2, 4);
        bars.fillStyle(this.barTeamCol[t], 1).fillRect(px - w / 2, py - h, w * fr, 2);
      }
    }
    this.visCount = vis;
    for (let q = rn; q < this.ringShown; q++) rings[q].setVisible(false);            // jo rings pichhli frame mein the par ab nahi -> chhupao
    this.ringShown = rn;
    // arrows
    for (let q = 0; q < 96; q++) {
      if (this.arrowL[q] <= 0) continue;
      this.arrowT[q] += dt;
      const lifeMax = this.arrowL[q]; const u = Math.min(1, this.arrowT[q] / lifeMax);
      const ax = this.arrowC[q * 4], ay = this.arrowC[q * 4 + 1], bx = this.arrowC[q * 4 + 2], by = this.arrowC[q * 4 + 3];
      const x = ax + (bx - ax) * u, y = ay + (by - ay) * u - Math.sin(u * Math.PI) * 12;
      this.arrows[q].setPosition(x, y).setRotation(Math.atan2(by - ay, bx - ax));
      if (u >= 1) { this.arrowL[q] = 0; this.arrows[q].setVisible(false); }
    }
  }

  _camera(dt) {
    const sim = this.sim, cam = this.cameras.main; let gx, gy; const k = sim.cmdId[0];
    if (k >= 0) { gx = sim.x[k]; gy = sim.y[k]; } else { gx = sim.keepX[0]; gy = sim.keepY[0]; }
    const p = this._scr(gx, gy), tx = p.x - cam.width / 2, ty = p.y - 20 - cam.height / 2;   // Phaser: scroll = centre - width/2 (zoom se independent)
    const f = 1 - Math.pow(0.001, dt);                    // frame-rate independent smoothing
    cam.scrollX += (tx - cam.scrollX) * f; cam.scrollY += (ty - cam.scrollY) * f;
  }

  _cleanup() {                                             // RAM wapas: civ textures + generated textures hatao
    const civs = this.cfg.civs;
    civs.forEach(c => { ['u_' + c, 'c_' + c].forEach(k => { if (this.textures.exists(k)) this.textures.remove(k); }); });
    GKUI.unbindBattle();
    this.sim = null; this.sprites = null;
  }
}
// end of BattleScene.js -- zoom: GK.ZOOM / mobile 1.5; pools sizes (96 arrows, 128 corpses, 128 selection rings) upar _buildPools mein.
// Update: keys Q/E/R/T (group), F (formation); selected group ke neeche ring pool. Keys ka mapping _buildInput mein, sim API: selectGroups/setOrder/setFormation.
