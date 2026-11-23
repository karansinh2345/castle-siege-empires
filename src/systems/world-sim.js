/* world-sim.js -- CAMPAIGN WORLD SIM (pure logic: na Phaser, na DOM, na Math.random/Date.now -> Node mein test: tools/bench-world.js).
 * KYA KARTA HAI: "Crown Basin" ki jeeti-jaagti duniya: 50 settlements (population, prosperity, loyalty, militia, garrison, hearth, 6-goods stock/demand/price),
 *   AI parties (12 lords, caravans, villager parties, patrols), wages + morale + desertion, faction relations + war/peace, raids, events ring-buffer, daily tick.
 * KAISE KAAM KARTA HAI:
 *   - FIXED STEP 10 Hz (STEP_DT = 0.1 game-second); 1 game-day = DAY_STEPS (1000) steps = 100 s @1x. advance(dtGame) accumulator se steps chalata hai (scene dt*timeScale deta hai
 *     => pause/1x-8x ke saath sim bhi scale). Day boundary par onNewDay() (economy, wages, spawns, wars, bandits) -- fixed order = deterministic.
 *   - Party movement 2 Hz (har party har PARTY_EVERY=5 step par, id-stagger (i+stepN)%5) road-graph next-hop table (WorldNav nxt/edgeOf) par. Render pT (last update time) ke
 *     hisaab se prev->cur interpolate karta hai (smooth on-screen), off-screen ko extra kharch nahi. Sim camera se INDEPENDENT hai (determinism).
 *   - SoA typed arrays (MAXP = 80 parties + free list, S <= 56 settlements): hot path mein koi allocation nahi. RNG = mulberry32(seed) -- sirf this.rng().
 *   - Faction ids: 0..7 = civs (worldmap.json civs order), 8 = neutral, 9 = player kingdom. Party slot 0 = PLAYER (scene position set karta hai; wages/morale yahi code).
 * COMPLEXITY: step = O(MAXP/5) movement; day = O(S*6 + MAXP + S) ~ <1500 ops. SPACE: ~60 KB typed arrays. Caps: MAXP 80, lords 12, caravans 16, villagers 20, patrols 8.
 * Tuning knobs: C (constants) + data/campaign.json (goods, wages, tier weights). Phase 4/5 ke bandits/capture/battle isi file ke neeche (marked sections). */
(function (root) {
  'use strict';
  const WN = root.WorldNav || (typeof require !== 'undefined' ? require('./world-nav.js').WorldNav : null);
  const C = { MAXP: 80, NG: 6, NF: 10, STEP_DT: 0.1, DAY_STEPS: 1000, PARTY_EVERY: 5, PL: 0, START_DAY_FRAC: 1 / 3, MAXSTEPS: 60,   // DAY_STEPS badlo to 1 din ka real-time badlega (100 s @1x)
    P_LORD: 0, P_CARAVAN: 1, P_VILLAGER: 2, P_PATROL: 3, P_BANDIT: 4, P_PLAYER: 5, ST_IDLE: 0, ST_TRAVEL: 1,
    G_NONE: 0, G_RAID: 1, G_VISIT: 2, G_DELIVER: 3, G_HOME: 4, G_PATROL: 5,
    K_VILLAGE: 0, K_TOWN: 1, K_CASTLE: 2, K_CAPITAL: 3, K_FREE: 4, K_VALE: 5,
    EV_WAR: 1, EV_PEACE: 2, EV_RAID: 3, EV_CAPTURE: 4, EV_DESERT: 5, EV_BANDIT: 6, EV_QUEST: 7, EV_STORY: 8 };
  const KIND = { village: 0, town: 1, castle: 2, capital: 3, free_town: 4, vale: 5 };

  /* mulberry32 + state()/setState() -- save/load ke liye rng ki andar ki value nikal/daal sakte hain (save.js) */
  function mulberry32(a) { const f = function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; f.state = () => a | 0; f.setState = v => { a = v | 0; }; return f; }

  class WorldSim {
    constructor(J, nav, D, seed) {
      this.J = J; this.nav = nav; this.D = D; const S = this.S = J.settlements.length, NG = C.NG, MP = C.MAXP, NF = C.NF;
      this.rng = mulberry32((seed ^ 0x9e3779b9) >>> 0); this.seed = seed >>> 0; this.stepN = 0; this.t = 0; this.acc = 0; this.day = 0; this.simMs = 0;
      // ---- settlements (SoA) ----
      this.sKind = new Uint8Array(S); this.sOwner = new Uint8Array(S); this.sOrig = new Uint8Array(S); this.sPop = new Int32Array(S); this.sHearth = new Int32Array(S);
      this.sProsp = new Float32Array(S); this.sLoy = new Float32Array(S); this.sMil = new Int16Array(S); this.sGar = new Int16Array(S); this.sRaid = new Int16Array(S);
      this.stock = new Float32Array(S * NG); this.dem = new Float32Array(S * NG); this.price = new Float32Array(S * NG); this.lastPrice = new Float32Array(S * NG); this.prod = new Float32Array(S * NG);
      this.pool = new Int16Array(S * 9);                                 // recruit pool: s*9 + role*3 + (tier-1)  (tier 1..3)  -- Phase 3
      this.sLastRaided = new Int32Array(S).fill(-999); this.sHCap = new Int16Array(S);              // sHCap = hearth ki prakritik seema (raid ke baad is tak wapas ugta hai)
      // ---- factions ----
      this.rel = new Int8Array(NF * NF); this.war = new Uint8Array(NF * NF); this.warSince = new Int32Array(NF * NF); this.nWars = 0;
      this.plRel = new Int16Array(NF);                                  // player ka har faction ke saath relation (-100..100)
      // ---- parties (SoA, slot 0 = player) ----
      this.pAlive = new Uint8Array(MP); this.pType = new Uint8Array(MP); this.pFac = new Uint8Array(MP); this.pHome = new Int16Array(MP).fill(-1); this.pCur = new Int16Array(MP).fill(-1);
      this.pNext = new Int16Array(MP).fill(-1); this.pEdge = new Int16Array(MP).fill(-1); this.pPos = new Float32Array(MP); this.pDir = new Int8Array(MP); this.pDest = new Int16Array(MP).fill(-1);
      this.pX = new Float32Array(MP); this.pY = new Float32Array(MP); this.pPX = new Float32Array(MP); this.pPY = new Float32Array(MP); this.pT = new Float32Array(MP);
      this.pTier = new Uint16Array(MP * 5); this.pMount = new Uint8Array(MP); this.pMorale = new Float32Array(MP); this.pGold = new Float32Array(MP); this.pState = new Uint8Array(MP);
      this.pGoal = new Uint8Array(MP); this.pTimer = new Float32Array(MP); this.pName = new Int16Array(MP).fill(-1); this.pClan = new Uint8Array(MP); this.pLead = new Uint8Array(MP);
      this.pCargoG = new Int8Array(MP).fill(-1); this.pCargoQ = new Float32Array(MP); this.pTarget = new Int16Array(MP).fill(-1); this.pHide = new Int8Array(MP).fill(-1);
      this.pMode = new Uint8Array(MP); this.pTX = new Float32Array(MP); this.pTY = new Float32Array(MP);
      this.free = new Int16Array(MP); this.nFree = 0; this.nType = new Int16Array(8);
      // ---- player troop matrix: role(0 inf,1 archer,2 cav) x tier(1..5) ----
      this.plTroops = new Uint16Array(120); this.plXp = new Float32Array(120); this.plRenown = 0; this.plLevel = 1;          // FIX: yeh dono pehle comment mein ghus gaye the. index = civ*15 + role*5 + (tier-1)  (8 civ x 3 role x 5 tier) this.plRenown = 0; this.plLevel = 1;
      // ---- events ring (UI drain) ----
      this.evq = new Int32Array(64 * 4); this.evHead = 0; this.evTail = 0;
      this.names = [];                                                  // lord names (party slot -> pName idx)
      this._initSettlements(); this._initFactions(); this._initParties();
      this._ext && this._ext();                                          // Phase 4/5 extension init (hideouts, quests...)
    }

    emit(type, a, b) { const q = this.evq, h = (this.evHead & 63) * 4; q[h] = type; q[h + 1] = a | 0; q[h + 2] = b | 0; q[h + 3] = this.day; this.evHead++; if (this.evHead - this.evTail > 64) this.evTail = this.evHead - 64; }
    /* UI drain: next event -> out[0..3] (type,a,b,day); false agar khaali */
    popEvent(out) { if (this.evTail >= this.evHead) return false; const h = (this.evTail & 63) * 4, q = this.evq; out[0] = q[h]; out[1] = q[h + 1]; out[2] = q[h + 2]; out[3] = q[h + 3]; this.evTail++; return true; }

    /* ---------------- init ---------------- */
    _initSettlements() {
      const J = this.J, R = this.rng, NG = C.NG;
      for (let s = 0; s < this.S; s++) {
        const st = J.settlements[s], k = KIND[st.kind], ci = J.civs.findIndex(c => c.id === st.civ); this.sKind[s] = k; this.sOwner[s] = this.sOrig[s] = ci < 0 ? 8 : ci;
        let H = 0, pop = 0, pr = 0, gar = 0;
        if (k === C.K_VILLAGE || k === C.K_VALE) { H = (k === C.K_VALE ? 60 : 90 + (R() * 700) | 0); pop = H * 6; pr = 800 + H * 2; }
        else if (k === C.K_TOWN || k === C.K_FREE) { pop = 2500 + (R() * 2000 | 0); H = pop / 40 | 0; pr = 3000 + R() * 2000; gar = 40 + (R() * 30 | 0); }
        else if (k === C.K_CASTLE) { pop = 600 + (R() * 600 | 0); H = pop / 40 | 0; pr = 1500 + R() * 1000; gar = 60 + (R() * 40 | 0); }
        else { pop = 6000 + (R() * 3000 | 0); H = pop / 40 | 0; pr = 5000 + R() * 2500; gar = 120 + (R() * 60 | 0); }
        this.sHearth[s] = H; this.sHCap[s] = Math.max(120, (H * 1.15) | 0); this.sPop[s] = pop; this.sProsp[s] = pr; this.sGar[s] = gar; this.sLoy[s] = 55 + R() * 30; this.sMil[s] = (k === C.K_VILLAGE || k === C.K_VALE) ? (H * 0.05) | 0 : (pop * 0.01) | 0;
        this._recalc(s); for (let g = 0; g < NG; g++) { const o = s * NG + g; this.stock[o] = this.dem[o] * (0.8 + R() * 0.6); this.price[o] = this.lastPrice[o] = this._p(o, g); }
        for (let r = 0; r < 3; r++) for (let t = 0; t < 3; t++) if (this._poolAllow(k, t)) this.pool[s * 9 + r * 3 + t] = 1 + ((R() * (t === 0 ? 4 : 2)) | 0);   // shuru se thode recruits (Day 1 par bhi bhartee)
      }
    }
    /* recruit pool: village sirf tier1; town/free tier1-2; castle/capital tier1-3 (t = 0..2) */
    _poolAllow(k, t) { return t === 0 ? true : (k === C.K_TOWN || k === C.K_CAPITAL || k === C.K_FREE || k === C.K_CASTLE) && (t === 1 || k === C.K_CAPITAL || k === C.K_CASTLE); }
    _p(o, g) { const r = (this.dem[o] + 1) / (this.stock[o] + 1); return this.D.goods[g].base * (r < 0.5 ? 0.5 : (r > 2.5 ? 2.5 : r)); }   // PRICE = base * clamp((demand+1)/(stock+1), 0.5, 2.5)
    /* production + demand level (10 din ki khapat) -- pop/hearth badalne par dobara */
    _recalc(s) {
      const k = this.sKind[s], H = this.sHearth[s], pop = this.sPop[s], o = s * C.NG, m = this.sRaid[s] > 0 ? 0.4 : 1, G = this.D.goods;
      for (let g = 0; g < C.NG; g++) { this.prod[o + g] = 0; this.dem[o + g] = pop * G[g].cons * 10; }
      if (k === C.K_VILLAGE || k === C.K_VALE) { const b = H < 200 ? 0.8 : (H < 600 ? 1 : 1.2); this.prod[o] = H * 0.16 * b * m; this.prod[o + 1] = H * 0.05 * b * m; this.prod[o + 2] = H * 0.04 * b * m; }   // HEARTH BANDS <200 / 200-599 / >=600
      else if (k === C.K_TOWN || k === C.K_FREE) { this.prod[o + 2] = pop * 0.001; this.prod[o + 3] = pop * 0.002; this.prod[o + 4] = pop * 0.0012; this.prod[o + 5] = pop * 0.0006; }
      else if (k === C.K_CAPITAL) { this.prod[o + 3] = pop * 0.0018; this.prod[o + 4] = pop * 0.0016; this.prod[o + 5] = pop * 0.001; }
      else { this.prod[o + 4] = pop * 0.002; this.prod[o + 3] = pop * 0.0008; }
    }
    _initFactions() {
      const R = this.rng, NF = C.NF;
      for (let a = 0; a < 8; a++) for (let b = a + 1; b < 8; b++) { const v = ((R() * 40) | 0) - 20; this.rel[a * NF + b] = this.rel[b * NF + a] = v; }
      const a = (R() * 8) | 0; let b = (a + 1 + ((R() * 7) | 0)) % 8; this._declare(a, b);                   // shuru mein ek jung (dynamics ke liye)
    }
    _declare(a, b) { const NF = C.NF; if (this.war[a * NF + b]) return; this.war[a * NF + b] = this.war[b * NF + a] = 1; this.warSince[a * NF + b] = this.warSince[b * NF + a] = this.day; this.rel[a * NF + b] = this.rel[b * NF + a] = -40; this.nWars++; this.emit(C.EV_WAR, a, b); }
    _peace(a, b) { const NF = C.NF; if (!this.war[a * NF + b]) return; this.war[a * NF + b] = this.war[b * NF + a] = 0; this.rel[a * NF + b] = this.rel[b * NF + a] = -10; this.nWars--; this.emit(C.EV_PEACE, a, b); }
    isWar(a, b) { return a !== b && this.war[a * C.NF + b] === 1; }

    _initParties() {
      const MP = C.MAXP; for (let i = MP - 1; i >= 1; i--) this.free[this.nFree++] = i;                      // slot 0 = player
      const P = C.PL; this.pAlive[P] = 1; this.pType[P] = C.P_PLAYER; this.pFac[P] = 9; this.pMorale[P] = 80; this.pGold[P] = this.D.player.gold;
      const T = this.plTroops; T[75] = 12; T[76] = 6; T[80] = 6; T[81] = 2; T[85] = 2; T[86] = 2;                      // inf T1 12 T2 6 | arch T1 6 T2 2 | cav T1 2 T2 2  (30 men)
      this.pClan[P] = 1; this.pLead[P] = 1;   /* clanTier 1 se shuru => party cap 50; renown 50/150/350/900 par tier 2..5 */ this.syncPlayer();
      const caps = this.D.caps, R = this.rng; let li = 0;
      for (let ci = 0; ci < 8; ci++) {
        const nm = this.D.lords[this.J.civs[ci].id], cap = this.J.civs[ci].capital;
        for (let k = 0; k < nm.length && li < caps.lords; k++, li++) {
          const clan = 1 + ((R() * 3) | 0), lead = 1 + ((R() * 3) | 0), size = 20 + 25 * clan + 5 * lead;                // PARTY SIZE = 20+25*clanTier+5*leadership
          const i = this._spawn(C.P_LORD, ci, cap, cap, size, 20 + ((R() * 40) | 0)); if (i < 0) continue;
          this.pClan[i] = clan; this.pLead[i] = lead; this.pGold[i] = 300 + R() * 500; this.pName[i] = this.names.push(nm[k]) - 1; this.pTimer[i] = (R() * 3) | 0;
        }
      }
      for (let s = 0; s < this.S; s++) if (this.sKind[s] === C.K_CASTLE) this._spawn(C.P_PATROL, this.sOwner[s], s, s, 18 + ((R() * 10) | 0), 10);
    }
    /* party slot lo + settlement node par rakho. size ko tiers mein baanto (lord: T1 40% T2 35% T3 18% T4 7%; baaki sab T1). Return slot ya -1 (cap). */
    _spawn(type, fac, home, node, size, mount) {
      if (this.nFree === 0) return -1; const i = this.free[--this.nFree], P5 = i * 5; this.pAlive[i] = 1; this.pType[i] = type; this.pFac[i] = fac; this.pHome[i] = home; this.pCur[i] = node;
      this.pNext[i] = -1; this.pEdge[i] = -1; this.pDest[i] = -1; this.pState[i] = C.ST_IDLE; this.pGoal[i] = C.G_NONE; this.pTimer[i] = 0; this.pName[i] = -1; this.pMode[i] = 0; this.pHide[i] = -1; this.pTarget[i] = -1;
      this.pMount[i] = mount; this.pMorale[i] = 75; this.pGold[i] = 0; this.pClan[i] = 1; this.pLead[i] = 1; this.pCargoG[i] = -1; this.pCargoQ[i] = 0;
      const sx = this.nav.sx[node], sy = this.nav.sy[node]; this.pX[i] = this.pPX[i] = sx; this.pY[i] = this.pPY[i] = sy; this.pT[i] = this.t;
      for (let t = 0; t < 5; t++) this.pTier[P5 + t] = 0;
      if (type === C.P_LORD) { const a = (size * 0.4) | 0, b = (size * 0.35) | 0, c = (size * 0.18) | 0, d = (size * 0.07) | 0; this.pTier[P5] = size - a - b - c - d + a; this.pTier[P5 + 1] = b; this.pTier[P5 + 2] = c; this.pTier[P5 + 3] = d; }
      else this.pTier[P5] = size;
      this.nType[type]++; return i;
    }
    _kill(i) { if (!this.pAlive[i] || i === 0) return; this.pAlive[i] = 0; this.nType[this.pType[i]]--; this.free[this.nFree++] = i; }
    size(i) { const o = i * 5; return this.pTier[o] + this.pTier[o + 1] + this.pTier[o + 2] + this.pTier[o + 3] + this.pTier[o + 4]; }
    /* power = sum(tierWeight * count) * (0.6 + 0.4*morale/100) -- auto-resolve aur raid ka aadhaar */
    power(i) { const o = i * 5, w = this.D.tierWeight; let p = 0; for (let t = 0; t < 5; t++) p += this.pTier[o + t] * w[t]; return p * (0.6 + 0.4 * this.pMorale[i] / 100); }
    /* player ki troop matrix -> party tier counts (har troop badlav ke baad) */
    syncPlayer() { const T = this.plTroops; let cav = 0; for (let t = 0; t < 5; t++) this.pTier[t] = 0; for (let c = 0; c < 120; c++) { const v = T[c]; if (!v) continue; this.pTier[c % 5] += v; if (((c / 5) | 0) % 3 === 2) cav += v; } const n = this.size(0); this.pMount[0] = n ? Math.round(100 * cav / n) : 0; }
    partySizeCap() { return 20 + 25 * this.pClan[0] + 5 * this.pLead[0] + (this.plRank >= 3 ? 50 : 0); }
    setPlayer(x, y) { this.pX[0] = this.pPX[0] = x; this.pY[0] = this.pPY[0] = y; }
    /* time of day: 0..1 (start 08:00). night = 20:00-06:00 */
    get dayFrac() { return (C.START_DAY_FRAC + (this.stepN % C.DAY_STEPS) / C.DAY_STEPS) % 1; }
    get time() { return C.START_DAY_FRAC + this.stepN / C.DAY_STEPS; }         // game-days float (HUD: Day = floor+1)
    isNight() { return WN.isNight(this.dayFrac); }

    /* ---------------- stepping ---------------- */
    /* scene: sim.advance(dt * timeScale). Return kitne step chale. MAXSTEPS/frame (spiral of death nahi). */
    advance(dt) {
      this.acc += dt; let n = 0; const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
      while (this.acc >= C.STEP_DT && n < C.MAXSTEPS) { this.acc -= C.STEP_DT; this.step(); n++; }
      if (n === C.MAXSTEPS) this.acc = 0; if (n && t0) this.simMs = this.simMs * 0.9 + (performance.now() - t0) * 0.1; return n;
    }
    step() {
      this.stepN++; this.t += C.STEP_DT; const e = C.PARTY_EVERY, dt = e * C.STEP_DT;
      for (let i = 1; i < C.MAXP; i++) if (this.pAlive[i] && this.pState[i] === C.ST_TRAVEL && ((i + this.stepN) % e) === 0) this._move(i, dt);
      this._extStep && this._extStep();
      if (this.stepN % C.DAY_STEPS === 0) { this.day++; this.onNewDay(); }
    }

    /* ---------------- party movement (road graph) ---------------- */
    _speed(i) { const m = this.pMorale[i]; return WN.partySpeed(this.size(i), this.pMount[i] / 100, this.isNight(), 0.8 + 0.4 * m / 100) / WN.ROAD_MUL; }   // cells / game-second (road par)
    /* node cur se dest tak safar shuru (road next-hop). Return false agar raasta nahi. */
    goto(i, dest) {
      const nav = this.nav, S = this.S, cur = this.pCur[i]; if (cur < 0 || dest === cur) return false; const w = nav.nxt[cur * S + dest]; if (w < 0) return false;
      const e = nav.edgeOf[cur * S + w]; this.pEdge[i] = e; this.pNext[i] = w; this.pDir[i] = nav.eA[e] === cur ? 1 : -1; this.pPos[i] = this.pDir[i] > 0 ? 0 : nav.eLen[e];
      this.pDest[i] = dest; this.pState[i] = C.ST_TRAVEL; this.pMode[i] = 0; return true;
    }
    _move(i, dt) {
      const nav = this.nav, S = this.S; let rem = this._speed(i) * dt;
      if (this.pMode[i] === 1) {                                                  // direct (bandits): seedha (tx,ty) ki taraf
        const dx = this.pTX[i] - this.pX[i], dy = this.pTY[i] - this.pY[i], d = Math.hypot(dx, dy); this.pPX[i] = this.pX[i]; this.pPY[i] = this.pY[i]; this.pT[i] = this.t;
        if (d <= rem) { this.pX[i] = this.pTX[i]; this.pY[i] = this.pTY[i]; this.pState[i] = C.ST_IDLE; this._arrive(i); } else { this.pX[i] += dx / d * rem; this.pY[i] += dy / d * rem; } return;
      }
      this.pPX[i] = this.pX[i]; this.pPY[i] = this.pY[i]; this.pT[i] = this.t;
      for (let guard = 0; guard < 8 && rem > 0; guard++) {
        const e = this.pEdge[i], L = nav.eLen[e], dir = this.pDir[i]; let p = this.pPos[i] + dir * rem;
        if ((dir > 0 && p >= L) || (dir < 0 && p <= 0)) {                          // edge ka end = node par pahunche
          rem = dir > 0 ? p - L : -p; const n = this.pNext[i]; this.pCur[i] = n; this.pX[i] = nav.sx[n]; this.pY[i] = nav.sy[n];
          if (n === this.pDest[i]) { this.pState[i] = C.ST_IDLE; this.pEdge[i] = -1; this._arrive(i); return; }
          const w = nav.nxt[n * S + this.pDest[i]]; if (w < 0) { this.pState[i] = C.ST_IDLE; return; }
          const e2 = nav.edgeOf[n * S + w]; this.pEdge[i] = e2; this.pNext[i] = w; this.pDir[i] = nav.eA[e2] === n ? 1 : -1; this.pPos[i] = this.pDir[i] > 0 ? 0 : nav.eLen[e2];
        } else { this.pPos[i] = p; rem = 0; }
      }
      if (this.pEdge[i] >= 0 && this.pState[i] === C.ST_TRAVEL) { nav.edgeXY(this.pEdge[i], this.pPos[i], this._xy || (this._xy = { x: 0, y: 0 })); this.pX[i] = this._xy.x; this.pY[i] = this._xy.y; }
    }
    /* render: party i ki interpolated position (alpha = last update se kitna aage). out = {x,y} reuse. */
    partyXY(i, out) { let a = (this.t + this.acc - this.pT[i]) / (C.PARTY_EVERY * C.STEP_DT); a = a < 0 ? 0 : (a > 1 ? 1 : a); out.x = this.pPX[i] + (this.pX[i] - this.pPX[i]) * a; out.y = this.pPY[i] + (this.pY[i] - this.pPY[i]) * a; }

    /* ---------------- arrival handlers ---------------- */
    _arrive(i) {
      const type = this.pType[i], s = this.pCur[i], goal = this.pGoal[i], R = this.rng;
      if (type === C.P_CARAVAN) {                                                  // caravan: maal becho (stock badhao), phir gayab (naya caravan daily spawn)
        const g = this.pCargoG[i]; if (g >= 0 && s >= 0) { this.stock[s * C.NG + g] += this.pCargoQ[i]; this.pGold[i] += this.pCargoQ[i] * this.price[s * C.NG + g]; } this._kill(i); return;
      }
      if (type === C.P_VILLAGER) { if (s >= 0) this.stock[s * C.NG] += this.pCargoQ[i]; this._kill(i); return; }
      if (type === C.P_LORD || type === C.P_PATROL) {
        if (goal === C.G_RAID && s >= 0) { this._raid(i, s); this.pGoal[i] = C.G_HOME; const h = this.pHome[i]; if (h >= 0 && h !== s) this.goto(i, h); this.pTimer[i] = 0; return; }
        this.pGoal[i] = C.G_NONE; this.pTimer[i] = 1 + ((R() * 3) | 0); return;
      }
      this._extArrive && this._extArrive(i);
    }
    /* RAID: party power vs (militia*1.2 + garrison*2.5). Jeet: hearth -200..-300 (min 40), "raided" 14-21 din, loot. Haar: 20% troops + morale -10. */
    _raid(i, s) {
      const R = this.rng, k = this.sKind[s], def = this.sMil[s] * 1.2 + this.sGar[s] * 2.5 * (k === C.K_CASTLE ? 1.5 : 1), pw = this.power(i);
      if (pw > def * (0.8 + 0.5 * R())) {
        if (k === C.K_VILLAGE || k === C.K_VALE) { const loss = 200 + ((R() * 100) | 0); this.sHearth[s] = Math.max(40, this.sHearth[s] - loss); this.sPop[s] = this.sHearth[s] * 6; this.pGold[i] += loss * 0.6; }
        else { this.sProsp[s] = Math.max(300, this.sProsp[s] - 150); this.sGar[s] = Math.max(0, this.sGar[s] - 12); this.pGold[i] += 120; }
        this.sRaid[s] = 14 + ((R() * 8) | 0); this.sLoy[s] = Math.max(0, this.sLoy[s] - 8); this.sMil[s] = (this.sMil[s] * 0.7) | 0; this.sLastRaided[s] = this.day; this._recalc(s); this.emit(C.EV_RAID, s, i);
      } else { this._lose(i, 0.2); this.pMorale[i] = Math.max(0, this.pMorale[i] - 10); }
    }
    /* party se frac fraction troops hatao (lower tier pehle). Player ho to matrix se. Return hatae hue. */
    _lose(i, frac) { const n = Math.max(1, Math.round(this.size(i) * frac)); return this.removeTroops(i, n); }
    removeTroops(i, n) {
      let left = n; if (i === 0) {                                                       // player: matrix, tier 1 se upar
        const T = this.plTroops; for (let t = 0; t < 5 && left > 0; t++) for (let r = 0; r < 24 && left > 0; r++) { const c = ((r / 3) | 0) * 15 + (r % 3) * 5 + t, d = Math.min(T[c], left); T[c] -= d; left -= d; } this.syncPlayer(); return n - left;
      }
      const o = i * 5; for (let t = 0; t < 5 && left > 0; t++) { const d = Math.min(this.pTier[o + t], left); this.pTier[o + t] -= d; left -= d; }
      if (this.size(i) === 0 && this.pType[i] !== C.P_LORD) this._kill(i); return n - left;
    }

    /* ---------------- DAILY TICK (fixed order => deterministic) ---------------- */
    onNewDay() {
      this._dailySettlements(); this._dailyFactions(); this._dailyParties(); this._dailySpawn(); this._extDaily && this._extDaily();
    }
    _dailySettlements() {
      const NG = C.NG, G = this.D.goods, R = this.rng;
      for (let s = 0; s < this.S; s++) {
        const o = s * NG, k = this.sKind[s], pop = this.sPop[s]; let fed = true;
        for (let g = 0; g < NG; g++) {
          const need = pop * G[g].cons; let st = this.stock[o + g] + this.prod[o + g] - need; if (g === 0 && st < need * 0.5) fed = false;
          st += (this.dem[o + g] - st) * 0.03; const cap = this.dem[o + g] * 20; this.stock[o + g] = st < 0 ? 0 : (st > cap ? cap : st);                     // 3%/din "bahari vyapar" -- poori bhukhmari nahi
          this.lastPrice[o + g] = this.price[o + g]; this.price[o + g] = this._p(o + g, g);
        }
        if (fed) { this.sProsp[s] += 0.6; this.sLoy[s] += (this.sLoy[s] < 70 ? 0.4 : 0); } else { this.sProsp[s] = Math.max(200, this.sProsp[s] - 3); this.sLoy[s] = Math.max(0, this.sLoy[s] - 0.6); }
        if (k === C.K_VILLAGE || k === C.K_VALE) { let H = this.sHearth[s] + (fed ? (this.sHCap[s] - this.sHearth[s]) * 0.012 : -this.sHearth[s] * 0.003); /* FIX: raid ke baad hearth wapas ugta hai (1%/din gap ka) */ H = H < 40 ? 40 : (H > 1400 ? 1400 : H); this.sHearth[s] = H | 0; this.sPop[s] = this.sHearth[s] * 6; }
        else this.sPop[s] = Math.max(300, (pop * (fed ? 1.0003 : 0.999)) | 0);
        const mt = (k === C.K_VILLAGE || k === C.K_VALE) ? this.sHearth[s] * 0.05 : this.sPop[s] * 0.01; this.sMil[s] += this.sMil[s] < mt ? 1 : (this.sMil[s] > mt ? -1 : 0);
        const gt = k === C.K_CAPITAL ? 160 : (k === C.K_CASTLE ? 90 : (k === C.K_VILLAGE || k === C.K_VALE ? 0 : 60)); if (this.sGar[s] < gt && this.sRaid[s] <= 0) this.sGar[s] += 1 + (R() < 0.3 ? 1 : 0);
        if (this.sRaid[s] > 0) { this.sRaid[s]--; if (this.sRaid[s] === 0) this._recalc(s); }
        this._recalc(s);
        const pl = s * 9, ps = this.sProsp[s], rate = (this.sRaid[s] > 0 ? 0.1 : 0.25) * (ps / 3000), cap = 2 + ((k === C.K_VILLAGE ? this.sHearth[s] / 90 : 6) | 0);     // recruit pool refill (Phase 3)
        for (let r = 0; r < 3; r++) for (let t = 0; t < 3; t++) {
          if (!this._poolAllow(k, t)) continue; if (R() < rate / (t + 1) && this.pool[pl + r * 3 + t] < cap) this.pool[pl + r * 3 + t]++;
        }
      }
    }
    _dailyFactions() {
      const NF = C.NF, R = this.rng, mx = 4;
      for (let a = 0; a < 8; a++) for (let b = a + 1; b < 8; b++) {
        const ab = a * NF + b; let r = this.rel[ab]; r += (0 - r) * 0.01; this.rel[ab] = this.rel[b * NF + a] = r < 0 ? Math.ceil(r) : Math.floor(r);
        if (this.war[ab]) { if (this.day - this.warSince[ab] >= 25 && R() < 0.04) this._peace(a, b); }
        else if (this.nWars < mx && R() < 0.0025 * (1 + Math.max(0, -this.rel[ab]) / 25)) this._declare(a, b);                                  // war/peace daily check (simple)
      }
    }
    /* wages + morale + desertion (player + lords + patrols). Gold khatam => morale -4/din; morale<20 => 3% troops bhaagte hain. */
    _dailyParties() {
      const W = this.D.wage, R = this.rng;
      for (let i = 0; i < C.MAXP; i++) {
        if (!this.pAlive[i]) continue; const ty = this.pType[i]; if (ty === C.P_CARAVAN || ty === C.P_VILLAGER || ty === C.P_BANDIT) continue;
        const o = i * 5; let w = 0; for (let t = 0; t < 5; t++) w += this.pTier[o + t] * W[t]; if (ty === C.P_PATROL) w *= 0.6;                  // garrison/patrol sasta (x0.6)
        if (i > 0) { let pf = 0, cnt = 0; for (let s = 0; s < this.S; s++) if (this.sOwner[s] === this.pFac[i]) { pf += this.sProsp[s]; cnt++; } this.pGold[i] += w * (0.8 + 0.3 * Math.min(1, pf / 20000)); }   // AI income: faction prosperity se
        if (this.pGold[i] >= w) { this.pGold[i] -= w; this.pMorale[i] = Math.min(100, this.pMorale[i] + 1.5); } else { this.pGold[i] = 0; this.pMorale[i] = Math.max(0, this.pMorale[i] - 4); }
        if (this.pMorale[i] < 20) { const n = Math.max(1, (this.size(i) * 0.03) | 0); const d = this.removeTroops(i, n); if (d && i === 0) this.emit(C.EV_DESERT, d, 0); }
        if (i > 0 && ty === C.P_LORD) this._lordThink(i, R);
        if (i > 0 && ty === C.P_PATROL) this._patrolThink(i, R);
      }
      // player: training xp +1/din (Phase 3 upgrade), unpaid warning event
      if (this.pGold[0] <= 0 && this.size(0) > 0) this.emit(C.EV_DESERT, 0, 1); for (let c = 0; c < 120; c++) if (this.plTroops[c]) this.plXp[c] += this.plTroops[c];
    }
    /* LORD AI (daily, sirf idle par): recruit -> jung ho to enemy village raid, warna apni settlement visit. Complex planning nahi. */
    _lordThink(i, R) {
      if (this.pState[i] === C.ST_TRAVEL) return; if (this.pTimer[i] > 0) { this.pTimer[i]--; return; }
      const f = this.pFac[i], cur = this.pCur[i], k = cur >= 0 ? this.sKind[cur] : -1, target = 20 + 25 * this.pClan[i] + 5 * this.pLead[i];
      if (cur >= 0 && this.sOwner[cur] === f && (k === C.K_TOWN || k === C.K_CAPITAL || k === C.K_CASTLE) && this.size(i) < target && this.pGold[i] > 60) { const n = Math.min(target - this.size(i), 3 + ((R() * 6) | 0), (this.pGold[i] / this.D.recruitCost[0]) | 0); this.pTier[i * 5] += n; this.pGold[i] -= n * this.D.recruitCost[0]; }   // FIX: gold se zyada recruit nahi (gold negative ho raha tha)
      let e = -1; for (let b = 0; b < 8; b++) if (this.isWar(f, b)) { e = b; break; }
      if (e >= 0 && R() < 0.7 && this.pMorale[i] > 35 && this.size(i) > 25) {
        let best = -1, bd = 1e9; const pw = this.power(i); /* FIX: sirf jeetne layak target (pehle castle chun ke haar jate the) */ for (let s = 0; s < this.S; s++) if (this.sOwner[s] === e && this.sRaid[s] <= 0 && s !== cur && pw > (this.sMil[s] * 1.2 + this.sGar[s] * 2.5 * (this.sKind[s] === C.K_CASTLE ? 1.5 : 1)) * (this.sKind[s] === C.K_VILLAGE ? 1.1 : 0.5)) { const d = this.nav.dist[cur * this.S + s]; if (d < bd && d < 320) { bd = d; best = s; } }   // 320 = road-cost range (pehle 160: door ke dushman tak kabhi nahi pahunchte the)
        if (best >= 0 && this.goto(i, best)) { this.pGoal[i] = C.G_RAID; return; }
      }
      const own = []; for (let s = 0; s < this.S; s++) if (this.sOwner[s] === f && s !== cur) own.push(s);                                     // daily, <=12 lords => chhota alloc theek (hot step nahi)
      if (own.length) { const d = own[(R() * own.length) | 0]; if (this.goto(i, d)) this.pGoal[i] = C.G_VISIT; }
    }
    _patrolThink(i, R) {
      if (this.pState[i] === C.ST_TRAVEL) return; if (this.pTimer[i] > 0) { this.pTimer[i]--; return; }
      const cur = this.pCur[i], home = this.pHome[i]; let best = -1, bd = 1e9; const f = this.pFac[i];
      for (let s = 0; s < this.S; s++) if (this.sOwner[s] === f && s !== cur && this.sKind[s] !== C.K_CAPITAL) { const d = this.nav.dist[home * this.S + s] + R() * 8; if (d < bd && d < 60) { bd = d; best = s; } }
      if (best >= 0 && this.goto(i, best)) this.pGoal[i] = C.G_PATROL;
    }
    /* caravans (<=16) towns se: sabse munafe wala maal + dest (road cost <= 140); villager parties (<=20) gaon se grain town ko; patrols respawn */
    _dailySpawn() {
      const R = this.rng, caps = this.D.caps, NG = C.NG, S = this.S, nav = this.nav;
      for (let s = 0; s < S; s++) {
        const k = this.sKind[s];
        if ((k === C.K_TOWN || k === C.K_CAPITAL || k === C.K_FREE) && this.nType[C.P_CARAVAN] < caps.caravans && R() < 0.3 && this.sRaid[s] <= 0) {
          let bg = -1, bd = -1, bp = 0;
          for (let g = 0; g < NG; g++) { const p0 = this.price[s * NG + g]; for (let d = 0; d < S; d++) { if (d === s || nav.dist[s * S + d] > 140 || this.isWar(this.sOwner[s], this.sOwner[d])) continue; const df = this.price[d * NG + g] - p0; if (df > bp && df > 0.15 * p0 && this.stock[s * NG + g] > 20) { bp = df; bg = g; bd = d; } } }
          if (bg >= 0) { const i = this._spawn(C.P_CARAVAN, this.sOwner[s], s, s, 8 + ((R() * 10) | 0), 0); if (i >= 0) { const q = Math.min(40, this.stock[s * NG + bg] * 0.3); this.stock[s * NG + bg] -= q; this.pCargoG[i] = bg; this.pCargoQ[i] = q; this.pGold[i] = 0; if (!this.goto(i, bd)) this._kill(i); } }
        }
        if ((k === C.K_VILLAGE) && this.sHearth[s] >= 200 && this.nType[C.P_VILLAGER] < caps.villagers && R() < 0.06 && this.sRaid[s] <= 0) {
          let best = -1, bd = 1e9; for (let t = 0; t < S; t++) if (this.sOwner[t] === this.sOwner[s] && (this.sKind[t] === C.K_TOWN || this.sKind[t] === C.K_CAPITAL)) { const d = nav.dist[s * S + t]; if (d < bd) { bd = d; best = t; } }
          if (best >= 0) { const i = this._spawn(C.P_VILLAGER, this.sOwner[s], s, s, 3 + ((R() * 4) | 0), 0); if (i >= 0) { const q = Math.min(60, this.stock[s * NG] * 0.25); this.stock[s * NG] -= q; this.pCargoQ[i] = q; this.pCargoG[i] = 0; if (!this.goto(i, best)) this._kill(i); } }
        }
        if (k === C.K_CASTLE && this.nType[C.P_PATROL] < caps.patrols && !this._hasPatrol(s) && R() < 0.2) this._spawn(C.P_PATROL, this.sOwner[s], s, s, 18 + ((R() * 10) | 0), 10);
      }
    }
    _hasPatrol(s) { for (let i = 1; i < C.MAXP; i++) if (this.pAlive[i] && this.pType[i] === C.P_PATROL && this.pHome[i] === s) return true; return false; }

    /* ---------------- helpers for UI ---------------- */
    priceAt(s, g) { return this.price[s * C.NG + g]; }
    priceTrend(s, g) { const o = s * C.NG + g, d = this.price[o] - this.lastPrice[o]; return d > 0.02 * this.lastPrice[o] ? 1 : (d < -0.02 * this.lastPrice[o] ? -1 : 0); }
    hearthBand(s) { const h = this.sHearth[s]; return h < 200 ? 0 : (h < 600 ? 1 : 2); }
    factionName(f) { return f < 8 ? this.J.civs[f].name : (f === 8 ? 'Neutral' : 'Pelayo\'s Banner'); }
    partyName(i) {
      const ty = this.pType[i], f = this.factionName(this.pFac[i]);
      return ty === C.P_LORD ? this.names[this.pName[i]] : (ty === C.P_CARAVAN ? f + ' caravan' : (ty === C.P_VILLAGER ? f + ' villagers' : (ty === C.P_PATROL ? f + ' patrol' : (ty === C.P_BANDIT ? 'Bandits' : 'Pelayo'))));
    }
    partyInfo(i) { return { id: i, name: this.partyName(i), type: this.pType[i], fac: this.pFac[i], facName: this.factionName(this.pFac[i]), size: this.size(i), morale: this.pMorale[i] | 0, rel: this.pFac[i] < 10 ? this.plRel[this.pFac[i]] : 0, state: this.pState[i], goal: this.pGoal[i], gold: this.pGold[i] | 0 }; }
    /* determinism hash (int) -- bench-world.js + save checks */
    hash() {
      let h = this.stepN | 0; const mix = v => { h = (Math.imul(h, 31) + (v | 0)) | 0; };
      for (let s = 0; s < this.S; s++) { mix(this.sPop[s]); mix(this.sOwner[s]); mix(this.sMil[s]); mix(this.sGar[s]); mix(this.sProsp[s] * 10); mix(this.sLoy[s] * 10); for (let g = 0; g < C.NG; g++) mix(this.stock[s * C.NG + g] * 10); }
      for (let i = 0; i < C.MAXP; i++) if (this.pAlive[i]) { mix(i); mix(this.pType[i]); mix(this.size(i)); mix(this.pX[i] * 100); mix(this.pY[i] * 100); mix(this.pMorale[i] * 10); mix(this.pGold[i]); }
      for (let k = 0; k < C.NF * C.NF; k++) mix(this.rel[k] + this.war[k] * 1000); return h;
    }
  }
  WorldSim.C = C;
  root.WorldSim = WorldSim;
  if (typeof module !== 'undefined') module.exports = { WorldSim };
})(typeof window !== 'undefined' ? window : globalThis);
// end of world-sim.js -- Phase 3 UI isi ke price/pool/plTroops par; Phase 4 (_ext*: hideouts, bandits, quests), Phase 5 (battle, capture, favor) isi class ko extend karte hain. Caps: C + data/campaign.json caps.
