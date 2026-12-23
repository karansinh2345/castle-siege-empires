/* atlas.js -- GKAtlas: Phaser atlas helper (assets/atlases/*.png+json, src/core/atlas-manifest.js ke saath).
 * KYA KARTA HAI: scene.load.atlas ek line mein, frame ka size/anchor padhna, anchor (foot/base) ke hisaab se image banana, directional (8-dir) frame resolve karna.
 * KAISE KAAM KARTA HAI: window.ATLAS_MANIFEST[sheet].frames[name] = {w,h,ax,ay} (tools/build-atlases.py banata hai). Image origin = (ax/w, ay/h) => position = paon/neev.
 * DIRECTIONS (Phase 2): resolveDir(unit, anim, dir8, i) -> {sheet, frame, flip} ya null (null = purane voxel sprite par fallback). Strips ka naam: '<unit>/<anim>/<DIR>/<i>' (tools/register-strips.py banata hai). */
(function (root) {
  'use strict';
  const DIRS = ['S', 'SE', 'E', 'NE', 'N', 'NW', 'W', 'SW'];                               // dir index = sim.dir (0=S,1=SE,2=E ...)
  const MIRROR = { SE: 'SW', SW: 'SE', E: 'W', W: 'E', NE: 'NW', NW: 'NE', S: 'S', N: 'N' };   // missing angle ke liye mirror (scaleX flip)
  const G = {
    man() { return root.ATLAS_MANIFEST || {}; },
    has(sheet) { return !!G.man()[sheet]; },
    load(scene, sheets) { const m = G.man(); sheets.forEach(s => { if (m[s] && !scene.textures.exists(s)) scene.load.atlas(s, m[s].image, m[s].json); }); },
    unload(scene, sheets) { sheets.forEach(s => { if (scene.textures.exists(s)) scene.textures.remove(s); }); },
    frame(sheet, name) { const m = G.man()[sheet]; return m && m.frames[name] || null; },
    /* image banao: (x,y) = frame ka anchor point; dy = anchor ko upar uthao (building footprint centre ke liye) */
    image(scene, sheet, name, x, y, dy) { const f = G.frame(sheet, name); return scene.add.image(x, y, sheet, name).setOrigin(f.ax / f.w, (f.ay - (dy || 0)) / f.h); },
    /* 8-dir resolve: exact angle -> mirrored angle -> null. Frame count 'n' manifest ke 'strips' se. */
    resolveDir(unit, anim, dir, i) {
      const m = G.man().strips; if (!m || !m[unit] || !m[unit][anim]) return null; const S = m[unit][anim], d = DIRS[dir & 7];
      let key = S[d], flip = false; if (!key && S[MIRROR[d]]) { key = S[MIRROR[d]]; flip = true; }
      if (!key) return null; const n = key.n; return { sheet: key.sheet, frame: key.prefix + (i % n), flip };
    },
    /* HUD ke liye CSS-sprite icon (HTML string): atlas frame rect (manifest x,y,w,h) ko scale s par dikhata hai */
    icon(sheet, name, s) { const A = G.man()[sheet], f = A && A.frames[name]; if (!f || f.x === undefined) return ''; return '<i class="gk-ic" style="width:' + ((f.w * s) | 0) + 'px;height:' + ((f.h * s) | 0) + 'px;background-image:url(' + A.image + ');background-size:' + ((A.size[0] * s) | 0) + 'px ' + ((A.size[1] * s) | 0) + 'px;background-position:-' + ((f.x * s) | 0) + 'px -' + ((f.y * s) | 0) + 'px"></i>'; },
    DIRS: DIRS
  };
  root.GKAtlas = G;
})(typeof window !== 'undefined' ? window : globalThis);
// end of atlas.js
