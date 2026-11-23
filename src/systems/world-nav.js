/* world-nav.js -- Overworld NAVIGATION (pure logic: na Phaser, na DOM -> Node mein test ho sakta hai, tools/bench-nav.js).
 * KYA KARTA HAI: "Crown Basin" map (data/worldmap.json + worldmap.bin) par party ka raasta nikalta hai, speed/clock formula deta hai.
 *   - terrain/owner = bin ke typed-array views (zero copy); cost(x,y): road cell = ROAD_MUL, warna terrain ka runCost (255 = blocked).
 *   - ROAD GRAPH: node = settlement (S ~50), edge = road polyline. Floyd-Warshall ek baar (S^3 = 125k ops, ~1 ms) -> dist[S*S] + next-hop nxt[S*S].
 *   - route(sx,sy,tx,ty,targetNode,out): 2 candidate -- (a) DIRECT (seedha LOS, <= MAX_DIRECT cell) (b) ROAD: start -> nazdeek road point (<= MAX_OFF, LOS clear)
 *     -> next-hop se road graph -> target ke nazdeek road point -> target. Jo sasta (time-cost) woh. Output = waypoint (x,y) pairs, caller ka preallocated Float32Array.
 *   - partySpeed() = Phase 0 formula: 5*(1+0.6*mounted)*(1-min(0.4,size/500))*(night?0.8:1)*morale, cells/s = speed*SPEED_K (speed 5 ~ 0.57 cell/s).
 * COMPLEXITY: snap = O(total road segments ~600), route = O(1) (4 combos), los = O(len/0.4). Sab sirf tap par (event), per-frame nahi. Space: ~15 KB.
 * Coordinates: cell units, float; cell (i,j) ka centre = (i+.5, j+.5). */
(function (root) {
  'use strict';
  const ROAD_MUL = 0.75;           // road par cell cost (kam = tez). yeh badlo to road ka fayda badlega
  const MAX_OFF = 16;              // off-road leg ki max lambai (cells) road tak / road se
  const MAX_DIRECT = 26;           // seedha off-road safar ki max lambai
  /* TRAVEL SPEED TUNING (ek hi constant): speed 5 party (size 30, 20% mounted) ~ 0.76 cell/s off-road, road par /ROAD_MUL => ~1.0 cell/s.
   * Measured (bench-nav.js): sabse lambi route (Per-Hapi -> Hollow Vale, corner se corner) 1x par ~225 s (3.75 min), 4x par ~56 s, average trip ~117 s.
   * Tez/dheema karna ho to sirf SPEED_K badlo (0.145 -> bada = tez) aur `node tools/bench-nav.js` se naya crossing time dekho. Road bonus = ROAD_MUL. */
  const SPEED_K = 0.145;
  const INF = 1e9, STEP = 0.4;     // LOS sample step (cells)

  function create(J, bin) {
    const W = J.W, NN = W * W, S = J.settlements.length, E = J.edges.length;
    const ter = bin.subarray(0, NN), own = bin.subarray(NN, 2 * NN), run = Float32Array.from(J.runCost);
    const sx = new Float32Array(S), sy = new Float32Array(S);
    for (let i = 0; i < S; i++) { sx[i] = J.settlements[i].x + .5; sy[i] = J.settlements[i].y + .5; }
    // ---- edges: polyline (Float32 x,y pairs) + cumulative length ----
    const ePts = [], eCum = [], eLen = new Float32Array(E), eA = new Int16Array(E), eB = new Int16Array(E);
    for (let e = 0; e < E; e++) {
      const p = J.edges[e].pts, n = p.length >> 1, a = new Float32Array(p.length), c = new Float32Array(n);
      for (let i = 0; i < n; i++) { a[2 * i] = p[2 * i] + .5; a[2 * i + 1] = p[2 * i + 1] + .5; if (i) c[i] = c[i - 1] + Math.hypot(a[2 * i] - a[2 * i - 2], a[2 * i + 1] - a[2 * i - 1]); }
      ePts.push(a); eCum.push(c); eLen[e] = c[n - 1]; eA[e] = J.edges[e].a; eB[e] = J.edges[e].b;
    }
    // ---- all-pairs shortest (Floyd-Warshall): dist = road cost (len*ROAD_MUL), nxt = agla node, nxtE = us hop ka edge ----
    const dist = new Float32Array(S * S).fill(INF), nxt = new Int16Array(S * S).fill(-1), edgeOf = new Int16Array(S * S).fill(-1);
    for (let i = 0; i < S; i++) { dist[i * S + i] = 0; nxt[i * S + i] = i; }
    for (let e = 0; e < E; e++) { const a = eA[e], b = eB[e], w = eLen[e] * ROAD_MUL; if (w < dist[a * S + b]) { dist[a * S + b] = dist[b * S + a] = w; nxt[a * S + b] = b; nxt[b * S + a] = a; edgeOf[a * S + b] = edgeOf[b * S + a] = e; } }
    for (let k = 0; k < S; k++) for (let i = 0; i < S; i++) { const dik = dist[i * S + k]; if (dik >= INF) continue;
      for (let j = 0; j < S; j++) { const d = dik + dist[k * S + j]; if (d < dist[i * S + j]) { dist[i * S + j] = d; nxt[i * S + j] = nxt[i * S + k]; } } }

    const nav = { J, W, S, E, ter, own, run, sx, sy, dist, nxt, edgeOf, ePts, eCum, eLen, eA, eB, lastCost: 0, lastKind: 0 };
    const snapA = { e: -1, pos: 0, x: 0, y: 0, d: INF }, snapB = { e: -1, pos: 0, x: 0, y: 0, d: INF };   // reuse (allocation nahi)

    /* cell (i,j) ka move cost: road bit = ROAD_MUL (bridge bhi), warna terrain runCost; 255 = blocked. Bahar = 255. */
    nav.cost = (x, y) => { const i = x | 0, j = y | 0; if (x < 0 || y < 0 || i >= W || j >= W) return 255; const b = ter[j * W + i]; return (b & 128) ? ROAD_MUL : run[b & 15]; };
    nav.terrainAt = (x, y) => { const i = x | 0, j = y | 0; return (x < 0 || y < 0 || i >= W || j >= W) ? 0 : ter[j * W + i] & 15; };
    nav.ownerAt = (x, y) => { const i = x | 0, j = y | 0; return (x < 0 || y < 0 || i >= W || j >= W) ? 255 : own[j * W + i]; };
    /* LOS: (x0,y0)->(x1,y1) par har STEP par cost check. Return cost-weighted length (cells*cost) ya -1 (blocked). */
    nav.los = (x0, y0, x1, y1) => {
      const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy); if (L < 1e-6) return nav.cost(x0, y0) >= 255 ? -1 : 0;
      const n = Math.ceil(L / STEP); let acc = 0;
      for (let k = 0; k <= n; k++) { const t = k / n, c = nav.cost(x0 + dx * t, y0 + dy * t); if (c >= 255) return -1; if (k) acc += c * (L / n); }
      return acc;
    };
    /* nearest road point (sab edges ke segments) -> out{e,pos,x,y,d}. O(~600 segments). */
    function snap(x, y, out) {
      out.d = INF; out.e = -1;
      for (let e = 0; e < E; e++) { const p = ePts[e], c = eCum[e], n = p.length >> 1;
        for (let i = 0; i + 1 < n; i++) {
          const ax = p[2 * i], ay = p[2 * i + 1], bx = p[2 * i + 2], by = p[2 * i + 3], vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
          let u = l2 > 0 ? ((x - ax) * vx + (y - ay) * vy) / l2 : 0; u = u < 0 ? 0 : (u > 1 ? 1 : u);
          const qx = ax + vx * u, qy = ay + vy * u, d = Math.hypot(x - qx, y - qy);
          if (d < out.d) { out.d = d; out.e = e; out.x = qx; out.y = qy; out.pos = c[i] + u * Math.sqrt(l2); }
        } }
      return out;
    }
    nav.snap = snap;
    /* nearest settlement within r cells (-1 = koi nahi) */
    nav.nearestSettlement = (x, y, r) => { let b = -1, bd = r * r; for (let i = 0; i < S; i++) { const dx = sx[i] - x, dy = sy[i] - y, d = dx * dx + dy * dy; if (d < bd) { bd = d; b = i; } } return b; };

    // ---- route output helpers: out = Float32Array (x,y pairs), cap = out.length/2 ----
    let on = 0, cap = 0, oBuf = null;
    const push = (x, y) => { if (on >= cap) return; if (on > 0 && Math.abs(oBuf[2 * on - 2] - x) < 0.02 && Math.abs(oBuf[2 * on - 1] - y) < 0.02) return; oBuf[2 * on] = x; oBuf[2 * on + 1] = y; on++; };
    const posXY = (e, p, o) => { const c = eCum[e], a = ePts[e], n = c.length; if (p <= 0) { o.x = a[0]; o.y = a[1]; return; } if (p >= c[n - 1]) { o.x = a[2 * n - 2]; o.y = a[2 * n - 1]; return; }
      let i = 0; while (i + 2 < n && c[i + 1] < p) i++; const u = (p - c[i]) / (c[i + 1] - c[i] || 1); o.x = a[2 * i] + (a[2 * i + 2] - a[2 * i]) * u; o.y = a[2 * i + 1] + (a[2 * i + 3] - a[2 * i + 1]) * u; };
    const tmp = { x: 0, y: 0 };
    nav.edgeXY = posXY;                      // world-sim: edge e par distance p ka (x,y) -> out{x,y} (party movement)
    /* edge e par position p0 se p1 tak ke beech ke vertices (strictly between) + p1 ka point */
    const emit = (e, p0, p1) => { const c = eCum[e], a = ePts[e], n = c.length;
      if (p1 >= p0) { for (let i = 0; i < n; i++) if (c[i] > p0 + 1e-4 && c[i] < p1 - 1e-4) push(a[2 * i], a[2 * i + 1]); }
      else { for (let i = n - 1; i >= 0; i--) if (c[i] < p0 - 1e-4 && c[i] > p1 + 1e-4) push(a[2 * i], a[2 * i + 1]); }
      posXY(e, p1, tmp); push(tmp.x, tmp.y); };
    const emitHops = (u, v) => { while (u !== v) { const w = nxt[u * S + v], e = edgeOf[u * S + w]; if (eA[e] === u) emit(e, 0, eLen[e]); else emit(e, eLen[e], 0); u = w; } };

    /* ROUTE: return waypoint count (0 = raasta nahi). nav.lastCost = time-cost (cells*cost), nav.lastKind = 1 direct / 2 road. targetNode>=0 => tail road ke bina seedha node par. */
    nav.route = (px, py, tx, ty, targetNode, out) => {
      cap = out.length >> 1; oBuf = out; on = 0; nav.lastKind = 0; nav.lastCost = 0;
      if (targetNode >= 0) { tx = sx[targetNode]; ty = sy[targetNode]; }
      else if (nav.cost(tx, ty) >= 255) return 0;
      // (a) direct
      let dCost = -1; const dd = Math.hypot(tx - px, ty - py);
      if (dd <= MAX_DIRECT) dCost = nav.los(px, py, tx, ty);
      // (b) road
      let rCost = INF, bx = -1, bEnter = -1, bSame = false, offS = 0, offT = 0;
      const s1 = snap(px, py, snapA), sOK = s1.e >= 0 && s1.d <= MAX_OFF && (s1.d < 0.05 || nav.los(px, py, s1.x, s1.y) >= 0);
      if (sOK) {
        offS = s1.d < 0.05 ? 0 : nav.los(px, py, s1.x, s1.y);
        const eS = s1.e;
        if (targetNode >= 0) {
          for (let xi = 0; xi < 2; xi++) { const ex = xi ? eB[eS] : eA[eS], c1 = (xi ? eLen[eS] - s1.pos : s1.pos) * ROAD_MUL, tot = offS + c1 + dist[ex * S + targetNode];
            if (tot < rCost) { rCost = tot; bx = ex; bEnter = targetNode; bSame = false; } }
        } else {
          const s2 = snap(tx, ty, snapB), tOK = s2.e >= 0 && s2.d <= MAX_OFF && (s2.d < 0.05 || nav.los(tx, ty, s2.x, s2.y) >= 0);
          if (tOK) {
            offT = s2.d < 0.05 ? 0 : nav.los(tx, ty, s2.x, s2.y); const eT = s2.e;
            if (eS === eT) { const tot = offS + Math.abs(s1.pos - s2.pos) * ROAD_MUL + offT; if (tot < rCost) { rCost = tot; bSame = true; } }
            for (let xi = 0; xi < 2; xi++) for (let yi = 0; yi < 2; yi++) {
              const ex = xi ? eB[eS] : eA[eS], en = yi ? eB[eT] : eA[eT], c1 = (xi ? eLen[eS] - s1.pos : s1.pos) * ROAD_MUL, c2 = (yi ? eLen[eT] - s2.pos : s2.pos) * ROAD_MUL, tot = offS + c1 + dist[ex * S + en] + c2 + offT;
              if (tot < rCost) { rCost = tot; bx = ex; bEnter = en; bSame = false; } }
          }
        }
      }
      if (dCost >= 0 && dCost <= rCost) { push(px, py); push(tx, ty); nav.lastKind = 1; nav.lastCost = dCost; return on; }
      if (rCost >= INF) return 0;
      push(px, py); push(s1.x, s1.y);
      if (bSame) { emit(s1.e, s1.pos, snapB.pos); }
      else {
        emit(s1.e, s1.pos, bx === eA[s1.e] ? 0 : eLen[s1.e]);
        emitHops(bx, bEnter);
        if (targetNode < 0) { const eT = snapB.e; emit(eT, bEnter === eA[eT] ? 0 : eLen[eT], snapB.pos); }
      }
      push(tx, ty); nav.lastKind = 2; nav.lastCost = rCost; return on;
    };
    return nav;
  }

  /* party speed (cells/s). size = men, mounted 0..1, morale ~0.5..1.2 -- yeh badlo to travel feel badlega */
  function partySpeed(size, mounted, night, morale) { return 5 * (1 + 0.6 * mounted) * (1 - Math.min(0.4, size / 500)) * (night ? 0.8 : 1) * morale * SPEED_K; }
  function isNight(dayFrac) { const h = dayFrac * 24; return h < 6 || h >= 20; }

  const WorldNav = { create, partySpeed, isNight, ROAD_MUL, MAX_OFF, MAX_DIRECT, SPEED_K };
  root.WorldNav = WorldNav;
  if (typeof module !== 'undefined') module.exports = { WorldNav };
})(typeof window !== 'undefined' ? window : globalThis);
// end of world-nav.js -- SPEED_K / ROAD_MUL = travel feel ke 2 knobs (upar TRAVEL SPEED TUNING comment). -- Phase 2 (world-sim) isi nav ko AI parties ke liye bhi use karega. Naya terrain cost = tools/build_worldmap.py RUN_COST.
