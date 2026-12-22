/* OverworldScene.js -- CAMPAIGN OVERWORLD ("The Crown Basin" 160x160 cell = 2560x2560 px): ek party-icon, tap-to-move, settlements, day/night clock.
 * KYA KARTA HAI: data/worldmap.json + .bin load karta hai (WorldNav = pure logic, src/systems/world-nav.js), baked ground chunks dikhata hai, settlement icons (civ banner) +
 *   naam, road-graph par tap-to-move, camera follow / drag-pan / pinch+wheel zoom, minimap + HUD (DOM, GKOW), settlement tap -> menu (Enter / Go / Attack / Trade / Recruit).
 *   "Enter" = existing Explore scene (GameScene) ka chhota parametrized variant us settlement ke civ-style mein; Esc/Exit se yahin wapas.
 * KAISE KAAM KARTA HAI (performance -- CLAUDE.md rules):
 *   - GROUND = 100 baked chunk PNG (256x256 px, 256 KB GPU each) lazy load (Phaser loader, max 6 in-flight); sirf dikhne wale chunks ek POOL (40 Image slots) mein; texture LRU cap 40 (~10 MB, in-flight bhi gine jaate hain).
 *     Dikhne wale chunk > 40 (bahut zoom-out) => chunk mode band, sirf OVERVIEW texture (640x640, 1.6 MB, 4 px/cell) -- overview hamesha chunks ke neeche bhi rehta hai (load hote waqt khaali nahi dikhta).
 *   - ICONS: ek CanvasTexture (9 civ-colours x 6 kinds + party, 32x32 frames, ~230 KB), 50 settlement Images + 1 party Image (pool, kabhi destroy nahi), zoom badalne par hi scale update.
 *   - LABELS: 22 Text objects ka pool, zoom + kind ke hisaab se (capital/town/castle/village), setText sirf assign badalne par. Off-screen icons/labels hide.
 *   - Route line = ek Graphics, sirf route badalne / waypoint aage badhne / ~6 frame par redraw (movement ke dauran). Night overlay + HUD + minimap = DOM (~4 Hz, change-only).
 *   - Movement: waypoint list (Float32Array 512 pairs, ek baar), speed = WorldNav.partySpeed / cell cost; clock 1 din = DAY_SEC real seconds. Koi per-frame allocation nahi.
 * WORLD SIM (Phase 2): OverworldScene.SIM = WorldSim (pure logic, src/systems/world-sim.js) -- AI parties (lords/caravans/villagers/patrols), economy, wars. Scene sirf `sim.advance(dt*ts)` chalata hai,
 *   party icons (pool 79, frames 'pb_<type>_<faction>') sim.partyXY() se interpolated draw karta hai, party tap -> info popup. Clock = sim.time (st.time sync).
 * TIME CONTROL (1C): st.ts = 0 (pause) / 1 / 2 / 4 / 8 -- clock (st.time) aur party movement dono `dt * ts` se; camera/HUD real dt se. Keys: Space = pause/resume, 1-4 = 1x/2x/4x/8x. Sirf dt use hota hai
 *   (Math.random / Date.now nahi) => same input + same dt = same result (deterministic).
 * AUTO-TRAVEL: settlement popup 'Travel here (auto)' -> party road graph par chalti rahe; map tap (ya future event hook `OverworldScene.eventHook`) par ruk jaye + speed 1x. Event hook abhi stub.
 * LOCATION NAMES: region border cross par 'Entering: <region>' toast (worldmap.json `regions` + bin owner map); Explore enter par banner (GKUI.showLocation) -- naam sab json se.
 * State (player position, time, speed) OverworldScene.S mein static -- Explore se wapas aane par wahin se chalta hai. F3 = perf overlay, Esc = main menu, C = recenter.
 * Dev: index.html#campaign@x,y,debug = seedha overworld, us cell par, perf overlay on. */
class OverworldScene extends Phaser.Scene {
  constructor() { super('OverworldScene'); }

  preload() {
    const t = this.add.text(20, 20, 'Loading Crown Basin...', { color: '#fff', fontSize: '18px' }); this.load.once('complete', () => t.destroy());
    if (!OverworldScene.D) { this.load.json('wm_camp', 'data/campaign.json'); this.load.json('wm_quests', 'data/quests.json'); }
    if (!OverworldScene.NAV) { this.load.json('wm_json', 'data/worldmap.json'); this.load.binary('wm_bin', 'data/worldmap.bin', Uint8Array); }        // data sirf pehli baar (static cache)
    this.load.image('wm_overview', 'assets/worldmap/overview.png');
  }

  create() {
    const C = OverworldScene.C; if (!OverworldScene.NAV) {
      const J = this.cache.json.get('wm_json'); let b = this.cache.binary.get('wm_bin'); if (!(b instanceof Uint8Array)) b = new Uint8Array(b);
      OverworldScene.J = J; OverworldScene.NAV = WorldNav.create(J, b);
    }
    if (!OverworldScene.D) { OverworldScene.D = this.cache.json.get('wm_camp'); OverworldScene.D.quests = this.cache.json.get('wm_quests'); }
    const nav = this.nav = OverworldScene.NAV, J = this.J = OverworldScene.J, cam = this.cameras.main, S = J.settlements.length;
    if (!OverworldScene.SIM) OverworldScene.SIM = new WorldSim(J, nav, OverworldScene.D, OverworldScene.pendingLoad ? OverworldScene.pendingLoad.seed : (OverworldScene.newSeed || 722));   /* New Campaign = random seed, Continue = save ka seed */        // seed 722 (Phase 6: New Campaign random seed); static => Explore se wapas aane par sim wahin se
    const sim = this.sim = OverworldScene.SIM; this.camp = OverworldScene.CAMP || (OverworldScene.CAMP = new Campaign(sim, window.ROSTER));   // Campaign = player trade/recruit/party (static: Explore ke baad bhi)
    if (!OverworldScene.S) {                                                    // pehli baar: Pelayo Asturia Regia (Spanish capital) se shuru
      const st = J.settlements.find(s => s.name === 'Asturia Regia') || J.settlements[0];
      OverworldScene.S = { x: st.x + .5, y: st.y + .5, time: 1 / 3, size: 30, mounted: 0.2, morale: 1, day0: 0, ts: GKMobile.settings.speed || 1, region: -1 };   // size/mounted/morale ab sim se (sim.size(0) etc.); yeh fields sirf purani compat      // time = game-days (0.333 = 08:00)
    }
    const st = this.st = OverworldScene.S;
    if (OverworldScene.pendingLoad) {                                                                  // Continue / Load: save apply (corrupt => naya sim, crash nahi)
      const pl = OverworldScene.pendingLoad; OverworldScene.pendingLoad = null;
      try { CampaignSave.apply(pl, this.sim, this.camp, st); this.loadedMsg = 'Game loaded - Day ' + (this.sim.day + 1); }
      catch (e) { const fresh = new WorldSim(J, nav, OverworldScene.D, 722); OverworldScene.SIM = this.sim = fresh; OverworldScene.CAMP = this.camp = new Campaign(fresh, window.ROSTER); this.loadedMsg = 'Save was corrupted - new campaign started'; }
    }
    this._saveDay = this.sim.day;
    const hm = /#campaign(?:@(\d+),(\d+))?(,debug)?/.exec(location.hash);
    if (hm && hm[1]) { st.x = +hm[1] + .5; st.y = +hm[2] + .5; } if (hm && hm[3]) this.perfOn = true;
    this.frameN = 0; this.fps = 0; this.fpsAcc = 0; this.fpsN = 0; this.follow = true; this.pinching = false; this.pd = null; this.dragged = false; this.mode = 1;
    // ---- movement state (preallocated) ----
    this.route = new Float32Array(C.MAXWP * 2); this.rN = 0; this.rI = 0; this.pendingEnter = -1; this.moving = false; this.facing = 1; this.routeKind = 0; this.goNode = -1; this.auto = false; this.lastTs = 1; if (this.st.region < 0) this.st.region = this.nav.ownerAt(this.st.x, this.st.y);   // region silently set (pehle toast nahi)
    // ---- ground: overview (hamesha) + chunk pool ----
    this.textures.get('wm_overview').setFilter(Phaser.Textures.FilterMode.LINEAR);
    this.add.image(0, 0, 'wm_overview').setOrigin(0, 0).setScale(C.WPX / 640).setDepth(-20);
    const NC = J.chunks; this.NC = NC; this.chSpr = []; this.chState = new Uint8Array(NC * NC); this.chSlot = new Int16Array(NC * NC).fill(-1); this.chUse = new Uint32Array(NC * NC);
    this.slotChunk = new Int16Array(C.POOL).fill(-1); this.freeSl = new Int16Array(C.POOL); this.nFree = 0; this.needBuf = new Int16Array(NC * NC); this.needD = new Float32Array(NC * NC);
    for (let i = 0; i < C.POOL; i++) { this.chSpr.push(this.add.image(0, 0, 'wm_overview').setOrigin(0, 0).setDepth(-10).setVisible(false)); this.freeSl[this.nFree++] = C.POOL - 1 - i; }
    this.inflight = 0; this.texReady = 0; this._sweepChunks();                // pichhli visit ke late-loaded chunks (leak fix)
    this.load.on(Phaser.Loader.Events.FILE_COMPLETE, this._onFile, this); this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, this._onFileErr, this);
    // ---- icons: canvas texture + pools ----
    this._makeIcons(J);
    this.setSpr = []; this.setOwn = new Int8Array(S).fill(-1); this.lblOf = new Int16Array(S).fill(-1); this.lblSet = new Int16Array(C.NLBL).fill(-1); this.lbl = [];
    for (let i = 0; i < S; i++) { const s = J.settlements[i], civ = J.civs.findIndex(c => c.id === s.civ), col = civ < 0 ? 8 : civ, row = C.KINDS.indexOf(s.kind);
      this.setSpr.push(this.add.image(s.x * 16 + 8, s.y * 16 + 8, 'wm_icons', 'k' + row + '_' + col).setOrigin(0.5, 0.85).setDepth(10)); }
    for (let i = 0; i < C.NLBL; i++) this.lbl.push(this.add.text(0, 0, '', { fontFamily: 'system-ui, "Segoe UI", Arial, sans-serif', fontSize: '13px', fontStyle: 'bold', color: '#ffffff', stroke: '#000000', strokeThickness: 3 }).setOrigin(0.5, 0).setDepth(30).setResolution(2).setVisible(false));
    this.routeG = this.add.graphics().setDepth(6);
    // hideout markers (6) + quest markers (6): pools, 2 Hz update (_markers)
    this.hSpr = []; this.qSpr = []; this.qXY = { x: 0, y: 0 }; this.evOut = new Int32Array(4);
    for (let i = 0; i < 6; i++) { this.hSpr.push(this.add.image(0, 0, 'wm_icons', 'hideout').setOrigin(0.5, 0.8).setDepth(12).setVisible(false)); this.qSpr.push(this.add.image(0, 0, 'wm_icons', 'qmark').setOrigin(0.5, 1).setDepth(25).setVisible(false)); }
    OverworldScene.eventHook = sc => { if (GKCamp.isOpen()) return null; const i = sc.camp.findEncounter(); if (i < 0) return null; GKCamp.openEncounter(sc, i); return 'Encounter!'; };   // REAL encounters (bandits / hostile lords)
    // AI party icons (pool = MAXP-1 = 79; slot i = sim party i). frame sirf badalne par; hide/show change-only
    this.pSpr = []; this.pFrame = new Int16Array(WorldSim.C.MAXP).fill(-1); this.pOn = new Uint8Array(WorldSim.C.MAXP); this.pXY = { x: 0, y: 0 };
    for (let i = 0; i < WorldSim.C.MAXP; i++) this.pSpr.push(i === 0 ? null : this.add.image(0, 0, 'wm_icons', 'pb_0_0').setOrigin(0.5, 0.85).setDepth(15).setVisible(false));
    this.party = this.add.image(st.x * 16, st.y * 16, 'wm_icons', 'party').setOrigin(0.5, 0.82).setDepth(20);
    // ---- camera ----
    const z0 = Math.min(window.innerWidth, window.innerHeight) < 600 ? 1.0 : 1.2; this.zoom = 0; cam.setBackgroundColor('#0b1626').setRoundPixels(true);
    this._setZoom(z0, true); cam.centerOn(st.x * 16, st.y * 16); this._viewRect();
    this.scale.on('resize', () => { this._viewRect(); this.dirtyChunks = true; });
    // ---- input: drag-pan / tap / wheel / pinch ----
    this.input.on('pointerdown', p => { if (this.pinching) return; this.pd = { x: p.x, y: p.y, t: performance.now() }; this.dragged = false; });
    this.input.on('pointermove', p => {
      if (!p.isDown) return; const i = this.input;
      if (i.pointer1 && i.pointer2 && i.pointer1.isDown && i.pointer2.isDown) { this.pinching = true; this.pd = null; return; }   // 2 ungli = pinch (GKMobile.attachPinch), pan nahi
      if (!this.pd) return; if (!this.dragged && Math.hypot(p.x - this.pd.x, p.y - this.pd.y) < 8) return;                       // 8 px se kam = tap maana jayega
      this.dragged = true; this.follow = false; GKOW.setFollow(false);
      cam.scrollX -= (p.x - p.prevPosition.x) / this.zoom; cam.scrollY -= (p.y - p.prevPosition.y) / this.zoom; this.dirtyChunks = true;
    });
    this.input.on('pointerup', p => {
      if (this.pinching) { if (!(this.input.pointer1 && this.input.pointer1.isDown) && !(this.input.pointer2 && this.input.pointer2.isDown)) this.pinching = false; this.pd = null; return; }
      if (this.pd && !this.dragged && performance.now() - this.pd.t < 700) this._tap(p.x, p.y); this.pd = null;
    });
    this.input.on('wheel', (p, o, dx, dy) => this._setZoom(this.zoom * (dy < 0 ? 1.15 : 1 / 1.15)));
    GKMobile.attachPinch(this, () => this.zoom, z => this._setZoom(z));
    this.input.keyboard.on('keydown-F3', e => { if (e && e.preventDefault) e.preventDefault(); this.perfOn = !this.perfOn; GKOW.setPerf(this.perfOn); });
    // FIX Phase 7 Esc bug: modal khula ho to Esc document router (ui.js -> GKCamp.escape) leta hai; yahan sirf menu. Auto-repeat ignore. Modal khula ho to Space/1-4 speed nahi badalte
    // (pehle modal ke peeche speed badal jaati thi aur close par galat speed wapas aati thi).
    const busy = e => (e && e.repeat) || GKCamp.isOpen();
    this.input.keyboard.on('keydown-ESC', e => { if (e && e.repeat) return; if (GKCamp.close()) return; if (GKOW.closeMenu()) return; GKUI.toMenu(); });
    this.input.keyboard.on('keydown-P', e => { if (!busy(e)) GKCamp.open(this, 'party', -1); });                              // P = Party screen
    this.input.keyboard.on('keydown-M', e => { if (!(e && e.repeat) && window.GKUI && GKUI.toggleSound) { GKUI.toggleSound(); GKOW.refreshSound && GKOW.refreshSound(); } });   // M = mute
    this.input.keyboard.on('keydown-SPACE', e => { if (!busy(e)) this.togglePause(); });                  // Space = pause / resume
    this.input.keyboard.on('keydown-C', () => this._recenter());                         // C = camera wapas party par
    ['ONE', 'TWO', 'THREE', 'FOUR'].forEach((k, i) => this.input.keyboard.on('keydown-' + k, e => busy(e) ? 0 : this.setSpeed(OverworldScene.C.SPEEDS[i + 1])));   // 1-4 = 1x 2x 4x 8x (SPEEDS badlo to keys ka speed badlega)
    GKMobile.onHidden(() => { this.pd = null; });
    GKOW.bind(this); GKOW.setPerf(!!this.perfOn); GKOW.setSpeed(this.st.ts); if (this.st.ts > 0) this.lastTs = this.st.ts; this._drawRoute(); this._updateChunks(); this.frameN = 0;
    GKOW.toast(this.loadedMsg || (OverworldScene.S.day0++ === 0 ? 'Tap the map to travel. Tap a town for options.' : 'Back on the map.'));
    this.events.once('shutdown', () => this._cleanup());
    if (OverworldScene.battleResult && OverworldScene.battleResult.chapter) { const br = OverworldScene.battleResult; OverworldScene.battleResult = null;   // Phase 7: story chapter (Crown Basin se launch) -- jeet = +30 renown +200 gold (badlo to reward badlega)
      if (br.win) { this.sim.addRenown(30); this.sim.pGold[0] += 200; } GKCamp.openResult(this, br.win ? { title: 'Chapter ' + br.chapter + ' won!', text: 'Word of the victory spreads across the Crown Basin. +30 renown, +200 gold.' } : { title: 'Chapter ' + br.chapter + ' lost', text: 'You can try again from the Story menu or the next milestone.' }); }
    else if (OverworldScene.battleResult) { const br = OverworldScene.battleResult; OverworldScene.battleResult = null; const res = this.camp.applyBattle(br); if (this.sim.lastDefeat && !this.sim.lastDefeat.done) { this.sim.lastDefeat.done = true; this.teleportTo(this.sim.lastDefeat.node); }
      GKCamp.openResult(this, GKCampX.resText(res, 'the enemy', 'Battle over. ')); }
    this.camp.poll(); this._drainEvents(); this._markers();   // story 'Stolen Bell' shuru mein
  }

  /* ---------- procedural icons (CanvasTexture; ek baar) ---------- */
  _makeIcons(J) {
    const C = OverworldScene.C, W = 10 * 32, H = (C.KINDS.length + 7) * 32, tex = this.textures.createCanvas('wm_icons', W, H), g = tex.context;
    const cols = J.civs.map(c => c.color).concat(['#e8e4d8', '#f1c40f']);                                  // 8 civ + neutral (index 8)
    const shade = (hex, f) => { const n = parseInt(hex.slice(1), 16), r = Math.min(255, ((n >> 16) & 255) * f) | 0, gg = Math.min(255, ((n >> 8) & 255) * f) | 0, b = Math.min(255, (n & 255) * f) | 0; return `rgb(${r},${gg},${b})`; };
    const poly = (pts, fill) => { g.beginPath(); g.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.closePath(); g.fillStyle = fill; g.fill(); g.stroke(); };
    const rect = (x, y, w, h, fill) => { g.fillStyle = fill; g.fillRect(x, y, w, h); g.strokeRect(x + .5, y + .5, w - 1, h - 1); };
    const flag = (x, y, col) => { g.beginPath(); g.moveTo(x, y + 9); g.lineTo(x, y); g.stroke(); poly([x, y, x + 8, y + 2.5, x, y + 5], col); };      // pole + pennant (civ banner)
    g.lineWidth = 1.5; g.strokeStyle = '#1a1410'; g.lineJoin = 'round';
    for (let k = 0; k < C.KINDS.length; k++) for (let c = 0; c < 10; c++) {
      const ox = c * 32, oy = k * 32, col = cols[c], kind = C.KINDS[k]; g.save(); g.translate(ox, oy);
      g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(16, 28, 11, 3.2, 0, 0, 6.3); g.fill();
      if (kind === 'village') { rect(9, 18, 13, 9, '#d9c9a2'); poly([7, 18, 24, 18, 15.5, 10], shade(col, 0.85)); rect(14, 22, 4, 5, '#5a3d24'); flag(23, 4, col); }
      else if (kind === 'town') { rect(5, 18, 11, 9, '#d9c9a2'); poly([3, 18, 18, 18, 10.5, 11], shade(col, 0.85)); rect(15, 14, 12, 13, '#cdbd96'); poly([13, 14, 29, 14, 21, 6], col); rect(19, 21, 4, 6, '#5a3d24'); flag(21, 0, col); }
      else if (kind === 'castle') { rect(8, 12, 16, 15, '#b9b4a8'); for (let i = 0; i < 3; i++) rect(8 + i * 6, 8, 4, 5, '#b9b4a8'); rect(14, 20, 5, 7, '#3a2a1c'); rect(9, 15, 3, 4, '#2a2a30'); flag(16, 0, col); }
      else if (kind === 'capital') { rect(11, 11, 10, 16, '#c8c2b4'); rect(4, 15, 8, 12, '#b9b4a8'); rect(20, 15, 8, 12, '#b9b4a8'); for (const x of [4, 12, 20, 24]) rect(x, 11, 3, 4, '#b9b4a8'); rect(14, 20, 5, 7, '#3a2a1c');
        poly([11, 11, 21, 11, 16, 5], col); flag(16, -2, '#ffd34a'); g.strokeStyle = '#ffd34a'; g.lineWidth = 2; g.beginPath(); g.arc(16, 18, 14, 0, 6.3); g.stroke(); g.lineWidth = 1.5; g.strokeStyle = '#1a1410'; }
      else if (kind === 'free_town') { g.strokeStyle = '#ffd34a'; g.lineWidth = 2; g.beginPath(); g.arc(16, 18, 12, 0, 6.3); g.stroke(); g.lineWidth = 1.5; g.strokeStyle = '#1a1410';
        rect(11, 16, 10, 10, '#d9c9a2'); poly([9, 16, 23, 16, 16, 8], '#8a8a96'); flag(23, 2, '#f2f2f2'); g.beginPath(); g.moveTo(16, 3); g.lineTo(16, 7); g.moveTo(16, 29); g.lineTo(16, 32); g.moveTo(2, 18); g.lineTo(5, 18); g.moveTo(27, 18); g.lineTo(30, 18); g.stroke(); }
      else if (kind === 'vale') { g.fillStyle = 'rgba(120,70,190,.35)'; g.beginPath(); g.arc(16, 18, 13, 0, 6.3); g.fill(); g.strokeStyle = '#2a2030'; g.lineWidth = 2.2;
        g.beginPath(); g.moveTo(16, 28); g.lineTo(16, 10); g.moveTo(16, 20); g.lineTo(9, 13); g.moveTo(16, 16); g.lineTo(23, 9); g.moveTo(16, 23); g.lineTo(22, 19); g.stroke(); g.lineWidth = 1.5; g.fillStyle = '#b48cff'; g.beginPath(); g.arc(9, 12, 2, 0, 6.3); g.arc(23, 8, 2, 0, 6.3); g.fill(); }
      g.restore(); tex.add('k' + k + '_' + c, 0, ox, oy, 32, 32);
    }
    // party icon (Pelayo): laal dhaal + sunehra cross, safed kinara; row = KINDS.length
    g.save(); g.translate(0, C.KINDS.length * 32); g.fillStyle = 'rgba(0,0,0,.4)'; g.beginPath(); g.ellipse(16, 28, 11, 3.2, 0, 0, 6.3); g.fill();
    g.lineWidth = 2; g.strokeStyle = '#f4efe0'; poly([6, 6, 26, 6, 26, 17, 16, 28, 6, 17], '#b3262e'); g.strokeStyle = '#1a1410'; g.lineWidth = 1.2; g.stroke();
    g.fillStyle = '#f1c40f'; g.fillRect(14.5, 8.5, 3, 14); g.fillRect(10, 12.5, 12, 3); g.restore(); tex.add('party', 0, 0, C.KINDS.length * 32, 32, 32);
    // party banner icons: row KINDS.length+1+type (0 lord, 1 caravan, 2 villager, 3 patrol, 4 bandit), col = faction (0..7 civ, 8 neutral, 9 player)
    const pcols = cols;
    for (let ty = 0; ty < 5; ty++) for (let c = 0; c < 10; c++) {
      const ox = c * 32, oy = (C.KINDS.length + 1 + ty) * 32, col = ty === 4 ? '#3a2222' : pcols[c]; g.save(); g.translate(ox, oy); g.lineWidth = 1.5; g.strokeStyle = '#1a1410';
      g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(14, 29, 9, 2.6, 0, 0, 6.3); g.fill();
      g.beginPath(); g.moveTo(9, 29); g.lineTo(9, 5); g.stroke(); poly([9, 5, 25, 9, 9, 15], col);                                // pole + pennant (faction banner)
      if (ty === 0) { g.fillStyle = '#ffd34a'; g.beginPath(); g.arc(17, 21, 4.5, 0, 6.3); g.fill(); g.stroke(); }                         // lord: gold crown dot
      else if (ty === 1) { rect(12, 20, 12, 7, '#8a5a2b'); g.fillStyle = '#222'; g.beginPath(); g.arc(14, 28, 2.5, 0, 6.3); g.arc(22, 28, 2.5, 0, 6.3); g.fill(); }   // caravan: cart
      else if (ty === 2) { g.fillStyle = '#d9c9a2'; g.beginPath(); g.arc(17, 24, 3.5, 0, 6.3); g.fill(); g.stroke(); }                   // villagers: chhota dot
      else if (ty === 3) { poly([12, 18, 24, 18, 24, 25, 18, 30, 12, 25], '#c9c9d2'); }                                                    // patrol: shield
      else { g.strokeStyle = '#ff5a4a'; g.lineWidth = 2.4; g.beginPath(); g.moveTo(12, 19); g.lineTo(24, 29); g.moveTo(24, 19); g.lineTo(12, 29); g.stroke(); }   // bandit: laal X
      g.restore(); tex.add('pb_' + ty + '_' + c, 0, ox, oy, 32, 32);
    }
    // hideout (tent + laal jhanda) aur quest marker (sunehra '!')
    { const oy = (C.KINDS.length + 6) * 32; g.save(); g.translate(0, oy); g.lineWidth = 1.5; g.strokeStyle = '#1a1410'; g.fillStyle = 'rgba(0,0,0,.35)'; g.beginPath(); g.ellipse(16, 28, 11, 3.2, 0, 0, 6.3); g.fill();
      poly([5, 27, 16, 9, 27, 27], '#6b4a2e'); poly([12, 27, 16, 17, 20, 27], '#2a1a12'); g.beginPath(); g.moveTo(16, 9); g.lineTo(16, 2); g.stroke(); poly([16, 2, 25, 4.5, 16, 7], '#d63a2a'); g.restore(); tex.add('hideout', 0, 0, oy, 32, 32);
      g.save(); g.translate(32, oy); g.lineWidth = 2; g.strokeStyle = '#3a2a00'; g.fillStyle = '#ffd34a'; g.beginPath(); g.moveTo(16, 1); g.lineTo(28, 14); g.lineTo(16, 27); g.lineTo(4, 14); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = '#3a2a00'; g.fillRect(14.5, 7, 3, 9); g.fillRect(14.5, 18.5, 3, 3); g.restore(); tex.add('qmark', 0, 32, oy, 32, 32); }
    tex.refresh(); tex.setFilter(Phaser.Textures.FilterMode.LINEAR);
  }

  /* ---------- zoom / view ---------- */
  _setZoom(z, force) {
    const C = OverworldScene.C; z = Math.max(C.ZMIN, Math.min(C.ZMAX, z)); if (!force && Math.abs(z - this.zoom) < 0.004) return;
    this.zoom = z; this.cameras.main.setZoom(z); const sc = Math.max(0.5, Math.min(3.2, 0.95 / z));
    for (let i = 0; i < this.setSpr.length; i++) this.setSpr[i].setScale(sc); this.party.setScale(sc * 1.05); this.iconSc = sc;
    this.dirtyChunks = true; this.dirtyRoute = true; this._viewRect();
  }
  _viewRect() {                                                // camera ka dikhne wala hissa (world px) -- allocation nahi
    const cam = this.cameras.main, hw = cam.width / (2 * this.zoom), hh = cam.height / (2 * this.zoom), cx = cam.scrollX + cam.width / 2, cy = cam.scrollY + cam.height / 2;
    this.vx0 = cx - hw; this.vx1 = cx + hw; this.vy0 = cy - hh; this.vy1 = cy + hh; this.vcx = cx; this.vcy = cy;
  }
  _recenter() { this.follow = true; GKOW.setFollow(true); }
  centerOnCell(x, y) { this.follow = false; GKOW.setFollow(false); this.cameras.main.centerOn(x * 16, y * 16); this.dirtyChunks = true; }   // minimap tap

  /* ---------- chunk streaming ---------- */
  _onFile(key) {
    if (key.charCodeAt(0) !== 119 || !key.startsWith('wmc_')) return; const p = key.split('_'), c = (+p[2]) * this.NC + (+p[1]);
    if (this.chState[c] !== 1) { if (this.textures.exists(key)) this.textures.remove(key); return; }   // anjaan/purana load -- rakho mat
    this.chState[c] = 2; this.inflight--; this.texReady++; this.dirtyChunks = true; this._trim();
  }
  _onFileErr(file) { const key = file.key; if (!key || !key.startsWith('wmc_')) return; const p = key.split("_"), c = (+p[2]) * this.NC + (+p[1]); if (this.chState[c] !== 1) return; this.chState[c] = 3; this.inflight--; }   // 3 = fail (is session mein dobara nahi)
  /* FIX Phase 7 (chunk leak): texture pehle se ho (pichhli scene ka in-flight load baad mein pura hua) to loader FILE_COMPLETE nahi deta tha => chunk 'loading' mein atak jaata
   * aur texture kabhi remove nahi hota. Ab: exists => seedha ready. Load se pehle resident (ready + in-flight) <= TEXMAX (_evictOne). */
  _loadChunk(c) {
    const NC = this.NC, cx = c % NC, cy = (c / NC) | 0, key = 'wmc_' + cx + '_' + cy;
    if (this.textures.exists(key)) { this.chState[c] = 2; this.texReady++; this.dirtyChunks = true; return; }
    this.chState[c] = 1; this.inflight++;
    this.load.image('wmc_' + cx + '_' + cy, this.J.files.chunk.replace('{x}', cx).replace('{y}', cy)); if (!this.load.isLoading()) this.load.start();
  }
  _releaseSlot(slot) { const c = this.slotChunk[slot]; if (c < 0) return; this.chSpr[slot].setVisible(false); this.chSlot[c] = -1; this.slotChunk[slot] = -1; this.freeSl[this.nFree++] = slot; }
  /* har ~4 frame (ya camera/zoom badle): dikhne wale chunks gino. > POOL => overview mode. Warna nazdeek-pehle: ready -> slot, nahi to load (max MAXLOAD in-flight). Texture LRU cap. */
  _updateChunks() {
    const C = OverworldScene.C, NC = this.NC, M = 32; this._viewRect(); this.dirtyChunks = false;
    const x0 = Math.max(0, Math.floor((this.vx0 - M) / C.CHP)), x1 = Math.min(NC - 1, Math.floor((this.vx1 + M) / C.CHP)), y0 = Math.max(0, Math.floor((this.vy0 - M) / C.CHP)), y1 = Math.min(NC - 1, Math.floor((this.vy1 + M) / C.CHP));
    const need = Math.max(0, x1 - x0 + 1) * Math.max(0, y1 - y0 + 1); this.needN = need;
    if (need > C.POOL) { this.mode = 0; for (let s = 0; s < C.POOL; s++) this._releaseSlot(s); this._trim(); return; }   // overview: slots free, cap phir bhi
    this.mode = 1;
    for (let s = 0; s < C.POOL; s++) { const c = this.slotChunk[s]; if (c < 0) continue; const cx = c % NC, cy = (c / NC) | 0; if (cx < x0 - 1 || cx > x1 + 1 || cy < y0 - 1 || cy > y1 + 1) this._releaseSlot(s); }
    let n = 0;                                                                   // needBuf: nazdeek-pehle (insertion sort, <=40)
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      const dx = cx * C.CHP + 128 - this.vcx, dy = cy * C.CHP + 128 - this.vcy, d = dx * dx + dy * dy; let p = n++;
      while (p > 0 && this.needD[p - 1] > d) { this.needD[p] = this.needD[p - 1]; this.needBuf[p] = this.needBuf[p - 1]; p--; } this.needD[p] = d; this.needBuf[p] = cy * NC + cx;
    }
    for (let i = 0; i < n; i++) {
      const c = this.needBuf[i]; this.chUse[c] = this.frameN; if (this.chSlot[c] >= 0) continue; const st = this.chState[c];
      if (st === 2 && this.nFree > 0) { const s = this.freeSl[--this.nFree], cx = c % NC, cy = (c / NC) | 0; this.chSpr[s].setTexture('wmc_' + cx + '_' + cy).setPosition(cx * C.CHP, cy * C.CHP).setVisible(true); this.chSlot[c] = s; this.slotChunk[s] = c; }
      else if (st === 0 && this.inflight < C.MAXLOAD && (this.texReady + this.inflight < C.TEXMAX || this._evictOne())) this._loadChunk(c);   // FIX Phase 7: cap PEHLE (pehle load ke baad trim => 1-6 extra)
    }
    this._trim();
  }
  /* LRU: slot-less sabse purana ready texture hatao. O(NC*NC = 100) -- sirf event/4-frame par. Return false agar kuch hata nahi sake (sab slot mein). */
  _evictOne() {
    const NC = this.NC; let b = -1, bu = 4294967295; for (let c = 0; c < NC * NC; c++) if (this.chState[c] === 2 && this.chSlot[c] < 0 && this.chUse[c] < bu) { bu = this.chUse[c]; b = c; }
    if (b < 0) return false; this.textures.remove('wmc_' + (b % NC) + '_' + ((b / NC) | 0)); this.chState[b] = 0; this.texReady--; return true;
  }
  _trim() { const C = OverworldScene.C; while (this.texReady + this.inflight > C.TEXMAX && this._evictOne()) { /* evict */ } }   // hard cap: ready + in-flight <= TEXMAX (40)
  /* scene start/shutdown par bache hue chunk textures (pichhla in-flight load jo baad mein aaya) hatao -- 100 exists() checks, ek baar */
  _sweepChunks() { const NC = this.J.chunks; for (let cy = 0; cy < NC; cy++) for (let cx = 0; cx < NC; cx++) { const k = 'wmc_' + cx + '_' + cy; if (this.textures.exists(k)) this.textures.remove(k); } }

  /* ---------- input: tap ---------- */
  _tap(sx, sy) {
    if (this.auto && this.moving) { this._interrupt('Auto-travel stopped'); return; }   // auto-travel mein koi bhi tap = ruk jao (+ speed 1x)
    const cam = this.cameras.main, z = this.zoom, wx = this.vcx + (sx - cam.width / 2) / z, wy = this.vcy + (sy - cam.height / 2) / z, J = this.J;
    let pb = -1; const sim = this.sim, xy = this.pXY; let bd = (24 / z) * (24 / z);                  // AI party hit radius 24 screen px -- pehle CHALTI parties (settlement par khadi party = settlement tap)
    for (let i = 1; i < WorldSim.C.MAXP; i++) if (this.pOn[i] && sim.pState[i] === 1) { sim.partyXY(i, xy); const dx = xy.x * 16 - wx, dy = xy.y * 16 - 4 - wy, d = dx * dx + dy * dy; if (d < bd) { bd = d; pb = i; } }
    if (pb >= 0) { GKOW.showParty(sim.partyInfo(pb)); return; }
    let best = -1; bd = (28 / z) * (28 / z);                                     // settlement hit radius = 28 screen px
    for (let i = 0; i < J.settlements.length; i++) { const s = J.settlements[i], dx = s.x * 16 + 8 - wx, dy = s.y * 16 + 4 - wy, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = i; } }
    if (best >= 0) { this._openMenu(best); return; }
    { const sm = this.sim; let hb = -1; bd = (26 / z) * (26 / z); for (let h = 0; h < sm.nH; h++) if (sm.hSeen[h] && sm.hAlive[h]) { const dx = sm.hX[h] * 16 - wx, dy = sm.hY[h] * 16 - 4 - wy, d = dx * dx + dy * dy; if (d < bd) { bd = d; hb = h; } } if (hb >= 0) { GKCamp.openHideout(this, hb); return; } }
    GKOW.closeMenu(); this._order(wx / 16, wy / 16, -1);
  }
  /* travel order: route nikalo (nav.route), waypoints set. targetNode>=0 = settlement par. Return true agar mila. */
  _order(tx, ty, node, auto) {
    const st = this.st, n = this.nav.route(st.x, st.y, tx, ty, node, this.route);
    if (n < 2) { GKOW.toast(node >= 0 ? 'No route there' : 'Cannot travel there'); return false; }
    this.rN = n; this.rI = 1; this.moving = true; this.goNode = node; this.auto = !!auto; if (this.sim.siege) { this.sim.cancelSiege(); GKOW.toast('Siege lifted'); } this.routeKind = this.nav.lastKind; this.follow = true; GKOW.setFollow(true); this._drawRoute(); GKMobile.vibrate(10); return true;
  }
  _openMenu(id) {
    const st = this.st, s = this.J.settlements[id], civ = this.J.civs.find(c => c.id === s.civ), near = Math.hypot(this.nav.sx[id] - st.x, this.nav.sy[id] - st.y) < 2.2;
    let eta = 0; if (!near) { const n = this.nav.route(st.x, st.y, 0, 0, id, this.tmpRoute || (this.tmpRoute = new Float32Array(OverworldScene.C.MAXWP * 2))); eta = n >= 2 ? this.nav.lastCost / this._speed() / OverworldScene.C.DAY_SEC : -1; }
    GKOW.showSettlement({ id, name: s.name, civ: civ ? civ.name : 'Neutral', kind: this.J.kindNames[s.kind], color: civ ? civ.color : '#e8e4d8', near, eta, offer: this.sim.oType[id] >= 0 });
  }
  /* menu actions (GKOW se). Trade/Recruit/Attack abhi stub (Phase 3/5). */
  action(act, id) {
    const s = this.J.settlements[id];
    if (act === 'enter') { if (Math.hypot(this.nav.sx[id] - this.st.x, this.nav.sy[id] - this.st.y) < 2.2) this._enter(id); else if (this._order(0, 0, id)) this.pendingEnter = id; }
    else if (act === 'go') { this.pendingEnter = -1; this._order(0, 0, id); }
    else if (act === 'auto') { this.pendingEnter = -1; if (this._order(0, 0, id, true)) GKOW.toast('Auto-travel to ' + s.name + ' \u2014 tap the map to stop'); }
    else if (act === 'trade' || act === 'recruit') {
      if (Math.hypot(this.nav.sx[id] - this.st.x, this.nav.sy[id] - this.st.y) >= 2.2) { GKOW.toast('Travel to ' + s.name + ' first'); return; }          // market/tavern ke liye gaon ke paas hona zaroori
      GKCamp.open(this, act, id);
    } else if (act === 'attack') {
      if (this.sim.siege && this.sim.siege.s === id) { GKCamp.openSiege(this, id); return; }
      if (this.sim.sOwner[id] === this.sim.plFac || this.sim.sOwner[id] === 9 && this.sim.plFac === 9) { GKOW.toast(s.name + ' is yours already'); return; }
      if (!this.sim.canAttack(id)) { GKOW.toast('Travel next to ' + s.name + ' to attack it'); return; }
      GKCamp.openSiege(this, id);
    }
  }
  _enter(id) {
    const s = this.J.settlements[id], k = s.kind, town = (k === 'capital' || k === 'town' || k === 'free_town'), civ = s.civ === 'neutral' ? (k === 'vale' ? 'english' : 'roman') : s.civ;   // neutral: Crossing = roman style, Hollow Vale = english
    this.pendingEnter = -1; this.moving = false; this.rN = this.rI = 0; GKOW.unbind();
    const J = this.J, cj = J.civs.find(c => c.id === s.civ), kn = J.kindNames[s.kind], rg = J.regions[this.nav.ownerAt(s.x, s.y)], rn = rg ? rg.name : '';   // naam sab json se (hardcode nahi)
    const label = { title: s.name + ' \u2014 ' + kn, sub: (cj ? cj.name : 'Neutral') + (rn ? ' \u00b7 ' + rn : ''), short: s.name + ' \u00b7 ' + kn };
    this.scene.start('GameScene', { ret: 'OverworldScene', label, settlement: { civ, kind: town ? 'town' : 'village', seed: 20260 + id * 977, name: s.name } });
  }

  /* ---------- save / load (Phase 6) ---------- */
  autosave() { return this.saveTo('auto'); }
  saveTo(slot) { try { return CampaignSave.write(slot, CampaignSave.make(this.sim, this.camp, this.st), this.sim); } catch (e) { return { ok: false, msg: 'Save failed' }; } }
  /* ---------- Phase 5 helpers ---------- */
  toast(m) { GKOW.toast(m); }
  toastSiege() { GKOW.toast('Siege begun \u2014 stay next to the walls for 3 days'); }
  teleportTo(node) { const st = this.st; st.x = this.nav.sx[node]; st.y = this.nav.sy[node]; this.sim.setPlayer(st.x, st.y); this.moving = false; this.rN = this.rI = 0; this.auto = false; this.dirtyRoute = true; this.follow = true; GKOW.setFollow(true); this.cameras.main.centerOn(st.x * 16, st.y * 16); }
  /* "Fight": existing BattleScene (battle-sim) 2-team skirmish; wapas aane par OverworldScene.create battleResult apply karta hai */
  startSkirmish(i) { const cfg = this.camp.skirmishCfg(i); GKOW.unbind(); this.scene.start('BattleScene', cfg); }
  /* sim events jo phase 5 ke hain (capture / siege result / story / defeat) -> toast text ya modal; ''= kuch nahi */
  _event5(t, o) {
    const C = WorldSim.C, sim = this.sim, nm = s => this.J.settlements[s].name;
    if (t === C.EV_STORY) { if (!GKCamp.isOpen()) GKCamp.openStory(this, o[1]); else this.storyQ = o[1]; return ''; }
    if (t === C.EV_CAPTURE) {
      if (o[2] & 512) { const r = sim.siegeResult; if (r && !GKCamp.isOpen()) { GKCamp.openResult(this, r.win ? { title: 'The walls fall!', text: nm(o[1]) + ' surrenders. Lost ' + r.lossA + ' men, +' + r.renown + ' renown.' } : { title: 'The siege fails', text: 'The defenders held. You lost ' + r.lossA + ' men. ' + (r.penalty || '') }); } return ''; }
      if (o[2] & 256) return nm(o[1]) + ' has rebelled against its owner!';
      return nm(o[1]) + ' was taken by ' + sim.factionName(o[2]);
    }
    if (t === C.EV_DEFEAT) return '';
    if (t === C.EV_PRISON) { const who = sim.partyName(o[1]);                                    // Phase 7: lord capture / release
      if (o[2] & 256) return (o[2] & 255) === 3 ? who + ' escaped from your prison!' : who + ' is free again.';
      return o[2] === 9 ? 'You captured ' + who + '! (Party screen: ransom or release)' : who + ' was taken prisoner by ' + sim.factionName(o[2]); }
    return '';
  }
  /* ---------- time control (1C) ---------- */
  setSpeed(n) { this.st.ts = n; if (n > 0) this.lastTs = n; GKOW.setSpeed(n); GKOW.update(this); }   // update = HUD text turant (4 Hz ka intezaar nahi)          // n = 0 (pause) / 1 / 2 / 4 / 8
  togglePause() { this.setSpeed(this.st.ts > 0 ? 0 : (this.lastTs || 1)); }
  /* travel rok do (tap / event). speed > 1x ho to 1x par; pause ho to pause hi rahe. reason = toast text. */
  _interrupt(reason) {
    this.moving = false; this.auto = false; this.rN = this.rI = 0; this.goNode = -1; this.pendingEnter = -1; this.dirtyRoute = true;
    if (this.st.ts > 1) this.setSpeed(1); GKOW.toast(reason); GKMobile.vibrate(20);
  }
  /* EVENT HOOK (stub): OverworldScene.eventHook = (scene) => reason | null. Phase 2/4/5 mein world-sim yahan party/bandit encounter dega; reason mila to
   * chalti party ruk jati hai aur speed 1x ho jaati hai. Abhi null (koi event nahi). ~6 Hz poll, sirf chalte waqt. */
  _pollEvents() { const h = OverworldScene.eventHook; if (!h) return; const ev = h(this); if (ev && this.moving) this._interrupt(ev); }   // hook ab hamesha poll hota hai (khade party par bhi encounter)
  /* region border: owner-map (bin) se; badla to 'Entering: <region>' toast 2 s (naam = worldmap.json regions). Sea (255) ignore. */
  _checkRegion() {
    const st = this.st, r = this.nav.ownerAt(st.x, st.y); if (r === st.region || r > 9) return;
    st.region = r; GKOW.toast('Entering: ' + this.J.regions[r].name, 2000);
  }

  /* ---------- clock / speed ---------- */
  _speed() { const sm = this.sim; return WorldNav.partySpeed(sm.size(0), sm.pMount[0] / 100, sm.isNight(), 0.8 + 0.4 * sm.pMorale[0] / 100); }   // cells/s (terrain cost alag, update mein)
  _drawRoute() {
    const g = this.routeG, z = this.zoom, R = this.route; g.clear(); this.dirtyRoute = false; if (!this.moving || this.rI >= this.rN) return;
    g.lineStyle(Math.max(2, 3.2 / z), 0xffe08a, 0.9); g.beginPath(); g.moveTo(this.st.x * 16, this.st.y * 16);
    for (let i = this.rI; i < this.rN; i++) g.lineTo(R[2 * i] * 16, R[2 * i + 1] * 16); g.strokePath();
    g.fillStyle(0xffe08a, 1); g.fillCircle(R[2 * this.rN - 2] * 16, R[2 * this.rN - 1] * 16, Math.max(3, 5 / z));
  }

  /* ---------- main loop ---------- */
  update(time, delta) {
    const C = OverworldScene.C, st = this.st, nav = this.nav, cam = this.cameras.main, dt = Math.min(delta, 100) / 1000, sdt = dt * st.ts; this.frameN++;       // dt = real (camera/HUD), sdt = game time (time control 0/1/2/4/8x)
    this.sim.advance(sdt); st.time = this.sim.time;                             // world sim (10 Hz fixed step) + clock: 1 din = 100 s @1x (sdt = game seconds)
    if (this.moving) {
      let rem = this._speed() * sdt / Math.max(0.5, nav.cost(st.x, st.y)), R = this.route;   // sdt: pause (0) mein party bhi ruki
      while (rem > 0 && this.rI < this.rN) {
        const tx = R[2 * this.rI], ty = R[2 * this.rI + 1], dx = tx - st.x, dy = ty - st.y, d = Math.hypot(dx, dy);
        if (dx > 0.01) this.facing = 1; else if (dx < -0.01) this.facing = -1;
        if (d <= rem) { st.x = tx; st.y = ty; rem -= d; this.rI++; this.dirtyRoute = true; } else { st.x += dx / d * rem; st.y += dy / d * rem; rem = 0; }
      }
      if (this.rI >= this.rN) {                                                 // pahunch gaye
        this.moving = false; this.auto = false; this.rN = this.rI = 0; this.dirtyRoute = true; const id = this.pendingEnter, near = nav.nearestSettlement(st.x, st.y, 1.2);
        if (id >= 0 && near === id) { this._enter(id); return; } this.pendingEnter = -1; if (this.goNode >= 0 && near === this.goNode) { this._openMenu(near); GKMobile.vibrate(15); } this.goNode = -1;   // sirf settlement-order par menu (khuli zameen par nahi)
      } else if (this.frameN % 6 === 0) this.dirtyRoute = true;
    }
    if (this.frameN % 3 === 0) this._pollEvents(); if (this.storyQ !== undefined && !GKCamp.isOpen()) { const k = this.storyQ; this.storyQ = undefined; GKCamp.openStory(this, k); } if (this.frameN % 10 === 0) this._checkRegion();
    this.sim.setPlayer(st.x, st.y);
    this.party.setPosition(st.x * 16, st.y * 16).setFlipX(this.facing < 0).setDepth(20);
    if (this.follow) { const k = 1 - Math.exp(-dt * 7); cam.scrollX += (st.x * 16 - cam.width / 2 - cam.scrollX) * k; cam.scrollY += (st.y * 16 - cam.height / 2 - cam.scrollY) * k; this.dirtyChunks = true; }
    cam.scrollX = Math.max(-cam.width / 2, Math.min(C.WPX - cam.width / 2, cam.scrollX)); cam.scrollY = Math.max(-cam.height / 2, Math.min(C.WPX - cam.height / 2, cam.scrollY));
    this._viewRect();
    if (this.dirtyRoute) this._drawRoute();
    if (this.dirtyChunks && this.frameN % 3 === 0 || this.frameN % 20 === 0) this._updateChunks();
    this._icons(); this._parties();
    this.fpsAcc += delta; this.fpsN++; if (this.fpsAcc > 1000) { this.fps = this.fpsN * 1000 / this.fpsAcc; this.fpsAcc = 0; this.fpsN = 0; }
    if (this.frameN % 15 === 0) GKOW.update(this);
    if (this.frameN % 30 === 0) { this.camp.poll(); this._drainEvents(); this._markers(); GKOW.tipTick(this); }
    if (this.sim.day !== this._saveDay) { this._saveDay = this.sim.day; this.autosave(); }                                      // AUTOSAVE har game-din (~100 s @1x)                                      // ~2 Hz: quest proximity, hideout discovery, events, markers
  }

  /* settlement icons + labels: off-screen hide; label rules (zoom): z<0.45 capital/free_town; <0.8 + town/castle/vale; baaki sab. Village icon z<0.3 par chhupa. */
  _icons() {
    const C = OverworldScene.C, J = this.J, z = this.zoom, m = 40 / z, x0 = this.vx0 - m, x1 = this.vx1 + m, y0 = this.vy0 - m, y1 = this.vy1 + m, sc = this.iconSc; let vis = 0, lv = 0;
    for (let i = 0; i < J.settlements.length; i++) {
      const s = J.settlements[i], px = s.x * 16 + 8, py = s.y * 16 + 8, spr = this.setSpr[i], big = (s.kind !== 'village'), on = px > x0 && px < x1 && py > y0 && py < y1 && (big || z >= 0.3);
      if (spr.visible !== on) spr.setVisible(on); if (on) vis++;
      const rank = (s.kind === 'capital' || s.kind === 'free_town') ? 0 : (big ? 1 : 2), want = on && (z >= 0.8 || (z >= 0.45 && rank <= 1) || rank === 0), ls = this.lblOf[i];
      if (want) {
        let k = ls; if (k < 0) { for (let q = 0; q < C.NLBL; q++) if (this.lblSet[q] < 0) { k = q; break; } if (k < 0) continue; this.lblOf[i] = k; this.lblSet[k] = i; this.lbl[k].setText(s.name); }
        const t = this.lbl[k]; if (!t.visible) t.setVisible(true); t.setPosition(px, py + 3 / z + 2).setScale(Math.max(0.35, Math.min(4.5, 0.9 / z))); lv++;
      } else if (ls >= 0) { this.lbl[ls].setVisible(false); this.lblSet[ls] = -1; this.lblOf[i] = -1; }
    }
    this.iconVis = vis; this.lblVis = lv;
  }

  /* AI party icons: sim.partyXY (interpolated) -> pool sprite; off-screen hide; z<0.35 par sirf lords. Frame change-only. */
  _parties() {
    const sim = this.sim, z = this.zoom, m = 30 / z, x0 = this.vx0 - m, x1 = this.vx1 + m, y0 = this.vy0 - m, y1 = this.vy1 + m, sc = this.iconSc * 0.62, xy = this.pXY; let vis = 0;
    for (let i = 1; i < WorldSim.C.MAXP; i++) {
      const spr = this.pSpr[i];
      if (!sim.pAlive[i] || (sim.pHeld && sim.pHeld[i] >= 0)) { if (this.pOn[i]) { spr.setVisible(false); this.pOn[i] = 0; } continue; }
      sim.partyXY(i, xy); const px = xy.x * 16, py = xy.y * 16, on = px > x0 && px < x1 && py > y0 && py < y1 && (z >= 0.35 || sim.pType[i] === 0);
      if (!on) { if (this.pOn[i]) { spr.setVisible(false); this.pOn[i] = 0; } continue; }
      const f = sim.pType[i] * 16 + sim.pFac[i]; if (this.pFrame[i] !== f) { spr.setFrame('pb_' + sim.pType[i] + '_' + sim.pFac[i]); this.pFrame[i] = f; }
      spr.setPosition(px, py).setScale(sc); if (!this.pOn[i]) { spr.setVisible(true); this.pOn[i] = 1; } vis++;
    }
    this.partyVis = vis;
  }

  /* hideout + quest markers (pool): sim se position, off-screen hide. 2 Hz. */
  _markers() {
    const sim = this.sim, sc = this.iconSc, o = this.qXY;
    for (let i = 0; i < this.setSpr.length; i++) if (this.setOwn[i] !== sim.sOwner[i]) { this.setOwn[i] = sim.sOwner[i]; this.setSpr[i].setFrame('k' + OverworldScene.C.KINDS.indexOf(this.J.settlements[i].kind) + '_' + sim.sOwner[i]); }   // capture/rebellion => icon ka rang badle
    for (let h = 0; h < 6; h++) { const on = h < sim.nH && sim.hSeen[h] && sim.hAlive[h], s = this.hSpr[h]; if (on) { s.setPosition(sim.hX[h] * 16, sim.hY[h] * 16).setScale(sc * 0.8); if (!s.visible) s.setVisible(true); } else if (s.visible) s.setVisible(false); }
    for (let q = 0; q < 6; q++) { const s = this.qSpr[q], on = sim.qType[q] >= 0 && sim.questTarget(q, o); if (on) { s.setPosition(o.x * 16, o.y * 16 - 10 / this.zoom).setScale(sc * 0.75); if (!s.visible) s.setVisible(true); } else if (s.visible) s.setVisible(false); }
  }
  /* sim events (ring buffer) -> toasts / modals. Ek drain mein sirf aakhri toast dikhta hai. */
  _drainEvents() {
    const sim = this.sim, o = this.evOut, C = WorldSim.C; let msg = '';
    while (sim.popEvent(o)) {
      const t = o[0];
      if (t === C.EV_WAR) msg = 'War: ' + sim.factionName(o[1]) + ' vs ' + sim.factionName(o[2]); else if (t === C.EV_PEACE) msg = 'Peace: ' + sim.factionName(o[1]) + ' and ' + sim.factionName(o[2]);
      else if (t === C.EV_QUEST) msg = o[1] === 1 ? 'Quest complete! Reward paid.' : (o[1] === 2 ? 'Quest failed.' : 'Your renown grows: clan tier ' + (o[1] - 100) + ' (bigger party allowed)');
      else if (t === C.EV_CLEAR) msg = 'Bandit hideout cleared!';
      else if (t === C.EV_DEFEND) { if (!GKCamp.isOpen()) { GKCamp.openDefend(this); msg = 'Looters are raiding ' + this.J.settlements[o[1]].name + '!'; } }
      else if (this._event5) { const m5 = this._event5(t, o); if (m5) msg = m5; }
    }
    if (msg) GKOW.toast(msg, 2600);
  }

  _cleanup() {
    if (this.sim && !this._noSave) this.saveTo('auto');                                                    // scene chhodte waqt (Explore/menu/battle) autosave
    GKOW.unbind(); this.load.off(Phaser.Loader.Events.FILE_COMPLETE, this._onFile, this); this.load.off(Phaser.Loader.Events.FILE_LOAD_ERROR, this._onFileErr, this);
    this._sweepChunks(); this.texReady = 0; this.inflight = 0;                     // FIX Phase 7: ready + in-flight dono (pehle sirf state 2 => 1-2 chunk leak)
    ['wm_overview', 'wm_icons'].forEach(k => { if (this.textures.exists(k)) this.textures.remove(k); });
  }
}
OverworldScene.C = { WPX: 2560, CHP: 256, POOL: 40, TEXMAX: 40, MAXLOAD: 6, NLBL: 22, MAXWP: 512, DAY_SEC: 100, ZMIN: 0.2, ZMAX: 2.5, SPEEDS: [0, 1, 2, 4, 8],       // POOL/TEXMAX = chunk memory (40 slot, 40 x 256 KB = 10 MB hard max incl. in-flight; TEXMAX badhao to zoom-back par kam reload, zyada VRAM); DAY_SEC = 1 game-day real seconds
  KINDS: ['village', 'town', 'castle', 'capital', 'free_town', 'vale'] };
OverworldScene.eventHook = null;                                                // future: (scene) => 'Bandits ahead!' | null (auto-travel/chalti party rokne ke liye)
OverworldScene.CAMP = null; OverworldScene.pendingLoad = null; OverworldScene.newSeed = 0; OverworldScene.battleResult = null; OverworldScene.NAV = null; OverworldScene.J = null; OverworldScene.S = null; OverworldScene.D = null; OverworldScene.SIM = null;      // static: data + player state Explore se wapas aane par bhi bachta hai
// end of OverworldScene.js -- caps: chunk POOL 40 / TEXMAX 40, labels 22, route 512 wp, party 1. Phase 2: world-sim parties yahin icon pool se (MAXP 80) draw honge. Day length = C.DAY_SEC.
// Update Phase 7: chunk LRU hard cap 40 (ready + in-flight, evict before load, sweep on start/shutdown -- 1-2 chunk leak fix), Esc/Space/1-4 guards, M mute, chapter battleResult, lord-prison toasts, held lords hidden.
