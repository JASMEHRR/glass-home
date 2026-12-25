"""Draws the laptop version's icons: the Jarvis orb over the night lake, as on the TV's own icon. Needs Pillow.
Run: python laptop/make-icons.py  (writes laptop/web/icon-*.png and laptop/extension/icons/*.png)"""
import math
import os
from PIL import Image, ImageDraw, ImageFilter

here = os.path.dirname(os.path.abspath(__file__))
S = 1024


def icon(points, size, dim):
    scene = Image.open(os.path.join(here, '..', 'assets', 'ui', 'img', 'scene-night.jpg')).convert('RGB')
    w, h = scene.size
    side = int(h * 0.9)
    scene = scene.crop(((w - side) // 2, (h - side) // 2, (w + side) // 2, (h + side) // 2)).resize((S, S), Image.LANCZOS)
    scene = Image.blend(scene, Image.new('RGB', (S, S), (2, 4, 10)), dim)
    orb = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(orb)
    for i in range(points):  # an even sphere of dots, turned a little towards us
        y = 1 - 2 * (i + 0.5) / points
        r = math.sqrt(1 - y * y)
        a = i * math.pi * (3 - math.sqrt(5)) + 0.6
        x, z = r * math.cos(a), r * math.sin(a)
        y, z = y * math.cos(.35) - z * math.sin(.35), y * math.sin(.35) + z * math.cos(.35)
        near = (z + 1) / 2
        k = S * 0.37
        cx, cy, q = S / 2 + x * k, S / 2 + y * k, S * size * (0.45 + 0.75 * near)
        d.ellipse((cx - q, cy - q, cx + q, cy + q), fill=(140, 245, 222, int(70 + 185 * near)))
    glow = orb.filter(ImageFilter.GaussianBlur(S * 0.022))
    out = scene.convert('RGBA')
    out.alpha_composite(glow)
    out.alpha_composite(orb)
    return out.convert('RGB')


def rounded(im, size, radius):
    im = im.resize((size * 4, size * 4), Image.LANCZOS)
    m = Image.new('L', im.size, 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, size * 4 - 1, size * 4 - 1), radius * 4, fill=255)
    out = im.convert('RGBA')
    out.putalpha(m)
    return out.resize((size, size), Image.LANCZOS)


big, small = icon(84, 0.0125, .35), icon(22, 0.034, .6)
os.makedirs(os.path.join(here, 'extension', 'icons'), exist_ok=True)
for n in (192, 512):
    big.resize((n, n), Image.LANCZOS).save(os.path.join(here, 'web', f'icon-{n}.png'), optimize=True)
rounded(big, 128, 28).save(os.path.join(here, 'extension', 'icons', '128.png'), optimize=True)
rounded(icon(34, 0.024, .5), 48, 11).save(os.path.join(here, 'extension', 'icons', '48.png'), optimize=True)
rounded(small, 16, 4).save(os.path.join(here, 'extension', 'icons', '16.png'), optimize=True)
print('icons done')
