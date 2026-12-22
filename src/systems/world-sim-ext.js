/* world-sim-ext.js -- WorldSim ka EXTENSION (pure logic, seeded): bandit hideouts + looters, quest offers/active quests, auto-resolve battle, renown, village-raid "defend".
 * KYA KARTA HAI: world-sim.js ke prototype mein methods jodta hai (world-sim.js ke BAAD load karo): _ext() init, _extDaily(), _extStep(), _extArrive(i) hooks + public API
 *   (acceptQuest, clearHideout, autoResolve, defendRaid, addRenown ...). Phase 5 ke capture/siege/favor/story isi file ke neeche (marked).
 * KAISE KAAM KARTA HAI:
 *   - HIDEOUTS (<=6, cap D.caps.hideouts): seeded jagah (road ke paas, settlement se >=9 cell, aapas mein >=28). Har ek <=3 bandit parties; size = 4 + floor(day/10) + 2*playerLevel +- rand(3), cap 40.
 *     Hideout clear => cooldown 14 din, phir respawn. Bandits direct (off-road) low-security gaon (militia kam) ki taraf jaate hain (<= 40 cell), raid (world-sim._raid), phir wapas.
 *   - QUESTS: offers (settlement s ke notable: merchant/headman/landowner/lord) daily seeded generate, max 6 active. Reward = base + k*DM (DM 0.1..1.0 player power se). Time limit 6-60 din.
 *     Success relation +5, fail -5 (faction ke saath). Templates = data/quests.json.
 *   - AUTO-RESOLVE: power = sum(tierWeight*count)*morale; <=8 attrition rounds, har round loss = 14% * dushman power * (0.7..1.3 rng). Haarne wala party khatam, jeetne wala ka hissa gira.
 *   - DEFEND: bandits gaon par pahunche aur player <=15 cell door ho => 25 game-s ka intezaar (EV_DEFEND); player defend() kare (militia saath ladti hai) warna normal raid resolve.
 * COMPLEXITY: daily O(hideouts*3 + S + 6 quests), step O(1) (pending raid). SPACE: ~1 KB arrays. Caps D.caps (hideouts 6, perHideout 3, quests 6). Sab RNG = sim.rng. */
(function (root) {
  'use strict';
  const WS = root.WorldSim || (typeof require !== 'undefined' ? require('./world-sim.js').WorldSim : null), C = WS.C, P = WS.prototype;
  C.EV_DEFEND = 9; C.EV_CLEAR = 10; C.G_WAIT = 6;
  const NQ = 6;                                                                   // MAXQ (active quests)
  const QT = { deliver_goods: 0, village_tools: 1, village_animals: 2, protect_village: 3, clear_hideout: 4, kill_bandits: 5, lord_message: 6, escort_caravan: 7, train_troops: 8 };

  P._ext = function () {
    const S = this.S, H = this.D.caps.hideouts; this.nH = 0; this.hX = new Float32Array(H); this.hY = new Float32Array(H); this.hAlive = new Uint8Array(H); this.hCool = new Int16Array(H); this.hSeen = new Uint8Array(H); this.hN = new Uint8Array(H);
    // quest offers (per settlement) + active quests (<= 6)
    this.oType = new Int8Array(S).fill(-1); this.oA = new Int16Array(S); this.oB = new Int16Array(S); this.oDM = new Float32Array(S); this.oExp = new Int16Array(S);
    this.qType = new Int8Array(NQ).fill(-1); this.qA = new Int16Array(NQ); this.qB = new Int16Array(NQ); this.qC = new Int16Array(NQ); this.qStart = new Int16Array(NQ); this.qEnd = new Int16Array(NQ);
    this.qRew = new Int16Array(NQ); this.qFac = new Uint8Array(NQ); this.qGiver = new Int16Array(NQ); this.qProg = new Int16Array(NQ);
    this.pend = null; this.kills = 0; this.encImmune = 0;
    this._placeHideouts();
  };
  /* hideouts: random road-edge ke paas (4-8 cell door), settlement se >= 9, aapas mein >= 28, chalne yogya (nav.cost < 255) */
  P._placeHideouts = function () {
    const R = this.rng, nav = this.nav, E = nav.E, want = this.D.caps.hideouts, xy = { x: 0, y: 0 }, xy2 = { x: 0, y: 0 };
    for (let tries = 0; tries < 600 && this.nH < want; tries++) {
      const e = (R() * E) | 0, p = R() * nav.eLen[e]; nav.edgeXY(e, p, xy); nav.edgeXY(e, Math.min(nav.eLen[e], p + 1), xy2);
      let dx = xy2.y - xy.y, dy = -(xy2.x - xy.x); const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l; const off = (4 + R() * 4) * (R() < 0.5 ? -1 : 1), x = xy.x + dx * off, y = xy.y + dy * off;
      if (nav.cost(x, y) >= 255 || nav.ownerAt(x, y) === 8 || nav.ownerAt(x, y) === 9) continue;
      let ok = true; for (let s = 0; s < this.S && ok; s++) if (Math.hypot(nav.sx[s] - x, nav.sy[s] - y) < 9) ok = false;
      for (let h = 0; h < this.nH && ok; h++) if (Math.hypot(this.hX[h] - x, this.hY[h] - y) < 28) ok = false;
      if (ok) { this.hX[this.nH] = x; this.hY[this.nH] = y; this.hAlive[this.nH] = 1; this.nH++; }
    }
  };
  P.banditSize = function (R) { return Math.min(40, Math.max(3, 4 + Math.floor(this.day / 10) + 2 * this.plLevel + (((R() * 7) | 0) - 3))); };   // 4 + day/10 + 2*playerLevel +- rand(3), cap 40
  P.spawnBandit = function (h) {
    const i = this._spawn(C.P_BANDIT, 8, -1, -1, this.banditSize(this.rng), 0); if (i < 0) return -1;
    this.pCur[i] = -1; this.pHide[i] = h; this.pX[i] = this.pPX[i] = this.hX[h]; this.pY[i] = this.pPY[i] = this.hY[h]; this.pMode[i] = 1; this.pMorale[i] = 70; this.pGold[i] = 30 + ((this.rng() * 60) | 0); this.pTimer[i] = (this.rng() * 3) | 0; this.hN[h]++; return i;
  };
  P.clearHideout = function (h) {
    for (let i = 1; i < C.MAXP; i++) if (this.pAlive[i] && this.pType[i] === C.P_BANDIT && this.pHide[i] === h) this._kill(i);
    this.hAlive[h] = 0; this.hN[h] = 0; this.hCool[h] = 14; this.emit(C.EV_CLEAR, h, 0); this.questEvent('clear', h);                                  // cooldown 14 din
  };
  const _kill0 = P._kill;
  P._kill = function (i) { if (this.pAlive[i] && i && this.pType[i] === C.P_BANDIT && this.pHide[i] >= 0) this.hN[this.pHide[i]]--; _kill0.call(this, i); };

  /* ---- hooks ---- */
  P._extDaily = function () {
    const R = this.rng;
    for (let h = 0; h < this.nH; h++) {
      if (!this.hAlive[h]) { if (--this.hCool[h] <= 0) { this.hAlive[h] = 1; this.hCool[h] = 0; } continue; }
      if (this.hN[h] < this.D.caps.perHideout && R() < 0.35 && this.nType[C.P_BANDIT] < 18) this.spawnBandit(h);
    }
    for (let i = 1; i < C.MAXP; i++) if (this.pAlive[i] && this.pType[i] === C.P_BANDIT) this._banditThink(i, R);
    this._questDaily(R); this.encImmune = Math.max(0, this.encImmune);
  };
  P._banditThink = function (i, R) {
    if (this.pState[i] === C.ST_TRAVEL || this.pGoal[i] === C.G_WAIT) return; if (this.pTimer[i] > 0) { this.pTimer[i]--; return; }
    const h = this.pHide[i], hx = this.pX[i], hy = this.pY[i], pw = this.power(i); let best = -1, bd = 1e9;
    for (let s = 0; s < this.S; s++) { if (this.sKind[s] !== C.K_VILLAGE || this.sRaid[s] > 0) continue; const d = Math.hypot(this.nav.sx[s] - hx, this.nav.sy[s] - hy);
      if (d < 40 && d < bd && this.sMil[s] * 1.2 < pw * 0.9) { bd = d; best = s; } }                                            // low-security gaon (militia kam) <= 40 cell
    if (best >= 0 && R() < 0.6) this._direct(i, this.nav.sx[best], this.nav.sy[best], C.G_RAID, best);
  };
  P._direct = function (i, x, y, goal, target) { this.pMode[i] = 1; this.pTX[i] = x; this.pTY[i] = y; this.pState[i] = C.ST_TRAVEL; this.pGoal[i] = goal; this.pTarget[i] = target; };
  P._extArrive = function (i) {
    if (this.pType[i] === C.P_BANDIT) {
      if (this.pGoal[i] === C.G_RAID) {
        const s = this.pTarget[i], pl = Math.hypot(this.pX[0] - this.nav.sx[s], this.pY[0] - this.nav.sy[s]);
        if (pl < 15 && !this.pend) { this.pend = { i, s, t0: this.t }; this.pGoal[i] = C.G_WAIT; this.emit(C.EV_DEFEND, s, i); return; }   // player paas hai -> defend ka mauka (25 s)
        this._raid(i, s); this._banditHome(i); return;
      }
      this.pGoal[i] = C.G_NONE; this.pTimer[i] = 2 + ((this.rng() * 3) | 0);                                                    // hideout wapas pahunch gaye
    }
  };
  P._banditHome = function (i) { const h = this.pHide[i]; this._direct(i, this.hX[h], this.hY[h], C.G_HOME, -1); };
  P._extStep = function () {
    const p = this.pend; if (p && this.t - p.t0 > 25) { this.pend = null; if (this.pAlive[p.i]) { this._raid(p.i, p.s); this._banditHome(p.i); } }   // player ne defend nahi kiya -> normal raid
  };
  /* player defend: militia + player party vs looters. Return result ya null */
  P.defendRaid = function () {
    const p = this.pend; if (!p || !this.pAlive[p.i]) return null; const s = p.s, i = p.i; this.pend = null; const bonus = (this.sMil[s] * 1.2 + this.sGar[s] * 2.5) * 0.8;
    const r = this.autoResolve(0, i, bonus); if (r.win) { this.sLoy[s] = Math.min(100, this.sLoy[s] + 6); this.plRel[this.sOwner[s]] = Math.min(100, this.plRel[this.sOwner[s]] + 3); this.addRenown(2 + r.lossB / 5 | 0); this.questEvent('kill', i); }
    else { this._raid(i, s); this._banditHome(i); } return r;
  };

  /* ---- auto-resolve (a, b = party slots; bonusA = extra power for a, e.g. militia) ---- */
  P.autoResolve = function (a, b, bonusA) {
    const R = this.rng, pa0 = this.power(a), pb0 = this.power(b), bonus = bonusA || 0; let pa = pa0 + bonus, pb = pb0; const A0 = pa, B0 = pb;
    for (let r = 0; r < 8 && pa > 0 && pb > 0; r++) { const da = pb * 0.14 * (0.7 + 0.6 * R()), db = pa * 0.14 * (0.7 + 0.6 * R()); pa -= da; pb -= db; if (pa < A0 * 0.08 || pb < B0 * 0.08) break; }
    const win = pa > pb, sa = this.size(a), sb = this.size(b); let fa = 1 - Math.max(0, pa) / A0, fb = 1 - Math.max(0, pb) / B0; fa = Math.min(0.95, fa); fb = Math.min(0.95, fb);
    const own = A0 > 0 ? pa0 / A0 : 1; let lossA = Math.round(sa * (win ? fa : Math.max(fa, 0.5)) * own), lossB = win ? sb : Math.round(sb * fb);
    this.removeTroops(a, lossA); this.removeTroops(b, lossB); if (win && this.pAlive[b] && b !== 0) this._kill(b); if (!win && a !== 0) this._kill(a);
    const loot = win ? Math.round((this.pGold[b] || 0) + sb * 12) : 0, ren = win ? Math.max(1, Math.round(sb / 6)) : 0;
    if (a === 0) { if (win) { this.pGold[0] += loot; this.addRenown(ren); this.gainXp(sb * 3); this.kills += sb; } }
    return { win, lossA, lossB, loot, renown: ren, sizeA: sa, sizeB: sb, powA: Math.round(A0), powB: Math.round(B0) };
  };
  P.gainXp = function (xp) { let n = 0; for (let c = 0; c < 120; c++) if (this.plTroops[c]) n += this.plTroops[c]; if (!n) return; const per = xp / n; for (let c = 0; c < 120; c++) if (this.plTroops[c]) this.plXp[c] += per * this.plTroops[c]; };
  P.addRenown = function (n) { this.plRenown += n; const T = this.D.player.renownTiers; let t = 1; for (let k = 0; k < T.length; k++) if (this.plRenown >= T[k]) t = k + 2; if (t > this.pClan[0]) { this.pClan[0] = t; this.plLevel = t; this.emit(C.EV_QUEST, 100 + t, 0); } };   // renown 50/150/350/900 -> clanTier 2..5

  /* ---- quests ---- */
  P.questDM = function () { return Math.max(0.1, Math.min(1, 0.1 + 0.9 * Math.min(1, (this.power(0) + this.plRenown) / 500))); };
  P.activeQuests = function () { let n = 0; for (let q = 0; q < NQ; q++) if (this.qType[q] >= 0) n++; return n; };
  P._questDaily = function (R) {
    const T = this.D.quests, nav = this.nav, S = this.S;
    for (let s = 0; s < S; s++) {                                                                       // offers: expiry + naye (seeded, notable ki shart par)
      if (this.oType[s] >= 0 && this.day > this.oExp[s]) this.oType[s] = -1;
      if (this.oType[s] >= 0 || R() > T.offerChance) continue; const k = this.sKind[s]; if (k === C.K_VALE) continue; let t = -1, a = 0, b = 0;
      const town = k === C.K_TOWN || k === C.K_CAPITAL || k === C.K_FREE, village = k === C.K_VILLAGE;
      if (town) { const r = R(); if (r < 0.45) { t = QT.deliver_goods; a = (R() * 6) | 0; b = this._farSettlement(s, R, 100); } else if (r < 0.7) t = QT.kill_bandits; else if (r < 0.9) { t = QT.escort_caravan; b = this._farSettlement(s, R, 120); } else t = QT.lord_message; }
      else if (village) { const r = R(); if (this.sHearth[s] < 200 && r < 0.5) t = r < 0.25 ? QT.village_tools : QT.village_animals; else if (this._nearHideout(s, 30) >= 0 && r < 0.8) { t = QT.protect_village; b = this._nearHideout(s, 30); } else if (this._nearHideout(s, 55) >= 0) { t = QT.clear_hideout; b = this._nearHideout(s, 55); } else t = QT.train_troops; }
      else { t = R() < 0.5 ? QT.lord_message : QT.train_troops; }
      if (t === QT.deliver_goods && b < 0) continue; if (t === QT.escort_caravan && b < 0) continue; if (t === QT.lord_message) { a = this._lordOf(s); if (a < 0) continue; }
      if (t === QT.kill_bandits && this.nType[C.P_BANDIT] < 2) continue; if (t === QT.train_troops) a = 4 + ((R() * 6) | 0); if (t === QT.village_tools || t === QT.village_animals) a = 8 + ((R() * 12) | 0); if (t === QT.deliver_goods) a = a * 1000 + 10 + ((R() * 20) | 0);
      if (t === QT.kill_bandits) a = 2; this.oType[s] = t; this.oA[s] = a; this.oB[s] = b; this.oExp[s] = this.day + T.offerExpiry;
    }
    for (let q = 0; q < NQ; q++) if (this.qType[q] >= 0) this._questCheck(q);
  };
  P._farSettlement = function (s, R, maxCost) { const S = this.S; let n = 0, pick = -1; for (let d = 0; d < S; d++) if (d !== s && this.sKind[d] !== C.K_VALE && this.nav.dist[s * S + d] < maxCost && this.nav.dist[s * S + d] > 25) { n++; if (R() * n < 1) pick = d; } return pick; };
  P._nearHideout = function (s, r) { for (let h = 0; h < this.nH; h++) if (this.hAlive[h] && Math.hypot(this.hX[h] - this.nav.sx[s], this.hY[h] - this.nav.sy[s]) < r) return h; return -1; };
  P._lordOf = function (s) { const f = this.sOwner[s]; for (let i = 1; i < C.MAXP; i++) if (this.pAlive[i] && this.pType[i] === C.P_LORD && this.pFac[i] === f) return i; return -1; };
  P.questTemplate = function (t) { return this.D.quests.templates[t]; };
  /* accept offer of settlement s: free slot, reward = base + k*DM, time limit random in template range. Return {ok,msg,q} */
  P.acceptQuest = function (s) {
    const t = this.oType[s]; if (t < 0) return { ok: false, msg: 'No quest' }; let q = -1; for (let k = 0; k < NQ; k++) if (this.qType[k] < 0) { q = k; break; } if (q < 0) return { ok: false, msg: 'Quest log full (6)' };
    const T = this.questTemplate(t), dm = this.questDM(), R = this.rng, days = T.days[0] + ((R() * (T.days[1] - T.days[0] + 1)) | 0);
    this.qType[q] = t; this.qA[q] = this.oA[s]; this.qB[q] = this.oB[s]; this.qC[q] = -1; this.qStart[q] = this.day; this.qEnd[q] = this.day + days; this.qRew[q] = Math.round(T.base + T.k * dm); this.qFac[q] = this.sOwner[s]; this.qGiver[q] = s; this.qProg[q] = 0;
    if (t === QT.escort_caravan) { const i = this._spawn(C.P_CARAVAN, this.sOwner[s], s, s, 10, 0); if (i < 0 || !this.goto(i, this.qB[q])) { this.qType[q] = -1; if (i >= 0) this._kill(i); return { ok: false, msg: 'No caravan available' }; } this.pTarget[i] = -2 - q; this.qC[q] = i; this.pCargoG[i] = -1; }
    if (t === QT.protect_village) { const h = this.qB[q], i = this.spawnBandit(h); if (i >= 0) { this.pMorale[i] = 90; this._direct(i, this.nav.sx[s], this.nav.sy[s], C.G_RAID, s); this.qC[q] = i; } }
    this.oType[s] = -1; return { ok: true, q, msg: 'Quest accepted' };
  };
  P.abandonQuest = function (q) { if (this.qType[q] < 0) return; this._failQuest(q, 'abandoned'); };
  P._completeQuest = function (q) { const r = this.qRew[q]; this.pGold[0] += r; this.addRenown(Math.max(1, (r / 20) | 0)); this.plRel[this.qFac[q]] = Math.min(100, (this.plRel[this.qFac[q]] || 0) + 5); this.emit(C.EV_QUEST, 1, this.qType[q]); this.qType[q] = -1; };
  P._failQuest = function (q) { this.plRel[this.qFac[q]] = Math.max(-100, (this.plRel[this.qFac[q]] || 0) - 5); this.emit(C.EV_QUEST, 2, this.qType[q]); this.qType[q] = -1; };
  /* event se: 'clear' h | 'kill' partyIdx */
  P.questEvent = function (ev, v) {
    for (let q = 0; q < NQ; q++) { const t = this.qType[q]; if (t < 0) continue;
      if (ev === 'clear' && t === QT.clear_hideout && this.qB[q] === v) this._completeQuest(q);
      else if (ev === 'kill' && t === QT.kill_bandits && ++this.qProg[q] >= this.qA[q]) this._completeQuest(q); }
  };
  P._questCheck = function (q) {
    const t = this.qType[q]; if (t < 0) return;
    if (t === QT.protect_village) { const s = this.qGiver[q], i = this.qC[q], alive = i >= 0 && this.pAlive[i] && this.pType[i] === C.P_BANDIT; if (this.sLastRaided[s] >= this.qStart[q]) return this._failQuest(q); if (!alive || this.day >= this.qEnd[q]) return this._completeQuest(q); }
    else if (t === QT.escort_caravan) { const i = this.qC[q]; if (!(i >= 0 && this.pAlive[i] && this.pTarget[i] === -2 - q)) return this._failQuest(q);
      let danger = false; for (let b = 1; b < C.MAXP && !danger; b++) if (this.pAlive[b] && this.pType[b] === C.P_BANDIT && Math.hypot(this.pX[b] - this.pX[i], this.pY[b] - this.pY[i]) < 8) danger = true;
      if (danger && Math.hypot(this.pX[0] - this.pX[i], this.pY[0] - this.pY[i]) > 8 && this.rng() < 0.4) { this._kill(i); return this._failQuest(q); } }
    else if (t === QT.train_troops) { let n = 0; for (let c = 0; c < 120; c++) if ((c % 5) >= 2) n += this.plTroops[c]; if (n >= this.qA[q]) return this._completeQuest(q); }
    if (this.qType[q] >= 0 && this.day > this.qEnd[q]) this._failQuest(q);
  };
  /* caravan _arrive hook: escort quest complete */
  const _arrive0 = P._arrive;
  P._arrive = function (i) { if (this.pType[i] === C.P_CARAVAN && this.pTarget[i] <= -2) { const q = -2 - this.pTarget[i]; if (this.qType[q] === QT.escort_caravan && this.qC[q] === i) { this._kill(i); this._completeQuest(q); return; } } _arrive0.call(this, i); };
  /* party (slot lord) ke paas player (message quest) -- Campaign.poll() 2 Hz */
  P.questProximity = function () { for (let q = 0; q < NQ; q++) if (this.qType[q] === QT.lord_message) { const i = this.qA[q]; if (this.pAlive[i] && Math.hypot(this.pX[i] - this.pX[0], this.pY[i] - this.pY[0]) < 3) this._completeQuest(q); else if (!this.pAlive[i]) this._failQuest(q); } };
  /* settlement s par turn-in: deliver_goods / tools / animals -- inv = Float32Array(6) (Campaign.inv). Return #completed */
  P.questTurnIn = function (s, inv) {
    let n = 0; for (let q = 0; q < NQ; q++) { const t = this.qType[q]; if (t < 0) continue;
      if (t === QT.deliver_goods && this.qB[q] === s) { const g = (this.qA[q] / 1000) | 0, need = this.qA[q] % 1000; if (inv[g] >= need) { inv[g] -= need; this.stock[s * C.NG + g] += need; this._completeQuest(q); n++; } }
      else if ((t === QT.village_tools || t === QT.village_animals) && this.qGiver[q] === s) { const g = t === QT.village_tools ? 3 : 1; if (inv[g] >= this.qA[q]) { inv[g] -= this.qA[q]; this.stock[s * C.NG + g] += this.qA[q]; this.sProsp[s] += 80; this._completeQuest(q); n++; } } }
    return n;
  };
  /* title text: t template, a/b params, giver settlement (offer ya active quest dono ke liye) */
  P._fmt = function (t, a, b, giver) {
    const T = this.questTemplate(t), nm = s => this.J.settlements[s].name, qty = t === QT.deliver_goods ? a % 1000 : a;
    return T.title.replace('{qty}', qty).replace('{good}', t === QT.deliver_goods ? this.D.goods[(a / 1000) | 0].name.toLowerCase() : '').replace('{dest}', t === QT.deliver_goods || t === QT.escort_caravan ? nm(b) : '')
      .replace('{village}', nm(giver)).replace('{lord}', t === QT.lord_message ? this.partyName(a) : '');
  };
  P.questText = function (q) { return this._fmt(this.qType[q], this.qA[q], this.qB[q], this.qGiver[q]); };
  P.offerText = function (s) { return this._fmt(this.oType[s], this.oA[s], this.oB[s], s); };
  P.offerReward = function (s) { const T = this.questTemplate(this.oType[s]); return Math.round(T.base + T.k * this.questDM()); };
  /* quest target (map marker) -> out {x,y}; false agar nahi */
  P.questTarget = function (q, out) {
    const t = this.qType[q]; if (t < 0) return false;
    if (t === QT.deliver_goods || t === QT.escort_caravan) { out.x = this.nav.sx[this.qB[q]]; out.y = this.nav.sy[this.qB[q]]; return true; }
    if (t === QT.village_tools || t === QT.village_animals || t === QT.protect_village || t === QT.train_troops || t === QT.kill_bandits) { out.x = this.nav.sx[this.qGiver[q]]; out.y = this.nav.sy[this.qGiver[q]]; return true; }
    if (t === QT.clear_hideout) { out.x = this.hX[this.qB[q]]; out.y = this.hY[this.qB[q]]; this.hSeen[this.qB[q]] = 1; return true; }
    if (t === QT.lord_message && this.pAlive[this.qA[q]]) { out.x = this.pX[this.qA[q]]; out.y = this.pY[this.qA[q]]; return true; } return false;
  };
  /* ===================== PHASE 5: capture / siege / favor / factions / defeat / story / AI battles ===================== */
  C.EV_CAPTURE = 4; C.EV_STORY = 8; C.EV_DEFEAT = 11;
  const ext0 = P._ext; P._ext = function () { ext0.call(this); this._ext5(); };
  P._ext5 = function () { this.favor = new Int16Array(10); this.plFac = 9; this.plRank = 0; this.siege = null; this.storyFlags = 0; this.capPending = -1; this.lastDefeat = null; this.fiefs = 0; };   // fiefs = 0 (FIX Phase 8: pehle din 1 tak undefined => save corrupt)
  const KMUL = [1.0, 1.2, 1.5, 1.8, 1.2, 1.0];                                       // defence multiplier by settlement kind (village, town, castle, capital, free, vale)
  P.rankOf = function (f) { const R = this.D.player.favorRanks, v = this.favor[f]; return v >= R[2] ? 3 : (v >= R[1] ? 2 : (v >= R[0] ? 1 : 0)); };       // favor 100 / 400 / 1000 = Vassal / Warlord / King
  P.rankName = function (f) { const r = this.rankOf(f); return r ? this.D.player.rankNames[r - 1] : 'none'; };
  P.addFavor = function (f, n) { if (f < 0 || f > 7) return; this.favor[f] = Math.max(0, Math.min(2000, this.favor[f] + n)); if (f === this.plFac) this.plRank = this.rankOf(f); };
  /* faction join (favor >= 100 chahiye) -- party us faction ki ho jati hai: uske dushman tumhare dushman, stipend milta hai */
  P.joinFaction = function (f) { if (f > 7 || this.rankOf(f) < 1 || this.plFac === f) return false; this.plFac = f; this.pFac[0] = f; this.plRank = this.rankOf(f); for (let e = 0; e < 8; e++) if (this.isWar(f, e)) this.plRel[e] = Math.min(this.plRel[e], -30); this.emit(C.EV_QUEST, 110, f); return true; };
  P.leaveFaction = function () { this.plFac = 9; this.pFac[0] = 9; this.plRank = 0; };
  P.declareWar = function (a) { const f = this.plFac; if (a === f || a > 7) return false; if (f < 8 && this.plRank < 2) return false; if (this.isWar(f, a)) return false; this._declare(f, a); if (f < 8) this.plRel[a] = Math.min(this.plRel[a], -40); return true; };
  P.hostileToPlayer = function (i) { const ty = this.pType[i]; if (ty === C.P_BANDIT) return true; if (ty !== C.P_LORD && ty !== C.P_PATROL) return false; const f = this.pFac[i]; return this.isWar(this.pFac[0], f) || this.plRel[f] <= -20; };
  P.defPower = function (s) { return (this.sMil[s] * 1.2 + this.sGar[s] * 2.5) * KMUL[this.sKind[s]] * (this.sLoy[s] > 70 ? 1.1 : 1); };
  P._duel = function (pa0, pb0) { const R = this.rng; let pa = pa0, pb = pb0; for (let r = 0; r < 8 && pa > 0 && pb > 0; r++) { const da = pb * 0.14 * (0.7 + 0.6 * R()), db = pa * 0.14 * (0.7 + 0.6 * R()); pa -= da; pb -= db; if (pa < pa0 * 0.08 || pb < pb0 * 0.08) break; } return { win: pa > pb, fa: Math.min(0.95, 1 - Math.max(0, pa) / pa0), fb: Math.min(0.95, 1 - Math.max(0, pb) / pb0) }; };
  /* settlement par hamla: haste=true => turant assault (dushman +25%); warna startSiege (3 din wait, har din dushman -15%) */
  P.canAttack = function (s) { const o = this.sOwner[s]; return o !== this.plFac && !(this.plFac < 8 && o === this.plFac) && Math.hypot(this.nav.sx[s] - this.pX[0], this.nav.sy[s] - this.pY[0]) < 2.6; };
  P.startSiege = function (s) { if (this.siege || !this.canAttack(s)) return false; this.siege = { s, day0: this.day, days: 3 }; return true; };      // 3 = SIEGE_DAYS ("N din wait")
  P.cancelSiege = function () { this.siege = null; };
  P.assault = function (s, haste) { return this._storm(s, haste ? 1.25 : Math.pow(0.85, this.siege ? this.day - this.siege.day0 : 0)); };
  P._storm = function (s, dmul) {
    if (!this.canAttack(s)) return null; const pa = this.power(0), pb = this.defPower(s) * dmul, d = this._duel(pa, Math.max(1, pb)), sz = this.size(0), loss = Math.round(sz * d.fa * (d.win ? 0.6 : 1));
    this.removeTroops(0, loss); const old = this.sOwner[s]; this.siege = null; const res = { win: d.win, lossA: loss, lossB: Math.round((this.sMil[s] + this.sGar[s]) * d.fb), s, old, renown: 0, loot: 0 };
    this.sGar[s] = Math.max(0, (this.sGar[s] * (1 - d.fb)) | 0); this.sMil[s] = Math.max(0, (this.sMil[s] * (1 - d.fb)) | 0);
    if (d.win) { res.renown = 10 + 6 * KMUL[this.sKind[s]] | 0; this.addRenown(res.renown); this.capture(s, this.plFac < 8 ? this.plFac : 9, true); this.capPending = s; this.gainXp(res.lossB * 4); }
    else { res.penalty = this.playerDefeated().text; } return res;
  };
  P.capture = function (s, newOwner, byPlayer) {
    const old = this.sOwner[s]; this.sOwner[s] = newOwner; this.sLoy[s] = 30; this.sGar[s] = Math.max(12, (this.sGar[s] * 0.5) | 0); this.sRaid[s] = 0; this.pool.fill(0, s * 9, s * 9 + 9); this._recalc(s); this.emit(C.EV_CAPTURE, s, newOwner);
    if (byPlayer) { if (this.plFac === 9 && old < 8 && !this.isWar(9, old)) this._declare(9, old); this.plRel[old] = Math.max(-100, this.plRel[old] - 40); for (let f = 0; f < 8; f++) if (this.isWar(f, old)) this.addFavor(f, 30 * KMUL[this.sKind[s]] | 0); if (this.plFac < 8) this.addFavor(this.plFac, 40); }
  };
  /* capture ke baad: sack (loot, prosperity -40%, loyalty -20) ya develop (loyalty +10, prosperity +10%) */
  P.sackOrDevelop = function (s, sack) { if (sack) { const loot = Math.round(this.sProsp[s] * 0.3 + this.sPop[s] * 0.02); this.pGold[0] += loot; this.sProsp[s] *= 0.6; this.sHearth[s] = Math.max(40, (this.sHearth[s] * 0.7) | 0); this.sLoy[s] = Math.max(0, this.sLoy[s] - 20); this._recalc(s); this.capPending = -1; return loot; } this.sLoy[s] = Math.min(100, this.sLoy[s] + 10); this.sProsp[s] *= 1.1; this.capPending = -1; return 0; };
  /* player haara / party bikhri: 50% pakda (gold -50%, door ke gaon mein chhoda) ya bhaag gaya; kam se kam 8 volunteer -- game over nahi */
  P.playerDefeated = function () {
    const R = this.rng, captured = R() < 0.5; let best = -1, bd = 1e9; for (let s = 0; s < this.S; s++) { const d = Math.hypot(this.nav.sx[s] - this.pX[0], this.nav.sy[s] - this.pY[0]) + (this.sOwner[s] === 8 || this.sOwner[s] === this.plFac ? 0 : 25); if (d < bd) { bd = d; best = s; } }
    let txt; if (captured) { this.pGold[0] = Math.floor(this.pGold[0] / 2); txt = 'You were captured and released after a ransom (half your gold).'; for (let k = 0; k < 2000; k++) this.step(); } else txt = 'You escaped in the chaos with what you could carry.';
    const T = this.plTroops; if (this.size(0) < 8) { T[this.sOwner[best] < 8 ? this.sOwner[best] * 15 : 75] += 8; txt += ' Local volunteers join you.'; } this.syncPlayer(); this.pMorale[0] = 40; this.lastDefeat = { node: best, captured, text: txt };
    this.emit(C.EV_DEFEAT, best, captured ? 1 : 0); return this.lastDefeat;
  };
  /* AI parties jo haar jaayein: lord kabhi marta nahi (rout: 8 T1, morale 25, ghar bhaagta), baaki khatam */
  P._defeated = function (i) { if (this.pType[i] === C.P_LORD) { const o = i * 5; for (let t = 0; t < 5; t++) this.pTier[o + t] = 0; this.pTier[o] = 8; this.pMorale[i] = 25; this.pGold[i] = 0; const h = this.pHome[i]; if (this.pCur[i] >= 0 && h >= 0 && h !== this.pCur[i]) this.goto(i, h); else this.pState[i] = C.ST_IDLE; this.pTimer[i] = 3; this.pGoal[i] = C.G_HOME; } else this._kill(i); };
  /* autoResolve ke endings override: lords marte nahi */
  P.autoResolve = function (a, b, bonusA) {
    const pa0 = this.power(a), pb0 = this.power(b), bonus = bonusA || 0, A0 = pa0 + bonus, d = this._duel(A0, Math.max(1, pb0)), win = d.win, sa = this.size(a), sb = this.size(b);
    const own = A0 > 0 ? pa0 / A0 : 1, lossA = Math.round(sa * (win ? d.fa : Math.max(d.fa, 0.5)) * own), lossB = win ? sb : Math.round(sb * d.fb);
    this.removeTroops(a, lossA); if (this.pAlive[b]) this.removeTroops(b, lossB);
    const killedType = this.pType[b], loot = win ? Math.round((this.pGold[b] || 0) + sb * 12) : 0, ren = win ? Math.max(1, Math.round(sb / 6)) : 0;
    if (win && b !== 0 && this.pAlive[b]) this._defeated(b); if (!win && a !== 0 && this.pAlive[a]) this._defeated(a);
    const res = { win, lossA, lossB, loot, renown: ren, sizeA: sa, sizeB: sb, powA: Math.round(A0), powB: Math.round(pb0) };
    if (a === 0) { if (win) { this.pGold[0] += loot; this.addRenown(ren); this.gainXp(sb * 3); this.kills += sb; if (killedType === C.P_BANDIT) this.questEvent('kill', b); for (let f = 0; f < 8; f++) if (f !== this.pFac[b] && this.isWar(f, this.pFac[b]) && this.pFac[b] < 8) this.addFavor(f, Math.max(1, (sb / 10) | 0)); } else res.penalty = this.playerDefeated().text; }
    return res;
  };
  /* ---- daily (Phase 5): fief income, rebellion, siege timer, AI vs AI battles + capture, lord respawn, story ---- */
  const daily4 = P._extDaily;
  P._extDaily = function () {
    daily4.call(this); const R = this.rng;
    let fiefs = 0; for (let s = 0; s < this.S; s++) if (this.sOwner[s] === this.plFac || this.sOwner[s] === 9) {
      if (this.sOwner[s] !== this.sOrig[s] || this.sOwner[s] === 9) { fiefs++; this.pGold[0] += this.sProsp[s] * 0.003 + this.sHearth[s] * 0.02;                          // fief income/day
        if (this.sLoy[s] <= 15 && this.sMil[s] > 1.4 * this.sGar[s]) { const o = this.sOrig[s] === 9 ? 8 : this.sOrig[s]; this.sOwner[s] = o; this.sLoy[s] = 45; this.emit(C.EV_CAPTURE, s, o | 256); } } }     // REBELLION (loyalty<=15 AND militia > 1.4*garrison)
    this.fiefs = fiefs; if (this.plFac < 8) this.pGold[0] += [0, 40, 120, 300][this.plRank] || 0;                                                                                       // faction stipend
    if (this.siege && this.day - this.siege.day0 >= this.siege.days) { const s = this.siege.s; this.siegeResult = this._storm(s, Math.pow(0.85, this.siege.days)); this.siege = null; this.emit(C.EV_CAPTURE, s, 512 | (this.siegeResult && this.siegeResult.win ? 1 : 0)); }
    this._aiBattles(R); this._respawnLords(R); this.storyCheck(false);
  };
  P._aiBattles = function (R) {
    for (let i = 1; i < C.MAXP; i++) { if (!this.pAlive[i] || (this.pType[i] !== C.P_LORD && this.pType[i] !== C.P_PATROL)) continue;
      for (let j = i + 1; j < C.MAXP; j++) { if (!this.pAlive[j] || (this.pType[j] !== C.P_LORD && this.pType[j] !== C.P_PATROL) || !this.isWar(this.pFac[i], this.pFac[j])) continue; if (Math.hypot(this.pX[i] - this.pX[j], this.pY[i] - this.pY[j]) < 6) { this.autoResolve(i, j, 0); break; } } }
  };
  /* lord settlement capture (_raid override): jung mein, lord strong (power > 1.6*defence) aur target castle/town/capital => 50% capture */
  const raid4 = P._raid;
  P._raid = function (i, s) {
    if (this.pType[i] === C.P_LORD && this.sKind[s] !== C.K_VILLAGE && this.sKind[s] !== C.K_VALE && this.sOwner[s] !== this.pFac[i]) {                    // AI siege (castle/town/capital): har hamla garrison ghatata hai, kamzor padne par capture
      const f = this.power(i) / Math.max(1, this.defPower(s));
      if (f > 1.3 && this.rng() < 0.6) { this.pGold[i] += 150; this._lose(i, 0.12); this.capture(s, this.pFac[i], false); return; }
      this.sGar[s] = (this.sGar[s] * 0.8) | 0; this.sMil[s] = (this.sMil[s] * 0.9) | 0; this.sProsp[s] = Math.max(300, this.sProsp[s] - 100); this._lose(i, 0.08); this.sRaid[s] = 7; this.emit(C.EV_RAID, s, i); return; }
    raid4.call(this, i, s);
  };
  P._respawnLords = function (R) { /* defeated lords marte nahi (rout) -- yahan sirf safety: cap se kam ho to kuch nahi */ };
  /* ---- story milestones (data/campaign.json story[]) ---- */
  /* Phase 7: 8 milestones (= 8 story chapters). Types: day (+renown, ya 2x din), renown (alt = din), fiefs (alt = renown), vale (alt renown), rank. */
  P.storyCheck = function (vale) {
    const S = this.D.story; if (!S) return; for (let k = 0; k < S.length; k++) { if (this.storyFlags & (1 << k)) continue; const w = S[k].when; let ok = false;
      if (w.type === 'day') ok = this.day >= w.v && (!w.renown || this.plRenown >= w.renown || this.day >= w.v * 2); else if (w.type === 'fiefs') ok = this.fiefs >= w.v || this.plRenown >= w.alt; else if (w.type === 'renown') ok = this.plRenown >= w.v || (w.alt && this.day >= w.alt); else if (w.type === 'vale') ok = !!vale || this.plRenown >= w.alt; else if (w.type === 'rank') ok = this.plRank >= w.v || this.fiefs >= (w.fiefs || 99);
      if (ok) { this.storyFlags |= 1 << k; this.emit(C.EV_STORY, k, 0); return; } }                                                   // ek baar mein ek milestone
  };
  P.advanceDays = function (n) { for (let k = 0; k < n * C.DAY_STEPS; k++) this.step(); };

  WS.QT = QT; WS.NQ = NQ;
  if (typeof module !== 'undefined') module.exports = { WorldSim: WS };
})(typeof window !== 'undefined' ? window : globalThis);
// end of world-sim-ext.js -- Phase 4 complete (hideouts, bandits, quests, auto-resolve, defend). Phase 5 neeche jodna.
