/* bench-world.js -- WorldSim (src/systems/world-sim.js) benchmark + determinism + leak check (Node, Phaser nahi).
 * KYA KARTA HAI: Crown Basin sim 365 game-din (365000 steps @10 Hz) chalata hai: ms/din + ms/step, party/war stats, invariants (NaN nahi, node valid, counts match),
 *   DETERMINISM (same seed 2 run => same hash; alag seed => alag hash), MEMORY (heap 100/200/365 din par, gc ke baad -- leak nahi) aur step-budget (avg ms/step << 100 ms).
 * CHALANA: node tools/bench-world.js   (exit 1 agar koi check fail). bench-sim.js is file ko bhi chalata hai (ek command se sab). */
'use strict';
const fs = require('fs'), path = require('path'), v8 = require('v8'), vm = require('vm');
v8.setFlagsFromString('--expose-gc'); const gc = vm.runInNewContext('gc');
const { WorldNav } = require('../src/systems/world-nav.js'), { WorldSim } = require('../src/systems/world-sim.js'); require('../src/systems/world-sim-ext.js');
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
const ok = campOK && p4OK && a.bad === 0 && det && msDay < 60 && a.maxStep < 50 && (a.heap[2] - a.heap[0]) < 6 && a.cnt[0] > 0 && a.cnt[1] + a.cnt[2] > 0;
if (!ok) console.log('FAIL: world-sim budget/determinism/invariants'); process.exit(ok ? 0 : 1);
// end of bench-world.js
