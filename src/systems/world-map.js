/* world-map.js -- Open World ka MAP GENERATOR (pure logic: na Phaser, na DOM -> Node mein test ho sakta hai).
 * KYA KARTA HAI: 120x120 tiles ka duniya banata hai: 6 gaon (alag civ-style ghar), beech mein main route (west->east),
 * gaon ko route se jodti branch roads, border par jungle, gaon ke aas-paas kheti. Bazaar stalls, kuaan, bhoosa, trees sab.
 * KAISE KAAM KARTA HAI (performance):
 *   - ground = Uint8Array(N*N): kind(3 bit) | variant<<3. solid = Uint8Array(N*N) collision. Koi 2D array-of-arrays nahi.
 *   - objects (trees/houses/stalls...) = typed arrays (key, x, y, w, h) aur CHUNK ke hisaab se sorted (counting sort):
 *     chunkStart[c]..chunkStart[c+1] = chunk c ke objects. Renderer sirf camera ke aas-paas ke chunks ke objects/tiles active karta hai.
 *   - seeded RNG (mulberry32) + hash noise: same seed = hamesha same duniya (Math.random kabhi nahi).
 * Layout order: base (grass/jungle) -> roads -> plaza -> houses -> stalls/well -> kheti -> trees (reserved jagah chhod ke).
 * Output paths: paths[0] = main route (west->east), paths[1+] = gaon ki branch road (junction se gaon ke centre tak) -- NpcSim isi par chalta hai. */
(function (root) {
  'use strict';
  const T_GRASS = 0, T_FLOWER = 1, T_DIRT = 2, T_COBBLE = 3, T_FARM = 4, T_FOREST = 5;
  const OBJ_TREE_N = 4;                                            // tree_0..tree_3

  function mulberry32(a) {
    return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  function h2(a, b, s) {                                           // deterministic hash 0..1 (tile (a,b) + salt s)
    let x = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(s | 0, 1274126177);
    x = Math.imul(x ^ (x >>> 13), 1274126177); x ^= x >>> 16; return (x >>> 0) / 4294967296;
  }
  function vnoise(x, y, s) {                                       // smooth value-noise 0..1 (border/grove ke natural aakar ke liye)
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = h2(xi, yi, s), b = h2(xi + 1, yi, s), c = h2(xi, yi + 1, s), d = h2(xi + 1, yi + 1, s);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  /* cfg = NPC_DATA.world + { civs: [...] }. Return: map object (neeche return mein dekho). */
  function build(cfg) {
    const N = cfg.size, CH = cfg.chunk, seed = cfg.seed >>> 0, R = mulberry32(seed);
    const ground = new Uint8Array(N * N), solid = new Uint8Array(N * N);
    const res = new Uint8Array(N * N);                             // 1 = reserved (road/plaza/ghar/kheti) -- yahan trees nahi
    const road = new Uint8Array(N * N);                            // 1 = road/plaza/lane (trees road ke paas bhi nahi)
    const setG = (i, j, kind, v) => { ground[j * N + i] = kind | (v << 3); };
    const inb = (i, j) => i >= 0 && j >= 0 && i < N && j < N;
    const edgeD = (i, j) => Math.min(i, j, N - 1 - i, N - 1 - j);
    const bwAt = (i, j) => cfg.borderMin + cfg.borderVar * vnoise(i / 10, j / 10, seed + 1);     // jungle border ki chaudai (natural, 8..15)

    // ---- 1) base: grass (+flowers) / border par jungle floor ----
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      if (edgeD(i, j) < bwAt(i, j)) setG(i, j, T_FOREST, (h2(i, j, 3) * 2) | 0);
      else { const r = h2(i, j, 4); if (r < 0.14) setG(i, j, T_FLOWER, (h2(i, j, 6) * 3) | 0); else setG(i, j, T_GRASS, (h2(i, j, 5) * 4) | 0); }
    }
    // ---- 2) roads: carve(segment, half-width) -> dirt tiles + road/res flag ----
    function carve(x0, y0, x1, y1, half) {
      const bx0 = Math.max(0, Math.floor(Math.min(x0, x1) - half - 1)), bx1 = Math.min(N - 1, Math.ceil(Math.max(x0, x1) + half + 1));
      const by0 = Math.max(0, Math.floor(Math.min(y0, y1) - half - 1)), by1 = Math.min(N - 1, Math.ceil(Math.max(y0, y1) + half + 1));
      const dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy || 1;
      for (let j = by0; j <= by1; j++) for (let i = bx0; i <= bx1; i++) {
        let u = ((i + .5 - x0) * dx + (j + .5 - y0) * dy) / l2; u = u < 0 ? 0 : (u > 1 ? 1 : u);
        const ex = x0 + dx * u - (i + .5), ey = y0 + dy * u - (j + .5);
        if (ex * ex + ey * ey <= half * half) { setG(i, j, T_DIRT, (h2(i, j, 7) * 3) | 0); res[j * N + i] = 1; road[j * N + i] = 1; }
      }
    }
    // main route: x = 0..N-1 (har 3 tile par sample), beech (town) ke paas seedha, door halka sa mod
    const rc = cfg.route, rxs = [], rys = [];
    const routeY = x => rc.y + rc.amp * Math.sin(x * 0.075) * Math.min(1, Math.abs(x - N / 2) / 18);
    for (let x = 0; x < N; x += 3) { rxs.push(x + .5); rys.push(routeY(x + .5)); }
    if (rxs[rxs.length - 1] < N - 1) { rxs.push(N - .5); rys.push(routeY(N - .5)); }                   // aakhri point map ke kinare par
    for (let k = 0; k + 1 < rxs.length; k++) carve(rxs[k], rys[k], rxs[k + 1], rys[k + 1], rc.half);
    const routeAt = x => { let k = 0; while (k + 2 < rxs.length && rxs[k + 1] < x) k++; const t = (x - rxs[k]) / (rxs[k + 1] - rxs[k]); return rys[k] + (rys[k + 1] - rys[k]) * Math.max(0, Math.min(1, t)); };
    const paths = [{ x: Float32Array.from(rxs), y: Float32Array.from(rys) }];

    // ---- 3) gaon: branch road + lanes + plaza ----
    const vill = cfg.villages.map((vc, vi) => {
      const rl = cfg.roles[vc.role], v = { name: vc.name, civ: vc.civ, role: vc.role, cx: vc.x, cy: vc.y, radius: rl.radius, plazaHalf: rl.plazaHalf,
        houses: [], stalls: [], fields: [], pathId: -1, hubX: vc.x + .5, hubY: vc.y + .5 };
      if (vc.role !== 'town') {                                     // branch road: route ke junction se gaon ke centre tak (2 segment, halka mod)
        const jx = vc.x + .5, jy = routeAt(jx), mx = jx + (h2(vc.x, vc.y, 9) - .5) * 8, my = (jy + vc.y + .5) / 2;
        carve(jx, jy, mx, my, 1.2); carve(mx, my, vc.x + .5, vc.y + .5, 1.2);
        const pts = [[jx, jy], [mx, my], [vc.x + .5, vc.y + .5]], px = [], py = [];                      // path: har 2 tile par point (NPC chalne ke liye)
        for (let s = 0; s < 2; s++) { const a = pts[s], b = pts[s + 1], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2)); for (let k = (s ? 1 : 0); k <= n; k++) { px.push(a[0] + (b[0] - a[0]) * k / n); py.push(a[1] + (b[1] - a[1]) * k / n); } }
        v.pathId = paths.length; paths.push({ x: Float32Array.from(px), y: Float32Array.from(py) });
      }
      carve(vc.x + 1, vc.y - rl.lane, vc.x + 1, vc.y + rl.lane, 0.9); carve(vc.x - rl.lane, vc.y + 1, vc.x + rl.lane, vc.y + 1, 0.9);   // N-S aur E-W lane (2 tile chaudi)
      return v;
    });
    for (const v of vill) {                                         // plaza (cobble) lanes ke upar
      const ph = v.plazaHalf;
      for (let j = v.cy - ph; j <= v.cy + ph; j++) for (let i = v.cx - ph; i <= v.cx + ph; i++) if (inb(i, j)) { setG(i, j, T_COBBLE, (h2(i, j, 8) * 2) | 0); res[j * N + i] = 1; road[j * N + i] = 1; }
    }

    // ---- objects (build-time lists; end mein chunk-sorted typed arrays) ----
    const keys = [], keyId = {}, oK = [], oX = [], oY = [], oW = [], oH = [];
    const kid = k => (keyId[k] === undefined ? (keyId[k] = keys.push(k) - 1) : keyId[k]);
    for (let t = 0; t < OBJ_TREE_N; t++) kid('tree_' + t); kid('bush');                                   // tree key ids = 0..3, bush = 4 (fixed)
    const put = (key, x, y, w, h, isSolid) => {
      oK.push(kid(key)); oX.push(x); oY.push(y); oW.push(w); oH.push(h);
      if (isSolid) for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) solid[j * N + i] = 1;
    };
    const area = (x0, y0, x1, y1, f) => { for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) if (!f(i, j)) return false; return true; };
    const markRes = (x0, y0, x1, y1) => { for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) if (inb(i, j)) res[j * N + i] = 1; };
    const free = (i, j) => inb(i, j) && !res[j * N + i] && !solid[j * N + i] && edgeD(i, j) >= 5;

    // ---- 4) houses (2x2, civ-style) -- plaza ke ird-gird rings mein, road/ghar se 1 tile gap ----
    vill.forEach((v, vi) => {
      const rl = cfg.roles[v.role]; let placed = 0;
      for (const rr of rl.rings) {
        const cnt = Math.floor(2 * Math.PI * rr / 4.3), off = h2(vi, rr * 10, 21) * 6.283;
        for (let k = 0; k < cnt && placed < rl.houses; k++) {
          const ang = off + k * 6.283 / cnt + (h2(vi, k, 22) - .5) * .25;
          const hx = Math.round(v.cx + rr * Math.cos(ang)) - 1, hy = Math.round(v.cy + rr * Math.sin(ang) * 0.9) - 1;
          if (!area(hx - 1, hy - 1, hx + 2, hy + 2, free)) continue;
          const variant = h2(hx, hy, 23) < .5 ? 0 : 1;
          put('house_' + v.civ + '_' + variant, hx, hy, 2, 2, true); markRes(hx - 1, hy - 1, hx + 2, hy + 2); placed++;
          v.houses.push({ x: hx, y: hy, doorX: hx + 1.4, doorY: hy + 2.45 });                           // darwaza +gy (south-west) face par
        }
      }
    });
    // ---- 5) stalls (2x1), kuaan, civ banners ----
    vill.forEach((v, vi) => {
      const cx = v.cx, cy = v.cy, ph = v.plazaHalf;
      const spots = v.role === 'town' ? [[cx - 4, cy - 3], [cx - 1, cy - 3], [cx + 2, cy - 3], [cx - 4, cy + 2], [cx - 1, cy + 2], [cx + 2, cy + 2]] : [[cx - 2, cy - 2], [cx + 1, cy - 2]];
      spots.forEach(([sx, sy], k) => {
        const style = (vi + k) % 3; put('stall_' + style, sx, sy, 2, 1, true);
        v.stalls.push({ x: sx, y: sy, style, custX: sx + 1, custY: sy + 1.7, vendX: sx + 1, vendY: sy - 0.45 });   // customer samne (south), vendor peeche (north)
      });
      const wx = v.role === 'town' ? cx + 4 : cx + 2, wy = v.role === 'town' ? cy : cy + 2; put('well', wx, wy, 1, 1, true);
      put('banner_' + v.civ, cx - ph, cy + ph, 1, 1, true); put('banner_' + v.civ, cx + ph, cy + ph, 1, 1, true);
    });
    // ---- 6) kheti: gaon ke bahar rectangle fields (crop 0 gehun / 1 sabzi / 2 jotti mitti) + kone par bhoosa ----
    vill.forEach((v, vi) => {
      const rl = cfg.roles[v.role];
      for (let tr = 0; tr < 40 && v.fields.length < rl.fields; tr++) {
        const w = 5 + ((h2(vi, tr, 31) * 4) | 0), h = 4 + ((h2(vi, tr, 32) * 3) | 0), ang = h2(vi, tr, 33) * 6.283, rr = v.radius + 3 + h2(vi, tr, 34) * 7;
        const fx = Math.round(v.cx + rr * Math.cos(ang) - w / 2), fy = Math.round(v.cy + rr * Math.sin(ang) - h / 2);
        if (!area(fx, fy, fx + w - 1, fy + h - 1, (i, j) => free(i, j) && edgeD(i, j) >= bwAt(i, j) + 1)) continue;
        const crop = (h2(vi, tr, 35) * 3) | 0;
        for (let j = fy; j < fy + h; j++) for (let i = fx; i < fx + w; i++) { setG(i, j, T_FARM, crop); res[j * N + i] = 1; }
        v.fields.push({ x: fx, y: fy, w, h, crop });
        if (free(fx + w, fy + h)) { put('haystack', fx + w, fy + h, 1, 1, true); res[(fy + h) * N + fx + w] = 1; }
      }
    });
    // ---- 7) trees: border = ghana jungle, andar = sparse + groves; road/gaon/kheti reserved ----
    const nearRoad = (i, j, r) => { for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { const x = i + a, y = j + b; if (inb(x, y) && road[y * N + x]) return true; } return false; };
    for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
      const idx = j * N + i; if (res[idx] || solid[idx]) continue;
      const bw = bwAt(i, j), d = edgeD(i, j), inForest = d < bw;
      if (nearRoad(i, j, inForest ? 2 : 1)) continue;
      let p;
      if (inForest) p = 0.30 + 0.25 * (1 - d / bw);                // kinare par ghana (0.55), andar ki taraf 0.30
      else { if (vill.some(v => { const dx = i - v.cx, dy = j - v.cy; return dx * dx + dy * dy < (v.radius + 3) * (v.radius + 3); })) continue; p = vnoise(i / 8, j / 8, seed + 7) > 0.7 ? 0.22 : 0.025; }
      if (h2(i, j, 11) >= p) continue;
      const kv = h2(i, j, 12);
      if (kv < (inForest ? 0.15 : 0.3)) put('bush', i, j, 1, 1, false);                                    // bush = chalne yogya
      else put('tree_' + ((h2(i, j, 13) * OBJ_TREE_N) | 0), i, j, 1, 1, true);
    }

    // ---- 8) objects ko chunk ke hisaab se sort (counting sort) ----
    const nc = Math.ceil(N / CH), nChunks = nc * nc, on = oK.length, cOf = new Int32Array(on), chunkStart = new Int32Array(nChunks + 1);
    for (let k = 0; k < on; k++) { const c = ((oY[k] / CH) | 0) * nc + ((oX[k] / CH) | 0); cOf[k] = c; chunkStart[c + 1]++; }
    for (let c = 0; c < nChunks; c++) chunkStart[c + 1] += chunkStart[c];
    const cur = chunkStart.slice(0, nChunks), objKey = new Uint8Array(on), objX = new Int16Array(on), objY = new Int16Array(on), objW = new Uint8Array(on), objH = new Uint8Array(on);
    for (let k = 0; k < on; k++) { const s = cur[cOf[k]]++; objKey[s] = oK[k]; objX[s] = oX[k]; objY[s] = oY[k]; objW[s] = oW[k]; objH[s] = oH[k]; }
    return { N, CH, nc, nChunks, ground, solid, objN: on, objKey, objX, objY, objW, objH, keys, chunkStart, villages: vill, paths, routeY,
      spawn: cfg.spawn, isSolid: (i, j) => i < 0 || j < 0 || i >= N || j >= N || solid[j * N + i] === 1 };
  }

  const WorldMap = { build, T_GRASS, T_FLOWER, T_DIRT, T_COBBLE, T_FARM, T_FOREST, mulberry32 };
  root.WorldMap = WorldMap;
  if (typeof module !== 'undefined') module.exports = { WorldMap };
})(typeof window !== 'undefined' ? window : globalThis);
// end of world-map.js -- naya gaon: npc-data.js world.villages. Naya object type: put('<manifest key>', x, y, w, h, solid) + GameScene preload mein key load karo.
