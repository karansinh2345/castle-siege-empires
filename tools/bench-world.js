/* bench-world.js -- WorldSim (src/systems/world-sim.js) benchmark + determinism + leak check (Node, Phaser nahi).
 * KYA KARTA HAI: Crown Basin sim 365 game-din (365000 steps @10 Hz) chalata hai: ms/din + ms/step, party/war stats, invariants (NaN nahi, node valid, counts match),
 *   DETERMINISM (same seed 2 run => same hash; alag seed => alag hash), MEMORY (heap 100/200/365 din par, gc ke baad -- leak nahi) aur step-budget (avg ms/step << 100 ms).
 * Phase 7: army composition (compOf), lord capture/ransom, role-wise casualties, prisoners, save v1->v2 migrate ("phase7:" line).
 * CHALANA: node tools/bench-world.js   (exit 1 agar koi check fail). bench-sim.js is file ko bhi chalata hai (ek command se sab). */
'use strict';
const fs = require('fs'), path = require('path'), v8 = require('v8'), vm = require('vm');
v8.setFlagsFromString('--expose-gc'); const gc = vm.runInNewContext('gc');
const { WorldNav } = require('../src/systems/world-nav.js'), { WorldSim } = require('../src/systems/world-sim.js'); require('../src/systems/world-sim-ext.js'); require('../src/systems/world-sim-p7.js');
let CampaignSave = null; try { CampaignSave = require('../src/systems/save.js').CampaignSave; } catch (e) { /* Phase 6 ke baad */ }
let Campaign = null; try { Campaign = require('../src/systems/campaign.js').Campaign; } catch (e) { /* Phase 3+ ke baad */ }
const rd = f => fs.readFileSync(path.join(__dirname, '..', f));
const J = JSON.parse(rd('data/worldmap.json')), bin = new Uint8Array(rd('data/worldmap.bin')), D = JSON.parse(rd('data/campaign.json')); D.quests = JSON.parse(rd('data/quests.json'));
const nav = WorldNav.create(J, bin);

function run(seed, days, probe) {
  const t0 = process.hrtime.bigint(), sim = new WorldSim(J, nav, D, seed), buildMs = Number(process.hrtime.bigint() - t0) / 1e6;
  const C = WorldSim.C; let maxStep = 0, bad = 0, minGold = 0, ev = new Array(16).fill(0), heap = [], pc = new Float64Array(8), samples = 0, o = [0, 0, 0, 0];
  const t1 = process.hrtime.bigint();
  for (let d = 0; d < days; d++) {
    for (let k = 0; k < C.DAY_STEPS; k++) { const a = process.hrtime.bigint(); sim.step(); const m = Number(process.hrtime.bigint() - a) / 1e6; if (d >= 5 && m > maxStep) maxStep = m; }   // pehle 5 din JIT warm-up -- ignore
    while (sim.popEvent(o)) ev[o[0]]++;
    if ((d + 1) % 30 === 0) { for (let t = 0; t < 6; t++) pc[t] += sim.nType[t]; samples++; }
    if (probe && (d === 99 || d === 199 || d === days - 1)) { gc(); heap.push(process.memoryUsage().heapUsed / 1048576); }
    if (Campaign && sim._probeDay) sim._probeDay();
  }
  const ms = Number(process.hrtime.bigint() - t1) / 1e6;
  for (let s = 0; s < sim.S; s++) { const v = [sim.sPop[s], sim.sProsp[s], sim.sLoy[s], sim.sHearth[s]]; for (let g = 0; g < 6; g++) v.push(sim.stock[s * 6 + g], sim.price[s * 6 + g]); if (v.some(x => x !== x || x < 0)) bad++; }
  for (let i = 0; i < C.MAXP; i++) if (sim.pAlive[i]) { if (sim.pX[i] !== sim.pX[i] || sim.pY[i] !== sim.pY[i]) bad++; if (i > 0 && sim.pState[i] === 0 && sim.pCur[i] < 0 && sim.pMode[i] === 0) bad++; }
  let cnt = [0, 0, 0, 0, 0, 0]; for (let i = 0; i < C.MAXP; i++) if (sim.pAlive[i]) cnt[sim.pType[i]]++; for (let t = 0; t < 5; t++) if (cnt[t] !== sim.nType[t]) bad++; for (let i = 1; i < C.MAXP; i++) if (sim.pAlive[i] && sim.pGold[i] < 0) bad++;
  return { sim, ms, buildMs, maxStep, bad, ev, heap, pc, samples, hash: sim.hash(), cnt };
}
const DAYS = 365, a = run(1234, DAYS, true), b = run(1234, DAYS, false), c = run(99, 60, false);
const msDay = a.ms / DAYS, S = a.sim, C = WorldSim.C;
console.log(`world-sim build ${a.buildMs.toFixed(1)} ms | ${DAYS} days: ${a.ms.toFixed(0)} ms total, ${msDay.toFixed(2)} ms/day (${(msDay / C.DAY_STEPS * 1000).toFixed(1)} us/step), worst step ${a.maxStep.toFixed(2)} ms (budget 100 ms @10 Hz)`);
console.log(`parties @day ${DAYS}: lords ${a.cnt[0]} caravans ${a.cnt[1]} villagers ${a.cnt[2]} patrols ${a.cnt[3]} bandits ${a.cnt[4]} | avg over run: ` + ['lord', 'caravan', 'villager', 'patrol', 'bandit'].map((n, i) => n + ' ' + (a.pc[i] / a.samples).toFixed(1)).join(' '));
console.log(`hideouts ${S.nH} (alive ${Array.from(S.hAlive).reduce((x, y) => x + y, 0)}), quest offers open ${Array.from(S.oType).filter(t => t >= 0).length}, defend-events ${a.ev[9]}, hideout-clears ${a.ev[10]}`);
console.log(`events: wars ${a.ev[1]} peace ${a.ev[2]} raids ${a.ev[3]} captures ${a.ev[4]} desert ${a.ev[5]} bandit ${a.ev[6]} | wars now ${S.nWars} | hearth min/max ${Math.min(...Array.from(S.sHearth))}/${Math.max(...Array.from(S.sHearth))}`);
console.log(`invariants: ${a.bad === 0 ? 'OK' : 'FAIL (' + a.bad + ')'} | heap MB @100/200/${DAYS}: ${a.heap.map(h => h.toFixed(1)).join(' / ')} ${a.heap[2] - a.heap[0] < 6 ? '(no leak)' : '(LEAK?)'}`);
const det = a.hash === b.hash && a.hash !== c.hash; console.log(`determinism (world-sim): ${det ? 'OK' : 'FAIL'} (hash ${a.hash} == ${b.hash}, other seed ${c.hash})`);
// ---- Phase 4 sanity: quest accept + auto-resolve + hideout clear ----
let p4OK = true;
{
  const sim = new WorldSim(J, nav, D, 5), cp = Campaign ? new Campaign(sim, null) : null; for (let k = 0; k < 60 * C.DAY_STEPS; k++) sim.step();
  let off = -1; for (let s = 0; s < sim.S; s++) if (sim.oType[s] >= 0) { off = s; break; }
  const r = off >= 0 ? sim.acceptQuest(off) : { ok: false }; const nb = sim.nType[4]; let res = null;
  for (let i = 1; i < C.MAXP && !res; i++) if (sim.pAlive[i] && sim.pType[i] === 4) { sim.pTier[0] = sim.pTier[0]; res = sim.autoResolve(0, i, 0); }
  const hc = sim.nH > 0; if (hc) sim.clearHideout(0);
  p4OK = off >= 0 && r.ok && sim.activeQuests() >= 1 && sim.nH >= 3 && nb > 0 && res && typeof res.win === 'boolean' && sim.hAlive[0] === 0 && sim.hCool[0] === 14;
  console.log(`phase4: hideouts ${sim.nH}, bandit parties @60d ${nb}, quest offer ${off >= 0 ? 'found+accepted (' + sim.questText(r.q) + ', reward ' + sim.qRew[r.q] + 'g, ends day ' + sim.qEnd[r.q] + ')' : 'NONE'}, auto-resolve ${res ? (res.win ? 'win' : 'loss') + ' loss ' + res.lossA + '/' + res.lossB : 'n/a'}, hideout cleared cooldown ${sim.hCool[0]} | ${p4OK ? 'OK' : 'FAIL'}`);
}
// ---- Phase 5 sanity: siege+capture, sack/develop, rebellion rule, favor/join/declare war, defeat (no game over), story, fief income ----
let p5OK = true;
{
  const sim = new WorldSim(J, nav, D, 11); for (let k = 0; k < 30 * C.DAY_STEPS; k++) sim.step();
  let v = -1; for (let s = 0; s < sim.S; s++) if (sim.sKind[s] === 0 && sim.sOwner[s] < 8) { v = s; break; }
  sim.setPlayer(nav.sx[v], nav.sy[v]); sim.plTroops[75] = 60; sim.plTroops[85] = 20; sim.syncPlayer(); sim.pGold[0] = 500; const owner0 = sim.sOwner[v], ok1 = sim.startSiege(v); const day0 = sim.day;
  for (let k = 0; k < 3.2 * C.DAY_STEPS; k++) sim.step(); const cap = sim.sOwner[v] === 9 && sim.capPending === v; const loot = sim.sackOrDevelop(v, true);
  const fief0 = sim.pGold[0]; sim.advanceDays(2); const fiefOK = sim.pGold[0] !== fief0 || sim.fiefs > 0;
  sim.sLoy[v] = 10; sim.sMil[v] = 100; sim.sGar[v] = 5; sim.advanceDays(1); const reb = sim.sOwner[v] !== 9;
  sim.addFavor(2, 450); const joined = sim.joinFaction(2) && sim.plFac === 2 && sim.plRank === 2, war = sim.declareWar(6 === sim.plFac ? 5 : 6);
  const g0 = sim.pGold[0]; sim.plTroops.fill(0); sim.plTroops[75] = 1; sim.syncPlayer(); const df = sim.playerDefeated(); const alive = sim.size(0) >= 8 && df.node >= 0;
  sim.storyFlags = 0; let st = 0; const eo = [0, 0, 0, 0]; sim.storyCheck(false); while (sim.popEvent(eo)) if (eo[0] === C.EV_STORY) st++;
  let capEv = a.ev[4]; p5OK = ok1 && cap && loot > 0 && fiefOK && reb && joined && alive && st >= 1;
  console.log(`phase5: siege ${ok1 ? 'started' : 'FAIL'} -> capture ${cap ? 'OK' : 'FAIL'} (owner ${owner0}->${sim.sOwner[v] === 9 ? 'player' : sim.sOwner[v]}), sack loot ${loot}g, rebellion rule ${reb ? 'OK' : 'FAIL'}, favor/join ${joined ? 'OK' : 'FAIL'}, declare war ${war}, defeat -> volunteers ${alive ? 'OK (no game over)' : 'FAIL'}, story events ${st}, AI captures over 365d ${capEv} | ${p5OK ? 'OK' : 'FAIL'}`);
}
// ---- Phase 6: save/load roundtrip (determinism), size < 60 KB, corrupt-save fallback, slots/meta ----
let p6OK = true;
if (CampaignSave && Campaign) {
  const mock = (() => { const m = {}; return { setItem: (k, v) => { m[k] = String(v); }, getItem: k => (k in m ? m[k] : null), removeItem: k => { delete m[k]; }, _m: m }; })();
  const simA = new WorldSim(J, nav, D, 321), campA = new Campaign(simA, null), stA = { x: 40.5, y: 50.5, ts: 4, region: 5, day0: 1, time: 0 };
  for (let k = 0; k < 50 * C.DAY_STEPS; k++) simA.step(); campA.buy(0, 0, 5); simA.pGold[0] = 2000; simA.acceptQuest([...simA.oType].findIndex(t => t >= 0)); simA.addFavor(2, 130);
  const obj = CampaignSave.make(simA, campA, stA), w = CampaignSave.write('1', obj, simA, mock), bytes = w.bytes || 0;
  const simB = new WorldSim(J, nav, D, 321), campB = new Campaign(simB, null), stB = {}; CampaignSave.apply(CampaignSave.read('1', mock), simB, campB, stB);
  const h0 = simA.hash() === simB.hash(); for (let k = 0; k < 25 * C.DAY_STEPS; k++) { simA.step(); simB.step(); } const hSame = simA.hash() === simB.hash();
  mock.setItem('gk-camp-2', '{"v":1,"a":{"sOwner":[1,2]},"n":{}}'); const bad = CampaignSave.read('2', mock) === null && mock.getItem('gk-camp-bad-2') !== null; mock.setItem('gk-camp-3', 'not json{{'); const bad2 = CampaignSave.read('3', mock) === null;
  const lst = CampaignSave.list(mock); p6OK = w.ok && bytes < 60 * 1024 && h0 && hSame && bad && bad2 && lst.length === 1 && stB.x === 40.5 && stB.ts === 4;
  console.log(`phase6: save ${bytes} B (limit 61440) | load hash match ${h0 ? 'OK' : 'FAIL'} | continue 25 days same as original ${hSame ? 'OK' : 'FAIL'} | corrupt fallback ${bad && bad2 ? 'OK' : 'FAIL'} | slots ${lst.length} | ${p6OK ? 'OK' : 'FAIL'}`);
}
// ---- Campaign (trade/recruit/party) sanity: 40 din sim ke baad ----
let campOK = true;
if (Campaign) {
  const sim = new WorldSim(J, nav, D, 77), cp = new Campaign(sim, null); for (let k = 0; k < 40 * C.DAY_STEPS; k++) sim.step();
  let best = { m: 0 }; for (let s = 0; s < sim.S; s++) for (let g = 0; g < 6; g++) { const bs = cp.bestSell(g, s), m = bs.s >= 0 ? (bs.price - cp.buyPrice(s, g)) / cp.buyPrice(s, g) : 0; if (m > best.m && sim.stock[s * 6 + g] > 15) best = { m, s, g, d: bs.s }; }
  sim.pGold[0] = 5000; const g0 = sim.pGold[0]; let rt = 0;   // 40 din ki wages se gold khatam ho jata hai -- test ke liye refill
  if (best.m > 0) { const r1 = cp.buy(best.s, best.g, 10); const r2 = cp.sell(best.d, best.g, 10); rt = (sim.pGold[0] - g0); campOK = campOK && r1.ok && r2.ok && rt > 0; }
  const rs = (() => { for (let s = 0; s < sim.S; s++) { const l = cp.recruitList(s); if (l.length) { const n0 = sim.size(0), r = cp.recruit(s, l[0].role, l[0].tier, 2); return r.ok && sim.size(0) === n0 + r.n; } } return false; })();
  const st = cp.stacks(); sim.plXp[st[0].idx] = 1000; let up = cp.upgrade(st[0].idx, 1); campOK = campOK && rs && st.length > 0 && up.ok && cp.disband(st[0].idx, 1).ok;
  console.log(`campaign: arbitrage best margin ${(best.m * 100).toFixed(0)}% -> 10-unit round trip profit ${rt.toFixed(0)}g | recruit ${rs ? 'OK' : 'FAIL'} | upgrade ${up.ok ? 'OK' : 'FAIL (' + up.msg + ')'} | ${campOK ? 'OK' : 'FAIL'}`);
}
// ---- Phase 7: army composition (compOf sum = size), lord capture/ransom/release, prisoners, skirmishCfg comp <= 40, role-wise applyBattle, save v1 -> v2 migrate ----
let p7OK = true;
if (Campaign && CampaignSave) {
  const sim = new WorldSim(J, nav, D, 4242), cp = new Campaign(sim, null); for (let k = 0; k < 120 * C.DAY_STEPS; k++) sim.step();
  let compBad = 0, held = 0; const o4 = [0, 0, 0, 0]; for (let i = 0; i < C.MAXP; i++) if (sim.pAlive[i]) { sim.compOf(i, o4); if (o4[0] + o4[1] + o4[2] + o4[3] !== sim.size(i) || o4[0] < 0 || o4[1] < 0) compBad++; if (sim.pHeld[i] >= 0) held++; }
  let L = -1; for (let i = 1; i < C.MAXP; i++) if (sim.pAlive[i] && sim.pType[i] === C.P_LORD && sim.pHeld[i] < 0) { L = i; break; }
  sim.plTroops.fill(0); sim.plTroops[1 * 15 + 2] = 30; sim.plTroops[6 * 15 + 5 + 1] = 20; sim.plTroops[1 * 15 + 10 + 3] = 6; sim.syncPlayer();     // 30 Indian inf + 20 English archers + 6 Indian T4 cav (= elephants; dominant civ Indian)
  const cfg = cp.skirmishCfg(L), cP = cfg.comp[0], sumP = cP[0] + cP[1] + cP[2] + cP[3], sumE = cfg.comp[1].reduce((a, b) => a + b, 0);
  const n0 = sim.size(0), rng0 = sim.compOf(0)[1]; let capN = 0, tries = 0; sim.pGold[0] = 0;
  while (capN === 0 && tries < 30) { tries++; for (let i = 1; i < C.MAXP; i++) if (sim.pAlive[i] && sim.pType[i] === C.P_LORD && sim.pHeld[i] < 0) { L = i; break; } if (sim.tryCapture(L, 9)) capN++; }
  const rel0 = sim.plRel[sim.pFac[L]], ran = sim.ransomLord(L), relOK = sim.plRel[sim.pFac[L]] === Math.min(100, rel0 + 5) && sim.pHeld[L] === -1 && ran > 0;
  const r = cp.applyBattle({ i: L, win: false, lost0: 10, kills0: 0, armyP: cfg.skirmish.armyP, armyE: cfg.skirmish.armyE, lostR: [0, cP[1], 0, 0], compP: cfg.skirmish.compP, realP: cfg.skirmish.realP });
  const roleOK = sim.compOf(0)[1] === 0 && sim.size(0) === n0 - rng0 && r.lossA === rng0;                                                 // sirf archers mare
  sim.plPris = 0; sim.addPrisoners(40); const pris = sim.plPris === 10;
  const sv = CampaignSave.make(sim, cp, null); sv.v = 1; delete sv.a.pRng; delete sv.a.pHeld; delete sv.a.pHeldT; delete sv.n.plPris; delete sv.n.lordCaps; sv.n.storyFlags = 5;
  const mock = (() => { const m = {}; return { setItem: (k, v) => { m[k] = String(v); }, getItem: k => (k in m ? m[k] : null), removeItem: k => { delete m[k]; } }; })(); mock.setItem('gk-camp-1', JSON.stringify(sv));
  const mv = CampaignSave.read('1', mock); let migOK = !!mv && mv.v === 2 && mv.n.storyFlags === (3 | 64); if (migOK) { const s2 = new WorldSim(J, nav, D, 4242), c2 = new Campaign(s2, null); CampaignSave.apply(mv, s2, c2, null); migOK = s2.pHeld[L] === -1 && s2.pRng[L] > 0; }
  p7OK = compBad === 0 && sumP <= 40 && sumE <= 40 && cP[3] > 0 && cP[1] > 0 && capN === 1 && relOK && roleOK && pris && migOK;
  console.log(`phase7: compOf mismatches ${compBad} | skirmish comp P [${cP}] (${sumP}) E [${cfg.comp[1]}] (${sumE}) | lords held @120d ${held}, caps total ${sim.lordCaps} | capture+ransom ${ran}g rel ${relOK ? 'OK' : 'FAIL'} | role-wise loss ${roleOK ? 'OK' : 'FAIL'} (${r.lossA} archers) | prisoners ${pris ? 'OK' : 'FAIL'} | v1->v2 migrate ${migOK ? 'OK' : 'FAIL'} | ${p7OK ? 'OK' : 'FAIL'}`);
}
const ok = p7OK && campOK && p4OK && p5OK && p6OK && a.bad === 0 && det && msDay < 60 && a.maxStep < 50 && (a.heap[2] - a.heap[0]) < 6 && a.cnt[0] > 0 && a.cnt[1] + a.cnt[2] > 0;
if (!ok) console.log('FAIL: world-sim budget/determinism/invariants'); process.exit(ok ? 0 : 1);
// end of bench-world.js
