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
  const ROLE_INF = 0, ROLE_RNG = 1, ROLE_CAV = 2, ROLE_CMD = 3;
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
  const FORM_BLOB = 0, FORM_LINE = 1, FORM_WALL = 2, FORM_WEDGE = 3, N_FORM = 4;
  const GRP_INF = 1, GRP_RNG = 2, GRP_CAV = 4, GRP_ALL = 7;     // bitmask: bit r = role r (INF=0, RNG=1, CAV=2) -> (1 << role)
  // Shieldwall ability = data/civilizations-data.json -> abilityCatalog.shieldwallFormation ke params (roster.js mein catalog nahi aata,
  // isliye yahan mirror hai -- JSON badlo to yeh do numbers bhi badlo). 0.4 = ranged damage 40% kam; 81 = commander se 9 tiles^2 ke andar.
  const SHIELDWALL_RANGED_DR = 0.4, SHIELDWALL_BIND_R2 = 81;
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
      this.stat = new Float32Array(4 * 4 * 8);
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
      this.rank = new Uint16Array(n); this.roleN = new Uint16Array(16);            // rank[i] = apne role mein id-order index; roleN[team*4+role] = count (har tick rebuild)
      this._gx = 0; this._gy = 0; this._u = 0; this._v = 0;                        // scratch outputs (zero allocation)
      this.objTeam = new Int8Array(4).fill(-1); this.objX = z4(); this.objY = z4();
      this.cenX = z4(); this.cenY = z4(); this.cenN = new Int16Array(4); this.kills = new Int16Array(4); this.lost = new Int16Array(4);
      this.cmdId = new Int16Array(4).fill(-1); this.cmdT = z4(); this.inX = z4(); this.inY = z4(); this.run = new Uint8Array(4);
      this.fx = z4(); this.fy = z4(); this.slotCtr = new Uint16Array(4);
      this._nd2 = 0;
      this._setupTeams(cfg);
    }

    /* ------------ setup ------------ */
    _setupTeams(cfg) {
      const N = this.N, m = 7.5, c = N / 2;                     // castle corner margin
      // team 0 = S (player), 1 = W, 2 = N, 3 = E  (screen par neeche, left, upar, right)
      const spots = [[N - m, N - m], [m, N - m], [m, m], [N - m, m]];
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
        // stats
        const roles = R.roles;
        for (let r = 0; r < 3; r++) {
          const u = roles[r], o = (t * 4 + r) * 8;
          this.stat[o] = u.hp; this.stat[o + 1] = u.atk; this.stat[o + 2] = u.armor;
          this.stat[o + 3] = r === ROLE_RNG ? 1.5 + u.range * 1.1 : (r === ROLE_CAV ? 1.25 : 1.35);
          this.stat[o + 4] = u.speed * 1.25; this.stat[o + 5] = 1 / Math.max(0.3, u.aspd);
          this.stat[o + 6] = r === ROLE_CAV ? 0.4 : 0.3;
          this.stat[o + 7] = r === ROLE_RNG ? this.stat[o + 3] + 2.5 : (r === ROLE_CAV ? 9 : 7);
        }
        const i0 = (t * 4) * 8, o = (t * 4 + 3) * 8;                      // commander = strong infantry
        this.stat[o] = this.stat[i0] * 4; this.stat[o + 1] = this.stat[i0 + 1] * 1.8; this.stat[o + 2] = this.stat[i0 + 2] + 2;
        this.stat[o + 3] = 1.5; this.stat[o + 4] = 1.4; this.stat[o + 5] = 0.8; this.stat[o + 6] = 0.42; this.stat[o + 7] = 8;
        // army split (infantry 55 / ranged 28 / cavalry 17 %)
        const A = cfg.armies ? cfg.armies[t] : cfg.army;                                          // Campaign 'Fight': cfg.armies = [player, enemy, 0, 0] (0 = team shuru se khatam)
        if (A <= 0) { this.teamAlive[t] = 0; this.keepHp[t] = 0; this.rout[t] = 1; this.res[t * 3] = this.res[t * 3 + 1] = this.res[t * 3 + 2] = 0; continue; }
        this.res[t * 3] = Math.round(A * .55); this.res[t * 3 + 1] = Math.round(A * .28); this.res[t * 3 + 2] = A - this.res[t * 3] - this.res[t * 3 + 1];
        this.ordR[t * 4] = this.ordR[t * 4 + 1] = this.ordR[t * 4 + 2] = ORDER_FOLLOW;
        this.spawnT[t] = SPAWN_EVERY * (0.5 + 0.1 * t);
        this._spawnCommander(t);
        const initial = Math.round(A * INITIAL_FRAC);
        for (let k = 0; k < initial; k++) this._spawnNext(t, true);
      }
      this._pickObjectives();
    }

    _alloc(t, r, x, y) {
      if (this.nFree === 0) return -1;
      const i = this.free[--this.nFree], o = (t * 4 + r) * 8;
      this.alive[i] = 1; this.team[i] = t; this.role[i] = r; this.x[i] = this.px[i] = x; this.y[i] = this.py[i] = y;
      this.hp[i] = this.mhp[i] = this.stat[o]; this.cd[i] = this.rng() * 0.5; this.atkAnim[i] = 0; this.animT[i] = this.rng();
      this.chg[i] = 0; this.state[i] = ST_IDLE; this.target[i] = -1; this.slot[i] = this.slotCtr[t]++ & 127;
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
      this.alive[i] = 0; this.field[t]--; this.lost[t]++;
      if (by >= 0) this.kills[this.team[by]]++;
      this._ev(1, this.x[i], this.y[i], t, this.role[i]);
      if (this.cmdId[t] === i) { this.cmdId[t] = -1; this.cmdT[t] = CMD_RESPAWN; }
      this.target[i] = -1; this.free[this.nFree++] = i;
      let h = this.hi; while (h > 0 && !this.alive[h - 1]) h--; this.hi = h;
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
    /* (x,y) ke paas team t ka nearest DUSHMAN unit within R; id return, distance^2 -> this._nd2 */
    _nearestEnemy(x, y, t, R) {
      const cw = this.cw, cs = this.cellStart, ci = this.cellItems, al = this.alive, tm = this.team, X = this.x, Y = this.y;
      let cx0 = ((x - R) / CELL) | 0, cx1 = ((x + R) / CELL) | 0, cy0 = ((y - R) / CELL) | 0, cy1 = ((y + R) / CELL) | 0;
      if (cx0 < 0) cx0 = 0; if (cy0 < 0) cy0 = 0; if (cx1 >= cw) cx1 = cw - 1; if (cy1 >= cw) cy1 = cw - 1;
      let best = -1, bd = R * R;
      for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
        const c = cy * cw + cx;
        for (let k = cs[c], e = cs[c + 1]; k < e; k++) {
          const j = ci[k]; if (!al[j] || tm[j] === t) continue;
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
          if (k === t || !this.teamAlive[k]) continue;
          const d = Math.hypot(this.keepX[k] - this.cenX[t] || 0, this.keepY[k] - this.cenY[t] || 0) + (this.keepHp[k] / this.keepMax[k]) * 8 + this.rng() * 7;   // rng = tie-break (warna sab ek hi team ko chhodte)
          if (d < bs) { bs = d; best = k; }
        }
        this.objTeam[t] = best;
        if (best >= 0) {                                          // enemy keep ke gate-front tak
          this.objX[t] = this.keepX[best] + this.fx[best] * 3; this.objY[t] = this.keepY[best] + this.fy[best] * 3;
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
      for (let i = 0; i < hi; i++) if (al[i]) { const t = this.team[i]; this.cenX[t] += X[i]; this.cenY[t] += Y[i]; this.cenN[t]++; this.rank[i] = this.roleN[t * 4 + this.role[i]]++; }
      for (let t = 0; t < 4; t++) if (this.cenN[t]) { this.cenX[t] /= this.cenN[t]; this.cenY[t] /= this.cenN[t]; } else { this.cenX[t] = this.keepX[t]; this.cenY[t] = this.keepY[t]; }
      // commander ka heading: input ki taraf smooth ghumta hai (0.25/tick ~ 0.2 s). Ruka ho to purana heading rehta hai.
      for (let t = 0; t < 4; t++) if (this.human[t] && this.cmdId[t] >= 0 && (this.inX[t] !== 0 || this.inY[t] !== 0)) {
        let hx = this.hx[t] + (this.inX[t] - this.hx[t]) * 0.25, hy = this.hy[t] + (this.inY[t] - this.hy[t]) * 0.25; const hl = Math.sqrt(hx * hx + hy * hy);
        if (hl < 1e-3) { hx = this.inX[t]; hy = this.inY[t]; } else { hx /= hl; hy /= hl; }   // 180 deg palat par lerp 0 deta hai -> seedha input lo (NaN nahi)
        this.hx[t] = hx; this.hy[t] = hy;
      }
      if (this.tick % 100 === 1) this._pickObjectives();
      for (let i = 0; i < hi; i++) if (al[i]) this._act(i, dt);
      this._moveAndSeparate(dt);
      this._turrets(dt);
      this._spawning(dt);
      this._checkEnd();
    }

    _act(i, dt) {
      const t = this.team[i], r = this.role[i], so = (t * 4 + r) * 8, st = this.stat;
      if (this.cd[i] > 0) this.cd[i] -= dt;
      if (this.atkAnim[i] > 0) this.atkAnim[i] -= dt;
      if (this.rout[t]) { this.hp[i] -= 30 * dt; if (this.hp[i] <= 0) { this._kill(i, -1); return; } }
      const speed = st[so + 4], reach = st[so + 3], rad = st[so + 6];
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
        const e = this._nearestEnemy(this.x[i], this.y[i], t, aggro), ed2 = this._nd2;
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
        if (tgt >= 0) { tx = this.x[tgt]; ty = this.y[tgt]; rr = reach + rad + this.stat[(this.team[tgt] * 4 + this.role[tgt]) * 8 + 6]; }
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
            this._formSlot(t, r, this.rank[i], cx, cy); gx = this._gx; gy = this._gy;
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
      if (haveGoal && !isHumanCmd) {
        const dx = gx - this.x[i], dy = gy - this.y[i], d2 = dx * dx + dy * dy;
        if (d2 > 0.09) {
          const d = Math.sqrt(d2), s = Math.min(spd * dt, d);
          this.mx[i] = dx / d * s; this.my[i] = dy / d * s; this._setDir(i, dx, dy); moved = true;
          if (r === ROLE_CAV) this.chg[i] += s;
        } else return this._idle(i);
      }
      if (moved) { this.state[i] = ST_MOVE; this.animT[i] += dt * 1.6; if (isHumanCmd) { this.fx[t] = this.fx[t]; } } else this._idle(i);
    }
    _idle(i) { this.state[i] = ST_IDLE; this.chg[i] = 0; }

    /* ------------ formations: sirf slot function badalta hai, har unit ke liye O(1), koi loop/allocation nahi ------------
     * Local frame: u = commander ke aage (+), v = side. World = centre + heading*u + perp*v, perp = (-hy, hx) => formation commander ke facing ke saath ghoomti hai.
     * Slot spacing >= 0.7 tile (unit radius 0.3 -> diameter 0.6) warna separation units ko dhakelti rahegi. */
    _rowSlot(k, n, W, sp, u0, rs) {                         // n units ki rows (W per row), k-th unit; har row centered. Output -> this._u/_v
      const row = (k / W) | 0, left = n - row * W, len = left < W ? left : W;
      this._v = ((k - row * W) - (len - 1) * 0.5) * sp; this._u = u0 - row * rs;
    }
    _formSlot(t, r, k, cx, cy) {                            // (team, role, role-rank, commander pos) -> goal in this._gx/_gy
      const f = this.formation[t], b = t * 4, nI = this.roleN[b], nA = this.roleN[b + 1], nC = this.roleN[b + 2];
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
          this._v = side * ((half > 0 ? half : 0) + 1.4 + ((j / 6) | 0) * 0.9); this._u = 2.6 - (j % 6) * 0.9;   // flank par columns (6 lambe)
        }
      } else {                                              // FORM_WEDGE: infantry triangle (tip aage), archers andar/peeche, cav base ke dono kinare
        const dep = ISQRT[nI > 1 ? (nI > 128 ? 127 : nI - 1) : 0];   // last infantry row ka index
        if (r === ROLE_INF) { const q = ISQRT[k > 127 ? 127 : k]; this._u = 3.2 - q * 0.75; this._v = ((k - q * q) - q) * 0.75; }   // row q mein 2q+1 slots
        else if (r === ROLE_RNG) this._rowSlot(k, nA, 9, 0.85, 3.2 - (dep + 1) * 0.75 - 0.3, 0.85);
        else { this._v = side * (dep * 0.75 + 1.0); this._u = 3.2 - dep * 0.75 - j * 0.95; }
      }
      const hx = this.hx[t], hy = this.hy[t];
      this._gx = cx + hx * this._u - hy * this._v; this._gy = cy + hy * this._u + hx * this._v;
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
      const st = this.stat, r = this.role[i], t = this.team[i];
      this.cd[i] = st[so + 5]; this.atkAnim[i] = 0.3; const atk = st[so + 1];
      if (tgt >= 0) {
        const to = (this.team[tgt] * 4 + this.role[tgt]) * 8;
        let dmg = Math.max(1, atk - st[to + 2]);
        if (r === ROLE_RNG) {
          this._shot(this.x[i], this.y[i], this.x[tgt], this.y[tgt], 0);
          if (this.rng() < 0.15) return;                                          // 15% miss
          dmg *= this._shieldMit(tgt);                                            // Shieldwall: infantry par ranged damage kam (rng call order same -> determinism safe)
        } else if (r === ROLE_CAV && this.chg[i] >= 4) { dmg *= 1.75; this.chg[i] = 0; }   // charge bonus
        this.hp[tgt] -= dmg;
        if (this.hp[tgt] <= 0) this._kill(tgt, i);
      } else {
        const k = -2 - tgt; let dmg = Math.max(2, atk - this.keepArmor[k]); if (r === ROLE_CAV) dmg *= 0.6;
        if (r === ROLE_RNG) this._shot(this.x[i], this.y[i], this.keepX[k], this.keepY[k], 0);
        this._damageKeep(k, dmg);
      }
    }

    /* movement apply + separation (3x3 cells, max 10 neighbours) + keep collision + bounds */
    _moveAndSeparate(dt) {
      const hi = this.hi, X = this.x, Y = this.y, al = this.alive, cw = this.cw, cs = this.cellStart, ci = this.cellItems, co = this.cellOf, N = this.N;
      for (let i = 0; i < hi; i++) if (al[i]) { X[i] += this.mx[i]; Y[i] += this.my[i]; }
      for (let i = 0; i < hi; i++) {
        if (!al[i]) continue;
        const ri = this.stat[(this.team[i] * 4 + this.role[i]) * 8 + 6]; let c = co[i], pxs = 0, pys = 0, cnt = 0;
        if (c < 0) continue;
        const cx = c % cw, cy = (c / cw) | 0;
        for (let yy = cy - 1; yy <= cy + 1 && cnt < 10; yy++) { if (yy < 0 || yy >= cw) continue;
          for (let xx = cx - 1; xx <= cx + 1 && cnt < 10; xx++) { if (xx < 0 || xx >= cw) continue;
            const cc = yy * cw + xx;
            for (let k = cs[cc], e = cs[cc + 1]; k < e && cnt < 10; k++) {
              const j = ci[k]; if (j === i || !al[j]) continue; cnt++;
              const dx = X[i] - X[j], dy = Y[i] - Y[j], d2 = dx * dx + dy * dy, rs = ri + this.stat[(this.team[j] * 4 + this.role[j]) * 8 + 6];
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
      }
    }

    _turrets(dt) {
      for (let t = 0; t < 4; t++) {
        if (!this.teamAlive[t]) continue;
        if ((this.keepCd[t] -= dt) <= 0) {                                              // keep ke teer
          const e = this._nearestEnemy(this.keepX[t], this.keepY[t], t, KEEP_RANGE);
          if (e >= 0) { this.keepCd[t] = 1.1; this._shot(this.keepX[t], this.keepY[t], this.x[e], this.y[e], 1);
            this.hp[e] -= Math.max(1, 14 - this.stat[(this.team[e] * 4 + this.role[e]) * 8 + 2]) * this._shieldMit(e); if (this.hp[e] <= 0) this._kill(e, -1); }
          else this.keepCd[t] = 0.4;
        }
        for (let s = 0; s < 2; s++) {
          const ti = t * 2 + s; if ((this.towCd[ti] -= dt) > 0) continue;
          const e = this._nearestEnemy(this.towX[ti], this.towY[ti], t, TOWER_RANGE);
          if (e >= 0) { this.towCd[ti] = 1.4; this._shot(this.towX[ti], this.towY[ti], this.x[e], this.y[e], 1);
            this.hp[e] -= Math.max(1, 9 - this.stat[(this.team[e] * 4 + this.role[e]) * 8 + 2]) * this._shieldMit(e); if (this.hp[e] <= 0) this._kill(e, -1); }
          else this.towCd[ti] = 0.5;
        }
      }
    }

    _spawning(dt) {
      for (let t = 0; t < 4; t++) {
        if (!this.teamAlive[t]) continue;
        if (this.cmdId[t] < 0 && (this.field[t] > 0 || this.res[t * 3] + this.res[t * 3 + 1] + this.res[t * 3 + 2] > 0) && (this.cmdT[t] -= dt) <= 0) this._spawnCommander(t);   // army khatam = commander respawn nahi
        if ((this.spawnT[t] -= dt) <= 0) { this.spawnT[t] = SPAWN_EVERY; for (let k = 0; k < SQUAD; k++) if (!this._spawnNext(t, false)) break; }
      }
    }

    _checkEnd() {
      let n = 0, last = -1;
      for (let t = 0; t < 4; t++) {
        if (this.teamAlive[t] && this.field[t] <= 0 && this.res[t * 3] + this.res[t * 3 + 1] + this.res[t * 3 + 2] <= 0 ) { this.teamAlive[t] = 0; this.rout[t] = 1; }
        if (this.teamAlive[t]) { n++; last = t; }
      }
      for (let t = 0; t < 4; t++) if (this.human[t] && !this.teamAlive[t]) { this.over = true; this.winner = n === 1 ? last : -2; return; }   // player gaya = defeat
      if (n <= 1) { this.over = true; this.winner = last; }
    }

    /* ------------ API for UI / input ------------ */
    setInput(t, dx, dy, run) {                       // ground-axis vector (normalized) + shift
      const l = Math.hypot(dx, dy); if (l > 0) { dx /= l; dy /= l; }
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

  BattleSim.C = { ROLE_INF, ROLE_RNG, ROLE_CAV, ROLE_CMD, ST_IDLE, ST_MOVE, ST_ATK, ORDER_FOLLOW, ORDER_HOLD, ORDER_CHARGE, SIM_DT, MAXU, FIELD_CAP, KEEP_R,
    FORM_BLOB, FORM_LINE, FORM_WALL, FORM_WEDGE, N_FORM, GRP_INF, GRP_RNG, GRP_CAV, GRP_ALL };
  root.BattleSim = BattleSim;
  if (typeof module !== 'undefined') module.exports = { BattleSim };
})(typeof window !== 'undefined' ? window : globalThis);
// end of battle-sim.js -- tuning: stat multipliers _setupTeams mein, AI _act mein, constants upar. Naya role = ROLE_* + stat table + sprite row jodo.
// Update: Formations (Line/Shieldwall/Wedge via _formSlot), group select + per-group orders (ordR/selMask), Shieldwall ranged-DR (_shieldMit) jodey.
//   Naya formation = FORM_* + _formSlot ka ek branch (u/v offsets). order[] (team-wide) hata ke ordR[team*4+role] aaya -- UI ab selOrder() padhta hai.
