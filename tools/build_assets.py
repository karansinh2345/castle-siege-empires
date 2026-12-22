"""
build_assets.py  --  saare game assets GameKnox/assets/ mein generate karta hai

KYA KARTA HAI: knight.py (Pelayo sheets) + world.py (tiles, walls, tower, houses, banner, trees)
chalake PNG files folder-wise save karta hai aur src/core/manifest.js likhta hai
(har sprite ka size + anchor, jise Phaser game padhta hai).
KAISE CHALAYEIN: python build_assets.py <GameKnox folder path>
"""
import os, sys, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import knight, world

ROOT = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # default = project root (tools/ ka parent)
MAN = {'sheets': {}, 'images': {}}


def save(img, rel):
    p = os.path.join(ROOT, 'assets', rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    img.save(p)
    return 'assets/' + rel.replace('\\', '/')


def save_sprite(name, rel, res):
    img, (ox, oy) = res
    MAN['images'][name] = {'path': save(img, rel), 'w': img.width, 'h': img.height, 'ox': int(ox), 'oy': int(oy)}


# ---- Pelayo ----
idle = knight.make_sheet(knight.pose_idle, 4)
walk = knight.make_sheet(knight.pose_walk, 8)
for name, im, n in (('pelayo_idle', idle, 4), ('pelayo_walk', walk, 8)):
    MAN['sheets'][name] = {'path': save(im, f'characters/pelayo/spritesheets/{name}.png'), 'frameW': knight.FRAME_W,
                           'frameH': knight.FRAME_H, 'frames': n, 'anchorX': knight.ANCHOR_X, 'anchorY': knight.ANCHOR_Y,
                           'dirs': knight.DIR_NAMES}

# ---- ground tiles ----
tiles = {'grass': [], 'grass_flower': [], 'dirt': [], 'cobble': []}
for i in range(4):
    n = f'grass_{i}'; MAN['images'][n] = {'path': save(world.grass_tile(100 + i * 7, 0), f'tiles/grass/{n}.png'), 'w': 64, 'h': 32, 'ox': 32, 'oy': 16}; tiles['grass'].append(n)
for i in range(3):
    n = f'grass_flower_{i}'; MAN['images'][n] = {'path': save(world.grass_tile(200 + i * 13, 4 + i), f'tiles/grass/{n}.png'), 'w': 64, 'h': 32, 'ox': 32, 'oy': 16}; tiles['grass_flower'].append(n)
for i in range(3):
    n = f'dirt_{i}'; MAN['images'][n] = {'path': save(world.dirt_tile(300 + i * 11), f'tiles/dirt_road/{n}.png'), 'w': 64, 'h': 32, 'ox': 32, 'oy': 16}; tiles['dirt'].append(n)
for i in range(2):
    n = f'cobble_{i}'; MAN['images'][n] = {'path': save(world.cobble_tile(400 + i * 5), f'tiles/cobblestone/{n}.png'), 'w': 64, 'h': 32, 'ox': 32, 'oy': 16}; tiles['cobble'].append(n)
MAN['tiles'] = tiles

# ---- structures (anchor = ground centre of footprint) ----
save_sprite('wall_x', 'buildings/common/walls/wall_x.png', world.wall_sprite('x'))
save_sprite('wall_y', 'buildings/common/walls/wall_y.png', world.wall_sprite('y'))
save_sprite('tower', 'buildings/common/towers/tower_banner.png', world.tower_sprite(True))
save_sprite('house_red', 'buildings/common/houses/house_red.png', world.house_sprite((176, 64, 44)))
save_sprite('house_slate', 'buildings/common/houses/house_slate.png', world.house_sprite((96, 108, 128), chimney=True))
# ---- props ----
save_sprite('banner', 'props/banners/banner_red_cross.png', world.banner_prop())
# ---- civilization banners (colours = data/civilizations-data.json palette se) ----
CIV_BANNERS = {   # civ: (cloth, border, emblem, motif)  -> badlo to banner ka rang/chinh badal jayega
    'indian':   ('#8B1E3F', '#C9A227', '#F2E9D8', 'lotus'),
    'arab':     ('#1F6F5C', '#D4AF37', '#F4ECD8', 'crescent'),
    'japanese': ('#B3273B', '#1C1C1E', '#EDE6D6', 'mon'),
    'roman':    ('#7A1F1F', '#D9C79E', '#D9C79E', 'eagle'),
    'english':  ('#2B4C7E', '#B08D57', '#EDEDED', 'bow'),
    'spanish':  ('#A6192E', '#F1C40F', '#F1C40F', 'sunburst'),
    'egyptian': ('#1B4D3E', '#C89B3C', '#E8DCC0', 'ankh'),
    'persian':  ('#5B2A86', '#D4AF37', '#EDE7DA', 'wingedsun'),
}
for civ, (bg, bd, em, kind) in CIV_BANNERS.items():
    save_sprite('banner_' + civ, f'props/banners/banner_{civ}.png', world.civ_banner(world.hexc(bg), world.hexc(bd), world.hexc(em), kind))
save_sprite('tree_0', 'props/trees/tree_0.png', world.tree_sprite(3))
save_sprite('tree_1', 'props/trees/tree_1.png', world.tree_sprite(9))
save_sprite('bush', 'props/trees/bush.png', world.tree_sprite(5, bush=True))

# ---- OPEN WORLD (explore mode): jungle trees, farm/forest tiles, stalls, well, haystack, civ-style houses, civilian NPC sheets ----
import world_open, units
save_sprite('tree_2', 'props/trees/tree_2.png', world.tree_sprite(14))
save_sprite('tree_3', 'props/trees/tree_3.png', world.tree_sprite(27))
for i in range(3):                                                                # kheti: gehun / sabzi / jotti mitti
    n = f'farm_{i}'; MAN['images'][n] = {'path': save(world_open.farm_tile(500 + i * 17, i), f'tiles/farm/{n}.png'), 'w': 64, 'h': 32, 'ox': 32, 'oy': 16}
tiles['farm'] = ['farm_0', 'farm_1', 'farm_2']
for i in range(2):                                                                # jungle ka zameen
    n = f'forest_{i}'; MAN['images'][n] = {'path': save(world_open.forest_tile(600 + i * 9), f'tiles/forest/{n}.png'), 'w': 64, 'h': 32, 'ox': 32, 'oy': 16}
tiles['forest'] = ['forest_0', 'forest_1']
for i in range(3): save_sprite(f'stall_{i}', f'props/market/stall_{i}.png', world_open.stall_prop(i))
save_sprite('well', 'props/village/well.png', world_open.well_prop())
save_sprite('haystack', 'props/village/haystack.png', world_open.haystack_prop())
for civ in world_open.CIV_HOUSE:                                                  # house_<civ>_0/1 -- game sirf chune hue civs ke load karta hai
    for v in range(2): save_sprite(f'house_{civ}_{v}', f'buildings/{civ}/houses/house_{civ}_{v}.png', world_open.civ_house_sprite(civ, v))
MAN['npc'] = {'frameW': units.FW, 'frameH': units.FH, 'anchorX': units.AX, 'anchorY': units.AY, 'cols': units.NPC_COLS, 'walk': units.WALK_N, 'act': units.NPC_ACT_N,
              'styles': units.NPC_STYLES, 'variants': units.NPC_VARIANTS, 'sheets': {}}
for st in units.NPC_STYLES:                                                       # npc_<style>_<variant>: 336x384 each (~0.5 MB GPU)
    for v in range(units.NPC_VARIANTS):
        MAN['npc']['sheets'][f'npc_{st}_{v}'] = save(units.npc_sheet(st, v), f'characters/npc/npc_{st}_{v}.png')
print('open-world assets built')


# ---- battle mode: per-civ soldier sheets, commander sheets, SPECIAL sheets (elephant/chariot/camel), civ towers + keeps ----
# 16D UPGRADE (Phase 7): cavalry rows + commander + special = 9 rows (S..N via E), W side = mirror (flipX) -> 16 dirs, memory ~8D jaisi.
# Manifest mein 'rows' (role -> [startRow, nRows, dirs]) + 'dirs' likhe jaate hain; BattleScene inhi se frame nikalta hai (hardcode nahi).
import units, units_special
MAN['civs'] = {}
for civ, (bg, bd, em, kind) in CIV_BANNERS.items():
    u = units.soldier_sheet(civ); c = units.commander_sheet(civ)
    up = save(u, f'characters/{civ}/spritesheets/units_{civ}.png'); cp = save(c, f'characters/{civ}/spritesheets/cmd_{civ}.png')
    save_sprite('tower_' + civ, f'buildings/{civ}/core/tower_{civ}.png', world.civ_tower_sprite(world.hexc(bg), world.hexc(bd)))
    save_sprite('keep_' + civ, f'buildings/{civ}/core/keep_{civ}.png', world.keep_sprite(world.hexc(bg), world.hexc(bd)))
    MAN['civs'][civ] = {
        'units': {'path': up, 'frameW': units.FW, 'frameH': units.FH, 'anchorX': units.AX, 'anchorY': units.AY,
                  'cols': units.WALK_N + units.ATK_N, 'walk': units.WALK_N, 'attack': units.ATK_N, 'roles': units.ROLES, 'rows': units.unit_rows()},
        'cmd': {'path': cp, 'frameW': 64, 'frameH': 64, 'anchorX': knight.ANCHOR_X, 'anchorY': knight.ANCHOR_Y, 'cols': 11, 'walk': 8, 'attack': 3, 'rows': len(units.DIRS16_HALF), 'dirs': 16},
        'tower': 'tower_' + civ, 'keep': 'keep_' + civ, 'banner': 'banner_' + civ,
        'style': {k: units.STYLE[civ][k] for k in ('cloth', 'trim', 'emb')}}                # clan banner recolor (runtime) in rangon ko dhoondta hai
    sp = units_special.special_sheet(civ, units.STYLE[civ])
    if sp is not None:                                                                     # sirf indian/persian/egyptian/arab (1.03 MB each)
        spp = save(sp, f'characters/{civ}/spritesheets/special_{civ}.png')
        MAN['civs'][civ]['special'] = {'path': spp, 'kind': units_special.SPECIAL_OF[civ], 'frameW': units_special.SFW, 'frameH': units_special.SFH,
                                       'anchorX': units_special.SAX, 'anchorY': units_special.SAY, 'cols': units_special.WALK_N + units_special.ATK_N,
                                       'walk': units_special.WALK_N, 'attack': units_special.ATK_N, 'rows': len(units_special.DIRS16_HALF), 'dirs': 16}
    print('built', civ)

os.makedirs(os.path.join(ROOT, 'src', 'core'), exist_ok=True)
with open(os.path.join(ROOT, 'src', 'core', 'manifest.js'), 'w') as f:
    f.write('// AUTO-GENERATED by tools/build_assets.py -- haath se edit mat karo.\nwindow.ASSET_MANIFEST = ' + json.dumps(MAN, indent=1) + ';\n')
print('done', len(MAN['images']), 'images,', len(MAN['sheets']), 'sheets')
# end of build_assets.py -- Phase 7: special sheets + 16D rows. Check: `python tools/check_sprites.py` (zero missing frames).
