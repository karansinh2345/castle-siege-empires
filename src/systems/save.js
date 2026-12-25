/* save.js -- CampaignSave: Campaign ka compact save/load (pure logic; storage inject hota hai => Node mein mock se test: tools/bench-world.js).
 * KYA KARTA HAI: sirf MUTABLE state JSON mein (settlements, parties, quests, hideouts, relations, favor, troops, inventory, clock, rng state, scene position). Static map/data
 *   (worldmap.json, campaign.json, hideout jagah) seed se dobara bante hain. Size ~20-30 KB (limit 60 KB: write() check karta hai). 3 slots + autosave.
 * KAISE KAAM KARTA HAI:
 *   - make(sim, camp, st) -> plain object {v, seed, ...arrays}; int arrays plain JSON, Float32 arrays exact base64 (bit-identical load). apply(obj, sim, camp, st) fresh WorldSim (same seed) par arrays .set() karta hai
 *     aur derived cheezein (demand/production, price, free-list, type counts, war count) dobara nikalta hai. RNG state bhi (mulberry32 .state()/.setState()) => load ke baad sim bilkul
 *     wahi chalta hai (save->load->run == run, bench-world check).
 *   - Versioned: v = VER; migrate() stub (purane save ko naye format mein). CORRUPT save: read() try/catch + shape check, bura ho to null + backup key 'gk-camp-bad-<slot>' (crash nahi, UI "starting new").
 *   - Keys: gk-camp-<slot> (slot = auto,1,2,3) + gk-camp-meta (chhota list: day/gold/size/time -- menu ko poora parse nahi karna padta). Autosave har game-din (OverworldScene).
 * Naya mutable field = FIELDS list mein jodo (aur VER bump + migrate case). */
(function (root) {
  'use strict';
  const VER = 1, PFX = 'gk-camp-', SLOTS = ['auto', '1', '2', '3'], MAXBYTES = 60 * 1024;
  // sim ke typed arrays jo save hote hain (naam -> decimals; 0 = int)
  const FIELDS = ['sOwner', 'sPop', 'sHearth', 'sHCap', 'sProsp:f', 'sLoy:f', 'sMil', 'sGar', 'sRaid', 'sLastRaided', 'stock:f', 'lastPrice:f', 'pool', 'oType', 'oA', 'oB', 'oDM:f', 'oExp',
    'pAlive', 'pType', 'pFac', 'pHome', 'pCur', 'pNext', 'pEdge', 'pPos:f', 'pDir', 'pDest', 'pX:f', 'pY:f', 'pPX:f', 'pPY:f', 'pT:f', 'pTier', 'pMount', 'pMorale:f', 'pGold:f', 'pState', 'pGoal', 'pTimer:f', 'pName', 'pClan', 'pLead',
    'pCargoG', 'pCargoQ:f', 'pTarget', 'pHide', 'pMode', 'pTX:f', 'pTY:f', 'qType', 'qA', 'qB', 'qC', 'qStart', 'qEnd', 'qRew', 'qFac', 'qGiver', 'qProg', 'hX:f', 'hY:f', 'hAlive', 'hCool', 'hSeen', 'hN',
    'rel', 'war', 'warSince', 'plRel', 'favor', 'plTroops', 'plXp:f', 'free'];       // free = party free-list (order exact => naye party same slot lete hain => determinism)
  const SCALARS = ['stepN', 't', 'day', 'nH', 'plRenown', 'plLevel', 'plFac', 'plRank', 'storyFlags', 'kills', 'encImmune', 'capPending', 'nFree', 'fiefs'];

  /* Float32Array exact (save->load bit-identical => sim determinism): bytes -> base64 string. Int arrays plain JSON. */
  function b64enc(f32) { const u = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength); if (typeof Buffer !== 'undefined') return Buffer.from(u).toString('base64'); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
  function b64dec(str, len) { let u; if (typeof Buffer !== 'undefined') u = new Uint8Array(Buffer.from(str, 'base64')); else { const bin = atob(str); u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); } if (u.length !== len * 4) return null; return new Float32Array(u.buffer, u.byteOffset, len); }

  function defaultReg() { return { name: 'Asturia Levy', primary: '#8b1e1e', accent: '#e8c04a', emblem: 'cross' }; }
  function cleanReg(r) {
    const d = defaultReg(); if (!r || typeof r !== 'object') return d;
    const hex = (v, fb) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) ? v : fb;
    const emb = ['cross', 'spear', 'star', 'crown', 'shield'].indexOf(r.emblem) >= 0 ? r.emblem : d.emblem;
    const nm = typeof r.name === 'string' ? r.name.replace(/[<>&]/g, '').trim().slice(0, 24) : '';
    return { name: nm || d.name, primary: hex(r.primary, d.primary), accent: hex(r.accent, d.accent), emblem: emb };
  }
  function make(sim, camp, st) {
    const o = { v: VER, seed: sim.seed, a: {}, n: {}, names: sim.names.slice(), siege: sim.siege ? { s: sim.siege.s, day0: sim.siege.day0, days: sim.siege.days } : null, rng: sim.rng.state(),
      inv: Array.from(camp.inv, v => Math.round(v * 10) / 10), cs: camp.stats, st: st ? { x: +st.x.toFixed(2), y: +st.y.toFixed(2), ts: st.ts, region: st.region, day0: st.day0 } : null,
      reg: cleanReg(camp.regiment) };                                                                    // optional backward-compat coat-of-arms metadata (~80 B)
    for (const f of FIELDS) { const [k, d] = f.split(':'), arr = sim[k]; o.a[k] = d ? b64enc(arr) : Array.from(arr); }
    for (const k of SCALARS) o.n[k] = sim[k];
    return o;
  }
  /* shape check (sim ke saath): har field ki lambai/type sahi honi chahiye. Return decoded map ya null. */
  function decode(o, sim) {
    if (!o || typeof o !== 'object' || typeof o.v !== 'number' || !o.a || !o.n || typeof o.seed !== 'number') return null; const out = {};
    for (const f of FIELDS) { const [k, d] = f.split(':'), a = o.a[k], len = sim[k].length;
      if (d) { if (typeof a !== 'string') return null; const x = b64dec(a, len); if (!x) return null; out[k] = x; }
      else { if (!Array.isArray(a) || a.length !== len) return null; for (let i = 0; i < a.length; i += 1 + (a.length >> 6)) if (typeof a[i] !== 'number' || a[i] !== a[i]) return null; out[k] = a; } }
    for (const k of SCALARS) if (typeof o.n[k] !== 'number' || o.n[k] !== o.n[k]) return null;
    return Array.isArray(o.names) && Array.isArray(o.inv) && o.inv.length === 6 && typeof o.rng === 'number' ? out : null;
  }
  /* sim ke bina halka check (read() ke liye): fields maujood + sahi type */
  function shallow(o) { if (!o || typeof o !== 'object' || typeof o.v !== 'number' || !o.a || !o.n || typeof o.seed !== 'number') return false; for (const f of FIELDS) { const [k, d] = f.split(':'), a = o.a[k]; if (d ? typeof a !== 'string' : !Array.isArray(a)) return false; } for (const k of SCALARS) if (typeof o.n[k] !== 'number') return false; return Array.isArray(o.names) && Array.isArray(o.inv); }
  function migrate(o) { if (!o || typeof o.v !== 'number') return null; /* v1 = current. Purane v ke liye yahan case: if (o.v === 0) {...; o.v = 1;} */ return o.v === VER ? o : (o.v < VER ? o : null); }
  function apply(o, sim, camp, st) {
    const D = decode(o, sim); if (!D) throw new Error('bad save'); const NG = 6;
    for (const f of FIELDS) { const k = f.split(':')[0]; sim[k].set(D[k]); }
    for (const k of SCALARS) sim[k] = o.n[k]; sim.names = o.names.slice(); sim.siege = o.siege; sim.pend = null; sim.acc = 0; sim.rng.setState(o.rng); camp.inv.set(o.inv); camp.stats = o.cs || { traded: 0, profit: 0 }; camp.regiment = cleanReg(o.reg);
    for (let s = 0; s < sim.S; s++) sim._recalc(s);                                                                        // demand/production derived (price/lastPrice saved exact)
    sim.nType.fill(0); for (let i = 1; i < C().MAXP; i++) if (sim.pAlive[i]) sim.nType[sim.pType[i]]++;                  // free-list + nFree saved (exact)
    let w = 0; const NF = C().NF; for (let a = 0; a < 8; a++) for (let b = a + 1; b < 8; b++) w += sim.war[a * NF + b]; sim.nWars = w; sim.syncPlayer(); sim.plRank = sim.plFac < 8 ? sim.rankOf(sim.plFac) : 0;
    sim.hN.fill(0); for (let i = 1; i < C().MAXP; i++) if (sim.pAlive[i] && sim.pType[i] === 4 && sim.pHide[i] >= 0) sim.hN[sim.pHide[i]]++;
    if (st && o.st) { st.x = o.st.x; st.y = o.st.y; st.ts = o.st.ts; st.region = o.st.region; st.day0 = o.st.day0; st.time = sim.time; }
  }
  function C() { return root.WorldSim.C; }

  /* ---- storage ---- */
  function store(s) { return s || (typeof localStorage !== 'undefined' ? localStorage : null); }
  function metaOf(o, sim) { return { slot: '', day: sim.day + 1, gold: Math.round(sim.pGold[0]), size: sim.size(0), tier: sim.pClan[0], t: sim.time, fiefs: sim.fiefs | 0 }; }
  function write(slot, o, sim, storage) {
    const S = store(storage); if (!S) return { ok: false, msg: 'Storage unavailable' };
    try {
      const txt = JSON.stringify(o); if (txt.length > MAXBYTES) return { ok: false, msg: 'Save too large (' + txt.length + ' B)' };
      S.setItem(PFX + slot, txt); const meta = readMeta(S); const m = metaOf(o, sim); m.slot = slot; meta[slot] = m; S.setItem(PFX + 'meta', JSON.stringify(meta)); return { ok: true, bytes: txt.length };
    } catch (e) { return { ok: false, msg: 'Save failed (storage full or blocked)' }; }
  }
  function readMeta(S) { try { const m = JSON.parse(S.getItem(PFX + 'meta') || '{}'); return m && typeof m === 'object' ? m : {}; } catch (e) { return {}; } }
  /* read: object ya null (missing/corrupt). Corrupt => backup key + null (crash nahi). */
  function read(slot, storage) {
    const S = store(storage); if (!S) return null; let txt = null; try { txt = S.getItem(PFX + slot); } catch (e) { return null; } if (!txt) return null;
    try { const o = migrate(JSON.parse(txt)); if (!o || !shallow(o)) throw new Error('bad'); return o; } catch (e) { try { S.setItem(PFX + 'bad-' + slot, txt); S.removeItem(PFX + slot); const m = readMeta(S); delete m[slot]; S.setItem(PFX + 'meta', JSON.stringify(m)); } catch (e2) { /* ignore */ } return null; }
  }
  function remove(slot, storage) { const S = store(storage); if (!S) return; try { S.removeItem(PFX + slot); const m = readMeta(S); delete m[slot]; S.setItem(PFX + 'meta', JSON.stringify(m)); } catch (e) { /* ignore */ } }
  /* menu list: [{slot, day, gold, size, t}] -- latest pehle (t bada = naya) */
  function list(storage) { const S = store(storage); if (!S) return []; const m = readMeta(S), out = []; for (const k of SLOTS) if (m[k]) out.push(m[k]); return out.sort((a, b) => b.t - a.t); }
  root.CampaignSave = { VER, SLOTS, make, apply, decode, write, read, remove, list, defaultReg, cleanReg };
  if (typeof module !== 'undefined') module.exports = { CampaignSave: root.CampaignSave };
})(typeof window !== 'undefined' ? window : globalThis);
// end of save.js -- naya mutable field: FIELDS/SCALARS mein jodo + VER bump + migrate(). Size check write() mein (60 KB).
