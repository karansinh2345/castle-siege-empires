/* story.js -- GKStory: "Pelayo's Last Stand" STORY CAMPAIGN controller (Chapters 1-8) -- chapter select, cutscenes, unlocks, campaign sync.
 * KYA KARTA HAI:
 *   - Progress {done: bitmask chapters, civs: unlocked civ ids} localStorage 'gk-story-v1' mein. Campaign (Crown Basin) save bhi ek copy rakhta hai (save.js st.chap) --
 *     load par dono OR (merge) hote hain => progress kahin se bhi kho nahi sakta. Size ~60 bytes.
 *   - Chapter select overlay: 8 cards (banner, civ, status: locked / play / done ✓), "Play" -> intro cutscene -> BattleScene (chapter cfg).
 *   - Cutscene overlay: banner art + title + 3-4 lines ek-ek karke fade (CSS), Continue / Skip (Esc bhi). Battle ke baad outro (jeet) ya retry (haar).
 *   - Jeet => done bit + chapter.unlock civs khulte hain (Battle mode civ grid + agle chapter). Ch.8 jeet = "Emperor of Empires" title.
 *   - Crown Basin sync: world story milestone k (data/campaign.json story[k]) chapter (k+1) ka battle offer karta hai (campaign story modal "Fight" button) -->
 *     launch(n, {fromCampaign:true}) -> jeet par OverworldScene.battleResult = {chapter} => renown + Overworld wapas.
 * KAISE KAAM KARTA HAI: sab event-driven DOM (koi per-frame kaam nahi). Battle cfg = CHAPTERS[n].battle + quality + seed (UI mein Date.now OK -- sim ke andar nahi).
 * Naya chapter = src/data/chapters.js mein entry; yahan kuch badalna nahi padta. */
const GKStory = (function () {
  const KEY = 'gk-story-v1', ALL = ['indian', 'arab', 'japanese', 'roman', 'english', 'spanish', 'egyptian', 'persian'];
  const S = { done: 0, civs: (window.STORY_CIVS || ['spanish']).slice(), emperor: false, cur: 0, fromCamp: false, escFn: null };
  try { const o = JSON.parse(localStorage.getItem(KEY) || 'null'); if (o && typeof o.done === 'number') { S.done = o.done | 0; if (Array.isArray(o.civs)) o.civs.forEach(c => { if (ALL.indexOf(c) >= 0 && S.civs.indexOf(c) < 0) S.civs.push(c); }); S.emperor = !!o.emperor; } } catch (e) { /* defaults */ }
  function save() { try { localStorage.setItem(KEY, JSON.stringify({ done: S.done, civs: S.civs, emperor: S.emperor })); } catch (e) { /* ignore */ } }
  const CH = () => window.CHAPTERS || [];
  const isDone = n => ((S.done >> (n - 1)) & 1) === 1;
  const available = n => n === 1 || isDone(n - 1);                            // chapter n tab khulta hai jab n-1 jeet liya
  /* Phase 8: UNLOCK_GATES_BATTLE = false => Battle mode (4 Castles) aur Campaign mein saari civs khuli. Story phir bhi unlock record karti hai
   * (chapter select + "Story" badge ke liye). true karo to purana behaviour: Battle grid sirf story-unlocked civs. */
  const UNLOCK_GATES_BATTLE = false;
  const unlocked = civ => S.civs.indexOf(civ) >= 0;                          // story progress (chapters ne kya khola)
  const battleOpen = civ => !UNLOCK_GATES_BATTLE || unlocked(civ);           // Battle grid isko use karta hai
  const $ = id => document.getElementById(id);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = t => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  function civName(c) { const R = window.ROSTER && ROSTER[c]; return R ? R.name.replace(' Empire', '').replace(' Kingdom', '') : c; }

  /* chapter n jeeta: done bit + unlocks (+ ch.8 = emperor). Return naye khule civs. */
  function complete(n) {
    const ch = CH()[n - 1]; if (!ch) return []; S.done |= 1 << (n - 1); const nu = [];
    (ch.unlock || []).forEach(c => { if (!unlocked(c)) { S.civs.push(c); nu.push(c); } }); if (n === CH().length) S.emperor = true; save(); return nu;
  }
  /* campaign save sync: {d, c, e} chhota object. merge = OR (kabhi progress kam nahi hota). */
  function exportState() { return { d: S.done, c: S.civs.slice(), e: S.emperor ? 1 : 0 }; }
  function mergeState(o) { if (!o || typeof o.d !== 'number') return; S.done |= o.d | 0; if (Array.isArray(o.c)) o.c.forEach(c => { if (ALL.indexOf(c) >= 0 && !unlocked(c)) S.civs.push(c); }); if (o.e) S.emperor = true; save(); }
  function unlockAll() { ALL.forEach(c => { if (!unlocked(c)) S.civs.push(c); }); save(); }

  /* BattleSim cfg for chapter n */
  function battleCfg(n, quality) {
    const ch = CH()[n - 1], b = ch.battle;
    return { civs: b.civs.slice(), comp: b.comp.map(a => a.slice()), allies: b.allies, weather: b.weather | 0, terrain: b.terrain || '', scenario: JSON.parse(JSON.stringify(b.scenario || {})),
      army: 0, mapSize: 44, quality: quality || 'auto', seed: ((Date.now() & 0x7fffffff) ^ (n * 7919)) >>> 0, chapter: n, chapterTitle: ch.title };
  }

  /* ---------- overlays ---------- */
  function overlay(id) { let o = $(id); if (!o) { o = el('div', 'gk-overlay gk-story'); o.id = id; document.body.appendChild(o); } o.classList.remove('gk-hide'); return o; }
  function hide(id) { const o = $(id); if (o) o.classList.add('gk-hide'); }
  /* CUTSCENE: banner + title + lines (har 0.9 s ek line). onDone(skip?) */
  function cutscene(n, lines, title, onDone, btnText) {
    const ch = CH()[n - 1], man = window.ASSET_MANIFEST, bimg = man && man.images[ch.banner] ? man.images[ch.banner].path : '';
    const o = overlay('gk-cut'); o.innerHTML = `<div class="gk-card-wrap gk-cutcard"><img class="gk-cutban" src="${bimg}" alt=""><div class="gk-cutnum">Chapter ${n}</div><div class="gk-title">${esc(title)}</div>
      <div class="gk-cutlines">${lines.map((l, i) => `<p style="animation-delay:${(0.3 + i * 0.9).toFixed(1)}s">${esc(l)}</p>`).join('')}</div>
      <div class="gk-row"><button class="gk-btn gold big" id="gk-cutgo">${btnText || 'Continue'}</button></div></div>`;
    const go = () => { S.escFn = null; hide('gk-cut'); if (window.GKAudio) GKAudio.play('click', 0.6); onDone(); };
    $('gk-cutgo').onclick = go; S.escFn = go;                                                  // Esc = Skip / Continue (ui.js document keydown)
    if (window.GKAudio) GKAudio.play('horn', 0.5);
  }
  /* CHAPTER SELECT */
  function openChapters() {
    const o = overlay('gk-chap'), L = CH(); let h = `<div class="gk-card-wrap"><div class="gk-title">Pelayo's Last Stand</div><div class="gk-sub">${S.emperor ? '&#9819; Emperor of Empires &mdash; ' : ''}Story campaign: win each chapter to unlock the next and new empires.</div><div class="gk-chaps">`;
    L.forEach(ch => {
      const n = ch.id, d = isDone(n), a = available(n), man = window.ASSET_MANIFEST, bimg = man && man.images[ch.banner] ? man.images[ch.banner].path : '';
      h += `<div class="gk-chap${d ? ' done' : ''}${a ? '' : ' lock'}"><img src="${bimg}" alt=""><b>${n}. ${esc(ch.title)}</b><small>${esc(civName(ch.civ))}${ch.unlock && ch.unlock.length ? ' &middot; unlocks ' + ch.unlock.map(civName).join(', ') : ''}</small>
        <button class="gk-btn ${d ? 'alt' : ''}" data-ch="${n}" ${a ? '' : 'disabled'}>${d ? 'Replay' : (a ? 'Play' : '&#128274; Locked')}</button></div>`;
    });
    h += `</div><div class="gk-row"><button class="gk-btn alt" id="gk-chapx">Back</button></div></div>`; o.innerHTML = h;
    o.querySelector('.gk-chaps').onclick = e => { const b = e.target.closest('[data-ch]'); if (!b || b.disabled) return; hide('gk-chap'); launch(+b.dataset.ch, {}); };
    $('gk-chapx').onclick = closeChapters; S.escFn = closeChapters;
  }
  function closeChapters() { S.escFn = null; hide('gk-chap'); }
  /* launch: intro cutscene -> BattleScene. opts.fromCampaign = Crown Basin se (jeet/haar ke baad Overworld wapas). */
  function launch(n, opts) {
    if (!available(n) && !(opts && opts.fromCampaign)) return false; const ch = CH()[n - 1]; S.cur = n; S.fromCamp = !!(opts && opts.fromCampaign);
    const q = $('gk-qual') ? $('gk-qual').value : 'auto', cfg = battleCfg(n, q); cfg.fromCampaign = S.fromCamp;
    cutscene(n, ch.intro, ch.title, () => { if (window.GKUI) GKUI.startChapterBattle(cfg); }, 'To battle!');
    return true;
  }
  /* BattleScene result (GKUI.showResult se). Return {title, text, newCivs} -- UI buttons GKUI banata hai. */
  function onResult(cfg, win) {
    const n = cfg.chapter, ch = CH()[n - 1]; if (!ch) return null;
    if (!win) return { title: 'DEFEAT', text: 'Chapter ' + n + ': ' + ch.title + ' -- the line broke. Regroup and try again.', newCivs: [] };
    const nu = complete(n); return { title: 'VICTORY', text: 'Chapter ' + n + ': ' + ch.title + ' complete!' + (nu.length ? ' Unlocked: ' + nu.map(civName).join(', ') + '.' : '') + (n === CH().length ? ' You are the Emperor of Empires!' : ''), newCivs: nu };
  }
  function outro(n, onDone) { const ch = CH()[n - 1]; cutscene(n, ch.outro, ch.title, onDone, n < CH().length ? 'Onward' : 'The End'); }
  /* Esc (ui.js document listener): khula overlay band/skip. true = handled */
  function escape() { if (S.escFn) { S.escFn(); return true; } return false; }
  function isOpen() { const a = $('gk-cut'), b = $('gk-chap'); return !!((a && !a.classList.contains('gk-hide')) || (b && !b.classList.contains('gk-hide'))); }
  /* campaign.json story index k -> chapter number (k+1) agar chapters mein world === k */
  function chapterForWorld(k) { const L = CH(); for (let i = 0; i < L.length; i++) if (L[i].world === k) return L[i].id; return 0; }
  return { get state() { return S; }, UNLOCK_GATES_BATTLE, battleOpen, isDone, available, unlocked, complete, exportState, mergeState, unlockAll, battleCfg, openChapters, closeChapters, launch, onResult, outro, cutscene, escape, isOpen, chapterForWorld, civName, ALL };
})();
window.GKStory = GKStory;   // FIX Phase 7: top-level const window par nahi hota -- 'window.GKStory' checks (Esc router, save.js) ke liye zaroori
// end of story.js -- progress key 'gk-story-v1' (+ campaign save st.chap). Chapter data = src/data/chapters.js. CSS = .gk-story / .gk-chap / .gk-cut* in ui.css.
// Update Phase 8: UNLOCK_GATES_BATTLE (default false = Battle/Campaign mein sab civs khule), battleOpen().
