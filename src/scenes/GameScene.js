/* GameScene.js -- OPEN WORLD (Explore): 120x120 tiles ki duniya, 6 gaon, main route, jungle/kheti border, jeete-jaagte NPC.
 * KYA KARTA HAI: WorldMap (map) + NpcSim (NPC) ko chalata hai, Pelayo ko spawn karta hai, camera follow karta hai, aur sirf camera ke aas-paas ka hissa render karta hai.
 * KAISE KAAM KARTA HAI (performance -- CLAUDE.md):
 *   - GROUND = CHUNK RenderTextures: map 16x16-tile chunks (8x8) mein bata hai; har chunk 1024x512 px (2 MB). RT POOL screen size ke hisaab se (_calcPool: phone ~8 = 16 MB,
 *     1080p ~15 = 30 MB, hard cap 16) aur LAZY banta hai; camera ke paas wale chunks bake hote hain (frame mein max 1), door jaane par RT wapas pool mein. Poori duniya kabhi texture nahi banti.
 *   - OBJECTS (trees/houses/stalls...) = Image pool (500, zaroorat par 2400 tak lazy); chunk active hone par uske objects ko sprite milta hai, hatne par wapas. Destroy kabhi nahi.
 *   - NPC = 80 Sprite pool (NpcSim.MAXN); har frame sirf dikhne wale update (camera-culling), setFrame sirf badalne par, depth = feet y (Y-sort).
 *   - Chat bubbles = 4 DOM elements (crisp text, canvas par load nahi), camera POST_RENDER par position (sprite ke saath jitter nahi).
 *   - Sirf zaroori textures load: map ki keys (trees, chune hue 6 civs ke houses/banners) + 12 NPC sheets; scene band hone par sab textures.remove (RAM).
 * Sim = fixed 20 Hz (max 3 catch-up), render interpolate karta hai. F2 = debug (tile, fps, chunks, objects, NPC, sim ms). Esc = menu. */
class GameScene extends Phaser.Scene {
  constructor() { super('GameScene'); }

  /* init(data): Campaign Overworld se aaye to data = { ret:'OverworldScene', settlement:{civ,kind,seed,name} } -> chhota parametrized map (NPC_DATA.forSettlement) + Esc/Exit par wapas Overworld.
   * Menu se seedha Explore = data undefined -> purana 120x120 duniya (koi badlav nahi). */
  init(data) { this.loc = (data && data.label) || null; this.ret = (data && data.ret) || null; this.D = (data && data.settlement) ? window.NPC_DATA.forSettlement(data.settlement) : window.NPC_DATA; }

  preload() {
    const man = window.ASSET_MANIFEST, D = this.D, t = this.add.text(20, 20, 'Loading world...', { color: '#fff', fontSize: '18px' });
    this.load.on('complete', () => t.destroy());
    this.world = WorldMap.build(D.world);                                         // map pehle bana lo -> pata chalta hai kaun si textures chahiye
    this.loadedKeys = [];                                                          // jo textures isi scene ne load kiye -> shutdown par hata denge
    const img = k => { if (!this.textures.exists(k)) { this.load.image(k, man.images[k].path); this.loadedKeys.push(k); } };
    const tk = man.tiles; ['grass', 'grass_flower', 'dirt', 'cobble', 'farm', 'forest'].forEach(g => tk[g].forEach(img));
    this.world.keys.forEach(img);                                                  // trees, houses_<civ>, stalls, well, haystack, banners (sirf jo map mein hain)
    Object.keys(man.npc.sheets).forEach(k => { if (!this.textures.exists(k)) { this.load.spritesheet(k, man.npc.sheets[k], { frameWidth: man.npc.frameW, frameHeight: man.npc.frameH }); this.loadedKeys.push(k); } });
    if (!this.textures.exists('villagers_animals_banners') && GKAtlas.has('villagers_animals_banners')) { GKAtlas.load(this, ['villagers_animals_banners']); this.loadedKeys.push('villagers_animals_banners'); }   // ambient animals + villagers (atlas)
    Object.entries(man.sheets).forEach(([k, v]) => { if (!this.textures.exists(k)) { this.load.spritesheet(k, v.path, { frameWidth: v.frameW, frameHeight: v.frameH }); this.loadedKeys.push(k); } });   // Pelayo
  }

  create() {
    const man = window.ASSET_MANIFEST, D = this.D, map = this.world, N = map.N;
    Iso.setMap(N); this.ox = Iso.ox; this.oy = Iso.oy; this.N = N;
    document.getElementById('hud').style.display = 'block';
    const cam = this.cameras.main; cam.setBackgroundColor('#0e1a10');
    this.tileKeys = ['grass', 'grass_flower', 'dirt', 'cobble', 'farm', 'forest'].map(g => man.tiles[g]);       // ground kind (WorldMap.T_*) -> variant keys
    // ---- chunk geometry (ek baar) ----
    const CH = map.CH; this.CH = CH; this.CHW = 2 * CH * 32; this.CHH = 2 * CH * 16;                         // 16 tiles -> 1024 x 512 px
    this.chLeft = new Float32Array(map.nChunks); this.chTop = new Float32Array(map.nChunks);
    for (let c = 0; c < map.nChunks; c++) { const cx = c % map.nc, cy = (c / map.nc) | 0;
      this.chLeft[c] = this.ox + (cx * CH - cy * CH - CH + 1) * 32 - 32; this.chTop[c] = this.oy + (cx + cy) * CH * 16; }
    this._buildPools(); this._buildAmbient();
    // dev shortcut: index.html#explore@x,y = us tile par teleport; "#explore@x,y,debug" = F2 overlay on. (normal khelne mein hash nahi hota -> map.spawn)
    const hm = /#explore@(\d+),(\d+)(,debug)?/.exec(location.hash), sp = hm ? { x: +hm[1] + .5, y: +hm[2] + .5 } : map.spawn; if (hm && hm[3]) this.debug = true;
    // ---- sim + player ----
    this.sim = new NpcSim(map, D, D.world.seed);
    this.player = new Player(this, map, { gx: sp.x, gy: sp.y });
    const zoom = Math.min(window.innerWidth, window.innerHeight) < 600 ? 1.5 : GK.ZOOM; this.zoom = zoom;
    cam.setZoom(zoom).setRoundPixels(true).setBounds(0, 0, N * 64 + 128, this.oy + N * 32 + 64);
    cam.startFollow(this.player.sprite, true, 0.12, 0.12); cam.centerOn(this.player.sprite.x, this.player.sprite.y);
    this._setView(); this.scale.on('resize', this._setView, this);
    this.sim.setPlayer(sp.x, sp.y); this.sim.warmStart();
    this.acc = 0; this.frameN = 0; this.fps = 0; this.fpsAcc = 0; this.fpsN = 0; this.simMs = 0; this.npcVis = 0; this.pending = true;
    this._updateChunks(true);                                                                                   // shuruaat: aas-paas ke sab chunks turant bake (pehli frame khaali nahi)
    this.cameras.main.on('postrender', this._bubbles, this);
    this.input.keyboard.on('keydown-F2', () => { this.debug = !this.debug; });
    // MOBILE: E / TALK button = paas ke NPC se baat, pinch + wheel zoom (1x..3x, battle jaisi limits), touch HUD bind
    this.input.keyboard.on('keydown-E', () => this._interact());
    this.input.on('wheel', (p, o, dx, dy) => this._zoomBy(dy < 0 ? .25 : -.25));
    GKMobile.attachPinch(this, () => this.zoom, z => this._setZoom(z));
    this.nearNpc = -1; GKUI.bindExplore(this);
    this.dbg = document.getElementById('dbg');
    const hint = document.querySelector('#hud .gk-kbd'); if (hint) hint.innerHTML = ' &mdash; WASD / Arrow keys: move &nbsp;|&nbsp; Shift: run &nbsp;|&nbsp; E: talk &nbsp;|&nbsp; Wheel: zoom &nbsp;|&nbsp; F2: debug &nbsp;|&nbsp; Esc: ' + (this.ret ? 'back to map' : 'menu');
    if (this.loc) GKUI.showLocation(this.loc.title, this.loc.sub, this.loc.short);                              // Campaign se aaye: banner 3 s, phir chhota label (naam json se)
    this.input.keyboard.on('keydown-ESC', () => { document.getElementById('hud').style.display = 'none'; this.scene.start(this.ret || 'MenuScene'); });   // Esc = Overworld par wapas (Campaign) ya menu
    this.events.once('shutdown', () => this._cleanup());
  }

  /* zoom 1..3 (battle ke saath same limits). _setView = NPC view radius + RT pool dobara (ek baar ki ~0.5 ms ginti, sirf zoom badalne par). 0.05 se kam badlav ignore (pinch jitter). */
  _setZoom(z) { z = Math.max(1, Math.min(3, z)); if (Math.abs(z - this.zoom) < 0.05) return; this.zoom = z; this.cameras.main.setZoom(z); this._setView(); }
  _zoomBy(d) { this._setZoom(this.zoom + d); }
  /* Interact: paas (<=2.2 tile) ka NPC bolta hai. Button visibility 4 Hz par (_updateInteract). */
  _interact() { const i = this.sim && this.sim.nearestNpc(GameScene.TALK_R2); if (i >= 0) { this.sim.talkTo(i); GKMobile.vibrate(15); } }
  _updateInteract() { const i = this.sim.nearestNpc(GameScene.TALK_R2); this.nearNpc = i; GKUI.setInteract(i >= 0 && this.npcOn[i] === 1); }

  _setView() {                                              // screen size + zoom -> ground tiles mein dikhne ka radius (NPC spawn/LOD isi se)
    const cam = this.cameras.main, hw = cam.width / (2 * this.zoom), hh = cam.height / (2 * this.zoom);
    this.sim.setView((hw / 32 + hh / 16) / Math.SQRT2 + 2); this._calcPool();
  }
  /* screen size + zoom ke liye worst-case "near" chunks ginta hai (map par grid positions) -> RT pool size (6..16). Sirf create/resize par. */
  _calcPool() {
    const map = this.world, cam = this.cameras.main, hw = cam.width / (2 * this.zoom) + 128, hh = cam.height / (2 * this.zoom) + 128, N = this.N; let mx = 0;
    for (let cy = this.oy; cy <= this.oy + N * 32; cy += 96) for (let cx = this.ox - N * 32; cx <= this.ox + N * 32; cx += 160) {
      let n = 0; for (let c = 0; c < map.nChunks; c++) { const l = this.chLeft[c], t = this.chTop[c]; if (l + this.CHW > cx - hw && l < cx + hw && t + this.CHH > cy - hh && t < cy + hh) n++; }
      if (n > mx) mx = n;
    }
    this.poolWant = Math.max(6, Math.min(16, mx + 1));                                   // +1 = hysteresis ke liye ek spare
  }
  _freeSlot() {                                                                          // khaali RT slot (naya RT sirf tab banta hai jab zaroorat ho aur poolWant se kam ho)
    for (let k = 0; k < this.rts.length; k++) if (this.rtChunk[k] < 0) return k;
    if (this.rts.length < this.poolWant) { this.rts.push(this.add.renderTexture(0, 0, this.CHW, this.CHH).setOrigin(0, 0).setDepth(-10).setVisible(false)); return this.rts.length - 1; }
    return -1;
  }

  /* ---------- pools (ek baar; runtime mein create/destroy nahi) ---------- */
  _buildPools() {
    const OBJ0 = 500, man = window.ASSET_MANIFEST, map = this.world;
    this.rts = []; this.rtChunk = new Int16Array(16).fill(-1); this.chunkRT = new Int8Array(map.nChunks).fill(-1);       // RT slot <-> chunk (max 16 slot, RT lazy: _freeSlot)
    this.poolWant = 8;
    this.isNear = new Uint8Array(map.nChunks); this.isKeep = new Uint8Array(map.nChunks);
    // object sprite pool: 500 shuru mein, zaroorat par 2400 tak LAZY badhta hai (ghane jungle ke kone par 15 chunks x ~92 trees); kabhi destroy nahi
    this.objs = []; this.objFree = new Int16Array(2400); this.nObjFree = 0; this.objSpr = new Int16Array(map.objN).fill(-1); this.objActive = 0;
    for (let i = 0; i < OBJ0; i++) { this.objs.push(this.add.image(0, 0, 'tree_0').setVisible(false)); this.objFree[this.nObjFree++] = OBJ0 - 1 - i; }
    // NPC sprites (MAXN) -- texture/frame sirf badalne par
    const nm = man.npc, NS = window.NPC_DATA.styles, M = NpcSim.C.MAXN; this.npcKeys = [];
    NS.forEach(s => { for (let v = 0; v < nm.variants; v++) this.npcKeys.push('npc_' + s + '_' + v); });
    this.npcSpr = []; this.npcKey = new Int16Array(M).fill(-1); this.npcFrame = new Int16Array(M).fill(-1); this.npcOn = new Uint8Array(M);
    this.npcSX = new Float32Array(M); this.npcSY = new Float32Array(M);
    for (let i = 0; i < M; i++) this.npcSpr.push(this.add.sprite(0, 0, this.npcKeys[0], 0).setOrigin(nm.anchorX / nm.frameW, nm.anchorY / nm.frameH).setVisible(false));
    // chat bubbles (DOM, 4) -- crisp text, canvas par extra load nahi
    this.bubWrap = document.createElement('div'); this.bubWrap.id = 'gk-bubbles'; document.body.appendChild(this.bubWrap);
    this.bubEl = []; this.bubI = new Int16Array(4).fill(-1); this.bubD = new Float32Array(4); this.bubTxt = ['', '', '', ''];
    for (let b = 0; b < 4; b++) { const e = document.createElement('div'); e.className = 'gk-bubble'; this.bubWrap.appendChild(e); this.bubEl.push(e); }
  }

  /* ---------- chunks: ground RenderTexture + objects ---------- */
  _viewRect() {                                             // camera ka dikhne wala hissa (world px), zoom ke saath -- allocation nahi
    const cam = this.cameras.main, hw = cam.width / (2 * this.zoom), hh = cam.height / (2 * this.zoom), cx = cam.scrollX + cam.width / 2, cy = cam.scrollY + cam.height / 2;
    this.vx0 = cx - hw; this.vx1 = cx + hw; this.vy0 = cy - hh; this.vy1 = cy + hh; this.vcx = cx; this.vcy = cy;
  }
  _hit(c, m) { const l = this.chLeft[c], t = this.chTop[c]; return l + this.CHW > this.vx0 - m && l < this.vx1 + m && t + this.CHH > this.vy0 - m && t < this.vy1 + m; }
  /* har ~6 frame (ya jab bake baaki ho): near (128 px margin) chunks bake karo, keep (384 px) se bahar wale chhodo. Frame mein max 1 bake (spike nahi). all=true: sab near turant. */
  _updateChunks(all) {
    const map = this.world; this._viewRect(); let best = -1, bd = 1e18, pend = false;
    for (let c = 0; c < map.nChunks; c++) {
      const n = this._hit(c, 128), k = n || this._hit(c, 384); this.isNear[c] = n ? 1 : 0; this.isKeep[c] = k ? 1 : 0;
      if (this.chunkRT[c] >= 0 && !k) this._releaseChunk(c);
    }
    for (;;) {                                                                  // all=true -> sab pending bake; warna ek
      best = -1; bd = 1e18;
      for (let c = 0; c < map.nChunks; c++) if (this.isNear[c] && this.chunkRT[c] < 0) {
        const dx = this.chLeft[c] + this.CHW / 2 - this.vcx, dy = this.chTop[c] + this.CHH / 2 - this.vcy, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = c; } }
      if (best < 0) break;
      let slot = this._freeSlot();
      if (slot < 0) {                                                           // pool bhara: sabse door wala NON-near chunk hatao
        let far = -1, fd = -1; for (let k = 0; k < this.rts.length; k++) { const c = this.rtChunk[k]; if (c < 0 || this.isNear[c]) continue;
          const dx = this.chLeft[c] + this.CHW / 2 - this.vcx, dy = this.chTop[c] + this.CHH / 2 - this.vcy, d = dx * dx + dy * dy; if (d > fd) { fd = d; far = c; } }
        if (far < 0) break; this._releaseChunk(far); slot = this._freeSlot();
      }
      this._bakeChunk(best, slot); if (!all) { pend = true; break; }
    }
    this.pending = pend;
  }
  _bakeChunk(c, slot) {
    const map = this.world, CH = this.CH, N = this.N, cx = c % map.nc, cy = (c / map.nc) | 0, rt = this.rts[slot], g = map.ground, TK = this.tileKeys;
    const left = this.chLeft[c], top = this.chTop[c], ox = this.ox, oy = this.oy;
    rt.setPosition(left, top).clear(); rt.beginDraw();
    const i1 = Math.min(N, (cx + 1) * CH), j1 = Math.min(N, (cy + 1) * CH);
    for (let j = cy * CH; j < j1; j++) for (let i = cx * CH; i < i1; i++) {
      const v = g[j * N + i], arr = TK[v & 7], key = arr[(v >> 3) % arr.length];
      rt.batchDraw(key, ox + (i - j) * 32 - 32 - left, oy + (i + j) * 16 - top);                                // tile image ka top-left (chunk RT ke andar)
    }
    rt.endDraw(); rt.setVisible(true); this.chunkRT[c] = slot; this.rtChunk[slot] = c;
    // objects: is chunk ke har object ko pool se sprite
    const man = window.ASSET_MANIFEST.images, keys = map.keys;
    for (let k = map.chunkStart[c], e = map.chunkStart[c + 1]; k < e; k++) {
      const s = this._objGet(); if (s < 0) break;                                                               // cap (2400) -- practically kabhi nahi
      const key = keys[map.objKey[k]], m = man[key], w = map.objW[k], h = map.objH[k];
      const sx = ox + (map.objX[k] - map.objY[k]) * 32, sy = oy + (map.objX[k] + map.objY[k] + (w + h) / 2) * 16;   // footprint-centre (gx+w/2, gy+h/2)
      this.objs[s].setTexture(key).setOrigin(m.ox / m.w, m.oy / m.h).setPosition(sx + (w - h) * 16, sy).setDepth(sy + (w + h) * (GK.TILE_H / 4)).setVisible(true);
      this.objSpr[k] = s; this.objActive++;
    }
  }
  _objGet() {                                               // pool se sprite index; khaali ho to naya (cap tak)
    if (this.nObjFree > 0) return this.objFree[--this.nObjFree];
    if (this.objs.length >= 2400) return -1;
    this.objs.push(this.add.image(0, 0, 'tree_0').setVisible(false)); return this.objs.length - 1;
  }
  _releaseChunk(c) {
    const map = this.world, slot = this.chunkRT[c]; if (slot < 0) return;
    this.rts[slot].setVisible(false); this.rtChunk[slot] = -1; this.chunkRT[c] = -1;
    for (let k = map.chunkStart[c], e = map.chunkStart[c + 1]; k < e; k++) { const s = this.objSpr[k]; if (s >= 0) { this.objs[s].setVisible(false); this.objFree[this.nObjFree++] = s; this.objSpr[k] = -1; this.objActive--; } }
  }

  /* ---------- NPC render ---------- */
  _renderNpcs(alpha) {
    const sim = this.sim, ox = this.ox, oy = this.oy, C = NpcSim.C, hi = sim.hi, x0 = this.vx0 - 40, x1 = this.vx1 + 40, y0 = this.vy0 - 70, y1 = this.vy1 + 40; let vis = 0;
    const ACT = [4, 5, 6, 5];                                                                                   // act frames cycle (4 = khada, 5/6 = kaam)
    for (let i = 0; i < hi + 1 && i < C.MAXN; i++) {
      const s = this.npcSpr[i];
      if (i >= hi || !sim.alive[i]) { if (this.npcOn[i]) { s.setVisible(false); this.npcOn[i] = 0; } continue; }
      const gx = sim.px[i] + (sim.x[i] - sim.px[i]) * alpha, gy = sim.py[i] + (sim.y[i] - sim.py[i]) * alpha, sx = ox + (gx - gy) * 32, sy = oy + (gx + gy) * 16;
      this.npcSX[i] = sx; this.npcSY[i] = sy;
      if (sx < x0 || sx > x1 || sy < y0 || sy > y1) { if (this.npcOn[i]) { s.setVisible(false); this.npcOn[i] = 0; } continue; }
      const key = sim.archStyle[sim.arch[i]] * 3 + sim.vari[i];
      if (this.npcKey[i] !== key) { s.setTexture(this.npcKeys[key]); this.npcKey[i] = key; this.npcFrame[i] = -1; }
      const st = sim.state[i], a = sim.animT[i]; let col;
      if (st === C.ST_WALK || st === C.ST_PATH) col = ((a * 4) | 0) & 3;
      else if (st === C.ST_SHOP || st === C.ST_WORK) col = ACT[((a * 3) | 0) & 3];
      else if (st === C.ST_PLAY) col = ACT[((a * 5) | 0) & 3];                                                  // bachche tez kudte hain
      else if (st === C.ST_VEND) col = (a % 6) < 1.8 ? ACT[((a * 3) | 0) & 3] : 4;                              // vendor kabhi kabhi ishaara/saman dikhata hai
      else col = 4;
      const f = sim.dir[i] * 7 + col; if (this.npcFrame[i] !== f) { s.setFrame(f); this.npcFrame[i] = f; }
      s.setPosition(sx, sy).setDepth(sy + 0.5);
      if (!this.npcOn[i]) { s.setVisible(true); this.npcOn[i] = 1; }
      vis++;
    }
    this.npcVis = vis;
  }

  /* chat bubbles: sabse paas ke <=4 baat-karte NPC (chatT>0, dikh rahe) -> DOM bubble sir ke upar. Camera POST_RENDER par taaki scroll final ho. */
  _bubbles() {
    const sim = this.sim; if (!sim) return;
    const cam = this.cameras.main, z = this.zoom, cx = cam.scrollX + cam.width / 2, cy = cam.scrollY + cam.height / 2, hi = sim.hi, bi = this.bubI, bd = this.bubD, D = window.NPC_DATA.archetypes;
    let n = 0;                                                                  // n = abhi tak chune hue (<=4), bd[] ke hisaab se paas wale pehle (insertion)
    for (let i = 0; i < hi; i++) {
      if (!sim.alive[i] || sim.chatT[i] <= 0 || !this.npcOn[i]) continue;
      const dx = sim.x[i] - sim.plx, dy = sim.y[i] - sim.ply, d = dx * dx + dy * dy;
      let p; if (n < 4) p = n++; else if (d < bd[3]) p = 3; else continue;     // bhara hai: sirf agar sabse door wale se paas ho
      bi[p] = i; bd[p] = d;
      while (p > 0 && bd[p - 1] > bd[p]) { const ti = bi[p], td = bd[p]; bi[p] = bi[p - 1]; bd[p] = bd[p - 1]; bi[p - 1] = ti; bd[p - 1] = td; p--; }
    }
    for (let b = 0; b < 4; b++) {
      const e = this.bubEl[b];
      if (b < n) {
        const i = bi[b], txt = D[sim.arch[i]].chat[sim.chatLine[i]]; if (this.bubTxt[b] !== txt) { e.textContent = txt; this.bubTxt[b] = txt; }
        const bx = (this.npcSX[i] - cx) * z + cam.width / 2, by = (this.npcSY[i] - 46 - cy) * z + cam.height / 2;
        e.style.transform = `translate(${bx | 0}px,${by | 0}px) translate(-50%,-100%)`; if (!e._on) { e.classList.add('on'); e._on = true; }
      } else if (e._on) { e.classList.remove('on'); e._on = false; }
    }
  }

  /* ---------- main loop ---------- */
  update(time, delta) {
    const sim = this.sim, p = this.player, dtS = Math.min(delta, 100) / 1000, SD = NpcSim.C.SIM_DT;
    p.update(delta);
    const s = p.sprite, a = (s.x - this.ox) / 32, b = (s.y - this.oy) / 16; sim.setPlayer((a + b) / 2, (b - a) / 2);          // player ka ground pos (allocation nahi)
    this.acc += dtS; let n = 0; const t0 = performance.now();
    while (this.acc >= SD && n < 3) { sim.step(); this.acc -= SD; n++; }
    if (n === 3) this.acc = 0;                                                                                  // spiral of death se bachao
    if (n) this.simMs = this.simMs * .9 + ((performance.now() - t0) / n) * .1;
    this.frameN++;
    if (this.pending || this.frameN % 6 === 0) this._updateChunks(false); else this._viewRect();
    if (this.frameN % 15 === 0) this._updateInteract();
    this._renderNpcs(this.acc / SD); this._ambient(time);
    this.fpsAcc += delta; this.fpsN++;
    if (this.fpsAcc > 1000) { this.fps = this.fpsN * 1000 / this.fpsAcc; this.fpsAcc = 0; this.fpsN = 0; }
    if (this.frameN % 15 === 0 && this.dbg) {
      if (this.debug) {
        const g = Iso.toGround(s.x, s.y), nr = this.rtChunk.reduce((q, c) => q + (c >= 0 ? 1 : 0), 0);
        this.dbg.textContent = `tile ${g.gx.toFixed(1)}, ${g.gy.toFixed(1)}  dir ${['S','SE','E','NE','N','NW','W','SW'][p.dir]}  fps ${this.fps.toFixed(0)}\n` +
          `chunks ${nr}/${this.rts.length} (want ${this.poolWant})  objs ${this.objActive}  npc ${sim.count} (drawn ${this.npcVis})  amb ${this.amb ? this.amb.length : 0}  sim ${this.simMs.toFixed(2)}ms  chats ${sim.stat[5]}`;
      } else this.dbg.textContent = '';
    }
  }

  /* AMBIENT LIFE (NEW): villagers_animals_banners atlas se gaon ke aas-paas jaanwar + idle villagers (pooled images, <=6 per gaon, seeded). Sirf visual (sim/NPC se alag),
   * har frame sin-wobble + dheere chalte hain; walkable tile par hi (isSolid check). Complexity: O(<=36) per frame, koi allocation/destroy nahi. */
  _buildAmbient() {
    this.amb = []; if (!this.textures.exists('villagers_animals_banners')) return;
    const A = GKAtlas.man().villagers_animals_banners.frames, map = this.world, ANIM = ['cow', 'sheep', 'goat', 'pig', 'donkey', 'horse', 'dog', 'cat', 'hen_chicks', 'rooster'],
      FOLK = ['kid_boy_red', 'kid_girl_yellow', 'kid_girl_basket', 'woman_jug', 'woman_basket', 'man_elder', 'man_smith', 'man_woodcutter', 'man_monk', 'woman_flowers'];
    let s = (D_SEED() ^ 0x51ed270b) >>> 0; const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    function D_SEED() { return (window.NPC_DATA && NPC_DATA.world && NPC_DATA.world.seed) | 0; }
    map.villages.forEach(v => {
      let placed = 0, guard = 0;
      while (placed < 6 && guard++ < 80) {
        const a = rnd() * 6.2832, r = 4 + rnd() * (v.radius || 8), gx = v.cx + .5 + Math.cos(a) * r, gy = v.cy + .5 + Math.sin(a) * r;
        if (map.isSolid(gx | 0, gy | 0) || map.isSolid((gx + 1) | 0, (gy + 1) | 0)) continue;
        const name = placed < 4 ? ANIM[(rnd() * ANIM.length) | 0] : FOLK[(rnd() * FOLK.length) | 0], f = A[name]; if (!f) continue;
        const p = Iso.toScreen(gx, gy), img = this.add.image(p.x, p.y, 'villagers_animals_banners', name).setOrigin(f.ax / f.w, f.ay / f.h).setDepth(p.y).setScale(0.85);
        this.amb.push({ img, gx, gy, ph: rnd() * 6.2832, sp: 0.15 + rnd() * 0.25, rr: 0.6 + rnd() * 1.1, walk: placed < 4 }); placed++;
      }
    });
  }
  _ambient(time) {
    const amb = this.amb; if (!amb || !amb.length) return; if (!this._pt) this._pt = { x: 0, y: 0 }; const t = time / 1000, cam = this.cameras.main, wv = cam.worldView;
    for (let i = 0; i < amb.length; i++) {
      const a = amb[i], ox = a.walk ? Math.cos(t * a.sp + a.ph) * a.rr : 0, oy = a.walk ? Math.sin(t * a.sp * 0.8 + a.ph) * a.rr : 0, gx = a.gx + ox, gy = a.gy + oy, p = this._pt; p.x = this.ox + (gx - gy) * 32; p.y = this.oy + (gx + gy) * 16;   // scratch point (alloc nahi)
      if (p.x < wv.x - 80 || p.x > wv.right + 80 || p.y < wv.y - 100 || p.y > wv.bottom + 100) { if (a.img.visible) a.img.setVisible(false); continue; }
      a.img.setVisible(true).setPosition(p.x, p.y + (a.walk ? 0 : Math.abs(Math.sin(t * 1.3 + a.ph)) * -1.5)).setDepth(p.y).setFlipX(a.walk && Math.sin(t * a.sp + a.ph) > 0);
    }
  }

  /* RAM wapas: is scene ke load kiye textures + DOM bubbles.
   * FIX: pehle yahan this.cameras.main.off(...) tha -- shutdown event par cameras manager pehle hi band ho chuka hota hai (undefined) -> TypeError, cleanup beech mein ruk
   * jaata tha (textures remove nahi hote, bubble DOM duplicate). Camera ke listeners camera ke saath khud hat jaate hain; sirf global scale listener manually hatana hai. */
  _cleanup() {
    GKUI.unbindExplore(); GKUI.hideLocation();
    if (this.scale) this.scale.off('resize', this._setView, this);
    if (this.bubWrap && this.bubWrap.parentNode) this.bubWrap.parentNode.removeChild(this.bubWrap);
    (this.loadedKeys || []).forEach(k => { if (this.textures.exists(k)) this.textures.remove(k); });
    this.sim = null; this.bubEl = null; this.bubWrap = null;
  }
}
GameScene.TALK_R2 = 2.2 * 2.2;                                   // Interact range (tiles^2): yeh badlo to TALK button door se bhi dikhega
// end of GameScene.js -- pool sizes (chunk RT dynamic 6..16 = _calcPool, objects 500 -> lazy 2400, 80 NPC, 4 bubbles) _buildPools mein; chunk size map.CH (16) WorldMap config mein; near/keep margins _updateChunks mein.
