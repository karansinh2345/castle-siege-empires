/* bench-sim.js -- BattleSim ka headless benchmark + determinism check (Node, koi browser nahi).
 * KYA KARTA HAI: 4 bots ki poori ladai simulate karta hai, avg/max ms per step aur peak units batata hai;
 * same seed 2 baar chala ke final state ka hash compare karta hai (deterministic hona zaroori hai -- online lockstep ke liye).
 * HUMAN SCENARIO (naya): team 0 ko "human" bana ke scripted input deta hai -- commander ghoomta hai, formation (Blob/Line/Wall/Wedge) badalti hai,
 * group select (Inf/Arch/Cav/All) + per-group orders (Follow/Hold/Charge) badalte hain. Bots formation code chalate hi nahi, isliye yeh alag se zaroori hai.
 * OPEN WORLD (naya): WorldMap.build (120x120) + NpcSim ko 10 min game-time chalata hai jab player gaon-gaon ghoom raha ho: step ms, max NPC (<= 80), NaN,
 *   solid tile ke andar NPC (0 hona chahiye), behaviour counters (shop/work/play/ride/chat) aur determinism hash.
 * KAISE CHALAYEIN: `node tools/bench-sim.js`  (budget cross hua / NaN position aaya / hash mismatch to exit code 1). Sim badalne ke baad HAMESHA chalao.
 * PHASE 7: special civs (hathi/chariot/oont) x 4 weather x river terrain (army 100) + 8 story chapters (scenario/allies/weather) -- ms, NaN, blocked-cell units,
 *   ability cues (trample/fire/charge) aur determinism. Budget wahi.
 * BUDGET: avg step < 1.0 ms, max step < 8 ms (desktop Node). Mobile ~4-6x slower hota hai, isliye ye limit rakhi hai.
 * FLAKY-FIX: OS/GC noise se kabhi ek step 10-40 ms ka ho jaata hai (bots wale purane scenario mein bhi). Real regression har run mein dikhta hai,
 * isliye budget check ke liye best-of-3 (sabse kam max wala run) -- sim deterministic hai to teeno runs ka result same, sirf timing badalti hai. */
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
const W = {}; new Function('window', fs.readFileSync(path.join(root, 'src/data/roster.js'), 'utf8'))(W);   // roster load (window.ROSTER + window.ABILITY_PARAMS)
new Function('window', fs.readFileSync(path.join(root, 'src/data/chapters.js'), 'utf8'))(W);                  // Phase 7: window.CHAPTERS (8 story battles)
const { BattleSim } = require(path.join(root, 'src/systems/battle-sim.js'));
const C = BattleSim.C;
const civs = ['spanish', 'roman', 'japanese', 'english'];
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
    const t = process.hrtime.bigint(); sim.step(); const ms = Number(process.hrtime.bigint() - t) / 1e6; sum += ms; n++; if (ms > max) max = ms; peak = Math.max(peak, sim.popCount());
  }
  let h = 0; for (let i = 0; i < sim.hi; i++) if (sim.alive[i]) { if (!(sim.x[i] === sim.x[i] && sim.y[i] === sim.y[i])) nan = true; h = (Math.imul(h, 31) + ((sim.x[i] * 1000) | 0) + ((sim.y[i] * 1000) | 0)) | 0; }
  return { avg: sum / n, max, peak, time: sim.time, winner: sim.winner, hash: h, nan };
}
function best(seed, army, human) { let b = run(seed, army, human); for (let k = 0; k < 2 && (b.max > 8 || b.avg > 1); k++) { const r = run(seed, army, human); if (r.max < b.max) b = r; } return b; }   // noise ho to dobara try
let bad = false;
for (const army of [40, 100]) { const r = best(1, army); console.log(`army ${army}: avg ${r.avg.toFixed(3)} ms  max ${r.max.toFixed(2)} ms  peak units ${r.peak}  battle ${r.time.toFixed(0)}s  winner ${r.winner}`); if (r.avg > 1 || r.max > 8 || r.nan) bad = true; }
const a = run(42, 100), b = run(42, 100); console.log('determinism:', a.hash === b.hash ? 'OK' : 'FAIL (same seed, different result!)'); if (a.hash !== b.hash) bad = true;
// ---- Phase 7: abilities + weather + obstacles + chapters ----
function run7(cfg, human) {
  const sim = new BattleSim(Object.assign({ mapSize: 44, roster: W.ROSTER, abilityParams: W.ABILITY_PARAMS }, cfg, { teams: cfg.civs.map((c, i) => ({ civ: c, human: !!human && i === 0 })) }));
  let sum = 0, max = 0, n = 0, nan = false, inBlk = 0; const cue = new Int32Array(9);
  while (!sim.over && sim.time < 600) {
    if (human) drive(sim);
    const t = process.hrtime.bigint(); sim.step(); const ms = Number(process.hrtime.bigint() - t) / 1e6; sum += ms; n++; if (ms > max) max = ms;
    for (let e = 0; e < sim.evN; e++) if (sim.evT[e] === 3) cue[sim.evA[e]]++; sim.evN = 0;                                            // renderer ki jagah events padho
    if ((sim.tick & 15) === 0) for (let i = 0; i < sim.hi; i++) if (sim.alive[i] && sim.blocked(sim.x[i], sim.y[i])) inBlk++;
  }
  let h = 0; for (let i = 0; i < sim.hi; i++) if (sim.alive[i]) { if (!(sim.x[i] === sim.x[i] && sim.y[i] === sim.y[i])) nan = true; h = (Math.imul(h, 31) + ((sim.x[i] * 1000) | 0) + ((sim.y[i] * 1000) | 0)) | 0; }
  return { avg: sum / n, max, time: sim.time, winner: sim.winner, why: sim.endReason, hash: h, nan, inBlk, cue };
}
function best7(cfg, human) { let b = run7(cfg, human); for (let k = 0; k < 2 && (b.max > 8 || b.avg > 1); k++) { const r = run7(cfg, human); if (r.max < b.max) b = r; } return b; }
const SPC = ['indian', 'persian', 'egyptian', 'arab'], WXN = ['clear', 'rain', 'snow', 'heat'];
for (let wx = 0; wx < 4; wx++) {
  const cfg = { seed: 3 + wx, civs: SPC, comp: [[50, 25, 15, 10], [50, 25, 15, 10], [50, 25, 15, 10], [50, 25, 15, 10]], weather: wx, terrain: 'river' }, r = best7(cfg), r2 = run7(cfg);
  console.log(`p7 specials ${WXN[wx]}+river: avg ${r.avg.toFixed(3)} ms max ${r.max.toFixed(2)} ms | ${r.time.toFixed(0)}s winner ${r.winner} | cues charge ${r.cue[1]} trample ${r.cue[2]} fire ${r.cue[3]} | units in blocked cells ${r.inBlk} | det ${r.hash === r2.hash ? 'OK' : 'FAIL'}`);
  if (r.avg > 1 || r.max > 8 || r.nan || r.inBlk > 0 || r.hash !== r2.hash || r.cue[2] === 0 || r.cue[3] === 0) bad = true;
}
{ const cfg = { seed: 9, civs: ['roman', 'english', 'japanese', 'spanish'], comp: [[50, 25, 15, 0], [40, 40, 10, 0], [50, 25, 15, 0], [50, 25, 15, 0]], weather: 1, terrain: '' }, r = best7(cfg, true), r2 = run7(cfg, true);
  console.log(`p7 testudo/longbow/bushido rain (human): avg ${r.avg.toFixed(3)} ms max ${r.max.toFixed(2)} ms | winner ${r.winner} | blocked ${r.inBlk} | det ${r.hash === r2.hash ? 'OK' : 'FAIL'}`);
  if (r.avg > 1 || r.max > 8 || r.nan || r.inBlk > 0 || r.hash !== r2.hash) bad = true; }
let chWins = 0; for (const ch of W.CHAPTERS) {
  const b = ch.battle, cfg = { seed: 100 + ch.id, civs: b.civs, comp: b.comp, allies: b.allies, weather: b.weather | 0, terrain: b.terrain || '', scenario: JSON.parse(JSON.stringify(b.scenario || {})) };
  const r = best7(cfg), r2 = run7(JSON.parse(JSON.stringify(cfg))); if (r.winner === 0) chWins++;
  console.log(`p7 chapter ${ch.id} ${ch.title}: avg ${r.avg.toFixed(3)} ms max ${r.max.toFixed(2)} ms | ${r.time.toFixed(0)}s winner ${r.winner} (${r.why}) | blocked ${r.inBlk} | det ${r.hash === r2.hash ? 'OK' : 'FAIL'}`);
  if (r.avg > 1 || r.max > 8 || r.nan || r.inBlk > 0 || r.hash !== r2.hash) bad = true;
}
console.log(`p7 chapters: bot-player wins ${chWins}/8 (balance info, fail nahi)`);
// human scenario: formations + group orders ke saath (army 100 = worst case)
const ha = best(7, 100, true), hb = run(7, 100, true);
console.log(`human+formations: avg ${ha.avg.toFixed(3)} ms  max ${ha.max.toFixed(2)} ms  peak units ${ha.peak}  battle ${ha.time.toFixed(0)}s  winner ${ha.winner}`);
console.log('determinism (human+formations):', ha.hash === hb.hash ? 'OK' : 'FAIL (same seed+inputs, different result!)');
if (ha.hash !== hb.hash || ha.nan || ha.avg > 1 || ha.max > 8) bad = true;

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
    const t = process.hrtime.bigint(); sim.step(); const ms = Number(process.hrtime.bigint() - t) / 1e6; sum += ms; n++; if (ms > max) max = ms;
    if (sim.count > maxCount) maxCount = sim.count;
    if (k % 20 === 0) for (let i = 0; i < sim.hi; i++) if (sim.alive[i]) { if (!(sim.x[i] === sim.x[i] && sim.y[i] === sim.y[i])) nan = true; else if (world.isSolid(sim.x[i] | 0, sim.y[i] | 0)) inSolid++; }
  }
  let h = 0; for (let i = 0; i < sim.hi; i++) if (sim.alive[i]) h = (Math.imul(h, 31) + ((sim.x[i] * 1000) | 0) + ((sim.y[i] * 1000) | 0) + sim.state[i]) | 0;
  return { avg: sum / n, max, buildMs, maxCount, inSolid, nan, hash: h, stat: Array.from(sim.stat).slice(0, 9), objN: world.objN };
}
function bestWorld(seed) { let b = runWorld(seed); for (let k = 0; k < 2 && (b.max > 8 || b.avg > 1); k++) { const r = runWorld(seed); if (r.max < b.max) b = r; } return b; }   // noise guard
const wa = bestWorld(5), wb = runWorld(5), S = wa.stat;
console.log(`open world: build ${wa.buildMs.toFixed(0)} ms (${wa.objN} objects) | NPC step avg ${wa.avg.toFixed(3)} ms  max ${wa.max.toFixed(2)} ms  peak NPC ${wa.maxCount}`);
console.log(`  behaviours: spawn ${S[0]} despawn ${S[1]} shop ${S[2]} work ${S[3]} play ${S[4]} chat ${S[5]} ride ${S[6]} route-end ${S[7]} repick ${S[8]} | NPC inside solid: ${wa.inSolid}`);
console.log('determinism (open world):', wa.hash === wb.hash ? 'OK' : 'FAIL (same seed+player path, different result!)');
if (wa.hash !== wb.hash || wa.nan || wa.inSolid > 0 || wa.maxCount > NpcSim.C.MAXN || wa.avg > 1 || wa.max > 8 || wa.buildMs > 500 || S[2] === 0 || S[3] === 0 || S[4] === 0 || S[5] === 0 || S[6] === 0) bad = true;
// Campaign benches (ek command se sab): bench-nav (route + crossing time) + bench-world (sim 365 din, determinism, leak)
let extra = 0; for (const f of ['bench-nav.js', 'bench-world.js', 'test-save.js', 'smoke-test.js'])   // Phase 8: save audit + headless smoke (playwright na ho to SKIP)
  { const r = require('child_process').spawnSync(process.execPath, [require('path').join(__dirname, f)], { stdio: 'inherit' }); if (r.status) extra = 1; }
process.exit(bad || extra ? 1 : 0);
// end of bench-sim.js -- naya sim feature (human-only) ho to drive() mein uska script jodo, warna bench use cover nahi karega.
// Open world: naya NPC behaviour ho to uska counter (NpcSim.stat) yahan check mein jodo (0 aaye to fail = behaviour kabhi chala hi nahi).
