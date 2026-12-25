/* battle-sim.js -- 4-castle battle SIMULATION (pure logic, NO Phaser / NO DOM -> Node mein bhi test ho sakta hai).
 * KYA KARTA HAI: 4 teams (castle + army) ki ladai simulate karta hai: spawn, movement, targeting, damage, castle (keep) destroy, win/lose.
 * KAISE KAAM KARTA HAI (performance design -- CLAUDE.md dekho):
 *   - Struct-of-Arrays (typed arrays) with FIXED MAXU slots + free-list  => step ke andar koi allocation nahi (GC pause nahi).
 *   - Uniform spatial hash grid (counting sort, O(n) rebuild) => "nearest enemy" ~O(k) (k = nearby units), O(n^2) kabhi nahi.
 *   - Fixed timestep 20 Hz (SIM_DT) -- renderer prev/cur positions interpolate karta hai.
 *   - Staggered retargeting ((id+tick)%6): har tick sirf 1/6 units search karte hain.
 *   - Deterministic: sirf seeded RNG (mulberry32) -- Math.random NAHI (future online lockstep ke liye zaroori).
 * Coordinates = ground tile units (float). Render side Iso.toScreen se screen par laata hai. */
(function (root) {
  'use strict';
  const ROLE_INF = 0, ROLE_RNG = 1, ROLE_CAV = 2, ROLE_CMD = 3, ROLE_SIEGE = 4, NR = 5;   // NR = roles per team (stat/roleN stride)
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
  const TAU4 = Math.PI / 4;
  // ---- formations + group select (human team only; bots ab bhi blob/objective) ----
  const FORM_BLOB = 0, FORM_LINE = 1, FORM_WALL = 2, FORM_WEDGE = 3, FORM_PIKE = 4, FORM_FEINT = 5, N_FORM = 6;
  const GRP_INF = 1, GRP_RNG = 2, GRP_CAV = 4, GRP_ALL = 7;     // bitmask: bit r = role r (INF=0, RNG=1, CAV=2) -> (1 << role)
  // ---- Ordara / My General tactical hooks (lite, pure deterministic, zero alloc) ----
  const ARCHER_AMMO = 24, CAMP_HP = 260, CAMP_R2 = 6.76, SUP_EVERY = 4.0, SUP_AMT = 8, MERGE_CD = 14;
  const WEATHER_CLEAR = 0, WEATHER_RAIN = 1, WEATHER_SNOW = 2, WEATHER_DUSK = 3;
  const WEATHER_MISS = [0.15, 0.24, 0.22, 0.20], WEATHER_SPD = [1.0, 0.94, 0.90, 0.97];
  const CRY_FURY = 0, CRY_COURAGE = 1, CRY_STEADFAST = 2, CRY_SWIFT = 3, CRY_TRUE_AIM = 4, N_CRY = 5;
  const CRY_CD = [22, 20, 24, 22, 26], CRY_DUR = [8, 0, 8, 8, 8];
  const EV_MERGE = 7, EV_CAMP_FIRE = 8, EV_CRY = 9;
  // Shieldwall ability = data/civilizations-data.json -> abilityCatalog.shieldwallFormation ke params (roster.js mein catalog nahi aata,
  // isliye yahan mirror hai -- JSON badlo to yeh do numbers bhi badlo). 0.4 = ranged damage 40% kam; 81 = commander se 9 tiles^2 ke andar.
  const SHIELDWALL_RANGED_DR = 0.4, SHIELDWALL_BIND_R2 = 81;
  // ---- Relic of Dawn (bell cart) + morale/rout (NEW): sab numbers yahin se tune karo ----
  const RELIC_HP = 450, RELIC_CAP_R2 = 12.25, RELIC_CAP_N = 3, RELIC_CAP_T = 4.0;   // capture: 3.5 tile ke andar >=3 units (dusron ke aadhe se zyada), 4 s tak
  const RELIC_HIT_R2 = 10.24, RELIC_HIT_DPS = 12, RELIC_HIT_MAX = 8;                    // dushman unit cart ke 3.2 tile andar = 12 dmg/s (max 8 units)
  const RING_CD = 16, AURA_R = 11, AURA_R2 = AURA_R * AURA_R, BUFF_T = 10, BUFF_DR = 0.2;   // bell: 16 s cooldown, 11 tile aura, 10 s defence buff (-20% damage)
  const RING_ALLY_MORALE = 25, RING_FOE_MORALE = 18, RING_FOE_CAV_MORALE = 35;       // bell: dost +25, dushman -18 (cavalry -35)
  const MORALE0 = 80, MORALE_BREAK = 18, MORALE_RECOVER = 50, MORALE_HIT_K = 60, MORALE_SHOCK = 5;                        // morale 0..100; <18 = bhaag (broken), >=50 = wapas ladne ko tayyar
  // ---- GRAND ARENA (cfg.arena): river ring + bridges, plateau, walled fortresses, blocking trees/barricades, flow-field pathing, siege engines (NEW) ----
  const T_GRASS = 0, T_WATER = 1, T_BRIDGE = 2, T_PLATEAU = 3, T_WALL = 4, T_TREE = 5, T_BARR = 6, T_RUBBLE = 7;   // terrain kinds (render + logic)
  const ENG_RAM = 0, ENG_TOWER = 1, ENG_TREB = 2, ENG_BALL = 3, MAXE = 24;                                      // siege engine types; MAXE = engines cap (all teams)
  const WALL_HP = 260, BARR_HP = 90, RING_HALF = 7, GATE_R = 2.8, RIVER_R = 14, RIVER_W = 1.25, BRIDGE_W = 1.8, PLATEAU_R = 9;
  const FAR = 32767, ENG_START = 12, ENG_EVERY = 10, ENG_FIELD_MAX = 3, PLATEAU_DMG = 1.2, PLATEAU_DEF = 0.9;
  // engine stats [hp, armor, speed(tiles/s), reach, dmg, cooldown, radius]
  const ENG = [[360, 6, 1.0, 1.9, 70, 1.6, 0.6], [440, 6, 0.8, 2.2, 0, 1.0, 0.7], [200, 3, 0.7, 17, 85, 4.0, 0.6], [150, 3, 0.7, 10, 36, 2.3, 0.5]];
  const ISQRT = new Uint8Array(128);                           // floor(sqrt(k)) lookup: wedge rows ke liye Math.sqrt bachata hai (k < 128 = FIELD_CAP se bada)
  for (let q = 0; q < 128; q++) ISQRT[q] = Math.floor(Math.sqrt(q));
  function rowsOf(n, W) { return ((n + W - 1) / W) | 0; }      // n units, W per row -> kitni rows (ceil)

  function mulberry32(a) {             // chhota deterministic RNG
    return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }

  class BattleSim {
    /* cfg: { seed, mapSize, army (units/side), teams:[{civ, human}] x4, roster } */
    constructor(cfg) {
      const n = MAXU, N = cfg.mapSize;
      this.N = N; this.cfg = cfg; this.rng = mulberry32(cfg.seed >>> 0); this.tick = 0; this.time = 0;
      this.over = false; this.winner = -1; this.hi = 0;
      // ---- per-unit SoA ----
      this.alive = new Uint8Array(n); this.team = new Uint8Array(n); this.role = new Uint8Array(n);
      this.x = new Float32Array(n); this.y = new Float32Array(n); this.px = new Float32Array(n); this.py = new Float32Array(n);
      this.hp = new Float32Array(n); this.mhp = new Float32Array(n); this.cd = new Float32Array(n);
      this.atkAnim = new Float32Array(n); this.animT = new Float32Array(n); this.chg = new Float32Array(n);
      this.dir = new Uint8Array(n); this.state = new Uint8Array(n); this.target = new Int16Array(n).fill(-1);
      this.slot = new Uint16Array(n); this.mx = new Float32Array(n); this.my = new Float32Array(n);
      this.free = new Int16Array(n); this.nFree = 0;
      for (let i = n - 1; i >= 0; i--) this.free[this.nFree++] = i;     // stack: pop -> chhota id pehle
      // ---- spatial grid ----
      this.cw = Math.ceil(N / CELL); this.cellStart = new Int32Array(this.cw * this.cw + 1);
      this.cellItems = new Int16Array(n); this.cellOf = new Int16Array(n);
      // ---- events (renderer padhta hai, phir evN=0) ----
      this.evN = 0; this.evT = new Uint8Array(MAX_EV); this.evX = new Float32Array(MAX_EV); this.evY = new Float32Array(MAX_EV);
      this.evA = new Uint8Array(MAX_EV); this.evB = new Uint8Array(MAX_EV);          // type 1=death(A=team,B=role) 2=keep destroyed(A=team)
      this.shN = 0; this.shX0 = new Float32Array(MAX_SHOT); this.shY0 = new Float32Array(MAX_SHOT);
      this.shX1 = new Float32Array(MAX_SHOT); this.shY1 = new Float32Array(MAX_SHOT); this.shK = new Uint8Array(MAX_SHOT);
      // ---- stats table: (team*4+role)*8 + [hp,atk,armor,reach,speed,cooldown,radius,aggro] ----
      this.stat = new Float32Array(4 * NR * 8);
      // ---- per-team (fixed 4) ----
      const z4 = () => new Float32Array(4);
      this.civ = []; this.human = [false, false, false, false];
      this.keepX = z4(); this.keepY = z4(); this.keepHp = z4(); this.keepMax = z4(); this.keepArmor = z4();
      this.gateX = z4(); this.gateY = z4(); this.rallyX = z4(); this.rallyY = z4();
      this.towX = new Float32Array(8); this.towY = new Float32Array(8); this.towCd = new Float32Array(8); this.keepCd = z4();
      this.teamAlive = new Uint8Array(4).fill(1); this.rout = new Uint8Array(4);
      this.res = new Int16Array(12); this.field = new Int16Array(4); this.spawnT = z4();
      // order ab PER-GROUP hai: ordR[team*4+role] (pehle team-wide this.order[t] tha -- group select ke liye badla)
      this.ordR = new Uint8Array(16); this.selMask = new Uint8Array(4).fill(GRP_ALL); this.formation = new Uint8Array(4);
      this.hx = new Float32Array(4); this.hy = new Float32Array(4);                // commander ka heading (ground unit vector) -- formation isi se ghoomti hai
      this.rank = new Uint16Array(n); this.roleN = new Uint16Array(4 * NR);            // rank[i] = apne role mein id-order index; roleN[team*4+role] = count (har tick rebuild)
      this._s = new Float64Array(8);                                              // scratch outputs: [0]=_nd2 [1]=_gx [2]=_gy [3]=_u [4]=_v. FIX (bench spike): object field mein double store = HeapNumber alloc -> GC scavenge; Float64Array mein zero alloc
      this.objTeam = new Int8Array(4).fill(-1); this.objX = z4(); this.objY = z4();
      this.cenX = z4(); this.cenY = z4(); this.cenN = new Int16Array(4); this.kills = new Int16Array(4); this.lost = new Int16Array(4);
      this.cmdId = new Int16Array(4).fill(-1); this.cmdT = z4(); this.inX = z4(); this.inY = z4(); this.run = new Uint8Array(4);
      this.fx = z4(); this.fy = z4(); this.slotCtr = new Uint16Array(4);
      // ---- morale (per unit) + relic (NEW; cfg.relic = true par hi cart aata hai -- Campaign skirmish mein off) ----
      this.morale = new Float32Array(n).fill(MORALE0); this.broken = new Uint8Array(n); this.buffT = new Float32Array(n);
      this.relOn = !!cfg.relic; this.relAlive = this.relOn ? 1 : 0; this.relX = N / 2; this.relY = N / 2; this.relHp = this.relMax = RELIC_HP;
      this.stat2 = new Int32Array(16); this.lsT = new Float32Array(4);                                      // bench/debug counters: [0..10 existing, 11=resupply, 12=cries, 13=merges, 14=campFires]
      this.relOwner = -1; this.relCand = -1; this.relProg = 0; this.relCd = 0; this.relPulse = 0; this.relCnt = new Int16Array(4);
      // ---- Ordara / My General hooks: ammo/supply camp, weather/mud, war cries, merge ----
      this.ammo = new Int16Array(n); this.campX = z4(); this.campY = z4(); this.campHp = z4(); this.campMax = z4(); this.campFire = new Uint8Array(4); this.supT = z4();
      this.weather = (cfg.weather !== undefined) ? (cfg.weather & 3) : WEATHER_CLEAR; this.mudOn = cfg.mud !== false; this.mud = new Uint8Array(this.mudOn ? N * N : 1);
      this.cryCd = new Float32Array(4 * N_CRY); this.cryT = new Float32Array(4 * N_CRY); this.mergeCd = z4(); this.aiTacT = z4(); this.tacticalAI = !!cfg.tacticalAI;
      // ---- arena terrain (cfg.arena): blk = rok (1 = band), ter = kind, wallHp/wallOwner, 5 flow fields (4 team objective + 1 human-commander), engines ----
      this.arena = !!cfg.arena; this.nTree = 0; this.treeX = new Int16Array(160); this.treeY = new Int16Array(160); this.nBarr = 0; this.barrX = new Int16Array(24); this.barrY = new Int16Array(24);
      this.blk = new Uint8Array(N * N); this.ter = new Uint8Array(N * N); this.wallHp = new Float32Array(this.arena ? N * N : 1); this.wallOwner = new Uint8Array(this.arena ? N * N : 1);
      this.fldQ = 0; this.fld = new Int16Array(this.arena ? 5 * N * N : 1); this._q = new Int16Array(this.arena ? N * N : 1); this.fldDirty = 0;
      this.wlist = [new Int16Array(260), new Int16Array(260), new Int16Array(260), new Int16Array(260)]; this.wn = new Int16Array(4);
      this.eng = new Uint8Array(n); this.engN = new Int16Array(4); this.engRes = new Int8Array(16); this.engT = new Float32Array(4); this.ekind = new Uint8Array(n); this.ecell = new Int32Array(n).fill(-1);
      this.etx = new Float32Array(n); this.ety = new Float32Array(n); this.ladder = new Int16Array(n * 6).fill(-1);
      this._setupTeams(cfg);
    }

    /* ------------ setup ------------ */
    _setupTeams(cfg) {
      const N = this.N, m = 7.5, c = N / 2;                     // castle corner margin
      // team 0 = S (player), 1 = W, 2 = N, 3 = E  (screen par neeche, left, upar, right)
      const spots = [[N - m, N - m], [m, N - m], [m, m], [N - m, m]];
      if (this.arena) this._genTerrain(spots);
      for (let t = 0; t < 4; t++) {
        const civ = cfg.teams[t].civ, R = cfg.roster[civ]; this.civ[t] = civ; this.human[t] = !!cfg.teams[t].human;
        const kx = spots[t][0], ky = spots[t][1]; this.keepX[t] = kx; this.keepY[t] = ky;
        this.keepMax[t] = this.keepHp[t] = R.keepHp; this.keepArmor[t] = R.wallArmor;
        let ux = c - kx, uy = c - ky; const ul = Math.hypot(ux, uy); ux /= ul; uy /= ul;       // keep -> map centre
        this.fx[t] = ux; this.fy[t] = uy; this.hx[t] = ux; this.hy[t] = uy;                    // shuru mein formation map-centre ki taraf facing
        this.gateX[t] = kx + ux * 2.4; this.gateY[t] = ky + uy * 2.4;                          // units yahan se nikalte hain
        this.rallyX[t] = kx + ux * 6.5; this.rallyY[t] = ky + uy * 6.5;
        this.towX[t * 2] = kx + ux * 3.2 - uy * 3.4; this.towY[t * 2] = ky + uy * 3.2 + ux * 3.4;     // 2 gate towers
        this.towX[t * 2 + 1] = kx + ux * 3.2 + uy * 3.4; this.towY[t * 2 + 1] = ky + uy * 3.2 - ux * 3.4;
        this.campX[t] = kx + ux * 4.2; this.campY[t] = ky + uy * 4.2; this.campHp[t] = this.campMax[t] = CAMP_HP; this.campFire[t] = 0; this.supT[t] = SUP_EVERY * (0.5 + 0.1 * t); this.aiTacT[t] = 6 + t * 2;
        // stats
        const roles = R.roles;
        for (let r = 0; r < 3; r++) {
          const u = roles[r], o = (t * NR + r) * 8;
          this.stat[o] = u.hp; this.stat[o + 1] = u.atk; this.stat[o + 2] = u.armor;
          this.stat[o + 3] = r === ROLE_RNG ? 1.5 + u.range * 1.1 : (r === ROLE_CAV ? 1.25 : 1.35);
          this.stat[o + 4] = u.speed * 1.25; this.stat[o + 5] = 1 / Math.max(0.3, u.aspd);
          this.stat[o + 6] = r === ROLE_CAV ? 0.4 : 0.3;
          this.stat[o + 7] = r === ROLE_RNG ? this.stat[o + 3] + 2.5 : (r === ROLE_CAV ? 9 : 7);
        }
        { const o4 = (t * NR + 4) * 8; this.stat[o4] = 150; this.stat[o4 + 1] = 0; this.stat[o4 + 2] = 6; this.stat[o4 + 3] = 2; this.stat[o4 + 4] = 0.7; this.stat[o4 + 5] = 2; this.stat[o4 + 6] = 0.6; this.stat[o4 + 7] = 0; }   // siege role base (type-wise ENG[] se overwrite)
        const i0 = (t * NR) * 8, o = (t * NR + 3) * 8;                      // commander = strong infantry
        this.stat[o] = this.stat[i0] * 4; this.stat[o + 1] = this.stat[i0 + 1] * 1.8; this.stat[o + 2] = this.stat[i0 + 2] + 2;
        this.stat[o + 3] = 1.5; this.stat[o + 4] = 1.4; this.stat[o + 5] = 0.8; this.stat[o + 6] = 0.42; this.stat[o + 7] = 8;
        // army split (infantry 55 / ranged 28 / cavalry 17 %)
        const A = cfg.armies ? cfg.armies[t] : cfg.army;                                          // Campaign 'Fight': cfg.armies = [player, enemy, 0, 0] (0 = team shuru se khatam)
        if (A <= 0) { this.teamAlive[t] = 0; this.keepHp[t] = 0; this.rout[t] = 1; this.res[t * 3] = this.res[t * 3 + 1] = this.res[t * 3 + 2] = 0; continue; }
        if (this.arena) { this.engRes[t * 4] = 2; this.engRes[t * 4 + 1] = 1; this.engRes[t * 4 + 2] = 1; this.engRes[t * 4 + 3] = 2; this.engT[t] = ENG_START + t * 2; }   // siege train: 2 ram, 1 tower, 1 trebuchet, 2 ballista
        this.res[t * 3] = Math.round(A * .55); this.res[t * 3 + 1] = Math.round(A * .28); this.res[t * 3 + 2] = A - this.res[t * 3] - this.res[t * 3 + 1];
        this.ordR[t * 4] = this.ordR[t * 4 + 1] = this.ordR[t * 4 + 2] = ORDER_FOLLOW;
        this.spawnT[t] = SPAWN_EVERY * (0.5 + 0.1 * t);
        this._spawnCommander(t);
        const initial = Math.round(A * INITIAL_FRAC);
        for (let k = 0; k < initial; k++) this._spawnNext(t, true);
      }
      this._pickObjectives(); if (this.arena) this._rebuildFields();
    }

    _alloc(t, r, x, y) {
      if (this.nFree === 0) return -1;
      const i = this.free[--this.nFree], o = (t * NR + r) * 8;
      this.alive[i] = 1; this.team[i] = t; this.role[i] = r; this.x[i] = this.px[i] = x; this.y[i] = this.py[i] = y;
      this.hp[i] = this.mhp[i] = this.stat[o]; this.cd[i] = this.rng() * 0.5; this.atkAnim[i] = 0; this.animT[i] = this.rng();
      this.chg[i] = 0; this.state[i] = ST_IDLE; this.target[i] = -1; this.slot[i] = this.slotCtr[t]++ & 127;
      this.morale[i] = MORALE0; this.broken[i] = 0; this.buffT[i] = 0; this.ammo[i] = r === ROLE_RNG ? ARCHER_AMMO : 0;
      this._setDir(i, this.fx[t], this.fy[t]);
      if (i >= this.hi) this.hi = i + 1;
      this.field[t]++;
      return i;
    }
    _spawnCommander(t) {
      const i = this._alloc(t, ROLE_CMD, this.gateX[t], this.gateY[t]);
      this.cmdId[t] = i; this.cmdT[t] = 0;
    }
    /* reserves se agla unit (jis role ka share sabse zyada bacha hai) gate par spawn */
    _spawnNext(t, initial) {
      const b = t * 3, a = this.res[b], c = this.res[b + 1], d = this.res[b + 2];
      if (a + c + d <= 0 || this.field[t] >= FIELD_CAP) return false;
      const sa = a / .55, sc = c / .28, sd = d / .17; let r = ROLE_INF;
      if (sc > sa && sc >= sd) r = ROLE_RNG; else if (sd > sa && sd > sc) r = ROLE_CAV;
      if (this.res[b + r] <= 0) r = a > 0 ? ROLE_INF : (c > 0 ? ROLE_RNG : ROLE_CAV);
      const jx = (this.rng() - .5) * 5, jy = (this.rng() - .5) * 5, px = -this.fy[t], py = this.fx[t];   // gate ke samne chaudi line
      const k = initial ? 1.5 + this.rng() * 3 : 0;
      const id = this._alloc(t, r, this.gateX[t] + this.fx[t] * k + px * jx * .6 + jy * .1, this.gateY[t] + this.fy[t] * k + py * jx * .6);
      if (id < 0) return false;
      this.res[b + r]--; return true;
    }

    /* ------------ helpers ------------ */
    _setDir(i, dx, dy) {                                    // ground vector -> 8-dir sprite row (0=S,1=SE,2=E,...)
      if (dx * dx + dy * dy < 1e-6) return;
      const q = Math.round((TAU4 - Math.atan2(dy, dx)) / TAU4);
      this.dir[i] = ((q % 8) + 8) % 8;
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
      const t = this.team[i];
      this.alive[i] = 0; this.field[t]--; this.lost[t]++; if (this.role[i] === ROLE_SIEGE) { this.engN[t]--; this.stat2[9]++; this._unladder(i); }
      if (by >= 0) { this.kills[this.team[by]]++; const mb = this.morale[by] + 4; this.morale[by] = mb > 100 ? 100 : mb; }
      this._ev(1, this.x[i], this.y[i], t, this.role[i]);
      this._churnMud(this.x[i], this.y[i], 45);
      this._shock(i, t);                                                   // paas ke saathiyon ka morale -5
      if (this.cmdId[t] === i) { this.cmdId[t] = -1; this.cmdT[t] = CMD_RESPAWN; }
      this.target[i] = -1; this.free[this.nFree++] = i;
      let h = this.hi; while (h > 0 && !this.alive[h - 1]) h--; this.hi = h;
    }
    /* saathi girne par paas (3x3 cells ~ 3 tiles) ke dost units ka morale -5. Grid pichhle rebuild ka hai (1 tick purana, theek). O(k), max 20 units. */
    _shock(i, t) {
      const cw = this.cw, cs = this.cellStart, ci = this.cellItems, mo = this.morale, al = this.alive, tm = this.team, mx = cw - 1;
      let cx = (this.x[i] / CELL) | 0, cy = (this.y[i] / CELL) | 0; if (cx > mx) cx = mx; if (cy > mx) cy = mx; if (cx < 0) cx = 0; if (cy < 0) cy = 0;
      let cnt = 0;
      for (let yy = cy - 1; yy <= cy + 1 && cnt < 20; yy++) { if (yy < 0 || yy >= cw) continue;
        for (let xx = cx - 1; xx <= cx + 1 && cnt < 20; xx++) { if (xx < 0 || xx >= cw) continue;
          const c = yy * cw + xx;
          for (let k = cs[c], e = cs[c + 1]; k < e && cnt < 20; k++) { const j = ci[k]; if (j === i || !al[j] || tm[j] !== t) continue; cnt++; mo[j] -= MORALE_SHOCK; } } }
    }
    /* damage apply (ek jagah): buff = -20% damage, hit = morale loss (max HP ka %: poori HP ka 50% = -60 morale), phir maut check. j alive hona chahiye. */
    _hurt(j, dmg, by) {
      const jt = this.team[j], cb = jt * N_CRY;
      if (this.buffT[j] > 0) dmg *= 1 - BUFF_DR;
      if (this.cryT[cb + CRY_STEADFAST] > 0) dmg *= 0.85;
      if (this.cryT[cb + CRY_FURY] > 0) dmg *= 1.05;
      const f = dmg / this.mhp[j]; this.hp[j] -= dmg; this.morale[j] -= (f > 0.5 ? 0.5 : f) * MORALE_HIT_K;
      if (this.hp[j] <= 0) this._kill(j, by);
    }
    _damageKeep(k, dmg) {
      if (!this.teamAlive[k]) return;
      this.keepHp[k] -= dmg;
      if (this.keepHp[k] <= 0) {
        this.keepHp[k] = 0; this.teamAlive[k] = 0; this.rout[k] = 1; this.res[k * 3] = this.res[k * 3 + 1] = this.res[k * 3 + 2] = 0;
        this._ev(2, this.keepX[k], this.keepY[k], k, 0);
      }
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
      // fill: temp cursor = cs copy ki jagah cs ko hi shift karke use karte hain
      for (let i = 0; i < hi; i++) { const c = co[i]; if (c >= 0) ci[cs[c]++] = i; }
      for (let c = cw * cw; c > 0; c--) cs[c] = cs[c - 1]; cs[0] = 0;        // cs[c]..cs[c+1] = cell c ke items
    }
    /* (x,y) ke paas team t ka nearest DUSHMAN unit within R; id return, distance^2 -> this._s[0] */
    _nearestEnemy(x, y, t, R) {
      const cw = this.cw, cs = this.cellStart, ci = this.cellItems, al = this.alive, tm = this.team, X = this.x, Y = this.y;
      let cx0 = ((x - R) / CELL) | 0, cx1 = ((x + R) / CELL) | 0, cy0 = ((y - R) / CELL) | 0, cy1 = ((y + R) / CELL) | 0;
      if (cx0 < 0) cx0 = 0; if (cy0 < 0) cy0 = 0; if (cx1 >= cw) cx1 = cw - 1; if (cy1 >= cw) cy1 = cw - 1;
      let best = -1, bd = R * R;
      for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
        const c = cy * cw + cx;
        for (let k = cs[c], e = cs[c + 1]; k < e; k++) {
          const j = ci[k]; if (!al[j] || tm[j] === t || this.broken[j]) continue;      // broken (bhaagte) units ko dushman target nahi banata -> bhaag ke recover kar sakte hain
          const dx = X[j] - x, dy = Y[j] - y, d2 = dx * dx + dy * dy;
          if (d2 < bd) { bd = d2; best = j; }
        }
      }
      this._s[0] = bd; return best;
    }

    /* ------------ team-level AI (har ~5 s) ------------ */
    _pickObjectives() {
      for (let t = 0; t < 4; t++) {
        if (!this.teamAlive[t]) continue;
        let best = -1, bs = 1e9;
        for (let k = 0; k < 4; k++) {
          if (k === t || !this.teamAlive[k]) continue;
          const d = Math.hypot(this.keepX[k] - this.cenX[t] || 0, this.keepY[k] - this.cenY[t] || 0) + (this.keepHp[k] / this.keepMax[k]) * 8 + this.rng() * 7;   // rng = tie-break (warna sab ek hi team ko chhodte)
          if (d < bs) { bs = d; best = k; }
        }
        this.objTeam[t] = best;
        if (best >= 0) {                                          // enemy keep ke gate-front tak
          this.objX[t] = this.keepX[best] + this.fx[best] * 3; this.objY[t] = this.keepY[best] + this.fy[best] * 3;
        }
        // (fields rebuild step() mein)
        if (this.relAlive && !this.human[t] && this.relOwner !== t) {   // NEW: bots Relic cart ke peeche bhi jaate hain (keep se ~9 tile zyada attractive)
          const rd = Math.hypot(this.relX - (this.cenX[t] || 0), this.relY - (this.cenY[t] || 0)) - 9;
          if (best < 0 || rd < bs) { this.objTeam[t] = -3; this.objX[t] = this.relX; this.objY[t] = this.relY; }
        }
      }
    }

    /* ------------ one fixed step ------------ */
    step() {
      if (this.over) return;
      const dt = SIM_DT, hi = this.hi; this.tick++; this.time += dt;
      const al = this.alive, X = this.x, Y = this.y;
      for (let i = 0; i < hi; i++) if (al[i]) { this.px[i] = X[i]; this.py[i] = Y[i]; }
      this._rebuildGrid();
      // centroids
      for (let t = 0; t < 4; t++) { this.cenX[t] = 0; this.cenY[t] = 0; this.cenN[t] = 0; }
      this.roleN.fill(0);
      // ek hi O(n) pass: centroid + role-rank (id order = deterministic). rank/roleN formation slot function ko chahiye
      for (let i = 0; i < hi; i++) if (al[i]) { const t = this.team[i]; this.cenX[t] += X[i]; this.cenY[t] += Y[i]; this.cenN[t]++; this.rank[i] = this.roleN[t * NR + this.role[i]]++; }
      for (let t = 0; t < 4; t++) if (this.cenN[t]) { this.cenX[t] /= this.cenN[t]; this.cenY[t] /= this.cenN[t]; } else { this.cenX[t] = this.keepX[t]; this.cenY[t] = this.keepY[t]; }
      // commander ka heading: input ki taraf smooth ghumta hai (0.25/tick ~ 0.2 s). Ruka ho to purana heading rehta hai.
      for (let t = 0; t < 4; t++) if (this.human[t] && this.cmdId[t] >= 0 && (this.inX[t] !== 0 || this.inY[t] !== 0)) {
        let hx = this.hx[t] + (this.inX[t] - this.hx[t]) * 0.25, hy = this.hy[t] + (this.inY[t] - this.hy[t]) * 0.25; const hl = Math.sqrt(hx * hx + hy * hy);
        if (hl < 1e-3) { hx = this.inX[t]; hy = this.inY[t]; } else { hx /= hl; hy /= hl; }   // 180 deg palat par lerp 0 deta hai -> seedha input lo (NaN nahi)
        this.hx[t] = hx; this.hy[t] = hy;
      }
      if (this.tick % 100 === 1) { this._pickObjectives(); if (this.arena) this.fldQ = 31; }
      else if (this.arena && ((this.fldDirty && this.tick % 10 === 0) || this.tick % 20 === 0)) { this.fldQ = 31; this.fldDirty = 0; }   // breach/ladder ya commander move -> flow fields refresh
      if (this.fldQ) this._fieldStep();                                                                  // BFS ek tick mein ek hi field (max ~0.4 ms spike, pehle 5 saath = 2-9 ms)
      for (let i = 0; i < hi; i++) if (al[i]) this._act(i, dt);
      this._moveAndSeparate(dt);
      this._turrets(dt);
      this._tacticalStep(dt);
      if (this.relOn) this._relicStep(dt);
      this._spawning(dt);
      this._checkEnd();
    }

    _act(i, dt) {
      const t = this.team[i], r = this.role[i], so = (t * NR + r) * 8, st = this.stat;
      if (this.cd[i] > 0) this.cd[i] -= dt;
      if (this.atkAnim[i] > 0) this.atkAnim[i] -= dt;
      if (this.rout[t]) { this.hp[i] -= 30 * dt; if (this.hp[i] <= 0) { this._kill(i, -1); return; } }
      if (r === ROLE_SIEGE) { this._actEngine(i, t, dt); return; }       // siege engine: alag AI (morale/orders nahi)
      this._moraleTick(i, t, r, dt);                                  // morale regen/break/recover
      if (this.broken[i]) { this.mx[i] = 0; this.my[i] = 0; this._flee(i, t, r, so, dt); return; }   // FIX: mx/my zero karna zaroori (warna purani movement chipak jaati)      // broken = ladta nahi, rally point ki taraf bhaagta hai
      const speedBase = st[so + 4], reachBase = st[so + 3], rad = st[so + 6];
      const cryBase = t * N_CRY;
      const mudVal = this.mudOn ? this.mud[(this.y[i] | 0) * this.N + (this.x[i] | 0)] : 0;
      const mudMul = mudVal ? (1 - 0.18 * (mudVal / 255)) : 1;
      const speed = speedBase * WEATHER_SPD[this.weather] * mudMul * (this.cryT[cryBase + CRY_SWIFT] > 0 ? 1.2 : 1);
      const reach = (r === ROLE_RNG && this.ammo[i] <= 0) ? 1.45 : reachBase;          // arrows khatam -> melee sidearm until resupply
      const isHumanCmd = r === ROLE_CMD && this.human[t];
      const humanTeam = this.human[t], cid = this.cmdId[t];
      let order = ORDER_CHARGE;                                      // bots + (commander dead) = aggressive
      if (humanTeam && cid >= 0 && r !== ROLE_CMD) order = this.ordR[t * 4 + r];   // per-group order (group select ke baad alag-alag)
      const cx = cid >= 0 ? this.x[cid] : this.cenX[t], cy = cid >= 0 ? this.y[cid] : this.cenY[t];
      this.mx[i] = 0; this.my[i] = 0;
      let tgt = this.target[i];
      if (tgt >= 0 && (!this.alive[tgt] || this.team[tgt] === t)) tgt = -1;
      if (tgt <= -2 && !this.teamAlive[-2 - tgt]) tgt = -1;
      // ---- target acquire (staggered) ----
      if (tgt === -1 || ((i + this.tick) % 6) === 0) {
        let aggro = st[so + 7];
        if (order === ORDER_HOLD) aggro = reach + 1.5; else if (order === ORDER_CHARGE && r !== ROLE_CMD) aggro = Math.max(aggro, 12);
        const e = this._nearestEnemy(this.x[i], this.y[i], t, aggro), ed2 = this._s[0];
        let ok = e >= 0;
        if (ok && order === ORDER_FOLLOW && !isHumanCmd && humanTeam) {            // leash: commander se 12 tiles tak
          const dx = this.x[e] - cx, dy = this.y[e] - cy; if (dx * dx + dy * dy > 144) ok = false;
        }
        let kt = -1;                                                               // reach ke andar koi enemy keep?
        for (let k = 0; k < 4; k++) if (k !== t && this.teamAlive[k]) {
          const dx = this.keepX[k] - this.x[i], dy = this.keepY[k] - this.y[i], rr = reach + KEEP_R + rad;
          if (dx * dx + dy * dy <= rr * rr) { kt = k; break; }
        }
        const near = (reach + 1) * (reach + 1);
        if (ok && (kt < 0 || ed2 <= near)) tgt = e; else if (kt >= 0) tgt = -2 - kt; else tgt = ok ? e : -1;
        if (tgt === -1 && order === ORDER_CHARGE && !humanTeam) { /* bot: objective ki taraf jaayega */ }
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
          if (order === ORDER_HOLD) { return this._idle(i); }
          if (order === ORDER_CHARGE && cid < 0) { gx = this.objX[t]; gy = this.objY[t]; }
          else if (order === ORDER_FOLLOW && r !== ROLE_CMD && this.formation[t] !== FORM_BLOB) {   // Line/Wall/Wedge: slot function (O(1)), sirf Follow mein
            this._formSlot(t, r, this.rank[i], cx, cy); gx = this._s[1]; gy = this._s[2];
          }
          else { gx = cx - this.fx[t] * 0 + Math.cos(ang) * rad2; gy = cy + Math.sin(ang) * rad2; }
          if (order === ORDER_CHARGE && cid >= 0) { const o = this.objTeam[t]; if (o >= 0) { gx = this.objX[t] + Math.cos(ang) * rad2; gy = this.objY[t] + Math.sin(ang) * rad2; } }
        } else {
          const dcx = this.x[i] - cx, dcy = this.y[i] - cy;
          if (r !== ROLE_CMD && cid >= 0 && dcx * dcx + dcy * dcy > 196) { gx = cx; gy = cy; }        // commander se door -> wapas
          else { gx = this.objX[t] + Math.cos(ang) * rad2; gy = this.objY[t] + Math.sin(ang) * rad2; }
        }
        haveGoal = true;
      }
      if (this.arena && haveGoal && !isHumanCmd && !this._clear(this.x[i], this.y[i], gx, gy)) {      // seedha raasta band (nadi/diwar/ped) -> flow field ka agla cell
        if (this._flow((humanTeam && order !== ORDER_CHARGE && this.fldCmd) ? 4 : t, this.x[i], this.y[i])) { gx = this._s[5]; gy = this._s[6]; }
      }
      if (haveGoal && !isHumanCmd) {
        const dx = gx - this.x[i], dy = gy - this.y[i], d2 = dx * dx + dy * dy;
        if (d2 > 0.09) {
          const d = Math.sqrt(d2), s = Math.min(spd * dt, d);
          this.mx[i] = dx / d * s; this.my[i] = dy / d * s; this._setDir(i, dx, dy); moved = true;
          if (r === ROLE_CAV) this.chg[i] += mudVal > 100 ? s * 0.55 : s;
        } else return this._idle(i);
      }
      if (moved) { this.state[i] = ST_MOVE; this.animT[i] += dt * 1.6; if (isHumanCmd) { this.fx[t] = this.fx[t]; } } else this._idle(i);
    }
    _idle(i) { this.state[i] = ST_IDLE; this.chg[i] = 0; }

    /* ------------ morale / rout (NEW) ------------ */
    _moraleTick(i, t, r, dt) {
      let m = this.morale[i];
      if (this.buffT[i] > 0) this.buffT[i] -= dt;
      let reg = this.state[i] === ST_ATK ? 0.4 : 1.6;                    // ladte hue kam, aaram mein zyada
      const c = this.cmdId[t], X = this.x[i], Y = this.y[i];
      if (c >= 0 && c !== i) { const dx = X - this.x[c], dy = Y - this.y[c]; if (dx * dx + dy * dy < 64) reg += 2.5; }       // commander ke 8 tile andar: rally
      if (this.teamAlive[t]) { const dx = X - this.keepX[t], dy = Y - this.keepY[t]; if (dx * dx + dy * dy < 49) reg += 5; }  // apne keep ke paas: rally
      if (this.relAlive && this.relOwner === t) { const dx = X - this.relX, dy = Y - this.relY; if (dx * dx + dy * dy < AURA_R2) reg += 3; }  // Relic aura: recover tez
      m += reg * dt; if (m > 100) m = 100;
      if (r === ROLE_CMD) { this.broken[i] = 0; if (m < 30) m = 30; }      // commander kabhi nahi bhaagta
      else if (this.broken[i]) { if (m >= MORALE_RECOVER) { this.broken[i] = 0; this.stat2[4]++; } }
      else if (m < MORALE_BREAK) { this.broken[i] = 1; this.target[i] = -1; this.chg[i] = 0; this.stat2[3]++; }
      this.morale[i] = m;
    }
    _flee(i, t, r, so, dt) {                                              // rally point (keep ke aage) ki taraf, tez bhaagna (inf 1.2x, cav 1.3x)
      const gx = this.rallyX[t], gy = this.rallyY[t], dx = gx - this.x[i], dy = gy - this.y[i], d2 = dx * dx + dy * dy;
      this.target[i] = -1;
      if (d2 > 4) { const d = Math.sqrt(d2), s = this.stat[so + 4] * (r === ROLE_CAV ? 1.3 : 1.2) * dt; this.mx[i] = dx / d * s; this.my[i] = dy / d * s; this._setDir(i, dx, dy); this.state[i] = ST_MOVE; this.animT[i] += dt * 1.8; }
      else this._idle(i);
    }

    /* ------------ Relic of Dawn: capture / escort / ring / destroy (NEW) -- O(n) per tick, sirf cfg.relic par ------------ */
    _relicStep(dt) {
      if (!this.relAlive) return;
      if (this.relCd > 0) this.relCd -= dt; if (this.relPulse > 0) this.relPulse -= dt;
      const al = this.alive, X = this.x, Y = this.y, tm = this.team, cn = this.relCnt, rx = this.relX, ry = this.relY, ow = this.relOwner;
      cn[0] = cn[1] = cn[2] = cn[3] = 0; let hit = 0;
      for (let i = 0, hi = this.hi; i < hi; i++) {
        if (!al[i] || this.broken[i]) continue;
        const dx = X[i] - rx, dy = Y[i] - ry, d2 = dx * dx + dy * dy;
        if (d2 <= RELIC_CAP_R2) cn[tm[i]]++;
        if (ow >= 0 && tm[i] !== ow && d2 <= RELIC_HIT_R2 && hit < RELIC_HIT_MAX) hit++;
      }
      // capture: ek team (>=3 units) baaki sab ke aadhe se zyada -> 4 s mein cart uska
      let best = -1, bn = 0, second = 0;
      for (let t = 0; t < 4; t++) { const n = cn[t]; if (n > bn) { second = bn; bn = n; best = t; } else if (n > second) second = n; }
      if (best >= 0 && bn >= RELIC_CAP_N && second * 2 < bn && best !== ow) {
        if (this.relCand !== best) { this.relCand = best; this.relProg = 0; }
        this.relProg += dt;
        if (this.relProg >= RELIC_CAP_T) { this.relOwner = best; this.relCand = -1; this.relProg = 0; this.relCd = 3; this._ev(4, rx, ry, best, 0); this.stat2[0]++; }
      } else if (this.relProg > 0) { this.relProg -= dt * 0.5; if (this.relProg <= 0) { this.relProg = 0; this.relCand = -1; } }
      // dushman cart par hamla -> HP; 0 = destroyed (aura hamesha ke liye khatam, malik ki army ka morale -12)
      if (hit > 0 && ow >= 0) {
        this.relHp -= hit * RELIC_HIT_DPS * dt;
        if (this.relHp <= 0) {
          this.relHp = 0; this.relAlive = 0; this._ev(5, rx, ry, ow, 0); this.stat2[2]++;
          for (let i = 0, hi = this.hi; i < hi; i++) if (al[i] && tm[i] === ow) this.morale[i] -= 12;
          return;
        }
      }
      // escort: malik ka commander (>5 tile door) to cart dheere (1.1 tile/s) uski taraf
      const o2 = this.relOwner;
      if (o2 >= 0 && this.teamAlive[o2]) {
        const c = this.cmdId[o2];
        if (c >= 0) { const dx = X[c] - this.relX, dy = Y[c] - this.relY, d2 = dx * dx + dy * dy;
          if (d2 > 25) { const d = Math.sqrt(d2), s = 1.1 * dt; this.relX += dx / d * s; this.relY += dy / d * s; } }
        if (this.relCd <= 0 && !this.human[o2] && this._nearestEnemy(this.relX, this.relY, o2, AURA_R) >= 0) this._ring(o2);   // bot: dushman aaye to bell bajao
      } else if (o2 >= 0) { this.relOwner = -1; }                          // malik team khatam -> cart phir neutral
    }
    _ring(t) {                                                             // bell bajti hai: dost +25 morale + 10 s defence buff + broken wapas, dushman -18 (cavalry -35)
      this.relCd = RING_CD; this.relPulse = 1.4; this._ev(3, this.relX, this.relY, t, 0); this.stat2[1]++;
      const al = this.alive, X = this.x, Y = this.y, tm = this.team, mo = this.morale, rx = this.relX, ry = this.relY;
      for (let i = 0, hi = this.hi; i < hi; i++) {
        if (!al[i]) continue; const dx = X[i] - rx, dy = Y[i] - ry; if (dx * dx + dy * dy > AURA_R2) continue;
        if (tm[i] === t) { mo[i] = Math.min(100, mo[i] + RING_ALLY_MORALE); this.buffT[i] = BUFF_T; if (this.broken[i] && mo[i] < MORALE_RECOVER + 3) mo[i] = MORALE_RECOVER + 3; }
        else if (this.role[i] !== ROLE_CMD) mo[i] -= this.role[i] === ROLE_CAV ? RING_FOE_CAV_MORALE : RING_FOE_MORALE;
      }
    }
    /* Human API: B key / bell button. Sirf cart ka malik, cooldown 0 par. true = baji. */
    debugBreach(team, n) {                                                                             // DEV/test: team ki diwar ke n cells (ring par barabar doori) toot jaate hain (breach event -> render)
      const L = this.wlist[team], m = this.wn[team]; if (!m) return; const step = Math.max(1, (m / (n + 1)) | 0);
      for (let k = 1; k <= n; k++) { const c = L[Math.min(m - 1, k * step)]; if (this.wallHp[c] > 0 && this.ter[c] === T_WALL) this._hitWall(c, 1e9, team); }
    }
    debugDestroyRelic() { if (!this.relAlive) return; this.relHp = 0; this.relAlive = 0; this._ev(5, this.relX, this.relY, this.relOwner, 0); this.stat2[2]++; }   // DEV/test: destroyed state dikhane ke liye
    ringBell(t) { if (!this.relAlive || this.relOwner !== t || this.relCd > 0 || !this.teamAlive[t]) return false; this._ring(t); return true; }

    /* ------------ formations: sirf slot function badalta hai, har unit ke liye O(1), koi loop/allocation nahi ------------
     * Local frame: u = commander ke aage (+), v = side. World = centre + heading*u + perp*v, perp = (-hy, hx) => formation commander ke facing ke saath ghoomti hai.
     * Slot spacing >= 0.7 tile (unit radius 0.3 -> diameter 0.6) warna separation units ko dhakelti rahegi. */
    _rowSlot(k, n, W, sp, u0, rs) {                         // n units ki rows (W per row), k-th unit; har row centered. Output -> this._s[3]/_v
      const row = (k / W) | 0, left = n - row * W, len = left < W ? left : W;
      this._s[4] = ((k - row * W) - (len - 1) * 0.5) * sp; this._s[3] = u0 - row * rs;
    }
    _formSlot(t, r, k, cx, cy) {                            // (team, role, role-rank, commander pos) -> goal in this._s[1]/_gy
      const f = this.formation[t], b = t * NR, nI = this.roleN[b], nA = this.roleN[b + 1], nC = this.roleN[b + 2];
      const side = (k & 1) ? 1 : -1, j = k >> 1;            // cavalry flanks: left/right alternate
      if (f === FORM_LINE) {                                // lambi seedhi line: inf aage, archers peeche, cav reserve sabse peeche
        const uA = 2.2 - rowsOf(nI, 24) * 0.8 - 0.5;
        if (r === ROLE_INF) this._rowSlot(k, nI, 24, 0.8, 2.2, 0.8);
        else if (r === ROLE_RNG) this._rowSlot(k, nA, 24, 0.8, uA, 0.8);
        else this._rowSlot(k, nC, 12, 1.0, uA - rowsOf(nA, 24) * 0.8 - 0.8, 0.9);
      } else if (f === FORM_WALL) {                         // shieldwall: infantry tight (0.7) line aage, archers peeche, cav dono flanks par
        if (r === ROLE_INF) this._rowSlot(k, nI, 20, 0.7, 2.6, 0.7);
        else if (r === ROLE_RNG) this._rowSlot(k, nA, 14, 0.85, 2.6 - rowsOf(nI, 20) * 0.7 - 0.6, 0.85);
        else {
          const half = (Math.min(20, nI) - 1) * 0.35;        // wall ki aadhi chaudai -> cav uske bahar
          this._s[4] = side * ((half > 0 ? half : 0) + 1.4 + ((j / 6) | 0) * 0.9); this._s[3] = 2.6 - (j % 6) * 0.9;   // flank par columns (6 lambe)
        }
      } else if (f === FORM_PIKE) {                         // Pike/Hold: tight anti-cavalry block, archers close behind, cav flanks
        if (r === ROLE_INF) this._rowSlot(k, nI, 18, 0.72, 2.2, 0.72);
        else if (r === ROLE_RNG) this._rowSlot(k, nA, 16, 0.8, 2.2 - rowsOf(nI, 18) * 0.72 - 0.5, 0.8);
        else { this._s[4] = side * (6.2 + ((j / 5) | 0) * 0.9); this._s[3] = 1.4 - (j % 5) * 0.9; }
      } else if (f === FORM_FEINT) {                        // False-retreat cue: compact rearward drift to bait enemies
        if (r === ROLE_INF) this._rowSlot(k, nI, 16, 0.82, -1.8, 0.8);
        else if (r === ROLE_RNG) this._rowSlot(k, nA, 16, 0.85, -3.2, 0.8);
        else { this._s[4] = side * (5.5 + ((j / 4) | 0) * 0.9); this._s[3] = -0.6 - (j % 4) * 0.9; }
      } else {                                              // FORM_WEDGE: infantry triangle (tip aage), archers andar/peeche, cav base ke dono kinare
        const dep = ISQRT[nI > 1 ? (nI > 128 ? 127 : nI - 1) : 0];   // last infantry row ka index
        if (r === ROLE_INF) { const q = ISQRT[k > 127 ? 127 : k]; this._s[3] = 3.2 - q * 0.75; this._s[4] = ((k - q * q) - q) * 0.75; }   // row q mein 2q+1 slots
        else if (r === ROLE_RNG) this._rowSlot(k, nA, 9, 0.85, 3.2 - (dep + 1) * 0.75 - 0.3, 0.85);
        else { this._s[4] = side * (dep * 0.75 + 1.0); this._s[3] = 3.2 - dep * 0.75 - j * 0.95; }
      }
      const hx = this.hx[t], hy = this.hy[t];
      this._s[1] = cx + hx * this._s[3] - hy * this._s[4]; this._s[2] = cy + hy * this._s[3] + hx * this._s[4];
    }
    /* Shieldwall ability: ranged damage (archers/keep/tower) infantry par 40% kam, jab team Shieldwall mein ho aur infantry commander ke paas ho. O(1) per hit. */
    _shieldMit(j) {                                         // j = jis unit ko hit lag raha hai; return damage multiplier (1 = koi bonus nahi)
      const tm = this.team[j];
      if (this.formation[tm] !== FORM_WALL || this.role[j] !== ROLE_INF) return 1;
      const c = this.cmdId[tm]; if (c < 0) return 1;         // commander gira = wall toot gayi
      const dx = this.x[j] - this.x[c], dy = this.y[j] - this.y[c];
      return dx * dx + dy * dy <= SHIELDWALL_BIND_R2 ? 1 - SHIELDWALL_RANGED_DR : 1;
    }

    _attack(i, tgt, so) {
      const st = this.stat, r = this.role[i], t = this.team[i], cb = t * N_CRY;
      this.cd[i] = st[so + 5]; this.atkAnim[i] = 0.3; let atk = st[so + 1];
      if (this.cryT[cb + CRY_FURY] > 0) atk *= 1.15;
      if (tgt >= 0) {
        const to = (this.team[tgt] * NR + this.role[tgt]) * 8;
        let dmg = Math.max(1, atk - st[to + 2]);
        if (r === ROLE_RNG) {
          if (this.ammo[i] > 0) {
            this.ammo[i]--;
            this._shot(this.x[i], this.y[i], this.x[tgt], this.y[tgt], 0);
            const trueAim = this.cryT[cb + CRY_TRUE_AIM] > 0;
            const missP = trueAim ? 0 : WEATHER_MISS[this.weather];
            if (missP > 0 && this.rng() < missP) return;                          // weather-adjusted miss (True Aim = 0%)
            if (trueAim) dmg *= 1.15;
            dmg *= this._shieldMit(tgt);                                          // Shieldwall: infantry par ranged damage kam (rng call order same -> determinism safe)
          } else {
            dmg = Math.max(1, dmg * 0.6);                                         // dry quiver: weak close-quarters sidearm
          }
        } else if (r === ROLE_CAV && this.chg[i] >= 4) {
          const tt = this.team[tgt];
          if (this.formation[tt] === FORM_PIKE && this.role[tgt] === ROLE_INF) {
            dmg *= 0.65; this.chg[i] = 0; this._hurt(i, 6, tgt);                  // Pike/Hold counters cavalry charge + counter-poke
          } else {
            dmg *= this.cryT[cb + CRY_SWIFT] > 0 ? 1.95 : 1.75; this.chg[i] = 0; this.morale[tgt] -= 8;   // charge bonus (+ dushman ka morale -8)
          }
        }
        if (this.arena) { const ta = this.ter[(this.y[tgt] | 0) * this.N + (this.x[tgt] | 0)] === T_PLATEAU, aa = r === ROLE_RNG && this.ammo[i] > 0 && this.ter[(this.y[i] | 0) * this.N + (this.x[i] | 0)] === T_PLATEAU; if (aa) dmg *= PLATEAU_DMG; if (ta) dmg *= PLATEAU_DEF; }   // high ground: archers +20%, plateau par khade -10% damage
        this._hurt(tgt, dmg, i);
      } else {
        const k = -2 - tgt; let dmg = Math.max(2, atk - this.keepArmor[k]); if (r === ROLE_CAV) dmg *= 0.6;
        if (r === ROLE_RNG) { if (this.ammo[i] > 0) { this.ammo[i]--; this._shot(this.x[i], this.y[i], this.keepX[k], this.keepY[k], 0); } else dmg *= 0.6; }
        this._damageKeep(k, dmg);
      }
    }

    /* movement apply + separation (3x3 cells, max 10 neighbours) + keep collision + bounds */
    _moveAndSeparate(dt) {
      const hi = this.hi, X = this.x, Y = this.y, al = this.alive, cw = this.cw, cs = this.cellStart, ci = this.cellItems, co = this.cellOf, N = this.N;
      if (this.arena) {                                                           // tile blocking + slide (O(1)/unit)
        const bk = this.blk;
        for (let i = 0; i < hi; i++) if (al[i]) {
          const ox = X[i], oy = Y[i]; let nx = ox + this.mx[i], ny = oy + this.my[i];
          if (nx < 0.5) nx = 0.5; else if (nx > N - .5) nx = N - .5; if (ny < 0.5) ny = 0.5; else if (ny > N - .5) ny = N - .5;
          if (!bk[(oy | 0) * N + (ox | 0)] && bk[(ny | 0) * N + (nx | 0)]) {   // (andar fansa ho (spawn/ladder band) to nikalne do)
            if (!bk[(oy | 0) * N + (nx | 0)]) ny = oy; else if (!bk[(ny | 0) * N + (ox | 0)]) nx = ox; else { nx = ox; ny = oy; } }
          X[i] = nx; Y[i] = ny;
        }
      } else for (let i = 0; i < hi; i++) if (al[i]) { X[i] += this.mx[i]; Y[i] += this.my[i]; }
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
        const pl = Math.sqrt(pxs * pxs + pys * pys); if (pl > 0.1) { pxs *= 0.1 / pl; pys *= 0.1 / pl; }
        if (this.arena && this.blk[((Y[i] + pys) | 0) * N + ((X[i] + pxs) | 0)]) { pxs = 0; pys = 0; }          // separation dhakka diwar/nadi mein nahi
        X[i] += pxs; Y[i] += pys;
        for (let k = 0; k < 4; k++) if (this.teamAlive[k]) {                         // keep ke andar nahi ghusna
          const dx = X[i] - this.keepX[k], dy = Y[i] - this.keepY[k], d2 = dx * dx + dy * dy, lim = KEEP_R + ri * 0.4;
          if (d2 < lim * lim) { const d = Math.sqrt(d2) || 0.001; X[i] = this.keepX[k] + dx / d * lim; Y[i] = this.keepY[k] + dy / d * lim; }
        }
        if (X[i] < .5) X[i] = .5; else if (X[i] > N - .5) X[i] = N - .5;
        if (Y[i] < .5) Y[i] = .5; else if (Y[i] > N - .5) Y[i] = N - .5;
      }
    }

    _turrets(dt) {
      for (let t = 0; t < 4; t++) {
        if (!this.teamAlive[t]) continue;
        if ((this.keepCd[t] -= dt) <= 0) {                                              // keep ke teer
          const e = this._nearestEnemy(this.keepX[t], this.keepY[t], t, KEEP_RANGE);
          if (e >= 0) { this.keepCd[t] = 1.1; this._shot(this.keepX[t], this.keepY[t], this.x[e], this.y[e], 1);
            this._hurt(e, Math.max(1, 14 - this.stat[(this.team[e] * NR + this.role[e]) * 8 + 2]) * this._shieldMit(e), -1); }
          else this.keepCd[t] = 0.4;
        }
        for (let s = 0; s < 2; s++) {
          const ti = t * 2 + s; if ((this.towCd[ti] -= dt) > 0) continue;
          const e = this._nearestEnemy(this.towX[ti], this.towY[ti], t, TOWER_RANGE);
          if (e >= 0) { this.towCd[ti] = 1.4; this._shot(this.towX[ti], this.towY[ti], this.x[e], this.y[e], 1);
            this._hurt(e, Math.max(1, 9 - this.stat[(this.team[e] * NR + this.role[e]) * 8 + 2]) * this._shieldMit(e), -1); }
          else this.towCd[ti] = 0.5;
        }
      }
    }

    _spawning(dt) {
      for (let t = 0; t < 4; t++) {
        if (!this.teamAlive[t]) continue;
        if (this.cmdId[t] < 0 && (this.field[t] > 0 || this.res[t * 3] + this.res[t * 3 + 1] + this.res[t * 3 + 2] > 0) && (this.cmdT[t] -= dt) <= 0) this._spawnCommander(t);   // army khatam = commander respawn nahi
        if (this.arena && (this.engT[t] -= dt) <= 0) { this.engT[t] = ENG_EVERY; this._spawnEngine(t); }
        if ((this.spawnT[t] -= dt) <= 0) { this.spawnT[t] = SPAWN_EVERY; for (let k = 0; k < SQUAD; k++) if (!this._spawnNext(t, false)) break; }
      }
    }

    _checkEnd() {
      let n = 0, last = -1;
      for (let t = 0; t < 4; t++) {
        // LAST-STAND TIMEOUT (NEW, stalemate fix): sirf commander (+ engines) bacha ho aur reserves 0 -> 20 s baad team khatam (warna seed 5 arena mein 420 s tak koi nahi jeetta tha)
        if (this.teamAlive[t]) { const army = this.field[t] - this.engN[t] - (this.cmdId[t] >= 0 ? 1 : 0);
          if (army <= 0 && this.res[t * 3] + this.res[t * 3 + 1] + this.res[t * 3 + 2] <= 0) { if ((this.lsT[t] += SIM_DT) >= 20) { this.teamAlive[t] = 0; this.rout[t] = 1; this.stat2[8]++; } } else this.lsT[t] = 0; }
        if (this.teamAlive[t] && this.field[t] - this.engN[t] <= 0 && this.res[t * 3] + this.res[t * 3 + 1] + this.res[t * 3 + 2] <= 0 ) { this.teamAlive[t] = 0; this.rout[t] = 1; }
        if (this.teamAlive[t]) { n++; last = t; }
      }
      for (let t = 0; t < 4; t++) if (this.human[t] && !this.teamAlive[t]) { this.over = true; this.winner = n === 1 ? last : -2; return; }   // player gaya = defeat
      if (n <= 1) { this.over = true; this.winner = last; }
    }

    /* ================= GRAND ARENA (cfg.arena) ================= */
    _genTerrain(spots) {
      const N = this.N, c = N / 2, blk = this.blk, ter = this.ter, wl = this.wallHp, wo = this.wallOwner, rg = mulberry32((this.cfg.seed ^ 0xA5E11) >>> 0);   // alag rng: main sim rng stream nahi chhedta
      const set = (x, y, k, b) => { if (x < 0 || y < 0 || x >= N || y >= N) return; const q = y * N + x; ter[q] = k; blk[q] = b; };
      const dirs = [];                                                      // 4 diagonal (keep -> centre) unit vectors
      for (let k = 0; k < 4; k++) { let ux = c - spots[k][0], uy = c - spots[k][1]; const l = Math.sqrt(ux * ux + uy * uy); dirs.push([ux / l, uy / l]); }
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const dx = x + .5 - c, dy = y + .5 - c, d = Math.sqrt(dx * dx + dy * dy), q = y * N + x;
        if (d < PLATEAU_R) ter[q] = T_PLATEAU;                              // central high ground (Relic yahin)
        if (Math.abs(d - RIVER_R) < RIVER_W) {                              // river ring
          let bridge = false; for (let k = 0; k < 4; k++) { const pd = Math.abs(dx * dirs[k][1] - dy * dirs[k][0]), al = dx * dirs[k][0] + dy * dirs[k][1]; if (al > 0 && pd < BRIDGE_W) bridge = true; }
          if (bridge) ter[q] = T_BRIDGE; else { ter[q] = T_WATER; blk[q] = 1; }
        }
      }
      // fortress walls: har keep ke chaaro taraf square ring (half 7), gate = centre ki taraf waala corner (radius 2.8 ka gap)
      for (let t = 0; t < 4; t++) {
        const kx = spots[t][0], ky = spots[t][1], sx = dirs[t][0] > 0 ? 1 : -1, sy = dirs[t][1] > 0 ? 1 : -1, gx = kx + sx * RING_HALF, gy = ky + sy * RING_HALF; let n = 0;
        for (let yy = -RING_HALF; yy <= RING_HALF; yy++) for (let xx = -RING_HALF; xx <= RING_HALF; xx++) {
          if (Math.abs(xx) !== RING_HALF && Math.abs(yy) !== RING_HALF) continue;
          const wx = Math.floor(kx + xx), wy = Math.floor(ky + yy); if (wx < 0 || wy < 0 || wx >= N || wy >= N) continue;
          const ddx = wx + .5 - gx, ddy = wy + .5 - gy; if (ddx * ddx + ddy * ddy < GATE_R * GATE_R) continue;     // gate gap
          const q = wy * N + wx; if (blk[q]) continue; ter[q] = T_WALL; blk[q] = 1; wl[q] = WALL_HP; wo[q] = t; if (n < 260) this.wlist[t][n++] = q;
        }
        this.wn[t] = n;
        for (let s = -1; s <= 1; s += 2) {                                  // barricades: gate ke dono taraf bahar (raasta khula rehta hai)
          const bx = Math.floor(gx + dirs[t][0] * 2.5 - dirs[t][1] * s * 4.6), by = Math.floor(gy + dirs[t][1] * 2.5 + dirs[t][0] * s * 4.6);
          for (let k = 0; k < 2; k++) { const px = bx + (k ? sx : 0), py = by + (k ? 0 : sy); if (px < 1 || py < 1 || px >= N - 1 || py >= N - 1 || blk[py * N + px] || this.nBarr >= 24) continue; set(px, py, T_BARR, 1); wl[py * N + px] = BARR_HP; wo[py * N + px] = t; this.barrX[this.nBarr] = px; this.barrY[this.nBarr++] = py; }
        }
      }
      // trees: blocking groves, par corridors (keep->centre diagonals, bridges, gates, rivers ke kinare, plateau) mein nahi
      let guard = 0;
      while (this.nTree < 150 && guard++ < 4000) {
        const x = 1 + Math.floor(rg() * (N - 2)), y = 1 + Math.floor(rg() * (N - 2)), q = y * N + x; if (ter[q] !== T_GRASS || blk[q]) continue;
        const dx = x + .5 - c, dy = y + .5 - c, d = Math.sqrt(dx * dx + dy * dy); if (d < PLATEAU_R + 2 || Math.abs(d - RIVER_R) < RIVER_W + 2.2) continue;
        let ok = true; for (let k = 0; k < 4 && ok; k++) {
          const ex = x + .5 - spots[k][0], ey = y + .5 - spots[k][1]; if (ex * ex + ey * ey < (RING_HALF + 3.5) * (RING_HALF + 3.5) * 2.1) ok = false;                      // fortress ke paas nahi
          const pd = Math.abs(dx * dirs[k][1] - dy * dirs[k][0]); if (dx * dirs[k][0] + dy * dirs[k][1] > 0 && pd < 3.4) ok = false;                                         // diagonal corridor khula
        }
        if (!ok) continue; set(x, y, T_TREE, 1); this.treeX[this.nTree] = x; this.treeY[this.nTree++] = y;
        if (rg() < 0.45 && this.nTree < 150) { const x2 = x + (rg() < .5 ? 1 : 0), y2 = y + (x2 === x ? 1 : 0), q2 = y2 * N + x2; if (x2 < N - 1 && y2 < N - 1 && ter[q2] === T_GRASS && !blk[q2]) { set(x2, y2, T_TREE, 1); this.treeX[this.nTree] = x2; this.treeY[this.nTree++] = y2; } }   // grove
      }
    }
    /* BFS flow field (8-neighbour, corner-cut nahi) slot s ke liye (gx,gy) se. fld[s*N*N + cell] = steps (FAR = unreachable) */
    _buildField(s, gx, gy) {
      const N = this.N, NN = N * N, o = s * NN, f = this.fld, bk = this.blk, q = this._q; f.fill(FAR, o, o + NN);
      let sx = gx | 0, sy = gy | 0; if (sx < 0) sx = 0; if (sy < 0) sy = 0; if (sx >= N) sx = N - 1; if (sy >= N) sy = N - 1;
      if (bk[sy * N + sx]) { let bd = 1e9, bc = -1; for (let yy = sy - 3; yy <= sy + 3; yy++) for (let xx = sx - 3; xx <= sx + 3; xx++) if (xx >= 0 && yy >= 0 && xx < N && yy < N && !bk[yy * N + xx]) { const d = (xx - sx) * (xx - sx) + (yy - sy) * (yy - sy); if (d < bd) { bd = d; bc = yy * N + xx; } } if (bc < 0) return; sx = bc % N; sy = (bc / N) | 0; }
      let h = 0, e = 0; const s0 = sy * N + sx; f[o + s0] = 0; q[e++] = s0;
      while (h < e) {
        const c = q[h++], cx = c % N, cy = (c / N) | 0, d = f[o + c] + 1;
        for (let dy = -1; dy <= 1; dy++) { const ny = cy + dy; if (ny < 0 || ny >= N) continue;
          for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const nx = cx + dx; if (nx < 0 || nx >= N) continue; const nc = ny * N + nx;
            if (bk[nc] || f[o + nc] <= d) continue;
            if (dx && dy && (bk[cy * N + nx] || bk[ny * N + cx])) continue;               // diagonal corner cut nahi
            f[o + nc] = d; q[e++] = nc; } }
      }
    }
    _fieldStep() {                                                                                        // pending bitmask fldQ se sabse chhota slot ek tick mein banao
      const s = this.fldQ & -this.fldQ, slot = 31 - Math.clz32(s); this.fldQ &= ~s;
      if (slot < 4) { if (this.teamAlive[slot]) this._buildField(slot, this.objX[slot], this.objY[slot]); return; }
      this.fldCmd = 0; for (let t = 0; t < 4; t++) if (this.human[t] && this.cmdId[t] >= 0) { this._buildField(4, this.x[this.cmdId[t]], this.y[this.cmdId[t]]); this.fldCmd = 1; break; }
    }
    _rebuildFields() {
      this.fldDirty = 0;
      for (let t = 0; t < 4; t++) if (this.teamAlive[t]) this._buildField(t, this.objX[t], this.objY[t]);
      this.fldCmd = 0;
      for (let t = 0; t < 4; t++) if (this.human[t] && this.cmdId[t] >= 0) { this._buildField(4, this.x[this.cmdId[t]], this.y[this.cmdId[t]]); this.fldCmd = 1; break; }
    }
    /* (x,y) se field slot s ka sabse neeche cell -> this._s[5],[6] (centre). false = field mein nahi/unreachable */
    _flow(s, x, y) {
      const N = this.N, f = this.fld, o = s * N * N, cx = x | 0, cy = y | 0; if (cx < 0 || cy < 0 || cx >= N || cy >= N) return false;
      let best = f[o + cy * N + cx], bx = -1, by = -1; if (best >= FAR) { best = FAR; }
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { if (!dx && !dy) continue; const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
        const v = f[o + ny * N + nx]; if (v < best && (!dx || !dy || (!this.blk[cy * N + nx] && !this.blk[ny * N + cx]))) { best = v; bx = nx; by = ny; } }
      if (bx < 0) return false; this._s[5] = bx + .5; this._s[6] = by + .5; return true;
    }
    _clear(x0, y0, x1, y1) {                                                           // seedha raasta khula? (<=4 samples, max ~6 tile aage)
      const N = this.N, bk = this.blk; let dx = x1 - x0, dy = y1 - y0; const l = Math.sqrt(dx * dx + dy * dy); if (l < 0.6) return true;
      const L = l > 6 ? 6 : l, n = Math.ceil(L / 0.7); dx = dx / l * L; dy = dy / l * L;       // 0.7 tile step: 1-tile diwar skip nahi hoti (pehle 1.5 step tha = diwar ke paar 'clear' dikhta tha -> units chipak jaate)
      for (let k = 1; k <= n; k++) { const px = (x0 + dx * k / n) | 0, py = (y0 + dy * k / n) | 0; if (px < 0 || py < 0 || px >= N || py >= N || bk[py * N + px]) return false; }
      return true;
    }
    /* ---- siege engines (role 4, type in eng[i]) ---- */
    _spawnEngine(t) {
      if (this.engN[t] >= ENG_FIELD_MAX) return; const b = t * 4; let k = -1;
      for (let q = 0; q < 4; q++) if (this.engRes[b + q] > 0) { k = q; break; }                         // ram, tower, trebuchet, ballista order
      if (k < 0) return; const live = this.engN[0] + this.engN[1] + this.engN[2] + this.engN[3]; if (live >= MAXE) return;
      const id = this._alloc(t, ROLE_SIEGE, this.gateX[t] - this.fx[t] * 1.2, this.gateY[t] - this.fy[t] * 1.2); if (id < 0) return;
      this.engRes[b + k]--; this.engN[t]++; this.stat2[7]++; this.eng[id] = k; this.hp[id] = this.mhp[id] = ENG[k][0]; this.ekind[id] = 0; this.ecell[id] = -1;
      this.ladder.fill(-1, id * 6, id * 6 + 6);
    }
    _unladder(i) {                                                                                     // tower mara -> kholi hui diwar phir band (agar toot nahi chuki)
      if (this.eng[i] !== ENG_TOWER) return; const N = this.N;
      for (let k = 0; k < 6; k++) { const c = this.ladder[i * 6 + k]; if (c < 0) continue; if (this.wallHp[c] > 0 && this.ter[c] === T_WALL) this.blk[c] = 1; this.ladder[i * 6 + k] = -1; this.fldDirty = 1; }
      for (let k = 0; k < 6; k++) this.ladder[i * 6 + k] = -1;
    }
    _hitWall(c, dmg, t) {                                                                              // diwar/barricade par damage; 0 HP = breach (rubble), fields dirty
      this.wallHp[c] -= dmg; if (this.wallHp[c] > 0) return;
      const wx = (c % this.N) + .5, wy = ((c / this.N) | 0) + .5;
      this.wallHp[c] = 0; this.ter[c] = T_RUBBLE; this.blk[c] = 0; this.fldDirty = 1; this.stat2[5]++;
      this._churnMud(wx, wy, 90);
      this._ev(6, wx, wy, this.wallOwner[c], 0);
    }
    _engPick(i, t, k) {                                                                                // target chuno: ekind 1=wall/barricade cell, 2=keep, 3=unit, 0=kuch nahi (aage badho)
      const x = this.x[i], y = this.y[i], N = this.N; this.ekind[i] = 0; this.ecell[i] = -1; const reach = ENG[k][3];
      if (k === ENG_BALL) { const e = this._nearestEnemy(x, y, t, reach + 1); if (e >= 0) { this.ekind[i] = 3; this.ecell[i] = e; return; } }
      else {
        let bd = 1e9, bc = -1, bt = -1;
        for (let k2 = 0; k2 < 4; k2++) { if (k2 === t || !this.teamAlive[k2]) continue;
          if (k === ENG_TREB) { const dx = this.keepX[k2] - x, dy = this.keepY[k2] - y, d = dx * dx + dy * dy; if (d <= reach * reach && d < bd) { bd = d; bc = -2 - k2; bt = k2; } }
          const L = this.wlist[k2], n = this.wn[k2];
          for (let q = 0; q < n; q++) { const c = L[q]; if (this.wallHp[c] <= 0 || this.ter[c] !== T_WALL) continue; const dx = (c % N) + .5 - x, dy = ((c / N) | 0) + .5 - y, d = dx * dx + dy * dy; if (d < bd && (k !== ENG_TREB || d <= reach * reach)) { bd = d; bc = c; bt = k2; } } }
        if (bc <= -2) { this.ekind[i] = 2; this.ecell[i] = -2 - bc; this.etx[i] = this.keepX[this.ecell[i]]; this.ety[i] = this.keepY[this.ecell[i]]; return; }
        if (bc >= 0) { this.ekind[i] = 1; this.ecell[i] = bc; this.etx[i] = (bc % N) + .5; this.ety[i] = ((bc / N) | 0) + .5; return; }
        if (k === ENG_TREB) { const e = this._nearestEnemy(x, y, t, reach); if (e >= 0) { this.ekind[i] = 3; this.ecell[i] = e; return; } }
      }
      // kuch range mein nahi: aage badho -> (ram/tower/treb) sabse paas dushman keep ke gate-front; ballista = apni army ke saath
      if (k === ENG_BALL) { this.etx[i] = this.cenX[t]; this.ety[i] = this.cenY[t]; }
      else { const o = this.objTeam[t]; if (o >= 0) { this.etx[i] = this.keepX[o] + this.fx[o] * 3; this.ety[i] = this.keepY[o] + this.fy[o] * 3; } else { this.etx[i] = this.objX[t]; this.ety[i] = this.objY[t]; } }
    }
    _actEngine(i, t, dt) {
      const k = this.eng[i], S = ENG[k]; this.mx[i] = 0; this.my[i] = 0; if (this.cd[i] > 0) this.cd[i] -= dt; if (this.atkAnim[i] > 0) this.atkAnim[i] -= dt;
      if (this.rout[t]) { this.hp[i] -= 40 * dt; if (this.hp[i] <= 0) { this.stat2[10]++; this._kill(i, -1); return; } }   // stat2[10] = rout se mare (team khatam), combat nahi
      if (((i + this.tick) % 20) === 0 || (this.ekind[i] === 3 && !this.alive[this.ecell[i]])) this._engPick(i, t, k);
      const ek = this.ekind[i]; let tx = this.etx[i], ty = this.ety[i], inRange = false, c = this.ecell[i];
      if (ek === 3) { if (!this.alive[c] || this.team[c] === t) { this.ekind[i] = 0; this._engPick(i, t, k); return; } tx = this.x[c]; ty = this.y[c]; }
      const dx = tx - this.x[i], dy = ty - this.y[i], d2 = dx * dx + dy * dy; this.state[i] = ST_IDLE;
      if (ek >= 1 && ek <= 3) inRange = d2 <= S[3] * S[3];
      if (k === ENG_BALL && ek === 0) inRange = d2 < 36;                                              // ballista army ke 6 tile andar ruk jaata hai
      if (inRange && ek >= 1) {                                                                       // ATTACK
        this._setDir(i, dx, dy); this.state[i] = ST_ATK;
        if (k === ENG_TOWER) { this._latch(i, c, ek); return; }
        if (this.cd[i] > 0) return; this.cd[i] = S[5]; this.atkAnim[i] = 0.4; const dmg = S[4];
        if (ek === 1) { if (k === ENG_TREB) this._shot(this.x[i], this.y[i], tx, ty, 3); this._hitWall(c, dmg * (this.ter[c] === T_BARR ? 2 : 1), t); }
        else if (ek === 2) { if (k === ENG_TREB) this._shot(this.x[i], this.y[i], tx, ty, 3); this._damageKeep(c, Math.max(2, dmg - this.keepArmor[c] * 0.5)); }
        else { this._shot(this.x[i], this.y[i], tx, ty, k === ENG_TREB ? 3 : 2);
          if (k === ENG_TREB) this._splash(tx, ty, t, dmg * 0.5, 1.6, i); else this._hurt(c, Math.max(2, dmg - this.stat[(this.team[c] * NR + this.role[c]) * 8 + 2]), i); }
        return;
      }
      if (inRange && ek === 0) return;
      if (ek === 0 && k !== ENG_BALL) {                                                               // ESCORT: koi target nahi -> army se 5 tile se zyada aage mat jao (akele engine pehle mar jaate the: 77% destroyed)
        const cx = this.cenX[t] - tx, cy = this.cenY[t] - ty; if (d2 < cx * cx + cy * cy - 10 * Math.sqrt(cx * cx + cy * cy) + 25) return;   // (|e-t|^2 < (|c-t|-5)^2)
      }
      // MOVE (ram/tower seedha dushman diwar ki taraf; flow field se nadi/ped ke paar)
      let gx = tx, gy = ty; const bd = Math.sqrt(d2) || 1;
      if (this.arena && !this._clear(this.x[i], this.y[i], gx, gy) && this._flow(t, this.x[i], this.y[i])) { gx = this._s[5]; gy = this._s[6]; }
      const ddx = gx - this.x[i], ddy = gy - this.y[i], dd = Math.sqrt(ddx * ddx + ddy * ddy) || 1, s = Math.min(S[2] * dt, dd);
      this.mx[i] = ddx / dd * s; this.my[i] = ddy / dd * s; this._setDir(i, ddx, ddy); this.state[i] = ST_MOVE; this.animT[i] += dt * 1.2;
    }
    _splash(x, y, t, dmg, R, by) {                                                                     // trebuchet splash: grid ke 3x3 cells mein R tile ke andar dushman units (max 14)
      const cw = this.cw, cs = this.cellStart, ci = this.cellItems, al = this.alive, tm = this.team, mx = cw - 1; let cx = (x / CELL) | 0, cy = (y / CELL) | 0, cnt = 0, R2 = R * R;
      if (cx > mx) cx = mx; if (cy > mx) cy = mx; if (cx < 0) cx = 0; if (cy < 0) cy = 0;
      for (let yy = cy - 1; yy <= cy + 1 && cnt < 14; yy++) { if (yy < 0 || yy >= cw) continue;
        for (let xx = cx - 1; xx <= cx + 1 && cnt < 14; xx++) { if (xx < 0 || xx >= cw) continue; const c = yy * cw + xx;
          for (let k = cs[c], e = cs[c + 1]; k < e && cnt < 14; k++) { const j = ci[k]; if (!al[j] || tm[j] === t) continue; const dx = this.x[j] - x, dy = this.y[j] - y; if (dx * dx + dy * dy <= R2) { cnt++; this._hurt(j, dmg, by); } } } }
    }
    _latch(i, c, ek) {                                                                                 // siege tower diwar se laga: 6 tak diwar cells khul jaate hain (units upar se paar) jab tak tower zinda
      if (ek !== 1) return; const N = this.N, x = this.x[i], y = this.y[i]; let n = 0;
      for (let k = 0; k < 6; k++) if (this.ladder[i * 6 + k] >= 0) n++;
      if (n > 0) return;
      for (let yy = (y | 0) - 2; yy <= (y | 0) + 2 && n < 6; yy++) for (let xx = (x | 0) - 2; xx <= (x | 0) + 2 && n < 6; xx++) {
        if (xx < 0 || yy < 0 || xx >= N || yy >= N) continue; const q = yy * N + xx;
        if (this.ter[q] === T_WALL && this.blk[q] && this.wallOwner[q] !== this.team[i]) { this.blk[q] = 0; this.ladder[i * 6 + n++] = q; this.fldDirty = 1; this.stat2[6]++; } }
    }

    /* ------------ Ordara / My General tactical step: cooldowns, supply runners, camp fire, smart AI cries ------------ */
    _churnMud(gx, gy, amt) {
      if (!this.mudOn) return;
      const x = gx | 0, y = gy | 0, N = this.N; if (x < 0 || y < 0 || x >= N || y >= N) return;
      const q = y * N + x, v = this.mud[q] + amt; this.mud[q] = v > 255 ? 255 : v;
    }
    _tacticalStep(dt) {
      const cd = this.cryCd, ct = this.cryT;
      for (let i = 0; i < 4 * N_CRY; i++) { if (cd[i] > 0) cd[i] -= dt; if (ct[i] > 0) ct[i] -= dt; }
      for (let t = 0; t < 4; t++) {
        if (this.mergeCd[t] > 0) this.mergeCd[t] -= dt;
        if (!this.teamAlive[t]) continue;
        // camp damage check (every 4th tick for low cost)
        if ((this.tick & 3) === t && this.campHp[t] > 0) {
          const e = this._nearestEnemy(this.campX[t], this.campY[t], t, 2.8);
          if (e >= 0) {
            this.campHp[t] -= 14 * dt * 4;
            if (this.campHp[t] <= 0) this.campHp[t] = 0;
            if (!this.campFire[t] && this.campHp[t] <= this.campMax[t] * 0.5) {
              this.campFire[t] = 1; this.stat2[14]++; this._ev(EV_CAMP_FIRE, this.campX[t], this.campY[t], t, 0);
            }
          }
        }
        // supply runner pulse: tops up archers near camp or commander
        if ((this.supT[t] -= dt) <= 0) {
          this.supT[t] = this.campFire[t] ? SUP_EVERY * 2 : SUP_EVERY;
          const cx = this.campX[t], cy = this.campY[t], cid = this.cmdId[t], ox = cid >= 0 ? this.x[cid] : cx, oy = cid >= 0 ? this.y[cid] : cy;
          let got = 0;
          for (let i = 0, hi = this.hi; i < hi; i++) {
            if (!this.alive[i] || this.team[i] !== t || this.role[i] !== ROLE_RNG || this.ammo[i] >= ARCHER_AMMO) continue;
            const d1x = this.x[i] - cx, d1y = this.y[i] - cy, d2x = this.x[i] - ox, d2y = this.y[i] - oy;
            if (d1x * d1x + d1y * d1y <= 144 || d2x * d2x + d2y * d2y <= 100) {
              const na = this.ammo[i] + SUP_AMT; this.ammo[i] = na > ARCHER_AMMO ? ARCHER_AMMO : na; got++;
            }
          }
          if (got > 0) this.stat2[11] += got;
        }
        // non-cheating bot tactical cries + merge (same API as human; enabled via cfg.tacticalAI)
        if (this.tacticalAI && !this.human[t] && (this.aiTacT[t] -= dt) <= 0) {
          this.aiTacT[t] = 16 + (t << 1);
          let brk = 0, lowAm = 0, fighting = 0;
          for (let i = 0, hi = this.hi; i < hi; i++) {
            if (!this.alive[i] || this.team[i] !== t) continue;
            if (this.broken[i]) brk++;
            if (this.role[i] === ROLE_RNG && this.ammo[i] <= 4) lowAm++;
            if (this.state[i] === ST_ATK) fighting++;
          }
          if (brk >= 7) this.useWarCry(t, CRY_COURAGE);
          else if (lowAm >= 5) this.useWarCry(t, CRY_TRUE_AIM);
          else if (this.keepHp[t] < this.keepMax[t] * 0.7) this.useWarCry(t, CRY_STEADFAST);
          else if (fighting >= 14) this.useWarCry(t, CRY_FURY);
          else if (this.field[t] > 8 && this.field[t] < 30) this.mergeSquads(t);
        }
      }
    }
    setWeather(w) { this.weather = w & 3; }
    mudAt(gx, gy) { if (!this.mudOn) return 0; const x = gx | 0, y = gy | 0; return (x >= 0 && y >= 0 && x < this.N && y < this.N) ? this.mud[y * this.N + x] : 0; }
    useWarCry(t, cry) {
      if (!this.teamAlive[t] || cry < 0 || cry >= N_CRY) return false;
      const idx = t * N_CRY + cry; if (this.cryCd[idx] > 0) return false;
      this.cryCd[idx] = CRY_CD[cry]; if (CRY_DUR[cry] > 0) this.cryT[idx] = CRY_DUR[cry];
      const cid = this.cmdId[t], cx = cid >= 0 ? this.x[cid] : this.keepX[t], cy = cid >= 0 ? this.y[cid] : this.keepY[t];
      if (cry === CRY_COURAGE) {
        for (let i = 0, hi = this.hi; i < hi; i++) {
          if (!this.alive[i] || this.team[i] !== t) continue;
          const dx = this.x[i] - cx, dy = this.y[i] - cy;
          if (dx * dx + dy * dy <= 144) {
            const nm = this.morale[i] + 24; this.morale[i] = nm > 100 ? 100 : nm;
            if (this.broken[i]) { this.broken[i] = 0; this.stat2[4]++; }
          }
        }
      } else if (cry === CRY_TRUE_AIM) {
        for (let i = 0, hi = this.hi; i < hi; i++) {
          if (!this.alive[i] || this.team[i] !== t || this.role[i] !== ROLE_RNG) continue;
          const na = this.ammo[i] + 6; this.ammo[i] = na > ARCHER_AMMO ? ARCHER_AMMO : na;
        }
      }
      this.stat2[12]++; this._ev(EV_CRY, cx, cy, t, cry); return true;
    }
    mergeSquads(t) {
      if (!this.teamAlive[t] || this.mergeCd[t] > 0) return false;
      this.mergeCd[t] = MERGE_CD;
      const cid = this.cmdId[t], cx = cid >= 0 ? this.x[cid] : this.keepX[t], cy = cid >= 0 ? this.y[cid] : this.keepY[t];
      let slot = 0, merged = 0;
      for (let i = 0, hi = this.hi; i < hi; i++) {
        if (!this.alive[i] || this.team[i] !== t || this.role[i] === ROLE_CMD || this.role[i] === ROLE_SIEGE) continue;
        this.slot[i] = slot++ & 127;
        const dx = this.x[i] - cx, dy = this.y[i] - cy;
        if (dx * dx + dy * dy <= 196) {
          const nm = this.morale[i] + 12; this.morale[i] = nm > 100 ? 100 : nm;
          const nh = this.hp[i] + this.mhp[i] * 0.04; this.hp[i] = nh > this.mhp[i] ? this.mhp[i] : nh;
          if (this.broken[i] && this.morale[i] >= MORALE_RECOVER - 12) { this.broken[i] = 0; this.stat2[4]++; }
          merged++;
        }
      }
      this.stat2[13]++; this._ev(EV_MERGE, cx, cy, t, merged > 255 ? 255 : merged); return true;
    }
    archerAmmoAvg(t) {
      let s = 0, c = 0;
      for (let i = 0, hi = this.hi; i < hi; i++) if (this.alive[i] && this.team[i] === t && this.role[i] === ROLE_RNG) { s += this.ammo[i]; c++; }
      return c ? Math.round(s / c) : 0;
    }

    /* ------------ API for UI / input ------------ */
    setInput(t, dx, dy, run) {                       // ground-axis vector (normalized) + shift
      const l = Math.sqrt(dx * dx + dy * dy); if (l > 0) { dx /= l; dy /= l; }
      this.inX[t] = dx; this.inY[t] = dy; this.run[t] = run ? 1 : 0;
    }
    /* Group select + per-group orders + formation (UI/keys yahin se aate hain; sab O(1)) */
    selectGroups(t, mask) { this.selMask[t] = (mask & GRP_ALL) || GRP_ALL; }      // GRP_INF / GRP_RNG / GRP_CAV ka OR; 0 aaye to All
    setOrder(t, o) { const m = this.selMask[t]; for (let r = 0; r < 3; r++) if (m & (1 << r)) this.ordR[t * 4 + r] = o; }   // sirf SELECTED groups ko order
    selOrder(t) {                                    // selected groups ka common order; alag-alag ho to -1 (UI highlight ke liye)
      const m = this.selMask[t]; let o = -1;
      for (let r = 0; r < 3; r++) if (m & (1 << r)) { const v = this.ordR[t * 4 + r]; if (o === -1) o = v; else if (o !== v) return -1; }
      return o;
    }
    setFormation(t, f) { this.formation[t] = f % N_FORM; }
    cycleFormation(t) { this.formation[t] = (this.formation[t] + 1) % N_FORM; }
    remaining(t) { return this.field[t] + this.res[t * 3] + this.res[t * 3 + 1] + this.res[t * 3 + 2]; }
    popCount() { let n = 0; for (let t = 0; t < 4; t++) n += this.field[t]; return n; }
  }

  BattleSim.C = { ROLE_INF, ROLE_RNG, ROLE_CAV, ROLE_CMD, ROLE_SIEGE, NR, T_GRASS, T_WATER, T_BRIDGE, T_PLATEAU, T_WALL, T_TREE, T_BARR, T_RUBBLE, ENG_RAM, ENG_TOWER, ENG_TREB, ENG_BALL, MAXE, RING_HALF, RIVER_R, RIVER_W, PLATEAU_R, ST_IDLE, ST_MOVE, ST_ATK, ORDER_FOLLOW, ORDER_HOLD, ORDER_CHARGE, SIM_DT, MAXU, FIELD_CAP, KEEP_R,
    FORM_BLOB, FORM_LINE, FORM_WALL, FORM_WEDGE, FORM_PIKE, FORM_FEINT, N_FORM, GRP_INF, GRP_RNG, GRP_CAV, GRP_ALL,
    ARCHER_AMMO, CAMP_HP, WEATHER_CLEAR, WEATHER_RAIN, WEATHER_SNOW, WEATHER_DUSK, CRY_FURY, CRY_COURAGE, CRY_STEADFAST, CRY_SWIFT, CRY_TRUE_AIM, N_CRY, EV_MERGE, EV_CAMP_FIRE, EV_CRY };
  root.BattleSim = BattleSim;
  if (typeof module !== 'undefined') module.exports = { BattleSim };
})(typeof window !== 'undefined' ? window : globalThis);
// end of battle-sim.js -- tuning: stat multipliers _setupTeams mein, AI _act mein, constants upar. Naya role = ROLE_* + stat table + sprite row jodo.
// Update: Formations (Line/Shieldwall/Wedge via _formSlot), group select + per-group orders (ordR/selMask), Shieldwall ranged-DR (_shieldMit) jodey.
//   Naya formation = FORM_* + _formSlot ka ek branch (u/v offsets). order[] (team-wide) hata ke ordR[team*4+role] aaya -- UI ab selOrder() padhta hai.
