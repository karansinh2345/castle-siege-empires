"""
world_open.py  --  Open World ke naye ground tiles, props aur civ-style houses

KYA KARTA HAI: (1) farm_tile / forest_tile: map ke border ki kheti aur jungle ka zameen (64x32 iso tiles)
(2) stall_prop / well_prop / haystack_prop: bazaar stall (3 variants), gaon ka kuaan, bhoosa dher
(3) civ_house_sprite(civ, variant): har civ ka alag ghar (roof / plaster / beam colours CIV_HOUSE se) -- 8 civs x 2 variants.
KAISE KAAM KARTA HAI: world.py ke helpers (make_tile, ground_xy, hsh, house_sprite) reuse karta hai; tiles pixel-by-pixel
hash-noise se, props PIL se 2D draw hote hain (anchor = ground-contact point, jise manifest mein ox/oy bana ke Phaser origin deta hai).
Sab kuch deterministic hai -> dobara chalane par same PNG. Build: `python tools/build_assets.py` (isi se call hota hai).
"""
import numpy as np
from PIL import Image, ImageDraw
from world import hsh, shade, make_tile, ground_xy, house_sprite


# ======================= ground tiles =======================
def farm_tile(seed, crop=0):
    """Kheti ka tile: furrow rows gx-axis ke saath. crop 0 = gehun (golden), 1 = sabzi (green), 2 = khali jotti hui mitti."""
    SOIL = [(118, 80, 50), (98, 66, 42)]
    CROPS = {0: [(212, 176, 70), (236, 208, 98), (186, 148, 54)], 1: [(70, 148, 58), (96, 174, 70), (52, 120, 48)], 2: [(132, 92, 58), (112, 76, 48), (140, 100, 64)]}
    def fn(x, y):
        gx, gy = ground_xy(x, y)
        v = gy * 6; row = int(v); fv = v - row
        c = SOIL[row % 2]
        n = hsh(seed, x, y)
        if .22 < fv < .78 and n > (.30 if crop != 2 else .6):                   # row ke beech paudhe (crop 2 par kam: sirf mitti)
            cc = CROPS[crop]; c = cc[0] if n < .55 else (cc[1] if n < .85 else cc[2])
            if fv < .4 and crop != 2: c = shade(c, 1.12)                          # upar se roshni
        elif n > .93: c = shade(c, .85)
        return c
    return make_tile(fn)


def forest_tile(seed):
    """Jungle ka zameen: gehra ghaas + patte/kai (trees upar sprites se aate hain)."""
    G = [(52, 96, 42), (44, 84, 38), (60, 106, 46)]
    def fn(x, y):
        patch = hsh(seed, x // 5, y // 3)
        c = G[0] if patch < .4 else (G[1] if patch < .75 else G[2])
        n = hsh(seed + 2, x, y)
        if n > .94: c = (104, 80, 40)                                            # sookhe patte
        elif n > .88: c = (34, 66, 32)                                           # kai / saaya
        elif n < .03: c = (98, 150, 66)
        return c
    return make_tile(fn)


# ======================= props =======================
def _finish_prop(im, cx, cy):
    A = np.array(im); a = A[..., 3] > 200
    pad = np.pad(a, 1); nb = pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]
    A[nb & ~a & (A[..., 3] == 0)] = (30, 18, 26, 255)                            # 1px outline (baaki props jaisa)
    return Image.fromarray(A), (cx, cy)


STALL_STYLES = [   # (chhat colour A, chhat colour B, saman) -- 3 variants: phal / kapda / roti
    ((196, 52, 48), (240, 232, 214), 'fruit'),
    ((52, 96, 168), (240, 232, 214), 'cloth'),
    ((60, 140, 80), (236, 206, 90), 'bread')]


def stall_prop(style=0):
    """Bazaar ka stall (footprint 2x1 tile): lakdi ki mez + saman + dhaaridaar chhat. Customer samne (south) khade hote hain."""
    ca, cb, goods = STALL_STYLES[style % len(STALL_STYLES)]
    W, H = 104, 92; im = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    cx, cy = 52, 82                                                              # ground contact (footprint centre)
    d.ellipse([cx - 40, cy - 9, cx + 40, cy + 9], fill=(0, 0, 0, 70))
    wood = (128, 88, 56); woodd = (86, 58, 38)
    for px in (cx - 36, cx + 33): d.rectangle([px, cy - 66, px + 3, cy - 4], fill=woodd)       # 2 samne ke khambe
    d.rectangle([cx - 38, cy - 30, cx + 38, cy - 8], fill=wood); d.rectangle([cx - 38, cy - 30, cx + 38, cy - 27], fill=(168, 118, 74))   # mez + top
    for i in range(7):                                                           # mez ke saamne ki planks
        d.line([(cx - 38 + i * 12, cy - 27), (cx - 38 + i * 12, cy - 8)], fill=woodd, width=1)
    for i in range(10):                                                          # saman (mez ke upar)
        gx0 = cx - 34 + i * 7; gy0 = cy - 36 + (i % 2) * 2
        if goods == 'fruit': d.ellipse([gx0, gy0, gx0 + 5, gy0 + 5], fill=[(214, 60, 48), (240, 160, 50), (120, 180, 60)][i % 3])
        elif goods == 'cloth': d.rectangle([gx0, gy0 - 3, gx0 + 5, gy0 + 3], fill=[(196, 60, 80), (232, 200, 80), (80, 130, 200), (240, 240, 240)][i % 4])
        else: d.ellipse([gx0, gy0, gx0 + 6, gy0 + 4], fill=(200, 150, 84) if i % 2 else (224, 180, 106))
    top = cy - 76                                                                # chhat: stripes + scalloped kinara
    d.polygon([(cx - 44, top + 10), (cx - 28, top - 2), (cx + 28, top - 2), (cx + 44, top + 10)], fill=shade(ca, .85))   # chhat ka upri slope
    for i in range(9):
        x0 = cx - 42 + i * 9.5; col = ca if i % 2 == 0 else cb
        d.polygon([(x0, top + 8), (x0 + 10, top + 8), (x0 + 12, top + 26), (x0 + 5, top + 31), (x0 - 2, top + 26)], fill=col)
    return _finish_prop(im, cx, cy)


def well_prop():
    """Gaon ka kuaan (footprint 1x1): patthar ki ring + chhoti lakdi ki chhat."""
    W, H = 56, 72; im = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    cx, cy = 28, 60
    d.ellipse([cx - 18, cy - 6, cx + 18, cy + 6], fill=(0, 0, 0, 70))
    d.rectangle([cx - 14, cy - 22, cx + 14, cy - 4], fill=(150, 144, 136)); d.ellipse([cx - 14, cy - 8, cx + 14, cy + 2], fill=(150, 144, 136))
    for i in range(4): d.line([(cx - 14 + i * 7, cy - 21), (cx - 14 + i * 7, cy - 4)], fill=(100, 96, 92), width=1)
    d.ellipse([cx - 14, cy - 28, cx + 14, cy - 17], fill=(176, 170, 160)); d.ellipse([cx - 10, cy - 26, cx + 10, cy - 19], fill=(46, 82, 120))   # paani
    for px in (cx - 13, cx + 11): d.rectangle([px, cy - 52, px + 2, cy - 22], fill=(96, 66, 42))
    d.rectangle([cx - 16, cy - 54, cx + 16, cy - 50], fill=(110, 76, 48)); d.polygon([(cx - 18, cy - 50), (cx, cy - 64), (cx + 18, cy - 50)], fill=(150, 70, 50))
    return _finish_prop(im, cx, cy)


def haystack_prop():
    """Bhoosa/anaaj ka dher (footprint 1x1) -- kheton ke kinare."""
    W, H = 60, 60; im = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    cx, cy = 30, 50
    d.ellipse([cx - 20, cy - 6, cx + 20, cy + 6], fill=(0, 0, 0, 70))
    d.ellipse([cx - 18, cy - 24, cx + 18, cy + 4], fill=(214, 176, 78)); d.polygon([(cx - 17, cy - 10), (cx, cy - 40), (cx + 17, cy - 10)], fill=(226, 190, 92))
    for i in range(14):                                                          # tinke
        x0 = cx - 15 + int(hsh(7, i, 1) * 30); y0 = cy - 30 + int(hsh(7, i, 2) * 30)
        d.line([(x0, y0), (x0 + 3, y0 + 5)], fill=(176, 138, 56) if i % 2 else (240, 212, 120), width=1)
    return _finish_prop(im, cx, cy)


# ======================= civ-style houses =======================
# civ: (roof A, roof B, plaster, beam) -- har civ ka alag look. variant 0 = roof A (+ chimney), variant 1 = roof B (bina chimney).
CIV_HOUSE = {
    'spanish':  ((186, 84, 52), (158, 66, 44), (240, 232, 214), (84, 56, 40)),     # terracotta + safed plaster
    'roman':    ((196, 98, 62), (170, 78, 52), (226, 214, 190), (150, 142, 130)),  # patthar ke "beam" = villa look
    'japanese': ((62, 70, 88), (86, 66, 62), (236, 228, 210), (46, 34, 30)),       # gehri chhat + kaali beams
    'arab':     ((46, 122, 108), (196, 152, 98), (222, 196, 150), (140, 100, 66)), # sandstone + teal
    'english':  ((96, 108, 128), (190, 160, 82), (238, 230, 208), (62, 44, 32)),   # slate / thatch + Tudor beams
    'indian':   ((196, 120, 52), (150, 52, 70), (236, 200, 150), (126, 70, 50)),   # kesariya / maroon
    'egyptian': ((178, 140, 80), (150, 112, 62), (226, 206, 160), (120, 90, 56)),
    'persian':  ((62, 100, 160), (120, 60, 130), (232, 218, 186), (110, 80, 54)),
    'vikings':  ((122, 90, 56), (96, 74, 52), (176, 152, 112), (66, 48, 34)),      # NEW: thatch + dark timber longhouse
    'xin':      ((160, 54, 44), (66, 70, 78), (232, 218, 190), (112, 42, 38)),      # NEW: red / grey tile + lacquered beams
}


def civ_house_sprite(civ, variant=0):
    ra, rb, pl, tb = CIV_HOUSE[civ]
    return house_sprite(roof=ra if variant == 0 else rb, chimney=(variant == 0 and civ not in ('arab', 'japanese', 'xin')), plaster=pl, timber=tb)
# end of world_open.py -- naya prop = function + build_assets.py mein save_sprite; naya civ look = CIV_HOUSE mein ek row.
