# カード画像の外側の余白を画素で測る。文字と青い面の画素（白いタイルと影は地の色に近いので入らない）の範囲から上下左右の余白を出す。
# 使い方: uv run --with pillow python scripts/card-margins.py <画像の置き場>
import sys, glob, os
from PIL import Image
BG = (0xee, 0xf7, 0xfa); bad = 0
for f in sorted(glob.glob(os.path.join(sys.argv[1], '*.png'))):
    im = Image.open(f).convert('RGB'); w, h = im.size; px = im.load()
    xs = [x for x in range(w) for y in range(0, h, 2) if sum(abs(a - b) for a, b in zip(px[x, y], BG)) > 300]
    ys = [y for y in range(h) for x in range(0, w, 2) if sum(abs(a - b) for a, b in zip(px[x, y], BG)) > 300]
    m = dict(left=min(xs), right=w - 1 - max(xs), top=min(ys), bottom=h - 1 - max(ys))
    # 左下（x<460・y>530）に濃い文字色が無いか：X が題を重ねる場所
    # 白いタイルの上の濃い文字（INK・数字の青）も数える。白文字だけを見ていた頃は白いタイルの文字を見落とした
    # 白い文字は青い面の上にあるものだけ数える（白いタイルの地そのものは文字ではない）
    blue = lambda q: q[0] < 80 and q[2] > 150
    ink = sum(1 for x in range(2, 460) for y in range(531, h)
              if max(px[x, y]) < 140 or (min(px[x, y]) > 245 and (blue(px[x - 2, y]) or blue(px[min(w - 1, x + 2), y]))))
    ok = all(v >= 70 for v in m.values()) and ink == 0
    bad += not ok
    print(('ok ' if ok else 'NG ') + os.path.basename(f), m, '左下の文字', ink)
sys.exit(1 if bad else 0)
