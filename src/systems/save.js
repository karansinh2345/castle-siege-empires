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
  const VER = 2, PFX = 'gk-camp-', SLOTS = ['auto', '1', '2', '3'], MAXBYTES = 60 * 1024;
  // sim ke typed arrays jo save hote hain (naam -> decimals; 0 = int)
  const FIELDS = ['sOwner', 'sPop', 'sHearth', 'sHCap', 'sProsp:f', 'sLoy:f', 'sMil', 'sGar', 'sRaid', 'sLastRaided', 'stock:f', 'lastPrice:f', 'pool', 'oType', 'oA', 'oB', 'oDM:f', 'oExp',
    'pAlive', 'pType', 'pFac', 'pHome', 'pCur', 'pNext', 'pEdge', 'pPos:f', 'pDir', 'pDest', 'pX:f', 'pY:f', 'pPX:f', 'pPY:f', 'pT:f', 'pTier', 'pMount', 'pMorale:f', 'pGold:f', 'pState', 'pGoal', 'pTimer:f', 'pName', 'pClan', 'pLead',
    'pCargoG', 'pCargoQ:f', 'pTarget', 'pHide', 'pMode', 'pTX:f', 'pTY:f', 'qType', 'qA', 'qB', 'qC', 'qStart', 'qEnd', 'qRew', 'qFac', 'qGiver', 'qProg', 'hX:f', 'hY:f', 'hAlive', 'hCool', 'hSeen', 'hN',
    'rel', 'war', 'warSince', 'plRel', 'favor', 'plTroops', 'plXp:f', 'free',
    'pRng', 'pHeld', 'pHeldT'];                                                     // Phase 7 (v2): ranged %, captive lords (captor, din)       // free = party free-list (order exact => naye party same slot lete hain => determinism)
  const SCALARS = ['stepN', 't', 'day', 'nH', 'plRenown', 'plLevel', 'plFac', 'plRank', 'storyFlags', 'kills', 'encImmune', 'capPending', 'nFree', 'fiefs', 'plPris', 'lordCaps'];

  /* Float32Array exact (save->load bit-identical => sim determinism): bytes -> base64 string. Int arrays plain JSON. */
  function b64enc(f32) { const u = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength); if (typeof Buffer !== 'undefined') return Buffer.from(u).toString('base64'); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
  function b64dec(str, len) { let u; if (typeof Buffer !== 'undefined') u = new Uint8Array(Buffer.from(str, 'base64')); else { const bin = atob(str); u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); } if (u.length !== len * 4) return null; return new Float32Array(u.buffer, u.byteOffset, len); }

  function make(sim, camp, st) {
    const o = { v: VER, seed: sim.seed, a: {}, n: {}, names: sim.names.slice(), siege: sim.siege ? { s: sim.siege.s, day0: sim.siege.day0, days: sim.siege.days } : null, rng: sim.rng.state(),
      inv: Array.from(camp.inv, v => Math.round(v * 10) / 10), cs: camp.stats, chap: root.GKStory ? root.GKStory.exportState() : null, banner: root.GKBanner ? root.GKBanner.data : null, /* Phase 7: chapters + clan banner (~200 B) */ st: st ? { x: +st.x.toFixed(2), y: +st.y.toFixed(2), ts: st.ts, region: st.region, day0: st.day0 } : null };
    for (const f of FIELDS) { const [k, d] = f.split(':'), arr = sim[k]; o.a[k] = d ? b64enc(arr) : Array.from(arr); }
    for (const k of SCALARS) o.n[k] = typeof sim[k] === 'number' && sim[k] === sim[k] ? sim[k] : 0;   // FIX Phase 8: day 0 par sim.fiefs undefined tha => JSON se key gayab => read() 'corrupt' => Continue = naya campaign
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
  /* v1 -> v2 (Phase 7): pRng = type/civ se (WorldSim.rngPct), koi lord pakda nahi, prisoners 0. storyFlags: purane 4 milestones (0 bell, 1 sixth party, 2 vale, 3 crossing)
   * naye 8 mein (0 last stand + 1 stolen bell, 1, 6 bell's song, 7 crossing) -- warna purane save mein story modal dobara aata. Naya VER = naya case yahan. */
  function migrate(o) {
    if (!o || typeof o.v !== 'number' || !o.a || !o.n) return null;
    if (o.v === 1) { const MP = o.a.pAlive ? o.a.pAlive.length : 80, R = root.WorldSim && root.WorldSim.rngPct, ty = o.a.pType || [], fa = o.a.pFac || [];
      o.a.pRng = []; o.a.pHeld = []; o.a.pHeldT = []; for (let i = 0; i < MP; i++) { o.a.pRng.push(R && o.a.pAlive[i] ? R(ty[i], fa[i]) : 0); o.a.pHeld.push(-1); o.a.pHeldT.push(0); }
      const f = o.n.storyFlags | 0; o.n.storyFlags = (f & 1 ? 3 : 0) | (f & 2 ? 2 : 0) | (f & 4 ? 64 : 0) | (f & 8 ? 128 : 0); o.n.plPris = 0; o.n.lordCaps = 0; o.v = 2; }
    if (o.v === 2) for (const k of ['fiefs', 'plPris', 'lordCaps']) if (typeof o.n[k] !== 'number') o.n[k] = 0;   // purane (bug wale) v2 saves bachao: gayab counter = 0
    return o.v === VER ? o : null;
  }
  function apply(o, sim, camp, st) {
    const D = decode(o, sim); if (!D) throw new Error('bad save'); const NG = 6;
    for (const f of FIELDS) { const k = f.split(':')[0]; sim[k].set(D[k]); }
    for (const k of SCALARS) sim[k] = o.n[k]; sim.names = o.names.slice(); sim.siege = o.siege; sim.pend = null; sim.acc = 0; sim.rng.setState(o.rng); camp.inv.set(o.inv); camp.stats = o.cs || { traded: 0, profit: 0 };
    for (let s = 0; s < sim.S; s++) sim._recalc(s);                                                                        // demand/production derived (price/lastPrice saved exact)
    sim.nType.fill(0); for (let i = 1; i < C().MAXP; i++) if (sim.pAlive[i]) sim.nType[sim.pType[i]]++;                  // free-list + nFree saved (exact)
    let w = 0; const NF = C().NF; for (let a = 0; a < 8; a++) for (let b = a + 1; b < 8; b++) w += sim.war[a * NF + b]; sim.nWars = w; sim.syncPlayer(); sim.plRank = sim.plFac < 8 ? sim.rankOf(sim.plFac) : 0;
    sim.hN.fill(0); for (let i = 1; i < C().MAXP; i++) if (sim.pAlive[i] && sim.pType[i] === 4 && sim.pHide[i] >= 0) sim.hN[sim.pHide[i]]++;
    if (o.chap && root.GKStory) root.GKStory.mergeState(o.chap); if (o.banner && root.GKBanner) root.GKBanner.set(o.banner);   // Phase 7: chapter progress merge (unlock kabhi wapas nahi), banner restore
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
  root.CampaignSave = { VER, SLOTS, make, apply, decode, write, read, remove, list };
  if (typeof module !== 'undefined') module.exports = { CampaignSave: root.CampaignSave };
})(typeof window !== 'undefined' ? window : globalThis);
// end of save.js -- naya mutable field: FIELDS/SCALARS mein jodo + VER bump + migrate(). Size check write() mein (60 KB).
// Update Phase 7: VER 2 (pRng/pHeld/pHeldT, plPris/lordCaps, chap/banner) + migrate v1 (story flags remap 4 -> 8 milestones).
// Update Phase 8: make() har scalar ko number (undefined => 0) -- 'new campaign day 0 save = corrupt' bug fix; migrate missing counters.
