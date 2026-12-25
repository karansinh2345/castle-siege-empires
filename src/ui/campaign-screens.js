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
      case 'enc_done': st.enc = null; st.hid = -1; if (!X.afterModal(sc)) GKCamp.close(); return null;
      case 'def_yes': { const r = sim.defendRaid(); st.defRes = r ? X.resText(r, 'the looters') : { title: 'Too late', text: 'The looters are gone.' }; return { ok: true, msg: '' }; }
      case 'def_no': sim.pend && (sim.pend.t0 = -999); GKCamp.close(); return null;
      case 'def_done': st.defRes = null; GKCamp.close(); return null;
      case 'hid_go': { const h = st.hid; GKCamp.close(); sc._order(sim.hX[h], sim.hY[h], -1); return null; }
      case 'hid_attack': { const h = st.hid; if (Math.hypot(sim.hX[h] - sim.pX[0], sim.hY[h] - sim.pY[0]) >= 4) return { ok: false, msg: 'Get closer first (travel there)' };
        const r = camp.assaultHideout(h); st.enc = { i: -1, res: r.win ? { title: 'Hideout cleared!', text: `You defeated ${r.parties} bands and looted ${r.loot} gold. The hideout will be empty for 14 days.` } : { title: 'Repelled', text: `The bandits held. You lost ${r.lost} men.` } }; st.tab = 'enc'; return { ok: true, msg: '' }; }
    }
    return X.act2 ? X.act2(d, sc) : null;
  };

  /* ===== Phase 5 screens: Factions, Siege, Capture choice, Story, Fight button, result helper ===== */
  X.fightBtn = i => btn('enc_fight', 'Fight (battle)');
  X.factions = function (sc, sim, camp) {
    const reg = camp.regiment || CampaignSave.defaultReg();
    const L = camp.factionList(), mine = sim.plFac < 8 ? sim.J.civs[sim.plFac].name : 'Independent (' + reg.name + ')'; let fi = 0; for (let s = 0; s < sim.S; s++) if (sim.sOwner[s] === sim.plFac || sim.sOwner[s] === 9) if (sim.sOwner[s] !== sim.sOrig[s] || sim.sOwner[s] === 9) fi++;
    let h = `<div class="cp-sub"><span style="display:inline-block;width:12px;height:12px;background:${reg.primary};border:2px solid ${reg.accent};vertical-align:middle;margin-right:6px"></span>You: <b>${esc(mine)}</b>${sim.plFac < 8 ? ' &middot; rank ' + esc(sim.rankName(sim.plFac)) : ''} &middot; fiefs ${fi} &middot; renown ${sim.plRenown | 0} (tier ${sim.pClan[0]}) &middot; favor ranks: 100 Vassal / 400 Warlord / 1000 King</div>`;
    for (const o of L) h += `<div class="cp-row"><div class="cp-main"><b>${esc(o.name)}</b> <span class="cp-p ${o.rel < 0 ? 'bad' : (o.rel > 10 ? 'good' : '')}">relation ${o.rel > 0 ? '+' : ''}${o.rel}</span> <span class="cp-p">favor ${o.favor}${o.rank !== 'none' ? ' (' + esc(o.rank) + ')' : ''}</span>${o.mine ? ' <span class="cp-p good">your faction</span>' : ''}<small>${o.fiefs} settlements &middot; ${o.wars ? 'at war with ' + esc(o.wars) : 'at peace'}</small></div>
      <div class="cp-btns">${btn('f_gift', 'Gift 100g (+8 favor)', `data-f="${o.f}"`)}${o.canJoin ? btn('f_join', 'Join faction', `data-f="${o.f}"`) : ''}${o.mine ? btn('f_leave', 'Leave', `data-f="${o.f}"`, 'alt') : ''}${!o.mine ? btn('f_war', 'Declare war', `data-f="${o.f}"`, 'alt') : ''}</div></div>`;
    return h;
  };
  X.siege = function (sc, sim, camp) {
    const s = GKCamp.state().siegeS, i = camp.siegeInfo(s), nm = esc(sc.J.settlements[s].name), r = i.myPower / Math.max(1, i.defPower), odds = r >= 1.6 ? 'Easy' : (r >= 1 ? 'Even' : (r >= 0.7 ? 'Risky' : 'Deadly'));
    if (sim.siege && sim.siege.s === s) return `<div class="cp-sub">Besieging ${nm} &middot; ${Math.max(0, sim.siege.days - (sim.day - sim.siege.day0))} days left &middot; stay close; the defenders weaken 15% each day</div><div class="cp-btns">${btn('sg_cancel', 'Lift the siege', '', 'alt')}${btn('enc_done', 'Close')}</div>`;
    return `<div class="cp-sub">${nm} (${esc(i.owner)}) &middot; garrison ${i.garrison}, militia ${i.militia}, loyalty ${i.loyalty}</div><div class="cp-row"><div class="cp-main"><b>Attack ${nm}</b> <span class="cp-p ${odds === 'Deadly' || odds === 'Risky' ? 'bad' : 'good'}">Odds: ${odds}</span><small>Your power ${i.myPower} vs defence ${i.defPower}. A siege takes 3 days of waiting but weakens them 15%/day; an assault now fights at +25% defence.</small></div>
      <div class="cp-btns">${btn('sg_siege', 'Besiege (3 days)')}${btn('sg_assault', 'Assault now', '', 'alt')}${btn('enc_done', 'Cancel', '', 'alt')}</div></div>`;
  };
  X.capture = function (sc, sim) {
    const s = GKCamp.state().capS, nm = esc(sc.J.settlements[s].name);
    return `<div class="cp-sub">${nm} is yours!</div><div class="cp-row"><div class="cp-main"><b>What will you do with ${nm}?</b><small>Develop: loyalty +10, prosperity +10%, steady income each day. Sack: loot gold now but prosperity -40%, loyalty -20 (rebellion risk: loyalty &le; 15 and militia &gt; 1.4 &times; garrison).</small></div>
      <div class="cp-btns">${btn('cap_dev', 'Develop')}${btn('cap_sack', 'Sack', '', 'alt')}</div></div>`;
  };
  X.story = function (sc, sim) {
    const k = GKCamp.state().storyK, e = sim.D.story[k]; return `<div class="cp-row"><div class="cp-main"><b>${e.ch ? 'Chapter ' + e.ch + ' &mdash; ' : ''}${esc(e.title)}</b><small style="font-size:14px;opacity:.95;line-height:1.5">${esc(e.text)}</small></div><div class="cp-btns">${btn('story_done', 'Continue')}</div></div>`;
  };
  /* modal ke baad pending kaam: defeat teleport, capture choice. Return true agar naya modal khola. */
  X.afterModal = function (sc) {
    const sim = sc.sim; if (sim.lastDefeat && !sim.lastDefeat.done) { sim.lastDefeat.done = true; sc.teleportTo(sim.lastDefeat.node); }
    if (sim.capPending >= 0) { GKCamp.openCapture(sc, sim.capPending); return true; } return false;
  };
  X.act2 = function (d, sc) {
    const sim = sc.sim, camp = sc.camp, st = GKCamp.state();
    switch (d.act) {
      case 'enc_fight': { const i = st.enc.i; GKCamp.close(); sc.startSkirmish(i); return null; }
      case 'f_gift': { if (sim.pGold[0] < 100) return { ok: false, msg: 'Not enough gold' }; sim.pGold[0] -= 100; sim.addFavor(+d.f, 8); sim.plRel[+d.f] = Math.min(100, sim.plRel[+d.f] + 3); return { ok: true, msg: 'Your gift is noted (+8 favor)' }; }
      case 'f_join': return sim.joinFaction(+d.f) ? { ok: true, msg: 'You swore to ' + sim.J.civs[+d.f].name } : { ok: false, msg: 'Not enough favor' };
      case 'f_leave': sim.leaveFaction(); return { ok: true, msg: 'You are independent again' };
      case 'f_war': return sim.declareWar(+d.f) ? { ok: true, msg: 'War declared on ' + sim.J.civs[+d.f].name } : { ok: false, msg: sim.plFac < 8 && sim.plRank < 2 ? 'Only Warlords may declare war' : 'Cannot declare war' };
      case 'sg_siege': return sim.startSiege(st.siegeS) ? (GKCamp.close(), sc.toastSiege(), null) : { ok: false, msg: 'You must be next to the settlement' };
      case 'sg_cancel': sim.cancelSiege(); GKCamp.close(); return null;
      case 'sg_assault': { const r = sim.assault(st.siegeS, true); if (!r) return { ok: false, msg: 'You must be next to the settlement' }; st.enc = { i: -1, res: r.win ? { title: 'Victory!', text: `You stormed the walls. Lost ${r.lossA} men, defenders lost ${r.lossB}. +${r.renown} renown.` } : { title: 'Repelled', text: `The defenders held. You lost ${r.lossA} men. ${r.penalty || ''}` } }; st.tab = 'enc'; return { ok: true, msg: '' }; }
      case 'cap_dev': case 'cap_sack': { const loot = sim.sackOrDevelop(st.capS, d.act === 'cap_sack'); GKCamp.close(); sc.toast(loot ? 'Sacked! +' + loot + ' gold' : 'You chose to develop the settlement'); return null; }
      case 'story_done': GKCamp.close(); return null;
    }
    return null;
  };

  /* ===== Phase 6: Save / Settings screen ===== */
  X.system = function (sc, sim, camp) {
    const L = {}, nm = { auto: 'Autosave', 1: 'Slot 1', 2: 'Slot 2', 3: 'Slot 3' }, S = GKMobile.settings; CampaignSave.list().forEach(m => { L[m.slot] = m; });
    let h = `<div class="cp-sub">Day ${sim.day + 1} &middot; autosave every game-day. Saves are small (~20 KB) and live in this browser.</div>`;
    for (const k of ['auto', '1', '2', '3']) { const m = L[k]; h += `<div class="cp-row"><div class="cp-main"><b>${nm[k]}</b><small>${m ? `Day ${m.day} &middot; ${m.gold} g &middot; ${m.size} men &middot; tier ${m.tier}` : 'empty'}</small></div><div class="cp-btns">${k !== 'auto' ? btn('sv_save', 'Save here', `data-k="${k}"`) : ''}${m ? btn('sv_load', 'Load', `data-k="${k}"`, 'alt') + btn('sv_del', 'Delete', `data-k="${k}"`, 'alt') : ''}</div></div>`; }
    const reg = camp.regiment || CampaignSave.defaultReg();
    h += `<div class="cp-row"><div class="cp-main"><b>Regiment Coat-of-Arms</b><small><span style="display:inline-block;width:12px;height:12px;background:${reg.primary};border:2px solid ${reg.accent};vertical-align:middle;margin-right:6px"></span>${esc(reg.name)} &middot; emblem: ${esc(reg.emblem)}</small></div>
      <div class="cp-btns">${btn('reg_col', 'Cycle color', '', 'alt')}${btn('reg_emb', 'Cycle emblem', '', 'alt')}${btn('reg_name', 'Cycle title', '', 'alt')}</div></div>`;
    h += `<div class="cp-row"><div class="cp-main"><b>Settings</b><small>Sound ${S.sound ? 'on' : 'off'} &middot; haptics ${S.haptics ? 'on' : 'off'} &middot; battery saver ${S.saver ? 'on' : 'off'} &middot; default speed ${S.speed}x</small></div>
      <div class="cp-btns">${btn('set_sound', 'Sound', '', 'alt')}${btn('set_hap', 'Haptics', '', 'alt')}${btn('set_sav', 'Battery saver', '', 'alt')}${btn('set_spd', 'Default speed: ' + S.speed + 'x', '', 'alt')}${btn('tut_reset', 'Replay tips', '', 'alt')}${btn('to_menu', 'Main menu', '', 'alt')}</div></div>`;
    return h;
  };
  const act2prev = X.act2;
  X.act2 = function (d, sc) {
    const S = GKMobile.settings;
    switch (d.act) {
      case 'sv_save': { const r = sc.saveTo(d.k); return { ok: r.ok, msg: r.ok ? 'Saved to slot ' + d.k + ' (' + (r.bytes / 1024).toFixed(1) + ' KB)' : r.msg }; }
      case 'sv_load': { const o = CampaignSave.read(d.k); if (!o) return { ok: false, msg: 'That save is missing or corrupted' }; GKCamp.close(); sc._noSave = true; OverworldScene.SIM = null; OverworldScene.CAMP = null; OverworldScene.S = null; OverworldScene.pendingLoad = o; sc.scene.start('OverworldScene'); return null; }
      case 'sv_del': CampaignSave.remove(d.k); return { ok: true, msg: 'Deleted' };
      case 'reg_col': { const pal = [['#8b1e1e', '#e8c04a'], ['#1f4b8c', '#e5e7eb'], ['#2d5a27', '#f0c850'], ['#4b286d', '#c9a227'], ['#333333', '#d97706']]; const r = sc.camp.regiment = CampaignSave.cleanReg(sc.camp.regiment); const idx = (pal.findIndex(p => p[0] === r.primary) + 1) % pal.length; r.primary = pal[idx][0]; r.accent = pal[idx][1]; return { ok: true, msg: 'Banner colors updated' }; }
      case 'reg_emb': { const E = ['cross', 'spear', 'star', 'crown', 'shield']; const r = sc.camp.regiment = CampaignSave.cleanReg(sc.camp.regiment); r.emblem = E[(E.indexOf(r.emblem) + 1) % E.length]; return { ok: true, msg: 'Emblem: ' + r.emblem }; }
      case 'reg_name': { const N = ['Asturia Levy', 'My General Guard', 'Borrowed Spear', 'Crossing Watch', 'Dawn Company']; const r = sc.camp.regiment = CampaignSave.cleanReg(sc.camp.regiment); r.name = N[(N.indexOf(r.name) + 1) % N.length]; return { ok: true, msg: 'Regiment: ' + r.name }; }
      case 'set_sound': S.sound = !S.sound; GKMobile.save(); return { ok: true, msg: 'Sound ' + (S.sound ? 'on' : 'off') };
      case 'set_hap': S.haptics = !S.haptics; GKMobile.save(); return { ok: true, msg: 'Haptics ' + (S.haptics ? 'on' : 'off') };
      case 'set_sav': S.saver = !S.saver; GKMobile.save(); GKMobile.applySaver(window.game); return { ok: true, msg: 'Battery saver ' + (S.saver ? 'on (30 fps)' : 'off') };
      case 'set_spd': S.speed = ({ 1: 2, 2: 4, 4: 8, 8: 1 })[S.speed] || 1; GKMobile.save(); return { ok: true, msg: 'Default speed ' + S.speed + 'x (applies to new campaigns)' };
      case 'tut_reset': GKOW.tipReset(); return { ok: true, msg: 'Tips will show again' };
      case 'to_menu': GKCamp.close(); GKUI.toMenu(); return null;
    }
    return act2prev ? act2prev(d, sc) : null;
  };
  X.resText = function (r, nm, pre) {
    return r.win ? { title: 'Victory!', text: `${pre || ''}You defeated ${nm}. Lost ${r.lossA} men, enemy lost ${r.lossB}. Loot ${r.loot} gold, +${r.renown} renown.` }
      : { title: 'Defeat', text: `${pre || ''}${nm} overpowered your party. You lost ${r.lossA} men.${r.penalty ? ' ' + r.penalty : ''}` };
  };
  return X;
})();
window.GKCampX = GKCampX;
// end of campaign-screens.js -- Phase 5 screens (Factions, Siege, Story, Defeat) isi object mein jodte hain (X.factions, X.act2).
