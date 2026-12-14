"""Cuts sheet 29b (customers sitting on the store's chair, seen from behind) into char_<name>_sit_chair_back pictures.

The generator did not keep to the grid: some people came out twice, some only turned the other way. So the figures are
found on the sheet one by one (empty magenta rows and columns between them), PICK says which figure is which person,
and a figure that faces the wrong way is mirrored. The right way is the way of the chair prop_cafe_chair_r: its
backrest at the lower right, the person looking to the upper left.

It also measures the chair in every picture (its turquoise seat and backrest) and prints the size and the anchor for
src/render/spriteMeta.ts, so that the chair of the picture stands exactly where prop_cafe_chair_r stands. The size is
for the chair at the full size of its picture (44 world px); spriteMeta.ts multiplies all of them, and the chairs, by
CAFE_CHAIR (the generator drew the people big for that chair).

    python tools/cut_sit_chair.py art/sheets/sheet_29b_sitting_chair.jpg
"""
import os
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from edgefix import crisp, matte  # noqa: E402

# figure number on the sheet (left to right, top to bottom) -> person, mirrored?
PICK = {
    0: ('kid_a', False),
    1: ('kid_b', False),
    2: ('kid_c', False),
    3: ('adult_a', True),  # the only one of him faces the upper right
    4: ('adult_b', False),
    6: ('adult_c', False),
    8: ('granny_a', False),
    10: ('granny_b', False),
    11: ('sport_a', False),
    14: ('sport_b', False),
    16: ('tourist_a', False),
    18: ('tourist_b', False),
}
CHAIR = 'assets/props/prop_cafe_chair_r.webp'
# prop_cafe_chair_r in spriteMeta.ts at the full size of its picture (before CAFE_CHAIR), anchored at this share of it
CHAIR_H, CHAIR_ANCHOR = 44, (0.46, 0.77)
PAD = 6


def runs(v, gap):
    out, start, last = [], None, None
    for i, x in enumerate(v):
        if x:
            if start is None:
                start = i
            last = i
        elif start is not None and i - last > gap:
            out.append((start, last))
            start = None
    if start is not None:
        out.append((start, last))
    return out


def figures(fg):
    """Boxes (x0, y0, x1, y1) of the figures, in reading order."""
    boxes = []
    for y0, y1 in runs(fg.sum(1) > 3, 8):
        if y1 - y0 < 40:
            continue
        for x0, x1 in runs(fg[y0:y1 + 1].sum(0) > 2, 6):
            if x1 - x0 > 20:
                boxes.append((x0, y0, x1 + 1, y1 + 1))
    return boxes


def teal(rgba, below=0.0):
    """The chair's turquoise (seat and backrest); `below`: only under this share of the height (a turquoise top is
    higher than the chair)."""
    r, g, b, a = [rgba[..., i].astype(int) for i in range(4)]
    m = (a > 128) & (g > 140) & (b > 130) & (r < 140) & (g - r > 50)
    m[: int(m.shape[0] * below)] = False
    return m


def chair_box(rgba, below=0.0):
    ys, xs = np.where(teal(rgba, below))
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def main() -> None:
    src = sys.argv[1]
    im = np.asarray(Image.open(src).convert('RGB')).astype(np.float32)
    border = np.concatenate([im[:6].reshape(-1, 3), im[-6:].reshape(-1, 3), im[:, :6].reshape(-1, 3), im[:, -6:].reshape(-1, 3)])
    bg = np.median(border, axis=0)
    m = np.minimum(im[..., 0], im[..., 2]) - im[..., 1]
    m_bg = float(np.minimum(bg[0], bg[2]) - bg[1])
    lo, hi = m_bg * 0.30, m_bg * 0.80
    alpha = np.clip((hi - m) / (hi - lo), 0, 1)
    boxes = figures(alpha > 0.5)
    print(len(boxes), 'figures on the sheet')
    col, alpha = matte(im, bg, alpha)
    alpha = crisp(alpha)
    rgba = np.dstack([col, alpha * 255]).astype(np.uint8)

    # the chair of the game, measured the same way
    ref = np.asarray(Image.open(CHAIR).convert('RGBA'))
    rx0, ry0, rx1, ry1 = chair_box(ref)
    ref_w = rx1 - rx0
    ref_ax = CHAIR_ANCHOR[0] * ref.shape[1]
    ref_ay = CHAIR_ANCHOR[1] * ref.shape[0]
    world_per_px = CHAIR_H / ref.shape[0]

    os.makedirs('art/cut/sit_chair', exist_ok=True)
    for i, (name, mirror) in PICK.items():
        x0, y0, x1, y1 = boxes[i]
        cell = rgba[max(y0 - PAD, 0):y1 + PAD, max(x0 - PAD, 0):x1 + PAD].copy()
        ys, xs = np.where(cell[..., 3] > 12)
        cell = cell[max(ys.min() - PAD, 0):ys.max() + PAD + 1, max(xs.min() - PAD, 0):xs.max() + PAD + 1]
        if mirror:
            cell = cell[:, ::-1].copy()
        out = Image.fromarray(cell, 'RGBA')
        fname = f'char_{name}_sit_chair_back'
        out.save(f'art/cut/sit_chair/{fname}.png')
        out.save(f'assets/chars/{fname}.png')
        # where its chair is, and how big: scaled so the chair is as wide as the game's chair, anchored at the same spot
        cx0, cy0, cx1, cy1 = chair_box(cell, 0.42)
        k = ref_w / (cx1 - cx0)
        ax = (cx0 + (ref_ax - rx0) / k) / cell.shape[1]
        ay = (cy0 + (ref_ay - ry0) / k) / cell.shape[0]
        h = cell.shape[0] * k * world_per_px
        print(f"  {fname}: {{ h: {h:.1f}, anchor: [{ax:.3f}, {ay:.3f}] }},  # chair {cx1 - cx0}px wide, figure {cell.shape[1]}x{cell.shape[0]}")


if __name__ == '__main__':
    main()
