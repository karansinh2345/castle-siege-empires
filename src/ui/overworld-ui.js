/* overworld-ui.js -- GKOW: Campaign Overworld ka DOM HUD (canvas par nahi => text sharp, Phaser load nahi).
 * KYA KARTA HAI: top-left "Day N HH:MM" clock + party + TIME CONTROL bar (Pause / 1x / 2x / 4x / 8x), top-right buttons (recenter / zoom +/- / fullscreen / menu), bottom-left minimap (tap = camera wahan),
 *   settlement popup (Enter / Go here / Attack / Trade / Recruit), toast, night overlay, F3 perf overlay (fps, heap, chunks).
 * KAISE KAAM KARTA HAI: DOM ek baar (init). OverworldScene ~4 Hz update(scene) bulata hai -- sirf badli hui value DOM mein likhi jaati hai (setTxt), minimap canvas 160x160 par
 *   baked minimap.png + settlement dots + player + camera rect. Sab buttons >= 44 px (mobile). Night overlay = ek div ka background alpha (change-only). */
const GKOW = (function () {
  const S = { game: null, scene: null, root: null, mini: null, mctx: null, miniImg: null, perfOn: false, popId: -1, civCol: null };
  const $ = id => document.getElementById(id);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const setTxt = (node, v) => { if (node._v !== v) { node.textContent = v; node._v = v; } };

  function init(game) {
    S.game = game;
    const r = S.root = el('div', 'gk-hide'); r.id = 'ow-hud';
    r.innerHTML = `<div id="ow-night"></div>
      <div id="ow-top"><div id="ow-clock"></div><div id="ow-party"></div></div>
      <div id="ow-time"></div><div id="ow-btns"></div>
      <canvas id="ow-mini" width="160" height="160"></canvas>
      <div id="ow-pop" class="gk-hide"><div class="ow-t"></div><div class="ow-s"></div><div class="ow-b"></div></div>
      <div id="ow-toast"></div><div id="ow-perf" class="gk-hide"></div>`;
    document.body.appendChild(r);
    const bt = $('ow-btns'), mk = (txt, title, fn, cls) => { const b = el('button', 'gk-btn alt ' + (cls || ''), txt); b.title = title; b.onclick = fn; bt.appendChild(b); return b; };
    S.bFollow = mk('&#8982;', 'Recenter (Space)', () => S.scene && S.scene._recenter());
    mk('+', 'Zoom in', () => S.scene && S.scene._setZoom(S.scene.zoom * 1.3)); mk('&minus;', 'Zoom out', () => S.scene && S.scene._setZoom(S.scene.zoom / 1.3));
    const fs = mk('&#9974;', 'Fullscreen', GKMobile.toggleFullscreen); if (!GKMobile.fsSupported) fs.classList.add('gk-hide');
    mk('\u2694', 'Party (P)', () => S.scene && !GKCamp.isOpen() && GKCamp.open(S.scene, 'party', -1));
    mk('\u2630', 'Save / Settings', () => S.scene && !GKCamp.isOpen() && GKCamp.open(S.scene, 'system', -1));
    S.bSnd = mk('&#128266;', 'Sound on/off (M)', () => { GKUI.toggleSound(); refreshSound(); }); refreshSound();   // Phase 7: mute toggle (mobile HUD)
    mk('Menu', 'Main menu (Esc)', () => GKUI.toMenu());
    // time control: Pause + 1x/2x/4x/8x (>=44 px). Click = scene.setSpeed(); highlight setSpeed() se
    S.tb = []; [['\u23F8', 0], ['1x', 1], ['2x', 2], ['4x', 4], ['8x', 8]].forEach(([t, v]) => { const b = el('button', 'gk-btn alt', t); b.dataset.ts = v; b.title = v ? v + 'x speed' : 'Pause (Space)'; b.onclick = () => S.scene && S.scene.setSpeed(v); $('ow-time').appendChild(b); S.tb.push(b); });
    S.mini = $('ow-mini'); S.mctx = S.mini.getContext('2d');
    S.mini.addEventListener('pointerdown', e => { if (!S.scene) return; e.preventDefault(); const b = S.mini.getBoundingClientRect(); S.scene.centerOnCell((e.clientX - b.left) / b.width * 160, (e.clientY - b.top) / b.height * 160); });
    const pb = r.querySelector('#ow-pop .ow-b');
    [['enter', 'Enter'], ['go', 'Go'], ['auto', 'Travel here (auto)'], ['attack', 'Attack'], ['trade', 'Trade'], ['recruit', 'Recruit']].forEach(([a, t]) => {
      const b = el('button', 'gk-btn ' + (a === 'enter' ? '' : 'alt'), t); b.dataset.act = a; b.onclick = () => { if (!S.scene || S.popId < 0) return; /* popId -1 = band, -2 = party info (buttons hidden) */ const id = S.popId; if (a === 'enter' || a === 'go' || a === 'auto') closeMenu(); S.scene.action(a, id); }; pb.appendChild(b);
    });
    const x = el('button', 'gk-btn alt ow-x', '&times;'); x.title = 'Close'; x.onclick = closeMenu; r.querySelector('#ow-pop').appendChild(x);
    ['pointerdown', 'wheel'].forEach(ev => { r.querySelector('#ow-pop').addEventListener(ev, e => e.stopPropagation()); });
  }

  function bind(scene) {
    S.scene = scene; S.root.classList.remove('gk-hide'); if (window.GKAudio) GKAudio.setAmbient('wind');   // Phase 7: halki hawa (Crown Basin)
    S.civCol = scene.J.civs.map(c => c.color).concat(['#e8e4d8', '#f1c40f']); S.popId = -1; $('ow-pop').classList.add('gk-hide');
    if (!S.miniImg) { S.miniImg = new Image(); S.miniImg.src = scene.J.files.minimap; }
    S.lastNight = -1; S.cacheDay = ''; update(scene);
  }
  function refreshSound() { if (S.bSnd) S.bSnd.innerHTML = GKMobile.settings.sound ? '&#128266;' : '&#128263;'; }
  function unbind() { if (window.GKAudio) GKAudio.setAmbient('none'); S.scene = null; if (S.root) S.root.classList.add('gk-hide'); }
  /* AI party info popup (tap): naam, faction, size, morale, relation, kya kar rahi hai. Buttons chhupte hain (sirf Close). */
  function showParty(info) {
    S.popId = -2; const p = $('ow-pop'), cc = S.civCol[info.fac] || '#e8e4d8'; p.classList.remove('gk-hide'); p.classList.add('ow-info'); p.style.setProperty('--c', cc);
    const TY = ['Lord', 'Caravan', 'Villagers', 'Patrol', 'Bandits', 'Player'], GL = ['travelling', 'raiding', 'visiting', 'delivering', 'heading home', 'patrolling'], rel = info.rel;
    p.querySelector('.ow-t').textContent = info.name;
    p.querySelector('.ow-s').textContent = `${info.facName} ${TY[info.type]} \u00b7 ${info.size} men \u00b7 morale ${info.morale} \u00b7 relation ${rel > 0 ? '+' : ''}${rel} \u00b7 ${info.state ? (GL[info.goal] || 'travelling') : 'resting'}`;
    GKMobile.vibrate(8);
  }
  /* ---- TUTORIAL tips: pehli baar 5 chhote tips (card, Next/Skip), localStorage 'gk-tut-v1'. Modal khula ho to ruk jata hai. ---- */
  const TIPS = ['Tap the map to travel. Roads are faster than open ground; tap a town or village for options.', 'Stand next to a settlement to Trade, Recruit or take Quests (its menu has Enter / Travel / Attack).',
    'Space pauses time, keys 1-4 (or the buttons) change speed. Pause whenever you need to think!', 'Wages cost gold every day. Earn it by trading goods between towns, quests and loot, or your troops will desert.',
    'Bandits and hostile lords will attack: Attack (auto), Fight (real battle) or Retreat. The sword button / P opens your Party and Journal; the gold diamonds on the map are quest targets.'];
  function tipDone() { try { return localStorage.getItem('gk-tut-v1') === '1'; } catch (e) { return false; } }
  function tipSet(v) { try { localStorage.setItem('gk-tut-v1', v ? '1' : '0'); } catch (e) { /* ignore */ } }
  function tipShow(n) {
    let t = $('ow-tip'); if (!t) { t = el('div', 'gk-hide'); t.id = 'ow-tip'; t.innerHTML = '<div class="ow-tt"></div><div class="ow-tb"></div>'; S.root.appendChild(t);
      const nx = el('button', 'gk-btn', 'Next'), sk = el('button', 'gk-btn alt', 'Skip tips'); nx.onclick = () => { S.tip++; if (S.tip >= TIPS.length) { tipSet(true); t.classList.add('gk-hide'); } else tipShow(S.tip); }; sk.onclick = () => { tipSet(true); S.tip = 99; t.classList.add('gk-hide'); }; t.querySelector('.ow-tb').append(nx, sk); S.tipNx = nx; }
    t.classList.remove('gk-hide'); t.querySelector('.ow-tt').textContent = 'Tip ' + (n + 1) + '/' + TIPS.length + ': ' + TIPS[n]; S.tipNx.textContent = n === TIPS.length - 1 ? 'Got it' : 'Next';
  }
  /* ~2 Hz scene se: tips tabhi jab koi modal na ho aur pehli baar */
  function tipTick(scene) { if (S.tip === undefined) S.tip = tipDone() ? 99 : -1; if (S.tip === -1 && !GKCamp.isOpen() && scene.frameN > 120) { S.tip = 0; tipShow(0); } }
  function tipReset() { tipSet(false); S.tip = -1; const t = $('ow-tip'); if (t) t.classList.add('gk-hide'); }
  function closeMenu() { if (S.popId === -1) return false; S.popId = -1; $('ow-pop').classList.add('gk-hide'); return true; }
  function setFollow(v) { S.bFollow && S.bFollow.classList.toggle('on', !!v); }
  function setPerf(v) { S.perfOn = !!v; $('ow-perf').classList.toggle('gk-hide', !v); }
  /* toast: ek hi DOM element reuse (alloc nahi); ms = kitni der (default 2400) */
  function toast(msg, ms) { const t = $('ow-toast'); if (t._v !== msg) { t.textContent = msg; t._v = msg; } t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => { t.classList.remove('show'); t._v = ''; }, ms || 2400); }
  function setSpeed(n) { S.curTs = n; for (let i = 0; i < S.tb.length; i++) S.tb[i].classList.toggle('on', +S.tb[i].dataset.ts === n); }

  /* settlement popup: info = {id,name,civ,kind,color,near,eta(days; -1 = no route)} */
  function showSettlement(info) {
    S.popId = info.id; const p = $('ow-pop'); p.classList.remove('gk-hide'); p.classList.remove('ow-info'); p.style.setProperty('--c', info.color);
    p.querySelector('.ow-t').textContent = info.name;
    p.querySelector('.ow-s').textContent = info.civ + ' ' + info.kind + ' · ' + (info.near ? 'you are here' : info.eta < 0 ? 'no route' : info.eta < 0.1 ? 'right next to you' : info.eta.toFixed(1) + ' days away') + (info.offer ? ' \u00b7 quest available!' : '');
    p.querySelector('[data-act=enter]').textContent = info.near ? 'Enter' : 'Go & Enter'; p.querySelector('[data-act=go]').classList.toggle('gk-hide', info.near); p.querySelector('[data-act=auto]').classList.toggle('gk-hide', info.near);
    GKMobile.vibrate(10);
  }

  /* ~4 Hz: clock, party, minimap, night, perf. Sirf badla hua DOM likhta hai. */
  function update(scene) {
    const st = scene.st, f = st.time - Math.floor(st.time), h = f * 24, hh = h | 0, mm = ((h - hh) * 6 | 0) * 10, day = Math.floor(st.time) + 1;
    setTxt($('ow-clock'), `${hh >= 6 && hh < 20 ? '☀' : '☾'} Day ${day}  ${hh < 10 ? '0' : ''}${hh}:${mm === 0 ? '00' : mm}`);
    setTxt($('ow-party'), `Pelayo's warband · ${scene.sim.size(0)} men · ${scene.sim.pGold[0] | 0}g · ${st.ts === 0 ? 'PAUSED' : 'speed ' + st.ts + 'x'}${scene.auto ? ' · auto-travel' : ''}${scene.sim.siege ? ' · siege ' + Math.max(0, scene.sim.siege.days - (scene.sim.day - scene.sim.siege.day0)) + 'd' : ''}`);   // current speed HUD me
    // night overlay: 19-21 ramp up, 21-4 full, 4-6 ramp down (alpha max 0.5)
    const a = (h >= 21 || h < 4) ? 1 : (h >= 19 ? (h - 19) / 2 : (h < 6 ? (6 - h) / 2 : 0)), na = Math.round(a * 0.5 * 50) / 50;
    if (S.lastNight !== na) { S.lastNight = na; $('ow-night').style.opacity = na; }
    // minimap
    const g = S.mctx, W = 160, J = scene.J; g.clearRect(0, 0, W, W); if (S.miniImg.complete && S.miniImg.naturalWidth) g.drawImage(S.miniImg, 0, 0, W, W); else { g.fillStyle = '#16304f'; g.fillRect(0, 0, W, W); }
    for (let i = 0; i < J.settlements.length; i++) { const s = J.settlements[i], ci = scene.sim.sOwner[i], big = s.kind !== 'village'; g.fillStyle = S.civCol[ci < 0 ? 8 : ci]; g.strokeStyle = '#000'; g.lineWidth = 1; const r = big ? 2.6 : 1.6; g.beginPath(); g.arc(s.x + .5, s.y + .5, r, 0, 6.3); g.fill(); g.stroke(); }
    // party + hideout + quest markers (minimap): lords = faction dot, hideouts = laal x, quest target = sunehra diamond
    const sm = scene.sim; for (let i = 1; i < 80; i++) if (sm.pAlive[i] && sm.pType[i] === 0 && !(sm.pHeld && sm.pHeld[i] >= 0)) { g.fillStyle = S.civCol[sm.pFac[i]] || '#fff'; g.fillRect(sm.pX[i] - 1.2, sm.pY[i] - 1.2, 2.4, 2.4); }
    g.strokeStyle = '#ff4030'; g.lineWidth = 1.4; for (let h = 0; h < sm.nH; h++) if (sm.hSeen[h] && sm.hAlive[h]) { g.beginPath(); g.moveTo(sm.hX[h] - 2, sm.hY[h] - 2); g.lineTo(sm.hX[h] + 2, sm.hY[h] + 2); g.moveTo(sm.hX[h] + 2, sm.hY[h] - 2); g.lineTo(sm.hX[h] - 2, sm.hY[h] + 2); g.stroke(); }
    for (let q = 0; q < 6; q++) if (sm.qType[q] >= 0 && sm.questTarget(q, S.qxy || (S.qxy = { x: 0, y: 0 }))) { const x = S.qxy.x, y = S.qxy.y; g.fillStyle = '#ffd34a'; g.strokeStyle = '#000'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y - 3.5); g.lineTo(x + 3, y); g.lineTo(x, y + 3.5); g.lineTo(x - 3, y); g.closePath(); g.fill(); g.stroke(); }
    g.strokeStyle = '#fff'; g.lineWidth = 1.2; g.strokeRect(scene.vx0 / 16, scene.vy0 / 16, (scene.vx1 - scene.vx0) / 16, (scene.vy1 - scene.vy0) / 16);
    g.fillStyle = '#ff4a3a'; g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.beginPath(); g.arc(st.x, st.y, 3.2, 0, 6.3); g.fill(); g.stroke();
    if (S.perfOn) {
      const mem = performance.memory ? ` heap ${(performance.memory.usedJSHeapSize / 1048576) | 0}MB` : '', C = OverworldScene.C;
      let slots = 0; for (let s = 0; s < C.POOL; s++) if (scene.slotChunk[s] >= 0) slots++;
      setTxt($('ow-perf'), `sim ${scene.sim.simMs.toFixed(2)}ms day ${scene.sim.day} parties ${scene.sim.nType[0] + scene.sim.nType[1] + scene.sim.nType[2] + scene.sim.nType[3] + scene.sim.nType[4]} (drawn ${scene.partyVis | 0}) wars ${scene.sim.nWars}\nfps ${scene.fps.toFixed(0)}${mem}  zoom ${scene.zoom.toFixed(2)}  ${scene.mode ? 'CHUNKS' : 'OVERVIEW'}\nchunks drawn ${slots}/${C.POOL} (need ${scene.needN})  tex loaded ${scene.texReady}/${C.TEXMAX}  loading ${scene.inflight}\nicons ${scene.iconVis}  labels ${scene.lblVis}  cell ${st.x.toFixed(1)},${st.y.toFixed(1)} ${scene.J.terrainNames[scene.nav.terrainAt(st.x, st.y)]}  ${scene.moving ? (scene.routeKind === 2 ? 'road' : 'direct') : 'idle'}`);
    }
  }

  return { init, bind, unbind, refreshSound, update, tipTick, tipReset, showParty, showSettlement, closeMenu, setFollow, setPerf, setSpeed, toast };
})();
window.GKOW = GKOW;   // FIX Phase 7: top-level const window par nahi hota -- 'window.GKOW' checks (Esc router, save.js) ke liye zaroori
// end of overworld-ui.js -- naya HUD element: init() mein DOM, update() mein value, CSS = overworld.css. Settlement actions = OverworldScene.action(act,id).
// Update Phase 7: sound button (refreshSound), pakde hue lords minimap se chhupe.
