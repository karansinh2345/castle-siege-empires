"""
build-atlases.py -- assets/raw/*.png (AI-generated 2.5D sheets) -> saaf sprites + Phaser 3 atlas (PNG + JSON) in assets/atlases/

KYA KARTA HAI:
  1. Sheet ka olive background hataata hai (border se flood-fill; bg se dark pixel = shadow -> semi-transparent black, baaki transparent).
  2. Bottom-right ka halka 4-point sparkle/star artifact saaf karta hai (kam-saturation + chhota blob; sirf corner window mein).
  3. Sprites ko connected-cluster se kaat'ta hai (grid-sheets mein cell assignment), game-scale tak chhota karta hai (SHEETS[...]['scale']).
  4. Har sheet ka ek atlas PNG + Phaser JSON-hash (frame + pivot = foot/base ya diamond centre) + src/core/atlas-manifest.js likhta hai.
KAISE CHALAYEIN: python tools/build-atlases.py            (sab sheets)      |   python tools/build-atlases.py houses_civ_4x2 --debug  (ek sheet + debug montage)
Naya sheet = SHEETS mein ek entry (name list = left->right, top->bottom order). Cluster count na mile to WARN print hota hai.
Pure numpy + Pillow (cv2/scipy nahi chahiye). Output deterministic hai (random nahi).
"""
import os, sys, json
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'assets', 'raw'); OUT = os.path.join(ROOT, 'assets', 'atlases'); DBG = os.path.join(ROOT, 'assets', 'raw', '_debug')
CIVS8 = ['spanish', 'english', 'roman', 'persian', 'egyptian', 'arab', 'indian', 'japanese']

# pivot: 'foot' = bottom-centre (units/trees/props), 'base' = bottom-centre of solid body (buildings), 'diamond' = bbox centre (ground tiles), 'center'
# grid=(rows, cols): cluster cell-assignment (anim sheets, jahan talwar/teer alag cluster ban jaate hain). gap = merge distance (px, full-res).
ANIM = ['walk0', 'walk1', 'attack0', 'attack1', 'hit', 'defeat']
SHEETS = {
    'terrain_roads_paving_3x5': dict(scale=0.27, pivot='diamond', gap=6, grid=(3, 5), names=[
        'cobble_gray', 'cobble_mossy', 'flagstone_cream', 'sandstone_gold', 'slate_dark',
        'brick_herringbone', 'gravel', 'cobble_grass_edge', 'cobble_dirt_edge', 'stepping_stones',
        'road_straight_a', 'road_straight_b', 'road_crossing', 'road_corner', 'dirt_track']),
    'terrain_grass_soil_3x5': dict(scale=0.27, pivot='diamond', gap=6, grid=(3, 5), names=[
        'soil_a', 'soil_b', 'soil_dark', 'furrows', 'sand',
        'crop_sprouts', 'crop_wheat', 'woodland_floor_a', 'woodland_floor_b', 'dirt_grass_mix',
        'grass_a', 'grass_b', 'grass_c', 'grass_flowers_yellow', 'grass_flowers_blue']),
    'houses_civ_4x2': dict(scale=0.40, pivot='base', gap=8, grid=(2, 4), names=['house_' + c for c in CIVS8]),
    'castles_civ_4x2': dict(scale=0.42, pivot='base', gap=8, grid=(2, 4), names=['castle_' + c for c in CIVS8]),
    'watchtowers_civ_4x2': dict(scale=0.32, pivot='base', gap=8, grid=(2, 4), names=['tower_' + c for c in CIVS8]),
    'forts_siege_2x5': dict(scale=0.32, pivot='base', gap=8, grid=(2, 5), names=[
        'wall_straight_a', 'wall_straight_b', 'wall_corner', 'gatehouse', 'wall_breach',
        'siege_ram', 'siege_tower', 'siege_trebuchet', 'siege_ballista', 'siege_ladders_stakes']),
    # 4-sided castle wall set (NEW): 2x4 grid, reading order: row1 = SW-NE wall (front), NW-SE wall (front), SW-NE wall (back/mirrored: walkway+stairs), NW-SE wall (back: railing);
    # row2 = outer 90deg corner, inner corner, gatehouse, breached wall. Raw file: assets/raw/fort_walls_4way_2x4.png (nahi hai to yeh sheet SKIP hoti hai, baaki build chalta hai).
    # Star artifact breached piece ke paas hota hai: agar sprite ke UPAR ho to is entry mein star_at=(cx, cy) do (unblend_star).
    'fort_walls_4way_2x4': dict(scale=0.32, pivot='base', gap=8, grid=(2, 4), names=[
        'wall_swne_front', 'wall_nwse_front', 'wall_swne_back', 'wall_nwse_back', 'corner_outer', 'corner_inner', 'gatehouse', 'wall_breached']),
    'units_roster': dict(scale=0.42, pivot='foot', gap=4, rows=[8, 6, 4], names=[
        'inf_swordsman', 'inf_pikeman', 'inf_roman_legionary', 'rng_hooded_archer', 'rng_crossbowman', 'inf_samurai', 'inf_arab_swordsman', 'elite_hollow_king',
        'cav_knight', 'cav_lancer', 'cav_horse_archer', 'cav_camel', 'cav_cataphract', 'cav_samurai',
        'war_elephant', 'war_chariot', 'standard_bearer', 'relic_bell_cart']),
    'villagers_animals_banners': dict(scale=0.42, pivot='foot', gap=4, rows=[10, 10, 10, 11], names=[
        'kid_boy_red', 'kid_girl_yellow', 'kid_boy_sword', 'kid_girl_basket', 'woman_jug', 'woman_cloth', 'woman_basket', 'woman_elder', 'woman_flowers', 'woman_noble',
        'man_spear', 'man_elder', 'man_halberd', 'man_scribe', 'man_smith', 'man_woodcutter', 'man_monk', 'rider_a', 'rider_b', 'rider_c',
        'cow', 'sheep', 'goat', 'pig', 'donkey', 'horse', 'dog', 'cat', 'hen_chicks', 'rooster',
        'pelayo_idle', 'pelayo_walk', 'banner_arab', 'banner_egyptian', 'banner_english', 'banner_indian', 'banner_japanese', 'banner_persian', 'banner_spanish', 'banner_roman', 'banner_sunburst']),
    'props_market_2x5': dict(scale=0.38, pivot='base', gap=8, grid=(2, 5), names=[
        'stall_red', 'stall_blue', 'stall_green', 'well', 'haystack', 'cart', 'barrels_crates', 'anvil', 'campfire', 'trough']),
    'trees_foliage_2x5': dict(scale=0.45, pivot='foot', gap=4, grid=(2, 5), names=[
        'tree_oak_a', 'tree_oak_b', 'tree_oak_c', 'tree_oak_d', 'bush', 'tree_pine', 'tree_cypress', 'tree_palm', 'tree_autumn', 'tree_cherry']),
    'anim_infantry_4x6': dict(scale=0.42, pivot='foot', gap=4, grid=(4, 6), names=[r + '_' + a for r in ('pelayo', 'swordsman', 'longbowman', 'hollow_king') for a in ANIM]),
    'anim_cavalry_heavy_4x6': dict(scale=0.42, pivot='foot', gap=4, grid=(4, 6), names=[r + '_' + a for r in ('knight', 'horse_archer', 'elephant', 'chariot') for a in ANIM]),
    'biomes_ui_2row': dict(scale=0.29, pivot='diamond', gap=4, rows=[6, 8], iconscale=0.7, iconfrom=6, names=[
        'biome_snow', 'biome_ice', 'biome_water', 'biome_mountain', 'biome_cliff', 'biome_scorched',
        'icon_gold', 'icon_wood', 'icon_iron', 'icon_food', 'icon_battle', 'icon_castle', 'icon_bell', 'icon_shield']),
}


# ---------------------------------------------------------------- background key + sparkle
def dilate(m, r=1):
    """Boolean dilation (square, radius r) -- numpy slices; r chhota rakho (speed)."""
    for _ in range(r):
        p = np.pad(m, 1); o = m.copy()
        for dy in (0, 1, 2):
            for dx in (0, 1, 2): o |= p[dy:dy + m.shape[0], dx:dx + m.shape[1]]
        m = o
    return m


def key_background(rgb):
    """rgb uint8 HxWx3 -> RGBA uint8: bg = transparent, bg-ka-dark-version = soft black shadow. Border se flood-fill (andar ka dark green safe)."""
    h, w, _ = rgb.shape; f = rgb.astype(np.float32)
    edge = np.concatenate([f[0], f[-1], f[:, 0], f[:, -1]]); bg = np.median(edge, axis=0)
    k = (f @ bg) / float(bg @ bg)                                         # brightness ratio vs bg (shadow = <1)
    res = np.sqrt(((f - k[..., None] * bg) ** 2).sum(-1))                 # bg-colour se rang-dooori (hue match)
    bgish = (res < 10) & (k > 0.30) & (k < 1.25)
    reach = np.zeros((h, w), bool); reach[0, :] = bgish[0, :]; reach[-1, :] = bgish[-1, :]; reach[:, 0] = bgish[:, 0]; reach[:, -1] = bgish[:, -1]
    for it in range(4000):                                                # flood: har loop 8 step dilate, bgish se AND
        new = dilate(reach, 8) & bgish
        if (new == reach).all(): break
        reach = new
    return bg, k, bgish, reach


def to_rgba(rgb, k, bgish, reach):
    a = np.full(rgb.shape[:2], 255, np.uint8); out = rgb.copy()
    sh = np.clip((1.0 - k) * 1.6, 0, 0.55)                                # shadow strength
    a_bg = np.where(k < 0.96, (sh * 255), 0).astype(np.uint8)
    a[reach] = a_bg[reach]; out[reach] = 0                                # bg = black + alpha (shadow) ya 0
    return np.dstack([out, a])


# ---------------------------------------------------------------- clustering
def label_small_from(sm):
    """8-connected labeling (iterative stack) on small mask -> (lab, n)."""
    sh, sw = sm.shape; lab = np.zeros((sh, sw), np.int32); n = 0; ys, xs = np.nonzero(sm)
    for y, x in zip(ys, xs):
        if lab[y, x]: continue
        n += 1; stack = [(y, x)]; lab[y, x] = n
        while stack:
            cy, cx = stack.pop()
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    ny, nx = cy + dy, cx + dx
                    if 0 <= ny < sh and 0 <= nx < sw and sm[ny, nx] and not lab[ny, nx]: lab[ny, nx] = n; stack.append((ny, nx))
    return lab, n


SC = 4                                                                     # cluster resolution = 1/4


def find_star(rgb, bg):
    """Sparkle = bg ke upar ~30% safed overlay (rang ~ (112,122,104), bilkul flat). Har channel mein 'overlay alpha' a=(p-bg)/(255-bg) barabar aur 0.04..0.36
    -> star-tinted bg. Sirf corner window + connected blob (80..4000 px, bbox<=100, fill<0.75) -> sprite ke grey pixels bachte hain. returns bool mask (full-res)."""
    h, w, _ = rgb.shape; y0, x0 = int(h * 0.5), int(w * 0.80)
    win = rgb[y0:, x0:].astype(np.float32); al = (win - bg) / (255.0 - bg)
    cons = ((al.max(-1) - al.min(-1)) < 0.045) & (al.mean(-1) > 0.04) & (al.mean(-1) < 0.36)
    lab, n = label_small_from(cons); mask = np.zeros((h, w), bool); cnt = 0
    for i in range(1, n + 1):
        ys, xs = np.nonzero(lab == i); bh, bw = ys.max() - ys.min() + 1, xs.max() - xs.min() + 1
        if 80 <= len(ys) <= 4000 and bh <= 100 and bw <= 100 and len(ys) < 0.75 * bh * bw:
            mask[y0 + ys, x0 + xs] = True; cnt += 1
    return dilate(mask, 2), cnt


def star_template():
    """Clean sheet (anim_infantry) se star ka alpha-map nikalo: a(x,y) ~ 0.30 star ke andar, 0 baahar. returns (a_map HxW float, cx, cy rel)."""
    rgb = np.array(Image.open(os.path.join(RAW, 'anim_infantry_4x6.png')).convert('RGB')); bg, k, bgish, reach = key_background(rgb)
    m, n = find_star(rgb, bg); ys, xs = np.nonzero(m); y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    al = ((rgb[y0:y1, x0:x1].astype(np.float32) - bg) / (255.0 - bg)).mean(-1)
    return np.where(m[y0:y1, x0:x1], np.clip(al, 0, 0.45), 0.0).astype(np.float32)


def unblend_star(rgb, cx, cy, tmpl):
    """Star jo sprite ke UPAR hai (units_roster: bell cart): overlay ulta karo, orig = (p - a*255)/(1-a). (cx,cy) = star ka centre (haath se naapa;
    auto-search galat jagah jaata tha -> hata diya). Baaki baareek edge-arc 0.42x downscale mein dikhta nahi."""
    th, tw = tmpl.shape; y0, x0 = cy - th // 2, cx - tw // 2
    reg = rgb[y0:y0 + th, x0:x0 + tw].astype(np.float32); a = tmpl[..., None]
    res = rgb.copy(); res[y0:y0 + th, x0:x0 + tw] = np.round(np.clip((reg - a * 255.0) / (1.0 - a), 0, 255)).astype(np.uint8)
    return res


def clusters(solid, rgb, cfg):
    """solid (HxW bool) -> (lab_small, boxes{id:[x0,y0,x1,y1,cnt]}) ; chhote fragments (talwar/teer/lance) paas ke bade sprite mein merge;
    """
    h, w = solid.shape; sh, sw = h // SC, w // SC
    sm = solid[:sh * SC, :sw * SC].reshape(sh, SC, sw, SC).any(axis=(1, 3))
    lab, n = label_small_from(dilate(sm, max(1, cfg['gap'] // SC)) if cfg['gap'] > SC else sm)
    boxes = {}
    for i in range(1, n + 1):
        ys, xs = np.nonzero((lab == i) & sm)
        if len(ys) == 0: continue
        boxes[i] = [xs.min() * SC, ys.min() * SC, (xs.max() + 1) * SC, (ys.max() + 1) * SC, len(ys)]
    big = [i for i in boxes if boxes[i][4] >= cfg.get('fragmin', 70)]
    for i in list(boxes):                                                  # fragments merge
        if i in big or not big: continue
        b = boxes[i]; best = None; bd = 1e9
        for j in big:
            c = boxes[j]; dx = max(c[0] - b[2], b[0] - c[2], 0); dy = max(c[1] - b[3], b[1] - c[3], 0); d = (dx * dx + dy * dy) ** 0.5
            if d < bd: bd, best = d, j
        if best is not None and bd < cfg.get('fragdist', 56):
            c = boxes[best]; boxes[best] = [min(c[0], b[0]), min(c[1], b[1]), max(c[2], b[2]), max(c[3], b[3]), c[4] + b[4]]
            lab[lab == i] = best; del boxes[i]
        elif b[4] < 12: del boxes[i]; lab[lab == i] = 0
    return lab, boxes


def order_boxes(boxes, cfg, W, H):
    """Reading order. grid=(r,c): cluster centre -> cell, ek cell ke clusters merge. rows=[n..]: y-sort phir row-wise x-sort.
    returns list of (box, [label ids]) (None = khaali cell)."""
    if 'grid' in cfg:
        R, C = cfg['grid']; cells = {}
        for i, b in boxes.items():
            cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
            key = (min(R - 1, int(cy / H * R)), min(C - 1, int(cx / W * C)))
            if key in cells: c = cells[key][0]; cells[key] = ([min(c[0], b[0]), min(c[1], b[1]), max(c[2], b[2]), max(c[3], b[3]), c[4] + b[4]], cells[key][1] + [i])
            else: cells[key] = (list(b), [i])
        return [cells.get((r, c)) for r in range(R) for c in range(C)]
    items = sorted(boxes.items(), key=lambda kv: (kv[1][1] + kv[1][3]) / 2)
    out = []; k = 0
    for n in cfg['rows']:
        grp = sorted(items[k:k + n], key=lambda kv: kv[1][0]); k += n; out += [(b, [i]) for i, b in grp]
    return out


# ---------------------------------------------------------------- packing + export
def pack(sprites, maxw=1024):
    """Shelf packer: sprites = [(name, Image)] -> (atlas Image, {name:(x,y,w,h)}). Sorted by height; 2px padding (bleed-safe)."""
    order = sorted(range(len(sprites)), key=lambda i: -sprites[i][1].height)
    x = y = rowh = 0; pos = {}; pad = 2; W = 0
    for i in order:
        n, im = sprites[i]
        if x + im.width + pad > maxw: x = 0; y += rowh + pad; rowh = 0
        pos[n] = (x + pad // 2, y + pad // 2, im.width, im.height); x += im.width + pad; rowh = max(rowh, im.height + pad); W = max(W, x)
    H = y + rowh
    pw = 1
    while pw < W: pw *= 2
    ph = 1
    while ph < H: ph *= 2
    atlas = Image.new('RGBA', (pw, ph), (0, 0, 0, 0))
    for n, im in sprites: atlas.alpha_composite(im, (pos[n][0], pos[n][1]))
    return atlas, pos


def pivot_for(kind, im):
    """(px,py) pixel pivot in the cropped, scaled sprite. foot/base: bottom-centre of *opaque* body (shadow ke upar), diamond: centre."""
    a = np.array(im)[..., 3]; w, h = im.size
    if kind == 'diamond': return w / 2.0, h / 2.0
    solid = a > 200; ys, xs = np.nonzero(solid)
    if len(ys) == 0: return w / 2.0, h * 0.9
    by = ys.max()                                                          # sabse neeche ka opaque pixel = paon/neev
    row = np.nonzero(solid[max(0, by - 3):by + 1].any(0))[0]
    return float((row.min() + row.max()) / 2.0 if len(row) else w / 2.0), float(by)


STAR_AT = (1224, 634); _ST = []


def STAR_T():
    if not _ST: _ST.append(star_template())
    return _ST[0]


SPR = {}                                                                   # sheet -> {name: (Image, (ax, ay))}  (swap export ke liye)


def process(name, cfg, debug=False):
    src = os.path.join(RAW, name + '.png')
    rgb = np.array(Image.open(src).convert('RGB')); H, W, _ = rgb.shape
    sa = cfg.get('star_at', STAR_AT)                                                                      # watermark star SAB sheets mein ~(1224,634) par hai (bg ya sprite ke upar) -> unblend (bg par bhi harmless)
    if sa and rgb.shape[1] == 1344 and rgb.shape[0] == 756: rgb = unblend_star(rgb, sa[0], sa[1], STAR_T())
    bg, k, bgish, reach = key_background(rgb)
    star, nstar = find_star(rgb, bg); reach = reach | star                  # sparkle = background maan lo (alpha 0)
    rgba = to_rgba(rgb, k, bgish, reach)
    solid = ~reach                                                         # bg-connected nahi = sprite
    lab, boxes = clusters(solid, rgb, cfg); ordered = order_boxes(boxes, cfg, W, H)
    names = cfg['names']; ok = len(ordered) == len(names) and all(o is not None for o in ordered)
    print(f"{name}: clusters {len(boxes)} -> expected {len(names)} {'OK' if ok else 'WARN'} (sparkle blobs removed {nstar})")
    sprites = []; meta = {}; hs, ws = lab.shape
    for i, item in enumerate(ordered[:len(names)]):
        if item is None: continue
        b, ids = item
        own = np.isin(lab, ids)                                            # apne labels (small res)
        own_up = np.zeros((H, W), bool); up = np.kron(dilate(own, 3), np.ones((SC, SC), bool)); own_up[:up.shape[0], :up.shape[1]] = up
        other = np.zeros((H, W), bool); ot = np.kron(((lab > 0) & ~own), np.ones((SC, SC), bool)); other[:ot.shape[0], :ot.shape[1]] = ot
        a = rgba.copy(); keep = own_up & ~(solid & other)                  # padosi ke solid pixels hatao
        a[..., 3] = np.where(keep, a[..., 3], 0)
        pad = 12; box = (max(0, b[0] - pad), max(0, b[1] - pad), min(W, b[2] + pad), min(H, b[3] + pad))
        crop = Image.fromarray(a[box[1]:box[3], box[0]:box[2]], 'RGBA')
        bb = crop.getbbox()
        if bb: crop = crop.crop(bb)
        sc = cfg.get('iconscale', cfg['scale']) if i >= cfg.get('iconfrom', 10 ** 9) else cfg['scale']
        im = crop.resize((max(1, round(crop.width * sc)), max(1, round(crop.height * sc))), Image.LANCZOS)
        arr = np.array(im); arr[..., :3] = np.where(arr[..., 3:4] > 0, arr[..., :3], 0); im = Image.fromarray(arr, 'RGBA')
        sprites.append((names[i], im)); meta[names[i]] = pivot_for(cfg['pivot'], im)
    SPR[name] = {n: (im, meta[n]) for n, im in sprites}
    atlas, pos = pack(sprites)
    os.makedirs(OUT, exist_ok=True); atlas.save(os.path.join(OUT, name + '.png'), optimize=True)
    frames = {}
    for n, im in sprites:
        x, y, w, h = pos[n]; px, py = meta[n]
        frames[n] = {'frame': {'x': x, 'y': y, 'w': w, 'h': h}, 'rotated': False, 'trimmed': False,
                     'spriteSourceSize': {'x': 0, 'y': 0, 'w': w, 'h': h}, 'sourceSize': {'w': w, 'h': h},
                     'pivot': {'x': round(px / w, 4), 'y': round(py / h, 4)}, 'anchor': [round(px, 1), round(py, 1)]}
    json.dump({'frames': frames, 'meta': {'image': name + '.png', 'format': 'RGBA8888', 'size': {'w': atlas.width, 'h': atlas.height}, 'scale': '1', 'app': 'tools/build-atlases.py'}},
              open(os.path.join(OUT, name + '.json'), 'w'), indent=1)
    if debug:
        from PIL import ImageDraw
        os.makedirs(DBG, exist_ok=True); cw = 150; cols = 8; rws = (len(sprites) + cols - 1) // cols
        lm = Image.new('RGBA', (cols * cw, rws * 150), (90, 110, 80, 255)); dr = ImageDraw.Draw(lm)
        for q, (n, im) in enumerate(sprites):
            s = min(1.0, 110 / max(im.size)); im2 = im.resize((max(1, int(im.width * s)), max(1, int(im.height * s)))); x, y = (q % cols) * cw, (q // cols) * 150
            lm.alpha_composite(im2, (x + (cw - im2.width) // 2, y + 120 - im2.height)); dr.text((x + 3, y + 126), n[:24], fill=(255, 255, 255, 255))
        lm.save(os.path.join(DBG, name + '_labels.png'))
        os.makedirs(DBG, exist_ok=True); bgim = Image.new('RGBA', atlas.size, (90, 110, 80, 255)); bgim.alpha_composite(atlas); bgim.save(os.path.join(DBG, name + '_atlas.png'))
    return {n: {'w': pos[n][2], 'h': pos[n][3], 'ax': round(meta[n][0], 1), 'ay': round(meta[n][1], 1), 'x': pos[n][0], 'y': pos[n][1]} for n, _ in sprites}, atlas.size, ok   # x,y = atlas mein frame ka rect (HUD CSS-sprite ke liye)


# ---------------------------------------------------------------- swap: purane ASSET_MANIFEST.images naamon ko naye art se badlo (scenes ko chhue bina)
SWAP_DIR = os.path.join(ROOT, 'assets', 'swap')
TILE_MAP = {   # purana tile name -> (sheet, naya frame)
    'grass_0': ('terrain_grass_soil_3x5', 'grass_a'), 'grass_1': ('terrain_grass_soil_3x5', 'grass_a'), 'grass_2': ('terrain_grass_soil_3x5', 'grass_b'), 'grass_3': ('terrain_grass_soil_3x5', 'grass_a'),
    'grass_flower_0': ('terrain_grass_soil_3x5', 'grass_flowers_yellow'), 'grass_flower_1': ('terrain_grass_soil_3x5', 'grass_flowers_blue'), 'grass_flower_2': ('terrain_grass_soil_3x5', 'grass_flowers_yellow'),
    'dirt_0': ('terrain_grass_soil_3x5', 'soil_a'), 'dirt_1': ('terrain_grass_soil_3x5', 'soil_b'), 'dirt_2': ('terrain_grass_soil_3x5', 'dirt_grass_mix'),
    'cobble_0': ('terrain_roads_paving_3x5', 'cobble_gray'), 'cobble_1': ('terrain_roads_paving_3x5', 'cobble_mossy'),
    'farm_0': ('terrain_grass_soil_3x5', 'crop_sprouts'), 'farm_1': ('terrain_grass_soil_3x5', 'crop_wheat'), 'farm_2': ('terrain_grass_soil_3x5', 'furrows'),
    'forest_0': ('terrain_grass_soil_3x5', 'woodland_floor_a'), 'forest_1': ('terrain_grass_soil_3x5', 'woodland_floor_b')}
OBJ_MAP = {    # purana object name -> (sheet, frame, kind)   kind: tile | building(oy lifted to footprint centre) | foot
    'tree_0': ('trees_foliage_2x5', 'tree_oak_a', 'foot'), 'tree_1': ('trees_foliage_2x5', 'tree_oak_b', 'foot'), 'tree_2': ('trees_foliage_2x5', 'tree_oak_c', 'foot'),
    'tree_3': ('trees_foliage_2x5', 'tree_oak_d', 'foot'), 'bush': ('trees_foliage_2x5', 'bush', 'foot'),
    'stall_0': ('props_market_2x5', 'stall_red', 'building'), 'stall_1': ('props_market_2x5', 'stall_blue', 'building'), 'stall_2': ('props_market_2x5', 'stall_green', 'building'),
    'well': ('props_market_2x5', 'well', 'building'), 'haystack': ('props_market_2x5', 'haystack', 'building')}
for _c in CIVS8:
    OBJ_MAP['keep_' + _c] = ('castles_civ_4x2', 'castle_' + _c, 'building'); OBJ_MAP['tower_' + _c] = ('watchtowers_civ_4x2', 'tower_' + _c, 'building')
    OBJ_MAP['house_%s_0' % _c] = ('houses_civ_4x2', 'house_' + _c, 'building'); OBJ_MAP['house_%s_1' % _c] = ('houses_civ_4x2', 'house_' + _c, 'building')
OBJ_MAP['wall_x'] = ('fort_walls_4way_2x4', 'wall_nwse_front', 'building'); OBJ_MAP['wall_y'] = ('fort_walls_4way_2x4', 'wall_swne_front', 'building')   # purane manifest wall keys -> naye walls
for _c in ('arab', 'egyptian', 'english', 'indian', 'japanese', 'persian', 'spanish', 'roman'):
    OBJ_MAP['banner_' + _c] = ('villagers_animals_banners', 'banner_' + _c, 'foot')


def tile_top(im):
    """Tile ka sirf upar ka diamond (slab-thickness + kaali outline kaat ke) 64x32 mein: 1.20x over-scale phir centre-crop -> grid mein kaali lakeer nahi."""
    w, h = im.size; top = im.crop((0, 0, w, max(2, w // 2)))
    big = top.resize((round(64 * 1.20), round(32 * 1.20)), Image.LANCZOS); x0 = (big.width - 64) // 2; y0 = (big.height - 32) // 2
    return big.crop((x0, y0, x0 + 64, y0 + 32))


# Vikings / Xin ke liye naye art ka tinted fallback (unki apni sheet nahi hai): (civ, source civ, multiply tint). Old voxel keep/tower/house hat jaate hain -> style clash + missing look nahi.
TINT_CIVS = [('vikings', 'english', (222, 176, 128)), ('xin', 'japanese', (255, 178, 156))]


def tint_img(im, rgb):
    a = np.array(im).astype(np.float32); a[..., :3] = np.clip(a[..., :3] * (np.array(rgb, np.float32) / 255.0), 0, 255); return Image.fromarray(a.astype(np.uint8), 'RGBA')


def export_swap():
    os.makedirs(SWAP_DIR, exist_ok=True); ov = {}
    for old, (sh, fr) in TILE_MAP.items():
        if sh not in SPR: continue
        im, _ = SPR[sh][fr]; im = tile_top(im); im.save(os.path.join(SWAP_DIR, old + '.png'))
        ov[old] = {'path': 'assets/swap/%s.png' % old, 'w': 64, 'h': 32, 'ox': 32, 'oy': 16}
    for old, (sh, fr, kind) in OBJ_MAP.items():
        if sh not in SPR: continue                                                      # sheet raw nahi thi -> purana art rahega
        im, (ax, ay) = SPR[sh][fr]; w, h = im.size
        if kind == 'building': ay = ay - 0.20 * w                           # anchor = footprint ka centre (front-corner se thoda upar)
        im.save(os.path.join(SWAP_DIR, old + '.png')); ov[old] = {'path': 'assets/swap/%s.png' % old, 'w': w, 'h': h, 'ox': int(round(ax)), 'oy': int(round(ay))}
    for civ, src, tint in TINT_CIVS:                                                   # tinted fallback (zero missing-key: ye naam manifest.js mein pehle se hain, sirf art badalta hai)
        if 'castles_civ_4x2' not in SPR or 'houses_civ_4x2' not in SPR: continue
        for old, (sh, fr) in (('keep_' + civ, ('castles_civ_4x2', 'castle_' + src)), ('tower_' + civ, ('watchtowers_civ_4x2', 'tower_' + src)),
                              ('house_%s_0' % civ, ('houses_civ_4x2', 'house_' + src)), ('house_%s_1' % civ, ('houses_civ_4x2', 'house_' + src))):
            im, (ax, ay) = SPR[sh][fr]; w, h = im.size; im = tint_img(im, tint); ay = ay - 0.20 * w
            im.save(os.path.join(SWAP_DIR, old + '.png')); ov[old] = {'path': 'assets/swap/%s.png' % old, 'w': w, 'h': h, 'ox': int(round(ax)), 'oy': int(round(ay))}
    with open(os.path.join(ROOT, 'src', 'core', 'manifest-overrides.js'), 'w', encoding='utf-8') as f:
        js = ['// AUTO-GENERATED by tools/build-atlases.py -- naye art ko purane ASSET_MANIFEST.images naamon par laga deta hai (manifest.js ke BAAD load karo).',
              '// Hatana ho to index.html se is script ki line hata do -- purana voxel art wapas.',
              '(function () { var m = window.ASSET_MANIFEST.images, o = ' + json.dumps(ov) + ';',
              '  for (var k in o) m[k] = o[k]; })();', '']
        f.write(chr(10).join(js))
    print('swap export:', len(ov), 'images -> assets/swap/ + src/core/manifest-overrides.js')


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]; debug = '--debug' in sys.argv
    todo = args or list(SHEETS); man = {}
    for n in todo:
        if not os.path.exists(os.path.join(RAW, n + '.png')): print('SKIP (raw file nahi mili):', n); continue
        fr, size, ok = process(n, SHEETS[n], debug); man[n] = {'json': f'assets/atlases/{n}.json', 'image': f'assets/atlases/{n}.png', 'size': list(size), 'frames': fr}
    if not args:                                                           # poori run par hi manifest likho
        mp = os.path.join(ROOT, 'src', 'core', 'atlas-manifest.js')
        if os.path.exists(mp):                                             # register-strips.py ke 'strips' / 'strips_*' entries bachao (full run unhe mitata nahi)
            try:
                old_m = json.loads(open(mp, encoding='utf-8').read().split('=', 1)[1].rsplit(';', 1)[0])
                for k, v in old_m.items():
                    if k == 'strips' or k.startswith('strips_'): man[k] = v
            except Exception as e: print('WARN: purana manifest padh nahi paaye:', e)
        with open(os.path.join(ROOT, 'src', 'core', 'atlas-manifest.js'), 'w', encoding='utf-8') as f:
            f.write('// AUTO-GENERATED by tools/build-atlases.py -- haath se edit mat karo.\nwindow.ATLAS_MANIFEST = ' + json.dumps(man, indent=1) + ';\n')
        print('atlas-manifest.js written,', len(man), 'atlases'); export_swap()
# end of build-atlases.py -- sheet badla/naya aaya? assets/raw mein rakho, SHEETS mein entry, dobara chalao; phir tools/build_pwa.py.
