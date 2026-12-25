/* ui.js -- DOM UI: main menu (civ select), battle HUD (team chips, minimap, orders), touch joystick, pause, result, perf overlay.
 * KYA KARTA HAI: Phaser canvas ke upar HTML elements dikhata hai aur BattleScene se baat karta hai (GKUI.bindBattle / update).
 * KAISE KAAM KARTA HAI: DOM ek baar banta hai (init). update() ~4 Hz chalta hai aur sirf badli hui values DOM mein likhta hai
 * (layout thrash nahi). Minimap ek chhota 2D canvas hai (176x88, iso diamond). Joystick = pointer events (touch + mouse). */
const GKUI = (function () {
  const TEAM_COL = ['#e8c04a', '#e74c3c', '#3498db', '#2ecc71'];        // slot colours: player gold, others red/blue/green (minimap+bars)
  const ORDER_NAMES = ['Follow', 'Hold', 'Charge'], ORDER_SHORT = ['Fol', 'Hold', 'Chg'];
  const FORM_NAMES = ['Blob', 'Line', 'Shieldwall', 'Wedge', 'Pike', 'Feint'];             // index = BattleSim.C.FORM_*
  const CRY_NAMES = ['Fury', 'Courage', 'Steadfast', 'Swift', 'True Aim'];
  const WEATHER_NAMES = ['Clear', 'Rain', 'Snow', 'Dusk'];
  /* atlas frame ko CSS sprite icon banao (HUD): sheet frame rect = ATLAS_MANIFEST[sheet].frames[name] {x,y,w,h}; s = scale */
  function aIcon(sheet, name, s) { return window.GKAtlas ? GKAtlas.icon(sheet, name, s) : ''; }
  function aIconOld(sheet, name, s) { const A = window.ATLAS_MANIFEST && window.ATLAS_MANIFEST[sheet], f = A && A.frames[name]; if (!f || f.x === undefined) return ''; return `<i class="gk-ic" style="width:${(f.w * s) | 0}px;height:${(f.h * s) | 0}px;background-image:url(${A.image});background-size:${(A.size[0] * s) | 0}px ${(A.size[1] * s) | 0}px;background-position:-${(f.x * s) | 0}px -${(f.y * s) | 0}px"></i>`; }
  const GROUPS = [['Q Infantry', 1, 'inf_swordsman'], ['E Archers', 2, 'rng_hooded_archer'], ['R Cavalry', 4, 'cav_knight'], ['T All', 7, 'standard_bearer']];   // [label, GRP_* mask, squad-card icon (units_roster atlas)]   // [label, GRP_* mask] -- BattleSim.C.GRP_* se match
  const CIVS = ['indian', 'arab', 'japanese', 'roman', 'english', 'spanish', 'egyptian', 'persian', 'vikings', 'xin'];   // NEW: vikings + xin (10 civs)
  const S = { scene: null, game: null, sel: 'spanish', joy: { active: false, x: 0, y: 0, run: false }, joyForce: null, cache: {}, mini: null, mctx: null };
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
    w.appendChild(el('div', 'gk-sub', 'Pelayo\'s Last Stand &mdash; rise from humble levy with a borrowed spear to My General.'));
    const grid = el('div', 'gk-civs'); w.appendChild(grid);
    CIVS.forEach(c => {
      const card = el('div', 'gk-civ' + (c === S.sel ? ' sel' : ''), `<img src="${man.images['banner_' + c].path}" alt=""><b>${R[c].name.replace(' Empire', '').replace(' Kingdom', '')}</b><small>${R[c].tagline}</small>`);
      card.onclick = () => { S.sel = c; [...grid.children].forEach(x => x.classList.remove('sel')); card.classList.add('sel'); };
      grid.appendChild(card);
    });
    const row = el('div', 'gk-row', `Army: <select class="gk-sel" id="gk-army"><option value="40">Small (40)</option><option value="70" selected>Medium (70)</option><option value="100">Large (100)</option></select>
      Quality: <select class="gk-sel" id="gk-qual"><option value="auto" selected>Auto</option><option value="high">High</option><option value="low">Low (4 GB phones)</option></select>`);
    w.appendChild(row);
    // MOBILE settings: haptics, battery saver (30 fps), fullscreen, install (PWA). Sab >=44px tap target (label padding).
    const r3 = el('div', 'gk-row gk-set', `<label class="gk-chk"><input type="checkbox" id="gk-hap"> Haptics</label><label class="gk-chk"><input type="checkbox" id="gk-sav"> Battery saver (30 fps)</label>`);
    const fsb = el('button', 'gk-btn alt gk-small', 'Fullscreen'), inb = el('button', 'gk-btn alt gk-small gk-hide', 'Install app');
    fsb.onclick = GKMobile.toggleFullscreen; inb.onclick = GKMobile.install; if (!GKMobile.fsSupported) fsb.classList.add('gk-hide');
    r3.append(fsb, inb); w.appendChild(r3);
    const snd = el('label', 'gk-chk', '<input type="checkbox" id="gk-snd"> Sound'), spd = el('label', 'gk-chk', 'Default speed <select class="gk-sel" id="gk-spd"><option value="1">1x</option><option value="2">2x</option><option value="4">4x</option><option value="8">8x</option></select>');
    r3.append(snd, spd); const sndI = snd.querySelector('input'), spdS = spd.querySelector('select'); sndI.checked = GKMobile.settings.sound; spdS.value = String(GKMobile.settings.speed);
    sndI.onchange = () => { GKMobile.settings.sound = sndI.checked; GKMobile.save(); }; spdS.onchange = () => { GKMobile.settings.speed = +spdS.value; GKMobile.save(); };
    const hap = r3.querySelector('#gk-hap'), sav = r3.querySelector('#gk-sav'); hap.checked = GKMobile.settings.haptics; sav.checked = GKMobile.settings.saver;
    hap.onchange = () => { GKMobile.settings.haptics = hap.checked; GKMobile.save(); GKMobile.vibrate(25); };
    sav.onchange = () => { GKMobile.settings.saver = sav.checked; GKMobile.save(); GKMobile.applySaver(S.game); };
    GKMobile.onInstallAvail(v => inb.classList.toggle('gk-hide', !v));
    // MAIN MENU: Campaign = primary (bada, gold), Battle = waise hi. Purana Explore sandbox ab 'Dev / Sandbox' toggle ke andar (hide by default).
    // CAMPAIGN buttons: save ho to Continue (latest) + New Campaign + Load; warna sirf 'Campaign (Open World)'. refreshCampBtns() showMenu par dobara.
    const r2 = el('div', 'gk-row gk-main'); const bCont = el('button', 'gk-btn gold big', 'Continue'), b3 = el('button', 'gk-btn gold big', 'Campaign (Open World)'), bLoad = el('button', 'gk-btn alt', 'Load'), b1 = el('button', 'gk-btn', 'Battle &mdash; 4 Castles');
    bCont.onclick = () => continueCampaign(null); b3.onclick = newCampaign; bLoad.onclick = showLoad; b1.onclick = startBattle; r2.append(bCont, b3, bLoad, b1); w.appendChild(r2);
    const mm = el('div', 'gk-sub'); mm.id = 'gk-menumsg'; w.appendChild(mm); S.cbtn = { bCont, b3, bLoad };
    const dv = el('div', 'gk-row gk-dev'), dtg = el('button', 'gk-btn alt gk-small', 'Dev / Sandbox \u25BE'), dpn = el('div', 'gk-row gk-hide'), b2 = el('button', 'gk-btn alt gk-small', 'Explore Sandbox (old village)');
    b2.onclick = startExplore; dpn.appendChild(b2); dtg.onclick = () => { dpn.classList.toggle('gk-hide'); dtg.textContent = 'Dev / Sandbox ' + (dpn.classList.contains('gk-hide') ? '\u25BE' : '\u25B4'); }; dv.appendChild(dtg); w.appendChild(dv); w.appendChild(dpn);
    w.appendChild(el('div', 'gk-sub gk-keys', 'WASD / joystick: move &nbsp;|&nbsp; Drag: pan &nbsp;|&nbsp; 1-3 Orders &nbsp; Q/E/R/T Groups &nbsp; F Formation &nbsp; G War Cry &nbsp; M Merge &nbsp; C Center &nbsp; P Pause &nbsp; F3 Perf'));
    document.body.appendChild(menu); refreshCampBtns();
    // rotate hint (portrait + coarse par CSS se dikhta hai; "Play anyway" se band)
    const rot = el('div', 'gk-overlay', '<div class="gk-rotico">&#8635;</div><div class="gk-title">Rotate your phone</div><div class="gk-sub">Landscape mein khelna best hai</div>'); rot.id = 'gk-rotate';
    const rb0 = el('button', 'gk-btn alt', 'Play anyway'); rb0.onclick = () => rot.classList.add('dismiss'); rot.appendChild(rb0); document.body.appendChild(rot);
    // location banner (centre, 3 s fade) + permanent small label (top-left) -- Explore (Campaign se) mein; DOM ek baar, GKUI.showLocation reuse karta hai
    const lb = el('div', 'gk-hide', '<div class="t"></div><div class="s"></div>'); lb.id = 'gk-locban'; document.body.appendChild(lb);
    const ll = el('div', 'gk-hide'); ll.id = 'gk-loclab'; document.body.appendChild(ll);
    // ---------- HUD ----------
    const wx = el('div', ''); wx.id = 'gk-weather'; document.body.appendChild(wx);         // lightweight CSS weather tint (0 asset bloat)
    const hud = el('div', ''); hud.id = 'gk-hud'; hud.classList.add('gk-hide');
    hud.innerHTML = `<div id="gk-teams"></div><canvas id="gk-mini" width="176" height="88"></canvas><div id="gk-port"></div><div id="gk-cmdhp"></div>
      <div id="gk-orders"></div><div id="gk-groups"></div><div id="gk-forms"></div><div id="gk-tac"></div><div id="gk-topbtns"></div><div id="gk-toast"></div><div id="gk-perf" class="gk-hide"></div>`;
    document.body.appendChild(hud);
    // touch layer (battle + explore dono): joystick (left), RUN (right), TALK (explore, NPC paas ho tab), top: fullscreen + menu (explore)
    const tc = el('div', 'gk-hide', `<div id="gk-pad" class="gk-hide"><div id="gk-joy"><i></i></div><div id="gk-act" class="gk-hide">TALK</div><div id="gk-run">RUN</div></div><div id="gk-xtop" class="gk-hide"></div>`); tc.id = 'gk-touch'; document.body.appendChild(tc);
    const xt = $('gk-xtop'), xj = el('button', 'gk-btn alt', 'Joy'), xfs = el('button', 'gk-btn alt', '&#9974;'), xmn = el('button', 'gk-btn alt', 'Menu');
    xj.onclick = toggleJoy; xfs.title = 'Fullscreen'; xfs.onclick = GKMobile.toggleFullscreen; if (!GKMobile.fsSupported) xfs.classList.add('gk-hide'); xmn.onclick = exitExplore; xt.append(xj, xfs, xmn);
    const act = $('gk-act'); act.addEventListener('pointerdown', e => { e.preventDefault(); S.world && S.world._interact(); });
    const tw = $('gk-teams'); for (let t = 0; t < 4; t++) { const d = el('div', 'gk-team', '<span></span><div class="gk-bar"><i></i></div>'); d.style.setProperty('--c', TEAM_COL[t]); tw.appendChild(d); }
    const ow = $('gk-orders'); ORDER_NAMES.forEach((n, i) => { const b = el('button', 'gk-btn', `${i + 1} ${n}`); b.onclick = () => S.scene && S.scene._order(i); b.ontouchstart = e => { e.preventDefault(); S.scene && S.scene._order(i); }; ow.appendChild(b); });
    // group select + formation buttons (touch ke liye; keyboard Q/E/R/T, F same kaam karte hain). Tap = onclick + ontouchstart (orders jaisa, double-fire nahi).
    const tap = (parent, label, fn) => { const b = el('button', 'gk-btn', label); b.onclick = () => S.scene && fn(); b.ontouchstart = e => { e.preventDefault(); S.scene && fn(); }; parent.appendChild(b); };
    GROUPS.forEach(g => tap($('gk-groups'), aIcon('units_roster', g[2], 0.22) + g[0], () => S.scene._selectGroup(g[1])));   // squad card = icon + label
    FORM_NAMES.forEach((n, f) => tap($('gk-forms'), (f === 0 ? 'F ' : '') + n, () => S.scene._setForm(f)));
    const bell = el('button', 'gk-btn gold', '&#128276; Bell [B]'); bell.id = 'gk-bell'; bell.onclick = () => S.scene && S.scene.ringBell(); bell.ontouchstart = e => { e.preventDefault(); S.scene && S.scene.ringBell(); }; $('gk-forms').appendChild(bell);   // Relic bell button (sirf relic wali battle mein dikhta hai)
    // Ordara / My General compact action bar: 5 War Cries + Merge
    CRY_NAMES.forEach((n, idx) => tap($('gk-tac'), n, () => S.scene.useWarCry(idx)));
    tap($('gk-tac'), 'Merge [M]', () => S.scene.mergeSquads());
    const tb = $('gk-topbtns');
    const pb = el('button', 'gk-btn alt', 'Pause'), spb = el('button', 'gk-btn alt', '1x'), jb = el('button', 'gk-btn alt', 'Joy'), wb = el('button', 'gk-btn alt', 'Wx'), mb = el('button', 'gk-btn alt', 'Menu'), fb = el('button', 'gk-btn alt', '&#9974; Full');
    pb.onclick = () => S.scene && S.scene.setPaused(!S.scene.paused);
    spb.id = 'gk-spdbtn'; spb.onclick = () => S.scene && S.scene.toggleSpeed();
    jb.onclick = toggleJoy; wb.title = 'Cycle Weather'; wb.onclick = () => S.scene && S.scene.cycleWeather();
    mb.onclick = toMenu; fb.onclick = GKMobile.toggleFullscreen; if (!GKMobile.fsSupported) fb.classList.add('gk-hide'); tb.append(pb, spb, jb, wb, mb, fb);
    S.mini = $('gk-mini'); S.mctx = S.mini.getContext('2d');
    // joystick (pointer events -> touch + mouse; stopPropagation prevents canvas drag-pan conflict)
    const joy = $('gk-joy'), knob = joy.firstElementChild; let pid = -1;
    const mv = e => { const r = joy.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2; let dx = e.clientX - cx, dy = e.clientY - cy; const L = Math.hypot(dx, dy), M = r.width / 2;
      if (L > M) { dx *= M / L; dy *= M / L; } S.joy.x = dx / M; S.joy.y = dy / M; S.joy.active = L > 8; knob.style.transform = `translate(${dx}px,${dy}px)`; };
    joy.addEventListener('pointerdown', e => { e.stopPropagation(); pid = e.pointerId; joy.setPointerCapture(pid); mv(e); });
    joy.addEventListener('pointermove', e => { if (e.pointerId === pid) { e.stopPropagation(); mv(e); } });
    const up = e => { if (e.pointerId === pid) { pid = -1; S.joy.active = false; S.joy.x = S.joy.y = 0; knob.style.transform = ''; } };
    joy.addEventListener('pointerup', up); joy.addEventListener('pointercancel', up);
    const run = $('gk-run'); run.addEventListener('pointerdown', e => { e.stopPropagation(); run.setPointerCapture(e.pointerId); S.joy.run = true; }); run.addEventListener('pointerup', () => { S.joy.run = false; }); run.addEventListener('pointercancel', () => { S.joy.run = false; });   // capture: ungli bahar phisle to RUN atke nahi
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
    const sim = scene.sim, k = scene.cfg.skirmish; OverworldScene.battleResult = { win: sim.winner === 0, lost0: sim.lost[0], kills0: sim.kills[0], armyP: k.armyP, armyE: k.armyE, i: k.i };
    $('gk-result').classList.add('gk-hide'); S.game.scene.stop('BattleScene'); unbindBattle(); S.game.scene.start('OverworldScene');
  }
  function resetJoy() { S.joy.active = false; S.joy.x = S.joy.y = 0; S.joy.run = false; const k = document.querySelector('#gk-joy i'); if (k) k.style.transform = ''; }
  function startBattle() {
    const rng = (() => { let a = (Date.now() ^ 0x5bd1e995) >>> 0; return () => { a = (Math.imul(a, 1664525) + 1013904223) >>> 0; return a / 4294967296; }; })();
    const others = CIVS.filter(c => c !== S.sel); for (let i = others.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; [others[i], others[j]] = [others[j], others[i]]; }
    { const tm = /teams=([a-z+]+)/.exec(location.hash); if (tm) { const f = tm[1].split('+').filter(c => CIVS.indexOf(c) >= 0); for (let k = 0; k < 3 && k < f.length; k++) others[k] = f[k]; } }   // DEV: #battle,teams=english+roman+japanese = AI civs fix
    // team order: 0 = player (S), 1 = W, 2 = N, 3 = E
    S.lastCfg = { civs: [S.sel, others[0], others[1], others[2]], army: +$('gk-army').value, quality: $('gk-qual').value, mapSize: 72, seed: (Date.now() & 0x7fffffff), relic: true, arena: true, theme: ['grass', 'grass', 'snow', 'grass', 'scorched', 'grass'][(Date.now() >> 4) % 6] };   // GRAND ARENA 72x72 (pehle 44) + relic + walls/river/siege   // relic:true = Relic of Dawn bell cart (battle mode)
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
  function showMenu() { refreshCampBtns(); $('gk-menu').classList.remove('gk-hide'); $('gk-hud').classList.add('gk-hide'); $('gk-touch').classList.add('gk-hide'); resetJoy(); $('gk-result').classList.add('gk-hide'); $('gk-pause').classList.add('gk-hide'); document.getElementById('hud').style.display = 'none'; }
  function toMenu() { if (S.scene) S.game.scene.stop('BattleScene'); if (S.world) S.game.scene.stop('GameScene'); if (S.game.scene.isActive('OverworldScene')) S.game.scene.stop('OverworldScene'); showMenu(); S.game.scene.start('MenuScene'); }

  function setWeather(w) { const el = $('gk-weather'); if (el) el.className = w ? ('wx-' + w) : ''; }
  function joyVisible() { return S.joyForce !== null ? S.joyForce : isTouch(); }
  function toggleJoy() { S.joyForce = !joyVisible(); $('gk-pad').classList.toggle('gk-hide', !S.joyForce); }
  function bindBattle(scene) {
    S.scene = scene; S.cache = {}; $('gk-hud').classList.remove('gk-hide');
    { const civ = scene.cfg.civs[0], p = $('gk-port'), mi = window.ASSET_MANIFEST.images['banner_' + civ];                      // commander portrait: Spanish = Pelayo (atlas), baaki = civ banner
      p.innerHTML = civ === 'spanish' ? aIcon('villagers_animals_banners', 'pelayo_idle', 0.9) : (mi ? `<img src="${mi.path}" style="height:56px;image-rendering:pixelated">` : ''); p.title = civ === 'spanish' ? 'Pelayo' : 'Commander'; } $('gk-result').classList.add('gk-hide'); $('gk-pause').classList.add('gk-hide');
    setWeather(scene.sim ? scene.sim.weather : 0);
    showTouch(false); $('gk-act').classList.add('gk-hide');
    refreshControls(scene); update(scene);
  }
  function unbindBattle() { S.scene = null; resetJoy(); setWeather(0); $('gk-hud').classList.add('gk-hide'); $('gk-touch').classList.add('gk-hide'); }
  /* touch layer: pad (joystick/RUN/TALK) auto-shown on pointer:coarse OR toggled on via Joy button */
  function showTouch(explore) { $('gk-touch').classList.remove('gk-hide'); $('gk-pad').classList.toggle('gk-hide', !joyVisible()); $('gk-xtop').classList.toggle('gk-hide', !explore); }
  function bindExplore(scene) { S.world = scene; S.cache.act = -1; showTouch(true); $('gk-xtop').lastElementChild.textContent = scene.ret ? 'Exit' : 'Menu'; }
  function unbindExplore() { S.world = null; resetJoy(); $('gk-touch').classList.add('gk-hide'); $('gk-act').classList.add('gk-hide'); S.cache.act = -1; }
  function setInteract(v) { if (S.cache.act === v) return; S.cache.act = v; $('gk-act').classList.toggle('gk-hide', !v); if (v) GKMobile.vibrate(8); }    // change-only DOM write
  /* order / group / formation buttons ka highlight. Sirf tab DOM chhoota hai jab state badli (key = bitmask) -> event-driven, per-frame nahi.
   * (orderChanged(o) ka naya roop: order ab selected group ka hota hai; groups ke order alag ho to koi order button highlight nahi.) */
  function refreshControls(scene) {
    const sim = scene.sim; if (!sim) return;
    const m = sim.selMask[0], f = sim.formation[0], o = sim.selOrder(0), key = m | (f << 3) | ((o + 1) << 5);
    if (S.cache.ctl === key) return; S.cache.ctl = key;
    const spb = $('gk-spdbtn'); if (spb) setTxt(spb, (scene.speed || 1) + 'x');
    [...$('gk-orders').children].forEach((b, i) => b.classList.toggle('on', i === o));
    [...$('gk-groups').children].forEach((b, i) => b.classList.toggle('on', m === GROUPS[i][1]));
    [...$('gk-forms').children].forEach((b, i) => { if (i < FORM_NAMES.length) b.classList.toggle('on', i === f); });
  }
  function setPaused(p) { $('gk-pause').classList.toggle('gk-hide', !p); }
  function showPerf(v) { $('gk-perf').classList.toggle('gk-hide', !v); }
  function bubble(who, text) { let b = $('gk-story'); if (!b) { b = el('div', 'gk-storybox'); b.id = 'gk-story'; document.body.appendChild(b); } b.innerHTML = `<b>${who}</b><span>${text.replace(/\n/g, '<br>')}</span><small>click / Space = skip</small>`; b.classList.add('show'); }   // story speech bubble (DOM, ek element)
  function hideBubble() { const b = $('gk-story'); if (b) b.classList.remove('show'); }
  function toast(msg) { const t = $('gk-toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2200); }

  function update(scene) {                                  // ~4 Hz: HUD + minimap + perf
    const sim = scene.sim, R = window.ROSTER; if (!sim) return;
    const chips = $('gk-teams').children;
    for (let t = 0; t < 4; t++) {
      const c = chips[t], nm = scene._tn(t).replace(' Empire', '').replace(' Kingdom', '');
      setTxt(c.firstElementChild, `${t === 0 ? '★ ' : ''}${nm}  ⚔ ${sim.remaining(t)}`);
      const pct = Math.max(0, sim.keepHp[t] / sim.keepMax[t] * 100) | 0; const bar = c.lastElementChild.firstElementChild;
      if (bar._v !== pct) { bar.style.width = pct + '%'; bar._v = pct; } c.classList.toggle('dead', !sim.teamAlive[t]);
    }
    const k = sim.cmdId[0], cm = $('gk-cmdhp');
    const campTxt = sim.campFire[0] ? ' | Camp FIRE' : '';
    setTxt(cm, k >= 0 ? `Cmd ${Math.max(0, sim.hp[k] | 0)}/${sim.mhp[k] | 0} | ${FORM_NAMES[sim.formation[0]]} | ${WEATHER_NAMES[sim.weather]} | Am ${sim.archerAmmoAvg(0)}${campTxt}` : `Commander down - ${Math.max(0, sim.cmdT[0]) | 0}s`);
    const tac = $('gk-tac'); if (tac) {
      const btns = tac.children;
      for (let i = 0; i < CRY_NAMES.length; i++) {
        const cd = sim.cryCd[i], on = sim.cryT[i] > 0;
        setTxt(btns[i], cd > 0 ? `${CRY_NAMES[i]} ${Math.ceil(cd)}s` : CRY_NAMES[i]);
        btns[i].classList.toggle('on', on);
      }
      const mc = sim.mergeCd[0];
      setTxt(btns[CRY_NAMES.length], mc > 0 ? `Merge ${Math.ceil(mc)}s` : 'Merge [M]');
    }
    refreshControls(scene);                                 // safety net (4 Hz, change-only)
    const bb = $('gk-bell'); if (bb) { const on = sim.relOn && sim.relAlive; bb.classList.toggle('gk-hide', !sim.relOn);
      setTxt(bb, !sim.relOn ? '' : (!sim.relAlive ? 'Relic destroyed' : (sim.relOwner === 0 ? (sim.relCd > 0 ? 'Bell ' + Math.ceil(sim.relCd) + 's' : '\u{1F514} Ring Bell [B]') : (sim.relOwner < 0 ? 'Relic: capture it' : 'Relic: enemy held')))); bb.classList.toggle('on', on && sim.relOwner === 0 && sim.relCd <= 0); }
    // minimap (iso diamond)
    const g = S.mctx, W = 176, H = 88, N = scene.N; g.clearRect(0, 0, W, H);
    g.fillStyle = '#243d22'; g.beginPath(); g.moveTo(W / 2, 0); g.lineTo(W, H / 2); g.lineTo(W / 2, H); g.lineTo(0, H / 2); g.closePath(); g.fill();
    const mx = (gx, gy) => W / 2 + (gx - gy) / N * (W / 2), my = (gx, gy) => (gx + gy) / (2 * N) * H;
    if (sim.arena) {                                                                   // arena: nadi ring + 4 pul + plateau (minimap)
      const c0 = N / 2; g.lineWidth = 3; g.strokeStyle = '#3a8fd0'; g.beginPath();
      for (let a = 0; a <= 64; a++) { const an = a / 64 * 6.2832, gx = c0 + Math.cos(an) * 14, gy = c0 + Math.sin(an) * 14; if (a) g.lineTo(mx(gx, gy), my(gx, gy)); else g.moveTo(mx(gx, gy), my(gx, gy)); } g.stroke();
      g.fillStyle = '#c8b27a'; for (let k = 0; k < 4; k++) { const an = 0.7854 + k * 1.5708, gx = c0 + Math.cos(an) * 14, gy = c0 + Math.sin(an) * 14; g.fillRect(mx(gx, gy) - 3, my(gx, gy) - 2, 6, 4); }
    }
    for (let t = 0; t < 4; t++) { g.fillStyle = sim.teamAlive[t] ? TEAM_COL[t] : '#555'; g.fillRect(mx(sim.keepX[t], sim.keepY[t]) - 4, my(sim.keepX[t], sim.keepY[t]) - 3, 8, 6); }
    if (sim.relOn && sim.relAlive) { g.fillStyle = sim.relOwner >= 0 ? TEAM_COL[sim.relOwner] : '#ffffff'; g.beginPath(); g.arc(mx(sim.relX, sim.relY), my(sim.relX, sim.relY), 4, 0, 6.2832); g.fill(); g.strokeStyle = '#000'; g.stroke(); }   // Relic marker
    for (let t = 0; t < 4; t++) { g.fillStyle = TEAM_COL[t]; for (let i = 0; i < sim.hi; i++) if (sim.alive[i] && sim.team[i] === t) g.fillRect(mx(sim.x[i], sim.y[i]) - 1, my(sim.x[i], sim.y[i]) - 1, sim.role[i] === 3 ? 3 : 2, sim.role[i] === 3 ? 3 : 2); }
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
    const row = el('div', 'gk-row'); const a = el('button', 'gk-btn', 'Play Again'), b = el('button', 'gk-btn alt', 'Menu');
    a.onclick = () => { r.classList.add('gk-hide'); const c = Object.assign({}, S.lastCfg, { seed: (Date.now() & 0x7fffffff) }); S.lastCfg = c; S.game.scene.start('BattleScene', c); }; b.onclick = toMenu;
    row.append(a, b); r.appendChild(row); r.classList.remove('gk-hide');
  }

  return { init, startBattle, showLocation, hideLocation, startExplore, startCampaign, newCampaign, continueCampaign, refreshCampBtns, exitExplore, toMenu, showMenu, bindBattle, unbindBattle, bindExplore, unbindExplore, setInteract, setWeather, toggleJoy, update, refreshControls, FORM_NAMES, setPaused, showPerf, toast, bubble, hideBubble, showResult, get joy() { return S.joy; } };
})();
// end of ui.js -- naya HUD element: init() mein DOM, update() mein value. CSS = ui.css.
// Update: group (Q/E/R/T) + formation (F) buttons; orderChanged -> refreshControls (selected-group aware).
