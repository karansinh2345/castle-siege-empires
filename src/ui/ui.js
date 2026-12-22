/* ui.js -- DOM UI: main menu (civ select), battle HUD (team chips, minimap, orders), touch joystick, pause, result, perf overlay.
 * KYA KARTA HAI: Phaser canvas ke upar HTML elements dikhata hai aur BattleScene se baat karta hai (GKUI.bindBattle / update).
 * KAISE KAAM KARTA HAI: DOM ek baar banta hai (init). update() ~4 Hz chalta hai aur sirf badli hui values DOM mein likhta hai
 * (layout thrash nahi). Minimap ek chhota 2D canvas hai (176x88, iso diamond). Joystick = pointer events (touch + mouse). */
const GKUI = (function () {
  const TEAM_COL = ['#e8c04a', '#e74c3c', '#3498db', '#2ecc71'];        // slot colours: player gold, others red/blue/green (minimap+bars)
  const ORDER_NAMES = ['Follow', 'Hold', 'Charge'], ORDER_SHORT = ['Fol', 'Hold', 'Chg'];
  const FORM_NAMES = ['Blob', 'Line', 'Shieldwall', 'Wedge'];             // index = BattleSim.C.FORM_*
  const GROUPS = [['Q Infantry', 1], ['E Archers', 2], ['R Cavalry', 4], ['T All', 7]];   // [label, GRP_* mask] -- BattleSim.C.GRP_* se match
  const CIVS = ['indian', 'arab', 'japanese', 'roman', 'english', 'spanish', 'egyptian', 'persian'];
  const S = { scene: null, game: null, sel: 'spanish', joy: { active: false, x: 0, y: 0, run: false }, cache: {}, mini: null, mctx: null };
  const $ = id => document.getElementById(id);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const setTxt = (node, v) => { if (node._v !== v) { node.textContent = v; node._v = v; } };   // sirf change par DOM likho
  const isTouch = () => !!(window.matchMedia && window.matchMedia('(pointer:coarse)').matches);   // MOBILE: sirf asli touch-primary device (hybrid laptop par overlay nahi)

  function init(game) {
    S.game = game; const man = window.ASSET_MANIFEST, R = window.ROSTER;
    // ---------- main menu ----------
    const menu = el('div', 'gk-overlay', ''); menu.id = 'gk-menu';
    const w = el('div', 'gk-card-wrap'); menu.appendChild(w);
    w.appendChild(el('div', 'gk-title', 'CASTLE SIEGE: EMPIRES'));
    w.appendChild(el('div', 'gk-sub', 'Pelayo\'s Last Stand &mdash; pick your empire. Three rival empires will march on your castle.'));
    const grid = el('div', 'gk-civs'); w.appendChild(grid);
    CIVS.forEach(c => {                                                       // Phase 7: story unlocks -- locked civ par 🔒 (GKStory), Dev panel 'Unlock all'
      const card = el('div', 'gk-civ' + (c === S.sel ? ' sel' : ''), `<img src="${man.images['banner_' + c].path}" alt=""><b>${R[c].name.replace(' Empire', '').replace(' Kingdom', '')}</b><small>${R[c].tagline}</small><i class="gk-lock">&#128274; Story</i>`);
      card.dataset.civ = c;
      card.onclick = () => { if (window.GKStory && !GKStory.battleOpen(c)) { setTxt($('gk-menumsg'), R[c].name + ' is locked - win Story chapters to unlock it (or Dev / Sandbox: Unlock all civs).'); return; } S.sel = c; [...grid.children].forEach(x => x.classList.remove('sel')); card.classList.add('sel'); if (window.GKAudio) GKAudio.play('click', 0.5); };
      grid.appendChild(card);
    }); S.grid = grid;
    const row = el('div', 'gk-row', `Army: <select class="gk-sel" id="gk-army"><option value="40">Small (40)</option><option value="70" selected>Medium (70)</option><option value="100">Large (100)</option></select>
      Quality: <select class="gk-sel" id="gk-qual"><option value="auto" selected>Auto</option><option value="high">High</option><option value="low">Low (4 GB phones)</option></select>`);
    w.appendChild(row);
    // MOBILE settings: haptics, battery saver (30 fps), fullscreen, install (PWA). Sab >=44px tap target (label padding).
    const r3 = el('div', 'gk-row gk-set', `<label class="gk-chk"><input type="checkbox" id="gk-hap"> Haptics</label><label class="gk-chk"><input type="checkbox" id="gk-sav"> Battery saver (30 fps)</label>`);
    const fsb = el('button', 'gk-btn alt gk-small', 'Fullscreen'), inb = el('button', 'gk-btn alt gk-small gk-hide', 'Install app');
    fsb.onclick = GKMobile.toggleFullscreen; inb.onclick = GKMobile.install; if (!GKMobile.fsSupported) fsb.classList.add('gk-hide');
    r3.append(fsb, inb); w.appendChild(r3);
    const snd = el('label', 'gk-chk', '<input type="checkbox" id="gk-snd"> Sound'), spd = el('label', 'gk-chk', 'Default speed <select class="gk-sel" id="gk-spd"><option value="1">1x</option><option value="2">2x</option><option value="4">4x</option><option value="8">8x</option></select>');
    const vol = el('label', 'gk-chk', 'Volume <input type="range" id="gk-vol" min="0" max="100" step="5" style="width:90px">');          // Phase 7: asli audio (GKAudio) -- volume slider
    r3.append(snd, vol, spd); const sndI = snd.querySelector('input'), spdS = spd.querySelector('select'), volI = vol.querySelector('input'); sndI.checked = GKMobile.settings.sound; spdS.value = String(GKMobile.settings.speed); volI.value = String(Math.round(GKMobile.settings.volume * 100));
    sndI.onchange = () => { GKMobile.settings.sound = sndI.checked; GKMobile.save(); if (window.GKAudio) { GKAudio.applyVolume(); GKAudio.play('click', 1); } };
    volI.oninput = () => { if (window.GKAudio) GKAudio.setVolume(+volI.value / 100); }; volI.onchange = () => { if (window.GKAudio) GKAudio.play('clash', 0.8); }; spdS.onchange = () => { GKMobile.settings.speed = +spdS.value; GKMobile.save(); };
    const hap = r3.querySelector('#gk-hap'), sav = r3.querySelector('#gk-sav'); hap.checked = GKMobile.settings.haptics; sav.checked = GKMobile.settings.saver;
    hap.onchange = () => { GKMobile.settings.haptics = hap.checked; GKMobile.save(); GKMobile.vibrate(25); };
    sav.onchange = () => { GKMobile.settings.saver = sav.checked; GKMobile.save(); GKMobile.applySaver(S.game); };
    GKMobile.onInstallAvail(v => inb.classList.toggle('gk-hide', !v));
    // MAIN MENU: Campaign = primary (bada, gold), Battle = waise hi. Purana Explore sandbox ab 'Dev / Sandbox' toggle ke andar (hide by default).
    // CAMPAIGN buttons: save ho to Continue (latest) + New Campaign + Load; warna sirf 'Campaign (Open World)'. refreshCampBtns() showMenu par dobara.
    const r2 = el('div', 'gk-row gk-main'); const bCont = el('button', 'gk-btn gold big', 'Continue'), b3 = el('button', 'gk-btn gold big', 'Campaign (Open World)'), bLoad = el('button', 'gk-btn alt', 'Load'), b1 = el('button', 'gk-btn', 'Battle &mdash; 4 Castles');
    const bStory = el('button', 'gk-btn gold', 'Story: Pelayo\'s Last Stand'), bBan = el('button', 'gk-btn alt', '&#9873; Clan Banner');                // Phase 7: 8 story chapters + clan banner customizer
    bCont.onclick = () => continueCampaign(null); b3.onclick = newCampaign; bLoad.onclick = showLoad; b1.onclick = startBattle; bStory.onclick = () => GKStory.openChapters(); bBan.onclick = () => GKBanner.openEditor();
    r2.append(bCont, b3, bLoad, bStory, b1, bBan); w.appendChild(r2);
    const mm = el('div', 'gk-sub'); mm.id = 'gk-menumsg'; w.appendChild(mm); S.cbtn = { bCont, b3, bLoad };
    const dv = el('div', 'gk-row gk-dev'), dtg = el('button', 'gk-btn alt gk-small', 'Dev / Sandbox \u25BE'), dpn = el('div', 'gk-row gk-hide'), b2 = el('button', 'gk-btn alt gk-small', 'Explore Sandbox (old village)');
    b2.onclick = startExplore; dpn.appendChild(b2);
    const bUn = el('button', 'gk-btn alt gk-small', 'Unlock all civs'); bUn.onclick = () => { GKStory.unlockAll(); refreshLocks(); setTxt($('gk-menumsg'), 'All civilizations unlocked (sandbox).'); }; dpn.appendChild(bUn); dtg.onclick = () => { dpn.classList.toggle('gk-hide'); dtg.textContent = 'Dev / Sandbox ' + (dpn.classList.contains('gk-hide') ? '\u25BE' : '\u25B4'); }; dv.appendChild(dtg); w.appendChild(dv); w.appendChild(dpn);
    w.appendChild(el('div', 'gk-sub gk-keys', 'WASD / joystick: move &nbsp;|&nbsp; Shift: run &nbsp;|&nbsp; 1 Follow &nbsp; 2 Hold &nbsp; 3 Charge &nbsp;|&nbsp; Q Infantry &nbsp; E Archers &nbsp; R Cavalry &nbsp; T All &nbsp;|&nbsp; F formation &nbsp;|&nbsp; P pause &nbsp;|&nbsp; V tactical view &nbsp;|&nbsp; M sound &nbsp;|&nbsp; F3 perf &nbsp;|&nbsp; Wheel: zoom'));
    document.body.appendChild(menu); refreshCampBtns(); refreshLocks();
    // ESC router (FIX Phase 7 Esc bug): popups (cutscene / chapter select / banner editor / load / campaign modal) PEHLE Esc lete hain aur event rok dete hain (capture phase,
    // Phaser ka window listener tak nahi pahunchta) => ek Esc = ek kaam. Auto-repeat Esc kabhi kuch toggle nahi karta.
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape' && e.keyCode !== 27) return;
      const stop = () => { e.stopPropagation(); e.preventDefault(); };
      if (e.repeat) return stop();
      if ((window.GKStory && GKStory.escape()) || (window.GKBanner && GKBanner.close())) { refreshLocks(); return stop(); }
      const ld = $('gk-load'); if (ld && !ld.classList.contains('gk-hide')) { ld.classList.add('gk-hide'); return stop(); }
      if (window.GKCamp && GKCamp.isOpen()) { GKCamp.escape(); return stop(); }
    }, true);
    // rotate hint (portrait + coarse par CSS se dikhta hai; "Play anyway" se band)
    const rot = el('div', 'gk-overlay', '<div class="gk-rotico">&#8635;</div><div class="gk-title">Rotate your phone</div><div class="gk-sub">Landscape mein khelna best hai</div>'); rot.id = 'gk-rotate';
    const rb0 = el('button', 'gk-btn alt', 'Play anyway'); rb0.onclick = () => rot.classList.add('dismiss'); rot.appendChild(rb0); document.body.appendChild(rot);
    // location banner (centre, 3 s fade) + permanent small label (top-left) -- Explore (Campaign se) mein; DOM ek baar, GKUI.showLocation reuse karta hai
    const lb = el('div', 'gk-hide', '<div class="t"></div><div class="s"></div>'); lb.id = 'gk-locban'; document.body.appendChild(lb);
    const ll = el('div', 'gk-hide'); ll.id = 'gk-loclab'; document.body.appendChild(ll);
    // ---------- HUD ----------
    const hud = el('div', ''); hud.id = 'gk-hud'; hud.classList.add('gk-hide');
    hud.innerHTML = `<div id="gk-teams"></div><canvas id="gk-mini" width="176" height="88"></canvas><div id="gk-cmdhp"></div>
      <div id="gk-orders"></div><div id="gk-groups"></div><div id="gk-forms"></div><div id="gk-topbtns"></div><div id="gk-obj" class="gk-hide"></div><div id="gk-toast"></div><div id="gk-perf" class="gk-hide"></div>`;
    document.body.appendChild(hud);
    // touch layer (battle + explore dono): joystick (left), RUN (right), TALK (explore, NPC paas ho tab), top: fullscreen + menu (explore)
    const tc = el('div', 'gk-hide', `<div id="gk-pad" class="gk-hide"><div id="gk-joy"><i></i></div><div id="gk-act" class="gk-hide">TALK</div><div id="gk-run">RUN</div></div><div id="gk-xtop" class="gk-hide"></div>`); tc.id = 'gk-touch'; document.body.appendChild(tc);
    const xt = $('gk-xtop'), xfs = el('button', 'gk-btn alt', '&#9974;'), xmn = el('button', 'gk-btn alt', 'Menu');
    xfs.title = 'Fullscreen'; xfs.onclick = GKMobile.toggleFullscreen; if (!GKMobile.fsSupported) xfs.classList.add('gk-hide'); xmn.onclick = exitExplore; xt.append(xfs, xmn);
    const act = $('gk-act'); act.addEventListener('pointerdown', e => { e.preventDefault(); S.world && S.world._interact(); });
    const tw = $('gk-teams'); for (let t = 0; t < 4; t++) { const d = el('div', 'gk-team', '<span></span><div class="gk-bar"><i></i></div>'); d.style.setProperty('--c', TEAM_COL[t]); tw.appendChild(d); }
    const ow = $('gk-orders'); ORDER_NAMES.forEach((n, i) => { const b = el('button', 'gk-btn', `${i + 1} ${n}`); b.onclick = () => S.scene && S.scene._order(i); b.ontouchstart = e => { e.preventDefault(); S.scene && S.scene._order(i); }; ow.appendChild(b); });
    // group select + formation buttons (touch ke liye; keyboard Q/E/R/T, F same kaam karte hain). Tap = onclick + ontouchstart (orders jaisa, double-fire nahi).
    const tap = (parent, label, fn) => { const b = el('button', 'gk-btn', label); b.onclick = () => S.scene && fn(); b.ontouchstart = e => { e.preventDefault(); S.scene && fn(); }; parent.appendChild(b); };
    GROUPS.forEach(g => tap($('gk-groups'), g[0], () => S.scene._selectGroup(g[1])));
    FORM_NAMES.forEach((n, f) => tap($('gk-forms'), (f === 0 ? 'F ' : '') + n, () => S.scene._setForm(f)));
    const tb = $('gk-topbtns'); const vb = el('button', 'gk-btn alt', '&#8982; View'); vb.id = 'gk-tacbtn'; vb.title = 'Tactical view (V): camera on the fight'; vb.onclick = () => S.scene && S.scene.setTactical(!S.scene.tac); tb.appendChild(vb);   // Phase 8: tactical camera (>=44 px gk-btn)
    const pb = el('button', 'gk-btn alt', 'Pause'), mb = el('button', 'gk-btn alt', 'Menu'), fb = el('button', 'gk-btn alt', '&#9974; Full');
    pb.onclick = () => S.scene && S.scene.setPaused(!S.scene.paused); mb.onclick = toMenu; fb.onclick = GKMobile.toggleFullscreen; if (!GKMobile.fsSupported) fb.classList.add('gk-hide');
    const sb = el('button', 'gk-btn alt', ''); sb.id = 'gk-sndbtn'; sb.title = 'Sound on/off (M)'; sb.onclick = toggleSound; tb.append(pb, mb, fb, sb); refreshSoundBtn();   // MOBILE HUD: mute toggle (>= 44 px on touch)
    S.mini = $('gk-mini'); S.mctx = S.mini.getContext('2d');
    // joystick (pointer events -> touch + mouse)
    const joy = $('gk-joy'), knob = joy.firstElementChild; let pid = -1;
    const mv = e => { const r = joy.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2; let dx = e.clientX - cx, dy = e.clientY - cy; const L = Math.hypot(dx, dy), M = r.width / 2;
      if (L > M) { dx *= M / L; dy *= M / L; } S.joy.x = dx / M; S.joy.y = dy / M; S.joy.active = L > 8; knob.style.transform = `translate(${dx}px,${dy}px)`; };
    joy.addEventListener('pointerdown', e => { pid = e.pointerId; joy.setPointerCapture(pid); mv(e); });
    joy.addEventListener('pointermove', e => { if (e.pointerId === pid) mv(e); });
    const up = e => { if (e.pointerId === pid) { pid = -1; S.joy.active = false; S.joy.x = S.joy.y = 0; knob.style.transform = ''; } };
    joy.addEventListener('pointerup', up); joy.addEventListener('pointercancel', up);
    const run = $('gk-run'); run.addEventListener('pointerdown', e => { run.setPointerCapture(e.pointerId); S.joy.run = true; }); run.addEventListener('pointerup', () => { S.joy.run = false; }); run.addEventListener('pointercancel', () => { S.joy.run = false; });   // capture: ungli bahar phisle to RUN atke nahi
    // MOBILE: tab/app background -> battle auto-pause + joystick/RUN reset (ungli "atki" na rahe); audio unlock pehle touch par; fps saver; service worker
    GKMobile.onHidden(() => { resetJoy(); if (S.scene && !S.scene.paused && !S.scene.sim.over) S.scene.setPaused(true); });
    GKMobile.unlockAudio(S.game); GKMobile.applySaver(S.game); GKMobile.registerSW();
    // overlays
    const res = el('div', 'gk-overlay gk-hide'); res.id = 'gk-result'; document.body.appendChild(res);
    const pz = el('div', 'gk-overlay gk-hide', '<div class="gk-title">PAUSED</div>'); pz.id = 'gk-pause';
    const rb = el('button', 'gk-btn', 'Resume'); rb.onclick = () => S.scene && S.scene.setPaused(false); const mb2 = el('button', 'gk-btn alt', 'Main Menu'); mb2.onclick = toMenu; pz.append(rb, mb2); document.body.appendChild(pz);
  }

  /* LOCATION: banner (title + sub) LOC_BANNER_MS dikhta hai, phir fade (0.6 s), phir chhota permanent label (shortTxt). Dobara call = wahi elements reuse (alloc nahi). */
  const LOC_BANNER_MS = 3000;                                 // yeh badlo to banner ki der badlegi
  function showLocation(title, sub, shortTxt) {
    const b = $('gk-locban'), l = $('gk-loclab'); clearTimeout(b._t1); clearTimeout(b._t2);
    setTxt(b.firstElementChild, title); setTxt(b.lastElementChild, sub); setTxt(l, shortTxt); l.classList.add('gk-hide');
    b.classList.remove('gk-hide'); void b.offsetWidth; b.classList.add('on');             // reflow = fade-in dobara chale
    b._t1 = setTimeout(() => { b.classList.remove('on'); }, LOC_BANNER_MS);
    b._t2 = setTimeout(() => { b.classList.add('gk-hide'); l.classList.remove('gk-hide'); }, LOC_BANNER_MS + 650);
  }
  function hideLocation() { const b = $('gk-locban'), l = $('gk-loclab'); if (!b) return; clearTimeout(b._t1); clearTimeout(b._t2); b.classList.remove('on'); b.classList.add('gk-hide'); l.classList.add('gk-hide'); }
  /* Campaign skirmish khatam: result OverworldScene.battleResult mein, BattleScene band, Overworld wapas (OverworldScene.create result apply karta hai) */
  function finishSkirmish(scene) {
    const sim = scene.sim, k = scene.cfg.skirmish; OverworldScene.battleResult = { win: sim.winner === 0, lost0: sim.lost[0], kills0: sim.kills[0], armyP: k.armyP, armyE: k.armyE, i: k.i, lostR: Array.from(sim.lostR.subarray(0, 4)), compP: k.compP, realP: k.realP, lostE: sim.lost[1] };   // Phase 7: role-wise casualties (lostR) -> campaign.applyBattle
    $('gk-result').classList.add('gk-hide'); S.game.scene.stop('BattleScene'); unbindBattle(); S.game.scene.start('OverworldScene');
  }
  function resetJoy() { S.joy.active = false; S.joy.x = S.joy.y = 0; S.joy.run = false; const k = document.querySelector('#gk-joy i'); if (k) k.style.transform = ''; }
  function startBattle() {
    const rng = (() => { let a = (Date.now() ^ 0x5bd1e995) >>> 0; return () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; }; })();
    const others = CIVS.filter(c => c !== S.sel); for (let i = others.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; [others[i], others[j]] = [others[j], others[i]]; }
    // team order: 0 = player (S), 1 = W, 2 = N, 3 = E
    S.lastCfg = { civs: [S.sel, others[0], others[1], others[2]], army: +$('gk-army').value, quality: $('gk-qual').value, mapSize: 44, seed: (Date.now() & 0x7fffffff) };
    hideMenu(); S.game.scene.start('BattleScene', S.lastCfg);
  }
  function startExplore() { hideMenu(); S.game.scene.start('GameScene'); }                // Open World (GameScene)
  function startCampaign() { hideMenu(); S.game.scene.start('OverworldScene'); }          // Campaign: Crown Basin overworld (OverworldScene) -- jaisa hai waisa (dev hash)
  /* CAMPAIGN flows: statics (sim/camp/state) reset karke OverworldScene start. New = random seed (UI mein Date.now theek: sim ke andar nahi). Continue = save slot (null = latest). */
  function resetCampaignStatics() { OverworldScene.SIM = null; OverworldScene.CAMP = null; OverworldScene.S = null; OverworldScene.pendingLoad = null; OverworldScene.newSeed = 0; }
  function newCampaign() { resetCampaignStatics(); OverworldScene.newSeed = (Date.now() & 0x7fffffff) | 1; hideMenu(); S.game.scene.start('OverworldScene'); }
  function continueCampaign(slot) {
    const L = CampaignSave.list(); const sl = slot || (L[0] && L[0].slot); const obj = sl ? CampaignSave.read(sl) : null;
    if (!obj) { setTxt($('gk-menumsg'), 'That save is missing or corrupted - starting a new campaign.'); refreshCampBtns(); return newCampaign(); }
    resetCampaignStatics(); OverworldScene.pendingLoad = obj; hideMenu(); S.game.scene.start('OverworldScene');
  }
  function showLoad() {
    let o = $('gk-load'); if (!o) { o = el('div', 'gk-overlay'); o.id = 'gk-load'; document.body.appendChild(o); } o.classList.remove('gk-hide'); const L = CampaignSave.list(), nm = { auto: 'Autosave', 1: 'Slot 1', 2: 'Slot 2', 3: 'Slot 3' };
    o.innerHTML = '<div class="gk-card-wrap"><div class="gk-title">Load Campaign</div></div>'; const w = o.firstChild;
    if (!L.length) w.appendChild(el('div', 'gk-sub', 'No saved campaigns yet.'));
    L.forEach(m => { const row = el('div', 'gk-row', `<span style="min-width:220px;text-align:left"><b>${nm[m.slot]}</b> &middot; Day ${m.day} &middot; ${m.gold} g &middot; ${m.size} men &middot; tier ${m.tier}</span>`);
      const b = el('button', 'gk-btn', 'Load'), d = el('button', 'gk-btn alt', 'Delete'); b.onclick = () => { o.classList.add('gk-hide'); continueCampaign(m.slot); }; d.onclick = () => { CampaignSave.remove(m.slot); showLoad(); refreshCampBtns(); }; row.append(b, d); w.appendChild(row); });
    const c = el('button', 'gk-btn alt', 'Close'); c.onclick = () => o.classList.add('gk-hide'); const rr = el('div', 'gk-row'); rr.appendChild(c); w.appendChild(rr);
  }
  function refreshCampBtns() { if (!S.cbtn) return; const has = CampaignSave.list().length > 0; S.cbtn.bCont.classList.toggle('gk-hide', !has); S.cbtn.bLoad.classList.toggle('gk-hide', !has); S.cbtn.b3.textContent = has ? 'New Campaign' : 'Campaign (Open World)'; S.cbtn.b3.classList.toggle('big', !has); }
  /* Explore (Campaign se aaya) -> Overworld par wapas. Settlement ke Explore ka 'Exit' button / Esc yahi karta hai. */
  function exitExplore() { if (!S.world || !S.world.ret) return toMenu(); const r = S.world.ret; document.getElementById('hud').style.display = 'none'; S.world.scene.start(r); }
  function hideMenu() { $('gk-menu').classList.add('gk-hide'); }
  function showMenu() { refreshCampBtns(); refreshLocks(); $('gk-menu').classList.remove('gk-hide'); $('gk-hud').classList.add('gk-hide'); $('gk-touch').classList.add('gk-hide'); resetJoy(); $('gk-result').classList.add('gk-hide'); $('gk-pause').classList.add('gk-hide'); document.getElementById('hud').style.display = 'none'; }
  function toMenu() { if (S.scene) S.game.scene.stop('BattleScene'); if (S.world) S.game.scene.stop('GameScene'); if (S.game.scene.isActive('OverworldScene')) S.game.scene.stop('OverworldScene'); showMenu(); S.game.scene.start('MenuScene'); }

  function bindBattle(scene) {
    S.scene = scene; S.cache = {}; $('gk-hud').classList.remove('gk-hide'); $('gk-result').classList.add('gk-hide'); $('gk-pause').classList.add('gk-hide');
    showTouch(false); $('gk-act').classList.add('gk-hide');
    refreshControls(scene); update(scene);
  }
  function unbindBattle() { S.scene = null; resetJoy(); $('gk-hud').classList.add('gk-hide'); $('gk-touch').classList.add('gk-hide'); }
  /* touch layer: pad (joystick/RUN/TALK) sirf pointer:coarse par; xtop (fullscreen+menu) sirf explore mein (battle ke apne top buttons hain) */
  function showTouch(explore) { $('gk-touch').classList.remove('gk-hide'); $('gk-pad').classList.toggle('gk-hide', !isTouch()); $('gk-xtop').classList.toggle('gk-hide', !explore); }
  function bindExplore(scene) { S.world = scene; S.cache.act = -1; showTouch(true); $('gk-xtop').lastElementChild.textContent = scene.ret ? 'Exit' : 'Menu'; }
  function unbindExplore() { S.world = null; resetJoy(); $('gk-touch').classList.add('gk-hide'); $('gk-act').classList.add('gk-hide'); S.cache.act = -1; }
  function setInteract(v) { if (S.cache.act === v) return; S.cache.act = v; $('gk-act').classList.toggle('gk-hide', !v); if (v) GKMobile.vibrate(8); }    // change-only DOM write
  /* order / group / formation buttons ka highlight. Sirf tab DOM chhoota hai jab state badli (key = bitmask) -> event-driven, per-frame nahi.
   * (orderChanged(o) ka naya roop: order ab selected group ka hota hai; groups ke order alag ho to koi order button highlight nahi.) */
  function refreshControls(scene) {
    const sim = scene.sim; if (!sim) return;
    const m = sim.selMask[0], f = sim.formation[0], o = sim.selOrder(0), key = m | (f << 3) | ((o + 1) << 5);
    if (S.cache.ctl === key) return; S.cache.ctl = key;
    [...$('gk-orders').children].forEach((b, i) => b.classList.toggle('on', i === o));
    [...$('gk-groups').children].forEach((b, i) => b.classList.toggle('on', m === GROUPS[i][1]));
    [...$('gk-forms').children].forEach((b, i) => b.classList.toggle('on', i === f));
  }
  function setPaused(p) { $('gk-pause').classList.toggle('gk-hide', !p); }
  function showPerf(v) { $('gk-perf').classList.toggle('gk-hide', !v); }
  function toast(msg, ms) { const t = $('gk-toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), ms || 2200); }

  function update(scene) {                                  // ~4 Hz: HUD + minimap + perf
    const sim = scene.sim, R = window.ROSTER; if (!sim) return;
    const chips = $('gk-teams').children;
    for (let t = 0; t < 4; t++) {
      const c = chips[t], nm = R[scene.cfg.civs[t]].name.replace(' Empire', '').replace(' Kingdom', '');
      setTxt(c.firstElementChild, `${t === 0 ? '★ ' : ''}${nm}  ⚔ ${sim.remaining(t)}`);
      const pct = Math.max(0, sim.keepHp[t] / sim.keepMax[t] * 100) | 0; const bar = c.lastElementChild.firstElementChild;
      if (bar._v !== pct) { bar.style.width = pct + '%'; bar._v = pct; } c.classList.toggle('dead', !sim.teamAlive[t]);
    }
    const k = sim.cmdId[0], cm = $('gk-cmdhp');
    const rc = sim.routCount(0), mo = sim.avgMorale(0) | 0;                // Phase 7: morale + routing count (O(hi) @ 4 Hz)
    setTxt(cm, k >= 0 ? `Commander ${Math.max(0, sim.hp[k] | 0)}/${sim.mhp[k] | 0}  |  ${FORM_NAMES[sim.formation[0]]}  |  Inf ${ORDER_SHORT[sim.ordR[0]]} Arc ${ORDER_SHORT[sim.ordR[1]]} Cav ${ORDER_SHORT[sim.ordR[2]]}  |  Morale ${mo}${rc ? ' (' + rc + ' fleeing)' : ''}` : (sim.noRespawn[0] || sim.cmdT[0] > 1e8 ? 'Commander down' : `Commander down - respawn ${Math.max(0, sim.cmdT[0]) | 0}s`));
    const ob = $('gk-obj'), ot = scene.objText ? scene.objText() : '', wn = sim.weather ? BattleSim.C.WEATHER_NAMES[sim.weather] : '', full = ot + (wn ? (ot ? '  |  ' : '') + wn : '');
    if (full) { ob.classList.remove('gk-hide'); setTxt(ob, full); } else ob.classList.add('gk-hide');
    refreshControls(scene);                                 // safety net (4 Hz, change-only)
    // minimap (iso diamond)
    const g = S.mctx, W = 176, H = 88, N = scene.N; g.clearRect(0, 0, W, H);
    g.fillStyle = '#243d22'; g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W, H / 2); g.lineTo(W / 2, H); g.lineTo(0, H / 2); g.closePath(); g.fill();
    const mx = (gx, gy) => W / 2 + (gx - gy) / N * (W / 2), my = (gx, gy) => (gx + gy) / (2 * N) * H;
    for (let t = 0; t < 4; t++) { g.fillStyle = sim.teamAlive[t] ? TEAM_COL[t] : '#555'; g.fillRect(mx(sim.keepX[t], sim.keepY[t]) - 4, my(sim.keepX[t], sim.keepY[t]) - 3, 8, 6); }
    for (let t = 0; t < 4; t++) { g.fillStyle = TEAM_COL[t]; for (let i = 0; i < sim.hi; i++) if (sim.alive[i] && sim.team[i] === t) g.fillRect(mx(sim.x[i], sim.y[i]) - 1, my(sim.x[i], sim.y[i]) - 1, sim.role[i] >= 3 ? 3 : 2, sim.role[i] >= 3 ? 3 : 2); }
    const pf = $('gk-perf');
    if (!pf.classList.contains('gk-hide')) {
      const mem = performance.memory ? ` heap ${(performance.memory.usedJSHeapSize / 1048576) | 0}MB` : '';
      pf.textContent = `fps ${(scene.fps || 0).toFixed(0)}  sim ${scene.simMs.toFixed(2)}ms (max ${scene.simMax.toFixed(1)})\nunits ${sim.popCount()}  drawn ${scene.visCount}  quality ${scene.lowQ ? 'LOW' : 'HIGH'}${mem}`;
    }
  }

  function showResult(scene) {
    const sim = scene.sim, win = sim.winner === 0, r = $('gk-result'); const m = sim.time | 0;
    r.innerHTML = `<h1 style="color:${win ? '#e8c04a' : '#e74c3c'}">${win ? 'VICTORY' : 'DEFEAT'}</h1>
      <div class="gk-sub">${win ? 'Your empire stands alone.' : 'Your castle has fallen.'}<br>Time ${(m / 60) | 0}m ${m % 60}s &nbsp;|&nbsp; Kills ${sim.kills[0]} &nbsp;|&nbsp; Lost ${sim.lost[0]}</div>`;
    if (scene.cfg.skirmish) { const row0 = el('div', 'gk-row'), c = el('button', 'gk-btn gold big', 'Continue (back to the map)'); c.onclick = () => finishSkirmish(scene); row0.appendChild(c); r.appendChild(row0); r.classList.remove('gk-hide'); return; }   // Campaign Fight: sirf Continue
    if (scene.cfg.chapter) {                                                                // STORY chapter: jeet = outro + unlock, haar = retry
      const cfg = scene.cfg, res = GKStory.onResult(cfg, win), n = cfg.chapter, why = { time: 'Time ran out.', target: 'The raider captain is dead!', zone: 'The junction is yours!', survived: 'You held out!', defeat: 'Your army is gone.' }[sim.endReason] || '';
      r.innerHTML = `<h1 style="color:${win ? '#e8c04a' : '#e74c3c'}">${res.title}</h1><div class="gk-sub">${res.text}<br>${why} Time ${(m / 60) | 0}m ${m % 60}s &nbsp;|&nbsp; Kills ${sim.kills[0]} &nbsp;|&nbsp; Lost ${sim.lost[0]}</div>`;
      const row1 = el('div', 'gk-row'), back = () => { r.classList.add('gk-hide'); if (cfg.fromCampaign) return returnToCampaign(scene, n, win); toMenu(); GKStory.openChapters(); };
      if (win) { const c = el('button', 'gk-btn gold big', 'Continue'); c.onclick = () => { r.classList.add('gk-hide'); S.game.scene.stop('BattleScene'); unbindBattle(); GKStory.outro(n, back); }; row1.appendChild(c); }
      else { const a = el('button', 'gk-btn gold', 'Retry'), b = el('button', 'gk-btn alt', cfg.fromCampaign ? 'Back to the map' : 'Chapters'); a.onclick = () => { r.classList.add('gk-hide'); startChapterBattle(Object.assign(GKStory.battleCfg(n, cfg.quality), { fromCampaign: cfg.fromCampaign })); }; b.onclick = back; row1.append(a, b); }
      r.appendChild(row1); r.classList.remove('gk-hide'); refreshLocks(); return;
    }
    const row = el('div', 'gk-row'); const a = el('button', 'gk-btn', 'Play Again'), b = el('button', 'gk-btn alt', 'Menu');
    a.onclick = () => { r.classList.add('gk-hide'); const c = Object.assign({}, S.lastCfg, { seed: (Date.now() & 0x7fffffff) }); S.lastCfg = c; S.game.scene.start('BattleScene', c); }; b.onclick = toMenu;
    row.append(a, b); r.appendChild(row); r.classList.remove('gk-hide');
  }

  /* ---- Phase 7 helpers ---- */
  const TIPS = ['Shieldwall (F) makes your infantry take 40% less arrow damage while they stay near Pelayo.', 'Rain turns the field to mud: cavalry slows down and its charge drops from 1.75x to 1.25x.',
    'Trees and castle walls give cover: archers hit units behind them 30-50% less.', 'Units with low morale flee to their castle. Keep Pelayo alive -- his fall shakes the whole army.',
    'War elephants trample packed infantry (splash + knockback). Spread out or shoot them down.', 'Fire arrows (Arab, Egyptian) burn health and morale over time.',
    'Camel riders frighten horses: enemy cavalry near them hit 15% weaker.', 'English longbows pierce armour when the archers stand still (Hold, 2).',
    'Japanese troops (Bushido) almost never flee, and their charges hit harder.', 'Select a group (Q/E/R) before giving an order -- only that group obeys.', 'Press M to mute or unmute the sound.'];
  let tipI = (Date.now() / 1000 | 0) % TIPS.length;                                       // UI side (sim nahi) -- Date.now theek
  function randomTip() { tipI = (tipI + 1) % TIPS.length; return TIPS[tipI]; }
  function weatherHint(w) { return ['', 'Mud slows cavalry and weakens charges.', 'Everyone is slower, arrows fly shorter.', 'Foreign troops tire: their morale recovers slowly.'][w] || ''; }
  function refreshSoundBtn() { const b = $('gk-sndbtn'); if (b) b.innerHTML = GKMobile.settings.sound ? '&#128266;' : '&#128263;'; const c = $('gk-snd'); if (c) c.checked = GKMobile.settings.sound; if (window.GKOW && GKOW.refreshSound) GKOW.refreshSound(); }
  function toggleSound() { if (window.GKAudio) GKAudio.toggleMute(); else { GKMobile.settings.sound = !GKMobile.settings.sound; GKMobile.save(); } refreshSoundBtn(); toast(GKMobile.settings.sound ? 'Sound on' : 'Sound off'); }
  function refreshTactical(on) { const b = $('gk-tacbtn'); if (b) { b.classList.toggle('gold', !!on); b.innerHTML = on ? '&#8982; Tactical' : '&#8982; View'; } }
  function refreshLocks() { if (!S.grid || !window.GKStory) return; [...S.grid.children].forEach(c => c.classList.toggle('locked', !GKStory.battleOpen(c.dataset.civ))); if (!GKStory.battleOpen(S.sel)) { S.sel = 'spanish'; [...S.grid.children].forEach(x => x.classList.toggle('sel', x.dataset.civ === 'spanish')); } }
  /* story chapter battle start (menu ya Crown Basin se). Overworld chal raha ho to pehle band (uska _cleanup autosave karta hai). */
  function startChapterBattle(cfg) {
    hideMenu(); S.lastCfg = cfg;
    if (S.game.scene.isActive('OverworldScene')) { if (window.GKOW) GKOW.unbind(); S.game.scene.stop('OverworldScene'); }
    if (S.scene) { S.game.scene.stop('BattleScene'); unbindBattle(); }
    S.game.scene.start('BattleScene', cfg);
  }
  /* Crown Basin se aaya chapter battle khatam: Overworld wapas + renown (OverworldScene.create battleResult.chapter padhta hai) */
  function returnToCampaign(scene, n, win) { OverworldScene.battleResult = { chapter: n, win }; if (S.scene) { S.game.scene.stop('BattleScene'); unbindBattle(); } hideMenu(); S.game.scene.start('OverworldScene'); }
  return { init, refreshTactical, randomTip, weatherHint, toggleSound, refreshSoundBtn, refreshLocks, startChapterBattle, showLocation, hideLocation, startExplore, startCampaign, newCampaign, continueCampaign, refreshCampBtns, exitExplore, toMenu, showMenu, bindBattle, unbindBattle, bindExplore, unbindExplore, setInteract, update, refreshControls, FORM_NAMES, setPaused, showPerf, toast, showResult, get joy() { return S.joy; } };
})();
window.GKUI = GKUI;   // FIX Phase 7: top-level const window par nahi hota -- 'window.GKUI' checks (Esc router, save.js) ke liye zaroori
// end of ui.js -- naya HUD element: init() mein DOM, update() mein value. CSS = ui.css.
// Update Phase 7: Story button + chapter result flow (GKStory), Clan Banner button, volume slider + HUD mute (M), civ locks, objective/morale HUD line, tips, ESC router (capture-phase; fixes double-Esc / repeat toggle).
// Update: group (Q/E/R/T) + formation (F) buttons; orderChanged -> refreshControls (selected-group aware).
