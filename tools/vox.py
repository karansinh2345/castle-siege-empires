"""
vox.py  --  generic voxel -> isometric pixel-art renderer (units.py isko use karta hai)

KYA KARTA HAI: {(x,y,z): colour} voxel dict ko kisi bhi yaw (0..359) se 30-degree 2:1 isometric camera se
render karke chhota pixel-art frame banata hai (outline + soft shadow ke saath).
KAISE KAAM KARTA HAI: har voxel 4x supersampled z-buffer par splat hota hai, phir 4x4 block ka majority colour
leke crisp pixel banta hai. Frame size / feet anchor arguments se aate hain, to chhote soldiers (48x48) aur bade
commander (64x64) dono isi se banenge.
"""
import math
from collections import Counter
import numpy as np
from PIL import Image, ImageDraw

OUTLINE = (30, 18, 26)
LIGHT = np.array([-0.55, 0.55, 0.75]); LIGHT /= np.linalg.norm(LIGHT)   # light top-left-front
FACES = [(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1)]


def hexc(h):
    h = h.lstrip('#'); return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def shade(c, f):
    return tuple(max(0, min(255, int(v * f))) for v in c)


def box(V, x0, x1, y0, y1, z0, z1, col):
    """Fill integer box [x0,x1) x [y0,y1) x [z0,z1)."""
    for x in range(x0, x1):
        for y in range(y0, y1):
            for z in range(z0, z1):
                V[(x, y, z)] = col


def render(V, yaw_deg, fw, fh, ax, ay, S=4, el=30, min_cover=7):
    th = math.radians(yaw_deg); c, s = math.cos(th), math.sin(th)
    ce, se = math.cos(math.radians(el)), math.sin(math.radians(el))
    W, H = fw * S, fh * S
    zb = np.full((H, W), -1e9, dtype=np.float32)
    col = np.zeros((H, W, 3), dtype=np.uint8)
    for (x, y, z), cl in V.items():
        best = 0.0
        for n in FACES:
            if (x + n[0], y + n[1], z + n[2]) in V:
                continue
            nx = n[0] * c + n[1] * s; ny = -n[0] * s + n[1] * c; nz = n[2]
            if ny * ce + nz * se <= 0.01:
                continue                                           # face away from camera
            best = max(best, 0.5 + 0.65 * max(0.0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]))
        if best == 0:
            continue
        px = (x + .5) * c + (y + .5) * s
        py = -(x + .5) * s + (y + .5) * c
        sx = int(round((ax + px) * S)); sy = int(round((ay + py * se - (z + .5) * ce) * S))
        depth = py * ce + (z + .5) * se
        rgb = shade(cl, best)
        y0, y1, x0, x1 = max(0, sy - 3), min(H, sy + 3), max(0, sx - 3), min(W, sx + 3)
        if y0 >= y1 or x0 >= x1:
            continue
        reg = zb[y0:y1, x0:x1]; m = depth > reg
        reg[m] = depth; col[y0:y1, x0:x1][m] = rgb
    out = np.zeros((fh, fw, 4), dtype=np.uint8)
    solid = zb > -1e8
    for y in range(fh):
        for x in range(fw):
            blk = solid[y * S:(y + 1) * S, x * S:(x + 1) * S]
            if blk.sum() < min_cover:
                continue
            cb = col[y * S:(y + 1) * S, x * S:(x + 1) * S][blk]
            out[y, x] = (*Counter(map(tuple, cb)).most_common(1)[0][0], 255)
    return out


def finish(arr, fw, fh, ax, ay, srx=9, sry=4):
    """1px outline + soft ground shadow -> PIL RGBA image."""
    a = arr[..., 3] > 0
    pad = np.pad(a, 1)
    nb = pad[:-2, 1:-1] | pad[2:, 1:-1] | pad[1:-1, :-2] | pad[1:-1, 2:]
    arr = arr.copy(); arr[nb & ~a] = (*OUTLINE, 255)
    sh = Image.new('RGBA', (fw, fh), (0, 0, 0, 0))
    ImageDraw.Draw(sh).ellipse([ax - srx, ay - sry, ax + srx, ay + sry], fill=(0, 0, 0, 70))
    sh.alpha_composite(Image.fromarray(arr))
    return sh

# end of vox.py -- S (supersample) kam karo to generation tez, par edges rough.
