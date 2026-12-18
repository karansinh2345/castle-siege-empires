"""
check_sprites.py  --  sprite atlas verifier: "zero missing frames" + texture memory hisaab

KYA KARTA HAI: src/core/manifest.js padhta hai, har civ ki units / cmd / special sheet kholta hai aur har expected frame
(cols x rows) mein kam se kam MIN_PX opaque pixels hain ya nahi check karta hai. Sheet size <= 2048 px (low-end GPU limit, CLAUDE.md)
aur per-civ GPU memory (w*h*4) bhi print karta hai. Koi frame khaali / sheet bada => exit code 1.
KAISE CHALAYEIN: `python tools/check_sprites.py`  (build_assets.py ke baad).
"""
import json, os, sys
from PIL import Image
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MIN_PX = 40                     # ek frame mein kam se kam itne opaque pixel (yeh badlo to "khaali frame" ki paribhasha badlegi)
MAX_SIDE = 2048                 # low-end Android GPU texture limit


def load_manifest():
    txt = open(os.path.join(ROOT, 'src', 'core', 'manifest.js'), encoding='utf-8').read()
    return json.loads(txt[txt.index('{'):txt.rindex('}') + 1])


def check_sheet(path, fw, fh, cols, rows, label):
    im = Image.open(os.path.join(ROOT, path)).convert('RGBA'); a = np.asarray(im)[..., 3] > 0
    bad = []
    if im.width > MAX_SIDE or im.height > MAX_SIDE: bad.append(f'{label}: sheet {im.width}x{im.height} > {MAX_SIDE}')
    if im.width < fw * cols or im.height < fh * rows: bad.append(f'{label}: sheet {im.width}x{im.height} < {fw * cols}x{fh * rows}')
    for r in range(rows):
        for c in range(cols):
            n = int(a[r * fh:(r + 1) * fh, c * fw:(c + 1) * fw].sum())
            if n < MIN_PX: bad.append(f'{label}: frame row {r} col {c} empty ({n} px)')
    return bad, im.width * im.height * 4, rows * cols


def main():
    M = load_manifest(); bad = []; frames = 0
    for civ, cv in M['civs'].items():
        u = cv['units']; rows = sum(v[1] for v in u['rows'].values())
        b, m1, f = check_sheet(u['path'], u['frameW'], u['frameH'], u['cols'], rows, civ + ' units'); bad += b; frames += f
        c = cv['cmd']; b, m2, f = check_sheet(c['path'], c['frameW'], c['frameH'], c['cols'], c['rows'], civ + ' cmd'); bad += b; frames += f
        m3 = 0
        if 'special' in cv:
            s = cv['special']; b, m3, f = check_sheet(s['path'], s['frameW'], s['frameH'], s['cols'], s['rows'], civ + ' special/' + s['kind']); bad += b; frames += f
        print(f'{civ:9s} units {m1 / 1048576:.2f} MB  cmd {m2 / 1048576:.2f} MB  special {m3 / 1048576:.2f} MB  = {(m1 + m2 + m3) / 1048576:.2f} MB GPU')
    print(f'frames checked: {frames} | missing/empty: {len(bad)}')
    for x in bad[:40]: print('  BAD', x)
    sys.exit(1 if bad else 0)


if __name__ == '__main__':   # Phase 8: verify_assets.py isko import karta hai (import par main na chale)
    main()
# end of check_sprites.py -- MIN_PX / MAX_SIDE upar tune karo. Naya sheet type = main() mein ek check_sheet call.
