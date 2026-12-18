/* battle-sim.js -- 4-castle battle SIMULATION (pure logic, NO Phaser / NO DOM -> Node mein bhi test ho sakta hai).
 * KYA KARTA HAI: 4 teams (castle + army) ki ladai simulate karta hai: spawn, movement, targeting, damage, morale/rout, civ abilities,
 *   weather, obstacles (trees / castle walls / river), story scenarios (time limit, relic capture, ambush, allies), castle (keep) destroy, win/lose.
 * KAISE KAAM KARTA HAI (performance design -- CLAUDE.md dekho):
 *   - Struct-of-Arrays (typed arrays) with FIXED MAXU slots + free-list  => step ke andar koi allocation nahi (GC pause nahi).
 *   - Uniform spatial hash grid (counting sort, O(n) rebuild) => "nearest enemy" ~O(k) (k = nearby units), O(n^2) kabhi nahi.
 *   - Fixed timestep 20 Hz (SIM_DT) -- renderer prev/cur positions interpolate karta hai.
 *   - Staggered retargeting ((id+tick)%6): har tick sirf 1/6 units search karte hain.
 *   - Deterministic: sirf seeded RNG (mulberry32) -- Math.random / Date.now NAHI (future online lockstep ke liye zaroori).
 *     Terrain (trees/walls/river) alag seeded RNG (this.trng) se constructor mein -- main rng ka sequence nahi chhoota.
 * PHASE 7 (naya):
 *   - ROLE_SPC (4) = civ special (War Elephant / War Chariot / Camel Rider). Stats roster[civ].special se. Group select mein "Cavalry" ke saath.
 *   - Real army composition: cfg.comp[t] = [inf, rng, cav, spc] (Campaign party se). Na ho to default share (civ special ho to 8%).
 *   - Morale per unit (mor) + ROUT (rf): mor < routT => apne qile ki taraf bhaagta hai, attack nahi; mor > routT+30 => wapas.
 *   - Civ abilities (roster.abilities): testudo, trample, fireArrows, camelSpook, longbow, bushido (params = window.ABILITY_PARAMS / cfg.abilityParams).
 *   - Weather (cfg.weather 0 Clear / 1 Rain-Mud / 2 Snow / 3 Heat): speed, charge multiplier, miss chance, range, morale regen.
 *   - Obstacles: blk[N*N] (1 tree, 2 wall, 3 water) -- units slide (O(1)), trees/walls = ranged cover. Castle palisade ring + gate gap.
 *   - Allies (cfg.allies), scenario (cfg.scenario: timeLimit/onTime, targetCmd, ambush, capture zone -> win ya Relic bell shockwave).
 *   - 16D: dir16 (0..15) bade units (cav/cmd/special) ke liye; dir (0..7) baaki ke liye.
 * Coordinates = ground tile units (float). Render side Iso.toScreen se screen par laata hai. */
(function (root) {
  'use strict';
  const ROLE_INF = 0, ROLE_RNG = 1, ROLE_CAV = 2, ROLE_CMD = 3, ROLE_SPC = 4, NR = 5;   // NR = roles per team (stat stride)
  const ST_IDLE = 0, ST_MOVE = 1, ST_ATK = 2;
  const ORDER_FOLLOW = 0, ORDER_HOLD = 1, ORDER_CHARGE = 2;
  const SIM_DT = 0.05;                 // 20 Hz -- kam karoge to CPU bachega, zyada = smoother logic
  const MAXU = 512;                    // HARD CAP units (4 teams x ~100 + commanders). Badhane se RAM/CPU badhta hai.
  const FIELD_CAP = 100;               // ek team ke max units ek saath field par
  const CELL = 2;                      // spatial-grid cell size (tiles). Chhota = zyada cells, bada = zyada items/cell
  const MAX_EV = 256, MAX_SHOT = 96;
  const KEEP_R = 1.5;                  // keep ka collision/attack radius
  const TOWER_RANGE = 7.5, KEEP_RANGE = 8.5;
  const SPAWN_EVERY = 6.0, SQUAD = 8, INITIAL_FRAC = 0.6, CMD_RESPAWN = 10;
  const TAU4 = Math.PI / 4, TAU8 = Math.PI / 8;
  // ---- formations + group select (human team; bots blob/objective, par formation flag ka DR/speed effect unpar bhi) ----
  const FORM_BLOB = 0, FORM_LINE = 1, FORM_WALL = 2, FORM_WEDGE = 3, N_FORM = 4;
  const GRP_INF = 1, GRP_RNG = 2, GRP_CAV = 4, GRP_ALL = 7;     // bitmask: bit r = role r (INF=0, RNG=1, CAV=2); SPC "Cavalry" group mein (bit 2)
  // ---- civ abilities (team bitmask) ----
  const AB_TESTUDO = 1, AB_TRAMPLE = 2, AB_FIRE = 4, AB_SPOOK = 8, AB_LONGBOW = 16, AB_BUSHIDO = 32;
  const AB_NAME = { testudo: AB_TESTUDO, trample: AB_TRAMPLE, fireArrows: AB_FIRE, camelSpook: AB_SPOOK, longbow: AB_LONGBOW, bushido: AB_BUSHIDO };
  const SPK_NONE = 0, SPK_ELE = 1, SPK_CHAR = 2, SPK_CAMEL = 3;  // special kind
  // ---- morale ----
  const MOR_START = 70, MOR_MAX = 100, ROUT_T = 20, ROUT_T_BUSHIDO = 8, ROUT_BACK = 30;   // ROUT_T badhao = jaldi bhaagenge
  const MOR_REGEN = 2.0;               // /s jab burn na ho (heat + non-desert civ = aadha)
  const MOR_ALLY_DEATH = 4, MOR_CMD_DEATH = 15, MOR_CHARGE_HIT = 10, MOR_TRAMPLE = 12, MOR_FIRE = 8, MOR_FIRE_DOT = 2;
  // ---- weather: [cavSpeed, allSpeed, chargeMul, missAdd, rangeMul, regenMul]  (0 Clear, 1 Rain/Mud, 2 Snow, 3 Heat) ----
  const WX_CLEAR = 0, WX_RAIN = 1, WX_SNOW = 2, WX_HEAT = 3;
  const WX = [[1, 1, 1.75, 0, 1, 1], [0.8, 0.95, 1.25, 0.1, 1, 1], [0.85, 0.85, 1.5, 0.05, 0.9, 0.7], [1, 0.92, 1.75, 0, 1, 1]];   // Rain: cav charge 1.75 -> 1.25 (pike/shield wall zaroori)
  const DESERT = { arab: 1, egyptian: 1, persian: 1, indian: 1 };                                                                       // heat mein inka morale regen poora
  // ---- obstacles ----
  const B_FREE = 0, B_TREE = 1, B_WALL = 2, B_WATER = 3;
  const WALL_R = 4.6, GATE_HALF = 0.95;   // palisade ring radius (tiles) + gate gap half-angle (rad ~55 deg) -- towers gap ke kinaare par
  const COVER_TREE = 0.7, COVER_WALL = 0.5;  // ranged damage multiplier jab target cover mein ho
  const MAX_TREES = 96;
  // Shieldwall: JSON abilityCatalog.shieldwallFormation params (ABILITY_PARAMS se; fallback yahan). 0.4 = ranged damage 40% kam; radius 9 tiles.
  const ISQRT = new Uint8Array(128);                           // floor(sqrt(k)) lookup: wedge rows ke liye Math.sqrt bachata hai
  for (let q = 0; q < 128; q++) ISQRT[q] = Math.floor(Math.sqrt(q));
  function rowsOf(n, W) { return ((n + W - 1) / W) | 0; }      // n units, W per row -> kitni rows (ceil)

  function mulberry32(a) {             // chhota deterministic RNG
    return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }

  class BattleSim {
    /* cfg: { seed, mapSize, army | armies[4] | comp[4][4], teams:[{civ, human}] x4, roster, weather?, terrain?, allies?, scenario?, abilityParams? } */
    constructor(cfg) {
      const n = MAXU, N = cfg.mapSize;
      this.N = N; this.cfg = cfg; this.rng = mulberry32(cfg.seed >>> 0); this.trng = mulberry32((cfg.seed ^ 0x9e3779b9) >>> 0); this.tick = 0; this.time = 0;
      this.over = false; this.winner = -1; this.hi = 0; this.endReason = '';
      const AP = cfg.abilityParams || root.ABILITY_PARAMS || {}, ap = (k, f, d) => (AP[k] && typeof AP[k][f] === 'number') ? AP[k][f] : d;
      this.P = {                                                  // ability params (JSON se; yeh numbers badlo -> ability strong/weak)
        swDR: ap('shieldwallFormation', 'rangedDamageReductionPct', 0.4), swR2: Math.pow(ap('shieldwallFormation', 'formationRadius', 9), 2),
        fireDot: ap('fireDamage', 'dotDamage', 3), fireDur: ap('fireDamage', 'dotDurationSec', 4), splash: ap('trampleSplash', 'splashPct', 0.4),
        testudoDR: 0.4, testudoSpd: 0.7, spook: 0.85, spookR2: 9, lbRange: 2.0, lbPierce: 0.4, bushInfCharge: 1.3, bushCavExtra: 0.25, fireEvery: 3 };
      // ---- per-unit SoA ----
      this.alive = new Uint8Array(n); this.team = new Uint8Array(n); this.role = new Uint8Array(n);
      this.x = new Float32Array(n); this.y = new Float32Array(n); this.px = new Float32Array(n); this.py = new Float32Array(n);
      this.hp = new Float32Array(n); this.mhp = new Float32Array(n); this.cd = new Float32Array(n);
      this.atkAnim = new Float32Array(n); this.animT = new Float32Array(n); this.chg = new Float32Array(n);
      this.dir = new Uint8Array(n); this.dir16 = new Uint8Array(n); this.state = new Uint8Array(n); this.target = new Int16Array(n).fill(-1);
      this.slot = new Uint16Array(n); this.mx = new Float32Array(n); this.my = new Float32Array(n);
      this.mor = new Float32Array(n); this.rf = new Uint8Array(n); this.burn = new Float32Array(n); this.still = new Float32Array(n); this.shotC = new Uint8Array(n);
      this.free = new Int16Array(n); this.nFree = 0;
      for (let i = n - 1; i >= 0; i--) this.free[this.nFree++] = i;     // stack: pop -> chhota id pehle
      // ---- spatial grid ----
      this.cw = Math.ceil(N / CELL); this.cellStart = new Int32Array(this.cw * this.cw + 1);
      this.cellItems = new Int16Array(n); this.cellOf = new Int16Array(n);
      // ---- events (renderer padhta hai, phir evN=0) ----
      // type 1=death(A=team,B=role) 2=keep destroyed(A=team) 3=cue(A=kind: 0 clash,1 charge,2 trample,3 fire,4 bell,5 rout horn,6 zone held,7 ambush,8 time) (B=team)
      this.evN = 0; this.evT = new Uint8Array(MAX_EV); this.evX = new Float32Array(MAX_EV); this.evY = new Float32Array(MAX_EV);
      this.evA = new Uint8Array(MAX_EV); this.evB = new Uint8Array(MAX_EV);
      this.shN = 0; this.shX0 = new Float32Array(MAX_SHOT); this.shY0 = new Float32Array(MAX_SHOT);
      this.shX1 = new Float32Array(MAX_SHOT); this.shY1 = new Float32Array(MAX_SHOT); this.shK = new Uint8Array(MAX_SHOT);   // shK: 0 arrow, 1 turret, 2 FIRE arrow
      this.clashN = 0;                                            // is tick ke melee hits (audio intensity; renderer padh ke 0 karta hai)
      // ---- stats table: (team*NR+role)*8 + [hp,atk,armor,reach,speed,cooldown,radius,aggro] ----
      this.stat = new Float32Array(4 * NR * 8);
      // ---- per-team (fixed 4) ----
      const z4 = () => new Float32Array(4); this.fx0 = z4(); this.fy0 = z4();
      this.civ = []; this.human = [false, false, false, false];
      this.keepX = z4(); this.keepY = z4(); this.keepHp = z4(); this.keepMax = z4(); this.keepArmor = z4();
      this.gateX = z4(); this.gateY = z4(); this.rallyX = z4(); this.rallyY = z4();
      this.towX = new Float32Array(8); this.towY = new Float32Array(8); this.towCd = new Float32Array(8); this.keepCd = z4();
      this.teamAlive = new Uint8Array(4).fill(1); this.rout = new Uint8Array(4);
      this.res = new Int16Array(16); this.share = new Float32Array(16); this.field = new Int16Array(4); this.spawnT = z4();   // res[t*4+k]: k 0 inf,1 rng,2 cav,3 spc
      this.ordR = new Uint8Array(16); this.selMask = new Uint8Array(4).fill(GRP_ALL); this.formation = new Uint8Array(4);
      this.hx = new Float32Array(4); this.hy = new Float32Array(4);                // commander ka heading (ground unit vector) -- formation isi se ghoomti hai
      this.rank = new Uint16Array(n); this.roleN = new Uint16Array(4 * NR);        // rank[i] = apne (formation) role mein id-order index; SPC = CAV ke saath gina jaata hai
      this._gx = 0; this._gy = 0; this._u = 0; this._v = 0;                        // scratch outputs (zero allocation)
      this.objTeam = new Int8Array(4).fill(-1); this.objX = z4(); this.objY = z4();
      this.cenX = z4(); this.cenY = z4(); this.cenN = new Int16Array(4); this.kills = new Int16Array(4); this.lost = new Int16Array(4); this.lostR = new Int16Array(16);   // lostR[t*4+k] (campaign casualties by role)
      this.cmdId = new Int16Array(4).fill(-1); this.cmdT = z4(); this.inX = z4(); this.inY = z4(); this.run = new Uint8Array(4);
      this.fx = z4(); this.fy = z4(); this.slotCtr = new Uint16Array(4);
      this.abil = new Uint8Array(4); this.spk = new Uint8Array(4); this.routT = z4(); this.regen = z4(); this.camelTeams = 0;
      this.allyMask = new Uint8Array(4); this.dormant = z4(); this.noRespawn = new Uint8Array(4); this.hollow = new Uint8Array(4);
      this.weather = (cfg.weather | 0) & 3; const W = WX[this.weather]; this.wx = W;
      this._nd2 = 0;
      // ---- obstacles (blk) + trees list (renderer yahi padhta hai) ----
      this.blk = new Uint8Array(N * N); this.hasWall = new Uint8Array(4); this.stuck = new Uint8Array(n); this.treeX = new Float32Array(MAX_TREES); this.treeY = new Float32Array(MAX_TREES); this.treeK = new Uint8Array(MAX_TREES); this.nTrees = 0;
      this.river = cfg.terrain === 'river'; this.fordN = 0; this.fordX = new Float32Array(4); this.fordY = new Float32Array(4);
      // ---- scenario (story chapters) ----
      const sc = cfg.scenario || {}; this.sc = sc; this.zoneT = 0; this.zoneDone = false; this.zoneOwner = -1; this.zoneA = 0; this.zoneB = 0; this.bellRung = false;
      this._setupAllies(cfg);
      this._setupTeams(cfg);
      this._genTerrain(cfg);
    }

    /* ------------ setup ------------ */
    _setupAllies(cfg) {
      for (let t = 0; t < 4; t++) this.allyMask[t] = 1 << t;
      const A = cfg.allies; if (!A) return;                     // allies = [[0,2], [1,3]] jaisa (groups)
      for (let g = 0; g < A.length; g++) { let m = 0; for (let k = 0; k < A[g].length; k++) m |= 1 << A[g][k]; for (let k = 0; k < A[g].length; k++) this.allyMask[A[g][k]] |= m; }
    }
    isEnemy(a, b) { return ((this.allyMask[a] >> b) & 1) === 0; }
    _setupTeams(cfg) {
      const N = this.N, m = 7.5, c = N / 2, sc = this.sc;      // castle corner margin
      // team 0 = S (player), 1 = W, 2 = N, 3 = E  (screen par neeche, left, upar, right)
      const spots = [[N - m, N - m], [m, N - m], [m, m], [N - m, m]];
      for (let t = 0; t < 4; t++) {
        const civ = cfg.teams[t].civ, R = cfg.roster[civ]; this.civ[t] = civ; this.human[t] = !!cfg.teams[t].human;
        const kx = spots[t][0], ky = spots[t][1]; this.keepX[t] = kx; this.keepY[t] = ky;
        const km = sc.keepMul ? (sc.keepMul[t] || 1) : 1;                                       // story: Hollow King ka qila mazboot (keepMul)
        this.keepMax[t] = this.keepHp[t] = R.keepHp * km; this.keepArmor[t] = R.wallArmor;
        let ux = c - kx, uy = c - ky; const ul = Math.hypot(ux, uy); ux /= ul; uy /= ul;       // keep -> map centre
        this.fx[t] = ux; this.fy[t] = uy; this.hx[t] = ux; this.hy[t] = uy; this.fx0[t] = ux; this.fy0[t] = uy;   // fx0/fy0 = gate disha (palisade routing; fx badal sakta hai)
        this.gateX[t] = kx + ux * 2.4; this.gateY[t] = ky + uy * 2.4;                          // units yahan se nikalte hain
        this.rallyX[t] = kx + ux * 6.5; this.rallyY[t] = ky + uy * 6.5;
        this.towX[t * 2] = kx + ux * 3.2 - uy * 3.4; this.towY[t * 2] = ky + uy * 3.2 + ux * 3.4;     // 2 gate towers
        this.towX[t * 2 + 1] = kx + ux * 3.2 + uy * 3.4; this.towY[t * 2 + 1] = ky + uy * 3.2 - ux * 3.4;
        // ---- abilities ----
        const AB = R.abilities || []; let ab = 0; for (let k = 0; k < AB.length; k++) ab |= AB_NAME[AB[k]] || 0; this.abil[t] = ab;
        const sp = R.special; this.spk[t] = sp ? (sp.kind === 'elephant' ? SPK_ELE : (sp.kind === 'chariot' ? SPK_CHAR : SPK_CAMEL)) : SPK_NONE;
        if (this.spk[t] === SPK_CAMEL) this.camelTeams |= 1 << t;
        this.routT[t] = (ab & AB_BUSHIDO) ? ROUT_T_BUSHIDO : ROUT_T;
        this.regen[t] = MOR_REGEN * this.wx[5] * (this.weather === WX_HEAT && !DESERT[civ] ? 0.5 : 1);
        this.hollow[t] = sc.hollowMask ? (sc.hollowMask >> t) & 1 : (sc.hollow === t ? 1 : 0);   // Hollow King ke teams (renderer dark tint)
        // ---- stats ----
        const smul = sc.statMul ? (sc.statMul[t] || 1) : 1, roles = R.roles, W = this.wx;
        for (let r = 0; r < NR; r++) {
          if (r === ROLE_CMD) continue;
          const u = r === ROLE_SPC ? (sp || roles[ROLE_CAV]) : roles[r], o = (t * NR + r) * 8, mounted = r === ROLE_CAV || r === ROLE_SPC;
          this.stat[o] = u.hp * smul; this.stat[o + 1] = u.atk * smul; this.stat[o + 2] = u.armor;
          this.stat[o + 3] = r === ROLE_RNG ? (1.5 + u.range * 1.1) * W[4] + ((ab & AB_LONGBOW) ? this.P.lbRange : 0) : (mounted ? (r === ROLE_SPC && this.spk[t] === SPK_ELE ? 1.6 : 1.25) : 1.35);
          this.stat[o + 4] = u.speed * 1.25 * W[1] * (mounted ? W[0] : 1); this.stat[o + 5] = 1 / Math.max(0.3, u.aspd);
          this.stat[o + 6] = r === ROLE_SPC ? (this.spk[t] === SPK_ELE ? 0.6 : 0.5) : (r === ROLE_CAV ? 0.4 : 0.3);    // hathi bada = zyada jagah leta hai
          this.stat[o + 7] = r === ROLE_RNG ? this.stat[o + 3] + 2.5 : (mounted ? 9 : 7);
        }
        const i0 = (t * NR) * 8, o = (t * NR + ROLE_CMD) * 8;                   // commander = strong infantry
        this.stat[o] = this.stat[i0] * 4; this.stat[o + 1] = this.stat[i0 + 1] * 1.8; this.stat[o + 2] = this.stat[i0 + 2] + 2;
        this.stat[o + 3] = 1.5; this.stat[o + 4] = 1.4 * W[1]; this.stat[o + 5] = 0.8; this.stat[o + 6] = 0.42; this.stat[o + 7] = 8;
        // ---- army composition ----
        const C4 = cfg.comp ? cfg.comp[t] : null;
        const A = C4 ? C4[0] + C4[1] + C4[2] + C4[3] : (cfg.armies ? cfg.armies[t] : cfg.army);   // Campaign: comp = party ki asli troops; armies = size only (purana)
        if (A <= 0) { this.teamAlive[t] = 0; this.keepHp[t] = 0; this.rout[t] = 1; continue; }
        const b = t * 4;
        if (C4) { this.res[b] = C4[0]; this.res[b + 1] = C4[1]; this.res[b + 2] = C4[2]; this.res[b + 3] = sp ? C4[3] : 0; if (!sp) this.res[b + 2] += C4[3]; }
        else {                                                                    // default split (koi party data nahi): special wale civ 50/27/15/8, baaki 55/28/17
          const fs = sp ? 0.08 : 0, fi = sp ? 0.50 : 0.55, fr = sp ? 0.27 : 0.28;
          this.res[b] = Math.round(A * fi); this.res[b + 1] = Math.round(A * fr); this.res[b + 3] = Math.round(A * fs); this.res[b + 2] = Math.max(0, A - this.res[b] - this.res[b + 1] - this.res[b + 3]);
        }
        const tot = this.res[b] + this.res[b + 1] + this.res[b + 2] + this.res[b + 3];
        for (let k = 0; k < 4; k++) this.share[b + k] = tot > 0 ? Math.max(0.001, this.res[b + k] / tot) : 0.25;
        this.ordR[t * 4] = this.ordR[t * 4 + 1] = this.ordR[t * 4 + 2] = ORDER_FOLLOW;
        this.spawnT[t] = SPAWN_EVERY * (0.5 + 0.1 * t);
        if (sc.formation && sc.formation[t]) this.formation[t] = sc.formation[t];   // story: bots bhi Testudo/Shieldwall mein (DR + speed effect)
        if (sc.ambush && sc.ambush.team === t) { this.dormant[t] = sc.ambush.at; continue; }   // ambush team: abhi chhupi hai (spawn baad mein)
        if (sc.targetCmd === t) this.noRespawn[t] = 1;
        this._spawnCommander(t);
        const initial = Math.round(A * INITIAL_FRAC);
        for (let k = 0; k < initial; k++) this._spawnNext(t, true);
      }
      this._pickObjectives();
    }

    /* terrain: trees (cover + block), castle palisade (block + cover, gate gap), river + fords (story ch.6). Alag RNG (trng) => main rng sequence same. */
    _genTerrain(cfg) {
      const N = this.N, c = N / 2, blk = this.blk, R = this.trng;
      if (this.river) {                                           // river: x + y = N ke saath (W <-> E diagonal), keeps ke paas zameen; 2 fords
        this.fordN = 4; const F = [-9, 9]; for (let k = 0; k < 2; k++) { this.fordX[k] = c + F[k] / 2; this.fordY[k] = c - F[k] / 2; }
        const LE = N - 25, e = LE / 2;   // LE = paani ka |x-y| limit. FIX: pehle N-18 tha => river keep ki palisade ke andar tak (units paani mein spawn). Badhao to river lambi, keep se min ~7 tile door rakho this.fordX[2] = c - e / 2 - 0.5; this.fordY[2] = c + e / 2 + 0.5; this.fordX[3] = c + e / 2 + 0.5; this.fordY[3] = c - e / 2 - 0.5;   // dono kinaare (zameen)
        for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const s = x + 0.5 + y + 0.5 - N, d = x - y; if (s * s > 2.6 || d * d >= LE * LE) continue;
          if ((d + 9) * (d + 9) <= 4 || (d - 9) * (d - 9) <= 4) continue;   // fords (3 tile chaude)
          blk[y * N + x] = B_WATER;
        }
      }
      for (let t = 0; t < 4; t++) {                               // palisade ring (sirf zinda teams)
        if (!this.teamAlive[t] && !this.dormant[t]) continue; this.hasWall[t] = 1;
        const kx = this.keepX[t], ky = this.keepY[t], fa = Math.atan2(this.fy[t], this.fx[t]);
        for (let k = 0; k < 40; k++) {
          const a = k / 40 * Math.PI * 2; let da = a - fa; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
          if (da < GATE_HALF && da > -GATE_HALF) continue;        // gate gap (towers kinaare par)
          const wx = (kx + Math.cos(a) * WALL_R) | 0, wy = (ky + Math.sin(a) * WALL_R) | 0;
          if (wx >= 0 && wy >= 0 && wx < N && wy < N) blk[wy * N + wx] = B_WALL;
        }
      }
      let placed = 0, guard = 0;                                  // trees: keeps, roads, centre se door (BattleScene pehle khud lagata tha -- ab sim se, taaki collision ho)
      while (placed < 70 && guard++ < 1500 && this.nTrees < MAX_TREES) {
        const gx = 1 + R() * (N - 2), gy = 1 + R() * (N - 2); let ok = true;
        for (let t = 0; t < 4 && ok; t++) { const dx = gx - this.keepX[t], dy = gy - this.keepY[t]; if (dx * dx + dy * dy < 100) ok = false;
          const ex = c - this.keepX[t], ey = c - this.keepY[t], l2 = ex * ex + ey * ey; let u = ((gx - this.keepX[t]) * ex + (gy - this.keepY[t]) * ey) / l2; u = Math.max(0, Math.min(1, u));
          const fx = this.keepX[t] + ex * u - gx, fy = this.keepY[t] + ey * u - gy; if (fx * fx + fy * fy < 9) ok = false; }
        if (Math.abs(gx - c) < 5 && Math.abs(gy - c) < 5) ok = false;
        const ci = (gy | 0) * N + (gx | 0); if (blk[ci]) ok = false;
        if (this.river) { const s = gx + gy - N; if (s * s < 9) ok = false; }
        if (!ok) continue;
        const r = R(), k = r < .4 ? 0 : (r < .8 ? 1 : 2);        // 0 tree_0, 1 tree_1, 2 bush (bush = sirf cover, block nahi)
        this.treeX[this.nTrees] = gx; this.treeY[this.nTrees] = gy; this.treeK[this.nTrees++] = k; if (k < 2) blk[ci] = B_TREE; placed++;
      }
    }

    _alloc(t, r, x, y) {
      if (this.nFree === 0) return -1;
      const i = this.free[--this.nFree], o = (t * NR + r) * 8;
      this.alive[i] = 1; this.team[i] = t; this.role[i] = r; this.x[i] = this.px[i] = x; this.y[i] = this.py[i] = y;
      this.hp[i] = this.mhp[i] = this.stat[o]; this.cd[i] = this.rng() * 0.5; this.atkAnim[i] = 0; this.animT[i] = this.rng();
      this.chg[i] = 0; this.state[i] = ST_IDLE; this.target[i] = -1; this.slot[i] = this.slotCtr[t]++ & 127;
      this.mor[i] = (this.abil[t] & AB_BUSHIDO) ? MOR_START + 10 : MOR_START; this.rf[i] = 0; this.burn[i] = 0; this.still[i] = 0; this.shotC[i] = 0;
      this._setDir(i, this.fx[t], this.fy[t]);
      if (i >= this.hi) this.hi = i + 1;
      this.field[t]++;
      return i;
    }
    _spawnCommander(t) {
      const i = this._alloc(t, ROLE_CMD, this.gateX[t], this.gateY[t]);
      this.cmdId[t] = i; this.cmdT[t] = 0;
    }
    /* reserves se agla unit (jis role ka share sabse zyada bacha hai) gate par spawn. share = asli composition se. */
    _spawnNext(t, initial) {
      const b = t * 4, R = this.res;
      if (R[b] + R[b + 1] + R[b + 2] + R[b + 3] <= 0 || this.field[t] >= FIELD_CAP) return false;
      let k = -1, bs = -1;
      for (let q = 0; q < 4; q++) if (R[b + q] > 0) { const s = R[b + q] / this.share[b + q]; if (s > bs) { bs = s; k = q; } }
      const r = k === 3 ? ROLE_SPC : k;
      const jx = (this.rng() - .5) * 5, jy = (this.rng() - .5) * 5, px = -this.fy[t], py = this.fx[t];   // gate ke samne chaudi line
      const kk = initial ? 1.5 + this.rng() * 3 : 0;
      const id = this._alloc(t, r, this.gateX[t] + this.fx[t] * kk + px * jx * .6 + jy * .1, this.gateY[t] + this.fy[t] * kk + py * jx * .6);
      if (id < 0) return false;
      R[b + k]--; return true;
    }

    /* ------------ helpers ------------ */
    _setDir(i, dx, dy) {                                    // ground vector -> 8-dir (dir) + 16-dir (dir16) sprite index (0=S, clockwise via E)
      if (dx * dx + dy * dy < 1e-6) return;
      const a = TAU4 - Math.atan2(dy, dx), q = Math.round(a / TAU4), q16 = Math.round(a / TAU8);
      this.dir[i] = ((q % 8) + 8) % 8; this.dir16[i] = ((q16 % 16) + 16) % 16;
    }
    _ev(type, x, y, a, b) {
      const n = this.evN; if (n >= MAX_EV) return;
      this.evT[n] = type; this.evX[n] = x; this.evY[n] = y; this.evA[n] = a; this.evB[n] = b; this.evN = n + 1;
    }
    _shot(x0, y0, x1, y1, k) {
      const n = this.shN; if (n >= MAX_SHOT) return;
      this.shX0[n] = x0; this.shY0[n] = y0; this.shX1[n] = x1; this.shY1[n] = y1; this.shK[n] = k; this.shN = n + 1;
    }
    _kill(i, by) {
      const t = this.team[i], r = this.role[i];
      this.alive[i] = 0; this.field[t]--; this.lost[t]++; if (r !== ROLE_CMD) this.lostR[t * 4 + (r === ROLE_SPC ? 3 : r)]++;
      if (by >= 0) this.kills[this.team[by]]++;
      this._ev(1, this.x[i], this.y[i], t, r);
      if (this.cmdId[t] === i) {                            // commander gira: poori team ka morale -15 (O(hi), sirf is event par)
        this.cmdId[t] = -1; this.cmdT[t] = this.noRespawn[t] ? 1e9 : CMD_RESPAWN;
        for (let j = 0; j < this.hi; j++) if (this.alive[j] && this.team[j] === t) this.mor[j] -= MOR_CMD_DEATH;
      } else this._moraleAround(this.x[i], this.y[i], t, MOR_ALLY_DEATH);   // paas ke saathi ghabraate hain (<=10 checks)
      this.target[i] = -1; this.free[this.nFree++] = i;
      let h = this.hi; while (h > 0 && !this.alive[h - 1]) h--; this.hi = h;
    }
    /* (x,y) ke 3x3 cells mein team t (ya uske allies) ke units ka morale -amt (max 10 units) -- O(k) */
    _moraleAround(x, y, t, amt) {
      const cw = this.cw, cs = this.cellStart, ci = this.cellItems, am = this.allyMask[t]; let cx = (x / CELL) | 0, cy = (y / CELL) | 0, cnt = 0;
      if (cx >= cw) cx = cw - 1; if (cy >= cw) cy = cw - 1;
      for (let yy = cy - 1; yy <= cy + 1; yy++) { if (yy < 0 || yy >= cw) continue;
        for (let xx = cx - 1; xx <= cx + 1; xx++) { if (xx < 0 || xx >= cw) continue; const c = yy * cw + xx;
          for (let k = cs[c], e = cs[c + 1]; k < e && cnt < 10; k++) { const j = ci[k]; if (!this.alive[j] || !((am >> this.team[j]) & 1)) continue; this.mor[j] -= amt; cnt++; } } }
    }
    _damageKeep(k, dmg) {
      if (!this.teamAlive[k]) return;
      this.keepHp[k] -= dmg;
      if (this.keepHp[k] <= 0) {
        this.keepHp[k] = 0; this.teamAlive[k] = 0; this.rout[k] = 1; this.res[k * 4] = this.res[k * 4 + 1] = this.res[k * 4 + 2] = this.res[k * 4 + 3] = 0;
        this._ev(2, this.keepX[k], this.keepY[k], k, 0);
      }
    }
    blocked(x, y) { const N = this.N, cx = x | 0, cy = y | 0; return cx < 0 || cy < 0 || cx >= N || cy >= N ? false : this.blk[cy * N + cx] !== B_FREE; }
    /* cover: target ke 4 padosi cells mein tree/wall => ranged damage kam. Qile ke andar (ring) aur shooter bahar => wall cover. O(1). */
    _cover(j, sx, sy) {
      const N = this.N, x = this.x[j] | 0, y = this.y[j] | 0, B = this.blk, t = this.team[j];
      const kx = this.keepX[t], ky = this.keepY[t], dx = this.x[j] - kx, dy = this.y[j] - ky, ex = sx - kx, ey = sy - ky, r2 = (WALL_R + 0.6) * (WALL_R + 0.6);
      if (this.teamAlive[t] && dx * dx + dy * dy < r2 && ex * ex + ey * ey > r2) return COVER_WALL;      // apni palisade ke peeche
      const a0 = x > 0 ? B[y * N + x - 1] : 0, a1 = x < N - 1 ? B[y * N + x + 1] : 0, a2 = y > 0 ? B[(y - 1) * N + x] : 0, a3 = y < N - 1 ? B[(y + 1) * N + x] : 0;
      return (a0 === B_TREE || a0 === B_WALL || a1 === B_TREE || a1 === B_WALL || a2 === B_TREE || a2 === B_WALL || a3 === B_TREE || a3 === B_WALL) ? COVER_TREE : 1;   // paani = cover nahi
    }

    /* ------------ spatial grid (counting sort) ------------ */
    _rebuildGrid() {
      const cs = this.cellStart, cw = this.cw, ci = this.cellItems, co = this.cellOf, hi = this.hi, mx = cw - 1;
      cs.fill(0);
      for (let i = 0; i < hi; i++) {
        if (!this.alive[i]) { co[i] = -1; continue; }
        let cx = (this.x[i] / CELL) | 0, cy = (this.y[i] / CELL) | 0;
        if (cx > mx) cx = mx; if (cy > mx) cy = mx; if (cx < 0) cx = 0; if (cy < 0) cy = 0;
        const c = cy * cw + cx; co[i] = c; cs[c + 1]++;
      }
      for (let c = 0; c < cw * cw; c++) cs[c + 1] += cs[c];
      for (let i = 0; i < hi; i++) { const c = co[i]; if (c >= 0) ci[cs[c]++] = i; }
      for (let c = cw * cw; c > 0; c--) cs[c] = cs[c - 1]; cs[0] = 0;        // cs[c]..cs[c+1] = cell c ke items
    }
    /* (x,y) ke paas team t ka nearest DUSHMAN unit within R (allies skip); role >= 0 ho to sirf wahi role. id return, distance^2 -> this._nd2 */
    _nearestEnemy(x, y, t, R, role) {
      const cw = this.cw, cs = this.cellStart, ci = this.cellItems, al = this.alive, tm = this.team, X = this.x, Y = this.y, am = this.allyMask[t], rl = this.role;
      let cx0 = ((x - R) / CELL) | 0, cx1 = ((x + R) / CELL) | 0, cy0 = ((y - R) / CELL) | 0, cy1 = ((y + R) / CELL) | 0;
      if (cx0 < 0) cx0 = 0; if (cy0 < 0) cy0 = 0; if (cx1 >= cw) cx1 = cw - 1; if (cy1 >= cw) cy1 = cw - 1;
      let best = -1, bd = R * R;
      for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
        const c = cy * cw + cx;
        for (let k = cs[c], e = cs[c + 1]; k < e; k++) {
          const j = ci[k]; if (!al[j] || ((am >> tm[j]) & 1)) continue;
          if (role !== undefined && role >= 0 && rl[j] !== role) continue;
          const dx = X[j] - x, dy = Y[j] - y, d2 = dx * dx + dy * dy;
          if (d2 < bd) { bd = d2; best = j; }
        }
      }
      this._nd2 = bd; return best;
    }

    /* ------------ team-level AI (har ~5 s) ------------ */
    _pickObjectives() {
      for (let t = 0; t < 4; t++) {
        if (!this.teamAlive[t]) continue;
        let best = -1, bs = 1e9;
        for (let k = 0; k < 4; k++) {
          if (!this.isEnemy(t, k) || !this.teamAlive[k] || this.dormant[k] > 0) continue;
          const d = Math.hypot(this.keepX[k] - this.cenX[t] || 0, this.keepY[k] - this.cenY[t] || 0) + (this.keepHp[k] / this.keepMax[k]) * 8 + this.rng() * 7;   // rng = tie-break
          if (d < bs) { bs = d; best = k; }
        }
        this.objTeam[t] = best;
        if (best >= 0) { this.objX[t] = this.keepX[best] + this.fx[best] * 3; this.objY[t] = this.keepY[best] + this.fy[best] * 3; }
        if (this.sc.capture && !this.zoneDone && !this.human[t]) { this.objX[t] = this.sc.capture.x; this.objY[t] = this.sc.capture.y; }   // story: bots bhi zone ke liye ladte hain
      }
    }

    /* ------------ one fixed step ------------ */
    step() {
      if (this.over) return;
      const dt = SIM_DT, hi = this.hi; this.tick++; this.time += dt;
      const al = this.alive, X = this.x, Y = this.y;
      for (let i = 0; i < hi; i++) if (al[i]) { this.px[i] = X[i]; this.py[i] = Y[i]; }
      this._rebuildGrid();
      for (let t = 0; t < 4; t++) { this.cenX[t] = 0; this.cenY[t] = 0; this.cenN[t] = 0; }
      this.roleN.fill(0);
      // ek hi O(n) pass: centroid + role-rank (id order = deterministic). SPC = CAV ke saath (formation slots)
      for (let i = 0; i < hi; i++) if (al[i]) { const t = this.team[i], r = this.role[i], fr = r === ROLE_SPC ? ROLE_CAV : r; this.cenX[t] += X[i]; this.cenY[t] += Y[i]; this.cenN[t]++; this.rank[i] = this.roleN[t * NR + fr]++; }
      for (let t = 0; t < 4; t++) if (this.cenN[t]) { this.cenX[t] /= this.cenN[t]; this.cenY[t] /= this.cenN[t]; } else { this.cenX[t] = this.keepX[t]; this.cenY[t] = this.keepY[t]; }
      for (let t = 0; t < 4; t++) if (this.human[t] && this.cmdId[t] >= 0 && (this.inX[t] !== 0 || this.inY[t] !== 0)) {
        let hx = this.hx[t] + (this.inX[t] - this.hx[t]) * 0.25, hy = this.hy[t] + (this.inY[t] - this.hy[t]) * 0.25; const hl = Math.sqrt(hx * hx + hy * hy);
        if (hl < 1e-3) { hx = this.inX[t]; hy = this.inY[t]; } else { hx /= hl; hy /= hl; }
        this.hx[t] = hx; this.hy[t] = hy;
      }
      if (this.tick % 100 === 1) this._pickObjectives();
      for (let i = 0; i < hi; i++) if (al[i]) this._act(i, dt);
      this._moveAndSeparate(dt);
      this._turrets(dt);
      this._spawning(dt);
      if (this.tick % 10 === 0) this._scenario(0.5);
      this._checkEnd();
    }

    _act(i, dt) {
      const t = this.team[i], r = this.role[i], so = (t * NR + r) * 8, st = this.stat;
      if (this.cd[i] > 0) this.cd[i] -= dt;
      if (this.atkAnim[i] > 0) this.atkAnim[i] -= dt;
      if (this.rout[t]) { this.hp[i] -= 30 * dt; if (this.hp[i] <= 0) { this._kill(i, -1); return; } }
      // ---- burn (fire arrows) + morale ----
      if (this.burn[i] > 0) { this.burn[i] -= dt; this.hp[i] -= this.P.fireDot * dt; this.mor[i] -= MOR_FIRE_DOT * dt; if (this.hp[i] <= 0) { this._kill(i, -1); return; } }
      else if (this.mor[i] < MOR_START) this.mor[i] += this.regen[t] * dt * (this.rf[i] ? 2 : 1);
      if (this.mor[i] > MOR_MAX) this.mor[i] = MOR_MAX; else if (this.mor[i] < 0) this.mor[i] = 0;
      if (r !== ROLE_CMD) {
        if (!this.rf[i] && this.mor[i] < this.routT[t]) { this.rf[i] = 1; this.target[i] = -1; }
        else if (this.rf[i] && this.mor[i] > this.routT[t] + ROUT_BACK) this.rf[i] = 0;
      }
      let speed = st[so + 4]; const reach = st[so + 3], rad = st[so + 6];
      if (r === ROLE_INF && this.formation[t] === FORM_WALL && (this.abil[t] & AB_TESTUDO)) speed *= this.P.testudoSpd;   // Testudo: -30% speed
      this.mx[i] = 0; this.my[i] = 0;
      if (this.rf[i]) {                                                            // ROUT: apne gate ki taraf bhaago, attack nahi
        const dx = this.gateX[t] - this.x[i], dy = this.gateY[t] - this.y[i], d2 = dx * dx + dy * dy;
        if (d2 > 0.5) { const d = Math.sqrt(d2), s = Math.min(speed * 1.15 * dt, d); this.mx[i] = dx / d * s; this.my[i] = dy / d * s; this._setDir(i, dx, dy); this.state[i] = ST_MOVE; this.animT[i] += dt * 1.8; this.still[i] = 0; }
        else { this._idle(i); this.mor[i] += this.regen[t] * 2 * dt; }
        return;
      }
      const isHumanCmd = r === ROLE_CMD && this.human[t];
      const humanTeam = this.human[t], cid = this.cmdId[t];
      const ogr = r === ROLE_SPC ? ROLE_CAV : r;                                   // special = cavalry group ka order
      let order = ORDER_CHARGE;                                                    // bots + (commander dead) = aggressive
      if (humanTeam && cid >= 0 && r !== ROLE_CMD) order = this.ordR[t * 4 + ogr];
      const cx = cid >= 0 ? this.x[cid] : this.cenX[t], cy = cid >= 0 ? this.y[cid] : this.cenY[t];
      let tgt = this.target[i];
      if (tgt >= 0 && (!this.alive[tgt] || !this.isEnemy(t, this.team[tgt]))) tgt = -1;
      if (tgt <= -2 && !this.teamAlive[-2 - tgt]) tgt = -1;
      // ---- target acquire (staggered) ----
      if (tgt === -1 || ((i + this.tick) % 6) === 0) {
        let aggro = st[so + 7];
        if (order === ORDER_HOLD) aggro = reach + 1.5; else if (order === ORDER_CHARGE && r !== ROLE_CMD) aggro = Math.max(aggro, 12);
        const e = this._nearestEnemy(this.x[i], this.y[i], t, aggro, -1), ed2 = this._nd2;
        let ok = e >= 0;
        if (ok && order === ORDER_FOLLOW && !isHumanCmd && humanTeam) {            // leash: commander se 12 tiles tak
          const dx = this.x[e] - cx, dy = this.y[e] - cy; if (dx * dx + dy * dy > 144) ok = false;
        }
        let kt = -1;                                                               // reach ke andar koi enemy keep?
        for (let k = 0; k < 4; k++) if (this.isEnemy(t, k) && this.teamAlive[k]) {
          const dx = this.keepX[k] - this.x[i], dy = this.keepY[k] - this.y[i], rr = reach + KEEP_R + rad;
          if (dx * dx + dy * dy <= rr * rr) { kt = k; break; }
        }
        const near = (reach + 1) * (reach + 1);
        if (ok && (kt < 0 || ed2 <= near)) tgt = e; else if (kt >= 0) tgt = -2 - kt; else tgt = ok ? e : -1;
      }
      this.target[i] = tgt;
      // ---- act on target ----
      let moved = false, gx = 0, gy = 0, haveGoal = false, spd = speed;
      if (isHumanCmd) {
        const ix = this.inX[t], iy = this.inY[t];
        if (ix !== 0 || iy !== 0) {
          spd = speed * (this.run[t] ? 1.45 : 1); this.mx[i] = ix * spd * dt; this.my[i] = iy * spd * dt;
          this._setDir(i, ix, iy); moved = true;
        }
      }
      if (tgt !== -1) {
        let tx, ty, rr;
        if (tgt >= 0) { tx = this.x[tgt]; ty = this.y[tgt]; rr = reach + rad + this.stat[(this.team[tgt] * NR + this.role[tgt]) * 8 + 6]; }
        else { const k = -2 - tgt; tx = this.keepX[k]; ty = this.keepY[k]; rr = reach + rad + KEEP_R; }
        const dx = tx - this.x[i], dy = ty - this.y[i], d = Math.sqrt(dx * dx + dy * dy);
        if (d <= rr) {                                                           // attack range ke andar
          this.state[i] = ST_ATK; if (!moved) this._setDir(i, dx, dy);
          this.still[i] += dt;
          if (this.cd[i] <= 0) this._attack(i, tgt, so);
          return;
        }
        if (!isHumanCmd) {
          if (order === ORDER_HOLD) { this.target[i] = -1; tgt = -1; }            // hold: peecha nahi bhagna
          else { gx = tx; gy = ty; haveGoal = true; }
        }
      }
      if (!haveGoal && !isHumanCmd) {
        // ---- default movement ----
        const sl = this.slot[i], ang = sl * 2.39996, rad2 = 1.3 + 0.5 * Math.sqrt(sl);
        if (humanTeam) {
          if (order === ORDER_HOLD) { this.still[i] += dt; return this._idle(i); }
          if (order === ORDER_CHARGE && cid < 0) { gx = this.objX[t]; gy = this.objY[t]; }
          else if (order === ORDER_FOLLOW && r !== ROLE_CMD && this.formation[t] !== FORM_BLOB) {   // Line/Wall/Wedge: slot function (O(1)), sirf Follow mein
            this._formSlot(t, ogr, this.rank[i], cx, cy); gx = this._gx; gy = this._gy;
          }
          else { gx = cx + Math.cos(ang) * rad2; gy = cy + Math.sin(ang) * rad2; }
          if (order === ORDER_CHARGE && cid >= 0) { const o = this.objTeam[t]; if (o >= 0) { gx = this.objX[t] + Math.cos(ang) * rad2; gy = this.objY[t] + Math.sin(ang) * rad2; } }
        } else {
          const dcx = this.x[i] - cx, dcy = this.y[i] - cy;
          if (r !== ROLE_CMD && cid >= 0 && dcx * dcx + dcy * dcy > 196) { gx = cx; gy = cy; }        // commander se door -> wapas
          else { gx = this.objX[t] + Math.cos(ang) * rad2; gy = this.objY[t] + Math.sin(ang) * rad2; }
        }
        haveGoal = true;
      }
      if (haveGoal && !isHumanCmd) {
        if (this.river) this._fordGoal(i, gx, gy); else { this._gx = gx; this._gy = gy; }   // river paar karna ho to nazdeeki ford ki taraf
        this._wallGoal(i, this._gx, this._gy);                                       // palisade: gate se andar/bahar, deewar ke gird ghoomo (FIX: units deewar mein atak jaate the)
        gx = this._gx; gy = this._gy;
        if (this.stuck[i]) { this.stuck[i]--; const ddx = gx - this.x[i], ddy = gy - this.y[i], sd = (i & 1) ? 1 : -1; gx = this.x[i] + ddx * 0.34 - ddy * sd * 0.94; gy = this.y[i] + ddy * 0.34 + ddx * sd * 0.94; }   // atka hua: ~70 deg side-step (tree/kona)
        const dx = gx - this.x[i], dy = gy - this.y[i], d2 = dx * dx + dy * dy;
        if (d2 > 0.09) {
          const d = Math.sqrt(d2), s = Math.min(spd * dt, d);
          this.mx[i] = dx / d * s; this.my[i] = dy / d * s; this._setDir(i, dx, dy); moved = true;
          this.chg[i] += s;                                                      // charge distance (cav/spc: 4 tiles, bushido inf: 3 tiles)
        } else { this.still[i] += dt; return this._idle(i); }
      }
      if (moved) { this.state[i] = ST_MOVE; this.animT[i] += dt * 1.6; this.still[i] = 0; } else { this.still[i] += dt; this._idle(i); }
    }
    _idle(i) { this.state[i] = ST_IDLE; this.chg[i] = 0; }
    /* river: agar goal doosri taraf hai aur unit ford par nahi, to nazdeeki crossing (ford/kinaara) goal banao. O(4). Output this._gx/_gy */
    _fordGoal(i, gx, gy) {
      const N = this.N, x = this.x[i], y = this.y[i], s0 = x + y - N, s1 = gx + gy - N;
      this._gx = gx; this._gy = gy; if (s0 * s1 >= 0) return;                    // dono ek hi taraf => seedha
      let best = -1, bd = 1e9;
      for (let k = 0; k < this.fordN; k++) { const dx = this.fordX[k] - x, dy = this.fordY[k] - y, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = k; } }
      if (best < 0 || bd < 1.2) return;                                          // ford par hi hai => seedha goal
      this._gx = this.fordX[best]; this._gy = this.fordY[best];
    }

    /* palisade routing, O(4): unit andar + goal bahar (ya ulta) aur gate ki disha mein nahi => pehle gate ke bahar wala point. Dono bahar par seedhi line ring ko kaatti hai
     * => ring ke kinaare (tangent) wala waypoint. WALL_R/GATE_HALF badle to yeh khud adjust hota hai. */
    _wallGoal(i, gx, gy) {
      const x = this.x[i], y = this.y[i], Ro = WALL_R + 0.4, Ri = WALL_R - 0.4, cg = Math.cos(GATE_HALF * 0.7);
      for (let k = 0; k < 4; k++) {
        if (!this.hasWall[k]) continue; const kx = this.keepX[k], ky = this.keepY[k], ux = x - kx, uy = y - ky, u2 = ux * ux + uy * uy, vx = gx - kx, vy = gy - ky, v2 = vx * vx + vy * vy;
        if (u2 > 144 && v2 > 144) continue;                                        // dono door (12 tile) => is keep se matlab nahi
        const fx = this.fx0[k], fy = this.fy0[k], ul = Math.sqrt(u2) || 1e-3, inCone = (ux * fx + uy * fy) / ul > cg, ox = kx + fx * (WALL_R + 1.6), oy = ky + fy * (WALL_R + 1.6);
        if (u2 < Ri * Ri && v2 > Ro * Ro) { if (!inCone || u2 < 9) { this._gx = ox; this._gy = oy; return; } continue; }   // andar se bahar: gate se
        if (u2 > Ro * Ro && v2 < Ri * Ri) { if (!inCone) { this._gx = ox; this._gy = oy; return; } continue; }                 // bahar se andar: pehle gate ke saamne
        if (u2 > Ro * Ro && v2 > Ro * Ro) {                                        // dono bahar: segment ring ko kaatta hai?
          const sx = gx - x, sy = gy - y, s2 = sx * sx + sy * sy; if (s2 < 1e-4) continue; let tt = -(ux * sx + uy * sy) / s2; if (tt <= 0 || tt >= 1) continue;
          const cx = ux + sx * tt, cy = uy + sy * tt, c2 = cx * cx + cy * cy; if (c2 >= Ro * Ro) continue;
          const cl = Math.sqrt(c2), nx = cl > 1e-3 ? cx / cl : -sy / Math.sqrt(s2), ny = cl > 1e-3 ? cy / cl : sx / Math.sqrt(s2);
          this._gx = kx + nx * (WALL_R + 1.8); this._gy = ky + ny * (WALL_R + 1.8); return;
        }
      }
    }

    /* ------------ formations: sirf slot function badalta hai, har unit ke liye O(1), koi loop/allocation nahi ------------ */
    _rowSlot(k, n, W, sp, u0, rs) {
      const row = (k / W) | 0, left = n - row * W, len = left < W ? left : W;
      this._v = ((k - row * W) - (len - 1) * 0.5) * sp; this._u = u0 - row * rs;
    }
    _formSlot(t, r, k, cx, cy) {                            // (team, role (SPC->CAV), role-rank, commander pos) -> goal in this._gx/_gy
      const f = this.formation[t], b = t * NR, nI = this.roleN[b], nA = this.roleN[b + 1], nC = this.roleN[b + 2];
      const side = (k & 1) ? 1 : -1, j = k >> 1;
      if (f === FORM_LINE) {
        const uA = 2.2 - rowsOf(nI, 24) * 0.8 - 0.5;
        if (r === ROLE_INF) this._rowSlot(k, nI, 24, 0.8, 2.2, 0.8);
        else if (r === ROLE_RNG) this._rowSlot(k, nA, 24, 0.8, uA, 0.8);
        else this._rowSlot(k, nC, 12, 1.0, uA - rowsOf(nA, 24) * 0.8 - 0.8, 0.9);
      } else if (f === FORM_WALL) {
        if (r === ROLE_INF) this._rowSlot(k, nI, 20, 0.7, 2.6, 0.7);
        else if (r === ROLE_RNG) this._rowSlot(k, nA, 14, 0.85, 2.6 - rowsOf(nI, 20) * 0.7 - 0.6, 0.85);
        else {
          const half = (Math.min(20, nI) - 1) * 0.35;
          this._v = side * ((half > 0 ? half : 0) + 1.4 + ((j / 6) | 0) * 0.9); this._u = 2.6 - (j % 6) * 0.9;
        }
      } else {
        const dep = ISQRT[nI > 1 ? (nI > 128 ? 127 : nI - 1) : 0];
        if (r === ROLE_INF) { const q = ISQRT[k > 127 ? 127 : k]; this._u = 3.2 - q * 0.75; this._v = ((k - q * q) - q) * 0.75; }
        else if (r === ROLE_RNG) this._rowSlot(k, nA, 9, 0.85, 3.2 - (dep + 1) * 0.75 - 0.3, 0.85);
        else { this._v = side * (dep * 0.75 + 1.0); this._u = 3.2 - dep * 0.75 - j * 0.95; }
      }
      const hx = this.hx[t], hy = this.hy[t];
      this._gx = cx + hx * this._u - hy * this._v; this._gy = cy + hy * this._u + hx * this._v;
    }
    /* Shieldwall (sab civs) + TESTUDO (Roman): ranged damage multiplier for unit j hit from (sx,sy). O(1). */
    _shieldMit(j, sx, sy) {
      const tm = this.team[j];
      if (this.formation[tm] !== FORM_WALL || this.role[j] !== ROLE_INF) return 1;
      const c = this.cmdId[tm]; if (c < 0) return 1;         // commander gira = wall toot gayi
      const dx = this.x[j] - this.x[c], dy = this.y[j] - this.y[c];
      if (dx * dx + dy * dy > this.P.swR2) return 1;
      let m = 1 - this.P.swDR;
      if (this.abil[tm] & AB_TESTUDO) {                     // Testudo: SAMNE (heading ki taraf) se aaye teer par +40% aur bachaav
        const fx = sx - this.x[j], fy = sy - this.y[j];
        if (fx * this.hx[tm] + fy * this.hy[tm] > 0) m *= 1 - this.P.testudoDR;
      }
      return m;
    }

    _attack(i, tgt, so) {
      const st = this.stat, r = this.role[i], t = this.team[i], P = this.P, ab = this.abil[t];
      this.cd[i] = st[so + 5]; this.atkAnim[i] = 0.3; let atk = st[so + 1];
      if (tgt >= 0) {
        const tt = this.team[tgt], to = (tt * NR + this.role[tgt]) * 8;
        let arm = st[to + 2];
        if (r === ROLE_RNG && (ab & AB_LONGBOW) && this.still[i] > 1.0) arm *= P.lbPierce;      // Longbow: khade hokar = armor pierce
        if ((r === ROLE_CAV || (r === ROLE_SPC && this.spk[t] !== SPK_CAMEL)) && this.camelTeams && this._spooked(i)) atk *= P.spook;   // Camel spook: -15% cav atk
        let dmg = Math.max(1, atk - arm);
        if (r === ROLE_RNG) {
          const fire = (ab & AB_FIRE) && (++this.shotC[i] % P.fireEvery) === 0;
          this._shot(this.x[i], this.y[i], this.x[tgt], this.y[tgt], fire ? 2 : 0);
          if (this.rng() < 0.15 + this.wx[3]) return;                                // 15% miss (+ barish/barf)
          dmg *= this._shieldMit(tgt, this.x[i], this.y[i]) * this._cover(tgt, this.x[i], this.y[i]);
          if (fire) { this.burn[tgt] = P.fireDur; this.mor[tgt] -= MOR_FIRE; if (this.clashN < 255) this._evCue(3, tgt, t); }
        } else {
          const cm = this.wx[2] + ((ab & AB_BUSHIDO) ? P.bushCavExtra : 0);
          if ((r === ROLE_CAV || r === ROLE_SPC) && this.chg[i] >= 4) {          // charge (barish mein 1.25x)
            dmg *= cm; this.chg[i] = 0; this.mor[tgt] -= MOR_CHARGE_HIT; this._evCue(1, tgt, t);
            if (ab & AB_TRAMPLE) this._moraleAround(this.x[tgt], this.y[tgt], tt, MOR_TRAMPLE * 0.6);   // heavy charge = morale shock
          } else if (r === ROLE_INF && (ab & AB_BUSHIDO) && this.chg[i] >= 3) { dmg *= P.bushInfCharge; this.chg[i] = 0; }
          if (r === ROLE_SPC && (this.spk[t] === SPK_ELE || this.spk[t] === SPK_CHAR)) this._trample(i, tgt, dmg);
          this.clashN++;
        }
        this.hp[tgt] -= dmg;
        if (this.hp[tgt] <= 0) this._kill(tgt, i);
      } else {
        const k = -2 - tgt; let dmg = Math.max(2, atk - this.keepArmor[k]); if (r === ROLE_CAV) dmg *= 0.6; else if (r === ROLE_SPC && this.spk[t] === SPK_ELE) dmg *= 1.6;   // hathi qile ka darwaza todta hai
        if (r === ROLE_RNG) this._shot(this.x[i], this.y[i], this.keepX[k], this.keepY[k], 0);
        this._damageKeep(k, dmg);
      }
    }
    _evCue(kind, j, t) { if (this.evN < MAX_EV - 32) this._ev(3, this.x[j], this.y[j], kind, t); }   // cue events ke liye 32 slot death/keep ke liye bache rehte hain
    /* camel spook: attacker i (cav) ke 3 tiles mein dushman camel? O(k), sirf cav attack par */
    _spooked(i) {
      const t = this.team[i]; let any = 0; for (let k = 0; k < 4; k++) if (((this.camelTeams >> k) & 1) && this.isEnemy(t, k)) any = 1;
      if (!any) return false;
      const e = this._nearestEnemy(this.x[i], this.y[i], t, 3, ROLE_SPC); return e >= 0 && this.spk[this.team[e]] === SPK_CAMEL;
    }
    /* TRAMPLE: hathi/chariot ka hit target ke paas (1.3 tile) ke dushmanon ko splash (40%) + knockback 0.5 tile + morale -12. <=6 units. */
    _trample(i, tgt, dmg) {
      const cw = this.cw, cs = this.cellStart, ci = this.cellItems, t = this.team[i], am = this.allyMask[t], X = this.x, Y = this.y, x = X[tgt], y = Y[tgt];
      let cx = (x / CELL) | 0, cy = (y / CELL) | 0, cnt = 0; if (cx >= cw) cx = cw - 1; if (cy >= cw) cy = cw - 1;
      const sd = dmg * this.P.splash;
      for (let yy = cy - 1; yy <= cy + 1; yy++) { if (yy < 0 || yy >= cw) continue;
        for (let xx = cx - 1; xx <= cx + 1; xx++) { if (xx < 0 || xx >= cw) continue; const c = yy * cw + xx;
          for (let k = cs[c], e = cs[c + 1]; k < e && cnt < 6; k++) {
            const j = ci[k]; if (j === tgt || !this.alive[j] || ((am >> this.team[j]) & 1)) continue;
            const dx = X[j] - x, dy = Y[j] - y, d2 = dx * dx + dy * dy; if (d2 > 1.69) continue;
            cnt++; this.mor[j] -= MOR_TRAMPLE; this.hp[j] -= sd;
            const ax = X[j] - X[i], ay = Y[j] - Y[i], al = Math.sqrt(ax * ax + ay * ay) || 1;   // attacker se door dhakka
            const kx = X[j] + ax / al * 0.5, ky = Y[j] + ay / al * 0.5; if (!this.blocked(kx, ky)) { X[j] = kx; Y[j] = ky; }   // knockback (obstacle mein nahi)
            if (this.hp[j] <= 0) this._kill(j, i);
          } } }
      if (cnt) this._evCue(2, tgt, t);
    }

    /* movement apply + separation (3x3 cells, max 10 neighbours) + obstacles (slide) + keep collision + bounds */
    _moveAndSeparate(dt) {
      const hi = this.hi, X = this.x, Y = this.y, al = this.alive, cw = this.cw, cs = this.cellStart, ci = this.cellItems, co = this.cellOf, N = this.N, B = this.blk;
      for (let i = 0; i < hi; i++) if (al[i]) { X[i] += this.mx[i]; Y[i] += this.my[i]; }
      for (let i = 0; i < hi; i++) {
        if (!al[i]) continue;
        const ri = this.stat[(this.team[i] * NR + this.role[i]) * 8 + 6]; let c = co[i], pxs = 0, pys = 0, cnt = 0;
        if (c < 0) continue;
        const cx = c % cw, cy = (c / cw) | 0;
        for (let yy = cy - 1; yy <= cy + 1 && cnt < 10; yy++) { if (yy < 0 || yy >= cw) continue;
          for (let xx = cx - 1; xx <= cx + 1 && cnt < 10; xx++) { if (xx < 0 || xx >= cw) continue;
            const cc = yy * cw + xx;
            for (let k = cs[cc], e = cs[cc + 1]; k < e && cnt < 10; k++) {
              const j = ci[k]; if (j === i || !al[j]) continue; cnt++;
              const dx = X[i] - X[j], dy = Y[i] - Y[j], d2 = dx * dx + dy * dy, rs = ri + this.stat[(this.team[j] * NR + this.role[j]) * 8 + 6];
              if (d2 < rs * rs) {
                if (d2 < 1e-6) { pxs += ((i & 1) ? .02 : -.02); pys += ((i & 2) ? .02 : -.02); continue; }
                const d = Math.sqrt(d2), o = (rs - d) * 0.5 / d; pxs += dx * o; pys += dy * o;
              }
            }
          }
        }
        const pl = Math.hypot(pxs, pys); if (pl > 0.1) { pxs *= 0.1 / pl; pys *= 0.1 / pl; }
        X[i] += pxs; Y[i] += pys;
        for (let k = 0; k < 4; k++) if (this.teamAlive[k]) {                         // keep ke andar nahi ghusna
          const dx = X[i] - this.keepX[k], dy = Y[i] - this.keepY[k], d2 = dx * dx + dy * dy, lim = KEEP_R + ri * 0.4;
          if (d2 < lim * lim) { const d = Math.sqrt(d2) || 0.001; X[i] = this.keepX[k] + dx / d * lim; Y[i] = this.keepY[k] + dy / d * lim; }
        }
        if (X[i] < .5) X[i] = .5; else if (X[i] > N - .5) X[i] = N - .5;
        if (Y[i] < .5) Y[i] = .5; else if (Y[i] > N - .5) Y[i] = N - .5;
        // OBSTACLE slide (O(1)): naya cell blocked => pehle sirf x, phir sirf y, warna purani jagah. Purani jagah bhi blocked (spawn) => chhodo.
        const nx = X[i] | 0, ny = Y[i] | 0;
        if (B[ny * N + nx] !== B_FREE) {
          const ox = this.px[i], oy = this.py[i], oxi = ox | 0, oyi = oy | 0;
          if (B[oyi * N + oxi] !== B_FREE) continue;
          if (B[oyi * N + nx] === B_FREE) { Y[i] = oy; }                               // x-slide (y wapas)
          else if (B[ny * N + oxi] === B_FREE) { X[i] = ox; }                         // y-slide
          else { X[i] = ox; Y[i] = oy; }
          if (this.stuck[i] < 6) this.stuck[i] = 14;                                   // ~0.7 s side-step mode (_act), deterministic (id parity se side)
          if (Y[i] === oy && X[i] === ox) {                                           // dono band (kona): perpendicular nudge, warna atak jaata
            const dx = this.mx[i], dy = this.my[i], s = (i & 1) ? 1 : -1, tx = ox - dy * s * 0.6, ty = oy + dx * s * 0.6;
            if (B[(ty | 0) * N + (tx | 0)] === B_FREE && tx > .5 && ty > .5 && tx < N - .5 && ty < N - .5) { X[i] = tx; Y[i] = ty; }
          }
        }
      }
    }

    _turrets(dt) {
      for (let t = 0; t < 4; t++) {
        if (!this.teamAlive[t] || this.dormant[t] > 0) continue;
        if ((this.keepCd[t] -= dt) <= 0) {
          const e = this._nearestEnemy(this.keepX[t], this.keepY[t], t, KEEP_RANGE, -1);
          if (e >= 0) { this.keepCd[t] = 1.1; this._shot(this.keepX[t], this.keepY[t], this.x[e], this.y[e], 1);
            this.hp[e] -= Math.max(1, 14 - this.stat[(this.team[e] * NR + this.role[e]) * 8 + 2]) * this._shieldMit(e, this.keepX[t], this.keepY[t]); if (this.hp[e] <= 0) this._kill(e, -1); }
          else this.keepCd[t] = 0.4;
        }
        for (let s = 0; s < 2; s++) {
          const ti = t * 2 + s; if ((this.towCd[ti] -= dt) > 0) continue;
          const e = this._nearestEnemy(this.towX[ti], this.towY[ti], t, TOWER_RANGE, -1);
          if (e >= 0) { this.towCd[ti] = 1.4; this._shot(this.towX[ti], this.towY[ti], this.x[e], this.y[e], 1);
            this.hp[e] -= Math.max(1, 9 - this.stat[(this.team[e] * NR + this.role[e]) * 8 + 2]) * this._shieldMit(e, this.towX[ti], this.towY[ti]); if (this.hp[e] <= 0) this._kill(e, -1); }
          else this.towCd[ti] = 0.5;
        }
      }
    }

    _spawning(dt) {
      for (let t = 0; t < 4; t++) {
        if (!this.teamAlive[t]) continue;
        if (this.dormant[t] > 0) {                                                  // AMBUSH: time aate hi player ke paas (flank) se nikalte hain
          if (this.time < this.dormant[t]) continue;
          this.dormant[t] = 0; const a = this.sc.ambush, c0 = this.cmdId[0];
          const ax = a.x !== undefined ? a.x : (c0 >= 0 ? this.x[c0] + 6 : this.N / 2), ay = a.y !== undefined ? a.y : (c0 >= 0 ? this.y[c0] - 6 : this.N / 2);
          this.gateX[t] = Math.max(2, Math.min(this.N - 2, ax)); this.gateY[t] = Math.max(2, Math.min(this.N - 2, ay));
          this._spawnCommander(t); const b = t * 4, tot = this.res[b] + this.res[b + 1] + this.res[b + 2] + this.res[b + 3];
          for (let k = 0; k < tot && k < FIELD_CAP; k++) if (!this._spawnNext(t, true)) break;
          this._ev(3, this.gateX[t], this.gateY[t], 7, t); this._pickObjectives(); continue;
        }
        if (this.cmdId[t] < 0 && (this.field[t] > 0 || this.res[t * 4] + this.res[t * 4 + 1] + this.res[t * 4 + 2] + this.res[t * 4 + 3] > 0) && (this.cmdT[t] -= dt) <= 0) this._spawnCommander(t);
        if ((this.spawnT[t] -= dt) <= 0) { this.spawnT[t] = SPAWN_EVERY; for (let k = 0; k < SQUAD; k++) if (!this._spawnNext(t, false)) break; }
      }
    }

    /* STORY SCENARIO (0.5 s par): capture zone (alliance units count, grid cells only), time limit. O(cells in zone). */
    _scenario(dt) {
      const sc = this.sc, Z = sc.capture;
      if (Z && !this.zoneDone) {
        const cw = this.cw, cs = this.cellStart, ci = this.cellItems, R2 = Z.r * Z.r, pm = this.allyMask[0];
        let c0x = ((Z.x - Z.r) / CELL) | 0, c1x = ((Z.x + Z.r) / CELL) | 0, c0y = ((Z.y - Z.r) / CELL) | 0, c1y = ((Z.y + Z.r) / CELL) | 0, a = 0, b = 0;
        if (c0x < 0) c0x = 0; if (c0y < 0) c0y = 0; if (c1x >= cw) c1x = cw - 1; if (c1y >= cw) c1y = cw - 1;
        for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) { const c = cy * cw + cx;
          for (let k = cs[c], e = cs[c + 1]; k < e; k++) { const j = ci[k]; if (!this.alive[j] || this.rf[j]) continue; const dx = this.x[j] - Z.x, dy = this.y[j] - Z.y; if (dx * dx + dy * dy > R2) continue; if ((pm >> this.team[j]) & 1) a++; else b++; } }
        this.zoneA = a; this.zoneB = b;
        if (a > b && a > 0) { this.zoneT += dt; this.zoneOwner = 0; } else if (b > a) { this.zoneT = Math.max(0, this.zoneT - dt * 0.5); this.zoneOwner = 1; } else this.zoneOwner = -1;
        if (this.zoneT >= Z.need) {
          this.zoneDone = true; this._ev(3, Z.x, Z.y, 6, 0);
          if (Z.bell) this.ringBell(0); else { this.over = true; this.winner = 0; this.endReason = 'zone'; }
        }
      }
      if (sc.timeLimit && this.time >= sc.timeLimit && !this.over) {
        this._ev(3, this.N / 2, this.N / 2, 8, 0);
        this.over = true; this.winner = sc.onTime === 'win' && this.teamAlive[0] ? 0 : -2; this.endReason = sc.onTime === 'win' ? 'survived' : 'time';
      }
    }
    /* RELIC OF DAWN: ghanta bajta hai -> sab dushman cavalry ROUT (morale 0), baaki dushman -35 morale. O(hi), ek baar. */
    ringBell(t) {
      if (this.bellRung) return; this.bellRung = true; const am = this.allyMask[t];
      for (let j = 0; j < this.hi; j++) { if (!this.alive[j] || ((am >> this.team[j]) & 1)) continue; const r = this.role[j];
        if (r === ROLE_CAV || r === ROLE_SPC) { this.mor[j] = 0; this.rf[j] = 1; this.target[j] = -1; } else if (r !== ROLE_CMD) this.mor[j] -= 35; }
      this._ev(3, this.N / 2, this.N / 2, 4, t);
    }

    _checkEnd() {
      if (this.over) return;
      const sc = this.sc;
      if (sc.targetCmd !== undefined && this.cmdId[sc.targetCmd] < 0 && this.dormant[sc.targetCmd] === 0 && this.time > 1) { this.over = true; this.winner = 0; this.endReason = 'target'; return; }   // chor (raider commander) gira = jeet
      let n = 0, last = -1, mask = 0;
      for (let t = 0; t < 4; t++) {
        if (this.teamAlive[t] && this.dormant[t] === 0 && this.field[t] <= 0 && this.res[t * 4] + this.res[t * 4 + 1] + this.res[t * 4 + 2] + this.res[t * 4 + 3] <= 0) { this.teamAlive[t] = 0; this.rout[t] = 1; }
        if (this.teamAlive[t]) { n++; last = t; mask |= 1 << t; }
      }
      for (let t = 0; t < 4; t++) if (this.human[t] && !this.teamAlive[t]) { this.over = true; this.winner = -2; this.endReason = 'defeat'; return; }   // player gaya = defeat
      if (n <= 1) { this.over = true; this.winner = last; this.endReason = 'conquest'; return; }
      for (let t = 0; t < 4; t++) if (((mask >> t) & 1) && (this.allyMask[t] & mask) === mask) { this.over = true; this.winner = ((this.allyMask[t] & 1) ? 0 : t); this.endReason = 'alliance'; return; }   // sirf ek alliance bachi
    }

    /* ------------ API for UI / input ------------ */
    setInput(t, dx, dy, run) {
      const l = Math.hypot(dx, dy); if (l > 0) { dx /= l; dy /= l; }
      this.inX[t] = dx; this.inY[t] = dy; this.run[t] = run ? 1 : 0;
    }
    selectGroups(t, mask) { this.selMask[t] = (mask & GRP_ALL) || GRP_ALL; }
    setOrder(t, o) { const m = this.selMask[t]; for (let r = 0; r < 3; r++) if (m & (1 << r)) this.ordR[t * 4 + r] = o; }
    selOrder(t) {
      const m = this.selMask[t]; let o = -1;
      for (let r = 0; r < 3; r++) if (m & (1 << r)) { const v = this.ordR[t * 4 + r]; if (o === -1) o = v; else if (o !== v) return -1; }
      return o;
    }
    setFormation(t, f) { this.formation[t] = f % N_FORM; }
    cycleFormation(t) { this.formation[t] = (this.formation[t] + 1) % N_FORM; }
    remaining(t) { return this.field[t] + this.res[t * 4] + this.res[t * 4 + 1] + this.res[t * 4 + 2] + this.res[t * 4 + 3]; }
    popCount() { let n = 0; for (let t = 0; t < 4; t++) n += this.field[t]; return n; }
    routCount(t) { let n = 0; for (let i = 0; i < this.hi; i++) if (this.alive[i] && this.team[i] === t && this.rf[i]) n++; return n; }   // HUD (4 Hz)
    avgMorale(t) { let s = 0, n = 0; for (let i = 0; i < this.hi; i++) if (this.alive[i] && this.team[i] === t) { s += this.mor[i]; n++; } return n ? s / n : 0; }
  }

  BattleSim.C = { ROLE_INF, ROLE_RNG, ROLE_CAV, ROLE_CMD, ROLE_SPC, NR, ST_IDLE, ST_MOVE, ST_ATK, ORDER_FOLLOW, ORDER_HOLD, ORDER_CHARGE, SIM_DT, MAXU, FIELD_CAP, KEEP_R,
    FORM_BLOB, FORM_LINE, FORM_WALL, FORM_WEDGE, N_FORM, GRP_INF, GRP_RNG, GRP_CAV, GRP_ALL, AB_TESTUDO, AB_TRAMPLE, AB_FIRE, AB_SPOOK, AB_LONGBOW, AB_BUSHIDO,
    SPK_NONE, SPK_ELE, SPK_CHAR, SPK_CAMEL, WX_CLEAR, WX_RAIN, WX_SNOW, WX_HEAT, B_FREE, B_TREE, B_WALL, B_WATER, WALL_R, WEATHER_NAMES: ['Clear', 'Autumn Rain', 'Winter Snow', 'Desert Heat'] };
  root.BattleSim = BattleSim;
  if (typeof module !== 'undefined') module.exports = { BattleSim };
})(typeof window !== 'undefined' ? window : globalThis);
// end of battle-sim.js -- tuning: stat multipliers _setupTeams mein, AI _act mein, constants upar (MOR_*, WX table, COVER_*, WALL_R). Naya role = ROLE_* + stat table + sprite row jodo.
// Update Phase 7: ROLE_SPC + real composition (cfg.comp), morale/rout, civ abilities (testudo/trample/fire/spook/longbow/bushido), weather, obstacles (trees/palisade/river+fords),
//   allies + story scenario (time limit, target commander, ambush, capture zone / Relic bell). FIX: res ab 4 per team (pehle 3) -- remaining()/keep-fall sab 4 slots saaf karte hain.
