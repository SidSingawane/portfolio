"""
Makes the About section's particle scene from the cyclist reference picture
(scripts/sources/about-cyclist-reference.png: white dots on dark grey).

The site's sampler (src/particles/imageShape.js) puts dots where a picture is
opaque (density ~ alpha ^ alphaPower) and colours each from its pixel. So this
turns the reference into DENSITY + COLOUR:
  - density: how bright the reference is round each pixel, above its
    background (lightly blurred, so its dots become a smooth density the
    site's own dots are drawn from),
  - colour: the site's three dot colours — ice white, teal, blue — mixed
    everywhere, leaning white where the reference is densest.

Needs numpy + Pillow. Run from anywhere:
    python3 scripts/make-about-cyclist.py               # writes public/assets/about-cyclist.webp
    python3 scripts/make-about-cyclist.py --preview DIR # …plus a preview of the picture
(scripts/paint-about-cyclist.py is the earlier hand-drawn version of this scene.)
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent
SRC = ROOT / 'sources' / 'about-cyclist-reference.png'
OUT = ROOT.parent / 'public' / 'assets' / 'about-cyclist.webp'

CROP = (170, 200, 700, 790)      # the cyclist and its dust in the reference (left, top, right, bottom)
SCALE = 1.8                      # enlarged, so the density has room for the site's dots

WHITE = np.array([0.80, 0.88, 0.95])
TEAL = np.array([0.12, 0.44, 0.68])
BLUE = np.array([0.17, 0.34, 0.84])

rng = np.random.default_rng(7)
src = Image.open(SRC).convert('L').crop(CROP)
src = src.resize((int(src.width * SCALE), int(src.height * SCALE)), Image.LANCZOS)
lum = np.asarray(src, dtype=np.float64) / 255
bg = np.median(lum)                                              # the flat dark background
dots = np.clip((lum - bg - 0.04) / (1 - bg), 0, 1)
dens = np.asarray(Image.fromarray((dots * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.5)), dtype=np.float64) / 255
dens = np.clip(dens / np.percentile(dens[dens > 0.02], 99.5), 0, 1)
H, W = dens.shape
ys, xs = np.mgrid[0:H, 0:W]
# a soft frame, so nothing ends at the crop's edge
dens *= np.clip(np.minimum.reduce([xs, W - 1 - xs, ys, H - 1 - ys]) / (0.05 * W), 0, 1)
# (the site reads this with alphaPower 4.5 — config.models.cyclist — so the figure is far denser than the faintest dust)
A = np.clip(0.3 + 0.7 * dens, 0, 1) * (dens > 0.03)

pick = rng.random((H, W))
p_white = 0.40 + 0.42 * dens
col = np.where((pick < p_white)[..., None], WHITE, np.where((pick < p_white + (1 - p_white) * 0.55)[..., None], TEAL, BLUE))
col = col * (0.78 + 0.22 * np.round(dens[..., None] * 4) / 4)
A = np.round(A * 32) / 32
A[A < 0.28] = 0
col = np.clip(col, 0, 1) * (A[..., None] > 0)
Image.fromarray((np.dstack([col, A]) * 255 + 0.5).astype(np.uint8), 'RGBA').save(OUT, 'WEBP', lossless=True, quality=100, method=6)
print(f'{OUT.name} {W}x{H} ({OUT.stat().st_size // 1024} KB)')
if '--preview' in sys.argv:
    out_dir = Path(sys.argv[sys.argv.index('--preview') + 1]); out_dir.mkdir(parents=True, exist_ok=True)
    w = np.where(A >= 0.3, A ** 3, 0); r2 = np.random.default_rng(3)
    idx = r2.choice(w.size, size=20000, p=(w / w.sum()).ravel()); sim = np.zeros((H, W, 3)); yy, xx = np.unravel_index(idx, A.shape)
    for oy in (0, 1):
        for ox in (0, 1):
            np.add.at(sim, (np.minimum(yy + oy, H - 1), np.minimum(xx + ox, W - 1)), np.clip(col[yy, xx] * 1.7, 0, 1))
    Image.fromarray((np.clip(sim, 0, 1) * 255).astype(np.uint8)).save(out_dir / 'cyclist-preview.png')
