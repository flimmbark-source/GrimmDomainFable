"""Paints the tiling cloth, leather, metal, hair and skin for the Alchemist.
Run from the repo root: python3 scripts/paint-alchemist.py"""
import math, random
from PIL import Image, ImageDraw, ImageFilter
OUT = 'public/art/dark-wood/'
S = 1024
random.seed(12)

def mix(a, b, t): return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))
def ramp(c, t):
    t = max(0, min(.999, t)) * (len(c) - 1); i = int(t); return mix(c[i], c[i + 1], t - i)

def stroke(d, x, y, a, length, w, col, bend=0.0):
    """One tapered brush mark, repeated at the edges so the texture tiles."""
    n = 8; mid = []
    cx, cy, ca = x, y, a
    for _ in range(n + 1):
        mid.append((cx, cy, ca)); cx += math.cos(ca) * length / n; cy += math.sin(ca) * length / n; ca += bend / n
    up, dn = [], []
    for i, (px, py, pa) in enumerate(mid):
        k = w * math.sin(math.pi * (0.08 + 0.88 * i / n)) ** .7
        up.append((px - math.sin(pa) * k, py + math.cos(pa) * k)); dn.append((px + math.sin(pa) * k, py - math.cos(pa) * k))
    for ox in (-S, 0, S):
        for oy in (-S, 0, S):
            d.polygon([(p[0] + ox, p[1] + oy) for p in up + dn[::-1]], fill=col)

def canvas(name, pal, layers, extra=None):
    im = Image.new('RGB', (S, S), pal[1]); d = ImageDraw.Draw(im, 'RGBA')
    for count, angle, spread, lo, hi, wlo, whi, tlo, thi, alpha in layers:
        for _ in range(count):
            x, y = random.random() * S, random.random() * S
            fold = .5 + .5 * math.sin(x / S * math.tau * 4 + .8 * math.sin(y / S * math.tau))
            t = tlo + (thi - tlo) * (fold * .6 + random.random() * .4)
            stroke(d, x, y, angle + random.uniform(-spread, spread), random.uniform(lo, hi), random.uniform(wlo, whi), ramp(pal, t) + (alpha,), random.uniform(-.5, .5) * spread)
    if extra: extra(d)
    im.filter(ImageFilter.GaussianBlur(.8)).resize((512, 512), Image.LANCZOS).save(OUT + name + '.webp', quality=84)

V = math.pi / 2
def patches(d):
    for x, y, w, h, c in ((170, 620, 190, 170, (150, 116, 52)), (640, 300, 160, 200, (74, 104, 74)), (780, 760, 170, 140, (128, 62, 70))):
        pts = [(x, y + 8), (x + w, y - 6), (x + w - 8, y + h), (x + 10, y + h + 8)]
        d.polygon([(p[0] + 6, p[1] + 8) for p in pts], fill=(24, 12, 36, 150)); d.polygon(pts, fill=c + (255,))
        for _ in range(40): stroke(d, x + random.uniform(20, w - 20), y + random.uniform(10, h - 50), V + random.uniform(-.2, .2), 40, 5, mix(c, (240, 220, 160), random.uniform(0, .35)) + (120,))
        for i in range(7):
            for px, py in ((x + w * i / 6, y), (x + w * i / 6, y + h)): d.line([(px, py - 11), (px + 3, py + 13)], fill=(226, 208, 160, 255), width=6)
            for px, py in ((x + 4, y + h * i / 6), (x + w - 4, y + h * i / 6)): d.line([(px - 11, py), (px + 13, py + 3)], fill=(226, 208, 160, 255), width=6)

canvas('robe', [(38, 18, 58), (74, 38, 104), (112, 62, 142), (156, 100, 178), (204, 158, 206)],
       [(260, V, .15, 160, 380, 18, 44, 0, .7, 150), (420, V, .12, 90, 260, 5, 15, .1, .95, 170), (130, V, .1, 120, 300, 3, 6, .7, 1, 150)], patches)
canvas('leather', [(38, 22, 18), (82, 48, 32), (128, 78, 46), (172, 116, 70), (214, 164, 108)],
       [(420, .3, 1.2, 60, 170, 14, 34, 0, .7, 130), (520, .5, 1.5, 24, 80, 4, 10, .1, .9, 150), (90, .2, .5, 60, 160, 2, 4, .8, 1, 170), (60, .8, .5, 60, 140, 2, 5, 0, .1, 170)])
canvas('brass', [(62, 34, 18), (128, 78, 28), (190, 130, 44), (232, 184, 84), (255, 236, 170)],
       [(240, V, .1, 160, 420, 14, 38, 0, .8, 150), (240, V, .08, 100, 300, 3, 10, .2, 1, 180), (150, .4, 1.4, 14, 40, 4, 9, 0, .2, 120)])
canvas('hair', [(92, 30, 14), (156, 58, 20), (210, 92, 30), (240, 142, 54), (255, 202, 116)],
       [(260, V, .15, 220, 460, 14, 30, 0, .8, 200), (460, V, .12, 160, 400, 4, 11, .1, 1, 200)])
canvas('skin', [(150, 84, 68), (198, 126, 96), (226, 160, 122), (242, 190, 150), (252, 218, 184)],
       [(300, .5, 1.5, 80, 220, 26, 60, .2, .8, 70), (240, .9, 1.5, 30, 90, 6, 16, .3, .95, 60)])
# Neutral hide: tinted per part, so every enemy shares one texture and one material.
canvas('hide', [(70, 66, 74), (124, 120, 126), (170, 166, 166), (212, 208, 200), (246, 242, 230)],
       [(380, .9, 1.4, 60, 180, 14, 34, .1, .8, 130), (420, V, .7, 40, 140, 4, 11, .1, 1, 150), (70, .3, 1.0, 40, 120, 3, 6, 0, .1, 170), (70, .3, 1.0, 40, 120, 2, 4, .85, 1, 170)])
