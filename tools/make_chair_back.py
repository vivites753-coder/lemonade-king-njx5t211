"""The backrest of the cafe chair seen from behind (prop_cafe_chair_r), cut out as a picture of its own.

Somebody sitting on that chair is drawn over the chair (on its seat) and this backrest over them: the board at the
top and the four spindles under it. The seat seen between the spindles is left out, or it would cover the sitter.

    python tools/make_chair_back.py
"""
from PIL import Image

SRC = 'assets/props/prop_cafe_chair_r.webp'
OUT = 'assets/props/prop_cafe_chair_r_back.webp'


def main() -> None:
    im = Image.open(SRC).convert('RGBA')
    assert im.size == (74, 97), f'{SRC} changed size: measure the backrest again'
    out = Image.new('RGBA', im.size, (0, 0, 0, 0))
    for y in range(im.height):
        for x in range(30, im.width):
            r, g, b, a = im.getpixel((x, y))
            if a == 0:
                continue
            # the lower edge of the board and the line where the spindles meet the seat (both fall to the left)
            # (the left end of the board is round: the seat shows under its corner)
            board = min(35.5 - (x - 39) * 0.5, 33 + (x - 29) * 1.2)
            base = 54.5 - (x - 38) * 0.5
            if y <= board:
                out.putpixel((x, y), (r, g, b, a))
            elif y <= base and x >= 35:
                # a spindle is dark grey, the seat behind it is teal: the more teal, the less of the pixel is kept
                teal = max(0, min(1, (g - r - 25) / 60))
                keep = round(a * (1 - teal))
                if keep > 8:
                    out.putpixel((x, y), (r, g, b, keep))
    out.save(OUT, 'WEBP', lossless=True)
    print('wrote', OUT)


if __name__ == '__main__':
    main()
