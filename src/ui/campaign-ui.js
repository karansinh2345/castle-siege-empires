/* campaign-ui.js -- GKCamp: Campaign ke DOM screens (Trade / Recruit / Party; Phase 4-6 mein Journal, Factions, Save/Load, Settings yahin jodte hain).
 * KYA KARTA HAI: ek full-screen modal (#cp) -- header (title, gold, close), tabs, scrollable body. Mobile: buttons >= 44 px, lists scroll (touch), poori screen modal.
 * KAISE KAAM KARTA HAI: open(scene, tab, settlementId) -> modal dikhata hai aur time pause karta hai (close par pehli speed wapas). render() body ko string-template se bhar deta hai
 *   (event-level: tab/button click par; per-frame nahi). Ek hi delegated click listener (data-act) -- har row ke buttons alag listener nahi.
 *   Data/logic = scene.camp (Campaign, src/systems/campaign.js) + scene.sim (WorldSim). Trade: price hint (green = sasta/achha, red = mehnga), trend arrow (kal se), best sell nearby.
 * Naya screen: TABS mein entry + render_<tab>() + act() mein actions. CSS = campaign.css. */
const GKCamp = (function () {
  const S = { sc: null, tab: 'trade', sid: -1, root: null, body: null, prevTs: 1, msg: '', open: false, enc: null, hid: -1, defRes: null, siegeS: -1, capS: -1, storyK: 0 };
  const $ = id => document.getElementById(id);
  const TABS = [['trade', 'Trade'], ['recruit', 'Recruit'], ['quests', 'Quests'], ['party', 'Party'], ['journal', 'Journal'], ['factions', 'Factions'], ['system', 'Save / Settings']];
  const SPECIAL = { enc: 1, defend: 1, hideout: 1, siege: 1, capture: 1, story: 1 };                            // modal screens bina tab bar ke
  const f0 = v => Math.round(v), f1 = v => (Math.round(v * 10) / 10).toFixed(1);
  const esc = t => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

  function init() {
    const r = S.root = document.createElement('div'); r.id = 'cp'; r.className = 'gk-hide';
    r.innerHTML = '<div class="cp-card"><div class="cp-head"><div class="cp-title"></div><div class="cp-gold"></div><button class="gk-btn alt cp-x" title="Close (Esc)">&times;</button></div><div class="cp-tabs"></div><div class="cp-msg"></div><div class="cp-body"></div></div>';
    document.body.appendChild(r); S.body = r.querySelector('.cp-body');
    r.querySelector('.cp-x').onclick = close;
    r.addEventListener('pointerdown', e => e.stopPropagation()); r.addEventListener('wheel', e => e.stopPropagation(), { passive: true });
    r.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) act(b.dataset); else { const t = e.target.closest('[data-tab]'); if (t) { S.tab = t.dataset.tab; render(); } } });
  }
  /* tab: 'trade' | 'recruit' | 'party' ...; sid = settlement id (trade/recruit ke liye, warna -1) */
  function open(scene, tab, sid) {
    S.sc = scene; S.tab = tab; S.sid = sid === undefined ? -1 : sid; S.msg = ''; if (!S.open) { S.prevTs = scene.st.ts; scene.setSpeed(0); } S.open = true;
    if (S.sid >= 0 && scene.camp.turnIn) { const n = scene.camp.turnIn(S.sid); if (n) S.msg = n + ' quest(s) completed!'; }                         // settlement par aate hi deliver/tools/animals turn-in
    S.root.classList.remove('gk-hide'); render(); S.body.scrollTop = 0; GKMobile.vibrate(8);
  }
  // FIX Phase 7: pehle `S.prevTs || 1` -- paused (0) game modal band karte hi 1x chal padta tha. Ab exact speed wapas (0 bhi).
  function close() { if (!S.open) return false; S.open = false; S.root.classList.add('gk-hide'); if (S.sc) S.sc.setSpeed(S.prevTs); GKOW.refresh && GKOW.refresh(); return true; }
  /* Esc (ui.js document router se, FIX Phase 7 Esc bug): story = Continue jaisa (queue aage badhe); jin modals mein choice zaroori hai (encounter / raid / capture)
   * wahan close nahi -- sirf hint (pehle Esc encounter ko bina faisle band kar deta tha aur agla Esc menu khol deta tha). Return true = Esc consume hua. */
  function escape() {
    if (!S.open) return false; const t = S.tab;
    if (t === 'story') { const X = window.GKCampX; if (X && X.act2) X.act2({ act: 'story_done' }, S.sc); else close(); return true; }
    if ((t === 'enc' && S.enc && S.enc.i >= 0 && !S.enc.res) || (t === 'defend' && !S.defRes) || t === 'capture') { S.msg = t === 'capture' ? 'Choose: Develop or Sack.' : 'Choose an option first (Attack, Fight or Retreat).'; render(); return true; }
    if (t === 'enc' && S.enc && S.enc.res) { const X = window.GKCampX; if (X && X.act) { X.act({ act: 'enc_done' }, S.sc); return true; } }
    close(); return true;
  }
  function isOpen() { return S.open; }

  function render() {
    const sc = S.sc, sim = sc.sim, camp = sc.camp, sid = S.sid, st = sid >= 0 ? sc.J.settlements[sid] : null, top = S.body.scrollTop;
    S.root.querySelector('.cp-title').textContent = st ? st.name : 'Party';
    S.root.querySelector('.cp-gold').textContent = f0(sim.pGold[0]) + ' g';
    S.root.querySelector('.cp-tabs').innerHTML = TABS.filter(t => (t[0] === 'journal' || t[0] === 'factions' || t[0] === 'system') ? !!(window.GKCampX && GKCampX[t[0]]) : (st ? true : (t[0] !== 'trade' && t[0] !== 'recruit' && t[0] !== 'quests')))   /* Journal/Factions tab tabhi jab Phase 4/5 register karein */.map(t => `<button class="gk-btn alt${t[0] === S.tab ? ' on' : ''}" data-tab="${t[0]}">${t[1]}</button>`).join('');
    S.root.querySelector('.cp-msg').textContent = S.msg;
    if (SPECIAL[S.tab]) S.root.querySelector('.cp-tabs').innerHTML = '';
    const X = window.GKCampX || {}, fn = { trade: tradeHtml, recruit: recruitHtml, party: partyHtml, quests: X.quests, journal: X.journal, factions: X.factions, system: X.system, enc: X.enc, defend: X.defend, hideout: X.hideout, siege: X.siege, capture: X.capture, story: X.story }[S.tab];
    S.body.innerHTML = fn ? fn(sc, sim, camp, sid) : '<p class="cp-empty">Coming soon</p>'; S.body.scrollTop = top;
  }

  function tradeHtml(sc, sim, camp, sid) {
    const G = camp.D.goods, base = camp.D.goods; let h = `<div class="cp-sub">Cargo ${f0(camp.cargoWeight())} / ${camp.cargoLimit()} &middot; Price slippage ±3% per unit &middot; Sell spread 5%</div>`;
    for (let g = 0; g < 6; g++) {
      const bp = camp.buyPrice(sid, g), sp = camp.sellPrice(sid, g), tr = sim.priceTrend(sid, g), baseP = G[g].base, have = Math.floor(camp.inv[g]), best = camp.bestSell(g, sid);
      const cls = bp < baseP * 0.9 ? 'good' : (bp > baseP * 1.1 ? 'bad' : ''), scls = sp > baseP * 1.05 ? 'good' : (sp < baseP * 0.85 ? 'bad' : '');
      h += `<div class="cp-row"><div class="cp-main"><b>${G[g].name}</b> <span class="cp-p ${cls}">buy ${f1(bp)}${tr > 0 ? ' ▲' : (tr < 0 ? ' ▼' : '')}</span> <span class="cp-p ${scls}">sell ${f1(sp)}</span>
        <small>stock ${f0(sim.stock[sid * 6 + g])} &middot; you ${have}${best.s >= 0 && best.s !== sid ? ` &middot; best sell ${f1(best.price)} @ ${esc(sc.J.settlements[best.s].name)}` : ''}</small></div>
        <div class="cp-btns"><button class="gk-btn" data-act="buy" data-g="${g}" data-n="1">Buy 1</button><button class="gk-btn" data-act="buy" data-g="${g}" data-n="10">Buy 10</button>
        <button class="gk-btn alt" data-act="sell" data-g="${g}" data-n="1">Sell 1</button><button class="gk-btn alt" data-act="sell" data-g="${g}" data-n="999">Sell all</button></div></div>`;
    }
    return h;
  }
  function recruitHtml(sc, sim, camp, sid) {
    const L = camp.recruitList(sid), cap = sim.partySizeCap(); let h = `<div class="cp-sub">Party ${sim.size(0)} / ${cap} &middot; Wages ${camp.wagesPerDay()} g/day &middot; ${camp.civOf(sid) === sim.sOwner[sid] ? '' : 'Mercenaries &middot; '}Relation ${sim.plRel[sim.sOwner[sid]] | 0}</div>`;
    if (!L.length) return h + `<p class="cp-empty">${(sim.plRel[sim.sOwner[sid]] || 0) < -30 ? 'They refuse to serve under you.' : 'No recruits right now. The pool refills every day (prosperity decides how fast).'}</p>`;
    for (const o of L) h += `<div class="cp-row"><div class="cp-main"><b>${esc(o.name)}</b> <span class="cp-p">T${o.tier}</span><small>${o.count} available &middot; ${o.cost} g each &middot; wage ${o.wage}/day</small></div>
      <div class="cp-btns"><button class="gk-btn" data-act="rec" data-r="${o.role}" data-t="${o.tier}" data-n="1">Recruit 1</button><button class="gk-btn" data-act="rec" data-r="${o.role}" data-t="${o.tier}" data-n="999">Recruit all</button></div></div>`;
    return h;
  }
  function partyHtml(sc, sim, camp) {
    const L = camp.stacks(); let h = `<div class="cp-sub">${sim.size(0)} / ${sim.partySizeCap()} men &middot; Wages ${camp.wagesPerDay()} g/day &middot; Morale ${f0(sim.pMorale[0])} &middot; Gold ${f0(sim.pGold[0])}${sim.pGold[0] < camp.wagesPerDay() * 3 ? ' <b class="cp-p bad">low on gold!</b>' : ''}</div>`;
    h += prisonHtml(sim, camp);                                                              // Phase 7: pakde hue lords + soldier prisoners
    if (!L.length) return h + '<p class="cp-empty">You have no troops. Recruit some in a village or town.</p>';
    for (const o of L) h += `<div class="cp-row"><div class="cp-main"><b>${esc(o.name)}</b> <span class="cp-p">T${o.tier} × ${o.count}</span><small>wage ${o.wage}/day &middot; xp ${f0(o.xp)}${o.tier < 5 ? ' (' + o.upXp + ' per upgrade, ' + o.upCost + ' g)' : ' &middot; max tier'}</small></div>
      <div class="cp-btns">${o.tier < 5 ? `<button class="gk-btn${o.canUp ? '' : ' dis'}" data-act="up" data-i="${o.idx}" data-n="1">Upgrade 1</button><button class="gk-btn${o.canUp ? '' : ' dis'}" data-act="up" data-i="${o.idx}" data-n="${o.canUp || 1}">Upgrade ${o.canUp || 'all'}</button>` : ''}
      <button class="gk-btn alt" data-act="dis" data-i="${o.idx}" data-n="1">Disband 1</button><button class="gk-btn alt" data-act="dis" data-i="${o.idx}" data-n="5">Disband 5</button></div></div>`;
    return h;
  }

  /* Phase 7 prisoners: lord = Ransom (gold, +5 rel) / Release (+12 rel, +5 renown); soldiers = town/castle ke paas becho (25 g each) */
  function prisonHtml(sim, camp) {
    if (!camp.prisonInfo) return ''; const P = camp.prisonInfo(); if (!P.lords.length && !P.soldiers) return ''; let h = '';
    for (const o of P.lords) h += `<div class="cp-row"><div class="cp-main"><b>Prisoner: ${esc(o.name)}</b> <span class="cp-p">${esc(o.facName)}</span><small>Ransom ${o.ransom} g &middot; escapes in ${o.days} days &middot; holding him angers ${esc(o.facName)} daily</small></div>
      <div class="cp-btns"><button class="gk-btn" data-act="p_ransom" data-i="${o.i}">Ransom (${o.ransom} g)</button><button class="gk-btn alt" data-act="p_free" data-i="${o.i}">Release (+relation)</button></div></div>`;
    if (P.soldiers) h += `<div class="cp-row"><div class="cp-main"><b>Captured soldiers × ${P.soldiers}</b><small>${P.canSell ? 'A ransom broker is here: 25 g each.' : 'Sell them at a town or castle (25 g each).'}</small></div><div class="cp-btns"><button class="gk-btn${P.canSell ? '' : ' dis'}" data-act="p_sell">Sell all</button></div></div>`;
    return h;
  }
  function act(d) {
    const sc = S.sc, camp = sc.camp; let r = null;
    if (d.act === 'buy') r = camp.buy(S.sid, +d.g, +d.n); else if (d.act === 'sell') r = camp.sell(S.sid, +d.g, +d.n);
    else if (d.act === 'rec') r = camp.recruit(S.sid, +d.r, +d.t, +d.n); else if (d.act === 'up') r = camp.upgrade(+d.i, +d.n); else if (d.act === 'dis') r = camp.disband(+d.i, +d.n);
    else if (d.act === 'p_ransom') { const g = camp.ransom(+d.i); r = { ok: g > 0, msg: g ? 'Ransom paid: +' + g + ' gold' : 'Cannot ransom' }; }
    else if (d.act === 'p_free') r = camp.release(+d.i) ? { ok: true, msg: 'Released with honour (+relation, +renown)' } : { ok: false, msg: 'Cannot release' };
    else if (d.act === 'p_sell') { const g = camp.sellPrisoners(); r = { ok: g > 0, msg: g ? 'Sold prisoners: +' + g + ' gold' : 'Go to a town or castle to sell prisoners' }; }
    else if (window.GKCampX && GKCampX.act) r = GKCampX.act(d, sc);
    if (r) { S.msg = r.msg || ''; if (r.ok) GKMobile.vibrate(8); render(); }
  }
  /* external screens (Phase 4+) apne render/act register karte hain: GKCampX = {journal, factions, act} */
  /* special screens: encounter (party i), defend (village raid), hideout (h). Pehle se khula ho to replace. */
  function openEncounter(scene, i) { S.enc = { i, res: null }; open(scene, 'enc', -1); }
  function openDefend(scene) { S.defRes = null; open(scene, 'defend', -1); }
  function openHideout(scene, h) { S.hid = h; open(scene, 'hideout', -1); }
  function openSiege(scene, s) { S.siegeS = s; open(scene, 'siege', -1); }
  function openCapture(scene, s) { S.capS = s; open(scene, 'capture', -1); }
  function openStory(scene, k) { S.storyK = k; open(scene, 'story', -1); }
  function openResult(scene, res) { S.enc = { i: -1, res }; open(scene, 'enc', -1); }                   // koi bhi result (battle/siege) modal
  return { init, open, close, escape, isOpen, render, state() { return S; }, openEncounter, openDefend, openHideout, openSiege, openCapture, openStory, openResult, refreshMsg(m) { S.msg = m; } };
})();
window.GKCamp = GKCamp;   // FIX Phase 7: top-level const window par nahi hota -- 'window.GKCamp' checks (Esc router, save.js) ke liye zaroori
// end of campaign-ui.js -- Trade/Recruit/Party. Journal/Factions: Phase 4/5 (window.GKCampX). Buttons: .gk-btn (>=44 px, campaign.css).
// Update Phase 7: escape() (Esc fix: story continue, encounter/raid/capture choice zaroori), close() exact speed restore (prevTs 0 bug), Party screen prisoners (ransom/release/sell).
