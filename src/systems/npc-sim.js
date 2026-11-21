/* npc-sim.js -- Open World ke NPC SIMULATION (pure logic: na Phaser, na DOM -> Node mein test/bench ho sakta hai).
 * KYA KARTA HAI: gaon waalon ko chalata hai: villagers ghumte/kheti karte/bazaar mein kharidari (stall ke paas ruk kar animation),
 * bachche ghar ke paas khelte, vendors apne stall par, ghode par savaar (horseman), aur border se main route par aate-jaate
 * travellers/couriers. Paas aane par idle chat line (bubble ka index) bhi yahin set hota hai.
 * KAISE KAAM KARTA HAI (performance -- CLAUDE.md rules):
 *   - MAXN = 80 NPC ka FIXED pool (SoA typed arrays + free-list): step ke andar koi allocation nahi. Zyada NPC kabhi nahi.
 *   - STREAMING: NPC sirf player ke paas wale gaon mein bante hain (spawnR) aur door jaane par (despawnR) hat jaate hain; spawn sirf
 *     screen ke bahar (nospawnR) hota hai taaki "pop-in" na dikhe. Door ka gaon = 0 cost.
 *   - LOD: player ke fullR ke andar har tick poora update; usse bahar har 4th tick (id+tick)%4 par dt*4 ke saath (staggered).
 *   - Goal chunne mein LOS check (<=24 samples, sirf naya goal chunte waqt); NPC-vs-NPC separation nahi (80 cap, soft crowd).
 *   - Fixed timestep 20 Hz (renderer px/py se interpolate karta hai). Deterministic: sirf seeded RNG (mulberry32), Math.random nahi.
 * Data: window.NPC_DATA (src/data/npc-data.js). Map: WorldMap.build() ka output. States: IDLE/WALK/SHOP/WORK/PLAY/VEND/PATH. */
(function (root) {
  'use strict';
  const MAXN = 80, SIM_DT = 0.05;
  const ST_IDLE = 0, ST_WALK = 1, ST_SHOP = 2, ST_WORK = 3, ST_PLAY = 4, ST_VEND = 5, ST_PATH = 6;
  const A_WANDER = 0, A_SHOP = 1, A_WORK = 2, A_REST = 3, A_PLAY = 4, A_VEND = 5, A_RIDE = 6, A_ROUTE = 7;       // behaviour codes (data ke naam -> code)
  const ACT_ID = { wander: A_WANDER, shop: A_SHOP, work: A_WORK, rest: A_REST, play: A_PLAY, vend: A_VEND, ride: A_RIDE, route: A_ROUTE };
  const AFTER_IDLE = 0, AFTER_SHOP = 1, AFTER_WORK = 2, AFTER_PLAY = 3;                                          // WALK poora hone ke baad kya
  const TAU4 = Math.PI / 4, LANE = 0.7, STALL_SLOTS = 3;
  const mulberry32 = (typeof module !== 'undefined' ? require('./world-map.js').WorldMap : root.WorldMap).mulberry32;

  class NpcSim {
    /* world = WorldMap.build() output, data = NPC_DATA, seed */
    constructor(world, data, seed) {
      const n = MAXN; this.world = world; this.data = data; this.N = world.N; this.rng = mulberry32((seed ^ 0x51ed270b) >>> 0);
      this.tick = 0; this.time = 0; this.hi = 0; this.alive = new Uint8Array(n);
      this.arch = new Uint8Array(n); this.vari = new Uint8Array(n); this.vil = new Int8Array(n).fill(-1);
      this.x = new Float32Array(n); this.y = new Float32Array(n); this.px = new Float32Array(n); this.py = new Float32Array(n);
      this.dir = new Uint8Array(n); this.state = new Uint8Array(n); this.timer = new Float32Array(n); this.animT = new Float32Array(n);
      this.gx = new Float32Array(n); this.gy = new Float32Array(n); this.spd = new Float32Array(n);
      this.after = new Uint8Array(n); this.force = new Int8Array(n).fill(-1); this.stuck = new Float32Array(n);
      this.shopTgt = new Int16Array(n).fill(-1); this.stallOf = new Int16Array(n).fill(-1);                   // shopTgt = kharidari wala stall; stallOf = vendor ka stall
      this.pathId = new Int8Array(n); this.pi = new Int16Array(n); this.pdir = new Int8Array(n); this.pend = new Int16Array(n);
      this.chatLine = new Int16Array(n).fill(-1); this.chatT = new Float32Array(n); this.chatCd = new Float32Array(n);
      this.free = new Int16Array(n); this.nFree = 0; for (let i = n - 1; i >= 0; i--) this.free[this.nFree++] = i;
      this.plx = world.spawn.x; this.ply = world.spawn.y; this.setView(26);
      this.count = 0; this.stat = new Int32Array(16);        // stat: 0 spawn 1 despawn 2 shop 3 work 4 play 5 chat 6 ride 7 route-end 8 stuck-repick
      this._ok = false;                                      // scratch (spawn pos validity)
      // ---- data -> typed tables (archetypes) ----
      const A = data.archetypes, na = this.na = A.length, st = data.styles;
      this.archStyle = new Uint8Array(na); this.archSpeed = new Float32Array(na); this.archWander = new Float32Array(na); this.archLeash = new Float32Array(na);
      this.actN = new Uint8Array(na); this.actCode = new Uint8Array(na * 4); this.actCum = new Uint16Array(na * 4);
      this.dur = new Float32Array(na * 8 * 2); this.idleLo = new Float32Array(na); this.idleHi = new Float32Array(na); this.archRoute = new Uint8Array(na); this.archIdx = {}; this.nLines = new Int16Array(na);
      this.quotaTown = new Uint8Array(na); this.quotaVil = new Uint8Array(na); this.quotaStalls = new Uint8Array(na); this.routeW = new Float32Array(na);
      A.forEach((a, k) => {
        this.archIdx[a.id] = k; this.archStyle[k] = st.indexOf(a.style); this.archSpeed[k] = a.speed; this.archWander[k] = a.wander || 0; this.archLeash[k] = a.leash || 0;
        this.actN[k] = a.acts.length; let c = 0; a.acts.forEach((q, m) => { this.actCode[k * 4 + m] = ACT_ID[q[0]]; c += q[1]; this.actCum[k * 4 + m] = c; });
        for (const key in a.dur) { const code = key === 'idle' ? 8 : ACT_ID[key]; if (code !== undefined && code < 8) { this.dur[(k * 8 + code) * 2] = a.dur[key][0]; this.dur[(k * 8 + code) * 2 + 1] = a.dur[key][1]; } }
        this.idleLo[k] = a.dur.idle ? a.dur.idle[0] : 1; this.idleHi[k] = a.dur.idle ? a.dur.idle[1] : 3;
        this.archRoute[k] = a.route ? 1 : 0; this.routeW[k] = a.weight || 0; this.nLines[k] = a.chat.length;
        if (a.quota === 'stalls') this.quotaStalls[k] = 1; else if (a.quota) { this.quotaTown[k] = a.quota.town; this.quotaVil[k] = a.quota.village; }
      });
      // ---- map -> flat tables (stalls/fields/houses/paths) ----
      const V = world.villages, nv = this.nv = V.length; this.cnt = new Int16Array(nv * na); this.travCnt = 0;
      this.vStall0 = new Int16Array(nv + 1); this.vField0 = new Int16Array(nv + 1); this.vHouse0 = new Int16Array(nv + 1);
      let ns = 0, nf = 0, nh = 0; V.forEach((v, k) => { this.vStall0[k] = ns; this.vField0[k] = nf; this.vHouse0[k] = nh; ns += v.stalls.length; nf += v.fields.length; nh += v.houses.length; });
      this.vStall0[nv] = ns; this.vField0[nv] = nf; this.vHouse0[nv] = nh;
      this.stCX = new Float32Array(ns); this.stCY = new Float32Array(ns); this.stVX = new Float32Array(ns); this.stVY = new Float32Array(ns);
      this.stBusy = new Uint8Array(ns); this.stVendor = new Int16Array(ns).fill(-1);
      this.fdX = new Float32Array(nf); this.fdY = new Float32Array(nf); this.fdW = new Float32Array(nf); this.fdH = new Float32Array(nf);
      this.hsX = new Float32Array(nh); this.hsY = new Float32Array(nh);
      V.forEach((v, k) => {
        v.stalls.forEach((s, m) => { const q = this.vStall0[k] + m; this.stCX[q] = s.custX; this.stCY[q] = s.custY; this.stVX[q] = s.vendX; this.stVY[q] = s.vendY; });
        v.fields.forEach((f, m) => { const q = this.vField0[k] + m; this.fdX[q] = f.x; this.fdY[q] = f.y; this.fdW[q] = f.w; this.fdH[q] = f.h; });
        v.houses.forEach((h, m) => { const q = this.vHouse0[k] + m; this.hsX[q] = h.doorX; this.hsY[q] = h.doorY; });
      });
      let tp = 0; world.paths.forEach(p => { tp += p.x.length; }); this.pOff = new Int16Array(world.paths.length + 1); this.pX = new Float32Array(tp); this.pY = new Float32Array(tp);
      tp = 0; world.paths.forEach((p, k) => { this.pOff[k] = tp; this.pX.set(p.x, tp); this.pY.set(p.y, tp); tp += p.x.length; }); this.pOff[world.paths.length] = tp;
      this.vCX = new Float32Array(nv); this.vCY = new Float32Array(nv); this.vR = new Float32Array(nv); this.vTown = new Uint8Array(nv); this.vPath = new Int8Array(nv);
      V.forEach((v, k) => { this.vCX[k] = v.hubX; this.vCY[k] = v.hubY; this.vR[k] = v.radius; this.vTown[k] = v.role === 'town' ? 1 : 0; this.vPath[k] = v.pathId; });
      this.routeEvery = data.sim.routeEvery; this.routeQuota = data.sim.routeQuota; this.routeTimer = 0;
      this.chatR2 = data.sim.chatRange * data.sim.chatRange; this.chatTime = data.sim.chatTime; this.chatCdLo = data.sim.chatCd[0]; this.chatCdHi = data.sim.chatCd[1];
    }

    /* Camera dikhne ka radius (ground tiles): renderer zoom/screen size se nikalta hai. Spawn isi se bahar hota hai (pop-in nahi). */
    setView(r) {
      this.viewR = r; this.noSpawn2 = (r + 3) * (r + 3); this.full2 = (r + 4) * (r + 4); this.spawn2 = (r + 14) * (r + 14); this.despawn2 = (r + 24) * (r + 24);
    }
    setPlayer(x, y) { this.plx = x; this.ply = y; }

    /* ------------ helpers ------------ */
    _dir(i, dx, dy) {                                        // ground vector -> 8-dir sprite row (BattleSim._setDir jaisa: 0=S,1=SE,2=E,...)
      if (dx * dx + dy * dy < 1e-6) return;
      const q = Math.round((TAU4 - Math.atan2(dy, dx)) / TAU4); this.dir[i] = ((q % 8) + 8) % 8;
    }
    _solidAt(x, y) { const N = this.N; const i = x | 0, j = y | 0; return x < 0.5 || y < 0.5 || x > N - 0.5 || y > N - 0.5 || this.world.solid[j * N + i] === 1; }
    _blk(x, y, r) { return this._solidAt(x - r, y - r) || this._solidAt(x + r, y - r) || this._solidAt(x - r, y + r) || this._solidAt(x + r, y + r); }
    _los(x0, y0, x1, y1) {                                   // seedha raasta khula hai? (0.5 tile ke steps)
      const dx = x1 - x0, dy = y1 - y0, n = Math.min(24, Math.ceil(Math.sqrt(dx * dx + dy * dy) * 2));
      for (let k = 1; k <= n; k++) if (this._solidAt(x0 + dx * k / n, y0 + dy * k / n)) return false;
      return true;
    }
    _rr(lo, hi) { return lo + (hi - lo) * this.rng(); }
    _release(i) {                                            // stall slot / vendor slot wapas (NPC hat raha ya kaam badal raha)
      if (this.shopTgt[i] >= 0) { this.stBusy[this.shopTgt[i]]--; this.shopTgt[i] = -1; }
    }
    _free(i) {                                               // NPC pool mein wapas
      this._release(i); const a = this.arch[i], v = this.vil[i];
      if (this.stallOf[i] >= 0) { this.stVendor[this.stallOf[i]] = -1; this.stallOf[i] = -1; }
      if (v >= 0) this.cnt[v * this.na + a]--; else this.travCnt--;
      this.alive[i] = 0; this.count--; this.chatLine[i] = -1; this.free[this.nFree++] = i; this.stat[1]++;
      let h = this.hi; while (h > 0 && !this.alive[h - 1]) h--; this.hi = h;
    }
    _alloc(a, v, x, y) {
      if (this.nFree === 0) return -1;
      const i = this.free[--this.nFree]; this.alive[i] = 1; this.arch[i] = a; this.vil[i] = v;
      this.vari[i] = v >= 0 ? (v + ((this.rng() * 2) | 0)) % 3 : (this.rng() * 3) | 0;
      this.x[i] = this.px[i] = x; this.y[i] = this.py[i] = y; this.spd[i] = this.archSpeed[a] * (0.9 + 0.2 * this.rng());
      this.dir[i] = (this.rng() * 8) | 0; this.state[i] = ST_IDLE; this.timer[i] = this._rr(0.2, 2); this.animT[i] = this.rng() * 4;
      this.force[i] = -1; this.stuck[i] = 0; this.shopTgt[i] = -1; this.stallOf[i] = -1; this.chatLine[i] = -1; this.chatT[i] = 0; this.chatCd[i] = this._rr(2, 10);
      if (i >= this.hi) this.hi = i + 1; this.count++; this.stat[0]++;
      if (v >= 0) this.cnt[v * this.na + a]++; else this.travCnt++;
      return i;
    }

    /* ------------ spawn (streaming) ------------ */
    _visibleSpot(x, y, warm) { const dx = x - this.plx, dy = y - this.ply; return !warm && dx * dx + dy * dy < this.noSpawn2; }   // true = screen ke andar (spawn mat karo)
    _spawnVillage(v, a, warm) {                              // gaon v mein archetype a ka ek NPC; -1 = abhi nahi
      const A = this.data.archetypes[a], vr = this.vR[v], hx = this.vCX[v], hy = this.vCY[v];
      if (A.quota === 'stalls') {                            // vendor: pehla bina-vendor stall
        for (let s = this.vStall0[v]; s < this.vStall0[v + 1]; s++) if (this.stVendor[s] < 0) {
          if (this._visibleSpot(this.stVX[s], this.stVY[s], warm)) return -1;
          const i = this._alloc(a, v, this.stVX[s], this.stVY[s]); if (i < 0) return -1;
          this.stVendor[s] = i; this.stallOf[i] = s; this.state[i] = ST_VEND; this.dir[i] = 0; this.timer[i] = this._rr(3, 6); return i;
        } return -1;
      }
      let x = 0, y = 0, ok = false;
      for (let t = 0; t < 8 && !ok; t++) {
        if (A.id === 'child' && this.vHouse0[v + 1] > this.vHouse0[v]) {                                    // bachche ghar ke darwaze ke paas
          const h = this.vHouse0[v] + ((this.rng() * (this.vHouse0[v + 1] - this.vHouse0[v])) | 0); x = this.hsX[h] + this._rr(-1.5, 1.5); y = this.hsY[h] + this._rr(0, 2);
        } else if (A.id === 'horseman') {
          const pid = this.vPath[v] >= 0 ? this.vPath[v] : 0;                                                  // gaon ki branch road (town = main route)
          if (pid === 0) { x = hx + this._rr(-10, 10); y = this.world.routeY(x); } else { const k = this.pOff[pid + 1] - 1; x = this.pX[k]; y = this.pY[k]; }   // branch ka gaon-wala chhor
        } else { const ang = this.rng() * 6.283, r = Math.sqrt(this.rng()) * vr * 0.8; x = hx + Math.cos(ang) * r; y = hy + Math.sin(ang) * r; }
        ok = !this._blk(x, y, 0.3) && !this._visibleSpot(x, y, warm);
      }
      if (!ok) return -1;
      const i = this._alloc(a, v, x, y); if (i < 0) return -1;
      if (A.id === 'horseman') { this.pathId[i] = this.vPath[v] >= 0 ? this.vPath[v] : 0; this._pickRide(i, true); }
      return i;
    }
    _spawnRoute(warm) {                                      // border/route par traveller ya courier
      const P = this.pOff, n = P[1] - P[0]; let a = this.archIdx.traveller, tw = 0;
      for (let k = 0; k < this.na; k++) tw += this.routeW[k];
      let r = this.rng() * tw; for (let k = 0; k < this.na; k++) { if (this.archRoute[k]) { if (r < this.routeW[k]) { a = k; break; } r -= this.routeW[k]; } }
      for (let t = 0; t < 10; t++) {
        const k = (this.rng() * n) | 0, x = this.pX[k], y = this.pY[k], dx = x - this.plx, dy = y - this.ply, d2 = dx * dx + dy * dy;
        if (d2 > this.spawn2 || (!warm && d2 < this.noSpawn2)) continue;                                   // bahar/dikhne wali jagah nahi
        const i = this._alloc(a, -1, x, y); if (i < 0) return -1;
        let pd = this.rng() < 0.5 ? 1 : -1; const k2 = k + pd;                                           // 70%: player ki taraf aate hue (taaki dikhein)
        if (k2 >= 0 && k2 < n && this.rng() < 0.7) { const ex = this.pX[k2] - this.plx, ey = this.pY[k2] - this.ply; if (ex * ex + ey * ey > d2) pd = -pd; }
        this.pathId[i] = 0; this.pdir[i] = pd; this.pi[i] = Math.max(0, Math.min(n - 1, k + pd)); this.pend[i] = pd > 0 ? n - 1 : 0;
        this.state[i] = ST_PATH; this.timer[i] = 0; this._dir(i, this.pX[this.pi[i]] - x, this.pY[this.pi[i]] - y); return i;
      }
      return -1;
    }
    _spawnTick(warm) {                                       // 0.5 s mein ek baar (staggered); warm = shuruaat (sab ek saath)
      let budget = warm ? 999 : 4;
      for (let v = 0; v < this.nv && budget > 0; v++) {
        const dx = this.vCX[v] - this.plx, dy = this.vCY[v] - this.ply; if (dx * dx + dy * dy > this.spawn2) continue;              // door ka gaon = skip
        for (let a = 0; a < this.na && budget > 0; a++) {
          if (this.archRoute[a]) continue;
          const q = this.quotaStalls[a] ? this.vStall0[v + 1] - this.vStall0[v] : (this.vTown[v] ? this.quotaTown[a] : this.quotaVil[a]);
          while (this.cnt[v * this.na + a] < q && budget > 0) { if (this._spawnVillage(v, a, warm) < 0) break; budget--; }
        }
      }
    }

    /* ------------ behaviour picking ------------ */
    _pick(i) {
      const a = this.arch[i]; let act = this.force[i]; this.force[i] = -1;
      if (act < 0) { const tot = this.actCum[a * 4 + this.actN[a] - 1]; let r = this.rng() * tot, m = 0; while (m < this.actN[a] - 1 && r >= this.actCum[a * 4 + m]) m++; act = this.actCode[a * 4 + m]; }
      this._release(i);
      const v = this.vil[i], x = this.x[i], y = this.y[i];
      switch (act) {
        case A_WANDER: case A_REST: {
          if (act === A_REST) { this._idle(i, this.dur[(a * 8 + A_REST) * 2], this.dur[(a * 8 + A_REST) * 2 + 1]); return; }
          const wr = this.archWander[a] || 6, lash = this.archLeash[a], bx = lash > 0 && v >= 0 ? this._homeX(i) : x, by = lash > 0 && v >= 0 ? this._homeY(i) : y;
          for (let t = 0; t < 5; t++) {
            const ang = this.rng() * 6.283, r = 2 + this.rng() * (wr - 2), gx = bx + Math.cos(ang) * r, gy = by + Math.sin(ang) * r;
            if (this._blk(gx, gy, 0.3) || !this._los(x, y, gx, gy)) continue;
            if (v >= 0) { const dx = gx - this.vCX[v], dy = gy - this.vCY[v], lim = this.vR[v] + 6; if (dx * dx + dy * dy > lim * lim) continue; }       // gaon se bahut door nahi
            this._walk(i, gx, gy, AFTER_IDLE); return;
          }
          this._idle(i, 1, 2); return;
        }
        case A_SHOP: {
          if (v < 0) { this._idle(i, 1, 2); return; }
          const s0 = this.vStall0[v], sn = this.vStall0[v + 1] - s0; if (sn === 0) { this._idle(i, 1, 2); return; }
          const st = (this.rng() * sn) | 0;
          for (let m = 0; m < sn; m++) {
            const s = s0 + (st + m) % sn; if (this.stBusy[s] >= STALL_SLOTS) continue;
            const slot = this.stBusy[s], gx = this.stCX[s] + (slot - 1) * 0.55, gy = this.stCY[s];
            if (!this._los(x, y, gx, gy)) {                                                                    // seedha raasta band -> pehle plaza centre, phir dobara try
              const hx = x - this.vCX[v], hy = y - this.vCY[v]; if (hx * hx + hy * hy < 1) continue;       // already centre par hain -> doosra stall dekho
              this.force[i] = A_SHOP; this._walk(i, this.vCX[v], this.vCY[v], AFTER_IDLE); return;
            }
            this.stBusy[s]++; this.shopTgt[i] = s; this._walk(i, gx, gy, AFTER_SHOP); return;
          }
          this._idle(i, 1, 3); return;
        }
        case A_WORK: {
          const f0 = v >= 0 ? this.vField0[v] : 0, fn = v >= 0 ? this.vField0[v + 1] - f0 : 0; if (fn === 0) { this._idle(i, 1, 3); return; }
          const f = f0 + ((this.rng() * fn) | 0), gx = this.fdX[f] + 0.5 + this.rng() * (this.fdW[f] - 1), gy = this.fdY[f] + 0.5 + this.rng() * (this.fdH[f] - 1);
          if (!this._los(x, y, gx, gy)) { const hx = x - this.vCX[v], hy = y - this.vCY[v]; if (hx * hx + hy * hy < 1) { this._idle(i, 1, 3); return; } this.force[i] = A_WORK; this._walk(i, this.vCX[v], this.vCY[v], AFTER_IDLE); return; }
          this._walk(i, gx, gy, AFTER_WORK); return;
        }
        case A_PLAY: {
          const hx = this._homeX(i), hy = this._homeY(i), lash = this.archLeash[a] || 5;
          for (let t = 0; t < 5; t++) {
            const ang = this.rng() * 6.283, r = 0.5 + this.rng() * lash, gx = hx + Math.cos(ang) * r, gy = hy + Math.sin(ang) * r;
            if (this._blk(gx, gy, 0.3) || !this._los(x, y, gx, gy)) continue; this._walk(i, gx, gy, AFTER_PLAY); return;
          }
          this._idle(i, 1, 2); return;
        }
        case A_RIDE: this._pickRide(i, false); return;
        default: this._idle(i, 1, 2);
      }
    }
    _homeX(i) { const v = this.vil[i], n = this.vHouse0[v + 1] - this.vHouse0[v]; return n > 0 ? this.hsX[this.vHouse0[v] + (i % n)] : this.vCX[v]; }    // NPC ka "ghar" = id se tay ghar ka darwaza
    _homeY(i) { const v = this.vil[i], n = this.vHouse0[v + 1] - this.vHouse0[v]; return n > 0 ? this.hsY[this.vHouse0[v] + (i % n)] : this.vCY[v]; }
    _idle(i, lo, hi) { this.state[i] = ST_IDLE; this.timer[i] = this._rr(lo, hi); }
    _walk(i, gx, gy, after) {
      this.gx[i] = gx; this.gy[i] = gy; this.after[i] = after; this.state[i] = ST_WALK; this.stuck[i] = 0;
      const dx = gx - this.x[i], dy = gy - this.y[i]; this.timer[i] = Math.sqrt(dx * dx + dy * dy) / this.spd[i] * 2 + 3;      // max chalne ka samay (atak jaye to timeout)
    }
    _pickRide(i, first) {                                    // gaon ki road par kisi random point tak savari
      const pid = this.pathId[i], n = this.pOff[pid + 1] - this.pOff[pid]; let target = (this.rng() * n) | 0;
      if (first) { const k = this._nearestIdx(pid, this.x[i], this.y[i]); this.pi[i] = k; if (target === k) target = (k + n - 1) % n; }
      else if (target === this.pi[i]) target = (target + 1) % n;
      if (pid === 0) { const c = this._nearestIdx(0, this.vCX[this.vil[i]], this.vCY[this.vil[i]]); target = Math.max(0, Math.min(n - 1, c + (((this.rng() * 11) | 0) - 5))); }    // town: route par aas-paas
      this.pend[i] = target; this.pdir[i] = target >= this.pi[i] ? 1 : -1; this.state[i] = ST_PATH; this.timer[i] = 0; this.stat[6]++;
    }
    _nearestIdx(pid, x, y) { let best = 0, bd = 1e9; for (let k = this.pOff[pid], e = this.pOff[pid + 1], q = 0; k < e; k++, q++) { const dx = this.pX[k] - x, dy = this.pY[k] - y, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = q; } } return best; }

    /* ------------ one step ------------ */
    warmStart() { this._spawnTick(true); for (let k = 0; k < this.routeQuota >> 1; k++) this._spawnRoute(true); for (let i = 0; i < this.hi; i++) if (this.alive[i]) { this.px[i] = this.x[i]; this.py[i] = this.y[i]; } }
    step() {
      const dt = SIM_DT, hi = this.hi; this.tick++; this.time += dt;
      for (let i = 0; i < hi; i++) if (this.alive[i]) { this.px[i] = this.x[i]; this.py[i] = this.y[i]; }
      if (this.tick % 10 === 0) this._spawnTick(false);
      if ((this.routeTimer -= dt) <= 0) { this.routeTimer = this.routeEvery; if (this.travCnt < this.routeQuota) this._spawnRoute(false); }
      for (let i = 0; i < hi; i++) {
        if (!this.alive[i]) continue;
        const dx = this.x[i] - this.plx, dy = this.y[i] - this.ply, d2 = dx * dx + dy * dy;
        if (d2 > this.despawn2) { this._free(i); continue; }
        if (d2 <= this.full2) this._act(i, dt, d2); else if (((i + this.tick) & 3) === 0) this._act(i, dt * 4, d2);
      }
    }

    /* Interact (touch "TALK" button / E key): player ke sabse paas ka zinda NPC (ya vendor) r2 = max ground-dist^2 ke andar. O(hi<=80), sirf ~4 Hz / button press par, allocation nahi. */
    nearestNpc(r2) {
      let best = -1, bd = r2;
      for (let i = 0; i < this.hi; i++) { if (!this.alive[i]) continue; const dx = this.x[i] - this.plx, dy = this.y[i] - this.ply, d = dx * dx + dy * dy; if (d <= bd) { bd = d; best = i; } }
      return best;
    }
    talkTo(i) {                                                // us NPC ki chat line turant (apni seeded rng se -- determinism same)
      if (i < 0 || !this.alive[i]) return;
      this.chatLine[i] = (this.rng() * this.nLines[this.arch[i]]) | 0; this.chatT[i] = this.chatTime; this.chatCd[i] = this._rr(this.chatCdLo, this.chatCdHi); this.stat[5]++;
    }

    _act(i, dt, d2) {
      const st = this.state[i], a = this.arch[i];
      // ---- chat bubble timers ----
      if (this.chatT[i] > 0) { this.chatT[i] -= dt; if (this.chatT[i] <= 0) this.chatLine[i] = -1; }
      else if ((this.chatCd[i] -= dt) <= 0) {
        if (d2 <= this.chatR2) { this.chatLine[i] = (this.rng() * this.nLines[a]) | 0; this.chatT[i] = this.chatTime; this.stat[5]++; }
        this.chatCd[i] = this._rr(this.chatCdLo, this.chatCdHi);
      }
      if (this.chatT[i] > 0 && (st === ST_IDLE || st === ST_VEND)) this._dir(i, this.plx - this.x[i], this.ply - this.y[i]);   // baat karte waqt player ki taraf mudo
      switch (st) {
        case ST_IDLE: if ((this.timer[i] -= dt) <= 0) this._pick(i); break;
        case ST_WALK: {
          if ((this.timer[i] -= dt) <= 0) { this._idle(i, 0.3, 1); this._release(i); break; }                // timeout
          if (this._move(i, this.gx[i], this.gy[i], dt, 0.25)) this._arrive(i);
          break;
        }
        case ST_SHOP: case ST_WORK: case ST_PLAY: this.animT[i] += dt; if ((this.timer[i] -= dt) <= 0) { this._release(i); this._idle(i, this.idleLo[a], this.idleHi[a]); } break;
        case ST_VEND: this.animT[i] += dt; break;                                                            // vendor hamesha stall par (gesture render mein animT se)
        case ST_PATH: this._followPath(i, dt); break;
      }
    }
    _arrive(i) {
      const a = this.arch[i], af = this.after[i];
      if (af === AFTER_SHOP) { this.state[i] = ST_SHOP; this._dir(i, 0, -1); this.timer[i] = this._rr(this.dur[(a * 8 + A_SHOP) * 2], this.dur[(a * 8 + A_SHOP) * 2 + 1]); this.stat[2]++; }
      else if (af === AFTER_WORK) { this.state[i] = ST_WORK; this._dir(i, this.rng() - .5, this.rng() - .5); this.timer[i] = this._rr(this.dur[(a * 8 + A_WORK) * 2], this.dur[(a * 8 + A_WORK) * 2 + 1]); this.stat[3]++; }
      else if (af === AFTER_PLAY) { this.state[i] = ST_PLAY; this.timer[i] = this._rr(this.dur[(a * 8 + A_PLAY) * 2], this.dur[(a * 8 + A_PLAY) * 2 + 1]); this.stat[4]++; }
      else this._idle(i, this.idleLo[a], this.idleHi[a]);
    }
    /* (gx,gy) ki taraf badho (X/Y alag collision -> deewar par slide). True = pahunch gaya. Atak jaye (1.2 s) to naya goal. */
    _move(i, gx, gy, dt, arrive) {
      const x = this.x[i], y = this.y[i], dx = gx - x, dy = gy - y, d = Math.sqrt(dx * dx + dy * dy), step = this.spd[i] * dt;
      if (d <= arrive) return true;
      const s = Math.min(step, d), mx = dx / d * s, my = dy / d * s, r = this.archStyle[this.arch[i]] === 3 ? 0.3 : 0.2;                                  // rider (style 3) ka collision radius bada
      let nx = x, ny = y; if (!this._blk(x + mx, y, r)) nx = x + mx; if (!this._blk(nx, y + my, r)) ny = y + my;
      const moved = Math.abs(nx - x) + Math.abs(ny - y); this.x[i] = nx; this.y[i] = ny; this._dir(i, dx, dy); this.animT[i] += dt * (0.9 + this.spd[i] * 0.55);
      // atak gaye (1.2 s): path par ho to agla waypoint (return true), warna naya goal chuno
      if (moved < s * 0.25) { if ((this.stuck[i] += dt) > 1.2) { this.stat[8]++; this._release(i); this.stuck[i] = 0; if (this.state[i] === ST_PATH) return true; this._idle(i, 0.2, 0.8); } } else this.stuck[i] = 0;
      return false;
    }
    _followPath(i, dt) {
      const pid = this.pathId[i], base = this.pOff[pid], n = this.pOff[pid + 1] - base, k = this.pi[i], dirn = this.pdir[i];
      const tx = this.pX[base + k], ty = this.pY[base + k]; let ox = 0, oy = 0;
      const pk = k - dirn; if (pk >= 0 && pk < n) { const sx = tx - this.pX[base + pk], sy = ty - this.pY[base + pk], sl = Math.sqrt(sx * sx + sy * sy) || 1; ox = -sy / sl * LANE; oy = sx / sl * LANE; }   // seedhe haath ki lane
      if (this._move(i, tx + ox, ty + oy, dt, 0.5)) {
        if (k === this.pend[i]) {
          if (this.archRoute[this.arch[i]]) { this.stat[7]++; this._free(i); return; }                       // route ke chhor par pahunche -> map se bahar
          this._idle(i, this.idleLo[this.arch[i]], this.idleHi[this.arch[i]]); return;                          // horseman: ruko, phir naya target
        }
        this.pi[i] = k + dirn;
      }
    }
  }
  NpcSim.C = { MAXN, SIM_DT, ST_IDLE, ST_WALK, ST_SHOP, ST_WORK, ST_PLAY, ST_VEND, ST_PATH };
  root.NpcSim = NpcSim;
  if (typeof module !== 'undefined') module.exports = { NpcSim };
})(typeof window !== 'undefined' ? window : globalThis);
// end of npc-sim.js -- naya behaviour: ACT_ID + _pick ka ek case + data mein acts. Naya state: ST_* + _act switch + renderer frame (GameScene._renderNpcs).
// Horseman idle ke baad _pick -> A_RIDE -> _pickRide: path par naya target. Vendor/stall slots: stBusy (customers) + stVendor.
