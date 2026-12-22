/* banner.js -- GKBanner: CLAN BANNER + shield coat of arms (customizer + runtime recolor).
 * KYA KARTA HAI: player apna jhanda chunta hai -- primary + secondary rang + pixel emblem (Golden Cross, Lion, Sun, Crescent, Lotus, Dragon, Wolf).
 *   Battle mein player ki units ki dhaal/kapde, Pelayo (commander) ki cape, aur qile ke upar jhanda isi rang/emblem mein dikhte hain. Overworld party icon bhi.
 * KAISE KAAM KARTA HAI:
 *   - Data {p:'#rrggbb', s:'#rrggbb', e:0..6, on:true} localStorage 'gk-banner-v1' mein (campaign save bhi copy rakhta hai: CampaignSave st.banner).
 *   - recolorSheet(scene, key, style, fw, fh): civ sheet ko EK BAAR canvas par copy karke cloth -> primary, trim -> secondary (shade-preserving:
 *     pixel = clothColour * f ho to primary * f), emb -> emblem rang. Phir purana texture hata ke canvas texture + spritesheet frames (same key).
 *     => VRAM double nahi hota (purana remove), sirf battle start par ~10-20 ms (1M pixel loop), per-frame cost 0.
 *   - flagTexture(scene, key): 24x32 canvas jhanda (pole + kapda + emblem) -- keep/tower par Image.
 *   - openEditor(onDone): DOM modal (2 colour pickers + 7 emblem buttons + preview canvas). Buttons >= 44 px (mobile).
 * Naya emblem = EMBLEMS mein 9x9 pattern ('#' = emblem pixel) + NAMES. */
const GKBanner = (function () {
  const KEY = 'gk-banner-v1';
  const NAMES = ['Golden Cross', 'Lion', 'Sun', 'Crescent', 'Lotus', 'Dragon', 'Wolf'];
  const EMBLEMS = [
    ['....#....', '....#....', '..#####..', '....#....', '....#....', '....#....', '....#....', '....#....', '.........'],
    ['..##.....', '.####.#..', '.#####...', '..####...', '..#####..', '..##.##..', '.##...##.', '.#.....#.', '.........'],
    ['#...#...#', '.#..#..#.', '..#####..', '.#######.', '#########', '.#######.', '..#####..', '.#..#..#.', '#...#...#'],
    ['...###...', '..##.....', '.##......', '.##......', '.##......', '.##......', '..##.....', '...###...', '.........'],
    ['....#....', '...###...', '.#.###.#.', '.##.#.##.', '..#####..', '#.#####.#', '.#######.', '...###...', '.........'],
    ['.##...##.', '#..#.#..#', '...###...', '..#####..', '.##.#.##.', '##..#..##', '#...#...#', '...##....', '..#......'],
    ['#.......#', '##.....##', '###...###', '.#######.', '.##.#.##.', '.#######.', '..#####..', '...###...', '....#....'],
  ];
  const def = { p: '#a6192e', s: '#f1c40f', e: 0, on: true };      // default = Pelayo ka laal + sona + Golden Cross
  let data = Object.assign({}, def);
  try { const o = JSON.parse(localStorage.getItem(KEY) || 'null'); if (o && /^#[0-9a-f]{6}$/i.test(o.p) && /^#[0-9a-f]{6}$/i.test(o.s) && o.e >= 0 && o.e < 7) data = { p: o.p, s: o.s, e: o.e | 0, on: o.on !== false }; } catch (e) { /* defaults */ }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* ignore */ } }
  const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const toInt = h => parseInt(h.slice(1), 16);

  /* sheet recolor: cloth -> primary, trim -> secondary (shade f preserve), emb -> secondary ka halka roop. In-place on canvas. */
  function recolorPixels(px, style) {
    const C = hex(style.cloth), T = hex(style.trim), P = hex(data.p), S = hex(data.s), cs = C[0] + C[1] + C[2], ts = T[0] + T[1] + T[2];
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 8) continue; const r = px[i], g = px[i + 1], b = px[i + 2], sum = r + g + b;
      let f = sum / cs;
      if (f > 0.2 && f < 1.7 && Math.abs(r - C[0] * f) + Math.abs(g - C[1] * f) + Math.abs(b - C[2] * f) < 26) { px[i] = Math.min(255, P[0] * f); px[i + 1] = Math.min(255, P[1] * f); px[i + 2] = Math.min(255, P[2] * f); continue; }
      f = sum / ts;
      if (f > 0.2 && f < 1.7 && Math.abs(r - T[0] * f) + Math.abs(g - T[1] * f) + Math.abs(b - T[2] * f) < 26) { px[i] = Math.min(255, S[0] * f); px[i + 1] = Math.min(255, S[1] * f); px[i + 2] = Math.min(255, S[2] * f); }
    }
  }
  function recolorSheet(scene, key, style, fw, fh) {
    if (!data.on || !style || !scene.textures.exists(key)) return false;
    const src = scene.textures.get(key).getSourceImage(), w = src.width, h = src.height;
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d', { willReadFrequently: true });   // CPU readback (getImageData) -- GPU stall warning fix g.drawImage(src, 0, 0);
    const im = g.getImageData(0, 0, w, h); recolorPixels(im.data, style); g.putImageData(im, 0, 0);
    scene.textures.remove(key); const tex = scene.textures.addCanvas(key, cv);
    Phaser.Textures.Parsers.SpriteSheet(tex, 0, 0, 0, w, h, { frameWidth: fw, frameHeight: fh });   // frames 0..n (same index order as load.spritesheet)
    return true;
  }
  function drawEmblem(g, ox, oy, sc, col) { const E = EMBLEMS[data.e]; g.fillStyle = col; for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) if (E[y][x] === '#') g.fillRect(ox + x * sc, oy + y * sc, sc, sc); }
  /* 24x32 jhanda texture (pole + 16x18 kapda + emblem). Dobara call = purana replace. */
  function flagTexture(scene, key) {
    if (scene.textures.exists(key)) scene.textures.remove(key);
    const cv = document.createElement('canvas'); cv.width = 24; cv.height = 32; const g = cv.getContext('2d');
    g.fillStyle = '#3a2a1e'; g.fillRect(2, 0, 2, 32); g.fillStyle = data.p; g.fillRect(4, 2, 18, 18); g.fillStyle = data.s; g.fillRect(4, 2, 18, 2); g.fillRect(4, 18, 18, 2);
    g.fillStyle = data.p; g.fillRect(4, 20, 6, 3); g.fillRect(16, 20, 6, 3);                   // swallow-tail
    drawEmblem(g, 8, 6, 1, data.s); scene.textures.addCanvas(key, cv); return key;
  }
  function preview(cv) {                                                                          // editor preview: bada jhanda + dhaal
    const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height); g.imageSmoothingEnabled = false;
    g.fillStyle = '#3a2a1e'; g.fillRect(8, 4, 6, 132); g.fillStyle = data.p; g.fillRect(14, 10, 90, 86); g.fillStyle = data.s; g.fillRect(14, 10, 90, 8); g.fillRect(14, 88, 90, 8);
    drawEmblem(g, 32, 26, 6, data.s);
    g.fillStyle = data.s; g.beginPath(); g.arc(160, 70, 40, 0, Math.PI * 2); g.fill(); g.fillStyle = data.p; g.beginPath(); g.arc(160, 70, 34, 0, Math.PI * 2); g.fill();   // dhaal
    drawEmblem(g, 133, 43, 6, data.s);
  }
  function openEditor(onDone) {
    let o = document.getElementById('gk-banner'); if (!o) { o = document.createElement('div'); o.id = 'gk-banner'; o.className = 'gk-overlay'; document.body.appendChild(o); }
    o.classList.remove('gk-hide');
    o.innerHTML = `<div class="gk-card-wrap"><div class="gk-title">Clan Banner</div><div class="gk-sub">Your colours fly on your shields, Pelayo's cape and your castle.</div>
      <canvas id="gk-bprev" width="210" height="140" style="image-rendering:pixelated;margin:6px auto;display:block"></canvas>
      <div class="gk-row"><label class="gk-chk">Primary <input type="color" id="gk-bp" value="${data.p}"></label><label class="gk-chk">Secondary <input type="color" id="gk-bs" value="${data.s}"></label>
      <label class="gk-chk"><input type="checkbox" id="gk-bon" ${data.on ? 'checked' : ''}> Use in battle</label></div>
      <div class="gk-row" id="gk-bem">${NAMES.map((n, i) => `<button class="gk-btn alt${i === data.e ? ' on' : ''}" data-e="${i}">${n}</button>`).join('')}</div>
      <div class="gk-row"><button class="gk-btn gold" id="gk-bok">Done</button></div></div>`;
    const cv = o.querySelector('#gk-bprev'), upd = () => { preview(cv); o.querySelectorAll('#gk-bem button').forEach(b => b.classList.toggle('on', +b.dataset.e === data.e)); };
    o.querySelector('#gk-bp').oninput = e => { data.p = e.target.value; upd(); }; o.querySelector('#gk-bs').oninput = e => { data.s = e.target.value; upd(); };
    o.querySelector('#gk-bon').onchange = e => { data.on = e.target.checked; };
    o.querySelector('#gk-bem').onclick = e => { const b = e.target.closest('[data-e]'); if (b) { data.e = +b.dataset.e; upd(); if (window.GKAudio) GKAudio.play('click', 0.6); } };
    o.querySelector('#gk-bok').onclick = () => { save(); o.classList.add('gk-hide'); if (onDone) onDone(data); };
    upd();
  }
  function isOpen() { const o = document.getElementById('gk-banner'); return !!(o && !o.classList.contains('gk-hide')); }
  function close() { const o = document.getElementById('gk-banner'); if (!o || o.classList.contains('gk-hide')) return false; save(); o.classList.add('gk-hide'); return true; }
  function set(d) { if (d && /^#[0-9a-f]{6}$/i.test(d.p) && /^#[0-9a-f]{6}$/i.test(d.s) && d.e >= 0 && d.e < 7) { data = { p: d.p, s: d.s, e: d.e | 0, on: d.on !== false }; save(); } }
  return { get data() { return data; }, set, NAMES, recolorSheet, flagTexture, openEditor, isOpen, close, tint: () => toInt(data.p) };
})();
window.GKBanner = GKBanner;   // FIX Phase 7: top-level const window par nahi hota -- 'window.GKBanner' checks (Esc router, save.js) ke liye zaroori
// end of banner.js -- emblem patterns EMBLEMS mein (9x9). Recolor tolerance 26 (recolorPixels) -- kam karo to kam pixels badlenge, zyada = galat rang bhi badlenge.
