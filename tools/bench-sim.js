/* bench-sim.js -- BattleSim ka headless benchmark + determinism check (Node, koi browser nahi).
 * KYA KARTA HAI: 4 bots ki poori ladai simulate karta hai, avg/max ms per step aur peak units batata hai;
 * same seed 2 baar chala ke final state ka hash compare karta hai (deterministic hona zaroori hai -- online lockstep ke liye).
 * HUMAN SCENARIO (naya): team 0 ko "human" bana ke scripted input deta hai -- commander ghoomta hai, formation (Blob/Line/Wall/Wedge) badalti hai,
 * group select (Inf/Arch/Cav/All) + per-group orders (Follow/Hold/Charge) badalte hain. Bots formation code chalate hi nahi, isliye yeh alag se zaroori hai.
 * OPEN WORLD (naya): WorldMap.build (120x120) + NpcSim ko 10 min game-time chalata hai jab player gaon-gaon ghoom raha ho: step ms, max NPC (<= 80), NaN,
 *   solid tile ke andar NPC (0 hona chahiye), behaviour counters (shop/work/play/ride/chat) aur determinism hash.
 * KAISE CHALAYEIN: `node tools/bench-sim.js`  (budget cross hua / NaN position aaya / hash mismatch to exit code 1). Sim badalne ke baad HAMESHA chalao.
 * BUDGET: avg step < 1.0 ms, max step < 8 ms (desktop Node). Mobile ~4-6x slower hota hai, isliye ye limit rakhi hai.
 * FLAKY-FIX: OS/GC noise se kabhi ek step 10-40 ms ka ho jaata hai (bots wale purane scenario mein bhi). Real regression har run mein dikhta hai,
 * isliye budget check ke liye best-of-3 (sabse kam max wala run) -- sim deterministic hai to teeno runs ka result same, sirf timing badalti hai. */
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
const W = {}; new Function('window', fs.readFileSync(path.join(root, 'src/data/roster.js'), 'utf8'))(W);   // roster load (window.ROSTER)
const { BattleSim } = require(path.join(root, 'src/systems/battle-sim.js'));
const C = BattleSim.C;
/* BENCH-SPIKE FIX (root cause): (1) cold JIT = pehla step 100+ ms (tick 1) -> pehle WARM steps timing/max se bahar; (2) purana harness process.hrtime.bigint() har step 2 BigInt allocate karta tha -> bench khud GC scavenge trigger karta tha -> performance.now() (no alloc);
 * (3) sim ke andar bhi double-field stores/Math.hypot HeapNumber banate the -> battle-sim.js mein scratch Float64Array + sqrt (bytes/step 7.6 KB -> ~3 KB). */
const WARM = 60;
const civs = ['spanish', 'roman', 'japanese', 'english'];
(function warmUp() { const s = new BattleSim({ seed: 99, mapSize: 44, army: 100, roster: W.ROSTER, relic: true, teams: civs.map(c => ({ civ: c, human: false })) }); for (let k = 0; k < 500 && !s.over; k++) { s.step(); s.evN = 0; s.shN = 0; } const a = new BattleSim({ seed: 98, mapSize: 72, army: 100, roster: W.ROSTER, relic: true, arena: true, teams: civs.map(c => ({ civ: c, human: false })) }); for (let k = 0; k < 900 && !a.over; k++) { a.step(); a.evN = 0; a.shN = 0; } })();   // JIT garam karo (timed runs se pehle)
const MASKS = [C.GRP_INF, C.GRP_RNG, C.GRP_CAV, C.GRP_ALL];
/* Deterministic "player": sirf tick se function (koi Math.random nahi). Har call sim.step() se pehle. */
function drive(sim) {
  const k = sim.tick;
  if (k % 120 === 0) sim.setFormation(0, (k / 120) % C.N_FORM);                    // har 6 s formation badlo
  if (k % 30 === 0) { sim.selectGroups(0, MASKS[(k / 30) % 4]); sim.setOrder(0, ((k / 30) * 7 % 3) | 0); }   // group + uska order
  if (k % 400 < 300) { const a = k * 0.02; sim.setInput(0, Math.cos(a), Math.sin(a), (k & 64) !== 0); } else sim.setInput(0, 0, 0, false);   // ghoomo, phir ruko
}
function run(seed, army, human) {
  const sim = new BattleSim({ seed, mapSize: 44, army, roster: W.ROSTER, teams: civs.map((c, i) => ({ civ: c, human: !!human && i === 0 })) });
  let sum = 0, max = 0, n = 0, peak = 0, nan = false;
  while (!sim.over && sim.time < 600) {
    if (human) drive(sim);
    const t = performance.now(); sim.step(); const ms = performance.now() - t; sum += ms; n++; if (n > WARM && ms > max) max = ms; peak = Math.max(peak, sim.popCount());
  }
  let h = 0; for (let i = 0; i < sim.hi; i++) if (sim.alive[i]) { if (!(sim.x[i] === sim.x[i] && sim.y[i] === sim.y[i])) nan = true; h = (Math.imul(h, 31) + ((sim.x[i] * 1000) | 0) + ((sim.y[i] * 1000) | 0)) | 0; }
  return { avg: sum / n, max, peak, time: sim.time, winner: sim.winner, hash: h, nan };
}
function best(seed, army, human) { let b = run(seed, army, human); for (let k = 0; k < 4 && (b.max > 8 || b.avg > 1); k++) { const r = run(seed, army, human); if (r.max < b.max) b = r; } return b; }   // noise ho to dobara try
let bad = false;
for (const army of [40, 100]) { const r = best(1, army); console.log(`army ${army}: avg ${r.avg.toFixed(3)} ms  max ${r.max.toFixed(2)} ms  peak units ${r.peak}  battle ${r.time.toFixed(0)}s  winner ${r.winner}`); if (r.avg > 1 || r.max > 8 || r.nan) bad = true; }
const a = run(42, 100), b = run(42, 100); console.log('determinism:', a.hash === b.hash ? 'OK' : 'FAIL (same seed, different result!)'); if (a.hash !== b.hash) bad = true;
// human scenario: formations + group orders ke saath (army 100 = worst case)
const ha = best(7, 100, true), hb = run(7, 100, true);
console.log(`human+formations: avg ${ha.avg.toFixed(3)} ms  max ${ha.max.toFixed(2)} ms  peak units ${ha.peak}  battle ${ha.time.toFixed(0)}s  winner ${ha.winner}`);
console.log('determinism (human+formations):', ha.hash === hb.hash ? 'OK' : 'FAIL (same seed+inputs, different result!)');
if (ha.hash !== hb.hash || ha.nan || ha.avg > 1 || ha.max > 8) bad = true;

// ---- RELIC OF DAWN + MORALE (NEW): relic:true ke saath poori ladai; cart capture/ring/morale-break kabhi chale hi nahi to fail ----
function runRelic(seed, army, human) {
  const sim = new BattleSim({ seed, mapSize: 44, army, roster: W.ROSTER, relic: true, teams: civs.map((c, i) => ({ civ: c, human: !!human && i === 0 })) });
  let sum = 0, max = 0, n = 0, nan = false;
  while (!sim.over && sim.time < 600) {
    if (human) { drive(sim); if (sim.tick % 40 === 0) sim.ringBell(0); }
    const t = performance.now(); sim.step(); const ms = performance.now() - t; sum += ms; n++; if (n > WARM && ms > max) max = ms; sim.evN = 0; sim.shN = 0;
  }
  let h = 0; for (let i = 0; i < sim.hi; i++) if (sim.alive[i]) { const m = sim.morale[i]; if (!(sim.x[i] === sim.x[i] && sim.y[i] === sim.y[i] && m === m)) nan = true; h = (Math.imul(h, 31) + ((sim.x[i] * 1000) | 0) + ((sim.morale[i] * 10) | 0) + sim.broken[i]) | 0; }
  h = (Math.imul(h, 31) + ((sim.relX * 1000) | 0) + sim.relOwner + 7 * sim.relAlive + ((sim.relHp * 10) | 0)) | 0;
  return { avg: sum / n, max, time: sim.time, winner: sim.winner, hash: h, nan, s: Array.from(sim.stat2), owner: sim.relOwner, alive: sim.relAlive };
}
function bestRelic(seed, army, human) { let b = runRelic(seed, army, human); for (let k = 0; k < 4 && (b.max > 8 || b.avg > 1); k++) { const r = runRelic(seed, army, human); if (r.max < b.max) b = r; } return b; }   // noise guard (best-of-3)
const ra = bestRelic(3, 100), rb = runRelic(3, 100), rh = bestRelic(7, 100, true), rh2 = runRelic(7, 100, true);
console.log(`relic (bots): avg ${ra.avg.toFixed(3)} ms max ${ra.max.toFixed(2)} ms battle ${ra.time.toFixed(0)}s winner ${ra.winner} | captures ${ra.s[0]} rings ${ra.s[1]} destroyed ${ra.s[2]} breaks ${ra.s[3]} recoveries ${ra.s[4]}`);
console.log(`relic (human): avg ${rh.avg.toFixed(3)} ms max ${rh.max.toFixed(2)} ms battle ${rh.time.toFixed(0)}s winner ${rh.winner} | captures ${rh.s[0]} rings ${rh.s[1]} destroyed ${rh.s[2]} breaks ${rh.s[3]} recoveries ${rh.s[4]}`);
console.log('determinism (relic+morale):', ra.hash === rb.hash && rh.hash === rh2.hash ? 'OK' : 'FAIL (same seed, different result!)');
if (ra.hash !== rb.hash || rh.hash !== rh2.hash || ra.nan || rh.nan || ra.avg > 1 || rh.avg > 1 || ra.max > 8 || rh.max > 8 || ra.s[0] === 0 || ra.s[2] === 0 || ra.s[3] === 0 || ra.s[4] < 0.4 * ra.s[3] || ra.s[1] === 0 || ra.time >= 600) bad = true;

// ---- GRAND ARENA (NEW): 72x72, river ring+bridges, plateau, walled fortresses, trees/barricades, flow-field pathing, siege engines ----
/* WALL <-> PATHFINDING SYNC: har wall cell ke liye render jis state par bharosa karta hai (ter/blk/wallHp) wahi flow-field ko dikhna chahiye.
 * intact (hp>0, ter WALL) => blk=1 (siege-tower ladder ke khule cells chhodkar); breached (hp<=0) => ter RUBBLE + blk=0. Mismatch count return karta hai. */
function wallBad(sim) {
  const N = sim.N, open = new Set(); for (let i = 0; i < sim.ladder.length; i++) if (sim.ladder[i] >= 0) open.add(sim.ladder[i]); let bad = 0;
  const chk = c => { if (sim.wallHp[c] > 0) { if (sim.ter[c] === C.T_WALL && !sim.blk[c] && !open.has(c)) bad++; if (sim.ter[c] === C.T_WALL && sim.blk[c] === 0 && open.has(c)) { /* ladder: ok */ } } else { if (sim.ter[c] !== C.T_RUBBLE || sim.blk[c]) bad++; } };
  for (let t = 0; t < 4; t++) for (let q = 0; q < sim.wn[t]; q++) chk(sim.wlist[t][q]);
  for (let k = 0; k < sim.nBarr; k++) chk(sim.barrY[k] * N + sim.barrX[k]);
  return bad;
}
function wallSyncTest() {                                                                          // fresh arena: intact = unreachable, debugBreach(4/team) = breached + reachable + events
  const N = 72, s = new BattleSim({ seed: 5, mapSize: N, army: 60, roster: W.ROSTER, arena: true, teams: civs.map(c => ({ civ: c, human: false })) }), NN = N * N; let bad = 0, cells = 0, breached = 0, reach = 0;
  s._rebuildFields(); for (let t = 0; t < 4; t++) for (let q = 0; q < s.wn[t]; q++) { cells++; if (s.fld[t * NN + s.wlist[t][q]] !== 32767) bad++; }   // intact wall cell flow-field mein kabhi reachable nahi
  s.evN = 0; for (let t = 0; t < 4; t++) s.debugBreach(t, 4); const ev = s.evN; for (let k = 0; k < 40; k++) s.step();                                     // 40 step: fields dirty -> rebuild (ek tick mein ek field)
  for (let t = 0; t < 4; t++) for (let q = 0; q < s.wn[t]; q++) { const c = s.wlist[t][q]; if (s.wallHp[c] <= 0) { breached++; if (s.fld[t * NN + c] === 32767 && s.fld[((t + 1) & 3) * NN + c] === 32767) bad++; else reach++; } }
  bad += wallBad(s); let evBreach = 0; for (let e = 0; e < Math.min(ev, 256); e++) if (s.evT[e] === 6) evBreach++;
  return { cells, bad, breached, reach, ev: evBreach };
}
function runArena(seed, army) {
  const N = 72, sim = new BattleSim({ seed, mapSize: N, army, roster: W.ROSTER, relic: true, arena: true, teams: civs.map(c => ({ civ: c, human: false })) });
  let sum = 0, max = 0, n = 0, nan = false, inBlk = 0, chk = 0;
  while (!sim.over && sim.time < 420) {
    const t = performance.now(); sim.step(); const ms = performance.now() - t; sum += ms; n++; if (n > WARM && ms > max) max = ms; sim.evN = 0; sim.shN = 0;
    if (sim.tick % 20 === 0) for (let i = 0; i < sim.hi; i++) if (sim.alive[i]) { chk++; const q = (sim.y[i] | 0) * N + (sim.x[i] | 0); if (sim.blk[q] && sim.ter[q] !== C.T_WALL) inBlk++; if (!(sim.x[i] === sim.x[i] && sim.y[i] === sim.y[i])) nan = true; }
  }
  let h = 0; for (let i = 0; i < sim.hi; i++) if (sim.alive[i]) h = (Math.imul(h, 31) + ((sim.x[i] * 1000) | 0) + ((sim.y[i] * 1000) | 0) + sim.broken[i]) | 0;
  for (let q = 0; q < N * N; q++) h = (Math.imul(h, 31) + sim.blk[q] + (sim.wallHp[q] | 0)) | 0;
  return { avg: sum / n, max, time: sim.time, winner: sim.winner, hash: h, nan, inBlk, chk, s: Array.from(sim.stat2), wbad: wallBad(sim) };
}
function bestArena(seed, army) { let b = runArena(seed, army); for (let k = 0; k < 4 && (b.max > 8 || b.avg > 1); k++) { const r = runArena(seed, army); if (r.max < b.max) b = r; } return b; }
const aa = bestArena(1, 100), ab = runArena(1, 100);   // seed 1: capture + wall breaches (4) + ladders (4) reachable
console.log(`arena 72x72: avg ${aa.avg.toFixed(3)} ms max ${aa.max.toFixed(2)} ms battle ${aa.time.toFixed(0)}s winner ${aa.winner} | relic cap${aa.s[0]} ring${aa.s[1]} dest${aa.s[2]} | breaks ${aa.s[3]} rec ${aa.s[4]} | wall breaches ${aa.s[5]} ladders ${aa.s[6]} engines spawned ${aa.s[7]} | units inside blocked tiles ${aa.inBlk}/${aa.chk} samples`);
console.log('determinism (arena):', aa.hash === ab.hash ? 'OK' : 'FAIL (same seed, different result!)');
const ws = wallSyncTest(); console.log(`wall<->pathfinding sync: ${ws.cells} wall cells intact-unreachable OK=${ws.bad === 0}, debugBreach -> ${ws.breached} breached (${ws.ev} events), reachable ${ws.reach}/${ws.breached}, mismatches ${ws.bad}; after full battle mismatches ${aa.wbad}`);
if (ws.bad > 0 || ws.breached !== 16 || ws.ev !== 16 || aa.wbad > 0) bad = true;
if (aa.hash !== ab.hash || aa.nan || aa.avg > 1 || aa.max > 8 || aa.time >= 420 || aa.inBlk > aa.chk * 0.0005 || aa.s[5] === 0 || aa.s[7] < 8 || aa.s[0] === 0) bad = true;

// ---- ORDARA / MY GENERAL TACTICAL HOOKS (ammo/resupply, weather/mud, 5 war cries, merge, pike/feint, tacticalAI) ----
function runTactical(seed) {
  const s = new BattleSim({ seed, mapSize: 72, army: 60, roster: W.ROSTER, relic: true, arena: true, weather: C.WEATHER_RAIN, mud: true, tacticalAI: true, teams: civs.map((c, i) => ({ civ: c, human: i === 0 })) });
  s.setFormation(0, C.FORM_PIKE);
  for (let k = 0; k < 2400 && !s.over; k++) {
    if (k === 100) s.useWarCry(0, C.CRY_FURY);
    if (k === 200) s.useWarCry(0, C.CRY_COURAGE);
    if (k === 300) s.useWarCry(0, C.CRY_STEADFAST);
    if (k === 400) s.useWarCry(0, C.CRY_SWIFT);
    if (k === 500) { s.useWarCry(0, C.CRY_TRUE_AIM); s.setFormation(0, C.FORM_FEINT); }
    if (k === 600) s.mergeSquads(0);
    s.step(); s.evN = 0; s.shN = 0;
  }
  let h = 0; for (let i = 0; i < s.hi; i++) if (s.alive[i]) h = (Math.imul(h, 31) + ((s.x[i] * 1000) | 0) + s.ammo[i]) | 0;
  return { hash: h, resup: s.stat2[11], cries: s.stat2[12], merges: s.stat2[13], fires: s.stat2[14], ammo0: s.archerAmmoAvg(0), mudSum: s.mud.reduce((a, b) => a + b, 0) };
}
const ta = runTactical(11), tb = runTactical(11);
console.log(`tactical (ordara): cries ${ta.cries} merges ${ta.merges} resupply ${ta.resup} fires ${ta.fires} mudSum ${ta.mudSum} avgAmmo0 ${ta.ammo0} | det=${ta.hash === tb.hash ? 'OK' : 'FAIL'}`);
if (ta.hash !== tb.hash || ta.cries < 5 || ta.merges < 1 || ta.mudSum <= 0) bad = true;

// ---- OPEN WORLD: map + NPC sim ----
const ND = {}; new Function('window', fs.readFileSync(path.join(root, 'src/data/npc-data.js'), 'utf8'))(ND);
const { WorldMap } = require(path.join(root, 'src/systems/world-map.js')), { NpcSim } = require(path.join(root, 'src/systems/npc-sim.js'));
function runWorld(seed) {
  const D = ND.NPC_DATA, t0 = process.hrtime.bigint(), world = WorldMap.build(D.world), buildMs = Number(process.hrtime.bigint() - t0) / 1e6;
  const sim = new NpcSim(world, D, seed), V = world.villages;
  const way = [[60, 69]]; V.forEach(v => way.push([v.cx + .5, v.cy + .5 + 3]));                       // player ka tour: town -> har gaon (seedhi line, collision nahi)
  let wi = 0, px = way[0][0], py = way[0][1]; sim.setPlayer(px, py); sim.warmStart();
  let sum = 0, max = 0, n = 0, maxCount = 0, inSolid = 0, nan = false;
  for (let k = 0; k < 12000; k++) {                                                                 // 12000 steps = 10 min
    const tx = way[wi][0], ty = way[wi][1], dx = tx - px, dy = ty - py, d = Math.sqrt(dx * dx + dy * dy), sp = 3.4 * 0.05;
    if (d < sp) wi = (wi + 1) % way.length; else { px += dx / d * sp; py += dy / d * sp; }
    sim.setPlayer(px, py);
    const t = performance.now(); sim.step(); const ms = performance.now() - t; sum += ms; n++; if (n > WARM && ms > max) max = ms;
    if (sim.count > maxCount) maxCount = sim.count;
    if (k % 20 === 0) for (let i = 0; i < sim.hi; i++) if (sim.alive[i]) { if (!(sim.x[i] === sim.x[i] && sim.y[i] === sim.y[i])) nan = true; else if (world.isSolid(sim.x[i] | 0, sim.y[i] | 0)) inSolid++; }
  }
  let h = 0; for (let i = 0; i < sim.hi; i++) if (sim.alive[i]) h = (Math.imul(h, 31) + ((sim.x[i] * 1000) | 0) + ((sim.y[i] * 1000) | 0) + sim.state[i]) | 0;
  return { avg: sum / n, max, buildMs, maxCount, inSolid, nan, hash: h, stat: Array.from(sim.stat).slice(0, 9), objN: world.objN };
}
function bestWorld(seed) { let b = runWorld(seed); for (let k = 0; k < 4 && (b.max > 8 || b.avg > 1); k++) { const r = runWorld(seed); if (r.max < b.max) b = r; } return b; }   // noise guard
const wa = bestWorld(5), wb = runWorld(5), S = wa.stat;
console.log(`open world: build ${wa.buildMs.toFixed(0)} ms (${wa.objN} objects) | NPC step avg ${wa.avg.toFixed(3)} ms  max ${wa.max.toFixed(2)} ms  peak NPC ${wa.maxCount}`);
console.log(`  behaviours: spawn ${S[0]} despawn ${S[1]} shop ${S[2]} work ${S[3]} play ${S[4]} chat ${S[5]} ride ${S[6]} route-end ${S[7]} repick ${S[8]} | NPC inside solid: ${wa.inSolid}`);
console.log('determinism (open world):', wa.hash === wb.hash ? 'OK' : 'FAIL (same seed+player path, different result!)');
if (wa.hash !== wb.hash || wa.nan || wa.inSolid > 0 || wa.maxCount > NpcSim.C.MAXN || wa.avg > 1 || wa.max > 8 || wa.buildMs > 500 || S[2] === 0 || S[3] === 0 || S[4] === 0 || S[5] === 0 || S[6] === 0) bad = true;
// Campaign benches (ek command se sab): bench-nav (route + crossing time) + bench-world (sim 365 din, determinism, leak)
let extra = 0; for (const f of ['bench-nav.js', 'bench-world.js']) { const r = require('child_process').spawnSync(process.execPath, [require('path').join(__dirname, f)], { stdio: 'inherit' }); if (r.status) extra = 1; }
process.exit(bad || extra ? 1 : 0);
// end of bench-sim.js -- naya sim feature (human-only) ho to drive() mein uska script jodo, warna bench use cover nahi karega.
// Open world: naya NPC behaviour ho to uska counter (NpcSim.stat) yahan check mein jodo (0 aaye to fail = behaviour kabhi chala hi nahi).
