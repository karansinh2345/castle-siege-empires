"""
world.py  --  isometric tiles + structures (walls, towers, houses, banner, trees)

KYA KARTA HAI: 64x32 isometric ground tiles (grass, flowers, dirt road, cobblestone) aur
tall sprites (castle wall, tower, timber house, red-cross banner, trees) pixel-by-pixel banata hai.
KAISE KAAM KARTA HAI: draw_face() ek parallelogram (iso box ka face) ke andar har pixel ke liye
texture function (brick / timber / roof tiles) chalata hai. Sab kuch deterministic hash noise se
banta hai, to dobara chalane par same assets milte hain.
Projection: ground (gx,gy) tile units -> screen x=(gx-gy)*32, y=(gx+gy)*16 - z   (2:1 isometric).
"""
import math
import numpy as np
from PIL import Image, ImageDraw

TILE_W, TILE_H = 64, 32


def hsh(*a):
    """Deterministic 0..1 hash from ints."""
    n = 2166136261
    for v in a:
        n = ((n ^ (int(v) & 0xffffffff)) * 16777619) & 0xffffffff
        n ^= n >> 13
        n = (n * 0x5bd1e995) & 0xffffffff
        n ^= n >> 15
    return n / 0xffffffff


def shade(c, f):
    return tuple(max(0, min(255, int(v * f))) for v in c[:3])


def mix(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


# ======================= GROUND TILES =======================
def diamond_mask():
    m = np.zeros((TILE_H, TILE_W), bool)
    for y in range(TILE_H):
        for x in range(TILE_W):
            m[y, x] = abs((x + .5 - 32) / 32) + abs((y + .5 - 16) / 16) <= 1.0
    return m


MASK = diamond_mask()


def ground_xy(px, py):
    """pixel inside tile -> ground coords (0..1, 0..1)."""
    p = (px + .5 - 32) / 32; q = (py + .5 - 16) / 16
    return (p + q) / 2 + .5, (q - p) / 2 + .5


def make_tile(fn):
    A = np.zeros((TILE_H, TILE_W, 4), np.uint8)
    for y in range(TILE_H):
        for x in range(TILE_W):
            if MASK[y, x]:
                A[y, x] = (*fn(x, y), 255)
    return Image.fromarray(A)


GRASS = [(86, 150, 58), (98, 164, 64), (74, 134, 52)]
GRASS_DARK = (58, 108, 44); GRASS_LIGHT = (128, 190, 84)


def grass_tile(seed, flowers=0):
    base = {}
    def fn(x, y):
        patch = hsh(seed, x // 6, y // 3)
        c = GRASS[0] if patch < .45 else (GRASS[1] if patch < .75 else GRASS[2])
        n = hsh(seed + 1, x, y)
        if n > .93: c = GRASS_DARK
        elif n < .04: c = GRASS_LIGHT
        return c
    img = make_tile(fn)
    A = np.array(img)
    # blade tufts (3px: dark base, light tip)
    for i in range(7):
        x = int(hsh(seed, i, 11) * 56) + 4; y = int(hsh(seed, i, 12) * 22) + 5
        if MASK[y, x] and MASK[y - 2, x]:
            A[y, x] = (*GRASS_DARK, 255); A[y - 1, x] = (*GRASS[1], 255); A[y - 2, x] = (*GRASS_LIGHT, 255)
    # wildflowers: plus-shaped petals around yellow centre
    pet = [(240, 240, 235), (240, 120, 160), (150, 170, 240), (250, 200, 80)]
    for i in range(flowers):
        x = int(hsh(seed, i, 21) * 48) + 8; y = int(hsh(seed, i, 22) * 18) + 7
        pc = pet[int(hsh(seed, i, 23) * len(pet))]
        if all(MASK[y + dy, x + dx] for dx, dy in ((0, 0), (1, 0), (-1, 0), (0, 1), (0, -1))):
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                A[y + dy, x + dx] = (*pc, 255)
            A[y, x] = (250, 214, 70, 255)
            A[y + 2, x] = (*GRASS_DARK, 255) if MASK[y + 2, x] else A[y + 2, x]   # stem
    return Image.fromarray(A)


def dirt_tile(seed):
    D = [(150, 108, 68), (138, 98, 62), (162, 120, 78)]
    def fn(x, y):
        patch = hsh(seed, x // 5, y // 3)
        c = D[0] if patch < .4 else (D[1] if patch < .7 else D[2])
        n = hsh(seed + 3, x, y)
        if n > .94: c = (112, 78, 50)
        elif n < .05: c = (176, 138, 96)
        return c
    img = make_tile(fn); A = np.array(img)
    for i in range(6):                                           # pebbles
        x = int(hsh(seed, i, 31) * 54) + 4; y = int(hsh(seed, i, 32) * 20) + 6
        if MASK[y, x] and MASK[y + 1, x + 1] and MASK[y, x + 1]:
            A[y, x] = A[y, x + 1] = (178, 168, 150, 255); A[y + 1, x] = A[y + 1, x + 1] = (96, 84, 70, 255)
    return Image.fromarray(A)


def cobble_tile(seed):
    def fn(x, y):
        gx, gy = ground_xy(x, y)
        u = gx * 4; v = gy * 4
        row = int(v); u += 0.5 * (row % 2)
        col = int(u); fu = u - col; fv = v - row
        cid = (col % 4, row % 4)
        if fu < .12 or fv < .12:
            return (84, 78, 76)                                  # mortar
        base = (146, 138, 128)
        h = hsh(seed, cid[0], cid[1])
        c = shade(base, .86 + .3 * h)
        if fu < .25 or fv < .25: c = shade(c, 1.12)             # top-left highlight
        if fu > .85 or fv > .85: c = shade(c, .86)
        n = hsh(seed + 5, x, y)
        if n > .9: c = shade(c, .9)
        return c
    return make_tile(fn)


# ======================= ISO BOX HELPERS =======================
class Canvas:
    """RGBA numpy canvas with a ground origin (cx,cy) = screen point of the footprint centre."""
    def __init__(self, w, h, cx, cy, cgx, cgy):
        self.A = np.zeros((h, w, 4), np.uint8)
        self.cx, self.cy, self.cgx, self.cgy = cx, cy, cgx, cgy

    def P(self, gx, gy, z=0):
        return (self.cx + (gx - gy) * 32, self.cy + ((gx - self.cgx) + (gy - self.cgy)) * 16 - z)

    def face(self, O, U, V, tex, clip=None):
        ox, oy = O; ux, uy = U; vx, vy = V
        det = ux * vy - uy * vx
        if abs(det) < 1e-6: return
        xs = [ox, ox + ux, ox + vx, ox + ux + vx]; ys = [oy, oy + uy, oy + vy, oy + uy + vy]
        H, W = self.A.shape[:2]
        for y in range(max(0, int(math.floor(min(ys)))), min(H, int(math.ceil(max(ys))) + 1)):
            for x in range(max(0, int(math.floor(min(xs)))), min(W, int(math.ceil(max(xs))) + 1)):
                px = x + .5 - ox; py = y + .5 - oy
                a = (px * vy - py * vx) / det; b = (ux * py - uy * px) / det
                if 0 <= a < 1 and 0 <= b < 1 and (clip is None or clip(a, b)):
                    c = tex(a, b, x, y)
                    if c is not None: self.A[y, x] = (*c[:3], 255)

    def box(self, x0, x1, y0, y1, z0, z1, texL, texR, texT):
        """texL = face at y=y1 (lower-left), texR = face at x=x1 (lower-right), texT = top."""
        h = z1 - z0
        lx = x1 - x0; ly = y1 - y0
        self.face(self.P(x0, y1, z0), (lx * 32, lx * 16), (0, -h), lambda a, b, X, Y: texL(a * lx, b * h, X, Y))
        self.face(self.P(x1, y1, z0), (ly * 32, -ly * 16), (0, -h), lambda a, b, X, Y: texR(a * ly, b * h, X, Y))
        self.face(self.P(x0, y0, z1), (lx * 32, lx * 16), (-ly * 32, ly * 16), lambda a, b, X, Y: texT(a * lx, b * ly, X, Y))

    def line(self, p0, p1, col, w=1):
        im = Image.fromarray(self.A); ImageDraw.Draw(im).line([p0, p1], fill=(*col, 255), width=w)
        self.A = np.array(im)

    def shadow_footprint(self, x0, x1, y0, y1, alpha=60):
        im = Image.fromarray(self.A); lay = Image.new('RGBA', im.size, (0, 0, 0, 0))
        pts = [self.P(x0 - .05, y0 - .05), self.P(x1 + .15, y0 - .05), self.P(x1 + .15, y1 + .15), self.P(x0 - .05, y1 + .15)]
        ImageDraw.Draw(lay).polygon(pts, fill=(0, 0, 0, alpha))
        lay.alpha_composite(im); self.A = np.array(lay)

    def outline(self, col=(30, 18, 26)):
        a = self.A[..., 3] > 0
        pad = np.pad(a, 1)
        nb = pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]
        self.A[nb & ~a] = (*col, 255)

    def crop(self):
        ys, xs = np.where(self.A[..., 3] > 0)
        x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        return Image.fromarray(self.A[y0:y1, x0:x1]), (self.cx - x0, self.cy - y0)


# ======================= TEXTURES =======================
STONE = (156, 150, 142); MORTAR = (98, 94, 92)


def tex_brick(f, seed=1, brick_w=.25, row_h=6, base=STONE):
    def t(a, b, X, Y):
        row = int(b / row_h)
        u = a / brick_w + .5 * (row % 2)
        col = int(u); fu = u - col; fv = (b / row_h) - row
        if fu < .08 or fv < .09: return shade(MORTAR, f)
        h = hsh(seed, col, row)
        c = shade(base, f * (.88 + .24 * h))
        if fv > .82: c = shade(c, .9)
        return c
    return t


def tex_top_stone(f=1.12):
    def t(a, b, X, Y):
        n = hsh(7, X, Y)
        return shade(STONE, f * (.9 + .15 * n))
    return t


def banner_overlay(base_tex, a0, a1, b0, b1, h_total):
    """Draw a hanging red banner with gold cross over a face texture (a in tile units, b in px)."""
    def t(a, b, X, Y):
        if a0 <= a <= a1 and b0 <= b <= b1:
            u = (a - a0) / (a1 - a0); v = (b1 - b) / (b1 - b0)      # v: 0 top .. 1 bottom
            if v > .86 and abs(u - .5) < (v - .86) * 3.4: return base_tex(a, b, X, Y)  # swallow tail cut
            edge = u < .08 or u > .92 or v < .05
            if edge: return (236, 192, 66)
            if abs(u - .5) < .09 and .12 < v < .8: return (236, 192, 66)
            if abs(v - .34) < .05 and .25 < u < .75: return (236, 192, 66)
            return shade((184, 30, 40), .9 + .2 * (1 - u))
        return base_tex(a, b, X, Y)
    return t


# ======================= WALL / TOWER =======================
def new_canvas(w=160, h=200, gw=1, gh=1):
    """canvas whose centre is the centre of a gw x gh footprint (placed at ground gx=gw/2, gy=gh/2)."""
    return Canvas(w, h, w // 2, h - 56, gw / 2, gh / 2)


def wall_sprite(axis='x', height=46):
    C = new_canvas()
    C.shadow_footprint(0, 1, .3, .7) if axis == 'x' else C.shadow_footprint(.3, .7, 0, 1)
    L = tex_brick(1.0, 11); R = tex_brick(.74, 12)
    if axis == 'x':
        C.box(0, 1, .3, .7, 0, height, L, R, tex_top_stone())
        for i in range(3):                                         # merlons (crenellation)
            x0 = .05 + i * .32
            C.box(x0, x0 + .2, .3, .7, height, height + 8, tex_brick(1.0, 13, row_h=4), tex_brick(.74, 14, row_h=4), tex_top_stone())
    else:
        C.box(.3, .7, 0, 1, 0, height, L, R, tex_top_stone())
        for i in range(3):
            y0 = .05 + i * .32
            C.box(.3, .7, y0, y0 + .2, height, height + 8, tex_brick(1.0, 13, row_h=4), tex_brick(.74, 14, row_h=4), tex_top_stone())
    C.outline()
    return C.crop()


def tower_sprite(banner=True):
    C = new_canvas(176, 240)
    H = 66
    C.shadow_footprint(.08, .92, .08, .92)
    def slit(base):
        def t(a, b, X, Y):
            if .38 < a < .46 and 36 < b < 54: return (32, 26, 34)  # arrow slit
            return base(a, b, X, Y)
        return t
    Lb = slit(tex_brick(1.0, 21)); Rb = slit(tex_brick(.74, 22))
    if banner:
        Lb = banner_overlay(tex_brick(1.0, 21), .52, .78, 14, 54, H)
    C.box(.08, .92, .08, .92, 0, H, Lb, Rb, tex_top_stone())
    cells = [(i, j) for i in range(4) for j in range(4) if (i in (0, 3) or j in (0, 3)) and (i + j) % 2 == 0]
    cells.sort(key=lambda c: c[0] + c[1])
    for i, j in cells:
        x0 = .08 + i * .21; y0 = .08 + j * .21
        C.box(x0, x0 + .17, y0, y0 + .17, H, H + 9, tex_brick(1.0, 23, row_h=4), tex_brick(.74, 24, row_h=4), tex_top_stone())
    C.outline()
    return C.crop()


# ======================= HOUSE =======================
PLASTER = (232, 220, 192); TIMBER = (88, 58, 38)


def tex_house_face(door=False, windows=(), length=1.7, plaster=PLASTER, timber=TIMBER):
    # UPDATE (open world): plaster/timber ab arguments hain taaki civ-style houses (Roman stone villa, Japanese dark-beam, Arab sandstone...) ban sakein; default = purana look.
    TIMBER_ = timber; PLASTER_ = plaster
    def t(a, b, X, Y):
        if b < 7:                                                   # stone plinth
            return tex_brick(.95, 31, brick_w=.18, row_h=3.5)(a, b, X, Y)
        # door
        if door and 1.08 < a < 1.4 and 7 <= b < 34:
            if b > 28 and abs(a - 1.24) > .16 - (b - 28) * .03: pass
            else:
                if abs(a - 1.24) < .015: return shade((60, 38, 26), 1)
                if 1.31 < a < 1.34 and 18 < b < 20: return (236, 192, 66)   # handle
                return shade((104, 68, 44), .85 + .25 * hsh(5, int(a * 30), 0))
        # windows
        for w0 in windows:
            if w0 < a < w0 + .26 and 20 <= b < 38:
                u = (a - w0) / .26; v = (b - 20) / 18
                if u < .12 or u > .88 or v < .08 or v > .92: return (70, 46, 30)   # shutter frame
                if abs(u - .5) < .05 or abs(v - .5) < .06: return (70, 46, 30)      # muntins
                return (132, 176, 210) if v > .5 else (110, 150, 190)
        # timber frame: posts every .425, rails
        pa = (a % .425)
        if pa < .045 or pa > .425 - .045 or b < 11 or 28.5 < b < 31 or b > 47:
            return shade(TIMBER_, .92 + .16 * hsh(3, int(a * 40), int(b / 3)))
        # diagonal braces
        pb = (b - 11) / 17.5; pu = pa / .425
        if 0 <= pb <= 1 and abs(pu - pb) < .07 and int(a / .425) % 2 == 0: return TIMBER_
        n = hsh(9, X, Y)
        return shade(PLASTER_, .95 + .08 * n)
    return t


def roof_tex(base, f=1.0, row=5):
    def t(a, b, X, Y):
        r = int(b / row); fr = (b / row) - r
        u = a * 9 + .5 * (r % 2); col = int(u); fu = u - col
        c = shade(base, f * (.85 + .3 * hsh(41, col, r)))
        if fr < .16 or fu < .06: c = shade(c, .72)               # tile gaps
        elif fr > .82: c = shade(c, 1.12)
        return c
    return t


def house_sprite(roof=(176, 64, 44), chimney=True, plaster=PLASTER, timber=TIMBER):   # plaster/timber = civ-style walls (open world)
    C = Canvas(220, 260, 110, 196, 1.0, 1.0)
    x0, x1, y0, y1, h = .15, 1.85, .2, 1.8, 50
    C.shadow_footprint(x0, x1, y0, y1, 70)
    wl = tex_house_face(door=True, windows=(.35,), plaster=plaster, timber=timber); wr = tex_house_face(windows=(.4, 1.0), plaster=plaster, timber=timber)
    C.box(x0, x1, y0, y1, 0, h, lambda a, b, X, Y: wl(a, b, X, Y), lambda a, b, X, Y: wr(a, b, X, Y), tex_top_stone())
    # chimney behind the ridge
    if chimney:
        C.box(1.2, 1.5, .35, .65, 55, 90, tex_brick(1.0, 51, brick_w=.12, row_h=3.5), tex_brick(.74, 52, brick_w=.12, row_h=3.5), tex_top_stone(.7))
    # roof: eave y=.05/1.95 at z=46, ridge y=1.0 at z=76
    ey, ry, ez, rz = 1.95, 1.0, 46, 76
    # gable end (plane x = x1), drawn first
    O = C.P(x1, ey, ez); U = (1.9 * 32, -1.9 * 16); V = (0, -(rz - ez))
    gt = lambda a, b, X, Y: (timber if (a < .03 or a > .97 or b < .06 or abs(a - .5) < .02) else shade(plaster, .72 + .06 * hsh(2, X, Y)))
    C.face(O, U, V, lambda a, b, X, Y: gt(a, b, X, Y), clip=lambda a, b: b <= 1 - abs(2 * a - 1) + .001)
    # visible roof slope (+y side)
    slope_len = math.hypot((ey - ry) * 32 * 0.0 + 0, 1)  # (kept for readability)
    O = C.P(x0, ey, ez); Ux = (x1 - x0) * 32, (x1 - x0) * 16
    R0 = C.P(x0, ry, rz); Vv = (R0[0] - O[0], R0[1] - O[1])
    plen = math.hypot(*Vv)
    C.face(O, Ux, Vv, lambda a, b, X, Y: roof_tex(roof, 1.0)(a * 1.7, b * plen, X, Y))
    # ridge cap + edge trims
    C.line(C.P(x0, ry, rz), C.P(x1, ry, rz), shade(roof, .55), 2)
    C.line(C.P(x1, ey, ez), C.P(x1, ry, rz), timber, 2)
    C.line(C.P(x1, ey, ez), C.P(x0, ey, ez), shade(roof, .5), 2)
    C.outline()
    return C.crop()


# ======================= PROPS =======================
def banner_prop():
    """Standing war banner: wooden pole, crossbar, red banner with gold cross."""
    W, H = 48, 96
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    cx, cy = 24, 86                                                 # ground contact point
    d.ellipse([cx - 11, cy - 4, cx + 11, cy + 4], fill=(0, 0, 0, 70))
    wood = (112, 76, 48); woodd = (78, 52, 34)
    d.rectangle([cx - 1, cy - 78, cx + 1, cy], fill=wood); d.line([(cx + 1, cy - 78), (cx + 1, cy)], fill=woodd)
    d.rectangle([cx - 14, cy - 74, cx + 14, cy - 72], fill=woodd)  # crossbar
    d.rectangle([cx - 16, cy - 75, cx - 14, cy - 71], fill=(236, 192, 66)); d.rectangle([cx + 14, cy - 75, cx + 16, cy - 71], fill=(236, 192, 66))
    d.polygon([(cx - 2, cy - 82), (cx, cy - 86), (cx + 2, cy - 82), (cx, cy - 78)], fill=(236, 192, 66))   # finial
    # banner body with swallow tail
    top, bot = cy - 71, cy - 28
    for y in range(top, bot):
        v = (y - top) / (bot - top)
        for x in range(cx - 11, cx + 12):
            u = (x - (cx - 11)) / 22
            if v > .84 and abs(u - .5) < (v - .84) * 3.0: continue
            col = shade((190, 32, 42), .86 + .24 * (1 - u))
            if u < .07 or u > .93 or v < .04: col = (236, 192, 66)
            if abs(u - .5) < .09 and .1 < v < .78: col = (240, 200, 76)
            if abs(v - .3) < .05 and .22 < u < .78: col = (240, 200, 76)
            im.putpixel((x, y), (*col, 255))
    A = np.array(im); a = A[..., 3] > 200
    pad = np.pad(a, 1); nb = pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]
    A[nb & ~a & (A[..., 3] == 0)] = (30, 18, 26, 255)
    return Image.fromarray(A), (cx, cy)


def tree_sprite(seed=1, scale=1.0, bush=False):
    W, H = 96, 128
    A = np.zeros((H, W, 4), np.uint8)
    cx, cy = 48, 116
    sh = Image.new('RGBA', (W, H), (0, 0, 0, 0)); ImageDraw.Draw(sh).ellipse([cx - 22, cy - 7, cx + 22, cy + 7], fill=(0, 0, 0, 70))
    sh = np.array(sh)
    # trunk
    if not bush:
        for y in range(cy - 34, cy + 1):
            for x in range(cx - 4, cx + 5):
                f = 1.0 if x < cx else .75
                A[y, x] = (*shade((112, 78, 50), f * (.9 + .2 * hsh(seed, x, y))), 255)
    # canopy = union of discs, lit from top-left
    blobs = [(0, -58, 24), (-16, -46, 17), (16, -46, 17), (-8, -74, 16), (10, -70, 15)] if not bush else [(0, -14, 15), (-12, -9, 11), (12, -9, 11)]
    greens = [(46, 104, 44), (62, 128, 52), (84, 156, 62), (116, 186, 82)]
    for y in range(H):
        for x in range(W):
            best = None
            for bx, by, r in blobs:
                dx, dy = x - (cx + bx), y - (cy + by)
                dd = math.hypot(dx, dy)
                if dd <= r + (hsh(seed, x // 2, y // 2) - .5) * 2.4:
                    light = (-dx * .6 - dy * .8) / r                  # +1 lit top-left, -1 shaded
                    if best is None or light > best: best = light
            if best is not None:
                t = (best + 1) / 2 + (hsh(seed + 7, x, y) - .5) * .35
                A[y, x] = (*greens[min(3, max(0, int(t * 4)))], 255)
    a = A[..., 3] > 0
    pad = np.pad(a, 1); nb = pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]
    A[nb & ~a] = (26, 46, 30, 255)
    out = Image.fromarray(sh); out.alpha_composite(Image.fromarray(A))
    arr = np.array(out); ys, xs = np.where(arr[..., 3] > 0)
    x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    return Image.fromarray(arr[y0:y1, x0:x1]), (cx - x0, cy - y0)



# ======================= CIVILIZATION BANNERS =======================
def _emblem(d, kind, cx, cy, emb, bg):
    """Small emblem (about 16x16 px) drawn at banner centre. kind picks the motif."""
    if kind == 'lotus':                                   # Indian: lotus (5 petals fan)
        by = cy + 9
        for ang in (-58, -29, 0, 29, 58):
            a = math.radians(ang); tx, ty = cx + 14 * math.sin(a), by - 14 * math.cos(a)
            nx, ny = math.cos(a) * 2.6, math.sin(a) * 2.6
            d.polygon([(cx, by), (cx - nx + (tx - cx) * .45, by - ny + (ty - by) * .45), (tx, ty),
                       (cx + nx + (tx - cx) * .45, by + ny + (ty - by) * .45)], fill=emb)
        d.ellipse([cx - 3, by - 2, cx + 3, by + 3], fill=emb)
    elif kind == 'crescent':                              # Arab: crescent + star
        d.ellipse([cx - 8, cy - 8, cx + 7, cy + 7], fill=emb); d.ellipse([cx - 4, cy - 9, cx + 9, cy + 6], fill=bg)
        d.line([(cx + 4, cy - 3), (cx + 4, cy + 3)], fill=emb, width=2); d.line([(cx + 1, cy), (cx + 7, cy)], fill=emb, width=2)
    elif kind == 'mon':                                   # Japanese: sun disc / clan crest
        d.ellipse([cx - 8, cy - 8, cx + 8, cy + 8], fill=emb); d.ellipse([cx - 4, cy - 4, cx + 4, cy + 4], fill=bg)
        d.ellipse([cx - 2, cy - 2, cx + 2, cy + 2], fill=emb)
    elif kind == 'eagle':                                 # Roman: eagle standard
        d.polygon([(cx - 2, cy - 2), (cx - 11, cy - 7), (cx - 10, cy), (cx - 6, cy + 3), (cx - 2, cy + 4)], fill=emb)
        d.polygon([(cx + 2, cy - 2), (cx + 11, cy - 7), (cx + 10, cy), (cx + 6, cy + 3), (cx + 2, cy + 4)], fill=emb)
        d.ellipse([cx - 3, cy - 3, cx + 3, cy + 7], fill=emb); d.ellipse([cx - 2, cy - 8, cx + 2, cy - 4], fill=emb)
        d.line([(cx, cy + 7), (cx, cy + 10)], fill=emb, width=2)
    elif kind == 'bow':                                   # English: longbow + arrow
        d.arc([cx - 13, cy - 10, cx - 1, cy + 10], -75, 75, fill=emb, width=2)
        d.line([(cx - 8, cy - 9), (cx - 8, cy + 9)], fill=emb, width=1)
        d.line([(cx - 8, cy), (cx + 10, cy)], fill=emb, width=2); d.polygon([(cx + 12, cy), (cx + 7, cy - 3), (cx + 7, cy + 3)], fill=emb)
    elif kind == 'sunburst':                              # Spanish: sunburst crest
        for k in range(8):
            a = math.radians(k * 45); d.line([(cx + 5 * math.cos(a), cy + 5 * math.sin(a)), (cx + 9 * math.cos(a), cy + 9 * math.sin(a))], fill=emb, width=2)
        d.ellipse([cx - 4, cy - 4, cx + 4, cy + 4], fill=emb)
    elif kind == 'ankh':                                  # Egyptian: ankh
        d.ellipse([cx - 4, cy - 10, cx + 4, cy - 1], outline=emb, width=2)
        d.line([(cx, cy - 1), (cx, cy + 10)], fill=emb, width=2); d.line([(cx - 5, cy + 2), (cx + 5, cy + 2)], fill=emb, width=2)
    elif kind == 'raven':                                 # NEW Vikings: raven (body + 2 wings + beak)
        d.polygon([(cx - 1, cy - 2), (cx - 12, cy - 9), (cx - 9, cy - 1), (cx - 4, cy + 3)], fill=emb)
        d.polygon([(cx + 1, cy - 2), (cx + 12, cy - 9), (cx + 9, cy - 1), (cx + 4, cy + 3)], fill=emb)
        d.ellipse([cx - 3, cy - 3, cx + 3, cy + 8], fill=emb); d.ellipse([cx - 2, cy - 8, cx + 2, cy - 3], fill=emb)
        d.polygon([(cx, cy - 7), (cx, cy - 4), (cx + 6, cy - 5)], fill=emb); d.line([(cx, cy + 8), (cx, cy + 11)], fill=emb, width=2)
    elif kind == 'coin':                                  # NEW Xin: bronze coin (ring + square hole) = Xin-dynasty money
        d.ellipse([cx - 9, cy - 9, cx + 9, cy + 9], outline=emb, width=2); d.rectangle([cx - 3, cy - 3, cx + 3, cy + 3], fill=bg, outline=emb, width=2)
        d.line([(cx, cy - 9), (cx, cy - 5)], fill=emb, width=1); d.line([(cx, cy + 5), (cx, cy + 9)], fill=emb, width=1)
    elif kind == 'wingedsun':                             # Persian: winged sun
        for sg in (-1, 1):
            d.polygon([(cx + sg * 4, cy), (cx + sg * 9, cy - 5), (cx + sg * 9, cy - 1), (cx + sg * 7, cy + 1), (cx + sg * 4, cy + 3)], fill=emb)
            d.line([(cx + sg * 5, cy + 4), (cx + sg * 8, cy + 3)], fill=emb, width=1)
        d.ellipse([cx - 4, cy - 4, cx + 4, cy + 4], fill=emb); d.ellipse([cx - 2, cy - 2, cx + 2, cy + 2], fill=bg)
        d.polygon([(cx - 3, cy + 5), (cx + 3, cy + 5), (cx + 2, cy + 10), (cx - 2, cy + 10)], fill=emb)


def civ_banner(bg, border, emb, kind):
    """Same standing banner as banner_prop(), but with civilization colours + motif."""
    W, H = 48, 96
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    cx, cy = 24, 86
    d.ellipse([cx - 11, cy - 4, cx + 11, cy + 4], fill=(0, 0, 0, 70))
    wood = (112, 76, 48); woodd = (78, 52, 34)
    d.rectangle([cx - 1, cy - 78, cx + 1, cy], fill=wood); d.line([(cx + 1, cy - 78), (cx + 1, cy)], fill=woodd)
    d.rectangle([cx - 14, cy - 74, cx + 14, cy - 72], fill=woodd)
    d.rectangle([cx - 16, cy - 75, cx - 14, cy - 71], fill=border); d.rectangle([cx + 14, cy - 75, cx + 16, cy - 71], fill=border)
    d.polygon([(cx - 2, cy - 82), (cx, cy - 86), (cx + 2, cy - 82), (cx, cy - 78)], fill=border)
    top, bot = cy - 71, cy - 28
    for y in range(top, bot):
        v = (y - top) / (bot - top)
        for x in range(cx - 11, cx + 12):
            u = (x - (cx - 11)) / 22
            if v > .84 and abs(u - .5) < (v - .84) * 3.0: continue
            col = shade(bg, .86 + .24 * (1 - u))                    # cloth shading
            if u < .07 or u > .93 or v < .04: col = border            # border colour
            im.putpixel((x, y), (*col, 255))
    _emblem(d, kind, cx, top + 20, emb, bg)                           # motif position: change +20 to move up/down
    A = np.array(im); a = A[..., 3] > 200
    pad = np.pad(a, 1); nb = pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]
    A[nb & ~a & (A[..., 3] == 0)] = (30, 18, 26, 255)
    return Image.fromarray(A), (cx, cy)


def hexc(h):
    h = h.lstrip('#'); return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))

# end of world.py -- colours/sizes (STONE, PLASTER, roof=(r,g,b), wall height) badal ke look change karo.


# ======================= CIV TOWER + KEEP (civ-coloured) =======================
def civ_banner_overlay(base_tex, a0, a1, b0, b1, bg, tr):
    """Hanging banner in civ colours (bg=cloth, tr=trim) over a face texture; a in tile units, b in px."""
    def t(a, b, X, Y):
        if a0 <= a <= a1 and b0 <= b <= b1:
            u = (a - a0) / (a1 - a0); v = (b1 - b) / (b1 - b0)
            if v > .86 and abs(u - .5) < (v - .86) * 3.4: return base_tex(a, b, X, Y)
            if u < .08 or u > .92 or v < .05: return tr
            if abs(u - .5) < .12 and .3 < v < .6: return tr          # simple emblem diamond-ish bar
            return shade(bg, .9 + .2 * (1 - u))
        return base_tex(a, b, X, Y)
    return t


def civ_tower_sprite(bg, tr):
    """Gate tower with a civ-coloured banner (same geometry as tower_sprite)."""
    C = new_canvas(176, 240); H = 66
    C.shadow_footprint(.08, .92, .08, .92)
    Lb = civ_banner_overlay(tex_brick(1.0, 21), .52, .78, 14, 54, bg, tr); Rb = tex_brick(.74, 22)
    C.box(.08, .92, .08, .92, 0, H, Lb, Rb, tex_top_stone())
    cells = [(i, j) for i in range(4) for j in range(4) if (i in (0, 3) or j in (0, 3)) and (i + j) % 2 == 0]
    cells.sort(key=lambda c: c[0] + c[1])
    for i, j in cells:
        x0 = .08 + i * .21; y0 = .08 + j * .21
        C.box(x0, x0 + .17, y0, y0 + .17, H, H + 9, tex_brick(1.0, 23, row_h=4), tex_brick(.74, 24, row_h=4), tex_top_stone())
    C.outline()
    return C.crop()


def keep_sprite(bg, tr):
    """2x2-tile two-tier keep: stone base with gate + civ banners, narrower upper tier, merlons, roof flag."""
    C = Canvas(288, 330, 144, 330 - 70, 1, 1)
    C.shadow_footprint(.05, 1.95, .05, 1.95)
    def door(base):
        def t(a, b, X, Y):
            if .75 < a < 1.25 and b < 30 and (b < 22 or abs(a - 1.0) < .25 - (b - 22) * .03): return (40, 28, 30) if abs(a - 1.0) > .02 else (70, 50, 40)
            return base(a, b, X, Y)
        return t
    Lb = civ_banner_overlay(door(tex_brick(1.0, 31)), .25, .5, 24, 58, bg, tr)
    Lb = civ_banner_overlay(Lb, 1.5, 1.75, 24, 58, bg, tr)
    C.box(.05, 1.95, .05, 1.95, 0, 56, Lb, tex_brick(.74, 32), tex_top_stone())
    C.box(.45, 1.55, .45, 1.55, 56, 92, tex_brick(1.0, 33), tex_brick(.74, 34), tex_top_stone())
    for i in range(5):                                                   # merlons around the upper tier
        for j in range(5):
            if (i in (0, 4) or j in (0, 4)) and (i + j) % 2 == 0:
                x0 = .45 + i * .22; y0 = .45 + j * .22
                C.box(x0, x0 + .17, y0, y0 + .17, 92, 101, tex_brick(1.0, 35, row_h=4), tex_brick(.74, 36, row_h=4), tex_top_stone())
    C.line(C.P(1, 1, 101), C.P(1, 1, 136), (96, 70, 48), 2)             # flag pole
    for k in range(0, 18):                                               # waving flag
        yy = C.P(1, 1, 134)[1] + (k // 2) + (1 if (k // 5) % 2 else 0)
        C.line((C.P(1, 1, 134)[0] + 1 + k, yy), (C.P(1, 1, 134)[0] + 1 + k, yy + 10), tr if k < 2 else bg, 1)
    C.outline()
    return C.crop()
# end of world.py additions
