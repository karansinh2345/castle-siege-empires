"""
knight.py  --  Pelayo sprite generator (voxel model -> 8-direction pixel art)

KYA KARTA HAI: Pelayo (red cape, steel helmet, sword, red-gold-cross shield) ko
chhote 3D voxel blocks se banata hai, phir 8 directions (S,SE,E,NE,N,NW,W,SW) se
isometric camera (30 degree, 2:1) se render karke pixel-art frames banata hai.
KAISE KAAM KARTA HAI: build_knight(pose) -> {(x,y,z): color}; render_voxels() har
voxel ko 4x supersample z-buffer par rakhta hai, phir 4x4 block ka majority colour
leke crisp pixel banata hai, aur outline + shadow add karta hai.
Isse saari 8 directions ek hi model se aati hain, to character hamesha consistent rehta hai.
"""
import math
from collections import Counter
import numpy as np
from PIL import Image, ImageDraw

# ---------------- palette ----------------
OUTLINE = (30, 18, 26)
STEEL = (140, 148, 162); STEEL_M = (126, 134, 150); STEEL_L = (190, 198, 210); STEEL_D = (92, 100, 118)
RED = (184, 30, 40); RED_D = (122, 20, 32); RED_L = (222, 66, 60)
GOLD = (236, 192, 66)
LEATHER = (118, 76, 48); LEATHER_D = (78, 50, 36)
SKIN = (226, 176, 132)
BLACK = (28, 22, 30)

FRAME_W, FRAME_H = 64, 64      # frame size  (change -> bigger/smaller sprite canvas)
ANCHOR_X, ANCHOR_Y = 32, 54    # feet position inside the frame (Phaser origin uses this)
DIRS = [0, 45, 90, 135, 180, 225, 270, 315]   # yaw: S, SE, E, NE, N, NW, W, SW  (row order in sheet)
DIR_NAMES = ['S', 'SE', 'E', 'NE', 'N', 'NW', 'W', 'SW']


def box(V, x0, x1, y0, y1, z0, z1, col):
    """Fill integer box [x0,x1) x [y0,y1) x [z0,z1) with colour."""
    for x in range(x0, x1):
        for y in range(y0, y1):
            for z in range(z0, z1):
                V[(x, y, z)] = col


def build_knight(p, pal=None):
    """Model space: +y = front, +x = his LEFT (shield side), -x = his RIGHT (sword side), +z = up."""
    pal = pal or {}
    cR = pal.get('cloth', RED); cRD = pal.get('cloth_d', RED_D); cG = pal.get('trim', GOLD); cross = pal.get('cross', True)   # palette swap: civ colours
    V = {}
    up = p['up']
    # ---- legs (boots + greaves) ----
    for side, x0 in (('L', 1), ('R', -6)):
        ly = p['leg' + side + '_y']; lz = p['lift' + side]
        box(V, x0, x0 + 5, ly - 2, ly + 3, lz + 5, lz + 16, STEEL_D)      # greave / thigh
        box(V, x0, x0 + 5, ly - 2, ly + 4, lz, lz + 5, LEATHER_D)          # boot (toe forward)
        box(V, x0, x0 + 5, ly - 2, ly + 3, lz + 5, lz + 6, LEATHER)        # boot cuff
    # ---- hem, belt, buckle ----
    box(V, -7, 7, -4, 4, 12, 16, STEEL_D)                                  # chainmail skirt
    box(V, -8, 8, -4, 4, 16, 18, LEATHER)                                  # belt
    box(V, -1, 1, 4, 5, 16, 18, cG)                                      # buckle
    # ---- torso (chainmail look = checker on front/back layers) ----
    box(V, -8, 8, -4, 4, 18 + up, 31 + up, STEEL)
    for x in range(-8, 8):
        for z in range(18 + up, 31 + up):
            if (x + z) % 2 == 0:
                V[(x, 3, z)] = STEEL_M; V[(x, -4, z)] = STEEL_M
    box(V, -3, 3, 4, 5, 12, 30 + up, cR)                                  # red tabard strip
    box(V, -3, -2, 4, 5, 12, 30 + up, cRD); box(V, 2, 3, 4, 5, 12, 30 + up, cRD)
    # ---- pauldrons + arms ----
    box(V, -11, -7, -4, 4, 28 + up, 32 + up, STEEL_L)
    box(V, 7, 11, -4, 4, 28 + up, 32 + up, STEEL_L)
    ayR, ayL = p['armR_y'], p['armL_y']
    box(V, -11, -7, ayR - 2, ayR + 2, 19 + up, 28 + up, STEEL_D)          # right arm (sword)
    box(V, 7, 11, ayL - 2, ayL + 2, 19 + up, 28 + up, STEEL_D)            # left arm (shield)
    box(V, -11, -7, ayR - 2, ayR + 3, 16 + up, 19 + up, LEATHER)          # right hand
    box(V, 7, 11, ayL - 2, ayL + 2, 16 + up, 19 + up, LEATHER)            # left hand
    # ---- sword: grip, pommel, crossguard, blade leaning forward (staircase diagonal) ----
    sy = ayR + 3
    box(V, -10, -8, sy, sy + 1, 15, 16, cG)                              # pommel
    box(V, -10, -8, sy, sy + 1, 16 + up, 19 + up, LEATHER_D)               # grip
    box(V, -12, -6, sy - 1, sy + 2, 19 + up, 20 + up, cG)                # crossguard
    for z in range(20 + up, 41 + up):
        yy = sy + (z - 20 - up) // p.get('lean', 6)   # lean: chhota = zyada aage jhukti talwar
        w = (-10, -8) if z < 38 + up else (-10, -9)
        box(V, w[0], w[1], yy, yy + 1, z, z + 1, STEEL_L)
    # ---- shield: kite shape in front of left arm, red with gold cross ----
    sh = int(round(ayL * 0.5)); xc = 7
    for z in range(11, 31):
        hw = 6 if z >= 21 else max(1, int(round(6 * (z - 10) / 11)))
        for x in range(xc - hw, xc + hw):
            V[(x, 4 + sh, z)] = LEATHER_D                                    # inner face
            rim = (x in (xc - hw, xc + hw - 1)) or z in (30, 11)
            col = STEEL_L if rim else RED
            if not rim:
                if cross and xc - 1 <= x < xc + 1 and 14 <= z <= 28: col = cG       # cross vertical
                if cross and 24 <= z < 26 and xc - 4 <= x < xc + 4: col = cG        # cross horizontal
                if (not cross) and (x - xc) ** 2 + (z - 22) ** 2 <= 9: col = cG   # round boss (non-cross civs)
            V[(x, 5 + sh, z)] = col
    # ---- neck + helmet ----
    box(V, -2, 2, -2, 2, 31 + up, 33 + up, SKIN)
    box(V, -5, 5, -5, 5, 33 + up, 41 + up, STEEL)
    box(V, -4, 4, -4, 4, 41 + up, 43 + up, STEEL_L)
    box(V, -5, 5, -5, 5, 40 + up, 41 + up, cG)                           # gold band
    for x in range(-3, 3):                                                  # face opening
        for z in range(34 + up, 39 + up):
            V[(x, 4, z)] = SKIN
    V[(-2, 4, 37 + up)] = BLACK; V[(1, 4, 37 + up)] = BLACK                 # eyes
    box(V, -1, 1, 4, 6, 34 + up, 41 + up, STEEL_L)                          # nasal guard
    box(V, -1, 1, -4, 4, 43 + up, 45 + up, cR)                             # red crest
    # ---- cape (behind, flares at the hem, sways while walking) ----
    for z in range(8, 31):
        frac = (30 - z) / 22.0
        hw = 7 + int(2 * frac)
        s = int(round(p['cape'] * frac))
        for x in range(-hw, hw):
            col = cRD if (x % 4 == 0 or z < 10) else RED
            box(V, x, x + 1, -6 + s, -4 + s, z, z + 1, col)
    box(V, -7, 7, -5, -3, 29 + up, 31 + up, cR)                            # cape collar
    return V


def render_voxels(V, yaw_deg, S=4, el=30):
    th = math.radians(yaw_deg); c, s = math.cos(th), math.sin(th)
    ce, se = math.cos(math.radians(el)), math.sin(math.radians(el))
    W, H = FRAME_W * S, FRAME_H * S
    zb = np.full((H, W), -1e9, dtype=np.float32)
    col = np.zeros((H, W, 3), dtype=np.uint8)
    L = np.array([-0.55, 0.55, 0.75]); L /= np.linalg.norm(L)    # light from top-left-front
    faces = [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1)]
    for (x, y, z), cl in V.items():
        best = 0.0
        for n in faces:
            if (x + n[0], y + n[1], z + n[2]) in V:
                continue
            nx = n[0] * c + n[1] * s; ny = -n[0] * s + n[1] * c; nz = n[2]
            if ny * ce + nz * se <= 0.01:
                continue                                         # face points away from camera
            best = max(best, 0.5 + 0.65 * max(0.0, nx * L[0] + ny * L[1] + nz * L[2]))
        if best == 0:
            continue
        px = (x + .5) * c + (y + .5) * s
        py = -(x + .5) * s + (y + .5) * c
        sx = int(round((ANCHOR_X + px) * S)); sy = int(round((ANCHOR_Y + py * se - (z + .5) * ce) * S))
        depth = py * ce + (z + .5) * se
        rgb = tuple(max(0, min(255, int(v * best))) for v in cl)
        y0, y1, x0, x1 = max(0, sy - 3), min(H, sy + 3), max(0, sx - 3), min(W, sx + 3)
        if y0 >= y1 or x0 >= x1:
            continue
        reg = zb[y0:y1, x0:x1]
        m = depth > reg
        reg[m] = depth
        col[y0:y1, x0:x1][m] = rgb
    # ---- downsample: majority colour per SxS block ----
    out = np.zeros((FRAME_H, FRAME_W, 4), dtype=np.uint8)
    solid = zb > -1e8
    for y in range(FRAME_H):
        for x in range(FRAME_W):
            blk = solid[y * S:(y + 1) * S, x * S:(x + 1) * S]
            if blk.sum() < 7:                                    # change 7 -> lower for fatter silhouette
                continue
            cb = col[y * S:(y + 1) * S, x * S:(x + 1) * S][blk]
            cnt = Counter(map(tuple, cb)).most_common(1)[0][0]
            out[y, x] = (*cnt, 255)
    return out


def finish_frame(arr):
    """Add 1px dark outline + soft ground shadow."""
    a = arr[..., 3] > 0
    pad = np.pad(a, 1)
    nb = pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]
    edge = nb & ~a
    arr = arr.copy()
    arr[edge] = (*OUTLINE, 255)
    sh = Image.new('RGBA', (FRAME_W, FRAME_H), (0, 0, 0, 0))
    ImageDraw.Draw(sh).ellipse([ANCHOR_X - 12, ANCHOR_Y - 5, ANCHOR_X + 12, ANCHOR_Y + 5], fill=(0, 0, 0, 70))
    sh.alpha_composite(Image.fromarray(arr))
    return sh


def pose_idle(t):
    return dict(up=[0, 0, 1, 1][t % 4], cape=[0, -1, -1, 0][t % 4], legL_y=0, legR_y=0, liftL=0, liftR=0,
                armL_y=0, armR_y=0)


def pose_walk(t, n=8):
    ph = 2 * math.pi * t / n
    sw = round(4 * math.sin(ph))
    return dict(up=1 if abs(math.sin(ph)) < 0.5 else 0, cape=-round(1.0 + 1.5 * abs(math.sin(ph))),
                legL_y=sw, legR_y=-sw,
                liftL=round(2 * max(0, math.cos(ph))), liftR=round(2 * max(0, -math.cos(ph))),
                armR_y=round(2.5 * math.sin(ph)), armL_y=-round(1.5 * math.sin(ph)))


def pose_attack(t):
    """3-frame sword swing: raise -> strike -> recover (lean = blade forward tilt)."""
    return dict(up=0, cape=-2, legL_y=[1, 3, 2][t], legR_y=[-1, -3, -2][t], liftL=0, liftR=0,
                armL_y=0, armR_y=[2, 5, 3][t], lean=[5, 2, 3][t])


def make_sheet(pose_fn, n):
    """Rows = 8 directions, columns = n frames."""
    models = [build_knight(pose_fn(t)) for t in range(n)]
    sheet = Image.new('RGBA', (FRAME_W * n, FRAME_H * 8), (0, 0, 0, 0))
    for r, yaw in enumerate(DIRS):
        for t in range(n):
            fr = finish_frame(render_voxels(models[t], yaw))
            sheet.alpha_composite(fr, (t * FRAME_W, r * FRAME_H))
    return sheet

# end of knight.py -- pose_walk/pose_idle badal ke animation tweak karo; build_knight badal ke look badlo.
