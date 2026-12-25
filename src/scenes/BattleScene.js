/* BattleScene.js -- 4-castle battle: RENDERING + INPUT (logic BattleSim mein hai).
 * KYA KARTA HAI: BattleSim ko fixed 20 Hz par chalata hai, har frame units ko interpolate karke sprites par dikhata hai,
 * keeps/towers/trees/ground lagata hai, camera commander ko follow karta hai, keyboard/touch input sim ko deta hai.
 * KAISE KAAM KARTA HAI (performance):
 *   - Ground = EK baar RenderTexture mein bake (1936 tile images har frame draw nahi hote).
 *   - Sprite POOL: MAXU slots ek baar bante hain; mare/offscreen units hidden (setVisible) -- runtime mein create/destroy nahi.
 *   - Frame sirf badalne par setFrame; camera-culling manual (screen ke bahar wale units skip).
 *   - Arrows/corpses = fixed pools; HP bars = ek Graphics, sirf damaged+visible units ke liye, har 3rd frame.
 *   - Sirf chune hue 4 civs ke textures load hote hain aur scene band hone par remove ho jaate hain (RAM). */
const ENG_FRAMES = ['siege_ram', 'siege_tower', 'siege_trebuchet', 'siege_ballista'];            // sim ENG_* index -> forts_siege_2x5 frame
class BattleScene extends Phaser.Scene {
  constructor() { super('BattleScene'); }

  init(cfg) { this.cfg = cfg; }

  preload() {
    const man = window.ASSET_MANIFEST, civs = this.cfg.civs;                       // civs = 4 chune hue civ ids
    const t = this.add.text(20, 20, 'Loading battle...', { color: '#fff', fontSize: '18px' });
    this.load.on('complete', () => t.destroy());
    const img = k => { if (!this.textures.exists(k)) this.load.image(k, man.images[k].path); };
    ['grass_0', 'grass_1', 'grass_2', 'grass_3', 'grass_flower_0', 'grass_flower_1', 'grass_flower_2', 'dirt_0', 'dirt_1', 'dirt_2', 'cobble_0', 'cobble_1', 'tree_0', 'tree_1', 'bush'].forEach(img);
    if (GKArt16.on) GKAtlas.load(this, GKArt16.sheets.concat(GKArt16.stripSheets(this.cfg.civs)));                          // 16-bit soldiers + registered multi-angle strips (art16=0 = off)
    if (this.cfg.civs.indexOf('spanish') >= 0) GKAtlas.load(this, ['anim_infantry_4x6']);          // HERO: Pelayo (Spanish commander) ke naye 16-bit frames (walk/attack/hit/defeat)
    const th = /theme=(\w+)/.exec(location.hash); this.theme = th ? th[1] : (this.cfg.theme || 'grass');                  // grass | snow | scorched (biome tiles)
    const wm = /weather=(\d)/.exec(location.hash); this.initWeather = wm ? (+wm[1] & 3) : (this.cfg.weather !== undefined ? this.cfg.weather : (this.theme === 'snow' ? 2 : (this.theme === 'scorched' ? 3 : 0)));
    if (this.cfg.arena) { img('tree_2'); img('tree_3'); GKAtlas.load(this, ['forts_siege_2x5', 'fort_walls_4way_2x4', 'biomes_ui_2row', 'terrain_roads_paving_3x5'].concat(this.theme === 'snow' ? ['trees_foliage_2x5'] : [])); }   // Grand Arena: walls/siege engines, water/cliff tiles, bridge tile
    if (this.cfg.relic && !this.textures.exists('atlas_units')) this.load.atlas('atlas_units', 'assets/atlases/units_roster.png', 'assets/atlases/units_roster.json');   // Relic cart frame (units_roster atlas, ~0.3 MB GPU)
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
     
 relic: !!cfg.relic, arena: !!cfg.arena, weather: this.initWeather || 0, mud: true, tacticalAI: true,                 // Relic + arena + Ordara tactical hooks
      teams: cfg.civs.map((c, i) => ({ civ: c, human: i === 0 })) });
    this.acc = 0; this.paused = false; this.speed = 1; this.panMode = false; this.panPtr = null; this.lowQ = cfg.quality === 'low'; this.autoQ = cfg.quality === 'auto';
    this.frameN = 0; this.fpsAcc = 0; this.fpsN = 0; this.simMs = 0; this.simMax = 0; this.showPerf = false; this.resultShown = false; this.visCount = 0;
    this.cameras.main.setBackgroundColor('#0e1a10');
    if (this.sim.arena) this._bakeGroundArena(); else this._bakeGround();
    this._buildProps(); this._buildPools(); this._buildRelic(); this._buildInput();
    const w = N * 64 + 128, h = this.oy + N * 32 + 64, cam = this.cameras.main;                  // camera bounds = poora arena (N=72 par 4736 x ~2500)
    cam.setBounds(0, 0, w, h);
    this.zoom = Math.min(window.innerWidth, window.innerHeight) < 600 ? 1.5 : GK.ZOOM; cam.setZoom(this.zoom).setRoundPixels(true);
    const k = this.sim.cmdId[0]; const p = this._scr(this.sim.x[k], this.sim.y[k]); cam.centerOn(p.x, p.y);
    const dv = /ff=(\d+)/.exec(location.hash); if (dv) { for (let k = 0, n = Math.min(+dv[1], 300) * 20; k < n && !this.sim.over; k++) this.sim.step(); this.sim.evN = 0; this.sim.shN = 0; }   // DEV: #battle,ff=40 = 40 s aage se shuru (screenshot/test)
    if (/destroy/.test(location.hash) && this.sim.relOn) this.sim.debugDestroyRelic();                 // DEV: #battle,ff=20,focus=relic,destroy = wreck state dekho
    const zm = /zoom=([\d.]+)/.exec(location.hash); if (zm) { this.zoom = +zm[1]; cam.setZoom(this.zoom); }                    // DEV: zoom=0.5
    const bm = /breach=(\d)/.exec(location.hash); if (bm && this.sim.arena) { this.sim.debugBreach(+bm[1], 4); if (/focus=breach/.test(location.hash)) { const s2 = this.sim, tt = +bm[1]; for (let q = 0; q < s2.wn[tt]; q++) { const c = s2.wlist[tt][q]; if (s2.wallHp[c] <= 0) { this.focusG = [(c % this.N) + .5, ((c / this.N) | 0) + .5]; const w2 = this._scr(this.focusG[0], this.focusG[1]); cam.centerOn(w2.x, w2.y); break; } } } }                            // DEV: #battle,breach=0 = team 0 ki diwar mein 4 cells toot (breached piece dekhne ke liye)
    const fg = /focusg=([\d.]+),([\d.]+)/.exec(location.hash); if (fg) { this.focusG = [+fg[1], +fg[2]]; const q2 = this._scr(this.focusG[0], this.focusG[1]); cam.centerOn(q2.x, q2.y); }   // DEV: camera ground (x,y) par
    const km = /focus=keep(\d)/.exec(location.hash); if (km) { const q = this._scr(this.sim.keepX[+km[1]], this.sim.keepY[+km[1]]); cam.centerOn(q.x, q.y); this.focusKeep = +km[1]; }   // DEV: camera keep N par
    this.focusEng = /focus=eng/.test(location.hash); if (this.focusEng) { for (let q = 0; q < this.sim.hi; q++) if (this.sim.alive[q] && this.sim.role[q] === BattleSim.C.ROLE_SIEGE) { const w0 = this._scr(this.sim.x[q], this.sim.y[q]); cam.centerOn(w0.x, w0.y); break; } }
    this.focusRelic = /focus=relic/.test(location.hash); if (this.focusRelic && this.sim.relOn) { const q = this._scr(this.sim.relX, this.sim.relY); cam.centerOn(q.x, q.y); }                                               // DEV: camera cart par
    this.events.once('shutdown', () => this._cleanup());
    GKUI.bindBattle(this); this._intro();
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
    if (sim.arena) { this._buildArenaProps(); return; }                                  // arena: trees/walls sim se (blocking), random decor nahi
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


  /* ---------- GRAND ARENA ground (chunked RenderTextures: ek RT 4096 px se bada nahi hota; sirf diamond ko chhoone wale chunks) ---------- */
  _bakeGroundArena() {
    const N = this.N, sim = this.sim, C = BattleSim.C, W = N * 64 + 128, H = this.oy + N * 32 + 64, CW = 1280, CH = 800, ox = this.ox, oy = this.oy;
    const cols = Math.ceil(W / CW), rows = Math.ceil(H / CH), rts = new Array(cols * rows).fill(null);
    const need = (x0, y0, x1, y1) => { const out = []; for (let r = Math.max(0, (y0 / CH) | 0); r <= Math.min(rows - 1, (y1 / CH) | 0); r++) for (let c = Math.max(0, (x0 / CW) | 0); c <= Math.min(cols - 1, (x1 / CW) | 0); c++) out.push(r * cols + c); return out; };
    const kx = [], ky = [], c0 = N / 2; for (let t = 0; t < 4; t++) { kx.push(sim.keepX[t]); ky.push(sim.keepY[t]); }
    const hash = (a, b) => { let x = Math.imul(a * 374761393 + b * 668265263, 1274126177); x = (x ^ (x >>> 13)) >>> 0; return (x % 1000) / 1000; };
    const draws = [];                                                              // [key, frame|null, x, y, w] (world px, top-left) -- painter order (i+j badhta)
    for (let d = 0; d <= 2 * N - 2; d++) for (let i = Math.max(0, d - N + 1); i <= Math.min(d, N - 1); i++) {
      const j = d - i, cx = ox + (i - j) * 32, cy = oy + (i + j + 1) * 16, k = sim.ter[j * N + i], gx = i + .5, gy = j + .5, h = hash(i, j);
      let key, fr = null, ax = cx - 32, ay = cy - 16, w = 64;
      const SNOW = this.theme === 'snow', SCOR = this.theme === 'scorched', edge = i === 0 || j === 0 || i === N - 1 || j === N - 1;
      if (edge) { key = 'biomes_ui_2row'; fr = 'biome_mountain'; }                                         // map ke kinare: pahaad ka frame
      else if (k === C.T_WATER) { key = 'biomes_ui_2row'; fr = SNOW ? 'biome_ice' : 'biome_water'; }
      else if (k === C.T_BRIDGE) { key = 'terrain_roads_paving_3x5'; fr = Math.abs(i + .5 - c0) > Math.abs(j + .5 - c0) ? 'road_straight_a' : 'road_straight_b'; }   // pul = directional road tile
      else if (k === C.T_PLATEAU) {                                                    // plateau: rim par patthar (cliff tile), andar halka ghaas
        const rim = (i > 0 && sim.ter[j * N + i - 1] !== C.T_PLATEAU) || (i < N - 1 && sim.ter[j * N + i + 1] !== C.T_PLATEAU) || (j > 0 && sim.ter[(j - 1) * N + i] !== C.T_PLATEAU) || (j < N - 1 && sim.ter[(j + 1) * N + i] !== C.T_PLATEAU);
        if (rim) { key = 'biomes_ui_2row'; fr = 'biome_cliff'; } else if (SNOW || SCOR) { key = 'biomes_ui_2row'; fr = SNOW ? 'biome_snow' : 'biome_scorched'; } else key = h < .5 ? 'grass_1' : 'grass_2';
      }
      else if (k === C.T_RUBBLE) { key = 'dirt_' + (h * 3 | 0); }
      else {
        let road = false;
        for (let t = 0; t < 4 && !road; t++) { const sx = kx[t], sy = ky[t], dx = c0 - sx, dy = c0 - sy, l2 = dx * dx + dy * dy; let u = ((gx - sx) * dx + (gy - sy) * dy) / l2; u = Math.max(0, Math.min(1, u)); const ex = sx + dx * u - gx, ey = sy + dy * u - gy; if (ex * ex + ey * ey < 1.4) road = true; }
        if (!road && (SNOW || SCOR)) { key = 'biomes_ui_2row'; fr = SNOW ? 'biome_snow' : 'biome_scorched'; }
        else key = road ? 'dirt_' + (h * 3 | 0) : (h < .08 ? 'grass_flower_' + (h * 37 | 0) % 3 : 'grass_' + (h * 4 | 0) % 4);
      }
      if (fr) { const F = GKAtlas.frame(key, fr); w = F.w; ax = cx - F.w / 2; ay = cy - F.w / 4; }                // atlas tile: top-diamond centre = tile centre
      draws.push([key, fr, ax, ay, w]);
    }
    const per = rts.map(() => []);                                                // chunk -> uski draws (painter order barkarar)
    for (const q of draws) for (const ci of need(q[2], q[3], q[2] + q[4], q[3] + 56)) per[ci].push(q);
    for (let ci = 0; ci < per.length; ci++) {                                     // EK RT ek waqt (concurrent beginDraw ground ko gayab kar deta tha)
      if (!per[ci].length) continue; const cx0 = (ci % cols) * CW, cy0 = ((ci / cols) | 0) * CH;
      const rt = this.add.renderTexture(cx0, cy0, Math.min(CW, W - cx0), Math.min(CH, H - cy0)).setOrigin(0, 0).setDepth(-10); rts[ci] = rt;
      rt.beginDraw(); for (const q of per[ci]) { if (q[1]) rt.batchDrawFrame(q[0], q[1], q[2] - cx0, q[3] - cy0); else rt.batchDraw(q[0], q[2] - cx0, q[3] - cy0); } rt.endDraw();
    }
    this.rts = rts.filter(Boolean); this.rt = this.rts[0];
  }
  /* ---------- 4-SIDED CASTLE WALLS (NEW) ----------
   * Sheet: assets/raw/fort_walls_4way_2x4.png -> `python tools/build-atlases.py` -> atlas 'fort_walls_4way_2x4' (8 piece). Atlas na ho to purane forts_siege wall frames par fallback (game chalta rehta hai).
   * Ring = keep ke chaaro taraf square (RING_HALF=7). Camera (iso) se: DAKSHIN (yy=+7) aur PURAB (xx=+7) edges ka BAHARI muh dikhta hai = 'front', UTTAR (yy=-7) aur PASCHIM (xx=-7) ka ANDARUNI muh
   * (walkway/railing/stairs) = 'back'. gx-axis edge = NW-SE wall, gy-axis edge = SW-NE wall. Corners: (+,+) camera ki taraf = outer 90deg, (-,-) peeche = inner corner, baaki do tip = straight piece (butt-joint).
   * GATE: corner-gap (sim ka GATE_R) ke dono ends par gatehouse (gx-axis par seedha, gy-axis par flipX) = twin gate towers; gap khula rehta hai (units/flow field).
   * SYNC: har sim wall cell = ek sprite (wallSpr[cell]); breach event (cell) -> wahi sprite hat ke breached piece (axis ke hisaab se flip). Sim blk/wallHp/ter ko hi sach maana jaata hai. */
  _buildArenaProps() {
    const sim = this.sim, N = this.N, C = BattleSim.C, R = C.RING_HALF, man = window.ASSET_MANIFEST.images;
    const NEW = this.textures.exists('fort_walls_4way_2x4'); this.wallNew = NEW; this.wallSheet = NEW ? 'fort_walls_4way_2x4' : 'forts_siege_2x5';
    // piece table: gyF/gyB = SW-NE wall front/back, gxF/gxB = NW-SE wall front/back
    this.WF = NEW ? { gyF: 'wall_swne_front', gxF: 'wall_nwse_front', gyB: 'wall_swne_back', gxB: 'wall_nwse_back', outer: 'corner_outer', inner: 'corner_inner', gate: 'gatehouse', breach: 'wall_breached', breachFlip: true }
                  : { gyF: 'wall_straight_b', gxF: 'wall_straight_a', gyB: 'wall_straight_b', gxB: 'wall_straight_a', outer: 'wall_corner', inner: 'wall_corner', gate: null, breach: 'wall_breach', breachFlip: false };
    // SEAM TUNING (real art ke baad yahin badlo): dy = anchor neeche (px), scale = sprite scale, ox = anchor ko screen x mein khiskana (px)
    const T = this.WT = { dy: 6, scale: 1, ox: 0, breachDepth: 24, breachScale: 1.15 };
    const put = (sheet, fr, gx, gy, dy, flip, ox) => { const p = this._scr(gx, gy), im = GKAtlas.image(this, sheet, fr, p.x + (ox || 0), p.y, dy || 0).setDepth(p.y + p.x * 1e-4); if (flip) im.setFlipX(true); return im; };
    const tree = (key, gx, gy) => { const m = man[key], p = this._scr(gx, gy); this.add.image(p.x, p.y, key).setOrigin(m.ox / m.w, m.oy / m.h).setDepth(p.y); };
    this.wallSpr = new Map(); this.wallMeta = new Map(); this.rubble = [];
    const F = this.WF, S = this.wallSheet;
    for (let t = 0; t < 4; t++) {
      const kx = Math.floor(sim.keepX[t]), ky = Math.floor(sim.keepY[t]), L = sim.wlist[t], n = sim.wn[t];
      const isWall = (xx, yy) => { const x = kx + xx, y = ky + yy; return x >= 0 && y >= 0 && x < N && y < N && sim.ter[y * N + x] === C.T_WALL; };
      const gapAt = (xx, yy) => Math.abs(xx) <= R && Math.abs(yy) <= R && !isWall(xx, yy);           // ring ke andar par diwar nahi = gate gap (ya toot chuki)
      for (let q = 0; q < n; q++) {
        const c = L[q], x = c % N, y = (c / N) | 0, xx = x - kx, yy = y - ky, atY = Math.abs(yy) === R, atX = Math.abs(xx) === R;
        let fr, axisGy, flip = false, kind = 'wall';
        if (atX && atY) {                                                                            // ring corner
          kind = 'corner';
          if (xx > 0 && yy > 0) { fr = F.outer; axisGy = false; }                                    // camera ki taraf wala tip
          else if (xx < 0 && yy < 0) { fr = F.inner; axisGy = false; }                               // peeche wala tip (andar se dikhta)
          else if (xx > 0) { fr = F.gyF; axisGy = true; }                                            // purab tip: east edge ka front
          else { fr = F.gxF; axisGy = false; }                                                       // paschim tip: south edge ka front
        } else if (atY) { axisGy = false; fr = yy > 0 ? F.gxF : F.gxB; if (F.gate && (gapAt(xx - 1, yy) || gapAt(xx + 1, yy))) { fr = F.gate; kind = 'gate'; } }
        else { axisGy = true; fr = xx > 0 ? F.gyF : F.gyB; if (F.gate && (gapAt(xx, yy - 1) || gapAt(xx, yy + 1))) { fr = F.gate; kind = 'gate'; } }
        if (kind === 'gate') flip = axisGy;                                                          // gatehouse art gx-axis ke liye bana hai; gy-axis par mirror
        this.wallSpr.set(c, put(S, fr, x + .5, y + .5, T.dy, flip, T.ox).setScale(T.scale));
        this.wallMeta.set(c, { axisGy, kind });
      }
    }
    for (let k = 0; k < sim.nTree; k++) {
      const r = (sim.treeX[k] * 7 + sim.treeY[k] * 13) % 5;
      if (this.theme === 'snow' && this.textures.exists('trees_foliage_2x5')) { const p = this._scr(sim.treeX[k] + .5, sim.treeY[k] + .5); GKAtlas.image(this, 'trees_foliage_2x5', r < 3 ? 'tree_pine' : 'tree_cypress', p.x, p.y).setDepth(p.y); continue; }     // snow: pine/cypress
      tree(r < 2 ? 'tree_0' : (r < 3 ? 'tree_1' : (r < 4 ? 'tree_2' : 'tree_3')), sim.treeX[k] + .5, sim.treeY[k] + .5);
    }
    for (let k = 0; k < sim.nBarr; k++) { const x = sim.barrX[k], y = sim.barrY[k]; this.wallSpr.set(y * N + x, put('forts_siege_2x5', 'siege_ladders_stakes', x + .5, y + .5, 4)); }   // barricade (wallMeta nahi = rubble nahi)
  }
  /* breach cue: 3 dhool/dhuan puffs upar uthte hue + ek halka lambe samay tak ghoomta wisp (pool nahi, sirf <=12 wisps; texture 'smoke' relic code banata hai) */
  _dust(x, y) {
    if (!this.textures.exists('smoke')) return; this.dustN = (this.dustN || 0) + 1;
    for (let k = 0; k < 3; k++) { const s = this.add.image(x + (k - 1) * 9, y, 'smoke').setDepth(2e6 - 2).setAlpha(.55).setScale(.7); this.tweens.add({ targets: s, y: y - 30 - k * 8, alpha: 0, scale: 1.9, duration: 1300 + k * 250, delay: k * 120, onComplete: () => s.destroy() }); }
    if (this.dustN <= 12) { const w = this.add.image(x, y, 'smoke').setDepth(2e6 - 2).setAlpha(.0).setScale(.9); this.tweens.add({ targets: w, y: y - 22, alpha: { from: .0, to: .22 }, scale: 1.5, duration: 2400, yoyo: true, repeat: -1, delay: 1200 }); this.rubble.push(w); }
  }
  _breach(x, y) {                                                                    // sim breach event: sprite hatao + breached piece (axis ke hisaab se flip); barricade = bas gayab
    const c = y * this.N + x, s = this.wallSpr && this.wallSpr.get(c); if (!s) return;
    const meta = this.wallMeta.get(c), p = this._scr(x + .5, y + .5); s.destroy(); this.wallSpr.delete(c);
    if (!meta) return;
    const F = this.WF, T = this.WT, im = GKAtlas.image(this, this.wallSheet, F.breach, p.x + (T.ox || 0), p.y, T.dy).setDepth(p.y + T.breachDepth + p.x * 1e-4).setScale(T.scale * T.breachScale);   // breachDepth +24 / scale 1.15: padosi walls dhak nahi paate, zoom 1.2 par bhi dikhe
    this._dust(p.x, p.y - 16);
    if (F.breachFlip && meta.axisGy) im.setFlipX(true);
    this.rubble.push(im);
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

  /* ---------- STORY intro (lightweight): 3 speech bubbles + camera pan (Relic -> dushman keep -> Pelayo). Skip: click/tap/Space/Enter. Session mein ek baar; dev hash (ff/focus/zoom) par nahi. ---------- */
  _intro() {
    const cfg = this.cfg, sim = this.sim; if (!cfg.arena || cfg.skirmish || window._gkIntroSeen || /ff=|focus=|zoom=/.test(location.hash)) return;
    window._gkIntroSeen = true; const cam = this.cameras.main, k = sim.cmdId[0];
    const pts = [this._scr(sim.relX, sim.relY), this._scr(sim.keepX[1], sim.keepY[1]), this._scr(sim.x[k], sim.y[k])], steps = [
      ['Pelayo', 'The last Emperor is gone, and the Relic of Dawn was stolen from Asturia Regia.\nWith a borrowed spear, we hold the gate.'],
      ['The Hollow King', 'Let the empires bleed in the mud. Not one of them will ever see the Vale.\nTheir lie about Spain will do the rest.'],
      ['Pelayo', 'Guard our supply camp, watch the weather, hold the line.\nStand with me - they will call you My General.']];
    this.introOn = true; this.paused = true; let i = 0, tm = null; const end = () => { if (!this.introOn) return; this.introOn = false; this.paused = false; if (tm) tm.remove(); GKUI.hideBubble(); this.input.off('pointerdown', end); };
    const next = () => { if (!this.introOn) return; if (i >= steps.length) return end(); const s = steps[i], p = pts[i++]; cam.pan(p.x, p.y - 20, 900, 'Sine.easeInOut'); GKUI.bubble(s[0], s[1]); tm = this.time.addEvent({ delay: 3200, callback: next }); };
    this.input.once('pointerdown', end); this.input.keyboard.once('keydown-SPACE', end); this.input.keyboard.once('keydown-ENTER', end); next();
  }
  /* ---------- Relic of Dawn visuals (pooled: 1 cart image + 1 Graphics + 40 rout badges; koi per-frame add/destroy nahi) ---------- */
  _buildRelic() {
    const sim = this.sim; this.relic = null;
    if (!this.textures.exists('badge')) { const g = this.make.graphics({ x: 0, y: 0, add: false }); g.fillStyle(0x000000, .6).fillCircle(4, 4, 4); g.fillStyle(0xff6040, 1).fillRect(3, 1, 2, 4).fillRect(3, 6, 2, 1); g.generateTexture('badge', 8, 8); g.destroy(); }
    this.badges = []; for (let i = 0; i < 40; i++) this.badges.push(this.add.image(0, 0, 'badge').setVisible(false).setDepth(1.9e6)); this.badgeShown = 0;
    this.a16 = GKArt16.on ? GKArt16 : null; this.a16on = new Uint8Array(BattleSim.C.MAXU); this.a16f = new Array(BattleSim.C.MAXU).fill(''); this.a16tn = new Uint8Array(BattleSim.C.MAXU); this.a16cur = new Uint8Array(BattleSim.C.MAXU); this.a16hold = new Float32Array(BattleSim.C.MAXU);   // GKArt16 state (slot-wise)
    this.tintd = new Uint8Array(BattleSim.C.MAXU); this.engFrame = new Uint8Array(BattleSim.C.MAXU);
    this.heroOn = this.textures.exists('anim_infantry_4x6'); this.heroFrame = new Array(BattleSim.C.MAXU).fill(''); this.lastHp = new Float32Array(BattleSim.C.MAXU); this.hitT = new Float32Array(BattleSim.C.MAXU);
    this.heroCorpse = this.heroOn ? this.add.image(0, 0, 'anim_infantry_4x6', 'pelayo_defeat').setVisible(false).setDepth(2) : null;
    if (!sim.relOn) return;
    const A = window.ATLAS_MANIFEST.units_roster.frames.relic_bell_cart, p = this._scr(sim.relX, sim.relY);
    const img = this.add.image(p.x, p.y, 'atlas_units', 'relic_bell_cart').setOrigin(A.ax / A.w, A.ay / A.h).setScale(0.62);   // 0.62 = soldiers ke hisaab se cart ka size
    if (!this.textures.exists('scorch')) {                                                  // destroyed state: jhulsa hua zameen (generated, 90x45 = 16 KB) + dhuan (16x16)
      const g = this.make.graphics({ x: 0, y: 0, add: false }); g.fillStyle(0x000000, .55).fillEllipse(45, 22, 88, 42); g.fillStyle(0x1a0f08, .7).fillEllipse(45, 22, 62, 28);
      for (let k = 0; k < 14; k++) { const a = k * 2.4, r = 6 + (k * 7) % 22; g.fillStyle(k % 3 ? 0xff7a18 : 0xffc040, .9).fillRect(45 + Math.cos(a) * r, 22 + Math.sin(a) * r * .5, 2, 1); }
      g.generateTexture('scorch', 90, 45); g.clear(); g.fillStyle(0x777777, .5).fillCircle(8, 8, 7); g.fillStyle(0xaaaaaa, .35).fillCircle(8, 8, 4); g.generateTexture('smoke', 16, 16); g.destroy(); }
    const scorch = this.add.image(p.x, p.y, 'scorch').setDepth(-7).setVisible(false), smoke = [0, 1, 2, 3].map(() => this.add.image(p.x, p.y, 'smoke').setVisible(false).setDepth(2e6 - 1));
    this.relic = { img, gfx: this.add.graphics().setDepth(-8), bar: this.add.graphics().setDepth(2e6), ghost: false, scorch, smoke };
  }
  _ellipse(g, gx, gy, R, col, a, fill) {                  // ground-circle radius R tile -> iso ellipse (a = R*32*sqrt2, b = R*16*sqrt2)
    const p = this._scr(gx, gy), ea = R * 45.25, eb = R * 22.63;
    if (fill) g.fillStyle(col, fill).fillEllipse(p.x, p.y, ea * 2, eb * 2);
    g.lineStyle(2, col, a).strokeEllipse(p.x, p.y, ea * 2, eb * 2);
  }
  _renderRelic(dt) {
    const sim = this.sim, R = this.relic; if (!R) return;
    const p = this._scr(sim.relX, sim.relY), g = R.gfx, tc = [0xe8c04a, 0xe74c3c, 0x3498db, 0x2ecc71];
    R.img.setPosition(p.x, p.y).setDepth(p.y);
    if (!sim.relAlive) {                                                                  // DESTROYED: kaala/jhulsa khandar (tilt + dabi hui) + scorch decal + dhuan; aura/bars nahi
      if (!R.ghost) { R.ghost = true; R.img.setTint(0x2a2623).setAlpha(.92).setAngle(7).setScale(0.62, 0.46); g.clear(); R.bar.clear(); R.scorch.setPosition(p.x, p.y + 2).setVisible(true); R.smoke.forEach(s => s.setVisible(true)); }
      const tt = this.time.now / 1000; R.smoke.forEach((s, k) => { const u = ((tt * .35 + k * .25) % 1); s.setPosition(p.x + Math.sin(tt + k * 1.7) * 6 + (k - 1.5) * 5, p.y - 14 - u * 46).setAlpha(.5 * (1 - u)).setScale(.6 + u * 1.3); });
      return; }
    if (this.frameN % 2) return;                                                          // Graphics har 2nd frame redraw (batch sasta)
    g.clear(); const own = sim.relOwner;
    if (own >= 0) {                                                                       // aura ring (malik ke rang mein) + bell pulse
      this._ellipse(g, sim.relX, sim.relY, 11, tc[own], .35, .06);
      if (sim.relPulse > 0) { const u = 1 - sim.relPulse / 1.4; this._ellipse(g, sim.relX, sim.relY, 1 + 10 * u, 0xfff2b0, .9 * (1 - u), 0); this._ellipse(g, sim.relX, sim.relY, 1 + 10 * Math.max(0, u - .18), tc[own], .6 * (1 - u), 0); }
      R.img.clearTint();
    } else this._ellipse(g, sim.relX, sim.relY, 3.5, 0xffffff, .35, .04);               // neutral: capture zone (3.5 tile)
    if (sim.relCand >= 0 && sim.relProg > 0) this._ellipse(g, sim.relX, sim.relY, 3.5 * Math.min(1, sim.relProg / 4), tc[sim.relCand], .9, .18);   // capture progress = badhta ring
    const bar = R.bar; bar.clear();
    if (own >= 0) { const fr = sim.relHp / sim.relMax, cdf = sim.relCd > 0 ? 1 - sim.relCd / 16 : 1;   // upar HP bar (hara), neeche bell cooldown bar (peela)
      bar.fillStyle(0x000000, .7).fillRect(p.x - 22, p.y - 62, 44, 8); bar.fillStyle(0x44cc55, 1).fillRect(p.x - 21, p.y - 61, 42 * fr, 2); bar.fillStyle(0xe8c04a, 1).fillRect(p.x - 21, p.y - 58, 42 * cdf, 2); }
  }

  _buildInput() {
    const kb = this.input.keyboard;
    this.keys = kb.addKeys('W,A,S,D,UP,DOWN,LEFT,RIGHT,SHIFT');
    kb.on('keydown-ONE', () => this._order(0)); kb.on('keydown-TWO', () => this._order(1)); kb.on('keydown-THREE', () => this._order(2));
    const G = BattleSim.C;                                 // group select: Q=Infantry E=Archers R=Cavalry T=All; F = formation cycle
    kb.on('keydown-Q', () => this._selectGroup(G.GRP_INF)); kb.on('keydown-E', () => this._selectGroup(G.GRP_RNG));
    kb.on('keydown-R', () => this._selectGroup(G.GRP_CAV)); kb.on('keydown-T', () => this._selectGroup(G.GRP_ALL));
    kb.on('keydown-F', () => this._setForm((this.sim.formation[0] + 1) % G.N_FORM));
    kb.on('keydown-B', () => this.ringBell());             // Relic bell (sirf jab cart tumhara ho)
    kb.on('keydown-M', () => this.mergeSquads());          // Ordara: regiment merge
    kb.on('keydown-C', () => this.recenter());             // snap camera back to commander
    kb.on('keydown-G', () => this.triggerNextCry());       // quick war cry
    kb.on('keydown-F3', () => { this.showPerf = !this.showPerf; GKUI.showPerf(this.showPerf); });
    kb.on('keydown-P', () => this.setPaused(!this.paused)); kb.on('keydown-ESC', () => this.setPaused(!this.paused));
    kb.on('keydown-PLUS', () => this._zoomBy(.25)); kb.on('keydown-MINUS', () => this._zoomBy(-.25));
    kb.on('keydown-NUMPAD_ADD', () => this._zoomBy(.25)); kb.on('keydown-NUMPAD_SUBTRACT', () => this._zoomBy(-.25));
    this.input.on('wheel', (p, o, dx, dy) => this._zoomBy(dy < 0 ? .25 : -.25));
    // Single-finger drag / scroll camera pan (outside joystick; two-finger = pinch zoom via GKMobile.attachPinch)
    this.input.on('pointerdown', p => {
      if (this.introOn) return;
      if (this.input.pointer1.isDown && this.input.pointer2.isDown) { this.panPtr = null; return; }
      this.panPtr = { id: p.id, x: p.x, y: p.y, moved: false };
    });
    this.input.on('pointermove', p => {
      if (!p.isDown || !this.panPtr || p.id !== this.panPtr.id) return;
      if (this.input.pointer1.isDown && this.input.pointer2.isDown) { this.panPtr = null; return; }
      if (!this.panPtr.moved && Math.hypot(p.x - this.panPtr.x, p.y - this.panPtr.y) < 6) return;
      this.panPtr.moved = true; this.panMode = true;
      const cam = this.cameras.main;
      cam.scrollX -= (p.x - p.prevPosition.x) / this.zoom;
      cam.scrollY -= (p.y - p.prevPosition.y) / this.zoom;
    });
    this.input.on('pointerup', p => { if (this.panPtr && p.id === this.panPtr.id) this.panPtr = null; });
    GKMobile.attachPinch(this, () => this.zoom, z => this._setZoom(z));                   // MOBILE: do-ungli pinch, wheel jaisi 1..3 limit
  }
  recenter() { this.panMode = false; }
  toggleSpeed() { this.speed = this.speed === 1 ? 2 : 1; GKUI.toast('Speed: ' + this.speed + 'x'); GKUI.refreshControls(this); }
  mergeSquads() {
    const s = this.sim; if (!s) return;
    if (!s.mergeSquads(0)) GKUI.toast('Merge ready in ' + Math.ceil(s.mergeCd[0]) + 's');
    else { GKMobile.vibrate(20); GKUI.toast('Regiments merged & rallied!'); }
  }
  useWarCry(idx) {
    const s = this.sim; if (!s) return;
    const names = ['Fury', 'Courage', 'Steadfast', 'Swift', 'True Aim'];
    if (!s.useWarCry(0, idx)) GKUI.toast(names[idx] + ' ready in ' + Math.ceil(s.cryCd[idx]) + 's');
    else { GKMobile.vibrate([20, 20, 35]); GKUI.toast('War Cry: ' + names[idx] + '!'); this.cameras.main.shake(120, 0.002); }
  }
  triggerNextCry() {
    const s = this.sim; if (!s) return;
    for (let k = 0; k < BattleSim.C.N_CRY; k++) if (s.cryCd[k] <= 0) return this.useWarCry(k);
    GKUI.toast('All War Cries cooling down.');
  }
  cycleWeather() {
    const s = this.sim; if (!s) return;
    const wn = ['Clear', 'Rain', 'Snow', 'Dusk'], w = (s.weather + 1) & 3;
    s.setWeather(w); GKUI.setWeather(w); GKUI.toast('Weather: ' + wn[w]);
  }
  _tn(t) { return (this.a16 && this.a16.teamName(t)) || window.ROSTER[this.cfg.civs[t]].name; }   // team ka naam (Hollow King override)
  ringBell() {                                             // HUD button + B key
    const s = this.sim; if (!s || !s.relOn) return;
    if (!s.relAlive) return GKUI.toast('The Relic of Dawn is destroyed.');
    if (s.relOwner !== 0) return GKUI.toast('Capture the Relic cart first (3+ units beside it).');
    if (s.relCd > 0) return GKUI.toast('Bell ready in ' + Math.ceil(s.relCd) + 's');
    s.ringBell(0);
  }
  _setZoom(z) { this.zoom = Math.max(this.sim && this.sim.arena ? 0.5 : 1, Math.min(3, z)); this.cameras.main.setZoom(this.zoom); }   // arena bada hai: 0.5x tak zoom-out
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
    if (sx !== 0 || sy !== 0) this.panMode = false;
    sim.setInput(0, sx + sy, sy - sx, k.SHIFT.isDown || j.run);
    if (!this.paused && !sim.over) {
      this.acc += dtS * this.speed; let n = 0; const t0 = performance.now();
      while (this.acc >= SD && n < 3) { sim.step(); this.acc -= SD; n++; }
      if (n === 3) this.acc = 0;                           // bahut peeche = catch-up nahi (spiral of death se bachao)
      if (n) { const ms = performance.now() - t0; this.simMs = this.simMs * .9 + (ms / n) * .1; if (ms / n > this.simMax) this.simMax = ms / n; }
    }
    const ck = sim.cmdId[0]; if (ck >= 0) { const h = sim.hp[ck]; if (this.lastCmdHp > h && this.lastCmdK === ck) GKMobile.vibrate(18); this.lastCmdHp = h; this.lastCmdK = ck; }   // HAPTIC: player commander ko damage lage (O(1))
    this._events(); this._render(this.paused || sim.over ? 1 : this.acc / SD, dtS);
    if (!this.introOn) this._camera(dtS);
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
        const p = this._scr(sim.evX[e], sim.evY[e]);
        if (sim.evB[e] === BattleSim.C.ROLE_CMD && this.heroOn && this.cfg.civs[sim.evA[e]] === 'spanish') { const A = GKAtlas.frame('anim_infantry_4x6', 'pelayo_defeat'); this.heroCorpse.setPosition(p.x, p.y).setOrigin(A.ax / A.w, A.ay / A.h).setVisible(true); }   // Pelayo gira: defeat frame
        else { const c = this.corpses[this.corpseN++ % cap]; c.setTexture('corpse' + sim.evA[e]).setPosition(p.x, p.y - 2).setVisible(true); }
      } else if (sim.evT[e] === 3) {                       // Relic bell baji
        const tm = sim.evA[e]; this.events.emit('sfx', 'bell'); this.cameras.main.shake(180, 0.003);
        GKUI.toast(tm === 0 ? 'The Bell of Dawn tolls! Allies rally, foes waver.' : 'A bell tolls - ' + this._tn(tm) + ' rallies to the Relic!'); if (tm !== 0) GKMobile.vibrate(30);
      } else if (sim.evT[e] === 4) {                       // Relic capture
        const tm = sim.evA[e]; this.events.emit('sfx', 'capture'); GKUI.toast(tm === 0 ? 'You hold the Relic of Dawn! (B = ring the bell)' : this._tn(tm) + ' seized the Relic of Dawn!'); if (tm === 0) GKMobile.vibrate([30, 30, 60]);
      } else if (sim.evT[e] === 5) {                       // Relic destroyed
        this.events.emit('sfx', 'crash'); this.cameras.main.shake(300, 0.005); GKUI.toast('The Relic of Dawn has been destroyed!');
      } else if (sim.evT[e] === 6) {                       // wall/barricade breach
        this._breach(sim.evX[e] | 0, sim.evY[e] | 0); this.cameras.main.shake(120, 0.002);
        if (!this.breachToast || this.time.now - this.breachToast > 6000) { this.breachToast = this.time.now; GKUI.toast(sim.evA[e] === 0 ? 'Your wall is breached!' : 'A wall has been breached!'); }
      } else if (sim.evT[e] === 8) {                       // supply camp burning
        GKUI.toast(sim.evA[e] === 0 ? 'Supply camp burning! Resupply slowed.' : this._tn(sim.evA[e]) + ' supply camp is burning!');
      } else if (sim.evT[e] === 9 && sim.evA[e] !== 0) {   // enemy war cry
        const cn = ['Fury', 'Courage', 'Steadfast', 'Swift', 'True Aim'];
        if (!this.cryToast || this.time.now - this.cryToast > 4000) { this.cryToast = this.time.now; GKUI.toast(this._tn(sim.evA[e]) + ' sounded ' + (cn[sim.evB[e]] || 'a War Cry') + '!'); }
      } else if (sim.evT[e] === 2) {
        const t = sim.evA[e]; if (t === 0) GKMobile.vibrate(200); this.keeps[t].setTint(0x444444); this.cameras.main.shake(250, 0.004);
        GKUI.toast(`${this._tn(t)} castle has fallen!`);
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
    const selMask = sim.selMask[0], rings = this.rings; let rn = 0, bn = 0;                 // rn = is frame mein kitne rings lage
    for (let i = 0; i < sim.hi + 1 && i < C.MAXU; i++) {
      const s = sp[i];
      if (i >= hi || !sim.alive[i]) { if (this.vis[i]) { s.setVisible(false); this.vis[i] = 0; } continue; }
      const gx = sim.px[i] + (sim.x[i] - sim.px[i]) * alpha, gy = sim.py[i] + (sim.y[i] - sim.py[i]) * alpha;
      const px = ox + (gx - gy) * 32, py = oy + (gx + gy) * 16;
      if (px < x0 || px > x1 || py < y0 || py > y1) { if (this.vis[i]) { s.setVisible(false); this.vis[i] = 0; } continue; }
      const t = sim.team[i], r = sim.role[i], key = t * 8 + r;
      const isHero = r === C.ROLE_CMD && this.heroOn && civs[t] === 'spanish';
      const a16 = this.a16 && !isHero ? this.a16.pick(this, sim, i, t, r, civs[t], dt) : null;                    // GKArt16: null = legacy voxel
      if (this.a16 && !a16 && r !== C.ROLE_SIEGE && !isHero) this.a16.noteLegacy(sim.dir[i], civs[t]);
      if (a16) {
        const k16 = a16.sheet + '/' + a16.frame;
        if (this.a16f[i] !== k16) { const F = GKAtlas.frame(a16.sheet, a16.frame); s.setTexture(a16.sheet, a16.frame).setOrigin(F.ax / F.w, (F.ay - a16.dy / a16.scale) / F.h); this.a16f[i] = k16; }   // dy: paon voxel ki zameen-rekha (feet 4-5 px anchor se neeche) par
        this.slotKey[i] = -5; this.a16on[i] = 1; this.heroFrame[i] = ''; this.engFrame[i] = 0; s.setScale(a16.scale).setFlipX(a16.flip).setTint(a16.tint);
      } else if (isHero) {                                        // HERO Pelayo: atlas frames (ek direction, west par flip) -- baaki civs ke commander voxel hi rehte hain
        if (sim.hp[i] < this.lastHp[i] - 0.5) this.hitT[i] = 0.18; this.lastHp[i] = sim.hp[i]; if (this.hitT[i] > 0) this.hitT[i] -= dt;
        const st0 = sim.state[i], fn = this.hitT[i] > 0 ? 'pelayo_hit' : (st0 === C.ST_ATK && sim.atkAnim[i] > 0 ? (sim.atkAnim[i] > .15 ? 'pelayo_attack0' : 'pelayo_attack1') : (st0 === C.ST_MOVE && (((sim.animT[i] * 4) | 0) & 1) ? 'pelayo_walk1' : 'pelayo_walk0'));
        if (this.slotKey[i] !== key || this.heroFrame[i] !== fn) { const A = GKAtlas.frame('anim_infantry_4x6', fn); s.setTexture('anim_infantry_4x6', fn).setOrigin(A.ax / A.w, (A.ay - GKArt16.CMD_DY) / A.h); this.slotKey[i] = key; this.heroFrame[i] = fn; this.lastFrame[i] = -1; this.engFrame[i] = 0; }
        s.setFlipX(sim.dir[i] >= 5 || sim.dir[i] === 4);
      } else if (r === C.ROLE_SIEGE) {                     // SIEGE ENGINE: forts_siege atlas frame (ek direction; west-mukhi dir par scaleX flip)
        const fn = ENG_FRAMES[sim.eng[i]];
        if (this.slotKey[i] !== key || this.engFrame[i] !== sim.eng[i] + 1) { const A = GKAtlas.frame('forts_siege_2x5', fn); s.setTexture('forts_siege_2x5', fn).setOrigin(A.ax / A.w, (A.ay - 10) / A.h); this.slotKey[i] = key; this.engFrame[i] = sim.eng[i] + 1; this.lastFrame[i] = -1; }
        s.setFlipX(sim.dir[i] >= 5);
      } else if (this.slotKey[i] !== key || this.heroFrame[i]) {   // slot ka team/role badla -> texture+origin ek baar (hero frame ke baad slot reuse = voxel wapas)
        const cv = man.civs[civs[t]]; this.heroFrame[i] = ''; if (this.a16on[i]) { s.setScale(1).clearTint(); this.tintd[i] = 0; this.a16on[i] = 0; this.a16f[i] = ''; }
        if (r === C.ROLE_CMD) s.setTexture('c_' + civs[t]).setOrigin(cv.cmd.anchorX / cv.cmd.frameW, cv.cmd.anchorY / cv.cmd.frameH);
        else s.setTexture('u_' + civs[t]).setOrigin(cv.units.anchorX / cv.units.frameW, cv.units.anchorY / cv.units.frameH);
        this.slotKey[i] = key; this.lastFrame[i] = -1; this.engFrame[i] = 0; s.setFlipX(false);
      }
      // frame = row(role,dir) * cols + col
      const st = sim.state[i], d = sim.dir[i]; let f;
      if (r === C.ROLE_SIEGE || isHero || a16) f = this.lastFrame[i];   // atlas frame: setFrame nahi
      else if (r === C.ROLE_CMD) {
        const col = (st === C.ST_ATK && sim.atkAnim[i] > 0) ? 8 + Math.min(2, ((.3 - sim.atkAnim[i]) / .1) | 0) : (st === C.ST_MOVE ? ((sim.animT[i] * 8) | 0) % 8 : 0);
        f = d * 11 + col;
      } else {
        const col = (st === C.ST_ATK && sim.atkAnim[i] > 0) ? 4 + Math.min(2, ((.3 - sim.atkAnim[i]) / .1) | 0) : (st === C.ST_MOVE ? ((sim.animT[i] * 4) | 0) % 4 : 0);
        f = (r * 8 + d) * 7 + col;
      }
      if (r !== C.ROLE_SIEGE && !isHero && !a16 && this.lastFrame[i] !== f) { s.setFrame(f); this.lastFrame[i] = f; }
      s.setPosition(px, py).setDepth(py);
      if (!this.vis[i]) { s.setVisible(true); this.vis[i] = 1; }
      vis++;
      if (sim.broken[i]) {                                                              // ROUT: neela tint (ek baar set) + chhota '!' badge (pool 40)
        if (!this.tintd[i]) { s.setTint(0x8fa0d8); this.tintd[i] = 1; }
        if (bn < 40) { if (bn >= this.badgeShown) this.badges[bn].setVisible(true); this.badges[bn++].setPosition(px, py - (r === C.ROLE_CAV ? 46 : 38)); }
      } else if (this.tintd[i]) { s.clearTint(); this.tintd[i] = 0; }
      { const ft = this.a16 && !a16 && r !== C.ROLE_SIEGE && !isHero ? this.a16.fallbackTint(t, civs[t], r) : 0;                    // Hollow team ke voxel-fallback frames dark-purple (faction ek jaisi)
        if (ft && !sim.broken[i]) { s.setTint(ft); this.a16tn[i] = 1; } else if (this.a16tn[i] && !ft) { if (!a16) s.clearTint(); this.a16tn[i] = 0; } }
      if (t === 0 && r !== C.ROLE_CMD && (selMask & (1 << r)) && rn < 128) {         // selected group ke unit ke neeche ring (sirf visible units -> culling ke baad)
        if (rn >= this.ringShown) rings[rn].setVisible(true);
        rings[rn++].setPosition(px, py).setDepth(py - 0.5);                          // depth = sprite ke theek neeche
      }
      if (doBars && (sim.hp[i] < sim.mhp[i] || r === C.ROLE_CMD || r === C.ROLE_SIEGE)) {                  // siege engine: HP bar hamesha (team rang) = readability
        const w = r === C.ROLE_CMD ? 20 : (r === C.ROLE_SIEGE ? 28 : 12), h = r === C.ROLE_CMD ? 54 : (r === C.ROLE_SIEGE ? 44 : (r === C.ROLE_CAV ? 38 : 32)), fr = sim.hp[i] / sim.mhp[i];
        bars.fillStyle(0x000000, .7).fillRect(px - w / 2 - 1, py - h - 1, w + 2, 4);
        bars.fillStyle(this.barTeamCol[t], 1).fillRect(px - w / 2, py - h, w * fr, 2);
      }
    }
    this.visCount = vis;
    for (let q = rn; q < this.ringShown; q++) rings[q].setVisible(false);            // jo rings pichhli frame mein the par ab nahi -> chhupao
    this.ringShown = rn;
    for (let q = bn; q < this.badgeShown; q++) this.badges[q].setVisible(false); this.badgeShown = bn;
    this._renderRelic(dt); if (this.a16) this.a16.log(this);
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
    if (this.panMode) return;                              // single-finger touch drag/pan active (snap back on move / C key)
    const sim = this.sim, cam = this.cameras.main; let gx, gy; const k = sim.cmdId[0];
    if (k >= 0) { gx = sim.x[k]; gy = sim.y[k]; } else { gx = sim.keepX[0]; gy = sim.keepY[0]; }
    if (this.focusRelic && sim.relOn) { gx = sim.relX; gy = sim.relY; }
    if (this.focusG) { gx = this.focusG[0]; gy = this.focusG[1]; }
    if (this.focusKeep !== undefined) { gx = sim.keepX[this.focusKeep]; gy = sim.keepY[this.focusKeep]; }
    if (this.focusEng) { for (let q = 0; q < sim.hi; q++) if (sim.alive[q] && sim.role[q] === BattleSim.C.ROLE_SIEGE) { gx = sim.x[q]; gy = sim.y[q]; break; } }   // DEV: focus=eng
    const p = this._scr(gx, gy), tx = p.x - cam.width / 2, ty = p.y - 20 - cam.height / 2;   // Phaser: scroll = centre - width/2 (zoom se independent)
    const f = 1 - Math.pow(0.001, dt);                    // frame-rate independent smoothing
    cam.scrollX += (tx - cam.scrollX) * f; cam.scrollY += (ty - cam.scrollY) * f;
  }

  _cleanup() {                                             // RAM wapas: civ textures + generated textures hatao
    const civs = this.cfg.civs;
    civs.forEach(c => { ['u_' + c, 'c_' + c].forEach(k => { if (this.textures.exists(k)) this.textures.remove(k); }); });
    GKAtlas.unload(this, GKArt16.stripSheets(this.cfg.civs).concat(['units_roster', 'anim_cavalry_heavy_4x6', 'trees_foliage_2x5', 'anim_infantry_4x6', 'forts_siege_2x5', 'fort_walls_4way_2x4', 'biomes_ui_2row', 'terrain_roads_paving_3x5']));
    ['atlas_units', 'badge', 'scorch', 'smoke'].forEach(k => { if (this.textures.exists(k)) this.textures.remove(k); });          // Relic atlas + badge texture bhi hatao (RAM)
    GKUI.unbindBattle();
    this.sim = null; this.sprites = null;
  }
}
// end of BattleScene.js -- zoom: GK.ZOOM / mobile 1.5; pools sizes (96 arrows, 128 corpses, 128 selection rings) upar _buildPools mein.
// Update: keys Q/E/R/T (group), F (formation); selected group ke neeche ring pool. Keys ka mapping _buildInput mein, sim API: selectGroups/setOrder/setFormation.
