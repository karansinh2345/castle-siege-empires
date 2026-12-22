/* BattleScene.js -- 4-castle battle: RENDERING + INPUT + AUDIO cues (logic BattleSim mein hai).
 * KYA KARTA HAI: BattleSim ko fixed 20 Hz par chalata hai, har frame units ko interpolate karke sprites par dikhata hai,
 * keeps/towers/palisade/trees/river/ground lagata hai, weather (rain/snow/heat) dikhata hai, camera commander ko follow karta hai,
 * keyboard/touch input sim ko deta hai, sim events se procedural sound (GKAudio) bajata hai.
 * KAISE KAAM KARTA HAI (performance):
 *   - Ground = EK baar RenderTexture mein bake (tiles + river + weather tint) -- per frame draw nahi.
 *   - Sprite POOL: MAXU slots ek baar bante hain; mare/offscreen units hidden (setVisible) -- runtime mein create/destroy nahi.
 *   - Frame/flip/tint sirf badalne par set; camera-culling manual (screen ke bahar wale units skip).
 *   - 16D (Phase 7): cav/commander/special sheets mein 9 rows (S..N via E); W side = same row + flipX. Row tables per (team,role) create() mein
 *     manifest 'rows' se ek baar banti hain (rowS/rowD typed arrays) -- per-frame object lookup nahi.
 *   - Arrows/corpses/rings/weather particles = fixed pools; HP bars = ek Graphics, sirf damaged+visible units ke liye, har 3rd frame.
 *   - Sirf chune hue 4 civs ke textures (+ special sheet agar civ ka ho) load hote hain aur scene band hone par remove (RAM).
 *   - Clan banner: player civ ke sheets EK BAAR recolor (GKBanner.recolorSheet) -- purana texture hatta hai, VRAM double nahi.
 * Texture budget (worst, 4 special civs): units 4x1.54 + cmd 4x1.55 + special 4x0.98 = 16.3 MB + ground RT 18 MB + props ~2 MB = ~36 MB (< 40 MB). */
class BattleScene extends Phaser.Scene {
  constructor() { super('BattleScene'); }

  init(cfg) { this.cfg = cfg; }

  preload() {
    const man = window.ASSET_MANIFEST, civs = this.cfg.civs;                       // civs = 4 chune hue civ ids
    const tip = window.GKUI && GKUI.randomTip ? GKUI.randomTip() : '';
    const t = this.add.text(20, 20, 'Loading battle...' + (tip ? '\n\nTip: ' + tip : ''), { color: '#fff', fontSize: '18px', wordWrap: { width: Math.min(640, window.innerWidth - 40) } });
    this.load.on('complete', () => t.destroy());
    const img = k => { if (!this.textures.exists(k) && man.images[k]) this.load.image(k, man.images[k].path); };
    ['grass_0', 'grass_1', 'grass_2', 'grass_3', 'grass_flower_0', 'grass_flower_1', 'grass_flower_2', 'dirt_0', 'dirt_1', 'dirt_2', 'cobble_0', 'cobble_1', 'tree_0', 'tree_1', 'bush', 'wall_x', 'wall_y'].forEach(img);
    civs.forEach(c => {
      img('keep_' + c); img('tower_' + c);
      const cv = man.civs[c], u = 'u_' + c, m = 'c_' + c, s = 's_' + c;
      if (!this.textures.exists(u)) this.load.spritesheet(u, cv.units.path, { frameWidth: cv.units.frameW, frameHeight: cv.units.frameH });
      if (!this.textures.exists(m)) this.load.spritesheet(m, cv.cmd.path, { frameWidth: cv.cmd.frameW, frameHeight: cv.cmd.frameH });
      if (cv.special && !this.textures.exists(s)) this.load.spritesheet(s, cv.special.path, { frameWidth: cv.special.frameW, frameHeight: cv.special.frameH });   // sirf special wale civ (1 MB)
    });
  }

  create() {
    const cfg = this.cfg, C = BattleSim.C, N = cfg.mapSize;
    this.N = N; Iso.setMap(N); this.ox = Iso.ox; this.oy = Iso.oy;
    this.sim = new BattleSim({ seed: cfg.seed, mapSize: N, army: cfg.army, armies: cfg.armies, comp: cfg.comp, roster: window.ROSTER, abilityParams: window.ABILITY_PARAMS,
      weather: cfg.weather | 0, terrain: cfg.terrain || '', allies: cfg.allies, scenario: cfg.scenario,   // Phase 7: comp = asli army, weather/terrain/allies/scenario = story chapters
      teams: cfg.civs.map((c, i) => ({ civ: c, human: i === 0 })) });
    this.acc = 0; this.paused = false; this.lowQ = cfg.quality === 'low'; this.autoQ = cfg.quality === 'auto';
    this.frameN = 0; this.fpsAcc = 0; this.fpsN = 0; this.simMs = 0; this.simMax = 0; this.showPerf = false; this.resultShown = false; this.visCount = 0;
    this.cameras.main.setBackgroundColor('#0e1a10');
    this._clanBanner(); this._rowTables();
    this._bakeGround(); this._buildProps(); this._buildPools(); this._buildWeather(); this._buildInput();
    const w = N * 64 + 128, h = this.oy + N * 32 + 64, cam = this.cameras.main;
    cam.setBounds(0, 0, w, h);
    this.zoom = Math.min(window.innerWidth, window.innerHeight) < 600 ? 1.5 : GK.ZOOM; cam.setZoom(this.zoom).setRoundPixels(true);
    const k = this.sim.cmdId[0]; const p = this._scr(this.sim.x[k], this.sim.y[k]); cam.centerOn(p.x, p.y);
    this.tac = false; this.tacX = p.x; this.tacY = p.y; this.tacZ = 0; this.tacAcc = 0; this.tacMin = 0.5;   // Phase 8 tactical view (tacMin = sabse door zoom; 0.5 se kam = sprites bahut chhote)
    this.camFight = /[?&]cam=fight\b/.test(window.location.search);                                     // testing: ?cam=fight
    this.events.once('shutdown', () => this._cleanup());
    GKUI.bindBattle(this);
    if (window.GKAudio) { GKAudio.setAmbient(this.sim.weather === C.WX_RAIN ? 'rain' : 'wind'); GKAudio.play('horn', 0.8); }
    const wn = C.WEATHER_NAMES[this.sim.weather]; this.tipQ = (cfg.scenario && cfg.scenario.tips) ? cfg.scenario.tips.slice() : [[1.5, (this.sim.weather ? wn + ': ' + GKUI.weatherHint(this.sim.weather) + ' ' : '') + 'Tip: ' + GKUI.randomTip()]];
  }

  /* ---------- helpers ---------- */
  _scr(gx, gy) { return { x: this.ox + (gx - gy) * 32, y: this.oy + (gx + gy) * 16 }; }

  /* CLAN BANNER: player (team 0) ke civ sheets recolor -- sirf jab wahi civ kisi aur team ke paas na ho (warna dushman bhi player rang mein!) */
  _clanBanner() {
    const civs = this.cfg.civs, c0 = civs[0], man = window.ASSET_MANIFEST, cv = man.civs[c0]; this.recolored = false;
    if (!window.GKBanner || !GKBanner.data.on || civs.indexOf(c0, 1) > 0 || !cv.style) return;
    const t0 = performance.now();
    GKBanner.recolorSheet(this, 'u_' + c0, cv.style, cv.units.frameW, cv.units.frameH); GKBanner.recolorSheet(this, 'c_' + c0, cv.style, cv.cmd.frameW, cv.cmd.frameH);
    if (cv.special) GKBanner.recolorSheet(this, 's_' + c0, cv.style, cv.special.frameW, cv.special.frameH);
    this.recolored = true; this.recolorMs = performance.now() - t0;
  }
  /* row tables (team*5+role): rowS = start row, rowD = dirs (8/16), rowC = cols. Purana manifest (rows nahi) => 8D fallback. */
  _rowTables() {
    const man = window.ASSET_MANIFEST, C = BattleSim.C; this.rowS = new Uint8Array(20); this.rowD = new Uint8Array(20); this.rowC = new Uint8Array(20);
    for (let t = 0; t < 4; t++) { const cv = man.civs[this.cfg.civs[t]], R = cv.units.rows, names = ['infantry', 'ranged', 'cavalry'];
      for (let r = 0; r < 3; r++) { const o = t * 5 + r; if (R && R[names[r]]) { this.rowS[o] = R[names[r]][0]; this.rowD[o] = R[names[r]][2]; } else { this.rowS[o] = r * 8; this.rowD[o] = 8; } this.rowC[o] = cv.units.cols; }
      this.rowS[t * 5 + C.ROLE_CMD] = 0; this.rowD[t * 5 + C.ROLE_CMD] = cv.cmd.dirs || 8; this.rowC[t * 5 + C.ROLE_CMD] = cv.cmd.cols;
      if (cv.special) { this.rowS[t * 5 + C.ROLE_SPC] = 0; this.rowD[t * 5 + C.ROLE_SPC] = cv.special.dirs || 16; this.rowC[t * 5 + C.ROLE_SPC] = cv.special.cols; }
      else { this.rowS[t * 5 + C.ROLE_SPC] = this.rowS[t * 5 + 2]; this.rowD[t * 5 + C.ROLE_SPC] = this.rowD[t * 5 + 2]; this.rowC[t * 5 + C.ROLE_SPC] = cv.units.cols; }   // special nahi = cav row
    }
  }

  _bakeGround() {                                          // poora ground ek baar RenderTexture mein (+ river + weather tint)
    const N = this.N, w = N * 64 + 128, h = this.oy + N * 32 + 64, sim = this.sim, C = BattleSim.C;
    const rt = this.add.renderTexture(0, 0, w, h).setOrigin(0, 0).setDepth(-10); this.rt = rt;
    if (!this.textures.exists('water')) { const g = this.make.graphics({ x: 0, y: 0, add: false }); g.fillStyle(0x2f6f9a, 1).fillPoints([{ x: 32, y: 0 }, { x: 64, y: 16 }, { x: 32, y: 32 }, { x: 0, y: 16 }], true);
      g.fillStyle(0x6fb0d8, .5).fillRect(18, 12, 10, 1).fillRect(36, 19, 12, 1); g.generateTexture('water', 64, 32); g.destroy(); }
    const kx = [], ky = [], c = N / 2;
    for (let t = 0; t < 4; t++) { kx.push(sim.keepX[t]); ky.push(sim.keepY[t]); }
    const hash = (a, b) => { let x = Math.imul(a * 374761393 + b * 668265263, 1274126177); x = (x ^ (x >>> 13)) >>> 0; return (x % 1000) / 1000; };
    rt.beginDraw();
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const gx = i + .5, gy = j + .5; let key;
      let road = false;
      for (let t = 0; t < 4; t++) {
        const sx = kx[t], sy = ky[t], dx = c - sx, dy = c - sy, l2 = dx * dx + dy * dy;
        let u = ((gx - sx) * dx + (gy - sy) * dy) / l2; u = Math.max(0, Math.min(1, u));
        const ex = sx + dx * u - gx, ey = sy + dy * u - gy; if (ex * ex + ey * ey < 1.4) { road = true; break; }
      }
      const cc = Math.max(Math.abs(gx - c), Math.abs(gy - c)), r = hash(i, j);
      if (sim.blk[j * N + i] === C.B_WATER) key = 'water';
      else if (cc < 3) key = 'cobble_' + (r < .5 ? 0 : 1);
      else if (road) key = 'dirt_' + (r * 3 | 0);
      else if (r < .08) key = 'grass_flower_' + (r * 37 | 0) % 3; else key = 'grass_' + (r * 4 | 0) % 4;
      rt.batchDraw(key, this.ox + (gx - gy) * 32 - 32, this.oy + (gx + gy) * 16 - 16);
    }
    rt.endDraw();
    // WEATHER tint (ek baar): rain = geela/keechad, snow = safed parat, heat = garam peela. Yeh rang badlo to mausam ka look badlega.
    const W = sim.weather; if (W === C.WX_RAIN) rt.setTint(0x9aa49a); else if (W === C.WX_HEAT) rt.setTint(0xffe0b0);
    if (W === C.WX_SNOW || W === C.WX_RAIN) {
      const g = this.make.graphics({ x: 0, y: 0, add: false }), top = this._scr(0, 0), rr = this._scr(N, 0), bt = this._scr(N, N), lf = this._scr(0, N);
      g.fillStyle(W === C.WX_SNOW ? 0xf4f8ff : 0x3a2e22, W === C.WX_SNOW ? 0.55 : 0.18).fillPoints([top, rr, bt, lf], true);
      let s = (this.cfg.seed ^ 77) >>> 0; const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
      g.fillStyle(W === C.WX_SNOW ? 0xffffff : 0x4a3a2a, W === C.WX_SNOW ? 0.7 : 0.35);
      for (let k = 0; k < 500; k++) { const p = this._scr(rnd() * N, rnd() * N); g.fillEllipse(p.x, p.y, 6 + rnd() * 18, 3 + rnd() * 7); }   // barf ke dher / keechad ke gaddhe
      rt.draw(g); g.destroy();
    }
  }

  _buildProps() {
    const man = window.ASSET_MANIFEST, sim = this.sim, cfg = this.cfg, C = BattleSim.C, N = this.N; this.keeps = [];
    const put = (key, gx, gy, w, h, sc) => {              // footprint-centre (gx,gy), size w x h tiles
      const m = man.images[key], p = this._scr(gx, gy);
      return this.add.image(p.x, p.y, key).setOrigin(m.ox / m.w, m.oy / m.h).setDepth(p.y + (w + h) * 8).setScale(sc || 1);
    };
    for (let t = 0; t < 4; t++) {
      const civ = cfg.civs[t];
      const kp = put('keep_' + civ, sim.keepX[t], sim.keepY[t], 2, 2); this.keeps.push(kp);
      put('tower_' + civ, sim.towX[t * 2], sim.towY[t * 2], 1, 1); put('tower_' + civ, sim.towX[t * 2 + 1], sim.towY[t * 2 + 1], 1, 1);
      if (sim.hollow[t]) kp.setTint(0x6a5a8a);
    }
    // CLAN BANNER jhanda player ke keep + towers par
    if (window.GKBanner) { const fk = GKBanner.flagTexture(this, 'clan_flag'), m = man.images['keep_' + cfg.civs[0]], p = this._scr(sim.keepX[0], sim.keepY[0]);
      this.add.image(p.x + 4, p.y - m.oy + 6, fk).setOrigin(0.1, 1).setDepth(p.y + 40);
      for (let s = 0; s < 2; s++) { const mt = man.images['tower_' + cfg.civs[0]], q = this._scr(sim.towX[s], sim.towY[s]); this.add.image(q.x + 2, q.y - mt.oy + 4, fk).setOrigin(0.1, 1).setDepth(q.y + 30).setScale(0.75); } }
    // PALISADE (sim.blk === WALL): chhoti deewar (scale 0.55) -- tangent ke hisaab se wall_x / wall_y
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (sim.blk[j * N + i] === C.B_WALL) {
      let best = 0, bd = 1e9; for (let t = 0; t < 4; t++) { const d = (i + .5 - sim.keepX[t]) ** 2 + (j + .5 - sim.keepY[t]) ** 2; if (d < bd) { bd = d; best = t; } }
      const a = Math.atan2(j + .5 - sim.keepY[best], i + .5 - sim.keepX[best]), tx = -Math.sin(a), ty = Math.cos(a);
      put(Math.abs(tx) > Math.abs(ty) ? 'wall_x' : 'wall_y', i + .5, j + .5, 1, 1, 0.55);
    }
    // trees: sim ne rakhe (ab obstacle + cover hain); bush = sirf cover
    for (let k = 0; k < sim.nTrees; k++) put(['tree_0', 'tree_1', 'bush'][sim.treeK[k]], sim.treeX[k], sim.treeY[k], 1, 1);
    // story: capture zone / relic marker
    const Z = cfg.scenario && cfg.scenario.capture; if (Z) { const p = this._scr(Z.x, Z.y), g = this.add.graphics().setDepth(-5); g.lineStyle(2, Z.bell ? 0xf1c40f : 0xe8e4d8, .85).strokeEllipse(p.x, p.y, Z.r * 64, Z.r * 32); this.zoneG = g;
      if (Z.bell) { const b = this.add.graphics().setDepth(p.y + 10); b.fillStyle(0x3a2a1e).fillRect(p.x - 10, p.y - 34, 3, 34).fillRect(p.x + 7, p.y - 34, 3, 34).fillRect(p.x - 12, p.y - 36, 24, 3); b.fillStyle(0xe8c04a).fillTriangle(p.x - 6, p.y - 14, p.x + 6, p.y - 14, p.x, p.y - 30).fillRect(p.x - 7, p.y - 16, 14, 3); } }
  }

  _buildPools() {
    const MAXU = BattleSim.C.MAXU, cfg = this.cfg;
    if (!this.textures.exists('arrow')) { const g = this.make.graphics({ x: 0, y: 0, add: false }); g.fillStyle(0xeeeeee, 1).fillRect(0, 0, 7, 1); g.fillStyle(0x886644, 1).fillRect(0, 0, 2, 1); g.generateTexture('arrow', 7, 1); g.destroy(); }
    const tc = [0xe8c04a, 0xe74c3c, 0x3498db, 0x2ecc71];
    for (let t = 0; t < 4; t++) if (!this.textures.exists('corpse' + t)) { const g = this.make.graphics({ x: 0, y: 0, add: false });
      g.fillStyle(0x000000, .35).fillEllipse(7, 4, 13, 6); g.fillStyle(tc[t], .9).fillRect(5, 3, 4, 2); g.generateTexture('corpse' + t, 14, 8); g.destroy(); }
    this.sprites = new Array(MAXU); this.slotKey = new Int16Array(MAXU).fill(-1); this.lastFrame = new Int16Array(MAXU).fill(-1); this.vis = new Uint8Array(MAXU);
    this.lastFlip = new Uint8Array(MAXU); this.lastTint = new Uint8Array(MAXU);
    for (let i = 0; i < MAXU; i++) this.sprites[i] = this.add.sprite(0, 0, 'u_' + cfg.civs[0], 0).setVisible(false);
    this.arrows = []; this.arrowT = new Float32Array(96); this.arrowL = new Float32Array(96); this.arrowC = new Float32Array(96 * 4);
    for (let i = 0; i < 96; i++) this.arrows.push(this.add.image(0, 0, 'arrow').setVisible(false).setDepth(1e6));
    this.corpses = []; this.corpseN = 0; for (let i = 0; i < 128; i++) this.corpses.push(this.add.image(0, 0, 'corpse0').setVisible(false).setDepth(1));
    this.bars = this.add.graphics().setDepth(2e6); this.barTeamCol = tc;
    if (!this.textures.exists('ring')) { const g = this.make.graphics({ x: 0, y: 0, add: false }); g.lineStyle(1, 0xe8c04a, 1).strokeEllipse(10, 5, 17, 8); g.generateTexture('ring', 20, 10); g.destroy(); }
    this.rings = []; for (let i = 0; i < 128; i++) this.rings.push(this.add.image(0, 0, 'ring').setVisible(false));
    this.ringShown = 0;
  }

  /* WEATHER particles: screen-space pool (scrollFactor 0). Rain 1x7 streak, snow 2x2, heat = dhool + halka narangi overlay. LOW quality = 1/3 particles. */
  _buildWeather() {
    const C = BattleSim.C, W = this.sim.weather; this.wxN = 0; this.wxP = null; if (W === C.WX_CLEAR) return;
    const key = 'wx_' + W; if (!this.textures.exists(key)) { const g = this.make.graphics({ x: 0, y: 0, add: false });
      if (W === C.WX_RAIN) g.fillStyle(0xbfd4e8, .75).fillRect(0, 0, 1, 7); else if (W === C.WX_SNOW) g.fillStyle(0xffffff, .9).fillRect(0, 0, 2, 2); else g.fillStyle(0xd8b070, .6).fillRect(0, 0, 2, 1);
      g.generateTexture(key, W === C.WX_RAIN ? 1 : 2, W === C.WX_RAIN ? 7 : 2); g.destroy(); }
    const n = 120; this.wxN = n; this.wxP = []; this.wxX = new Float32Array(n); this.wxY = new Float32Array(n); this.wxS = new Float32Array(n);   // 120 = pool size (badhao = ghana mausam, zyada draw calls nahi -- batch)
    let s = 99991; const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < n; i++) { this.wxX[i] = rnd(); this.wxY[i] = rnd(); this.wxS[i] = 0.6 + rnd() * 0.8; this.wxP.push(this.add.image(0, 0, key).setScrollFactor(0).setDepth(3e6).setRotation(W === C.WX_RAIN ? 0.25 : 0)); }
    if (W === C.WX_HEAT) this.add.rectangle(0, 0, 4000, 4000, 0xff9a40, 0.06).setOrigin(0, 0).setScrollFactor(0).setDepth(2.9e6);
  }
  _weather(dt) {
    if (!this.wxN) return; const C = BattleSim.C, W = this.sim.weather, cam = this.cameras.main, sw = cam.width, sh = cam.height, on = this.lowQ ? 40 : this.wxN;
    const vy = W === C.WX_RAIN ? 1.4 : (W === C.WX_SNOW ? 0.12 : 0.02), vx = W === C.WX_RAIN ? -0.35 : (W === C.WX_SNOW ? 0.03 : 0.06);
    for (let i = 0; i < this.wxN; i++) { const p = this.wxP[i]; if (i >= on) { if (p.visible) p.setVisible(false); continue; } if (!p.visible) p.setVisible(true);
      let y = this.wxY[i] + vy * this.wxS[i] * dt, x = this.wxX[i] + (vx + (W === C.WX_SNOW ? Math.sin(this.frameN * 0.03 + i) * 0.02 : 0)) * dt; if (y > 1) y -= 1; if (x < 0) x += 1; else if (x > 1) x -= 1;
      this.wxX[i] = x; this.wxY[i] = y; p.setPosition(x * sw, y * sh); }
  }

  _buildInput() {
    const kb = this.input.keyboard;
    this.keys = kb.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,SHIFT');
    kb.on('keydown-ONE', () => this._order(0)); kb.on('keydown-TWO', () => this._order(1)); kb.on('keydown-THREE', () => this._order(2));
    const G = BattleSim.C;
    kb.on('keydown-Q', () => this._selectGroup(G.GRP_INF)); kb.on('keydown-E', () => this._selectGroup(G.GRP_RNG));
    kb.on('keydown-R', () => this._selectGroup(G.GRP_CAV)); kb.on('keydown-T', () => this._selectGroup(G.GRP_ALL));
    kb.on('keydown-F', () => this._setForm((this.sim.formation[0] + 1) % G.N_FORM));
    kb.on('keydown-F3', () => { this.showPerf = !this.showPerf; GKUI.showPerf(this.showPerf); });
    kb.on('keydown-M', () => GKUI.toggleSound());                                       // M = mute/unmute
    kb.on('keydown-V', e => { if (!(e && e.repeat)) this.setTactical(!this.tac); });           // V = tactical view (fight par camera) / commander follow
    // FIX (Esc bug): key auto-repeat (Esc dabaye rakho) pause ko on/off/on karta tha + result screen ke baad bhi toggle hota tha => repeat ignore, sim.over par no-op
    kb.on('keydown-P', e => { if (!(e && e.repeat)) this.setPaused(!this.paused); });
    kb.on('keydown-ESC', e => { if ((e && e.repeat) || this.sim.over) return; if (window.GKBanner && GKBanner.close()) return; this.setPaused(!this.paused); });
    kb.on('keydown-PLUS', () => this._zoomBy(.25)); kb.on('keydown-MINUS', () => this._zoomBy(-.25));
    kb.on('keydown-NUMPAD_ADD', () => this._zoomBy(.25)); kb.on('keydown-NUMPAD_SUBTRACT', () => this._zoomBy(-.25));
    this.input.on('wheel', (p, o, dx, dy) => this._zoomBy(dy < 0 ? .25 : -.25));
    GKMobile.attachPinch(this, () => this.zoom, z => this._setZoom(z));
  }
  _setZoom(z) { this.zoom = Math.max(1, Math.min(3, z)); if (!this.tac) this.cameras.main.setZoom(this.zoom); }   // tactical mein zoom camera khud chalata hai
  _zoomBy(d) { this._setZoom(this.zoom + d); }
  _order(o) { this.sim.setOrder(0, o); GKUI.refreshControls(this); if (window.GKAudio) GKAudio.play(o === 2 ? 'horn' : 'click', o === 2 ? 0.6 : 0.7); }
  _selectGroup(mask) { this.sim.selectGroups(0, mask); GKUI.refreshControls(this); if (window.GKAudio) GKAudio.play('click', 0.5); }
  _setForm(f) { this.sim.setFormation(0, f); GKUI.refreshControls(this); GKUI.toast('Formation: ' + GKUI.FORM_NAMES[f] + (f === 2 && (this.sim.abil[0] & BattleSim.C.AB_TESTUDO) ? ' (Testudo: +40% frontal arrow defence, -30% speed)' : '')); }
  setPaused(p) { this.paused = p; GKUI.setPaused(p); }

  /* ---------- main loop ---------- */
  update(time, delta) {
    const sim = this.sim, dtS = Math.min(delta, 100) / 1000, SD = BattleSim.C.SIM_DT;
    const k = this.keys; let sx = (k.D.isDown || k.RIGHT.isDown ? 1 : 0) - (k.A.isDown || k.LEFT.isDown ? 1 : 0), sy = (k.S.isDown || k.DOWN.isDown ? 1 : 0) - (k.W.isDown || k.UP.isDown ? 1 : 0);
    const j = GKUI.joy; if (j.active) { sx = j.x; sy = j.y; }
    sim.setInput(0, sx + sy, sy - sx, k.SHIFT.isDown || j.run);
    if (!this.paused && !sim.over) {
      this.acc += dtS; let n = 0; const t0 = performance.now();
      while (this.acc >= SD && n < 3) { sim.step(); this.acc -= SD; n++; }
      if (n === 3) this.acc = 0;
      if (n) { const ms = performance.now() - t0; this.simMs = this.simMs * .9 + (ms / n) * .1; if (ms / n > this.simMax) this.simMax = ms / n; }
      if (this.tipQ.length && sim.time >= this.tipQ[0][0]) GKUI.toast(this.tipQ.shift()[1], 4200);   // story/tutorial tips (time-based)
    }
    const ck = sim.cmdId[0]; if (ck >= 0) { const h = sim.hp[ck]; if (this.lastCmdHp > h && this.lastCmdK === ck) GKMobile.vibrate(18); this.lastCmdHp = h; this.lastCmdK = ck; }
    this._events(); this._render(this.paused || sim.over ? 1 : this.acc / SD, dtS);
    this._weather(this.paused ? 0 : dtS);
    this._camera(dtS);
    this.fpsAcc += delta; this.fpsN++; this.frameN++;
    if (this.fpsAcc > 2000) { const fps = this.fpsN * 1000 / this.fpsAcc; this.fps = fps;
      if (this.autoQ) { if (fps < 38 && !this.lowQ) { this.lowQ = true; this.bars.clear(); } else if (fps > 56 && this.lowQ && this.frameN > 600) this.lowQ = false; }
      this.fpsAcc = 0; this.fpsN = 0; }
    if (this.frameN % 15 === 0) GKUI.update(this);
    if (sim.over && !this.resultShown) { this.resultShown = true; if (window.GKAudio) GKAudio.play(sim.winner === 0 ? 'bell' : 'horn', 0.9); GKUI.showResult(this); }
  }

  /* camera centre se doori -> volume (0.15..1). Screen ke bahar ki ladai halki sunai deti hai. */
  _vol(gx, gy) { const p = this._scr(gx, gy), cam = this.cameras.main, dx = p.x - cam.midPoint.x, dy = p.y - cam.midPoint.y, d = Math.sqrt(dx * dx + dy * dy); return Math.max(0.15, 1 - d / 900); }
  _events() {                                              // sim events -> corpses, arrows, keep fall, SOUND cues
    const sim = this.sim, cap = this.lowQ ? 48 : 128, A = window.GKAudio, C = BattleSim.C;
    for (let e = 0; e < sim.evN; e++) {
      const T = sim.evT[e];
      if (T === 1) {
        if (sim.evB[e] === C.ROLE_CMD && sim.evA[e] === 0) { GKUI.toast(sim.noRespawn[0] ? 'Commander fell!' : 'Commander fell! Respawning...'); GKMobile.vibrate([60, 40, 90]); }
        if (sim.evB[e] === C.ROLE_CMD && this.cfg.scenario && this.cfg.scenario.targetCmd === sim.evA[e]) GKUI.toast('The relic thief has fallen!');
        const c = this.corpses[this.corpseN++ % cap], p = this._scr(sim.evX[e], sim.evY[e]);
        c.setTexture('corpse' + sim.evA[e]).setPosition(p.x, p.y - 2).setVisible(true);
        if (A) A.play('death', this._vol(sim.evX[e], sim.evY[e]) * 0.6);
      } else if (T === 2) {
        const t = sim.evA[e]; if (t === 0) GKMobile.vibrate(200); this.keeps[t].setTint(0x444444); this.cameras.main.shake(250, 0.004);
        GKUI.toast(`${window.ROSTER[this.cfg.civs[t]].name} castle has fallen!`); if (A) A.play('keep', 1);
      } else if (T === 3 && A) {
        const k = sim.evA[e], v = this._vol(sim.evX[e], sim.evY[e]);
        if (k === 1) A.play('hooves', v); else if (k === 2) { A.play('trample', v); if (v > 0.7) this.cameras.main.shake(120, 0.002); } else if (k === 3) A.play('fire', v * 0.8);
        else if (k === 4) { A.play('bell', 1); this.cameras.main.flash(400, 255, 230, 160); GKUI.toast('The Relic of Dawn rings! Enemy horses panic and flee!', 4000); }
        else if (k === 6 && !(this.cfg.scenario && this.cfg.scenario.capture && this.cfg.scenario.capture.bell)) A.play('horn', 1);
        else if (k === 7) { A.play('horn', 1); GKUI.toast('Ambush! Enemies on your flank!', 3500); this.cameras.main.shake(200, 0.003); }
      }
    }
    sim.evN = 0;
    if (sim.clashN && A) { A.play('clash', Math.min(1, 0.25 + sim.clashN / 8)); } sim.clashN = 0;   // melee intensity (is tick ke hits)
    let fireN = 0;
    for (let s = 0; s < sim.shN; s++) {
      let a = -1; for (let q = 0; q < 96; q++) if (this.arrowL[q] <= 0) { a = q; break; }
      if (a < 0) break;
      const p0 = this._scr(sim.shX0[s], sim.shY0[s]), p1 = this._scr(sim.shX1[s], sim.shY1[s]);
      this.arrowC[a * 4] = p0.x; this.arrowC[a * 4 + 1] = p0.y - 16; this.arrowC[a * 4 + 2] = p1.x; this.arrowC[a * 4 + 3] = p1.y - 10;
      this.arrowT[a] = 0; this.arrowL[a] = sim.shK[s] === 1 ? .3 : .22;
      const ar = this.arrows[a]; if (sim.shK[s] === 2) { ar.setTint(0xff7a20); fireN++; } else ar.clearTint();   // fire arrow = narangi
      ar.setVisible(true);
    }
    if (sim.shN && A) A.play(sim.shN > 3 ? 'volley' : 'arrow', Math.min(1, 0.3 + sim.shN / 10));
    sim.shN = 0;
  }

  _render(alpha, dt) {
    const sim = this.sim, cam = this.cameras.main, wv = cam.worldView, ox = this.ox, oy = this.oy, C = BattleSim.C, hi = sim.hi;
    const x0 = wv.x - 40, x1 = wv.right + 40, y0 = wv.y - 60, y1 = wv.bottom + 60;
    const sp = this.sprites, civs = this.cfg.civs, man = window.ASSET_MANIFEST; let vis = 0;
    const bars = this.bars, doBars = !this.lowQ && (this.frameN % 3 === 0); if (doBars) bars.clear();
    const selMask = sim.selMask[0], rings = this.rings; let rn = 0;
    const rowS = this.rowS, rowD = this.rowD, rowC = this.rowC;
    for (let i = 0; i < sim.hi + 1 && i < C.MAXU; i++) {
      const s = sp[i];
      if (i >= hi || !sim.alive[i]) { if (this.vis[i]) { s.setVisible(false); this.vis[i] = 0; } continue; }
      const gx = sim.px[i] + (sim.x[i] - sim.px[i]) * alpha, gy = sim.py[i] + (sim.y[i] - sim.py[i]) * alpha;
      const px = ox + (gx - gy) * 32, py = oy + (gx + gy) * 16;
      if (px < x0 || px > x1 || py < y0 || py > y1) { if (this.vis[i]) { s.setVisible(false); this.vis[i] = 0; } continue; }
      const t = sim.team[i], r = sim.role[i], key = t * 5 + r;
      if (this.slotKey[i] !== key) {                       // slot ka team/role badla -> texture+origin ek baar
        const cv = man.civs[civs[t]];
        if (r === C.ROLE_CMD) s.setTexture('c_' + civs[t]).setOrigin(cv.cmd.anchorX / cv.cmd.frameW, cv.cmd.anchorY / cv.cmd.frameH);
        else if (r === C.ROLE_SPC && cv.special) s.setTexture('s_' + civs[t]).setOrigin(cv.special.anchorX / cv.special.frameW, cv.special.anchorY / cv.special.frameH);
        else s.setTexture('u_' + civs[t]).setOrigin(cv.units.anchorX / cv.units.frameW, cv.units.anchorY / cv.units.frameH);
        this.slotKey[i] = key; this.lastFrame[i] = -1; this.lastTint[i] = 255;
      }
      // frame = (startRow + dirRow) * cols + col.  16D: row = d16<=8 ? d16 : 16-d16 + flipX (W side mirror)
      const st = sim.state[i], nd = rowD[key], cols = rowC[key]; let row, flip = 0;
      if (nd === 16) { const d = sim.dir16[i]; if (d > 8) { row = 16 - d; flip = 1; } else row = d; } else row = sim.dir[i];
      let col;
      if (r === C.ROLE_CMD) col = (st === C.ST_ATK && sim.atkAnim[i] > 0) ? 8 + Math.min(2, ((.3 - sim.atkAnim[i]) / .1) | 0) : (st === C.ST_MOVE ? ((sim.animT[i] * 8) | 0) % 8 : 0);
      else col = (st === C.ST_ATK && sim.atkAnim[i] > 0) ? 4 + Math.min(2, ((.3 - sim.atkAnim[i]) / .1) | 0) : (st === C.ST_MOVE ? ((sim.animT[i] * 4) | 0) % 4 : 0);
      const f = (rowS[key] + row) * cols + col;
      if (this.lastFrame[i] !== f) { s.setFrame(f); this.lastFrame[i] = f; }
      if (this.lastFlip[i] !== flip) { s.setFlipX(flip === 1); this.lastFlip[i] = flip; }
      const tk = sim.burn[i] > 0 ? 2 : (sim.rf[i] ? 1 : (sim.hollow[t] ? 3 : 0));                // tint: 2 jal raha, 1 bhaag raha (rout), 3 Hollow King
      if (this.lastTint[i] !== tk) { if (tk === 0) s.clearTint(); else s.setTint(tk === 2 ? 0xffa060 : (tk === 1 ? 0x9aa6c8 : 0x7a6a9a)); this.lastTint[i] = tk; }
      s.setPosition(px, py).setDepth(py);
      if (!this.vis[i]) { s.setVisible(true); this.vis[i] = 1; }
      vis++;
      if (t === 0 && r !== C.ROLE_CMD && (selMask & (1 << (r === C.ROLE_SPC ? 2 : r))) && rn < 128) {
        if (rn >= this.ringShown) rings[rn].setVisible(true);
        rings[rn++].setPosition(px, py).setDepth(py - 0.5);
      }
      if (doBars && (sim.hp[i] < sim.mhp[i] || r === C.ROLE_CMD)) {
        const w = r === C.ROLE_CMD || r === C.ROLE_SPC ? 20 : 12, h = r === C.ROLE_CMD ? 54 : (r === C.ROLE_SPC ? 48 : (r === C.ROLE_CAV ? 38 : 32)), fr = sim.hp[i] / sim.mhp[i];
        bars.fillStyle(0x000000, .7).fillRect(px - w / 2 - 1, py - h - 1, w + 2, 4);
        bars.fillStyle(this.barTeamCol[t], 1).fillRect(px - w / 2, py - h, w * fr, 2);
      }
    }
    this.visCount = vis;
    for (let q = rn; q < this.ringShown; q++) rings[q].setVisible(false);
    this.ringShown = rn;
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

  /* Camera: OFF = commander follow (purana). TACTICAL (Phase 8, key V / HUD button / ?cam=fight): fight ke centroid par + zoom jisme dono armies aayein.
   * Fight target 4 Hz par (_tacPlan, O(n), koi allocation nahi -- sirf scalar fields); har frame sirf lerp. */
  _camera(dt) {
    const sim = this.sim, cam = this.cameras.main; let px, py, z;
    if (this.camFight && sim.time >= 10) { this.camFight = false; this.setTactical(true); }   // ek hi baar (FIX: V se off karne par dobara on ho jaata tha)          // ?cam=fight: ~10 s baad fight par ruk jao (testing/screenshots)
    if (this.tac) {
      this.tacAcc += dt; if (this.tacAcc >= 0.25 || this.tacZ <= 0) { this.tacAcc = 0; this._tacPlan(); }   // 4 Hz recompute (0.25 badlo = kitni baar target update)
      px = this.tacX; py = this.tacY; z = this.tacZ;
    } else {
      let gx, gy; const k = sim.cmdId[0];
      if (k >= 0) { gx = sim.x[k]; gy = sim.y[k]; } else { gx = sim.keepX[0]; gy = sim.keepY[0]; }
      px = this.ox + (gx - gy) * 32; py = this.oy + (gx + gy) * 16 - 20; z = this.zoom;
    }
    const f = 1 - Math.pow(0.001, dt);                                                 // lerp (0.001 chhota = tez camera)
    if (Math.abs(cam.zoom - z) > 0.002) cam.setZoom(cam.zoom + (z - cam.zoom) * f * 0.6); else if (cam.zoom !== z) cam.setZoom(z);
    const tx = px - cam.width / 2, ty = py - cam.height / 2;
    cam.scrollX += (tx - cam.scrollX) * f; cam.scrollY += (ty - cam.scrollY) * f;
  }
  /* fight target: player army (team 0) ka centroid + sabse paas wali dushman army ka centroid; zoom = dono ka spread (2 sigma) fit.
   * Stragglers (door ke akele units) sigma se kam asar karte hain (bbox jaisa poora map nahi). */
  _tacPlan() {
    const sim = this.sim, cam = this.cameras.main, hi = sim.hi, al = sim.alive, T = sim.team, X = sim.x, Y = sim.y;
    let n0 = 0, x0 = 0, y0 = 0; for (let i = 0; i < hi; i++) if (al[i] && T[i] === 0) { n0++; x0 += X[i]; y0 += Y[i]; }
    if (n0) { x0 /= n0; y0 /= n0; } else { x0 = sim.keepX[0]; y0 = sim.keepY[0]; }
    let be = -1, bd = 1e9; for (let t = 1; t < 4; t++) if (sim.cenN[t] > 0 && sim.isEnemy(0, t)) { const dx = sim.cenX[t] - x0, dy = sim.cenY[t] - y0, d = dx * dx + dy * dy; if (d < bd) { bd = d; be = t; } }
    let x1 = x0, y1 = y0; if (be >= 0) { x1 = sim.cenX[be]; y1 = sim.cenY[be]; }
    const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5, sx0 = this.ox + (cx - cy) * 32, sy0 = this.oy + (cx + cy) * 16;
    let vx = 0, vy = 0, n = 0;                                                         // screen-space variance (dono armies)
    for (let i = 0; i < hi; i++) if (al[i] && (T[i] === 0 || T[i] === be)) { const dx = (X[i] - Y[i]) * 32 + this.ox - sx0, dy = (X[i] + Y[i]) * 16 + this.oy - sy0; vx += dx * dx; vy += dy * dy; n++; }
    const hw = n ? 2 * Math.sqrt(vx / n) + 96 : 200, hh = n ? 2 * Math.sqrt(vy / n) + 80 : 140;   // +96/+80 px = margin (sprite height/HUD)
    let z = Math.min(cam.width / (2 * hw), cam.height / (2 * hh));
    z = Math.max(this.tacMin, Math.min(this.zoom, Math.round(z * 4) / 4));            // 0.25 steps (pixel art chamak kam), clamp [tacMin, normal zoom]
    this.tacX = sx0; this.tacY = sy0 - 16; this.tacZ = z;
  }
  setTactical(on) { this.tac = !!on; this.tacZ = 0; this.tacAcc = 0; if (!on) this.cameras.main.setZoom(this.cameras.main.zoom); GKUI.refreshTactical && GKUI.refreshTactical(this.tac); }
  /* HUD objective line (story chapters) -- GKUI.update 4 Hz par padhta hai */
  objText() {
    const sim = this.sim, sc = this.cfg.scenario; if (!sc) return ''; let s = sc.goal || '';
    if (sc.capture && !sim.zoneDone) s += ` | ${sc.capture.bell ? 'Relic' : 'Junction'} ${sim.zoneT | 0}/${sc.capture.need}s${sim.zoneOwner === 0 ? ' (holding)' : (sim.zoneOwner === 1 ? ' (contested!)' : '')}`;
    if (sc.timeLimit) { const l = Math.max(0, sc.timeLimit - sim.time) | 0; s += ` | ${(l / 60) | 0}:${String(l % 60).padStart(2, '0')} left`; }
    return s;
  }

  _cleanup() {                                             // RAM wapas: civ textures + generated textures hatao
    const civs = this.cfg.civs;
    civs.forEach(c => { ['u_' + c, 'c_' + c, 's_' + c].forEach(k => { if (this.textures.exists(k)) this.textures.remove(k); }); });
    ['clan_flag'].forEach(k => { if (this.textures.exists(k)) this.textures.remove(k); });
    if (window.GKAudio) GKAudio.setAmbient('none');
    GKUI.unbindBattle();
    this.sim = null; this.sprites = null;
  }
}
// end of BattleScene.js -- zoom: GK.ZOOM / mobile 1.5; pools sizes (96 arrows, 128 corpses, 128 rings, 120 weather) upar _buildPools/_buildWeather mein.
// Update Phase 7: 16D mirror rows (rowS/rowD/rowC tables), special sheets (s_<civ>), palisade/trees/river from sim.blk, weather tint+particles,
//   GKAudio cues, clan banner recolor + flag, rout/burn/hollow tint (change-only), story objective text + timed tips. FIX: Esc/P auto-repeat toggle bug.
// Update Phase 8: tactical camera (V / HUD button / ?cam=fight): fight centroid + fit zoom, 4 Hz plan, per-frame sirf lerp (zero alloc).
