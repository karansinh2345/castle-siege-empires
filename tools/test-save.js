/* test-save.js -- Phase 8 SAVE audit (Node, Phaser nahi): v1 -> v2 migration (asli fixture), worst-case save size, corrupt-save fallback.
 * KYA KARTA HAI:
 *   1) tools/fixtures/save-v1.json = main branch (Phase 6, save VER 1) ke asli code se bana save (day 60, 2 story milestones). Isko current code se
 *      read -> migrate -> apply karta hai: v === 2, day/gold/troops same, storyFlags remap (purane 4 milestones -> naye 8), pRng/pHeld fill, 30 din aage chalao (NaN nahi),
 *      dobara save -> load -> hash same (determinism).
 *   2) WORST CASE size: 200 din campaign + bhari party + 6 quests + 4 pakde lords + 200 prisoners + 8 chapters done + clan banner -> JSON bytes (limit 60 KB).
 *   3) CORRUPT: truncated JSON, kachra, galat version, galat lambai, NaN, khaali object -> read() null deta hai (crash nahi), backup key 'gk-camp-bad-<slot>' banti hai.
 * KAISE KAAM KARTA HAI: mock localStorage (object), GKStory/GKBanner stubs (save.js inko root se padhta hai). Exit 1 agar kuch fail.
 * CHALANA: node tools/test-save.js   (bench-sim.js isko bhi chalata hai) */
'use strict';
const fs = require('fs'), path = require('path'), rd = f => fs.readFileSync(path.join(__dirname, '..', f));
const { WorldNav } = require('../src/systems/world-nav.js'), { WorldSim } = require('../src/systems/world-sim.js'); require('../src/systems/world-sim-ext.js'); require('../src/systems/world-sim-p7.js');
const { Campaign } = require('../src/systems/campaign.js'), { CampaignSave } = require('../src/systems/save.js');
const J = JSON.parse(rd('data/worldmap.json')), bin = new Uint8Array(rd('data/worldmap.bin')), D = JSON.parse(rd('data/campaign.json')); D.quests = JSON.parse(rd('data/quests.json'));
const nav = WorldNav.create(J, bin), C = WorldSim.C, LIMIT = 60 * 1024;                     // LIMIT = save.js MAXBYTES jaisa
const mock = () => { const m = {}; return { setItem: (k, v) => { m[k] = String(v); }, getItem: k => (k in m ? m[k] : null), removeItem: k => { delete m[k]; }, m }; };
const ALL = ['japanese', 'indian', 'arab', 'egyptian', 'persian', 'spanish', 'english', 'roman'];
let chapIn = null; globalThis.GKStory = { exportState: () => ({ d: 255, c: ALL.slice(), e: 1 }), mergeState: o => { chapIn = o; } };   // stub: 8 chapters done (worst case)
let banIn = null; globalThis.GKBanner = { data: { p: '#7a1f2b', s: '#e8c04a', e: 6, on: true }, set: d => { banIn = d; } };
let ok = true; const fail = m => { ok = false; console.log('  FAIL', m); };
const nanIn = s => { for (const k of ['pX', 'pY', 'pGold', 'pMorale', 'stock', 'sProsp']) { const a = s[k]; for (let i = 0; i < a.length; i++) if (a[i] !== a[i]) return k; } return null; };

// ---- 1) v1 fixture -> v2 ----
{ const raw = rd('tools/fixtures/save-v1.json').toString(), o1 = JSON.parse(raw), S = mock(); S.setItem('gk-camp-1', raw);
  const o = CampaignSave.read('1', S); if (!o) fail('v1 fixture read/migrate returned null');
  else {
    const sim = new WorldSim(J, nav, D, o.seed), camp = new Campaign(sim, null), st = {}; CampaignSave.apply(o, sim, camp, st);
    const f0 = o1.n.storyFlags, want = (f0 & 1 ? 3 : 0) | (f0 & 2 ? 2 : 0) | (f0 & 4 ? 64 : 0) | (f0 & 8 ? 128 : 0);
    let held = 0, rngOK = true; for (let i = 0; i < C.MAXP; i++) { if (sim.pHeld[i] !== -1) held++; if (sim.pAlive[i] && i > 0 && sim.pRng[i] !== WorldSim.rngPct(sim.pType[i], sim.pFac[i])) rngOK = false; }
    const troops1 = o1.a.plTroops.reduce((a, b) => a + b, 0), flags0 = sim.storyFlags;                // fixture ke apne numbers se compare (load ke turant baad)
    const same = sim.day === o1.n.day && sim.size(0) === troops1 && st.x === o1.st.x && sim.plRenown === o1.n.plRenown && flags0 === want;
    for (let k = 0; k < 30 * C.DAY_STEPS; k++) sim.step(); const nan = nanIn(sim);
    const o2 = CampaignSave.make(sim, camp, st), S2 = mock(), w = CampaignSave.write('2', o2, sim, S2), b = CampaignSave.read('2', S2), sim2 = new WorldSim(J, nav, D, o.seed), c2 = new Campaign(sim2, null);
    CampaignSave.apply(b, sim2, c2, {}); const h1 = sim.hash() === sim2.hash(); for (let k = 0; k < 10 * C.DAY_STEPS; k++) { sim.step(); sim2.step(); } const h2 = sim.hash() === sim2.hash();
    console.log(`v1 fixture: v${o1.v} ${raw.length} B day ${o1.n.day} storyFlags ${f0} -> migrated v${o.v}, storyFlags ${flags0} (want ${want}), held lords ${held}, pRng ${rngOK ? 'OK' : 'FAIL'}, state same (day/troops/renown/pos) ${same ? 'OK' : 'FAIL'}, +30 days NaN ${nan || 'none'}, re-save ${w.bytes} B, reload hash ${h1 && h2 ? 'OK' : 'FAIL'}`);
    if (o.v !== 2 || held || !rngOK || !same || nan || !w.ok || !h1 || !h2) fail('v1 -> v2 migration');
  } }

// ---- 2) worst-case size ----
{ const sim = new WorldSim(J, nav, D, 99), camp = new Campaign(sim, null); for (let k = 0; k < 200 * C.DAY_STEPS; k++) sim.step();
  for (let c = 0; c < 120; c++) sim.plTroops[c] = 1 + (c * 7) % 23; for (let c = 0; c < sim.plXp.length; c++) sim.plXp[c] = 123.456 + c; sim.syncPlayer();   // har civ/role/tier mein troops (array values bade)
  let q = 0; for (let k = 0; k < sim.oType.length && q < 6; k++) if (sim.oType[k] >= 0 && sim.acceptQuest(k).ok) q++;
  let caps = 0; for (let i = 1; i < C.MAXP && caps < 4; i++) if (sim.pAlive[i] && sim.pType[i] === C.P_LORD && sim.pHeld[i] < 0) { sim._hold(i, 9, 30); caps++; }
  sim.plPris = 200; sim.pGold[0] = 987654.321; for (let i = 0; i < 6; i++) camp.inv[i] = 55.5;
  const o = CampaignSave.make(sim, camp, { x: 123.45, y: 67.89, ts: 8, region: 7, day0: 9, time: sim.time }), txt = JSON.stringify(o);
  const S = mock(), w = CampaignSave.write('3', o, sim, S), back = CampaignSave.read('3', S); chapIn = banIn = null;
  const sim2 = new WorldSim(J, nav, D, 99), c2 = new Campaign(sim2, null); CampaignSave.apply(back, sim2, c2, {});
  const chapOK = chapIn && chapIn.d === 255 && chapIn.c.length === 8 && chapIn.e === 1 && banIn && banIn.e === 6;
  console.log(`worst case: day ${sim.day}, quests ${q}, held lords ${caps}, prisoners ${sim.plPris}, chapters 8/8 + banner -> ${txt.length} B (${(txt.length / 1024).toFixed(1)} KB, limit 60 KB) ${txt.length < LIMIT ? 'OK' : 'FAIL'} | write ${w.ok ? 'OK' : w.msg} | chapters+banner restore ${chapOK ? 'OK' : 'FAIL'} | hash ${sim.hash() === sim2.hash() ? 'OK' : 'FAIL'}`);
  if (txt.length >= LIMIT || !w.ok || !chapOK || sim.hash() !== sim2.hash()) fail('worst-case save'); }

// ---- 2b) day-0 save (naya campaign, ek bhi din nahi) -> read ok? (Phase 8 bug: fiefs undefined => 'corrupt' => Continue naya game) ----
{ const sim = new WorldSim(J, nav, D, 5), camp = new Campaign(sim, null); delete sim.fiefs;               // purana state simulate (fiefs set hi nahi)
  const S = mock(), w = CampaignSave.write('1', CampaignSave.make(sim, camp, { x: 1, y: 2, ts: 0, region: 0, day0: 1 }), sim, S), r = CampaignSave.read('1', S);
  const old = JSON.parse(S.m['gk-camp-1'] || '{}'); delete old.n.fiefs; S.setItem('gk-camp-2', JSON.stringify(old)); const r2 = CampaignSave.read('2', S);   // pehle se likha bug-wala save bhi bache
  console.log(`day-0 save: write ${w.ok ? 'OK' : 'FAIL'} read ${r ? 'OK' : 'FAIL (null)'} | old buggy save (no fiefs) read ${r2 ? 'OK (migrated)' : 'FAIL'}`); if (!w.ok || !r || !r2) fail('day-0 save'); }

// ---- 3) corrupt saves ----
{ const good = rd('tools/fixtures/save-v1.json').toString(), o = JSON.parse(good);
  const bad = {
    truncated: good.slice(0, good.length >> 1), garbage: 'not json{{', empty: '{}', nullv: 'null', future: JSON.stringify(Object.assign({}, o, { v: 99 })),
    shortArr: JSON.stringify(Object.assign({}, o, { a: Object.assign({}, o.a, { sOwner: [1, 2] }) })), nanScalar: JSON.stringify(Object.assign({}, o, { n: Object.assign({}, o.n, { day: 'x' }) })),
    wrongType: JSON.stringify(Object.assign({}, o, { a: Object.assign({}, o.a, { pX: [1, 2, 3] }) })), noSeed: JSON.stringify(Object.assign({}, o, { seed: undefined }))
  };
  let n = 0, okN = 0; const res = [];
  for (const k in bad) { n++; const S = mock(); S.setItem('gk-camp-1', bad[k]); let r = 'crash';
    try { const x = CampaignSave.read('1', S); if (x) { const sim = new WorldSim(J, nav, D, x.seed | 0), c = new Campaign(sim, null); try { CampaignSave.apply(x, sim, c, {}); r = 'loaded?!'; } catch (e) { r = 'apply-throw(caught)'; } }
      else r = S.getItem('gk-camp-bad-1') !== null && S.getItem('gk-camp-1') === null ? 'null+backup' : 'null'; } catch (e) { r = 'crash: ' + e.message; }
    if (r === 'null+backup' || r === 'null' || r === 'apply-throw(caught)') okN++; res.push(k + '=' + r); }
  console.log(`corrupt saves: ${okN}/${n} safe (${res.join(', ')})`); if (okN !== n) fail('corrupt fallback'); }

console.log(ok ? 'test-save: OK' : 'test-save: FAIL'); process.exit(ok ? 0 : 1);
// end of test-save.js -- naya save field: fixture purana hi rahega (migration test ke liye), worst-case block mein us field ko bhar do. LIMIT = 60 KB.
