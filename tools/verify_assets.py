"""
verify_assets.py  --  Phase 8 asset audit: zero missing frames + direction count (16D/8D) + battle GPU texture budget table.

KYA KARTA HAI:
  1) check_sprites.check_sheet se har civ ki units / cmd / special sheet ka har frame check (khaali frame = FAIL), sheet side <= 2048.
  2) Directions: foot soldiers (infantry, ranged) = 8 rows (8D). Cavalry (heavy cav + horse archer, ek hi cav row set) = 9 rows (16D, mirror),
     commander = 9 rows/16 dirs, special (elephant/chariot/camel) = 9 rows/16 dirs. Galat = FAIL.
  3) Specials maujood: indian+persian = elephant, egyptian = chariot, arab = camel (sheet file bhi disk par).
  4) Battle GPU table (w*h*4): ground RenderTexture + props + 4 civs (worst case = sabse bhaari 4 civs) + clan flag. Target <= 40 MB. Exit 1 agar kuch fail.
KAISE KAAM KARTA HAI: src/core/manifest.js (build_assets.py output) padhta hai; sizes PNG header se (Pillow). Ground RT formula BattleScene._bakeGround jaisa.
KAISE CHALAYEIN: `python tools/verify_assets.py`
"""
import os, sys
from PIL import Image
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from check_sprites import load_manifest, check_sheet, ROOT, MAX_SIDE

BUDGET_MB = 40.0                       # ek battle ka GPU texture target (CLAUDE.md) -- yeh badlo to pass/fail limit badlegi
MAP_N, TILE_W, TILE_H, ISO_OY = 44, 64, 32, 96   # BattleScene ground RT = (N*64+128) x (oy + N*32 + 64); map size badla to yahan bhi
SPECIAL_EXPECT = {'indian': 'elephant', 'persian': 'elephant', 'egyptian': 'chariot', 'arab': 'camel'}
PROPS = ['grass_0', 'grass_1', 'grass_2', 'grass_3', 'grass_flower_0', 'grass_flower_1', 'grass_flower_2', 'dirt_0', 'dirt_1', 'dirt_2',
         'cobble_0', 'cobble_1', 'tree_0', 'tree_1', 'bush', 'wall_x', 'wall_y']   # BattleScene.preload jaisi list
MB = 1048576.0


def img_bytes(M, key):
    e = M['images'].get(key)
    if not e: return 0, None
    w, h = Image.open(os.path.join(ROOT, e['path'])).size
    return w * h * 4, (w, h)


def main():
    M = load_manifest(); bad = []; frames = 0; per_civ = {}
    print(f"{'civ':9s} {'units (rows inf/rng/cav)':28s} {'cmd':10s} {'special':18s} GPU MB")
    for civ, cv in M['civs'].items():
        u = cv['units']; R = u['rows']; rows = sum(v[1] for v in R.values())
        b, m1, f = check_sheet(u['path'], u['frameW'], u['frameH'], u['cols'], rows, civ + ' units'); bad += b; frames += f
        if R['infantry'][1] != 8 or R['ranged'][1] != 8: bad.append(f'{civ}: foot soldiers must be 8D (rows {R["infantry"][1]}/{R["ranged"][1]})')
        if R['cavalry'][1] != 9 or R['cavalry'][2] != 16: bad.append(f'{civ}: cavalry must be 16D (9 mirrored rows), got {R["cavalry"]}')
        c = cv['cmd']; b, m2, f = check_sheet(c['path'], c['frameW'], c['frameH'], c['cols'], c['rows'], civ + ' cmd'); bad += b; frames += f
        if c['rows'] != 9 or c.get('dirs') != 16: bad.append(f'{civ}: commander must be 16D')
        m3 = 0; sp = '-'
        if 'special' in cv:
            s = cv['special']; b, m3, f = check_sheet(s['path'], s['frameW'], s['frameH'], s['cols'], s['rows'], civ + ' special'); bad += b; frames += f; sp = f"{s['kind']} {s['rows']}r/{s.get('dirs')}D"
            if s['rows'] != 9 or s.get('dirs') != 16: bad.append(f'{civ}: special must be 16D')
        if civ in SPECIAL_EXPECT and (('special' not in cv) or cv['special']['kind'] != SPECIAL_EXPECT[civ]): bad.append(f'{civ}: expected {SPECIAL_EXPECT[civ]} sheet')
        kb, _ = img_bytes(M, 'keep_' + civ); tb, _ = img_bytes(M, 'tower_' + civ)
        per_civ[civ] = m1 + m2 + m3 + kb + tb
        print(f"{civ:9s} {u['path'].split('/')[-1] + ' ' + str(R['infantry'][1]) + '/' + str(R['ranged'][1]) + '/' + str(R['cavalry'][1]):28s} {str(c['rows']) + 'r/16D':10s} {sp:18s} {per_civ[civ] / MB:.2f}")
    # ---- battle GPU table (worst case 4 civs) ----
    gw, gh = MAP_N * TILE_W + 128, ISO_OY + MAP_N * TILE_H + 64
    ground = gw * gh * 4; props = sum(img_bytes(M, k)[0] for k in PROPS); flag = 24 * 32 * 4
    worst = sorted(per_civ.items(), key=lambda kv: -kv[1])[:4]; civs4 = sum(v for _, v in worst)
    total = ground + props + civs4 + flag
    print('\nBATTLE GPU TEXTURES (w*h*4, worst case 4 civs = ' + ', '.join(k for k, _ in worst) + ')')
    print(f"  ground RenderTexture {gw}x{gh}   {ground / MB:6.2f} MB" + ('   (RT framebuffer, PNG sheet nahi; side > 2048)' if max(gw, gh) > MAX_SIDE else ''))
    print(f"  props ({len(PROPS)} images)            {props / MB:6.2f} MB")
    print(f"  4 civs units+cmd+special+keep+tower {civs4 / MB:6.2f} MB")
    print(f"  clan flag 24x32                  {flag / MB:6.2f} MB")
    print(f"  TOTAL                            {total / MB:6.2f} MB  (budget {BUDGET_MB:.0f} MB) {'OK' if total / MB <= BUDGET_MB else 'FAIL'}")
    if total / MB > BUDGET_MB: bad.append(f'battle GPU {total / MB:.1f} MB > {BUDGET_MB} MB')
    print(f'\nframes checked: {frames} | problems: {len(bad)}')
    for x in bad[:40]: print('  BAD', x)
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
# end of verify_assets.py -- budget BUDGET_MB, map size MAP_N upar. Naya sheet/role = direction rule + check_sheet call yahan jodo.
