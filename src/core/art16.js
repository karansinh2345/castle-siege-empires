/* art16.js -- GKArt16: 16-bit soldier art rollout ("Test D" default): Spanish Crown + The Hollow King = atlas frames, baaki factions legacy voxel.
 * DEFAULT (flag ke bina): mode 'civ', civs spanish + hollow. Hollow King = Battle mode ki team 3 (sirf visual/label; stats us team ki civ ke hi rehte hain).
 * ESCAPE HATCHES (baseline/rollback hamesha): URL hash `art16=0`  ya  localStorage 'gk-art16' = '0'  => pure voxel (kuch bhi swap nahi).
 * EXPERIMENTS: `art16=1,mode=direct|hybrid|hero|civ[,civs=spanish,hollow]`  |  stats console mein: hash mein `a16stat`.
 *   direct = sab regular units 16-bit (peeth waale angles par bhi front art = moonwalk) | hybrid = sirf matching angles 16-bit | hero = sirf non-Spanish commanders (elite frames) | civ = Test D.
 * KAISE: pick() har visible unit ke liye {sheet,frame,flip,scale,tint,dy} ya null (null = voxel). Art sirf front-facing hai: S/SE/E native, W/SW scaleX flip; NE/N/NW par voxel fallback (moonwalk 0).
 * STRIPS (multi-angle art): tools/register-strips.py se registered `<civ>_<inf|rng|cav>` strips (S,SE,E,NE,N; W-side mirror) pehle try hote hain (GKAtlas.resolveDir);
 *   angle/anim na mile to voxel. Strips na hon to english/roman poori tarah voxel rehte hain (koi missing-key nahi).
 * CALIBRATION: FEET_DY = voxel ke feet anchor se 4 px neeche (voxel feet y45 vs anchor y41) -> 16-bit unit ke paon voxel jaisi zameen-rekha par; scales = target height / walk0 frame height. */
(function (root) {
  'use strict';
  const H = (typeof location !== 'undefined' && location.hash) || '';
  let ls = null; try { ls = root.localStorage && root.localStorage.getItem('gk-art16'); } catch (e) { /* private mode */ }
  const off = /art16=0/.test(H) || ls === '0', exp = /art16=1/.test(H);
  const mode = exp ? (/mode=(\w+)/.exec(H) || [0, 'civ'])[1] : 'civ';
  const civsSel = (exp && /civs=([\w,]+)/.exec(H) ? /civs=([\w,]+)/.exec(H)[1] : 'spanish,english,roman,hollow').split(',');   // default roster; english/roman tab asar karte hain jab unki strips registered hon (warna voxel)
  const on = !off, stat = /a16stat/.test(H);
  // COHESION knobs (sirf voxel<->16bit mixed civs par): a16hold=0 -> hysteresis band; a16tint=0 / a16tint=RRGGBB -> voxel-fallback muted tint; fallback=16bit-static -> peeth-dirs par bhi 16-bit (static walk0, dark) -- opt-in, default voxel
  const HOLD = /a16hold=0/.test(H) ? 0 : 0.35, STATIC_FB = /fallback=16bit-static/.test(H), FB_DARK = 0xa8a8b8;
  const tm = /a16tint=([0-9a-fA-F]{6}|0)/.exec(H), FB_TINT = tm ? parseInt(tm[1], 16) : 0xd8c8bc;                // muted warm-grey multiply: voxel ka saturation 16-bit palette ke paas
  const SHEETS = ['anim_infantry_4x6', 'anim_cavalry_heavy_4x6', 'units_roster'];
  const FEET_DY = 4, CMD_DY = 5, HOLLOW_T = 3, HOLLOW_TINT = 0x8a78b0;                      // voxel feet offsets: unit 4 px, commander 5 px (feet y45/59 vs anchor y41/54)
  // family -> [sheet, base name, scale]. Targets (px): inf 40 (voxel 38), rng 33 (32), knight 40 (voxel cav 39; pehle 50 = +28% oversize), harcher 38, chariot 38, elephant 60, hollow 42.
  const FAM = { inf: ['anim_infantry_4x6', 'swordsman', 40 / 64], rng: ['anim_infantry_4x6', 'longbowman', 33 / 63], knight: ['anim_cavalry_heavy_4x6', 'knight', 40 / 79], harcher: ['anim_cavalry_heavy_4x6', 'horse_archer', 38 / 66],
    elephant: ['anim_cavalry_heavy_4x6', 'elephant', 60 / 75], chariot: ['anim_cavalry_heavy_4x6', 'chariot', 38 / 63], hollow: ['anim_infantry_4x6', 'hollow_king', 42 / 71] };
  const CAV = { indian: 'elephant', egyptian: 'chariot', arab: 'harcher', japanese: 'harcher', persian: 'knight', roman: 'knight', english: 'knight', spanish: 'knight', vikings: 'knight', xin: 'harcher' };
  const ELITE = { roman: 'inf_roman_legionary', japanese: 'inf_samurai', arab: 'inf_arab_swordsman', english: 'inf_pikeman' };   // commander elites (units_roster static frames)
  const TINT = { spanish: 0xffffff, roman: 0xffb0a0, japanese: 0xffa0b8, english: 0xa8c0ff, persian: 0xd0a8ff, egyptian: 0xa8ffd0, arab: 0xa0ffe8, indian: 0xffd890, vikings: 0xffc8a0, xin: 0xffa090 };   // civ multiply (sirf direct/hybrid/hero)
  const BACK = { 3: 1, 4: 1, 5: 1 }, HYB = { 0: 0, 1: 0, 2: 0, 6: 1, 7: 1 };              // NE/N/NW = peeth; hybrid: dir -> flip
  const STRIP_ROLE = ['inf', 'rng', 'cav'], STRIP_SCALE = 1;                              // strip frames register-strips ke --scale se pehle hi game-size ke hote hain
  const st = { civ: {}, drawn16: 0, legacy: 0, dir16: [0, 0, 0, 0, 0, 0, 0, 0], dirLeg: [0, 0, 0, 0, 0, 0, 0, 0], move16: 0, moonwalk: 0, switches: 0, stat16: 0, frames: {}, tick: 0 };
  const isHollow = (t) => on && mode === 'civ' && civsSel.indexOf('hollow') >= 0 && t === HOLLOW_T;
  function stripPick(sc, sim, i, civ, r, d, stt, dt) {
    const C = BattleSim.C, un = G.stripUnit(civ, r), S = root.ATLAS_MANIFEST.strips[un], hp = sim.hp[i];
    if (hp < sc.lastHp[i] - 0.5) sc.hitT[i] = 0.18; sc.lastHp[i] = hp; if (sc.hitT[i] > 0) sc.hitT[i] -= dt;
    let anim, idx;
    if (sc.hitT[i] > 0 && S.hit) { anim = 'hit'; idx = 0; }
    else if (stt === C.ST_ATK && sim.atkAnim[i] > 0 && S.attack) { anim = 'attack'; idx = Math.min(2, ((.3 - sim.atkAnim[i]) / .1) | 0); }
    else if (stt === C.ST_MOVE && S.walk) { anim = 'walk'; idx = (sim.animT[i] * 4) | 0; }
    else { anim = S.idle ? 'idle' : 'walk'; idx = 0; }
    let q = GKAtlas.resolveDir(un, anim, d, idx), stc = false;
    if (!q && STATIC_FB && (d === 3 || d === 4 || d === 5)) { q = GKAtlas.resolveDir(un, S.walk ? 'walk' : anim, d === 5 ? 6 : 2, 0); stc = !!q; }   // opt-in: peeth-dir par nearest side frame static
    if (!q) return null;
    return { sheet: q.sheet, frame: q.frame, flip: q.flip, scale: STRIP_SCALE, dy: FEET_DY, tint: sim.broken[i] ? 0x8fa0d8 : (stc ? FB_DARK : 0xffffff), sk: civ, back: false, mv: stt === C.ST_MOVE && !stc, stc };
  }
  const G = {
    on, mode, stat, sheets: SHEETS, stats: st, FEET_DY, CMD_DY, HOLLOW_T,
    isHollow,
    /* manifest mein jin civs ke strips registered hain unke sheet naam (preload ke liye): ['strips_english_inf', ...] */
    stripSheets(civs) { const m = (root.ATLAS_MANIFEST || {}), out = []; civs.forEach(c => STRIP_ROLE.forEach(r => { const k = 'strips_' + c + '_' + r; if (m[k] && civsSel.indexOf(c) >= 0) out.push(k); })); return out; },
    stripUnit(civ, r) { const m = root.ATLAS_MANIFEST, u = civ + '_' + STRIP_ROLE[r]; return m && m.strips && m.strips[u] ? u : null; },
    teamName(t) { return isHollow(t) ? 'The Hollow King' : null; },                          // HUD/toast label override (stats us team ki civ ke hi)
    /* voxel-fallback tint: Hollow = dark-purple; mixed civs (Spanish / strips-wale) = muted warm-grey (voxel ka pop kam); pure-voxel civs = 0 (unchanged) */
    fallbackTint(t, civ, r) { if (isHollow(t)) return HOLLOW_TINT; if (!FB_TINT || mode !== 'civ' || civsSel.indexOf(civ) < 0) return 0; return (civ === 'spanish' || G.stripUnit(civ, r)) ? FB_TINT : 0; },
    /* hysteresis: voxel -> 16bit sirf tab jab 16bit HOLD (0.35 s) lagataar chahiye ho; 16bit -> voxel turant (moonwalk 0). Stats yahin gine jaate hain (jo asal mein dikha). */
    pick(sc, sim, i, t, r, civ, dt) {
      const q = G._pick(sc, sim, i, t, r, civ, dt), C = BattleSim.C, d = sim.dir[i];
      if (!q) { sc.a16cur[i] = 0; sc.a16hold[i] = 0; return null; }
      if (!sc.a16cur[i]) { if (HOLD > 0 && (sc.a16hold[i] += dt) < HOLD) return null; sc.a16cur[i] = 1; if (stat) st.switches++; }
      if (stat) { st.drawn16++; st.dir16[d]++; if (q.sk) (st.civ[q.sk] = st.civ[q.sk] || { a16: 0, leg: 0 }).a16++; if (q.mv) st.move16++; if (q.back) st.moonwalk++; if (q.stc) st.stat16++; st.frames[q.sheet + '/' + q.frame] = 1; }
      return q;
    },                              // Hollow team ke voxel-fallback frames ko bhi dark-purple (faction ek jaisi dikhe)
    _pick(sc, sim, i, t, r, civ, dt) {
      const C = BattleSim.C; if (!on || r === C.ROLE_SIEGE) return null; const d = sim.dir[i], stt = sim.state[i];
      let fam = null, elite = null, hybrid = true;
      if (mode === 'hero') { if (r !== C.ROLE_CMD || !ELITE[civ]) return null; elite = ELITE[civ]; }
      else if (mode === 'civ') {
        const spa = civsSel.indexOf('spanish') >= 0 && civ === 'spanish';
        if (isHollow(t)) { if (r === C.ROLE_CMD) elite = 'elite_hollow_king'; else fam = 'hollow'; }
        else if (r !== C.ROLE_CMD && civsSel.indexOf(civ) >= 0 && G.stripUnit(civ, r)) { return stripPick(sc, sim, i, civ, r, d, stt, dt); }                              // strips: exact angle ya mirror, warna voxel
        else if (spa && r !== C.ROLE_CMD) fam = r === C.ROLE_INF ? 'inf' : (r === C.ROLE_RNG ? 'rng' : 'knight');
        else return null;
      } else { if (r === C.ROLE_CMD) return null; hybrid = mode === 'hybrid'; fam = r === C.ROLE_INF ? 'inf' : (r === C.ROLE_RNG ? 'rng' : CAV[civ] || 'knight'); }
      let flip;
      let stc = false;
      if (hybrid) { if (d in HYB) flip = HYB[d] === 1; else if (STATIC_FB && fam && fam !== 'hollow') { flip = d >= 5; stc = true; } else return null; } else flip = d >= 5;   // static fallback (opt-in): N/NE/NW par walk0 frame, flip west-side
      if (elite) { const F = GKAtlas.frame('units_roster', elite); return { sheet: 'units_roster', frame: elite, flip: d >= 5, scale: 50 / F.h, dy: CMD_DY, tint: isHollow(t) ? 0xffffff : (TINT[civ] || 0xffffff), sk: '', back: false, mv: false, stc: false }; }
      const F = FAM[fam], hp = sim.hp[i];
      if (hp < sc.lastHp[i] - 0.5) sc.hitT[i] = 0.18; sc.lastHp[i] = hp; if (sc.hitT[i] > 0) sc.hitT[i] -= dt;
      const an = stc ? 'walk0' : sc.hitT[i] > 0 ? 'hit' : (stt === C.ST_ATK && sim.atkAnim[i] > 0 ? (sim.atkAnim[i] > .15 ? 'attack0' : 'attack1') : (stt === C.ST_MOVE && (((sim.animT[i] * 4) | 0) & 1) ? 'walk1' : 'walk0'));
      const fr = F[1] + '_' + an;
      return { sheet: F[0], frame: fr, flip, scale: F[2], dy: FEET_DY, tint: sim.broken[i] ? 0x8fa0d8 : (stc ? FB_DARK : (fam === 'hollow' ? 0xffffff : (TINT[civ] || 0xffffff))), sk: fam === 'hollow' ? 'hollow' : civ, back: !!BACK[d] && stt === C.ST_MOVE && !stc, mv: stt === C.ST_MOVE && !stc, stc };
    },
    noteLegacy(d, civ) { if (stat) { st.legacy++; st.dirLeg[d]++; if (civ) (st.civ[civ] = st.civ[civ] || { a16: 0, leg: 0 }).leg++; } },
    log(sc) { if (!stat) return; st.tick++; if (st.tick % 6 === 1) { const sim = sc.sim, dv = new Set(); let leg = 0; for (let i = 0; i < sim.hi; i++) if (sc.vis[i] && !sc.a16on[i]) { dv.add(sc.slotKey[i] + ':' + sc.lastFrame[i]); leg++; }
      console.log('A16STAT ' + JSON.stringify({ mode: on ? mode : 'off', perCiv: st.civ, textures: sc.textures.getTextureKeys().length, voxelVisible: leg, voxelDistinctFrames: dv.size, drawn16: st.drawn16, legacy: st.legacy, dir16: st.dir16, dirLeg: st.dirLeg, move16: st.move16, moonwalk: st.moonwalk, switches: st.switches, static16: st.stat16, hold: HOLD, fb: STATIC_FB ? '16bit-static' : 'voxel', visible: sc.visCount })); } }
  };
  root.GKArt16 = G;
})(typeof window !== 'undefined' ? window : globalThis);
// end of art16.js
