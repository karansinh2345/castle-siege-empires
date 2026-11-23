/* campaign-screens.js -- GKCampX: GKCamp modal ke extra screens (Phase 4/5): Quests (offers), Journal (active quests), Encounter, Defend, Hideout (+ Phase 5: Factions, Siege, Story, Defeat).
 * KYA KARTA HAI: har screen = ek function (scene, sim, camp, sid) -> HTML string; GKCampX.act(dataset, scene) button actions (returns {ok,msg}) -- GKCamp (campaign-ui.js) inhe render/dispatch karta hai.
 * KAISE KAAM KARTA HAI: GKCamp.state() se modal ka data (S.enc / S.hid / S.def) padhte/likhte hain. Sab event-level (click par), per-frame nahi. Buttons .gk-btn (>=44 px, campaign.css).
 * Naya screen: neeche screen function + act() mein case + (agar tab bar mein chahiye) campaign-ui.js TABS. */
const GKCampX = (function () {
  const f0 = v => Math.round(v), esc = t => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const X = {};
  const btn = (act, label, data, cls) => `<button class="gk-btn ${cls || ''}" data-act="${act}" ${data || ''}>${label}</button>`;

  /* ---- Quests: current settlement ke offers ---- */
  X.quests = function (sc, sim, camp, sid) {
    const o = camp.offerAt(sid), n = sim.activeQuests(); let h = `<div class="cp-sub">Active quests ${n} / 6 &middot; rewards grow with your renown and party strength</div>`;
    if (!o) return h + '<p class="cp-empty">Nobody here has work for you right now. Notables post new requests every few days.</p>';
    return h + `<div class="cp-row"><div class="cp-main"><b>${esc(o.text)}</b> <span class="cp-p good">${o.reward} g</span><small>from the ${o.giver} &middot; offer expires in ${o.exp} days</small></div><div class="cp-btns">${btn('q_accept', 'Accept', `data-s="${sid}"`)}</div></div>`;
  };
  /* ---- Journal: active quests ---- */
  X.journal = function (sc, sim, camp) {
    const L = camp.journal(); let h = `<div class="cp-sub">${L.length} / 6 active &middot; renown ${sim.plRenown | 0} (clan tier ${sim.pClan[0]}) &middot; kills ${sim.kills | 0}</div>`;
    if (!L.length) return h + '<p class="cp-empty">No active quests. Visit villages and towns, open Trade and check the Quests tab.</p>';
    for (const q of L) h += `<div class="cp-row"><div class="cp-main"><b>${esc(q.text)}</b> <span class="cp-p ${q.left <= 3 ? 'bad' : 'good'}">${q.left} days left</span><small>reward ${q.reward} g &middot; for ${esc(q.fac)} &middot; gold marker on the map</small></div><div class="cp-btns">${btn('q_track', 'Show on map', `data-q="${q.q}"`)}${btn('q_abandon', 'Abandon (-5 relation)', `data-q="${q.q}"`, 'alt')}</div></div>`;
    return h;
  };
  /* ---- Encounter (hostile party) ---- */
  X.enc = function (sc, sim, camp) {
    const st = GKCamp.state(), e = st.enc; if (!e) return '<p class="cp-empty">...</p>'; const i = e.i, info = e.res ? null : sim.partyInfo(i);
    if (e.res) return `<div class="cp-row"><div class="cp-main"><b>${esc(e.res.title)}</b><small>${esc(e.res.text)}</small></div><div class="cp-btns">${btn('enc_done', 'Continue')}</div></div>`;
    return `<div class="cp-sub">${esc(info.name)} (${esc(info.facName)}) &middot; ${info.size} men &middot; morale ${info.morale}</div><div class="cp-row"><div class="cp-main"><b>Hostile party ahead!</b> <span class="cp-p ${camp.odds(i) === 'Deadly' || camp.odds(i) === 'Risky' ? 'bad' : 'good'}">Odds: ${camp.odds(i)}</span><small>Your party ${sim.size(0)} men (power ${f0(sim.power(0))}) vs ${info.size} men (power ${f0(sim.power(i))})</small></div>
      <div class="cp-btns">${btn('enc_attack', 'Attack (auto-resolve)')}${X.fightBtn ? X.fightBtn(i) : ''}${btn('enc_retreat', 'Retreat', '', 'alt')}</div></div>`;
  };
  /* ---- Defend village raid ---- */
  X.defend = function (sc, sim) {
    const p = sim.pend, st = GKCamp.state(); if (st.defRes) return `<div class="cp-row"><div class="cp-main"><b>${esc(st.defRes.title)}</b><small>${esc(st.defRes.text)}</small></div><div class="cp-btns">${btn('def_done', 'Continue')}</div></div>`;
    if (!p) return `<p class="cp-empty">The looters have already moved on.</p><div class="cp-btns">${btn('def_done', 'Close')}</div>`;
    return `<div class="cp-sub">Looters are raiding ${esc(sc.J.settlements[p.s].name)}!</div><div class="cp-row"><div class="cp-main"><b>${esc(sim.partyName(p.i))} &middot; ${sim.size(p.i)} men</b><small>The militia will fight beside you. If you ignore this, the village fights alone.</small></div><div class="cp-btns">${btn('def_yes', 'Defend the village')}${btn('def_no', 'Ignore', '', 'alt')}</div></div>`;
  };
  /* ---- Hideout ---- */
  X.hideout = function (sc, sim, camp) {
    const h = GKCamp.state().hid; let n = 0, tot = 0; for (let i = 1; i < 80; i++) if (sim.pAlive[i] && sim.pType[i] === 4 && sim.pHide[i] === h) { n++; tot += sim.size(i); }
    const d = Math.hypot(sim.hX[h] - sim.pX[0], sim.hY[h] - sim.pY[0]); const near = d < 4;
    return `<div class="cp-sub">Bandit hideout &middot; ${n} bands, ~${tot} men &middot; ${d.toFixed(0)} cells away</div><div class="cp-row"><div class="cp-main"><b>Bandit hideout</b><small>${n ? 'Clearing it stops the raids for 14 days.' : 'Empty for now.'}</small></div>
      <div class="cp-btns">${btn('hid_go', 'Travel there')}${btn('hid_attack', near ? 'Attack hideout' : 'Attack (get closer)', '', near ? '' : 'dis')}${btn('enc_done', 'Close', '', 'alt')}</div></div>`;
  };

  /* ---- actions ---- */
  X.act = function (d, sc) {
    const sim = sc.sim, camp = sc.camp, st = GKCamp.state();
    switch (d.act) {
      case 'q_accept': { const r = sim.acceptQuest(+d.s); return { ok: r.ok, msg: r.ok ? 'Quest accepted: ' + sim.questText(r.q) : r.msg }; }
      case 'q_abandon': sim.abandonQuest(+d.q); return { ok: true, msg: 'Quest abandoned' };
      case 'q_track': { const o = { x: 0, y: 0 }; if (sim.questTarget(+d.q, o)) { GKCamp.close(); sc.centerOnCell(o.x, o.y); } return { ok: true, msg: '' }; }
      case 'enc_attack': { const i = st.enc.i, nm = sim.partyName(i), r = camp.encAttack(i); st.enc.res = X.resText(r, nm); return { ok: true, msg: '' }; }
      case 'enc_retreat': { const i = st.enc.i, nm = sim.partyName(i), r = camp.encRetreat(i); st.enc.res = r.escaped ? { title: 'You slip away', text: 'Your party outpaces them and escapes.' } : X.resText(r.result, nm, 'They caught you! '); return { ok: true, msg: '' }; }
      case 'enc_done': st.enc = null; st.hid = -1; GKCamp.close(); return null;
      case 'def_yes': { const r = sim.defendRaid(); st.defRes = r ? X.resText(r, 'the looters') : { title: 'Too late', text: 'The looters are gone.' }; return { ok: true, msg: '' }; }
      case 'def_no': sim.pend && (sim.pend.t0 = -999); GKCamp.close(); return null;
      case 'def_done': st.defRes = null; GKCamp.close(); return null;
      case 'hid_go': { const h = st.hid; GKCamp.close(); sc._order(sim.hX[h], sim.hY[h], -1); return null; }
      case 'hid_attack': { const h = st.hid; if (Math.hypot(sim.hX[h] - sim.pX[0], sim.hY[h] - sim.pY[0]) >= 4) return { ok: false, msg: 'Get closer first (travel there)' };
        const r = camp.assaultHideout(h); st.enc = { i: -1, res: r.win ? { title: 'Hideout cleared!', text: `You defeated ${r.parties} bands and looted ${r.loot} gold. The hideout will be empty for 14 days.` } : { title: 'Repelled', text: `The bandits held. You lost ${r.lost} men.` } }; st.tab = 'enc'; return { ok: true, msg: '' }; }
    }
    return X.act2 ? X.act2(d, sc) : null;
  };
  X.resText = function (r, nm, pre) {
    return r.win ? { title: 'Victory!', text: `${pre || ''}You defeated ${nm}. Lost ${r.lossA} men, enemy lost ${r.lossB}. Loot ${r.loot} gold, +${r.renown} renown.` }
      : { title: 'Defeat', text: `${pre || ''}${nm} overpowered your party. You lost ${r.lossA} men.${r.penalty ? ' ' + r.penalty : ''}` };
  };
  return X;
})();
window.GKCampX = GKCampX;
// end of campaign-screens.js -- Phase 5 screens (Factions, Siege, Story, Defeat) isi object mein jodte hain (X.factions, X.act2).
