"""
units_special.py  --  civ SPECIAL units (War Elephant, War Chariot, Camel Rider) + 16-direction helpers

KYA KARTA HAI: Indian + Persian = War Elephant (howdah + mahout + archer), Egyptian = War Chariot (2 ghode + gaadi + driver/archer),
  Arab = Camel Rider (oont + lance). Har ek ka voxel model banta hai aur vox.render() se 64x64 frames (4 walk + 3 attack) banti hain.
KAISE KAAM KARTA HAI (16D, VRAM-safe):
  - Bade units (special, cavalry, commander) 16 directions (22.5 deg) mein ghoomte hain. Par sheet mein sirf 9 rows hoti hain:
    S, SSE, SE, ESE, E, ENE, NE, NNE, N (yaw 0..180). West side (d16 = 9..15) = east side ka MIRROR (Phaser setFlipX) ->
    16D ka smooth turning, texture memory ~8D jitni hi (9 rows vs 8).  Lookup: row = d16 <= 8 ? d16 : 16 - d16, flip = d16 > 8.
  - Model x-axis = unit ka left/right, +y = aage (face), z = upar. 1 voxel ~ 1 px (vox.render S=4 supersample).
  - Frame 64x64, feet anchor (32, 56). Yeh badlo to manifest + BattleScene origin khud update ho jaata hai (manifest se padhta hai).
Memory: special sheet = 7 cols x 9 rows x 64 px = 448 x 576 = 1.03 MB GPU (sirf us civ ke liye load hota hai jo battle mein ho).
"""
import math
from PIL import Image
import vox
from vox import box, hexc

SFW, SFH, SAX, SAY = 64, 64, 32, 56      # special frame size + feet anchor (yeh badlo -> bada/chhota canvas)
WALK_N, ATK_N = 4, 3                     # 4 walk + 3 attack (CLAUDE.md: sirf zaroori frames)
DIRS16_HALF = [d * 22.5 for d in range(9)]   # 16D ki aadhi (S -> E -> N); W side = mirror. 9 rows per sheet.
SPECIAL_OF = {                           # civ -> special unit kind (naya civ special = yahan entry + builder)
    'indian': 'elephant', 'persian': 'elephant', 'egyptian': 'chariot', 'arab': 'camel',
}
SKIN = (226, 176, 132); STEEL = (150, 158, 172); WOOD = (120, 84, 52); WOOD_D = (84, 58, 36); BLACK = (28, 22, 30)
LEATHER = (112, 74, 48); IVORY = (236, 228, 204)
ELE = {'indian': (124, 120, 124), 'persian': (112, 106, 108)}            # elephant ki khaal (Persian thoda gehra)


def _rider(V, cl, tr, z, x=0, y=0, head=None, lance=0, bow=0):
    """Chhota baitha hua sawaar (torso + sir + optional lance/bow). z = kamar ki unchai."""
    box(V, x - 2, x + 2, y - 2, y + 2, z, z + 6, cl); box(V, x - 2, x + 2, y - 2, y + 2, z, z + 1, tr)
    box(V, x - 2, x + 2, y - 2, y + 2, z + 6, z + 10, SKIN); V[(x - 1, y + 2, z + 8)] = BLACK; V[(x + 1, y + 2, z + 8)] = BLACK
    box(V, x - 3, x + 3, y - 3, y + 3, z + 9, z + 11, head or tr)        # pagdi / topi
    box(V, x - 4, x - 2, y, y + 2, z + 2, z + 6, cl); box(V, x + 2, x + 4, y, y + 2, z + 2, z + 6, cl)   # baahein
    if lance:                                                             # aage ki taraf bhala (lance = 1 + attack thrust; 0 = koi bhala nahi)
        lance -= 1
        for yy in range(y - 4, y + 14 + lance): V[(x - 4, yy, z + 4 + (1 if yy > y + 6 else 0))] = WOOD
        for yy in range(y + 14 + lance, y + 17 + lance): V[(x - 4, yy, z + 5)] = STEEL
    if bow:                                                               # dhanush (left haath), string kheenchi hui
        for zz in range(z, z + 12): V[(x + 4, y + 3 - int(round(2 * math.sin((zz - z) / 11.0 * math.pi))), zz)] = WOOD


def build_elephant(civ, st, p):
    """War elephant: 4 mote pair, bada pet, sir + soond + daant, peeth par howdah (civ rang) + mahout + archer."""
    V = {}; skin = ELE.get(civ, (120, 118, 122)); dark = vox.shade(skin, .72); cl, tr, em = hexc(st['cloth']), hexc(st['trim']), hexc(st['emb'])
    up = p['up']; atk = p['atk']
    for x0, yb, yo, lz in ((-6, 6, p['legR_y'], p['liftR']), (3, 6, p['legL_y'], p['liftL']), (-6, -8, -p['legL_y'], p['liftL']), (3, -8, -p['legR_y'], p['liftR'])):
        box(V, x0, x0 + 4, yb + yo, yb + yo + 4, lz, 12 + up, skin); box(V, x0, x0 + 4, yb + yo, yb + yo + 4, lz, lz + 1, dark)   # pair + naakhun
    box(V, -8, 8, -12, 12, 10 + up, 24 + up, skin)                         # pet / dhad (bada = door se pehchaan mein aaye)
    box(V, -7, 7, -11, 11, 24 + up, 25 + up, skin)
    box(V, -9, 9, -8, 8, 14 + up, 23 + up, cl); box(V, -9, 9, -8, 8, 14 + up, 15 + up, tr); box(V, -9, 9, -1, 1, 15 + up, 23 + up, tr)   # caparison (jhool)
    rear = int(round(3 * atk))                                             # attack = sir upar (rear) + soond aage
    box(V, -5, 5, 10, 17, 15 + up + rear, 26 + up + rear, skin)            # sir
    box(V, -8, -5, 11, 15, 16 + up + rear, 25 + up + rear, dark); box(V, 5, 8, 11, 15, 16 + up + rear, 25 + up + rear, dark)   # kaan
    V[(-3, 17, 22 + up + rear)] = BLACK; V[(3, 17, 22 + up + rear)] = BLACK
    for k in range(9):                                                     # soond: neeche latakti, attack par aage mudti
        yy = 17 + int(k * (1 + atk)) // 3 + (k if atk > .6 else 0) // 2; zz = 19 + up + rear - k + int(atk * k * .8)
        box(V, -1, 1, yy, yy + 2, zz, zz + 2, skin)
    for sx in (-4, 3):                                                     # daant (tusk)
        for k in range(5): V[(sx, 17 + k, 15 + up + rear + k // 2)] = IVORY; V[(sx + 1, 17 + k, 15 + up + rear + k // 2)] = IVORY
    box(V, -1, 1, -13, -11, 14 + up, 21 + up, dark)                        # poonch
    box(V, -6, 6, -6, 5, 25 + up, 27 + up, WOOD_D)                         # howdah base
    for (x0, y0) in ((-6, -6), (4, -6), (-6, 3), (4, 3)): box(V, x0, x0 + 2, y0, y0 + 2, 27 + up, 33 + up, WOOD)   # khambe
    box(V, -6, 6, -6, 5, 27 + up, 29 + up, tr); box(V, -6, 6, -6, 5, 33 + up, 35 + up, cl); box(V, -6, 6, -6, 5, 33 + up, 34 + up, tr)     # rail (trim) + chhat (civ rang)
    box(V, -1, 1, -1, 1, 35 + up, 38 + up, em)                             # kalash / jhanda
    _rider(V, cl, tr, 25 + up + rear // 2, 0, 11, head=em)                 # mahout gardan par
    _rider(V, cl, tr, 27 + up, 0, -1, head=tr, bow=1)                      # howdah mein dhanurdhar
    return V


def build_chariot(civ, st, p):
    """War chariot: 2 ghode aage, bam (pole), 2 pahiye, gaadi mein driver + archer."""
    V = {}; cl, tr, em = hexc(st['cloth']), hexc(st['trim']), hexc(st['emb']); horse = (222, 214, 196); mane = (70, 52, 40)                 # chariot ke safed ghode (gaadi ki lakdi se alag dikhe)
    up = p['up']; atk = p['atk']
    for hx in (-5, 2):                                                     # do ghode side-by-side
        for x0, yb, yo, lz in ((hx, 10, p['legR_y'], p['liftR']), (hx + 2, 10, p['legL_y'], p['liftL']), (hx, 2, -p['legL_y'], p['liftL']), (hx + 2, 2, -p['legR_y'], p['liftR'])):
            box(V, x0, x0 + 1, yb + yo, yb + yo + 2, lz, 8 + lz // 2 + 1, horse); box(V, x0, x0 + 1, yb + yo, yb + yo + 2, lz, lz + 1, BLACK)
        box(V, hx, hx + 3, 1, 13, 8 + up, 15 + up, horse); box(V, hx, hx + 3, 11, 14, 13 + up, 20 + up, horse); box(V, hx, hx + 3, 13, 17, 17 + up, 20 + up, horse)
        box(V, hx + 1, hx + 2, 10, 14, 19 + up, 21 + up, mane); box(V, hx, hx + 3, 4, 9, 15 + up, 16 + up, cl)   # mane + kapda
    box(V, -1, 1, -6, 8, 11 + up, 12 + up, WOOD)                           # bam (pole)
    for wx in (-7, 6):                                                     # pahiye (x-plane disc) -- walk par spoke ghoomta hai
        for yy in range(-9, 0):
            for zz in range(0, 10):
                d2 = (yy + 4.5) ** 2 + (zz - 4.5) ** 2
                if d2 > 20: continue
                on_spoke = (abs(yy + 4.5) < .8 or abs(zz - 4.5) < .8) if not p.get('spin', 0) else (abs(abs(yy + 4.5) - abs(zz - 4.5)) < .9)   # spin = spokes 45 deg ghoome
                V[(wx, yy, zz)] = WOOD_D if (d2 > 12 or on_spoke) else WOOD
    box(V, -6, 6, -9, 0, 6, 8, WOOD)                                       # gaadi ka farsh
    box(V, -6, 6, -1, 0, 8, 13, cl); box(V, -6, -5, -9, 0, 8, 12, cl); box(V, 5, 6, -9, 0, 8, 12, cl); box(V, -6, 6, -1, 0, 12, 13, tr)   # aage + side panel
    V[(0, 0, 10)] = em; V[(-1, 0, 10)] = em
    _rider(V, cl, tr, 8, -2, -3, head=tr)                                  # driver (lagaam)
    _rider(V, cl, tr, 8, 3, -6, head=em, bow=1)                            # archer (attack = teer)
    if atk > .5:
        for yy in range(-6, 4): V[(7, yy, 15)] = STEEL                     # chhoda hua teer (attack frame)
    return V


def build_camel(civ, st, p):
    """Camel rider: lambi taange, kooban (hump), mudi hui gardan, sawaar kooban par + bhala."""
    V = {}; cl, tr, em = hexc(st['cloth']), hexc(st['trim']), hexc(st['emb']); camel = (196, 160, 104); dark = vox.shade(camel, .7)
    up = p['up']; atk = p['atk']
    for x0, yb, yo, lz in ((-3, 5, p['legR_y'], p['liftR']), (1, 5, p['legL_y'], p['liftL']), (-3, -6, -p['legL_y'], p['liftL']), (1, -6, -p['legR_y'], p['liftR'])):
        box(V, x0, x0 + 2, yb + yo, yb + yo + 2, lz, 14 + up, camel); box(V, x0, x0 + 2, yb + yo, yb + yo + 2, lz, lz + 1, dark)
    box(V, -3, 3, -8, 8, 13 + up, 20 + up, camel)                          # dhad
    box(V, -3, 3, -4, 3, 20 + up, 24 + up, camel); box(V, -2, 2, -3, 2, 24 + up, 25 + up, camel)   # kooban
    for k in range(7): box(V, -1, 1, 7 + k // 2, 9 + k // 2, 16 + up + k, 18 + up + k, camel)      # gardan (aage-upar)
    box(V, -2, 2, 10, 16, 22 + up, 26 + up, camel); V[(-1, 15, 25 + up)] = BLACK; V[(1, 15, 25 + up)] = BLACK   # sir
    box(V, -1, 1, -10, -8, 15 + up, 19 + up, dark)                         # poonch
    box(V, -4, 4, -6, 3, 18 + up, 21 + up, cl); box(V, -4, 4, -6, 3, 18 + up, 19 + up, tr)     # zeen ka kapda (civ rang)
    box(V, -4, 4, -1, 0, 21 + up, 22 + up, em)                             # kapde par patti
    _rider(V, cl, tr, 25 + up, 0, -1, head=em, lance=1 + int(round(3 * atk)))
    return V


BUILDERS = {'elephant': build_elephant, 'chariot': build_chariot, 'camel': build_camel}


def pose(kind, t):
    """'walk' t 0..3 / 'attack' t 0..2 -> pose dict (units.pose jaisa, bade units ke liye dheema swing)."""
    base = dict(legL_y=0, legR_y=0, liftL=0, liftR=0, up=0, atk=0.0, spin=0)
    if kind == 'walk':
        ph = 2 * math.pi * t / WALK_N; sw = round(2 * math.sin(ph))
        base.update(legL_y=sw, legR_y=-sw, liftL=round(max(0, math.cos(ph))), liftR=round(max(0, -math.cos(ph))), up=1 if t % 2 == 0 else 0, spin=t % 2)
    else:
        base.update(atk=[0.3, 1.0, 0.5][t], legL_y=[0, 1, 0][t], legR_y=[0, -1, 0][t])
    return base


def special_sheet(civ, style):
    """civ ka special unit: 7 cols (4 walk + 3 attack) x 9 rows (16D half, mirror = baaki 7). None agar civ ka koi special nahi."""
    kind = SPECIAL_OF.get(civ)
    if not kind: return None
    b = BUILDERS[kind]
    models = [b(civ, style, pose('walk', t)) for t in range(WALK_N)] + [b(civ, style, pose('attack', t)) for t in range(ATK_N)]
    sheet = Image.new('RGBA', (SFW * len(models), SFH * len(DIRS16_HALF)), (0, 0, 0, 0))
    srx = 17 if kind == 'elephant' else (16 if kind == 'chariot' else 12)
    for r, yaw in enumerate(DIRS16_HALF):
        for c, V in enumerate(models):
            sheet.alpha_composite(vox.finish(vox.render(V, yaw, SFW, SFH, SAX, SAY), SFW, SFH, SAX, SAY, srx, 6), (c * SFW, r * SFH))
    return sheet

# end of units_special.py -- naya special: SPECIAL_OF mein civ -> kind, BUILDERS mein builder, pose() se animation.
# 16D mirror rule (row = d16<=8 ? d16 : 16-d16, flipX = d16>8) BattleScene._render mein bhi wahi hai -- dono jagah saath badlo.
