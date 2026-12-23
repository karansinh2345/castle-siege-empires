"""
register-strips.py -- future 8-direction soldier strips ko atlas JSON + manifest mein AUTO-REGISTER karta hai (BattleScene turant use kar leta hai).

KYA KARTA HAI: assets/raw/strips/<unit>/<anim>_<DIR>.png (har file = ek horizontal strip, N barabar frames) ko kaat'ta hai, (optional) olive background hataata hai,
  game-scale tak chhota karta hai, ek atlas assets/atlases/strips_<unit>.png/.json mein pack karta hai (frame naam '<unit>/<anim>/<DIR>/<i>')
  aur src/core/atlas-manifest.js mein `strips[unit][anim][DIR] = {sheet, prefix, n}` + `strips_<unit>` entry likhta hai.
  Runtime: GKAtlas.resolveDir(unit, anim, dir8, i) -> exact angle, na mile to MIRROR (SE<->SW, E<->W, NE<->NW; scaleX flip), na mile to null => purana voxel sprite (koi broken/floating frame nahi).
NAMING:   unit = '<civ>_<role>' (e.g. spanish_inf, roman_rng, english_cav) | anim = idle / walk / attack / hit / defeat | DIR = S SE E NE N NW W SW (kam bhi ho sakte hain)
KAISE:    python tools/register-strips.py                       (assets/raw/strips ke sab units)
          python tools/register-strips.py --unit spanish_inf --scale 0.42 --frames 4
          python tools/register-strips.py --selftest            (synthetic strip banake pura flow check karta hai, repo ko chhue bina)
Strip frame width: --fw (default = strip ki height, yaani square frames) ya --frames N (width/N). Output deterministic.
"""
import os, sys, json, re, argparse, tempfile, shutil, importlib.util
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIRS = ['S', 'SE', 'E', 'NE', 'N', 'NW', 'W', 'SW']
spec = importlib.util.spec_from_file_location('ba', os.path.join(ROOT, 'tools', 'build-atlases.py')); ba = importlib.util.module_from_spec(spec); spec.loader.exec_module(ba)   # key_background + pack reuse


def to_rgba(im):
    """Alpha wali PNG ko jaise hai waise; RGB (olive bg) ko build-atlases ke background-key se transparent."""
    if im.mode == 'RGBA' and np.array(im)[..., 3].min() < 250: return im
    rgb = np.array(im.convert('RGB')); bg, k, bgish, reach = ba.key_background(rgb); return Image.fromarray(ba.to_rgba(rgb, k, bgish, reach), 'RGBA')


def build(unit, src_dir, out_dir, scale, frames, fw, manifest):
    sprites, strips = [], {}
    pat = re.compile(r'^([a-z]+)_(S|SE|E|NE|N|NW|W|SW)\.png$')
    for fn in sorted(os.listdir(src_dir)):
        m = pat.match(fn)
        if not m: print('  skip (naam galat):', fn); continue
        anim, d = m.group(1), m.group(2); im = to_rgba(Image.open(os.path.join(src_dir, fn)))
        w = fw or (im.width // frames if frames else im.height); n = max(1, im.width // w)
        for i in range(n):
            fr = im.crop((i * w, 0, (i + 1) * w, im.height)); bb = fr.getbbox()
            fr = fr.crop(bb) if bb else fr
            fr = fr.resize((max(1, round(fr.width * scale)), max(1, round(fr.height * scale))), Image.LANCZOS)
            sprites.append((f'{unit}/{anim}/{d}/{i}', fr, (w, im.height, bb)))
        strips.setdefault(anim, {})[d] = {'sheet': f'strips_{unit}', 'prefix': f'{unit}/{anim}/{d}/', 'n': n}
    if not sprites: print('  koi strip nahi mili:', src_dir); return
    atlas, pos = ba.pack([(n, im) for n, im, _ in sprites]); os.makedirs(out_dir, exist_ok=True)
    atlas.save(os.path.join(out_dir, f'strips_{unit}.png'), optimize=True); frames_json = {}; fr_m = {}
    for n, im, (sw, sh, bb) in sprites:
        x, y, w, h = pos[n]; ax, ay = ba.pivot_for('foot', im)                                  # paon = anchor
        frames_json[n] = {'frame': {'x': x, 'y': y, 'w': w, 'h': h}, 'rotated': False, 'trimmed': False, 'spriteSourceSize': {'x': 0, 'y': 0, 'w': w, 'h': h},
                          'sourceSize': {'w': w, 'h': h}, 'pivot': {'x': round(ax / w, 4), 'y': round(ay / h, 4)}, 'anchor': [round(ax, 1), round(ay, 1)]}
        fr_m[n] = {'w': w, 'h': h, 'ax': round(ax, 1), 'ay': round(ay, 1), 'x': x, 'y': y}
    json.dump({'frames': frames_json, 'meta': {'image': f'strips_{unit}.png', 'format': 'RGBA8888', 'size': {'w': atlas.width, 'h': atlas.height}, 'scale': '1', 'app': 'tools/register-strips.py'}},
              open(os.path.join(out_dir, f'strips_{unit}.json'), 'w'), indent=1)
    manifest.setdefault('strips', {})[unit] = strips
    manifest[f'strips_{unit}'] = {'json': f'assets/atlases/strips_{unit}.json', 'image': f'assets/atlases/strips_{unit}.png', 'size': [atlas.width, atlas.height], 'frames': fr_m}
    print(f'  {unit}: {len(sprites)} frames, anims {sorted(strips)}')


CHECK_UNITS = ['english_inf', 'english_rng', 'english_cav', 'roman_inf', 'roman_rng', 'roman_cav']      # abhi ka target roster (next: persian_*, arab_*)
CHECK_FILES = [(a, d) for a in ('walk', 'attack') for d in ('S', 'SE', 'E', 'NE', 'N')]                    # walk 4 frames, attack 3 frames; W-side mirror automatic


def check(base):
    """Checklist: har unit folder + zaroori strip files (present / missing). Kuch bhi likhta/badalta nahi. exit 0 hamesha (missing = info, error nahi)."""
    tot = miss = 0
    for u in CHECK_UNITS:
        d = os.path.join(base, u); have = set(os.listdir(d)) if os.path.isdir(d) else set()
        gone = [f'{a}_{x}.png' for a, x in CHECK_FILES if f'{a}_{x}.png' not in have]; tot += len(CHECK_FILES); miss += len(gone)
        print(f"  {u:12s} folder={'OK' if os.path.isdir(d) else 'MISSING'}  files {len(CHECK_FILES) - len(gone)}/{len(CHECK_FILES)}" + (f"  missing: {', '.join(gone[:3])}{' ...' if len(gone) > 3 else ''}" if gone else ''))
    print(f'strips checklist: {tot - miss}/{tot} present' + ('  (art baaki: voxel fallback chal raha hai)' if miss else '  -> ab register karo'))


def load_manifest(path):
    return json.loads(open(path, encoding='utf-8').read().split('=', 1)[1].rsplit(';', 1)[0]) if os.path.exists(path) else {}


def save_manifest(path, man):
    open(path, 'w', encoding='utf-8').write('// AUTO-GENERATED by tools/build-atlases.py + tools/register-strips.py -- haath se edit mat karo.\nwindow.ATLAS_MANIFEST = ' + json.dumps(man, indent=1) + ';\n')


def selftest():
    """Synthetic strip (2 frames, 2 directions: S aur SE, sirf walk) -> register -> manifest check. Temp dir mein, repo nahi chhoota."""
    tmp = tempfile.mkdtemp(); raw = os.path.join(tmp, 'raw', 'test_inf'); os.makedirs(raw); out = os.path.join(tmp, 'atlases')
    for d, col in (('S', (200, 40, 40, 255)), ('SE', (40, 40, 200, 255))):
        im = Image.new('RGBA', (96, 48), (0, 0, 0, 0))
        for i in range(2): px = Image.new('RGBA', (20, 40), col); im.alpha_composite(px, (i * 48 + 14, 4))
        im.save(os.path.join(raw, f'walk_{d}.png'))
    man = {}; build('test_inf', raw, out, 0.5, 0, 48, man)
    ok = man['strips']['test_inf']['walk']['S']['n'] == 2 and 'test_inf/walk/SE/1' in man['strips_test_inf']['frames'] and os.path.exists(os.path.join(out, 'strips_test_inf.png'))
    shutil.rmtree(tmp); print('selftest', 'OK' if ok else 'FAIL'); return 0 if ok else 1


if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('--unit'); ap.add_argument('--scale', type=float, default=0.42); ap.add_argument('--frames', type=int, default=0); ap.add_argument('--fw', type=int, default=0)
    ap.add_argument('--selftest', action='store_true'); ap.add_argument('--check', action='store_true'); a = ap.parse_args()
    if a.selftest: sys.exit(selftest())
    if a.check: check(os.path.join(ROOT, 'assets', 'raw', 'strips')); sys.exit(0)
    base = os.path.join(ROOT, 'assets', 'raw', 'strips'); mp = os.path.join(ROOT, 'src', 'core', 'atlas-manifest.js'); man = load_manifest(mp)
    units = [a.unit] if a.unit else (sorted(d for d in os.listdir(base) if os.path.isdir(os.path.join(base, d))) if os.path.isdir(base) else [])
    if not units: print('assets/raw/strips/<unit>/<anim>_<DIR>.png rakho (docs: is file ka header).'); sys.exit(0)
    before = json.dumps(man, sort_keys=True)
    for u in units: build(u, os.path.join(base, u), os.path.join(ROOT, 'assets', 'atlases'), a.scale, a.frames, a.fw, man)
    if json.dumps(man, sort_keys=True) == before: print('kuch register nahi hua (strips nahi mili) -- manifest untouched, voxel fallback chalu.'); sys.exit(0)
    save_manifest(mp, man); print('atlas-manifest.js updated. Phir: python tools/build_pwa.py')
# end of register-strips.py -- 16-direction sheets aaye to har doosra angle lo (0,2,4..) ya GKAtlas.DIRS/MIRROR badlo.
