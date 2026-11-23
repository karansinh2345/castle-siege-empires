"""
build_worldmap.py -- "The Crown Basin" Overworld ka seeded map generator (Phase 1A)

KYA KARTA HAI:
  160x160 cell ka original fantasy continent banata hai (8 civ regions + beech mein neutral Crossing + Hollow Vale),
  settlements (50), road graph, aur ground ko 100 chunk PNG (256x256 px) mein bake karta hai. Runtime par map generate nahi hota.
KAISE KAAM KARTA HAI:
  1) world_data(): seeded numpy noise -> coast/islands -> civ sectors (angle se) -> biome -> ridges+passes -> rivers -> settlements
     -> road graph (A* on cost grid; mountain cross karna ho to wahan "pass" (hill) carve hota hai; river par bridge).
  2) validate(): settlement paani/mountain me nahi, road graph BFS se connected, civ region areas balanced.
  3) render(): 2560x2560 px ground (warped terrain edges, shading, trees, mountains, roads) -> chunk PNGs + minimap + preview.
OUTPUT: data/worldmap.json (settlements, edges, civs, spare names), data/worldmap.bin (terrain 25600 B [bit7 = road] + owner 25600 B),
        assets/worldmap/chunk_<cx>_<cy>.png (96-colour, lazy load), assets/worldmap/minimap.png (160x160), docs/worldmap_preview.png
CHALANA: python tools/build_worldmap.py            (poora)   |  python tools/build_worldmap.py --check   (sirf data + determinism)
  Windows: %LOCALAPPDATA%\\Programs\\Python\\Python312\\python.exe   (pip install pillow numpy)
SPACE (runtime): terrain+owner = 51 KB, chunk pool 24 x 256 KB = 6 MB GPU. SEED badlo -> poora naya continent (deterministic).
"""
import os, sys, json, math, heapq, hashlib, random
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SEED = 722                      # yeh badlo to poora map badal jayega (722 = Covadonga, Pelayo ki jeet)
N = 160                         # cells per side (160*16 = 2560 px)
CELL = 16                       # px per cell
CHK = 16                        # cells per chunk -> 256 px chunk -> 10x10 chunks
S = N * CELL
C0 = 79.5                       # continent ka centre (cell coords)

# ---- terrain ids (byte ke low 4 bits; bit7 = road) ----
DEEP, SHALLOW, RIVER, GRASS, FOREST, JUNGLE, DESERT, STEPPE, HILL, MOUNTAIN, SWAMP, PLAZA = range(12)
TNAMES = ['deep', 'shallow', 'river', 'grass', 'forest', 'jungle', 'desert', 'steppe', 'hill', 'mountain', 'swamp', 'plaza']
# runtime off-road move cost (255 = blocked; road bit wale cell = 1)  -- yeh badlo to party speed/terrain feel badlega
RUN_COST = [255, 255, 255, 1, 2, 3, 2, 1, 3, 255, 4, 1]
INF = 1e9
# A* road cost (mountain 45 = sirf zarurat par pass carve hota hai; river 14 = bridge banana mehnga)
ROAD_COST = [INF, INF, 14, 1, 2.5, 3, 1.6, 1.1, 3, 45, 6, 1]
PAL = np.array([(26, 56, 104), (52, 110, 150), (64, 128, 180), (92, 146, 70), (52, 104, 56), (36, 112, 60),
                (214, 186, 124), (168, 164, 92), (118, 124, 80), (112, 110, 116), (62, 84, 70), (170, 164, 150)], np.float32)

# civ order = angle order (0 = east, clockwise on screen). (id, name, dir, biome, preview colour)
CIVS = [('japanese', 'Japanese', 0, 'Mountains & islands', '#E0457B'), ('indian', 'Indian', 45, 'Jungle & plains', '#E88A1E'),
        ('arab', 'Arab', 90, 'Desert', '#2FB59A'), ('egyptian', 'Egyptian', 135, 'Nile valley', '#D9B63A'),
        ('persian', 'Persian', 180, 'Steppe', '#9060D8'), ('spanish', 'Spanish', 225, 'River valley', '#E0392F'),
        ('english', 'English', 270, 'Forest', '#3B7DD8'), ('roman', 'Roman', 315, 'Grassland', '#C4C4D4')]
# har civ ke pehle 6 naam = [capital, town, castle, village x3]; spare = baad ke liye
NAMES = {
    'indian': (['Indraprastha', 'Hastinavan', 'Suryagarh', 'Madhuvan', 'Panchanad', 'Kamalpur'], ['Kaushalpur', 'Vaijayanti', 'Nagadurg', 'Gokul']),
    'arab': (['Madinat al-Nur', 'Qasr al-Zahir', 'Hisn al-Saqr', 'Ain Safa', 'Nakhlat', 'Wahat al-Qamar'], ['Wadi Halim', 'Sahra al-Dhahab', 'Burj al-Rimal']),
    'japanese': (['Yamato-no-Miyako', 'Akitsu', 'Shiroyama', 'Sakuramura', 'Takigawa', 'Hinoura'], ['Heijo', 'Kyo-no-Hama', 'Tsurugi-jo']),
    'roman': (['Roma Aeterna', 'Castra Aurea', 'Arx Marmora', 'Villa Verna', 'Vicus Olea', 'Pagus Rubra'], ['Portus Lunae', 'Forum Ferrum', 'Castellum Aquila']),
    'english': (['Albion Crown', 'Ironhold', 'Dunraven', 'Oakridge', 'Meadbrook', 'Thornby'], ['Lionsmere', 'Stonehaven', 'Wolfkeep', 'Hartwell']),
    'spanish': (['Asturia Regia', 'Tolosa Alta', 'Castillo del Sol', 'Olmedo', 'Vega Verde', 'Pozo Claro'], ['Leonor', 'Navarre-by-the-Sea', 'Pena Roja']),
    'egyptian': (['Waset-Nebu', 'Men-Nefer', 'Khepri-Bastion', 'Nubet', 'Khemmis', 'Per-Hapi'], ['Iunu-on-Nile', 'Abdju', 'Sekhem-Dur', 'Aswat']),
    'persian': (['Parsa-Shahr', 'Pasar', 'Dez-e-Atash', 'Rostamabad', 'Golestan', 'Bagh-e-Noor'], ['Ecbatan-Hill', 'Ctesiphar', 'Qala-ye-Shir']),
}
# settlement targets: (kind, radius from Crossing, angle offset deg from civ centre)   -- yeh badlo to layout badlega
TARGETS = [('capital', 48, 0), ('town', 37, -12), ('castle', 44, 16), ('village', 58, -14), ('village', 58, 8), ('village', 30, 11)]
RADIUS_ADJ = [2, -1, 1, 0, -5, 6, 0, 0]   # per civ coast radius +/- (cells): area balance ke liye tune
OWN_NEUTRAL, OWN_VALE = 8, 9
# region naam (owner id 0..9) -- worldmap.json `regions` mein jaate hain; overworld 'Entering: <region>' toast + Explore banner yahin se padhte hain (hardcode nahi)
REGION_NAMES = ['Yamato Highlands', 'Aryavarta', 'The Golden Sands', 'Kemet Valley', 'Parsa Steppes', 'Asturian Reach', 'Albion Weald', 'Latium Fields', 'The Crossing Plains', 'Hollow Vale']
KIND_NAMES = dict(capital='Capital', town='Town', castle='Castle', village='Village', free_town='Free Town', vale='Hidden Vale')
VALE_XY = (101, 28)             # Hollow Vale (English/Roman border ke rim par)
MIN_SD2 = 81                    # settlements ke beech min distance 9 cell (squared)


# ------------------------------------------------------------------ noise helpers (seeded, numpy)
def vnoise(rs, H, W, cells):
    """smooth value noise: random grid ko bilinear (smoothstep) upsample. Output 0..1 (H,W) float32."""
    g = rs.rand(cells + 2, cells + 2).astype(np.float32)

    def axis(n):
        t = np.linspace(0, cells, n, endpoint=False, dtype=np.float32)
        i = t.astype(np.int32); f = t - i
        return i, f * f * (3 - 2 * f)
    iy, fy = axis(H); ix, fx = axis(W)
    r = g[iy] * (1 - fy)[:, None] + g[iy + 1] * fy[:, None]
    return r[:, ix] * (1 - fx)[None, :] + r[:, ix + 1] * fx[None, :]


def fbm(seed, H, W, base, octs, pers=0.5):
    rs = np.random.RandomState(seed)
    tot = np.zeros((H, W), np.float32); amp = 1.0; asum = 0.0
    for o in range(octs):
        tot += amp * vnoise(rs, H, W, base * (2 ** o)); asum += amp; amp *= pers
    return tot / asum


def uni(a):
    """values ko rank se uniform 0..1 banata hai (threshold = area fraction)."""
    f = a.ravel(); rk = np.empty(f.size, np.float32); rk[f.argsort(kind='stable')] = np.arange(f.size, dtype=np.float32)
    return (rk / (f.size - 1)).reshape(a.shape)


def dil(a, n=1):
    for _ in range(n):
        b = a.copy()
        b[1:, :] |= a[:-1, :]; b[:-1, :] |= a[1:, :]; b[:, 1:] |= a[:, :-1]; b[:, :-1] |= a[:, 1:]
        a = b
    return a


# ------------------------------------------------------------------ road A*
def astar(cst, s, g):
    """8-neighbour A* on flat cost list (N*N). cst[i] >= INF = blocked. Returns [(x,y)...]."""
    sx, sy = s; gx, gy = g
    start = sy * N + sx; goal = gy * N + gx
    gs = [INF] * (N * N); gs[start] = 0.0; came = {}
    h0 = 0.9 * (max(abs(sx - gx), abs(sy - gy)) + 0.414 * min(abs(sx - gx), abs(sy - gy)))   # FIX: start ka h bhi 0.9 weight (pehle start hi skip ho jata tha)
    op = [(h0, start)]
    nb = ((1, 0, 1.0), (-1, 0, 1.0), (0, 1, 1.0), (0, -1, 1.0), (1, 1, 1.414), (1, -1, 1.414), (-1, 1, 1.414), (-1, -1, 1.414))
    while op:
        f, cur = heapq.heappop(op)
        if cur == goal: break
        cg = gs[cur]; cx = cur % N; cy = cur // N
        if f - 0.9 * (max(abs(cx - gx), abs(cy - gy)) + 0.414 * min(abs(cx - gx), abs(cy - gy))) > cg + 1e-6: continue
        for dx, dy, m in nb:
            nx = cx + dx; ny = cy + dy
            if nx < 0 or ny < 0 or nx >= N or ny >= N: continue
            c = cst[ny * N + nx]
            if c >= INF: continue
            ng = cg + c * m; ni = ny * N + nx
            if ng < gs[ni]:
                gs[ni] = ng; came[ni] = cur
                ax = abs(nx - gx); ay = abs(ny - gy)
                heapq.heappush(op, (ng + 0.9 * (max(ax, ay) + 0.414 * min(ax, ay)), ni))
    if goal not in came and start != goal: raise RuntimeError('road path nahi mila %s -> %s' % (s, g))
    p = [goal]
    while p[-1] != start: p.append(came[p[-1]])
    return [(i % N, i // N) for i in reversed(p)]


def simplify(pts, tol):
    """Douglas-Peucker (iterative) -- road polyline chhoti karne ke liye."""
    if len(pts) < 3: return pts
    keep = [False] * len(pts); keep[0] = keep[-1] = True; st = [(0, len(pts) - 1)]
    while st:
        i, j = st.pop(); (x1, y1), (x2, y2) = pts[i], pts[j]; dx, dy = x2 - x1, y2 - y1; L = math.hypot(dx, dy)
        best = -1; bi = -1
        for k in range(i + 1, j):
            x, y = pts[k]; d = abs(dy * (x - x1) - dx * (y - y1)) / L if L else math.hypot(x - x1, y - y1)
            if d > best: best = d; bi = k
        if best > tol: keep[bi] = True; st.append((i, bi)); st.append((bi, j))
    return [p for p, k in zip(pts, keep) if k]


# ------------------------------------------------------------------ world data (deterministic)
def world_data(seed=SEED):
    rng = random.Random(seed)
    gy, gx = np.mgrid[0:N, 0:N].astype(np.float32)
    dx = gx - C0; dy = gy - C0
    r = np.hypot(dx, dy); th = np.degrees(np.arctan2(dy, dx)) % 360

    # --- coast: noisy disc; east (Japanese) mein thoda chhota + islands
    wE = np.clip((np.cos(np.radians(th)) - 0.6) / 0.4, 0, 1)
    th0 = np.degrees(np.arctan2(gy - C0, gx - C0)) % 360
    sec0 = (((th0 + 22.5) % 360) // 45).astype(np.int32)
    Rc = 68 + (uni(fbm(seed + 1, N, N, 4, 3)) - 0.5) * 8 - 3 * wE + np.array(RADIUS_ADJ, np.float32)[sec0]   # RADIUS_ADJ: civ-wise coast tweak (area balance)
    main = r < Rc
    isl = (r >= Rc) & (r < 77) & (wE > 0.05) & (uni(fbm(seed + 5, N, N, 10, 2)) > 0.52)   # islands thode bade (decor ke liye)
    land = main | isl
    inland = ~dil(~land, 3)                                     # coast se >=3 cell door

    # --- civ sectors (angle, thoda jitter) + neutral Crossing zone
    thj = th + (uni(fbm(seed + 2, N, N, 4, 2)) - 0.5) * 8
    sec = (((thj + 22.5) % 360) // 45).astype(np.int32)          # 0..7  (CIVS order) -- biome isi se
    owner = sec.copy()
    owner[r < 17 + (uni(fbm(seed + 6, N, N, 6, 2)) - 0.5) * 5] = OWN_NEUTRAL

    # --- biomes
    e0 = fbm(seed + 3, N, N, 6, 4); m0 = fbm(seed + 4, N, N, 5, 3)
    e = np.zeros((N, N), np.float32); m = np.zeros((N, N), np.float32)
    for i in range(8):                                          # FIX: noise ko har region ke andar rank karo (pehle ek region poora HILL ban gaya tha)
        k = sec == i                                            # biome ranking sector-wise (neutral zone bhi shamil -> Crossing ka edge soft)
        if k.any():
            a = e0[k]; b = m0[k]; ra = np.empty(a.size, np.float32); rb = np.empty(b.size, np.float32)
            ra[a.argsort(kind='stable')] = np.linspace(0, 1, a.size); rb[b.argsort(kind='stable')] = np.linspace(0, 1, b.size)
            e[k] = ra; m[k] = rb
    t = np.full((N, N), GRASS, np.int8)
    def reg(i): return sec == i
    k = reg(0); t[k & (m > 0.45)] = FOREST; t[k & (e > 0.80)] = HILL; t[k & (e > 0.90) & (r > 30)] = MOUNTAIN         # FIX: hills kam (pehle 34% -> pinkish dense)        # japanese
    k = reg(1); t[k & (m > 0.40)] = JUNGLE; t[k & (e > 0.84)] = HILL                                                # indian
    k = reg(2); t[k] = DESERT; t[k & (m > 0.94)] = GRASS; t[k & (e > 0.82)] = HILL                                  # arab
    k = reg(3); t[k] = DESERT; t[k & (e > 0.86)] = HILL                                                             # egyptian
    k = reg(4); t[k] = STEPPE; t[k & (m > 0.82)] = GRASS; t[k & (e > 0.80)] = HILL; t[k & (e > 0.93) & (r > 48)] = MOUNTAIN  # persian
    k = reg(5); t[k & (m > 0.74)] = FOREST; t[k & (e > 0.88)] = HILL                                                # spanish
    k = reg(6); t[k & (m > 0.30)] = FOREST; t[k & (e > 0.82)] = HILL                                                # english
    k = reg(7); t[k & (m > 0.88)] = FOREST; t[k & (e > 0.84)] = HILL                                                # roman
    # --- paani
    shallow = dil(land, 3) & ~land
    t[~land] = DEEP; t[shallow] = SHALLOW

    # --- region ridges (civ border) + passes (chokepoints)
    civ_b = owner < 8
    bd = np.zeros((N, N), bool)
    bd[:, :-1] |= (owner[:, :-1] != owner[:, 1:]) & civ_b[:, :-1] & civ_b[:, 1:]
    bd[:-1, :] |= (owner[:-1, :] != owner[1:, :]) & civ_b[:-1, :] & civ_b[1:, :]
    bd &= (r > 25); ridge = dil(bd, 1)
    bys, bxs = np.nonzero(bd)
    passes = []
    for i in range(8):                                          # har border (i, i+1) par 2 pass: r~33 aur r~55
        thb = math.radians(CIVS[i][2] + 22.5)
        for rp in (33 + rng.uniform(-3, 3), 55 + rng.uniform(-3, 3)):
            px = C0 + rp * math.cos(thb); py = C0 + rp * math.sin(thb)
            j = int(np.argmin((bxs - px) ** 2 + (bys - py) ** 2)); passes.append((int(bxs[j]), int(bys[j])))
    pm = np.zeros((N, N), bool)
    for (px, py) in passes: pm |= (gx - px) ** 2 + (gy - py) ** 2 <= 3.4 ** 2
    t[ridge & land & ~pm] = MOUNTAIN; t[ridge & land & pm & (t == MOUNTAIN)] = HILL
    t[ridge & land & pm] = np.where(t[ridge & land & pm] == MOUNTAIN, HILL, t[ridge & land & pm])
    # --- Crossing ke charon taraf ring ridge (r~23) + 8 pass (civ directions)
    nr = fbm(seed + 7, N, N, 8, 2)
    ring = np.abs(r - (23.5 + (nr - 0.5) * 6)) < 1.2
    adiff = np.min([np.abs((th - c[2] + 180) % 360 - 180) for c in CIVS], axis=0)
    t[ring & land & (adiff > 7)] = MOUNTAIN; t[ring & land & (adiff <= 7) & (t == MOUNTAIN)] = HILL
    # --- Crossing plaza
    core = r < 8.5 + (uni(fbm(seed + 10, N, N, 7, 2)) - 0.5) * 7                      # Crossing ka core: halka hara maidan, bahar biome me ghul jata hai (FIX: saaf hara circle)
    t[core & land & (t != RIVER)] = GRASS
    t[r < 4.2] = PLAZA
    # --- Hollow Vale: swamp disc + mountain ring (south-west rukh khula)
    vd = np.hypot(gx - VALE_XY[0], gy - VALE_XY[1])
    va = np.degrees(np.arctan2(gy - VALE_XY[1], gx - VALE_XY[0])) % 360
    vring = (vd >= 8.0) & (vd < 9.6) & (np.abs((va - 112.5 + 180) % 360 - 180) > 28)
    t[vring & land] = MOUNTAIN; t[vd < 7.6] = SWAMP; t[(vd < 7.6) & (uni(fbm(seed + 8, N, N, 20, 1)) > 0.7)] = FOREST
    owner[vd < 7.6] = OWN_VALE

    # --- rivers (control points, wobble) -- source ring ke bahar, mouth samudra me
    rivers = [([(60, 100), (50, 108), (40, 116), (24, 136)], 1.3), ([(62, 60), (54, 52), (44, 42), (26, 24)], 1.3),
              ([(100, 100), (108, 107), (120, 118), (136, 136)], 1.0), ([(100, 60), (108, 52), (122, 40), (136, 24)], 1.0)]
    rmask = np.zeros((N, N), bool); rrng = random.Random(seed + 9)
    for pts, rad in rivers:
        ph1 = rrng.uniform(0, 6.28); ph2 = rrng.uniform(0, 6.28); sdist = 0.0
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            L = math.hypot(x1 - x0, y1 - y0); nx_, ny_ = -(y1 - y0) / L, (x1 - x0) / L
            for i in range(int(L * 2)):
                tt = i / (L * 2); sdist += 0.5
                off = 2.0 * math.sin(sdist * 0.21 + ph1) + 1.1 * math.sin(sdist * 0.53 + ph2)
                cx = x0 + (x1 - x0) * tt + nx_ * off; cy = y0 + (y1 - y0) * tt + ny_ * off
                rmask |= (gx - cx) ** 2 + (gy - cy) ** 2 <= rad * rad
    rmask &= land & (t != MOUNTAIN)
    flood = dil(rmask, 3) & ((t == DESERT) | (t == STEPPE))
    t[flood] = GRASS                                            # nadi ke kinare hari patti (Nile valley)
    t[rmask] = RIVER

    # --- main land component (Crossing se flood-fill) -- baki = decor islands
    lm = land.copy(); comp = np.zeros((N, N), bool); st = [(80, 80)]; comp[80, 80] = True
    while st:
        x, y = st.pop()
        for ax, ay in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= ax < N and 0 <= ay < N and lm[ay, ax] and not comp[ay, ax]: comp[ay, ax] = True; st.append((ax, ay))

    # --- decor: chhote tapu (Japanese east) par hamlet + lighthouse (sirf visual, gameplay nahi)
    isle = land & ~comp; lab = np.zeros((N, N), np.int32); comps = []
    for y0 in range(N):
        for x0 in range(N):
            if isle[y0, x0] and not lab[y0, x0]:
                lab[y0, x0] = len(comps) + 1; st = [(x0, y0)]; cells = []
                while st:
                    x, y = st.pop(); cells.append((x, y))
                    for ax, ay in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                        if 0 <= ax < N and 0 <= ay < N and isle[ay, ax] and not lab[ay, ax]: lab[ay, ax] = len(comps) + 1; st.append((ax, ay))
                comps.append(cells)
    comps = [c for c in sorted(comps, key=lambda c: (-len(c), c[0])) if len(c) >= 4]
    decor = []
    for ci_, cells in enumerate(comps[:4]):
        mx = sum(c[0] for c in cells) / len(cells); my = sum(c[1] for c in cells) / len(cells)
        cx_, cy_ = min(cells, key=lambda c: (c[0] - mx) ** 2 + (c[1] - my) ** 2)
        decor.append(dict(kind='lighthouse' if ci_ % 2 == 0 else 'hamlet', x=int(cx_), y=int(cy_)))
    jc = [(x, y) for y in range(N) for x in range(N) if comp[y, x] and not inland[y, x] and land[y, x] and sec[y, x] == 0 and int(t[y, x]) in (GRASS, FOREST, HILL)]   # main Japanese coast par ek lighthouse
    if jc: x, y = jc[len(jc) // 3]; decor.append(dict(kind='lighthouse', x=int(x), y=int(y)))

    # --- settlements
    BAD = (DEEP, SHALLOW, RIVER, MOUNTAIN, SWAMP)
    OKK = (GRASS, FOREST, JUNGLE, DESERT, STEPPE)
    offs = sorted([(a, b) for a in range(-16, 17) for b in range(-16, 17)], key=lambda p: (p[0] ** 2 + p[1] ** 2, p))
    sets = []                                                   # {name,civ,kind,x,y}
    xy = []

    def place(tx, ty, ownr, okset):
        for ox, oy in offs:
            x = tx + ox; y = ty + oy
            if not (3 <= x < N - 3 and 3 <= y < N - 3): continue
            if owner[y, x] != ownr or int(t[y, x]) not in okset or not inland[y, x] or not comp[y, x]: continue
            if any(int(t[y + j, x + i]) in BAD for j in (-1, 0, 1) for i in (-1, 0, 1)): continue
            if any((x - px) ** 2 + (y - py) ** 2 < MIN_SD2 for px, py in xy): continue
            return x, y
        raise RuntimeError('settlement jagah nahi mili (%d,%d) owner %d' % (tx, ty, ownr))
    sets.append(dict(name='The Crossing', civ='neutral', kind='free_town', x=80, y=80, region=OWN_NEUTRAL)); xy.append((80, 80))
    for ci, (cid, cname, cdir, biome, col) in enumerate(CIVS):
        for ti, (kind, rr, da) in enumerate(TARGETS):
            a = math.radians(cdir + da + rng.uniform(-3, 3)); rj = rr + rng.uniform(-2, 2)
            tx = int(round(C0 + rj * math.cos(a))); ty = int(round(C0 + rj * math.sin(a)))
            x, y = place(tx, ty, ci, OKK + ((HILL,) if kind == 'castle' else ()))
            sets.append(dict(name=NAMES[cid][0][ti], civ=cid, kind=kind, x=x, y=y, region=ci)); xy.append((x, y))
    sets.append(dict(name='Hollow Vale', civ='neutral', kind='vale', x=VALE_XY[0], y=VALE_XY[1], region=OWN_VALE)); xy.append(VALE_XY)
    for i, s in enumerate(sets): s['id'] = i

    # --- road graph
    cst = [ROAD_COST[int(v)] for v in t.ravel()]
    road = np.zeros((N, N), bool)
    edges = []; have = set()

    def connect(a, b, kind):
        if a == b or (min(a, b), max(a, b)) in have: return
        have.add((min(a, b), max(a, b)))
        pa = (sets[a]['x'], sets[a]['y']); pb = (sets[b]['x'], sets[b]['y'])
        path = astar(cst, pa, pb)
        for (x, y) in path:
            if t[y, x] == MOUNTAIN: t[y, x] = HILL                # pass carve
            road[y, x] = True; cst[y * N + x] = 0.35 if t[y, x] != RIVER else 3.0
        L = sum(math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]) for i in range(len(path) - 1))
        sp = simplify(path, 0.7)
        edges.append(dict(a=a, b=b, kind=kind, len=round(L, 1), pts=[v for p in sp for v in p], path=path))
    cap = {s['civ']: s['id'] for s in sets if s['kind'] == 'capital'}
    for ci, c in enumerate(CIVS): connect(cap[c[0]], 0, 'trunk')                            # capital <-> Crossing
    for ci, c in enumerate(CIVS):                                                           # region MST + 2 extra loops
        ids = [s['id'] for s in sets if s['civ'] == c[0]]
        D = lambda p, q: math.hypot(sets[p]['x'] - sets[q]['x'], sets[p]['y'] - sets[q]['y'])
        inT = {ids[0]}; mst = []
        while len(inT) < len(ids):
            best = min(((D(p, q), p, q) for p in inT for q in ids if q not in inT))
            mst.append((best[1], best[2])); inT.add(best[2])
        for p, q in mst: connect(p, q, 'region')
        extra = sorted((D(p, q), p, q) for i, p in enumerate(ids) for q in ids[i + 1:] if (min(p, q), max(p, q)) not in have)
        for d, p, q in extra[:2]:
            if d <= 26: connect(p, q, 'region')
    for ci, c in enumerate(CIVS):                                                           # border road: castle -> agle civ ka sabse nazdeek settlement
        castle = [s['id'] for s in sets if s['civ'] == c[0] and s['kind'] == 'castle'][0]
        nxt = [s['id'] for s in sets if s['civ'] == CIVS[(ci + 1) % 8][0]]
        connect(castle, min(nxt, key=lambda q: math.hypot(sets[q]['x'] - sets[castle]['x'], sets[q]['y'] - sets[castle]['y'])), 'border')
    vale = sets[-1]['id']
    near = min((s['id'] for s in sets if s['civ'] in ('english', 'roman')), key=lambda q: math.hypot(sets[q]['x'] - VALE_XY[0], sets[q]['y'] - VALE_XY[1]))
    connect(vale, near, 'vale')

    tb = t.astype(np.uint8); tb[road] |= 0x80
    return dict(decor=decor, terr=t, road=road, tbyte=tb, owner=owner.astype(np.uint8), sets=sets, edges=edges, comp=comp, elev=e, land=land, rivers=rmask)


# ------------------------------------------------------------------ validation
def validate(W):
    t = W['terr']; sets = W['sets']; edges = W['edges']; owner = W['owner']; ok = True
    print('--- checks ---')
    bad = [s['name'] for s in sets if int(t[s['y'], s['x']]) in (DEEP, SHALLOW, RIVER, MOUNTAIN) or (s['kind'] != 'vale' and int(t[s['y'], s['x']]) == SWAMP)]
    print('settlements paani/mountain me:', bad or 'koi nahi (OK)'); ok &= not bad
    ra = [(x, y) for e in edges for (x, y) in e['path'] if int(t[y, x]) in (DEEP, SHALLOW)]
    print('road paani me:', len(ra) or 'koi nahi (OK)'); ok &= not ra
    adj = {s['id']: [] for s in sets}
    for e in edges: adj[e['a']].append(e['b']); adj[e['b']].append(e['a'])
    seen = {0}; q = [0]
    while q:
        for v in adj[q.pop()]:
            if v not in seen: seen.add(v); q.append(v)
    print('BFS: %d / %d settlements road graph se connected %s' % (len(seen), len(sets), '(OK)' if len(seen) == len(sets) else '(FAIL)')); ok &= len(seen) == len(sets)
    land_main = W['comp'] & ~W['rivers']
    areas = [int(((owner == i) & land_main).sum()) for i in range(8)]
    usable = [int(((owner == i) & land_main & (t != MOUNTAIN)).sum()) for i in range(8)]
    print('civ land areas:', dict(zip([c[0] for c in CIVS], areas)))
    print('civ usable (mountain ke bina):', dict(zip([c[0] for c in CIVS], usable)))
    ratio = max(areas) / min(areas); print('area ratio max/min = %.2f %s' % (ratio, '(OK <=1.3)' if ratio <= 1.3 else '(FAIL)')); ok &= ratio <= 1.3
    ties = sorted({(e['a'], e['b']) for e in edges}); print('settlements %d  edges %d  road cells %d' % (len(sets), len(edges), int(W['road'].sum())))
    return ok, areas


def data_hash(W):
    h = hashlib.sha256(); h.update(W['tbyte'].tobytes()); h.update(W['owner'].tobytes())
    h.update(json.dumps([(s['name'], s['x'], s['y']) for s in W['sets']]).encode()); h.update(json.dumps([(e['a'], e['b'], e['len']) for e in W['edges']]).encode())
    return h.hexdigest()[:16]


# ------------------------------------------------------------------ rendering (2560x2560)
def sprite(w, h, fn):
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0)); fn(ImageDraw.Draw(im)); a = np.array(im); return a[..., :3].astype(np.float32), a[..., 3] > 0


def spr_mountain(w, h, snow):
    def f(d):
        d.polygon([(0, h - 1), (w // 2, 0), (w // 2, h - 1)], fill=(150, 146, 152, 255)); d.polygon([(w // 2, 0), (w - 1, h - 1), (w // 2, h - 1)], fill=(86, 82, 96, 255))
        d.polygon([(w // 2 + 1, h // 3), (w // 2 + 4, h - 1), (w // 2 + 1, h - 1)], fill=(104, 98, 112, 255))
        if snow: d.polygon([(w // 2, 0), (w // 2 - 3, h // 4), (w // 2 + 3, h // 4)], fill=(238, 240, 248, 255))
        d.line([(0, h - 1), (w // 2, 0), (w - 1, h - 1), (0, h - 1)], fill=(44, 40, 54, 255))
    return sprite(w, h, f)


def spr_tree(kind):
    if kind == 'swamp':
        def f(d):
            d.line([(4, 9), (4, 2)], fill=(80, 70, 60, 255)); d.line([(4, 5), (1, 2)], fill=(80, 70, 60, 255)); d.line([(4, 4), (7, 1)], fill=(80, 70, 60, 255)); d.point((2, 8), fill=(110, 130, 90, 255))
        return sprite(9, 10, f)
    big = kind == 'jungle'; rim, mid, hi = ((22, 84, 52), (38, 124, 64), (84, 170, 80)) if big else ((30, 76, 40), (50, 108, 54), (94, 152, 72))
    r = 4 if big else 3; w = 2 * r + 2

    def f(d):
        d.rectangle([r, 2 * r - 1, r + 1, 2 * r + 2], fill=(84, 56, 34, 255)); d.ellipse([0, 0, 2 * r + 1, 2 * r + 1], fill=rim + (255,))
        d.ellipse([1, 1, 2 * r, 2 * r - 1], fill=mid + (255,)); d.ellipse([2, 1, r + 1, r], fill=hi + (255,))
    return sprite(w, 2 * r + 3, f)


def spr_hill():
    def f(d):
        d.ellipse([0, 0, 15, 9], fill=(86, 94, 58, 255)); d.ellipse([1, 0, 14, 7], fill=(112, 120, 76, 255)); d.ellipse([3, 1, 9, 4], fill=(134, 142, 92, 255))
    return sprite(16, 10, f)


def spr_lighthouse():
    def f(d):
        d.polygon([(4, 24), (12, 24), (11, 6), (5, 6)], fill=(236, 232, 224, 255), outline=(60, 50, 50, 255)); d.polygon([(5, 14), (11, 14), (11, 17), (5, 17)], fill=(190, 52, 48, 255))
        d.rectangle([4, 2, 12, 6], fill=(250, 220, 90, 255), outline=(60, 50, 50, 255)); d.polygon([(3, 2), (13, 2), (8, 0)], fill=(120, 40, 40, 255))
    return sprite(16, 26, f)


def spr_hamlet():
    def f(d):
        for (x, y) in ((0, 8), (9, 5), (17, 9)):
            d.rectangle([x, y + 4, x + 6, y + 8], fill=(196, 176, 140, 255), outline=(60, 44, 34, 255)); d.polygon([(x - 1, y + 4), (x + 7, y + 4), (x + 3, y)], fill=(150, 70, 52, 255), outline=(60, 44, 34, 255))
    return sprite(26, 20, f)


def stamp(img, spr, px, py):
    rgb, a = spr; h, w = a.shape; x0 = px - w // 2; y0 = py - h
    xa = max(0, x0); ya = max(0, y0); xb = min(S, x0 + w); yb = min(S, y0 + h)
    if xb <= xa or yb <= ya: return
    sub = a[ya - y0:yb - y0, xa - x0:xb - x0]; reg = img[ya:yb, xa:xb]; reg[sub] = rgb[ya - y0:yb - y0, xa - x0:xb - x0][sub]


def bilerp(grid):
    t = np.clip((np.arange(S, dtype=np.float32) + 0.5) / CELL - 0.5, 0, N - 1.001); i = t.astype(np.int32); f = t - i
    r = grid[i] * (1 - f)[:, None] + grid[i + 1] * f[:, None]
    return r[:, i] * (1 - f)[None, :] + r[:, i + 1] * f[None, :]


def render(W):
    t = W['terr']; rs = np.random.RandomState(SEED + 100)
    X = np.arange(S, dtype=np.float32)[None, :]; Y = np.arange(S, dtype=np.float32)[:, None]
    wx = (vnoise(rs, S, S, 256) - .5) * 12 + (vnoise(rs, S, S, 96) - .5) * 18
    wy = (vnoise(rs, S, S, 256) - .5) * 12 + (vnoise(rs, S, S, 96) - .5) * 18
    ix = np.clip(((X + wx) / CELL).astype(np.int32), 0, N - 1); iy = np.clip(((Y + wy) / CELL).astype(np.int32), 0, N - 1)
    tid = t.astype(np.uint8)[iy, ix]; del wx, wy, ix, iy
    col = PAL[tid]
    # elevation + hillshade (NW light)
    hg = W['elev'] * 0.6 + (t == MOUNTAIN) * 1.2 + (t == HILL) * 0.5
    hh = bilerp(hg.astype(np.float32)); gy_, gx_ = np.gradient(hh)
    col *= (1 + np.clip((gx_ + gy_) * 60, -0.3, 0.3))[..., None]; del hh, gy_, gx_
    n = rs.rand(S, S).astype(np.float32)
    col *= (1 + (np.floor(n * 3) - 1) * 0.035)[..., None]
    col *= (1 + (vnoise(rs, S, S, 48) - .5) * 0.16)[..., None]
    water = tid <= RIVER; landm = ~water
    # water: waves + shore foam
    wv = (rs.rand(S, S) > 0.992) & water
    sh = wv.copy()
    for k in (1, 2, 3): sh[:, k:] |= wv[:, :-k]
    col[sh & water] += 26
    d1 = dil(landm, 2); d2 = dil(landm, 5)
    col[water & d2] += 14
    foam = water & d1 & (((X.astype(np.int32) + Y.astype(np.int32)) & 1) == 0)
    col[foam] = (212, 232, 238)
    # desert dunes / flowers / tufts / plaza cobble
    dm = tid == DESERT; band = np.sin(X * 0.05 + Y * 0.03 + (vnoise(rs, S, S, 24) * 7))
    col[dm] *= (1 + 0.06 * band[dm])[:, None]
    col[(tid == GRASS) & (n > 0.9975)] = (232, 226, 124); col[(tid == STEPPE) & (n > 0.99)] = (126, 126, 62)
    # Crossing: dirt apron + cobble plaza (pixel-circle, warped edge) -- road junction jaisa
    cpx = 80.5 * CELL; rp = np.hypot(X - cpx, Y - cpx) + (vnoise(rs, S, S, 70) - .5) * 26
    apron = rp < 7.2 * CELL; dirt = np.array([150, 120, 84], np.float32)
    col[apron] = col[apron] * 0.35 + dirt * 0.65 * (1 + (n[apron] - .5) * 0.18)[:, None]
    pl = rp < 4.3 * CELL; Xi = X.astype(np.int32); Yi = Y.astype(np.int32); row = Yi // 6; off = (row % 2) * 4
    seam = (((Xi + off) % 8) == 0) | ((Yi % 6) == 0); bh = (((((Xi + off) // 8) * 73856093) ^ (row * 19349663)) & 255) / 255.0
    cob = np.where(seam, 0.70, 0.90 + 0.14 * bh).astype(np.float32)
    stone = np.array([176, 170, 158], np.float32); col[pl] = stone * cob[pl][:, None]
    edge = pl & (rp > 4.3 * CELL - 5); col[edge] = (92, 84, 72)                      # plaza kinara (dark rim)
    # sprites: hills, mountains, trees (y-sorted taaki overlap sahi dikhe)
    items = []
    ys, xs = np.nonzero(t == HILL)
    for y, x in zip(ys, xs):
        if rs.rand() < 0.55: items.append((y * CELL + 10 + int(rs.randint(0, 5)), x * CELL + 8 + int(rs.randint(-3, 4)), 'hill'))      # sirf ~55% hill cells par sprite (dense nahi)
    ys, xs = np.nonzero(t == MOUNTAIN)
    for y, x in zip(ys, xs): items.append((y * CELL + 14 + int(rs.randint(0, 5)), x * CELL + 8 + int(rs.randint(-3, 4)), 'mt%d' % int(rs.randint(0, 3))))
    for kind, tt, cnt in (('forest', FOREST, 3), ('jungle', JUNGLE, 3), ('swamp', SWAMP, 1)):
        ys, xs = np.nonzero(t == tt)
        for y, x in zip(ys, xs):
            for _ in range(cnt): items.append((y * CELL + 5 + int(rs.randint(0, 11)), x * CELL + 2 + int(rs.randint(0, 12)), kind))
    items.sort()
    lib = {'lh': spr_lighthouse(), 'hamlet': spr_hamlet(), 'hill': spr_hill(), 'forest': spr_tree('forest'), 'jungle': spr_tree('jungle'), 'swamp': spr_tree('swamp'),
           'mt0': spr_mountain(22, 20, True), 'mt1': spr_mountain(26, 24, True), 'mt2': spr_mountain(18, 16, False)}
    for dd in W['decor']:                                           # decor (islands): lighthouse / hamlet
        items.append((dd['y'] * CELL + 14, dd['x'] * CELL + 8, 'lh' if dd['kind'] == 'lighthouse' else 'hamlet'))
    items.sort()
    img = np.clip(col, 0, 255).astype(np.uint8); del col
    imgf = img.astype(np.float32)
    for py, px, k in items: stamp(imgf, lib[k], px, py)
    im = Image.fromarray(np.clip(imgf, 0, 255).astype(np.uint8)); del imgf
    # roads (+ bridges)
    dr = ImageDraw.Draw(im)
    for e in W['edges']:
        pts = [((e['pts'][i] + .5) * CELL, (e['pts'][i + 1] + .5) * CELL) for i in range(0, len(e['pts']), 2)]
        dr.line(pts, fill=(104, 78, 48), width=8 if e['kind'] == 'trunk' else 7, joint='curve')
    for e in W['edges']:
        pts = [((e['pts'][i] + .5) * CELL, (e['pts'][i + 1] + .5) * CELL) for i in range(0, len(e['pts']), 2)]
        dr.line(pts, fill=(184, 148, 98), width=5 if e['kind'] == 'trunk' else 4, joint='curve')
    for e in W['edges']:
        for (x, y) in e['path']:
            if t[y, x] == RIVER:
                cx = (x + .5) * CELL; cy = (y + .5) * CELL; dr.rectangle([cx - 8, cy - 5, cx + 8, cy + 5], fill=(150, 108, 66), outline=(84, 58, 34))
    return im


def save_outputs(W, im):
    cdir = os.path.join(ROOT, 'assets', 'worldmap'); os.makedirs(cdir, exist_ok=True)
    nch = N // CHK; px = CHK * CELL
    for cy in range(nch):
        for cx in range(nch):
            c = im.crop((cx * px, cy * px, cx * px + px, cy * px + px)).quantize(colors=96, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
            c.save(os.path.join(cdir, 'chunk_%d_%d.png' % (cx, cy)), optimize=True)
    # minimap 160x160 (1 px per cell): terrain colour + region tint + roads
    cm = PAL[W['terr'].astype(np.uint8)].copy()
    for i, c in enumerate(CIVS):
        k = W['owner'] == i; rgb = np.array([int(c[4][j:j + 2], 16) for j in (1, 3, 5)], np.float32); cm[k] = cm[k] * 0.72 + rgb * 0.28
    cm[W['road']] = (236, 220, 176)
    Image.fromarray(np.clip(cm, 0, 255).astype(np.uint8)).save(os.path.join(cdir, 'minimap.png'), optimize=True)
    im.resize((640, 640), Image.LANCZOS).quantize(colors=160, dither=Image.Dither.NONE).save(os.path.join(cdir, 'overview.png'), optimize=True)   # far-zoom overview (4 px/cell)


def write_json(W, areas):
    sets = [{k: s[k] for k in ('id', 'name', 'civ', 'kind', 'x', 'y', 'region')} for s in W['sets']]
    capmap = {s['civ']: s['id'] for s in W['sets'] if s['kind'] == 'capital'}
    civs = [dict(id=c[0], idx=i, name=c[1], dir=c[2], biome=c[3], color=c[4], capital=capmap[c[0]], area=areas[i]) for i, c in enumerate(CIVS)]
    doc = dict(v=1, name='The Crown Basin', seed=SEED, hash=data_hash(W), W=N, H=N, cell=CELL, chunkCells=CHK, chunkPx=CHK * CELL, chunks=N // CHK,
               terrainNames=TNAMES, runCost=RUN_COST, roadBit=128, owners=dict(neutral=OWN_NEUTRAL, vale=OWN_VALE),
               files=dict(bin='data/worldmap.bin', chunk='assets/worldmap/chunk_{x}_{y}.png', minimap='assets/worldmap/minimap.png', overview='assets/worldmap/overview.png'),
               civs=civs, settlements=sets, edges=[{k: e[k] for k in ('a', 'b', 'kind', 'len', 'pts')} for e in W['edges']],
               spare={k: v[1] for k, v in NAMES.items()}, decor=W['decor'],
               regions=[dict(id=i, name=REGION_NAMES[i], civ=(CIVS[i][0] if i < 8 else 'neutral')) for i in range(10)], kindNames=KIND_NAMES)
    with open(os.path.join(ROOT, 'data', 'worldmap.json'), 'w', encoding='utf-8') as f: json.dump(doc, f, separators=(',', ':'))
    with open(os.path.join(ROOT, 'data', 'worldmap.bin'), 'wb') as f: f.write(W['tbyte'].tobytes()); f.write(W['owner'].tobytes())


def font(sz):
    for p in ('C:/Windows/Fonts/segoeuib.ttf', 'C:/Windows/Fonts/arialbd.ttf'):
        try: return ImageFont.truetype(p, sz)
        except Exception: pass
    return ImageFont.load_default()


def preview(W, im, out):
    P = 1600; k = P / S; pv = im.resize((P, P), Image.LANCZOS).convert('RGBA')
    ov = Image.new('RGBA', (P, P), (0, 0, 0, 0)); small = np.zeros((N, N, 4), np.uint8)
    for i, c in enumerate(CIVS): small[W['owner'] == i] = [int(c[4][j:j + 2], 16) for j in (1, 3, 5)] + [60]
    small[~W['land']] = 0
    pv = Image.alpha_composite(pv, Image.fromarray(small).resize((P, P), Image.BILINEAR)); d = ImageDraw.Draw(pv)
    fL = font(30); fS = font(15)
    for i, c in enumerate(CIVS):                                # region labels
        a = math.radians(c[2]); x = (C0 + 64 * math.cos(a) + .5) * CELL * k; y = (C0 + 64 * math.sin(a) + .5) * CELL * k
        if i == 0: x -= 90
        d.text((x, y), c[1].upper(), font=fL, fill=(255, 255, 255, 215), anchor='mm', stroke_width=3, stroke_fill=(0, 0, 0, 200))
    colmap = {c[0]: c[4] for c in CIVS}
    for s in W['sets']:
        x = (s['x'] + .5) * CELL * k; y = (s['y'] + .5) * CELL * k; cc = colmap.get(s['civ'], '#FFFFFF'); kd = s['kind']
        rad = {'capital': 11, 'free_town': 11, 'town': 8, 'castle': 8, 'village': 5, 'vale': 8}[kd]
        if kd == 'castle': d.rectangle([x - rad, y - rad, x + rad, y + rad], fill=cc, outline=(20, 20, 20), width=2)
        else: d.ellipse([x - rad, y - rad, x + rad, y + rad], fill=cc, outline=(20, 20, 20), width=2)
        if kd in ('capital', 'free_town'): d.ellipse([x - rad - 4, y - rad - 4, x + rad + 4, y + rad + 4], outline=(255, 255, 255), width=2)
        d.text((x, y + rad + 3), s['name'], font=fS, fill=(255, 255, 255, 255), anchor='mt', stroke_width=2, stroke_fill=(0, 0, 0, 255))
    d.rectangle([10, 10, 330, 34 + 0], fill=(0, 0, 0, 150)); d.text((18, 14), 'The Crown Basin  -  seed %d  -  160x160' % SEED, font=fS, fill=(255, 255, 255, 255))
    pv.convert('RGB').save(out, optimize=True)


def main():
    W = world_data()
    ok, areas = validate(W)
    print('data hash', data_hash(W))
    if '--check' in sys.argv:
        print('determinism:', 'OK' if data_hash(world_data()) == data_hash(W) else 'FAIL'); return 0 if ok else 1
    os.makedirs(os.path.join(ROOT, 'data'), exist_ok=True); os.makedirs(os.path.join(ROOT, 'docs'), exist_ok=True)
    write_json(W, areas); print('json + bin written'); im = render(W); print('render done'); save_outputs(W, im); print('chunks + minimap written')
    preview(W, im, os.path.join(ROOT, 'docs', 'worldmap_preview.png')); print('preview written')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())
# END build_worldmap.py -- SEED/TARGETS/ROAD_COST/biome thresholds yahin se tune hote hain; dobara chalane par assets/worldmap + data/worldmap.* overwrite hote hain (deterministic).
