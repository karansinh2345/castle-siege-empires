/* bench-nav.js -- Overworld navigation (src/systems/world-nav.js) ka Node test + timing.
 * KYA KARTA HAI: data/worldmap.json + .bin load karke (1) nav build time, (2) har settlement -> har settlement route (50x49) -- sab milna chahiye, koi NaN nahi,
 * waypoints blocked terrain par nahi (road/bridge ya passable), (3) 2000 random off-road taps ka timing + success rate (4) determinism (2 baar same hash).
 * CHALANA: node tools/bench-nav.js   (exit 1 agar koi settlement pair unreachable ya NaN). Phase 2 ke bench-world.js ka hissa banega. */
'use strict';
const fs = require('fs'), path = require('path'), { WorldNav } = require('../src/systems/world-nav.js');
const J = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/worldmap.json'), 'utf8')), bin = new Uint8Array(fs.readFileSync(path.join(__dirname, '../data/worldmap.bin')));

function run() {
  const t0 = process.hrtime.bigint(), nav = WorldNav.create(J, bin), buildMs = Number(process.hrtime.bigint() - t0) / 1e6;
  const out = new Float32Array(1024); let fail = 0, nan = 0, blocked = 0, maxPts = 0, h = 0, pairs = 0, sumLen = 0;
  const t1 = process.hrtime.bigint();
  for (let a = 0; a < nav.S; a++) for (let b = 0; b < nav.S; b++) {
    if (a === b) continue; pairs++;
    const n = nav.route(nav.sx[a], nav.sy[a], 0, 0, b, out); if (n < 2) { fail++; continue; } if (n > maxPts) maxPts = n;
    for (let i = 0; i < n; i++) { const x = out[2 * i], y = out[2 * i + 1]; if (x !== x || y !== y) nan++; else if (nav.cost(x, y) >= 255) blocked++; h = (h * 31 + Math.round(x * 10) * 7 + Math.round(y * 10)) | 0; }
    for (let i = 1; i < n; i++) sumLen += Math.hypot(out[2 * i] - out[2 * i - 2], out[2 * i + 1] - out[2 * i - 1]);
  }
  const pairMs = Number(process.hrtime.bigint() - t1) / 1e6;
  // random off-road taps (seeded LCG) -- start = random settlement, target = random passable cell
  let s = 12345; const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296; let ok = 0, tot = 2000;
  const t2 = process.hrtime.bigint();
  for (let k = 0; k < tot; k++) { const a = (rnd() * nav.S) | 0, tx = rnd() * J.W, ty = rnd() * J.W, n = nav.route(nav.sx[a], nav.sy[a], tx, ty, -1, out); if (n >= 2) { ok++; h = (h * 31 + n) | 0; } }
  const tapMs = Number(process.hrtime.bigint() - t2) / 1e6;
  // crossing time: sabse lambi settlement route (corner se corner) default party (30 men, 20% mounted, din) ke speed par
  let mx = 0, ma = 0, mb = 0, sumC = 0; for (let a = 0; a < nav.S; a++) for (let b = 0; b < nav.S; b++) { if (a === b) continue; nav.route(nav.sx[a], nav.sy[a], 0, 0, b, out); sumC += nav.lastCost; if (nav.lastCost > mx) { mx = nav.lastCost; ma = a; mb = b; } }
  const sp = WorldNav.partySpeed(30, 0.2, false, 1), cross = { s: mx / sp, from: J.settlements[ma].name, to: J.settlements[mb].name, avg: sumC / (nav.S * (nav.S - 1)) / sp };
  return { cross, buildMs, pairs, fail, nan, blocked, maxPts, pairMs, tapMs, ok, tot, hash: h, avgLen: sumLen / pairs };
}
const r = run(), r2 = run();
console.log(`nav build ${r.buildMs.toFixed(1)} ms | settlements ${J.settlements.length}, edges ${J.edges.length}`);
console.log(`settlement->settlement routes: ${r.pairs - r.fail}/${r.pairs} ok, NaN ${r.nan}, blocked wp ${r.blocked}, max waypoints ${r.maxPts}, avg path ${r.avgLen.toFixed(0)} cells, ${(r.pairMs / r.pairs * 1000).toFixed(0)} us/route`);
console.log(`random off-road taps: ${r.ok}/${r.tot} routed (rest = paani/mountain/door), ${(r.tapMs / r.tot * 1000).toFixed(0)} us/tap`);
console.log(`crossing (longest route ${r.cross.from} -> ${r.cross.to}): 1x ${r.cross.s.toFixed(0)} s (${(r.cross.s / 60).toFixed(1)} min), 4x ${(r.cross.s / 4).toFixed(0)} s | avg trip 1x ${r.cross.avg.toFixed(0)} s`);
const crossOK = r.cross.s >= 180 && r.cross.s <= 260;   // target: 3-4 min (SPEED_K tune)
const det = r.hash === r2.hash; console.log('determinism (nav): ' + (det ? 'OK' : 'FAIL'));
if (!crossOK) console.log('WARN: crossing time target (3-4 min) se bahar -- world-nav.js SPEED_K tune karo');
process.exit(r.fail || r.nan || !det || r.buildMs > 200 || !crossOK ? 1 : 0);
// end of bench-nav.js
