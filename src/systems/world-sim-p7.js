/* world-sim-p7.js -- WorldSim PHASE 7 extension (pure logic, seeded; Node + browser): real army composition, LORD CAPTURE + prisoners + ransom.
 * KYA KARTA HAI:
 *   - Har party ka ranged share pRng (%) spawn par (type + civ se; English zyada archers, bandits kam). Cavalry share = pMount (pehle se).
 *     compOf(i) => [inf, ranged, cav, special] -- Campaign "Fight" ab yahi asli mix BattleSim ko deta hai (pehle hardcoded 55/28/17 tha). FIX Phase 7.
 *     Player = troop matrix (civ x role x tier) se; special = Indian/Persian/Egyptian/Arab ki T4-T5 cavalry (hathi/chariot/oont).
 *   - Lord haara => capture chance (player 60%, AI lord 30%). Pakda lord pHeld = captor faction (9 = player), pHeldT = din. Map se gayab, AI nahi chalata.
 *     Player: Ransom (gold = 250 + 150*clan, relation +5) / Release (relation +12, renown +5) / rakhe raho (har din relation -0.5; 30 din baad bhaag jaata, -5).
 *     AI captor: 10-19 din baad ransom => ghar wapas, factions ka rel +3. Pakadne par rel -5 (AI) / plRel -8 (player) + jo uske dushman hain unka favor +15.
 *   - Soldier prisoners (plPris): player ki jeet par haare hue sipahiyon ka 25% (cap 200). Town/castle/capital par bechna = 25 g each (ransom broker).
 * KAISE KAAM KARTA HAI: WorldSim.prototype methods wrap (world-sim-ext.js jaisa pattern). Sab daily ya event-level: O(MAXP) per din, step par 0 cost.
 *   Deterministic: sirf this.rng. Save: pRng/pHeld/pHeldT + plPris/lordCaps (save.js FIELDS/SCALARS, VER 2 + migrate v1).
 * Space: 3 x 80 bytes. */
(function (root) {
  'use strict';
  const WS = root.WorldSim || (typeof require !== 'undefined' ? require('./world-sim.js').WorldSim : null), C = WS.C, P = WS.prototype;
  if (typeof require !== 'undefined' && !P._extDaily) require('./world-sim-ext.js');
  C.EV_PRISON = 12; C.ST_HELD = 0;                                              // EV_PRISON: a = lord slot, b = captor (9 player) | 256 = release
  const CIVR = [30, 25, 22, 26, 28, 22, 38, 24];                               // ranged % by civ index (J.civs order: japanese, indian, arab, egyptian, persian, spanish, english, roman) -- English longbows zyada
  const SPC_CIV = [0, 1, 1, 1, 1, 0, 0, 0];                                    // special unit wale civs (indian, arab, egyptian, persian)
  const CAP_PLAYER = 0.6, CAP_AI = 0.3, HOLD_PLAYER = 30, PRIS_FRAC = 0.25, PRIS_CAP = 200, PRIS_PRICE = 25;   // yeh numbers badlo -> capture/ransom balance
  function rngPct(type, fac) {                                                 // spawn-time ranged share (save migrate bhi yahi use karta hai)
    if (type === C.P_BANDIT) return 15; if (type === C.P_CARAVAN) return 10; if (type === C.P_VILLAGER) return 0; if (type === C.P_PATROL) return 25;
    return fac < 8 ? CIVR[fac] : 25;
  }
  WS.rngPct = rngPct;

  const ext0 = P._ext;
  P._ext = function () { const MP = C.MAXP; this.pRng = new Uint8Array(MP); this.pHeld = new Int8Array(MP).fill(-1); this.pHeldT = new Uint8Array(MP); this.plPris = 0; this.lordCaps = 0; this._out4 = new Int32Array(4); ext0.call(this);
    for (let i = 1; i < MP; i++) if (this.pAlive[i]) this.pRng[i] = rngPct(this.pType[i], this.pFac[i]); };
  const spawn0 = P._spawn;
  P._spawn = function (type, fac, home, node, size, mount) { const i = spawn0.call(this, type, fac, home, node, size, mount); if (i >= 0 && this.pRng) { this.pRng[i] = rngPct(type, fac); this.pHeld[i] = -1; this.pHeldT[i] = 0; } return i; };

  /* ---------- composition ---------- */
  /* party i -> out[0..3] = inf, ranged, cav, special (sum = size). Player = matrix se. O(120) / O(1). */
  P.compOf = function (i, out) {
    out = out || this._out4; out[0] = out[1] = out[2] = out[3] = 0;
    if (i === 0) { const T = this.plTroops; for (let c = 0; c < 120; c++) { const v = T[c]; if (!v) continue; const civ = (c / 15) | 0, r = ((c % 15) / 5) | 0, tier = c % 5; if (r === 2 && tier >= 3 && SPC_CIV[civ]) out[3] += v; else out[r] += v; } return out; }
    const n = this.size(i), o = i * 5; let cav = Math.round(n * this.pMount[i] / 100), rg = Math.round(n * this.pRng[i] / 100); if (cav + rg > n) rg = n - cav;
    let sp = 0; if (this.pFac[i] < 8 && SPC_CIV[this.pFac[i]]) sp = Math.min(cav, ((this.pTier[o + 3] + this.pTier[o + 4]) / 2) | 0);   // elite (T4/T5) ka aadha = hathi/chariot/oont
    out[0] = n - cav - rg; out[1] = rg; out[2] = cav - sp; out[3] = sp; return out;
  };
  /* player ki role r (0 inf,1 rng,2 cav,3 special) se n troops hatao (low tier pehle). Return hataye. */
  P.removeRole = function (r, n) {
    const T = this.plTroops; let left = n; const role = r === 3 ? 2 : r;
    for (let t = (r === 3 ? 3 : 0); t < 5 && left > 0; t++) for (let civ = 0; civ < 8 && left > 0; civ++) { if (r === 2 && t >= 3 && SPC_CIV[civ]) continue; if (r === 3 && !SPC_CIV[civ]) continue;
      const c = civ * 15 + role * 5 + t, d = Math.min(T[c], left); T[c] -= d; left -= d; }
    this.syncPlayer(); return n - left;
  };

  /* ---------- lord capture ---------- */
  P._hold = function (i, captor, days) {
    this.pHeld[i] = captor; this.pHeldT[i] = days; this.pState[i] = C.ST_IDLE; this.pEdge[i] = -1; this.pGoal[i] = C.G_NONE; this.lordCaps++;
    const f = this.pFac[i], NF = C.NF;
    if (captor === 9) { this.plRel[f] = Math.max(-100, (this.plRel[f] || 0) - 8); for (let e = 0; e < 8; e++) if (e !== f && this.isWar(e, f)) this.addFavor(e, 15); }
    else if (captor < 8) { const ab = captor * NF + f; this.rel[ab] = this.rel[f * NF + captor] = Math.max(-100, this.rel[ab] - 5); }
    this.emit(C.EV_PRISON, i, captor);
  };
  /* lord i haara (captor = jeetne wali faction / 9 player). Chance se pakda jaata hai. Return true agar pakda. */
  P.tryCapture = function (i, captor) {
    if (i <= 0 || !this.pAlive[i] || this.pType[i] !== C.P_LORD || this.pHeld[i] >= 0) return false;
    const p = captor === 9 ? CAP_PLAYER : CAP_AI; if (this.rng() >= p) return false;
    this._hold(i, captor, captor === 9 ? HOLD_PLAYER : 10 + ((this.rng() * 10) | 0)); return true;
  };
  /* release: ghar (home node) par wapas, 8 T1 bodyguard, morale 30 */
  P._release = function (i, why) {
    const h = this.pHome[i] >= 0 ? this.pHome[i] : 0, o = i * 5; this.pHeld[i] = -1; this.pHeldT[i] = 0; this.pCur[i] = h; this.pEdge[i] = -1; this.pState[i] = C.ST_IDLE; this.pTimer[i] = 2;
    this.pX[i] = this.pPX[i] = this.nav.sx[h]; this.pY[i] = this.pPY[i] = this.nav.sy[h]; for (let t = 0; t < 5; t++) this.pTier[o + t] = 0; this.pTier[o] = 8; this.pMorale[i] = 30;
    this.emit(C.EV_PRISON, i, 256 | (why | 0));
  };
  P.heldLords = function () { const out = []; for (let i = 1; i < C.MAXP; i++) if (this.pAlive[i] && this.pHeld[i] === 9) out.push({ i, name: this.partyName(i), fac: this.pFac[i], facName: this.factionName(this.pFac[i]), ransom: this.ransomOf(i), days: this.pHeldT[i] }); return out; };
  P.ransomOf = function (i) { return 250 + 150 * this.pClan[i]; };
  P.ransomLord = function (i) { if (!this.pAlive[i] || this.pHeld[i] !== 9) return 0; const g = this.ransomOf(i), f = this.pFac[i]; this.pGold[0] += g; this.plRel[f] = Math.min(100, (this.plRel[f] || 0) + 5); this._release(i, 1); return g; };
  P.releaseLord = function (i) { if (!this.pAlive[i] || this.pHeld[i] !== 9) return false; const f = this.pFac[i]; this.plRel[f] = Math.min(100, (this.plRel[f] || 0) + 12); this.addRenown(5); this._release(i, 2); return true; };
  P.canSellPrisoners = function () { for (let s = 0; s < this.S; s++) { const k = this.sKind[s]; if ((k === C.K_TOWN || k === C.K_CASTLE || k === C.K_CAPITAL || k === C.K_FREE) && Math.hypot(this.nav.sx[s] - this.pX[0], this.nav.sy[s] - this.pY[0]) < 2.2) return s; } return -1; };
  P.sellPrisoners = function (n) { if (this.canSellPrisoners() < 0) return 0; const k = Math.min(this.plPris, n); this.plPris -= k; this.pGold[0] += k * PRIS_PRICE; return k * PRIS_PRICE; };
  P.addPrisoners = function (n) { this.plPris = Math.min(PRIS_CAP, this.plPris + Math.max(0, Math.round(n * PRIS_FRAC))); };

  /* autoResolve wrap: jeet ke baad haare lord ko pakadne ka mauka + player ke prisoners */
  const ar0 = P.autoResolve;
  P.autoResolve = function (a, b, bonusA) {
    const la = this.pType[a] === C.P_LORD, lb = this.pType[b] === C.P_LORD, fa = a === 0 ? 9 : this.pFac[a], fb = this.pFac[b];
    const r = ar0.call(this, a, b, bonusA);
    if (r.win) { if (lb && this.tryCapture(b, fa)) r.captured = this.partyName(b); if (a === 0) this.addPrisoners(r.lossB); }
    else if (la && a !== 0) this.tryCapture(a, fb);
    return r;
  };
  /* AI battles: pakde hue lords nahi ladte (override with held check) */
  P._aiBattles = function () {
    for (let i = 1; i < C.MAXP; i++) { if (!this.pAlive[i] || this.pHeld[i] >= 0 || (this.pType[i] !== C.P_LORD && this.pType[i] !== C.P_PATROL)) continue;
      for (let j = i + 1; j < C.MAXP; j++) { if (!this.pAlive[j] || this.pHeld[j] >= 0 || (this.pType[j] !== C.P_LORD && this.pType[j] !== C.P_PATROL) || !this.isWar(this.pFac[i], this.pFac[j])) continue; if (Math.hypot(this.pX[i] - this.pX[j], this.pY[i] - this.pY[j]) < 6) { this.autoResolve(i, j, 0); break; } } }
  };
  const think0 = P._lordThink; P._lordThink = function (i, R) { if (this.pHeld[i] >= 0) return; think0.call(this, i, R); };
  const lordOf0 = P._lordOf; P._lordOf = function (s) { const f = this.sOwner[s]; for (let i = 1; i < C.MAXP; i++) if (this.pAlive[i] && this.pType[i] === C.P_LORD && this.pFac[i] === f && this.pHeld[i] < 0) return i; return -1; };
  const host0 = P.hostileToPlayer; P.hostileToPlayer = function (i) { return this.pHeld[i] >= 0 ? false : host0.call(this, i); };
  /* daily: held timers (O(MAXP)) */
  const daily0 = P._extDaily;
  P._extDaily = function () {
    daily0.call(this);
    for (let i = 1; i < C.MAXP; i++) { if (!this.pAlive[i] || this.pHeld[i] < 0) continue; const c = this.pHeld[i], f = this.pFac[i];
      if (c === 9) this.plRel[f] = Math.max(-100, (this.plRel[f] || 0) - 0.5);
      if (this.pHeldT[i] > 0) this.pHeldT[i]--;
      if (this.pHeldT[i] === 0) { if (c === 9) { this.plRel[f] = Math.max(-100, (this.plRel[f] || 0) - 5); this._release(i, 3); } else { const NF = C.NF, ab = c * NF + f; this.rel[ab] = this.rel[f * NF + c] = Math.min(100, this.rel[ab] + 3); this._release(i, 1); } } }
  };
  const info0 = P.partyInfo; P.partyInfo = function (i) { const o = info0.call(this, i); o.held = this.pHeld[i]; o.comp = Array.from(this.compOf(i)); return o; };

  if (typeof module !== 'undefined') module.exports = { WorldSim: WS };
})(typeof window !== 'undefined' ? window : globalThis);
// end of world-sim-p7.js -- tuning: CIVR (ranged %), CAP_PLAYER/CAP_AI (capture chance), HOLD_PLAYER (din), PRIS_FRAC/PRICE upar. Naya party field = save.js FIELDS + VER.
