/* campaign.js -- CAMPAIGN PLAYER ACTIONS (pure logic: na Phaser, na DOM, na Math.random) -- WorldSim ke upar.
 * KYA KARTA HAI: player ka inventory (6 goods), trade (buy/sell + slippage), recruit (settlement ke pool se, civ ke apne unit), party management (upgrade/disband), wages summary.
 *   (Phase 4: quests; Phase 5: battle/capture/favor yahin jodte hain -- neeche marked sections.)
 * KAISE KAAM KARTA HAI:
 *   - TRADE: market price = sim.price (base*clamp((demand+1)/(stock+1), .5, 2.5)). Ek transaction mein har unit par +-3% slippage: buy price *1.03 har unit, sell *0.97 har unit.
 *     Sell par 5% spread (SELL_SPREAD) -- caravans ki price-gap se munafa phir bhi possible. Trade ke baad stock badalta hai => price turant recompute (sim._p).
 *     CARGO: weight limit = 60 + 4*partySize (GOODS w[] se). bestSell(g, from) = road-cost <= 140 ke andar sabse achha sell price (UI "profit hint").
 *   - RECRUIT: settlement pool (sim.pool: role x tier1-3, daily refill prosperity se). Unit us settlement ke owner civ ka (neutral = s%8). Village volunteers sasta (x0.8, T1);
 *     town/castle "tavern" mercenary T2-3 x1.5 mehnga. Relation se +-25% daily discount; relation < -30 => bhartee band. Party size cap = sim.partySizeCap() (20+25*clanTier+5*lead).
 *   - PARTY: player troops = sim.plTroops[civ*15 + role*5 + tier-1] + plXp. Upgrade: gold (upgradeCost) + xp (upgradeXp) per unit; Disband: seedha kam.
 * Sab event-level (button click) -- per-frame nahi, isliye chhote array alloc theek. Constants: data/campaign.json. */
(function (root) {
  'use strict';
  const SELL_SPREAD = 0.95, SLIP = 0.03, NG = 6;               // SELL_SPREAD/SLIP badlo to trading ka munafa badlega (bench-world "arbitrage" check dekho)
  class Campaign {
    constructor(sim, roster) { this.sim = sim; this.D = sim.D; this.roster = roster || null; this.inv = new Float32Array(NG); this.stats = { traded: 0, profit: 0 }; this._ext && this._ext(); }

    /* ---------- cargo ---------- */
    cargoWeight() { let w = 0; for (let g = 0; g < NG; g++) w += this.inv[g] * this.D.goods[g].w; return w; }
    cargoLimit() { return 60 + 4 * this.sim.size(0); }
    gold() { return this.sim.pGold[0]; }

    /* ---------- trade ---------- */
    buyPrice(s, g) { return this.sim.price[s * NG + g]; }
    sellPrice(s, g) { return this.sim.price[s * NG + g] * SELL_SPREAD; }
    /* n unit khareedne ka kul daam (slippage ke saath), stock se zyada nahi */
    buyQuote(s, g, n) { let c = 0, q = 1; const p = this.buyPrice(s, g); for (let k = 0; k < n; k++) { c += p * q; q *= 1 + SLIP; } return c; }
    sellQuote(s, g, n) { let c = 0, q = 1; const p = this.sellPrice(s, g); for (let k = 0; k < n; k++) { c += p * q; q *= 1 - SLIP; } return c; }
    maxBuy(s, g) {
      const w = this.D.goods[g].w; let n = Math.min(Math.floor(this.sim.stock[s * NG + g]), Math.floor((this.cargoLimit() - this.cargoWeight()) / w)); if (n < 0) n = 0;
      while (n > 0 && this.buyQuote(s, g, n) > this.sim.pGold[0]) n--; return n;
    }
    buy(s, g, n) {
      const sim = this.sim; n = Math.min(n, this.maxBuy(s, g)); if (n <= 0) return { ok: false, msg: this.sim.stock[s * NG + g] < 1 ? 'Out of stock' : (this.cargoWeight() >= this.cargoLimit() - 0.01 ? 'Cargo full' : 'Not enough gold') };
      const cost = this.buyQuote(s, g, n); sim.pGold[0] -= cost; this.inv[g] += n; const o = s * NG + g; sim.stock[o] -= n; sim.price[o] = sim._p(o, g); this.stats.traded += n; return { ok: true, n, cost, msg: 'Bought ' + n + ' ' + this.D.goods[g].name };
    }
    sell(s, g, n) {
      const sim = this.sim; n = Math.min(n, Math.floor(this.inv[g])); if (n <= 0) return { ok: false, msg: 'Nothing to sell' };
      const gain = this.sellQuote(s, g, n); sim.pGold[0] += gain; this.inv[g] -= n; const o = s * NG + g; sim.stock[o] += n; sim.price[o] = sim._p(o, g); this.stats.traded += n; return { ok: true, n, gain, msg: 'Sold ' + n + ' ' + this.D.goods[g].name };
    }
    /* g ka sabse achha sell price (spread ke baad) jo `from` se road-cost <= 140 par ho. Return {s, price} ya s=-1 */
    bestSell(g, from) {
      const sim = this.sim, S = sim.S, nav = sim.nav; let b = -1, bp = 0;
      for (let d = 0; d < S; d++) { if (d === from || nav.dist[from * S + d] > 140) continue; const p = this.sellPrice(d, g); if (p > bp) { bp = p; b = d; } } return { s: b, price: bp };
    }

    /* ---------- recruit ---------- */
    civOf(s) { const o = this.sim.sOwner[s]; return o < 8 ? o : s % 8; }                       // neutral settlement (Crossing/Vale): s%8 civ ke mercenary
    unitName(civ, role, tier) {
      const r = this.roster && this.roster[this.sim.J.civs[civ].id]; const base = r ? r.roles[role].name : (this.sim.J.civs[civ].name + ' ' + this.D.roleNames[role]);
      return this.D.tierPrefix[tier - 1] + base;
    }
    recruitCost(s, tier) {
      const k = this.sim.sKind[s], village = (k === 0 || k === 5), rel = this.sim.plRel[this.sim.sOwner[s]] || 0;
      const m = village ? 0.8 : (tier >= 2 ? 1.5 : 1.2);                                         // village volunteers x0.8; tavern mercenary T1 x1.2 / T2+ x1.5
      return Math.max(5, Math.round(this.D.recruitCost[tier - 1] * m * (1 - rel / 400)));
    }
    /* settlement s ke recruit options: [{role,tier,count,cost,wage,name,civ}] -- relation < -30 => [] */
    recruitList(s) {
      const sim = this.sim, out = []; if ((sim.plRel[sim.sOwner[s]] || 0) < -30) return out; const civ = this.civOf(s);
      for (let r = 0; r < 3; r++) for (let t = 1; t <= 3; t++) { const n = sim.pool[s * 9 + r * 3 + t - 1]; if (n > 0) out.push({ role: r, tier: t, count: n, cost: this.recruitCost(s, t), wage: this.D.wage[t - 1], name: this.unitName(civ, r, t), civ }); }
      return out;
    }
    recruit(s, role, tier, n) {
      const sim = this.sim, pi = s * 9 + role * 3 + tier - 1, cost1 = this.recruitCost(s, tier), room = sim.partySizeCap() - sim.size(0);
      n = Math.min(n, sim.pool[pi], room, Math.floor(sim.pGold[0] / cost1)); if (n <= 0) return { ok: false, msg: room <= 0 ? 'Party is full (raise your clan tier)' : (sim.pGold[0] < cost1 ? 'Not enough gold' : 'No recruits left') };
      sim.pool[pi] -= n; sim.pGold[0] -= n * cost1; sim.plTroops[this.civOf(s) * 15 + role * 5 + tier - 1] += n; sim.syncPlayer(); return { ok: true, n, msg: 'Recruited ' + n + ' ' + this.unitName(this.civOf(s), role, tier) };
    }

    /* ---------- party ---------- */
    stacks() {
      const sim = this.sim, T = sim.plTroops, out = [];
      for (let c = 0; c < 120; c++) if (T[c] > 0) { const civ = (c / 15) | 0, role = ((c % 15) / 5) | 0, tier = (c % 5) + 1; out.push({ idx: c, civ, role, tier, count: T[c], xp: sim.plXp[c], name: this.unitName(civ, role, tier), wage: this.D.wage[tier - 1],
        upCost: tier < 5 ? this.D.upgradeCost[tier - 1] : 0, upXp: tier < 5 ? this.D.upgradeXp[tier - 1] : 0, canUp: tier < 5 ? Math.min(T[c], Math.floor(sim.plXp[c] / this.D.upgradeXp[tier - 1])) : 0 }); }
      return out;
    }
    wagesPerDay() { const sim = this.sim; let w = 0; for (let t = 0; t < 5; t++) w += sim.pTier[t] * this.D.wage[t]; return w; }
    upgrade(idx, n) {
      const sim = this.sim, T = sim.plTroops, tier = (idx % 5) + 1; if (tier >= 5) return { ok: false, msg: 'Max tier' };
      const cu = this.D.upgradeCost[tier - 1], xu = this.D.upgradeXp[tier - 1]; n = Math.min(n, T[idx], Math.floor(sim.plXp[idx] / xu), Math.floor(sim.pGold[0] / cu));
      if (n <= 0) return { ok: false, msg: sim.plXp[idx] < xu ? 'Not enough experience yet' : 'Not enough gold' };
      T[idx] -= n; T[idx + 1] += n; sim.plXp[idx] -= n * xu; sim.plXp[idx + 1] += 0; sim.pGold[0] -= n * cu; sim.syncPlayer(); return { ok: true, n, msg: 'Upgraded ' + n + ' troops' };
    }
    disband(idx, n) { const sim = this.sim; n = Math.min(n, sim.plTroops[idx]); if (n <= 0) return { ok: false, msg: 'None' }; const per = sim.plXp[idx] / sim.plTroops[idx]; sim.plTroops[idx] -= n; sim.plXp[idx] -= per * n; sim.syncPlayer(); return { ok: true, n, msg: 'Disbanded ' + n }; }
  }
  /* ---------- Phase 4: quests / encounters / hideouts ---------- */
  Campaign.prototype.offerAt = function (s) { const sim = this.sim; return sim.oType[s] < 0 ? null : { s, text: sim.offerText(s), reward: sim.offerReward(s), exp: sim.oExp[s] - sim.day, giver: ['merchant', 'headman', 'landowner', 'lord'][sim.questTemplate(sim.oType[s]).giver === 'merchant' ? 0 : (sim.questTemplate(sim.oType[s]).giver === 'headman' ? 1 : (sim.questTemplate(sim.oType[s]).giver === 'landowner' ? 2 : 3))] }; };
  Campaign.prototype.journal = function () { const sim = this.sim, out = []; for (let q = 0; q < 6; q++) if (sim.qType[q] >= 0) out.push({ q, text: sim.questText(q), reward: sim.qRew[q], left: sim.qEnd[q] - sim.day, fac: sim.factionName(sim.qFac[q]) }); return out; };
  /* settlement par turn-in (deliver/tools/animals) -- Return #completed */
  Campaign.prototype.turnIn = function (s) { return this.sim.questTurnIn(s, this.inv); };
  /* 2 Hz: lord-message proximity + hideout discovery (player <= 14 cell). Return nothing. */
  Campaign.prototype.poll = function () { const sim = this.sim; sim.questProximity(); const J = sim.J, vi = J.settlements.findIndex(s => s.kind === 'vale'); sim.storyCheck(vi >= 0 && Math.hypot(sim.nav.sx[vi] - sim.pX[0], sim.nav.sy[vi] - sim.pY[0]) < 6);   // story milestones (Hollow Vale ke paas = 3rd)
    if (sim.siege && Math.hypot(sim.nav.sx[sim.siege.s] - sim.pX[0], sim.nav.sy[sim.siege.s] - sim.pY[0]) > 3) sim.cancelSiege();                                  // door gaye => siege khatam
     for (let h = 0; h < sim.nH; h++) if (!sim.hSeen[h] && sim.hAlive[h] && Math.hypot(sim.hX[h] - sim.pX[0], sim.hY[h] - sim.pY[0]) < 14) sim.hSeen[h] = 1; };
  /* hostile party jo player ke 2.2 cell ke andar hai (bandits hamesha; lord/patrol tabhi jab relation <= -20). -1 = koi nahi */
  Campaign.prototype.findEncounter = function () {
    const sim = this.sim; if (sim.t < sim.encImmune || sim.size(0) <= 0) return -1; let b = -1, bd = 2.2 * 2.2;
    for (let i = 1; i < WorldSimC().MAXP; i++) { if (!sim.pAlive[i]) continue; const ty = sim.pType[i]; if (!sim.hostileToPlayer(i)) continue;                                                      // bandits / war ke dushman / relation <= -20
      const dx = sim.pX[i] - sim.pX[0], dy = sim.pY[i] - sim.pY[0], d = dx * dx + dy * dy; if (d < bd) { bd = d; b = i; } } return b;
  };
  function WorldSimC() { return root.WorldSim.C; }
  Campaign.prototype.odds = function (i) { const r = this.sim.power(0) / Math.max(1, this.sim.power(i)); return r >= 1.5 ? 'Easy' : (r >= 0.9 ? 'Even' : (r >= 0.6 ? 'Risky' : 'Deadly')); };
  /* encounter: Attack (auto-resolve) / Retreat (speed se chance) */
  Campaign.prototype.encAttack = function (i) { const sim = this.sim, r = sim.autoResolve(0, i, 0); sim.encImmune = sim.t + 20; if (!r.win) this.inv.fill(0, 0, 6); return r; };   // haar => cargo bhi gaya
  Campaign.prototype.encRetreat = function (i) {
    const sim = this.sim, s0 = sim._speed(0), si = sim._speed(i), p = Math.max(0.15, Math.min(0.9, 0.5 * s0 / si)); sim.encImmune = sim.t + 25;
    if (sim.rng() < p) return { escaped: true }; sim.pMorale[0] = Math.max(0, sim.pMorale[0] - 10); return { escaped: false, result: this.encAttack(i) };
  };
  /* hideout assault: us hideout ki sab bandit parties se baari-baari auto-resolve; sab haare => clearHideout (cooldown 14 din) */
  Campaign.prototype.assaultHideout = function (h) {
    const sim = this.sim; let won = 0, lost = 0, loot = 0, lastWin = true;
    for (let i = 1; i < WorldSimC().MAXP && lastWin; i++) if (sim.pAlive[i] && sim.pType[i] === 4 && sim.pHide[i] === h) { const r = sim.autoResolve(0, i, 0); if (r.win) { won++; loot += r.loot; sim.questEvent('kill', i); } else { lastWin = false; lost = r.lossA; } }
    if (lastWin) sim.clearHideout(h); return { win: lastWin, parties: won, loot, lost };
  };
  /* ---------- Phase 5: Fight (battle-sim), siege/capture, factions ---------- */
  /* "Fight": existing battle-sim (BattleScene) ko 2-team skirmish config -- player vs us party; army <= 40 sprites/side (ratio barkarar).
   * FIX Phase 7: pehle battle-sim har side ko hardcoded 55/28/17 (inf/rng/cav) deta tha. Ab comp = party ka ASLI mix (sim.compOf), largest-remainder se <= 40 tak scale. */
  const SPC_IDS = { indian: 1, persian: 1, egyptian: 1, arab: 1 };                           // jin civs ke paas special sprite (hathi/chariot/oont) hai
  function scaleComp(c, k, min) {                                                            // [inf,rng,cav,spc] * k -> integers, sum = max(min, round(total*k)); largest remainder
    const tot = c[0] + c[1] + c[2] + c[3], want = Math.max(min, Math.round(tot * k)), out = [0, 0, 0, 0], fr = [0, 0, 0, 0]; if (tot <= 0) { out[0] = want; return out; }
    let got = 0; for (let r = 0; r < 4; r++) { const v = c[r] * want / tot; out[r] = Math.floor(v); fr[r] = v - out[r]; got += out[r]; }
    while (got < want) { let b = 0; for (let r = 1; r < 4; r++) if (fr[r] > fr[b]) b = r; out[b]++; fr[b] = -1; got++; } return out;
  }
  Campaign.prototype.skirmishCfg = function (i) {
    const sim = this.sim, J = sim.J, sp = sim.size(0), se = sim.size(i), k = Math.min(1, 40 / Math.max(sp, se, 1)), T = sim.plTroops; let bc = 5, bn = 0;   // 40 = sprites/side cap (badhao to mobile par bhaari)
    for (let c = 0; c < 8; c++) { let n = 0; for (let q = 0; q < 15; q++) n += T[c * 15 + q]; if (n > bn) { bn = n; bc = c; } }                               // player ka dominant civ
    let ec = sim.pFac[i] < 8 ? sim.pFac[i] : (i + 3) % 8; if (ec === bc) ec = (ec + 1) % 8; const others = []; for (let c = 0; c < 8 && others.length < 2; c++) if (c !== bc && c !== ec) others.push(c);
    const realP = Array.from(sim.compOf(0)), realE = Array.from(sim.compOf(i));
    if (!SPC_IDS[J.civs[bc].id]) { realP[2] += realP[3]; realP[3] = 0; } if (!SPC_IDS[J.civs[ec].id]) { realE[2] += realE[3]; realE[3] = 0; }   // special sprite nahi => cavalry ki tarah ladenge
    const cP = scaleComp(realP, k, 8), cE = scaleComp(realE, k, 6), aP = cP[0] + cP[1] + cP[2] + cP[3], aE = cE[0] + cE[1] + cE[2] + cE[3];
    return { civs: [J.civs[bc].id, J.civs[ec].id, J.civs[others[0]].id, J.civs[others[1]].id], armies: [aP, aE, 0, 0], army: aP, comp: [cP, cE, [0, 0, 0, 0], [0, 0, 0, 0]],
      mapSize: 44, quality: 'auto', seed: (sim.stepN ^ (i * 7919)) & 0x7fffffff, skirmish: { i, armyP: aP, armyE: aE, compP: cP, realP } };
  };
  /* BattleScene result -> casualties party mein wapas. Phase 7: ROLE-WISE (lostR[r] / sprites[r] * asli[r]) -- archers mare to archers hi ghatenge.
   * Jeet par lord: capture chance (tryCapture, 60%) + soldier prisoners (25%). Purana fraction-based path fallback (purane battleResult ke liye). */
  Campaign.prototype.applyBattle = function (r) {
    const sim = this.sim, i = r.i, alive = sim.pAlive[i] === 1, sb = alive ? sim.size(i) : 0, fracP = Math.min(1, r.lost0 / Math.max(1, r.armyP)), fracE = Math.min(1, r.kills0 / Math.max(1, r.armyE));
    const s0 = sim.size(0); let lossA = 0;
    if (r.lostR && r.compP && r.realP && sim.removeRole) { for (let q = 0; q < 4; q++) { const n = Math.min(r.realP[q], Math.round(r.realP[q] * Math.min(1, r.lostR[q] / Math.max(1, r.compP[q])))); if (n > 0) lossA += sim.removeRole(q, n); } }
    else { lossA = Math.min(s0, Math.round(s0 * fracP)); sim.removeTroops(0, lossA); }
    const res = { win: r.win, lossA, lossB: Math.round(sb * (r.win ? 1 : fracE)), loot: 0, renown: 0 };
    if (alive) { if (r.win) { res.loot = Math.round((sim.pGold[i] || 0) + sb * 12); res.renown = Math.max(1, Math.round(sb / 6)); sim.pGold[0] += res.loot; sim.addRenown(res.renown); sim.gainXp(sb * 3); sim.kills += sb; const ty = sim.pType[i]; if (ty === 4) sim.questEvent('kill', i);
        sim._defeated(i); if (sim.tryCapture && sim.tryCapture(i, 9)) res.captured = sim.partyName(i); if (sim.addPrisoners) sim.addPrisoners(sb); } else { sim.removeTroops(i, res.lossB); } }
    if (!r.win) { res.penalty = sim.playerDefeated().text; this.inv.fill(0, 0, 6); } sim.encImmune = sim.t + 25; return res;
  };
  /* Prisoners (Phase 7): held lords list, ransom/release, soldier prisoners bechna (town/castle ke paas) */
  Campaign.prototype.prisonInfo = function () { const sim = this.sim; return { lords: sim.heldLords ? sim.heldLords() : [], soldiers: sim.plPris | 0, canSell: sim.canSellPrisoners ? sim.canSellPrisoners() >= 0 : false }; };
  Campaign.prototype.ransom = function (i) { return this.sim.ransomLord(i); };
  Campaign.prototype.release = function (i) { return this.sim.releaseLord(i); };
  Campaign.prototype.sellPrisoners = function () { return this.sim.sellPrisoners(this.sim.plPris | 0); };
  Campaign.prototype.siegeInfo = function (s) { const sim = this.sim; return { garrison: sim.sGar[s], militia: sim.sMil[s], defPower: Math.round(sim.defPower(s)), myPower: Math.round(sim.power(0)), owner: sim.factionName(sim.sOwner[s]), loyalty: Math.round(sim.sLoy[s]) }; };
  Campaign.prototype.factionList = function () {
    const sim = this.sim, out = []; for (let f = 0; f < 8; f++) { let wars = ''; for (let e = 0; e < 8; e++) if (sim.isWar(f, e)) wars += (wars ? ', ' : '') + sim.J.civs[e].name; let fie = 0; for (let s = 0; s < sim.S; s++) if (sim.sOwner[s] === f) fie++;
      out.push({ f, name: sim.J.civs[f].name, rel: sim.plRel[f] | 0, favor: sim.favor[f], rank: sim.rankName(f), canJoin: sim.rankOf(f) >= 1 && sim.plFac !== f, mine: sim.plFac === f, wars, fiefs: fie }); } return out;
  };
  root.Campaign = Campaign;
  if (typeof module !== 'undefined') module.exports = { Campaign };
})(typeof window !== 'undefined' ? window : globalThis);
// end of campaign.js -- Phase 4 (quests), Phase 5 (battle/capture/favor/story) isi class mein; UI = src/ui/campaign-ui.js (GKCamp). Numbers: data/campaign.json.
