"""
units.py  --  8 civilizations ke soldier sprites (infantry, ranged, cavalry) + commander sheets

KYA KARTA HAI: har civ ke liye (a) units_<civ>.png: infantry + ranged 8 directions, cavalry 16 directions (9 rows + mirror), 4 walk + 3 attack frames (48x48)
(b) cmd_<civ>.png: commander (Pelayo model ka palette-swap) 16 directions (9 rows + mirror), 8 walk + 3 attack frames (64x64).
(Update Phase 7: 16D for cavalry + commander -- units_special.py mein elephant/chariot/camel.)
KAISE KAAM KARTA HAI: chhota voxel human (26 voxel lamba) banta hai; civ ka style (headgear, armour, colour,
shield) STYLE dict se aata hai. Weapon role se: infantry = spear+shield, ranged = bow+quiver, cavalry = horse+lance.
Sab frames vox.render() se 8 yaw par render hote hain. Memory ke liye frames chhote (48x48) rakhe gaye hain.
"""
import math
from PIL import Image
import vox, knight
from vox import box, hexc

FW, FH, AX, AY = 48, 48, 24, 41            # soldier frame size + feet anchor (Phaser origin = AX/FW, AY/FH)
WALK_N, ATK_N = 4, 3                       # frames per row: 4 walk + 3 attack  (kam karo = kam memory)
ROLES = ['infantry', 'ranged', 'cavalry']
DIRS = knight.DIRS
DIRS16_HALF = [d * 22.5 for d in range(9)]   # 16D (bade units): S..N via E, W side = mirror (units_special.py dekho)

SKIN = (226, 176, 132); STEEL = (150, 158, 172); STEEL_D = (96, 104, 120); LEATHER = (112, 74, 48)
WOOD = (120, 84, 52); BLACK = (28, 22, 30)

# civ visual style: tunic / trim / emblem colours (civilizations-data.json palette se) + headgear + gear flags
STYLE = {
    'indian':   dict(cloth='#8B1E3F', trim='#C9A227', emb='#F2E9D8', head='turban',   torso='cloth', legs='#E8DFC8', armor=False, shield=True,  robe=False, horse='#6A4A32'),
    'arab':     dict(cloth='#1F6F5C', trim='#D4AF37', emb='#F4ECD8', head='keffiyeh', torso='cloth', legs='cloth',   armor=False, shield=True,  robe=True,  horse='#8A6A44'),
    'japanese': dict(cloth='#B3273B', trim='#1C1C1E', emb='#EDE6D6', head='jingasa',  torso='cloth', legs='#2A2A30', armor=True,  shield=False, robe=False, horse='#4A3626'),
    'roman':    dict(cloth='#7A1F1F', trim='#D9C79E', emb='#D9C79E', head='crest',    torso='cloth', legs='skin',    armor=True,  shield=True,  robe=False, horse='#6A4A32'),
    'english':  dict(cloth='#2B4C7E', trim='#B08D57', emb='#EDEDED', head='kettle',   torso='cloth', legs='#6C7488', armor=True,  shield=True,  robe=False, horse='#E6E2D8'),
    'spanish':  dict(cloth='#A6192E', trim='#F1C40F', emb='#F1C40F', head='morion',   torso='cloth', legs='#C9A21A', armor=True,  shield=True,  robe=False, horse='#3A2A22'),
    'egyptian': dict(cloth='#1B4D3E', trim='#C89B3C', emb='#E8DCC0', head='nemes',    torso='skin',  legs='#EDE3C8', armor=False, shield=True,  robe=False, horse='#8A6A44'),
    'persian':  dict(cloth='#5B2A86', trim='#D4AF37', emb='#EDE7DA', head='tiara',    torso='cloth', legs='#2E2238', armor=False, shield=True,  robe=False, horse='#2E2620'),
}


def _col(st, key):
    v = st[key]
    if v == 'cloth': return hexc(st['cloth'])
    if v == 'skin': return SKIN
    return hexc(v)


def _head(V, st, up):
    cl, tr, em = hexc(st['cloth']), hexc(st['trim']), hexc(st['emb']); h = st['head']; z = 19 + up
    box(V, -3, 3, -3, 3, z, z + 6, SKIN)                                        # head block
    box(V, -2, 2, 3, 4, z + 2, z + 4, SKIN)                                      # face front
    V[(-1, 3, z + 3)] = BLACK; V[(1, 3, z + 3)] = BLACK                           # eyes
    if h == 'turban':
        box(V, -4, 4, -4, 4, z + 3, z + 8, em); box(V, -4, 4, -4, 4, z + 3, z + 4, tr); box(V, -1, 1, 3, 5, z + 6, z + 7, tr)
    elif h == 'keffiyeh':
        box(V, -4, 4, -4, 4, z + 3, z + 7, em); box(V, -4, 4, -4, 4, z + 6, z + 7, cl); box(V, -4, 4, -5, -3, z - 3, z + 4, em)
    elif h == 'jingasa':
        for i, hw in enumerate((6, 5, 4, 3, 2, 1)): box(V, -hw, hw, -hw, hw, z + 4 + i, z + 5 + i, (46, 40, 44) if i < 5 else tr)
    elif h == 'crest':
        box(V, -4, 4, -4, 4, z + 2, z + 6, STEEL); box(V, -1, 1, -5, 5, z + 6, z + 9, cl); box(V, -4, 4, 3, 4, z + 1, z + 2, STEEL_D)
    elif h == 'kettle':
        box(V, -5, 5, -5, 5, z + 4, z + 5, STEEL); box(V, -3, 3, -3, 3, z + 5, z + 8, STEEL); box(V, -3, 3, -3, 3, z + 7, z + 8, tr)
    elif h == 'morion':
        box(V, -4, 4, -4, 4, z + 3, z + 6, STEEL); box(V, -5, 5, -5, 5, z + 3, z + 4, STEEL); box(V, -1, 1, -5, 5, z + 6, z + 8, STEEL)
    elif h == 'nemes':
        box(V, -4, 4, -4, 4, z + 3, z + 7, tr); box(V, -4, 4, -4, 4, z + 4, z + 5, cl); box(V, -5, -3, -2, 3, z - 3, z + 3, tr); box(V, 3, 5, -2, 3, z - 3, z + 3, tr)
    elif h == 'tiara':
        for i, hw in enumerate((4, 4, 3, 3, 2, 2, 1)): box(V, -hw, hw, -hw, hw, z + 3 + i, z + 4 + i, cl if i else tr)
        box(V, -4, 4, -4, 4, z + 3, z + 4, tr)


def build_soldier(civ, role, p):
    """p: dict(legL_y, legR_y, liftL, liftR, armL_y, armR_y, up, atk 0..1)."""
    st = STYLE[civ]; cl, tr, em = hexc(st['cloth']), hexc(st['trim']), hexc(st['emb'])
    V = {}; up = p['up']; atk = p['atk']
    torso = _col(st, 'torso'); legs = _col(st, 'legs')
    if role == 'cavalry':
        return _build_cavalry(civ, st, p)
    # legs + boots
    for x0, ly, lz in ((-4, p['legR_y'], p['liftR']), (1, p['legL_y'], p['liftL'])):
        box(V, x0, x0 + 3, ly - 1, ly + 2, lz + 3, lz + 10, legs)
        box(V, x0, x0 + 3, ly - 1, ly + 3, lz, lz + 3, LEATHER)
    if st['robe']:
        box(V, -5, 5, -3, 3, 3, 10, cl)                                          # long robe skirt
    # torso (+ armour plate on front)
    box(V, -5, 5, -3, 3, 10 + up, 19 + up, torso)
    box(V, -5, 5, -3, 3, 10 + up, 11 + up, tr)                                    # belt
    if st['armor']:
        box(V, -4, 4, 3, 4, 12 + up, 18 + up, STEEL)
    # arms
    box(V, -7, -5, p['armR_y'] - 1, p['armR_y'] + 2, 11 + up, 18 + up, torso if st['torso'] == 'skin' else cl)
    box(V, 5, 7, p['armL_y'] - 1, p['armL_y'] + 2, 11 + up, 18 + up, torso if st['torso'] == 'skin' else cl)
    box(V, -7, -5, p['armR_y'] - 1, p['armR_y'] + 2, 9 + up, 11 + up, SKIN); box(V, 5, 7, p['armL_y'] - 1, p['armL_y'] + 2, 9 + up, 11 + up, SKIN)
    _head(V, st, up)
    ay = p['armR_y']
    if role == 'infantry':
        t = int(round(4 * atk))                                                  # spear thrust distance
        for z in range(6, 38):                                                    # spear shaft leaning forward
            yy = ay + 2 + t + (z - 6) // 10
            V[(-7, yy, z)] = WOOD
        for z in range(38, 41): V[(-7, ay + 2 + t + 3, z)] = STEEL                # spear tip
        if st['shield']:
            for z in range(9 + up, 21 + up):                                      # round shield
                for x in range(1, 10):
                    if (x - 5.5) ** 2 + (z - 15 - up) ** 2 <= 20:
                        rim = (x - 5.5) ** 2 + (z - 15 - up) ** 2 > 12
                        V[(x, 4, z)] = tr if rim else cl
                        if (x - 5.5) ** 2 + (z - 15 - up) ** 2 <= 2: V[(x, 5, z)] = em
    elif role == 'ranged':
        pull = int(round(3 * atk))
        for z in range(8, 28):                                                    # bow arc in y-z plane at x=+7
            yy = ay + 4 - int(round(3 * math.sin((z - 8) / 19.0 * math.pi)))
            V[(7, yy, z)] = WOOD
        box(V, 7, 8, ay + 1 - pull, ay + 2 - pull, 9, 27, (200, 200, 190))        # string pulled back on attack
        box(V, -2, 0, -5, -3, 11 + up, 21 + up, LEATHER)                          # quiver on back
        if atk > 0.5: box(V, 6, 8, ay + 1 - pull, ay + 7, 17, 18, STEEL)           # nocked arrow
    return V


def _build_cavalry(civ, st, p):
    cl, tr, em = hexc(st['cloth']), hexc(st['trim']), hexc(st['emb']); horse = hexc(st['horse']); mane = vox.shade(horse, .55)
    V = {}; up = p['up']; atk = p['atk']
    # horse legs (gallop swing) + body + neck + head + tail
    for x0, yb, yo, lz in ((-3, 4, p['legR_y'], p['liftR']), (1, 4, p['legL_y'], p['liftL']), (-3, -6, -p['legL_y'], p['liftL']), (1, -6, -p['legR_y'], p['liftR'])):
        box(V, x0, x0 + 2, yb + yo, yb + yo + 2, lz, 9 + lz // 2 + 1, horse); box(V, x0, x0 + 2, yb + yo, yb + yo + 2, lz, lz + 2, BLACK)
    box(V, -3, 3, -7, 7, 9 + up, 18 + up, horse)
    box(V, -1, 1, 5, 8, 14 + up, 24 + up, horse); box(V, -1, 1, 7, 12, 20 + up, 24 + up, horse)
    box(V, -1, 1, 4, 8, 22 + up, 25 + up, mane); box(V, -1, 1, 9, 12, 24 + up, 25 + up, mane)
    box(V, -1, 1, -10, -7, 11 + up, 17 + up, mane)                                 # tail
    box(V, -3, 3, -1, 3, 17 + up, 19 + up, cl)                                     # saddle cloth in civ colour
    box(V, -3, 3, -1, 3, 17 + up, 18 + up, tr)
    # rider
    box(V, -4, -2, -1, 3, 16 + up, 22 + up, STEEL_D); box(V, 2, 4, -1, 3, 16 + up, 22 + up, STEEL_D)   # legs astride
    box(V, -3, 3, -2, 2, 19 + up, 27 + up, cl)
    if st['armor']: box(V, -2, 2, 2, 3, 21 + up, 26 + up, STEEL)
    box(V, -5, -3, 0, 2, 20 + up, 26 + up, cl); box(V, 3, 5, 0, 2, 20 + up, 26 + up, cl)
    _rider_head(V, st, 27 + up)
    t = int(round(3 * atk))
    for y in range(-3, 17 + t):                                                    # couched lance (horizontal, forward)
        V[(-5, y, 23 + up + (1 if y > 8 else 0))] = WOOD
    for y in range(17 + t, 20 + t): V[(-5, y, 24 + up)] = STEEL
    for y in range(8, 12): V[(5, y, 18 + up)] = tr                                 # small shield on left
    box(V, 4, 6, 1, 4, 20 + up, 26 + up, cl)
    return V


def _rider_head(V, st, z0):
    """Same headgear as infantry but shifted up (reuse by temporary offset)."""
    tmp = {}; _head(tmp, st, 0)
    for (x, y, z), c in tmp.items():
        V[(x, y, z - 19 + z0)] = c


def pose(role, kind, t):
    """kind 'walk' (t 0..3) or 'attack' (t 0..2) -> pose dict."""
    base = dict(legL_y=0, legR_y=0, liftL=0, liftR=0, armL_y=0, armR_y=0, up=0, atk=0.0)
    if kind == 'walk':
        ph = 2 * math.pi * t / WALK_N; sw = round((3 if role != 'cavalry' else 4) * math.sin(ph))
        base.update(legL_y=sw, legR_y=-sw, liftL=round(max(0, math.cos(ph))), liftR=round(max(0, -math.cos(ph))),
                    armR_y=round(1.5 * math.sin(ph)), armL_y=-round(1.2 * math.sin(ph)), up=1 if (t % 2 == 0) else 0)
    else:
        base.update(atk=[0.3, 1.0, 0.5][t], armR_y=[0, 2, 1][t], legL_y=[0, 1, 0][t], legR_y=[0, -1, 0][t])
    return base


def soldier_sheet(civ):
    """units_<civ>.png: infantry 8 rows (8D) + ranged 8 rows (8D) + cavalry 9 rows (16D half, W side = mirror).
    16D UPGRADE: cavalry ab 22.5 deg steps mein ghoomti hai; 9 rows (S..N via E) + flipX = 16 dirs. Sheet 336 x 1200 (pehle 1152) = +0.2 MB.
    Row layout manifest mein 'rows' = {role: [startRow, nRows]} -- BattleScene wahi padhta hai (hardcode nahi)."""
    cols = WALK_N + ATK_N; rows = [len(DIRS) if r != 'cavalry' else len(DIRS16_HALF) for r in ROLES]
    sheet = Image.new('RGBA', (FW * cols, FH * sum(rows)), (0, 0, 0, 0)); r0 = 0
    for ri, role in enumerate(ROLES):
        models = [build_soldier(civ, role, pose(role, 'walk', t)) for t in range(WALK_N)] + \
                 [build_soldier(civ, role, pose(role, 'attack', t)) for t in range(ATK_N)]
        yaws = DIRS16_HALF if role == 'cavalry' else DIRS
        for d, yaw in enumerate(yaws):
            for c, V in enumerate(models):
                fr = vox.finish(vox.render(V, yaw, FW, FH, AX, AY), FW, FH, AX, AY, 9 if role != 'cavalry' else 11, 4)
                sheet.alpha_composite(fr, (c * FW, (r0 + d) * FH))
        r0 += rows[ri]
    return sheet


def unit_rows():
    """manifest ke liye: role -> [start row, n rows, dirs(8/16)]"""
    out = {}; r0 = 0
    for role in ROLES:
        n = len(DIRS16_HALF) if role == 'cavalry' else len(DIRS); out[role] = [r0, n, 16 if role == 'cavalry' else 8]; r0 += n
    return out


def commander_sheet(civ):
    """Pelayo model with the civ palette: 8 walk + 3 attack frames, 16 directions (9 rows + mirror) (64x64).
    16D UPGRADE: pehle 8 rows (704x512), ab 9 rows (704x576 = 1.6 MB) -- 16 dirs ke liye sirf +12% memory."""
    st = STYLE[civ]
    pal = {'cloth': hexc(st['cloth']), 'cloth_d': vox.shade(hexc(st['cloth']), .62), 'trim': hexc(st['trim']), 'cross': civ == 'spanish'}
    poses = [knight.pose_walk(t) for t in range(8)] + [knight.pose_attack(t) for t in range(3)]
    models = [knight.build_knight(p, pal) for p in poses]
    sheet = Image.new('RGBA', (64 * len(models), 64 * len(DIRS16_HALF)), (0, 0, 0, 0))
    for d, yaw in enumerate(DIRS16_HALF):
        for c, V in enumerate(models):
            sheet.alpha_composite(knight.finish_frame(knight.render_voxels(V, yaw)), (c * 64, d * 64))
    return sheet


# ======================= CIVILIANS (Open World NPCs) =======================
# KYA: 4 civilian styles (farmer, merchant, child, rider) x 3 variants (rang / kapde / topi / ladka-ladki).
# KAISE: same voxel pipeline (vox.render, 48x48, 8 dirs). Sheet = 7 cols (4 walk + 3 "act") x 8 rows (dir).
#   act cols: 0 = khada (idle), 1-2 = kaam ka animation -> farmer: auzaar chalana, merchant: saman dekhna/ishaara, child: kudna, rider: ghoda sir hilata.
#   NpcSim ka frame = dir*7 + col. Naya civilian style = NPC_LOOK mein rows + build_npc mein ek branch.
NPC_STYLES = ['farmer', 'merchant', 'child', 'rider']
NPC_VARIANTS = 3
NPC_ACT_N = 3
NPC_COLS = WALK_N + NPC_ACT_N
NPC_LOOK = {
    'farmer': [dict(top='#8a6a45', legs='#5a4630', hat='straw', hat_col='#d8b858', hair='#4a3020', skirt=None),
               dict(top='#6a9a58', legs='#5a4630', hat='kerchief', hat_col='#e8dcc0', hair='#7a4a28', skirt='#6a9a58'),      # aurat (dress)
               dict(top='#5a76a8', legs='#4a3a2a', hat='straw', hat_col='#c9a84a', hair='#6a5038', skirt=None)],
    'merchant': [dict(top='#a63a2e', trim='#d4af37', hat='turban', hat_col='#e8dcc0', hair='#3a2a20'),
                 dict(top='#2f5a8a', trim='#d9c79e', hat='feather', hat_col='#2a2a30', hair='#5a4030'),
                 dict(top='#3f7a58', trim='#c9a227', hat='cap', hat_col='#5a3a2a', hair='#2a2018')],
    'child': [dict(top='#c9473b', legs='#5a4a3a', hat='hair', hat_col='#4a3020', hair='#4a3020', skirt=None),
              dict(top='#e8c04a', legs='#5a4a3a', hat='pigtails', hat_col='#c58a3a', hair='#c58a3a', skirt='#e8c04a'),
              dict(top='#4a78b8', legs='#4a3a2a', hat='cap', hat_col='#7a4a2a', hair='#4a3020', skirt=None)],
    'rider': [dict(top='#a63a2e', trim='#d4af37', hat='straw', hat_col='#d8b858', hair='#4a3020', horse='#6A4A32'),
              dict(top='#2f5a8a', trim='#d9c79e', hat='cap', hat_col='#5a3a2a', hair='#5a4030', horse='#E6E2D8'),
              dict(top='#3f7a58', trim='#c9a227', hat='feather', hat_col='#2a2a30', hair='#2a2018', horse='#2E2620')],
}


def _civ_head(V, z, hat, hat_col, hair):
    """Civilian ka sir (z = sir ka neeche ka z). Hats: straw, kerchief, turban, feather, cap, hair, pigtails."""
    hc = hexc(hat_col); hr = hexc(hair)
    box(V, -3, 3, -3, 3, z, z + 6, SKIN); box(V, -2, 2, 3, 4, z + 2, z + 4, SKIN)
    V[(-1, 3, z + 3)] = BLACK; V[(1, 3, z + 3)] = BLACK                                    # aankhein
    if hat != 'kerchief': box(V, -3, 3, -4, -3, z + 1, z + 5, hr)                          # peeche ke baal
    if hat == 'straw':
        box(V, -6, 6, -6, 6, z + 4, z + 5, hc); box(V, -3, 3, -3, 3, z + 5, z + 8, vox.shade(hc, .92)); box(V, -3, 3, -3, 3, z + 5, z + 6, (150, 60, 40))
    elif hat == 'kerchief':
        box(V, -4, 4, -4, 4, z + 3, z + 6, hc); box(V, -4, 4, -4, -2, z, z + 4, hc); box(V, -1, 1, -5, -4, z + 3, z + 5, hc)
    elif hat == 'turban':
        box(V, -4, 4, -4, 4, z + 3, z + 8, hc); box(V, -4, 4, -4, 4, z + 4, z + 5, (212, 175, 55)); box(V, -1, 1, 3, 5, z + 6, z + 7, (212, 175, 55))
    elif hat == 'feather':
        box(V, -5, 5, -5, 5, z + 4, z + 5, hc); box(V, -3, 3, -3, 3, z + 5, z + 8, hc); box(V, 2, 4, -1, 1, z + 7, z + 12, (200, 60, 60))
    elif hat == 'cap':
        box(V, -4, 4, -4, 4, z + 3, z + 6, hc); box(V, -3, 3, 3, 5, z + 3, z + 4, vox.shade(hc, .8))
    else:                                                                                  # hair / pigtails
        box(V, -4, 4, -4, 4, z + 3, z + 6, hr)
        box(V, -4, 4, 3, 4, z + 5, z + 6, hr)                                              # fringe
        if hat == 'pigtails': box(V, -5, -4, -1, 1, z, z + 4, hr); box(V, 4, 5, -1, 1, z, z + 4, hr)


def _arms(V, p, sleeve, up, ox=5, z0=11, z1=18, hand_z=9):
    """Dono baanhein. p['arms_up']=sar ke upar (kudna), p['reach']>0 = daaya haath aage badhta hai (saman dekhna)."""
    for x0, ay, key in ((-ox - 2, p['armR_y'], 'R'), (ox, p['armL_y'], 'L')):
        if p.get('arms_up') and key == 'L' or p.get('arms_up') and key == 'R':
            box(V, x0, x0 + 2, ay - 1, ay + 2, z0 + 4 + up, z1 + 5 + up, sleeve); box(V, x0, x0 + 2, ay - 1, ay + 2, z1 + 5 + up, z1 + 7 + up, SKIN)
        elif key == 'R' and p.get('reach', 0) > 0:
            L = 3 + int(round(4 * p['reach']))
            box(V, x0, x0 + 2, 0, L, z0 + 3 + up, z0 + 6 + up, sleeve); box(V, x0, x0 + 2, L, L + 2, z0 + 3 + up, z0 + 6 + up, SKIN)
        else:
            box(V, x0, x0 + 2, ay - 1, ay + 2, z0 + up, z1 + up, sleeve); box(V, x0, x0 + 2, ay - 1, ay + 2, hand_z + up, z0 + up, SKIN)


def _build_adult(L, p, style):
    V = {}; up = p['up']; top = hexc(L['top'])
    legs = hexc(L.get('legs', '#3a2e26')); skirt = L.get('skirt')
    for x0, ly, lz in ((-4, p['legR_y'], p['liftR']), (1, p['legL_y'], p['liftL'])):
        box(V, x0, x0 + 3, ly - 1, ly + 2, lz + 3, lz + 10, legs); box(V, x0, x0 + 3, ly - 1, ly + 3, lz, lz + 3, LEATHER)
    if style == 'merchant' or skirt:                                                      # lamba coat / ghaghra
        box(V, -5, 5, -3, 3, 3, 11, hexc(skirt) if skirt else top)
    box(V, -5, 5, -3, 3, 10 + up, 19 + up, top)
    box(V, -5, 5, -3, 3, 10 + up, 11 + up, hexc(L['trim']) if 'trim' in L else (90, 64, 40))   # belt
    _arms(V, p, top, up)
    _civ_head(V, 19 + up, L['hat'], L['hat_col'], L['hair'])
    ay = p['armR_y']
    if style == 'farmer':                                                                 # daaye haath mein auzaar (rake/kudaal): swing = aage jhukta hai
        sw = p.get('swing', 0.2)
        for z in range(4, 30):
            yy = ay + 2 + int(round(sw * 6 * (z - 4) / 26.0)); V[(-8, yy, z + up)] = WOOD
        yt = ay + 2 + int(round(sw * 6)); box(V, -10, -6, yt, yt + 1, 28 + up, 31 + up, STEEL)
    else:                                                                                 # merchant: peeth par gathri
        box(V, -4, 4, -8, -3, 9 + up, 21 + up, (176, 140, 92)); box(V, -4, 4, -8, -3, 19 + up, 21 + up, (140, 108, 70)); box(V, -1, 1, -9, -8, 14 + up, 17 + up, (120, 90, 58))
    return V


def _build_child(L, p):
    V = {}; up = p['up']; top = hexc(L['top']); legs = hexc(L['legs']); skirt = L['skirt']
    for x0, ly, lz in ((-3, p['legR_y'] // 2, p['liftR']), (1, p['legL_y'] // 2, p['liftL'])):
        box(V, x0, x0 + 2, ly - 1, ly + 2, lz + 2, lz + 7, legs); box(V, x0, x0 + 2, ly - 1, ly + 3, lz, lz + 2, LEATHER)
    if skirt: box(V, -4, 4, -2, 3, 3, 8, hexc(skirt))
    box(V, -4, 4, -2, 3, 6 + up, 13 + up, top)
    _arms(V, p, top, up, ox=4, z0=7, z1=12, hand_z=5)
    _civ_head(V, 13 + up, L['hat'], L['hat_col'], L['hair'])                              # bada sir = bachche jaisa
    return V


def _build_rider(L, p):
    horse = hexc(L['horse']); mane = vox.shade(horse, .55); cl = hexc(L['top']); tr = hexc(L['trim']); up = p['up']
    V = {}
    for x0, yb, yo, lz in ((-3, 4, p['legR_y'], p['liftR']), (1, 4, p['legL_y'], p['liftL']), (-3, -6, -p['legL_y'], p['liftL']), (1, -6, -p['legR_y'], p['liftR'])):
        box(V, x0, x0 + 2, yb + yo, yb + yo + 2, lz, 9 + lz // 2 + 1, horse); box(V, x0, x0 + 2, yb + yo, yb + yo + 2, lz, lz + 2, BLACK)
    box(V, -3, 3, -7, 7, 9 + up, 18 + up, horse)
    box(V, -1, 1, 5, 8, 14 + up, 24 + up, horse); box(V, -1, 1, 7, 12, 20 + up, 24 + up, horse)
    box(V, -1, 1, 4, 8, 22 + up, 25 + up, mane); box(V, -1, 1, 9, 12, 24 + up, 25 + up, mane); box(V, -1, 1, -10, -7, 11 + up, 17 + up, mane)
    box(V, -3, 3, -1, 3, 17 + up, 19 + up, cl); box(V, -3, 3, -1, 3, 17 + up, 18 + up, tr)    # zeen ka kapda
    box(V, -4, -2, -1, 3, 16 + up, 22 + up, hexc('#3a2e26')); box(V, 2, 4, -1, 3, 16 + up, 22 + up, hexc('#3a2e26'))   # taange
    box(V, -3, 3, -2, 2, 19 + up, 27 + up, cl); box(V, -5, -3, 0, 2, 20 + up, 26 + up, cl); box(V, 3, 5, 0, 2, 20 + up, 26 + up, cl)
    box(V, -3, 3, -2, 2, 22 + up, 23 + up, tr)                                            # kamarband
    box(V, 5, 7, 0, 4, 16 + up, 21 + up, LEATHER)                                         # saman ka thaila
    _civ_head(V, 27 + up, L['hat'], L['hat_col'], L['hair'])
    return V


def build_npc(style, v, p):
    L = NPC_LOOK[style][v % NPC_VARIANTS]
    if style == 'rider': return _build_rider(L, p)
    if style == 'child': return _build_child(L, p)
    return _build_adult(L, p, style)


def npc_pose(style, kind, t):
    """kind 'walk' (t 0..3) / 'act' (t 0..2). Walk = soldier pose reuse; act = style ke hisaab se."""
    if kind == 'walk':
        p = pose('cavalry' if style == 'rider' else 'infantry', 'walk', t); p['atk'] = 0.0
        if style == 'farmer': p['swing'] = 0.25
        return p
    base = dict(legL_y=0, legR_y=0, liftL=0, liftR=0, armL_y=0, armR_y=0, up=0, atk=0.0)
    if style == 'farmer': base.update(swing=[0.2, 1.0, 0.55][t], armR_y=[0, 2, 1][t])
    elif style == 'merchant': base.update(reach=[0, 0.6, 1.0][t])
    elif style == 'child': base.update(up=[0, 3, 1][t], liftL=[0, 2, 1][t], liftR=[0, 2, 1][t], arms_up=[0, 1, 0][t])
    else: base.update(up=[0, 1, 0][t])
    return base


def npc_sheet(style, v):
    """7 cols (4 walk + 3 act) x 8 dir rows, 48x48 frames."""
    models = [build_npc(style, v, npc_pose(style, 'walk', t)) for t in range(WALK_N)] + [build_npc(style, v, npc_pose(style, 'act', t)) for t in range(NPC_ACT_N)]
    sheet = Image.new('RGBA', (FW * NPC_COLS, FH * 8), (0, 0, 0, 0)); srx = 11 if style == 'rider' else (7 if style == 'child' else 9)
    for d, yaw in enumerate(DIRS):
        for c, V in enumerate(models):
            sheet.alpha_composite(vox.finish(vox.render(V, yaw, FW, FH, AX, AY), FW, FH, AX, AY, srx, 4), (c * FW, d * FH))
    return sheet

# end of units.py -- STYLE dict mein colours/headgear badlo; pose() mein animation; ROLES mein naya role (elephant etc.) jodo.
# Civilians: NPC_LOOK mein variant rows, build_npc mein naya style, build_assets.py mein save + manifest ['npc'].
