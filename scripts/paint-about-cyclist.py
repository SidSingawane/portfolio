"""
Paints the About section's particle scene: a cyclist, head down on a road
bike, seen three-quarters from the front and coming apart into dust behind (RGBA WebP).

Like the other painted scenes (paint-hero-launch.py, paint-contact-handshake.py)
it is a picture made for the site's sampler (src/particles/imageShape.js): dots
go where it is opaque (density ~ alpha ^ alphaPower) and each takes its pixel's
colour. So this paints DENSITY + COLOUR:
  - the rider, drawn here from simple body shapes, dense and lit from the upper left,
  - the bike: two dotted wheels with a few spokes, and the frame as thin lines,
  - dust: dots torn off the rider and the bike, streaming back to the right
    and thinning out with distance,
with every dot ice white, teal or blue, mixed everywhere (lit parts lean white).

Needs numpy + Pillow. Run from anywhere:
    python3 scripts/paint-about-cyclist.py               # writes public/assets/about-cyclist.webp
    python3 scripts/paint-about-cyclist.py --preview DIR # …plus a preview of the picture
The random seed is fixed: the same settings paint the same picture.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parent.parent / 'public' / 'assets' / 'about-cyclist.webp'

W, H = 1500, 1150
SS = 2  # drawn oversized, then scaled down

# The three dot colours, before the engine's boost (it lightens them)
WHITE = np.array([0.80, 0.88, 0.95])
TEAL = np.array([0.12, 0.44, 0.68])
BLUE = np.array([0.17, 0.34, 0.84])

rng = np.random.default_rng(31)
ys, xs = np.mgrid[0:H, 0:W].astype(np.float64)


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def layer():
    img = Image.new('L', (W * SS, H * SS), 0)
    return img, ImageDraw.Draw(img)


def done(img, blur=1.2):
    return np.asarray(img.resize((W, H), Image.LANCZOS).filter(ImageFilter.GaussianBlur(blur)), dtype=np.float64) / 255


def S(p):
    return (p[0] * SS, p[1] * SS)


def limb(d, pts, widths):
    """A chain of tapered segments with round joints."""
    for a, b, wa, wb in zip(pts[:-1], pts[1:], widths[:-1], widths[1:]):
        (ax, ay), (bx, by) = S(a), S(b)
        dx, dy = bx - ax, by - ay
        ln = (dx * dx + dy * dy) ** 0.5 or 1
        nx, ny = -dy / ln, dx / ln
        ra, rb = wa * SS / 2, wb * SS / 2
        d.polygon([(ax + nx * ra, ay + ny * ra), (bx + nx * rb, by + ny * rb), (bx - nx * rb, by - ny * rb), (ax - nx * ra, ay - ny * ra)], fill=255)
        d.ellipse([ax - ra, ay - ra, ax + ra, ay + ra], fill=255)
        d.ellipse([bx - rb, by - rb, bx + rb, by + rb], fill=255)


# ── The bike, seen three-quarters from the front: it comes toward the viewer and
#    to the left, so the front wheel is big and near, the rear one smaller behind ──
def ring(d, c, rx, ry, tilt, width):
    """An ellipse outline (a wheel seen at an angle), turned by `tilt` radians."""
    t = np.linspace(0, 2 * np.pi, 220)
    pts = [S((c[0] + rx * np.cos(a) * np.cos(tilt) - ry * np.sin(a) * np.sin(tilt),
              c[1] + rx * np.cos(a) * np.sin(tilt) + ry * np.sin(a) * np.cos(tilt))) for a in t]
    d.line(pts, fill=255, width=width * SS, joint='curve')


FRONT, REAR = (455, 800), (760, 745)                 # wheel centres
F_R, R_R, TILT = (118, 200), (84, 158), -0.10        # their (x, y) radii on screen, and lean
BB, SEAT = (640, 800), (735, 560)                    # bottom bracket, saddle
HEAD_TOP, HEAD_LOW = (498, 560), (480, 650)          # the head tube
BAR_L, BAR_R = (405, 585), (560, 548)                # the handlebar, seen from the front
PEDAL_A, PEDAL_B = (598, 870), (668, 742)

img, d = layer()
ring(d, FRONT, *F_R, TILT, 10); ring(d, FRONT, F_R[0] - 14, F_R[1] - 18, TILT, 4)
ring(d, REAR, *R_R, TILT, 8); ring(d, REAR, R_R[0] - 11, R_R[1] - 14, TILT, 3)
wheels = done(img)
img, d = layer()
for c, (rx, ry) in ((FRONT, F_R), (REAR, R_R)):
    for k in range(12):
        a = k * np.pi / 6 + 0.25
        d.line([S(c), S((c[0] + (rx - 14) * np.cos(a), c[1] + (ry - 18) * np.sin(a)))], fill=255, width=SS)
spokes = done(img, 0.8)
img, d = layer()
for a, b, wd in ((BB, SEAT, 11), (SEAT, HEAD_TOP, 11), (BB, HEAD_LOW, 13), (SEAT, REAR, 8), (BB, REAR, 8), (HEAD_TOP, HEAD_LOW, 14),
                 (HEAD_LOW, FRONT, 11), (BAR_L, BAR_R, 10), (BAR_L, (392, 640), 9), (BAR_R, (552, 604), 9), (BB, PEDAL_A, 8), (BB, PEDAL_B, 8)):
    limb(d, [a, b], [wd, wd])
frame = done(img)

# ── The rider: crouched low over the bars, head down, shoulders toward the viewer ──
HIP, SHOULDER, HEAD = (722, 500), (545, 420), (470, 395)
img, d = layer()
# the back and shoulders: one rounded mass, wide at the shoulders (they face us)
d.polygon([S(p) for p in ((760, 500), (700, 410), (610, 355), (520, 352), (455, 400), (452, 470), (520, 520), (610, 560), (720, 580))], fill=255)
d.ellipse([(430) * SS, (340) * SS, (650) * SS, (520) * SS], fill=255)
# head, tucked in front of the shoulders, under a helmet
d.ellipse([(HEAD[0] - 56) * SS, (HEAD[1] - 50) * SS, (HEAD[0] + 50) * SS, (HEAD[1] + 58) * SS], fill=255)
d.polygon([S(p) for p in ((408, 372), (432, 326), (492, 316), (536, 344), (520, 384), (430, 400))], fill=255)
# both arms, reaching down to the bar
limb(d, [(470, 440), (418, 520), (400, 600)], [58, 46, 34])
limb(d, [(598, 430), (590, 500), (556, 566)], [56, 44, 34])
# the near leg pushing down
limb(d, [HIP, (590, 680), PEDAL_A], [96, 68, 44])
limb(d, [(PEDAL_A[0] - 40, PEDAL_A[1] + 6), (PEDAL_A[0] + 26, PEDAL_A[1] + 2)], [28, 22])
rider = done(img, 2.2)
img, d = layer()
limb(d, [HIP, (640, 620), PEDAL_B], [86, 62, 42])                                      # the far leg, coming up
far_leg = done(img, 2.0)

# ── Density + light ──
grain = rng.random((H, W))
A = np.zeros((H, W)); Lsum = np.zeros((H, W)); Wsum = np.zeros((H, W))


def add(a, light):
    global A
    A = 1 - (1 - A) * (1 - a)
    Lsum[...] += light * a
    Wsum[...] += a


add(wheels * (0.5 + 0.5 * (grain > 0.3)), 0.6)
add(spokes * 0.45 * (grain > 0.5), 0.35)
add(far_leg * 0.45 * (0.5 + 0.5 * grain), 0.3)
add(frame * 0.7 * (0.5 + 0.5 * grain), 0.6)
# The rider is a cloud more than a solid: brightest on the head and shoulders
# (lit from the upper left), thinning toward the back where the dust leaves.
lit = 0.35 + 0.65 * smoothstep(780, 420, xs) * smoothstep(900, 330, ys) ** 0.5
solid = 1 - 0.7 * smoothstep(520, 800, xs) * (grain ** 0.5)
add(rider * 0.9 * solid * (0.55 + 0.45 * grain), lit)

# ── Dust: dots torn off the rider and the bike, streaming back and thinning out ──
body = np.clip(rider + 0.6 * wheels + 0.6 * frame + 0.5 * far_leg, 0, 1)
src = np.flatnonzero(body.ravel() > 0.5)
n = 110000
pick = rng.choice(src, n)
sy, sx = np.divmod(pick, W)
back = rng.exponential(190, n) * (0.4 + 0.6 * smoothstep(380, 760, sx))      # more from the back than the front
px = sx + back + rng.normal(0, 6, n)
py = sy - back * rng.normal(0.06, 0.12, n) + rng.normal(0, 1, n) * (8 + 0.32 * back)
keep = rng.random(n) < 0.2 + 0.8 * np.exp(-back / 260)
px, py, back = px[keep].astype(int), py[keep].astype(int), back[keep]
ok = (px >= 0) & (px < W) & (py >= 0) & (py < H)
px, py, back = px[ok], py[ok], back[ok]
a_dust = rng.uniform(0.45, 0.9, len(px))
l_dust = rng.uniform(0.2, 0.95, len(px))
A[py, px] = 1 - (1 - A[py, px]) * (1 - a_dust)
np.add.at(Lsum, (py, px), l_dust * a_dust)
np.add.at(Wsum, (py, px), a_dust)
# a loose halo of specks all round
n = 2600
hx = rng.normal(640, 330, n).astype(int); hy = rng.normal(640, 250, n).astype(int)
ok = (hx >= 0) & (hx < W) & (hy >= 0) & (hy < H)
A[hy[ok], hx[ok]] = np.maximum(A[hy[ok], hx[ok]], rng.uniform(0.4, 0.75, ok.sum()))
Wsum[hy[ok], hx[ok]] += 1e-6

# ── Colour: ice white, teal or blue, mixed everywhere (lit parts lean white) ──
light = Lsum / (Wsum + 1e-9)
pick = rng.random((H, W))
p_white = 0.42 + 0.40 * smoothstep(0.22, 0.80, light)
col = np.where((pick < p_white)[..., None], WHITE, np.where((pick < p_white + (1 - p_white) * 0.55)[..., None], TEAL, BLUE))
col = col * (0.72 + 0.28 * np.round(light[..., None] * 4) / 4)
A = np.round(np.clip(A, 0, 1) * 32) / 32
A[A < 0.28] = 0                                          # below the sampler's cut-off anyway (alphaMin 0.3)
col = np.clip(col, 0, 1) * (A[..., None] > 0)

Image.fromarray((np.dstack([col, A]) * 255 + 0.5).astype(np.uint8), 'RGBA').save(OUT, 'WEBP', lossless=True, quality=100, method=6)
print(f'{OUT.name} ({OUT.stat().st_size // 1024} KB)')

if '--preview' in sys.argv:
    out_dir = Path(sys.argv[sys.argv.index('--preview') + 1]); out_dir.mkdir(parents=True, exist_ok=True)
    Image.fromarray((np.clip(col * A[..., None] * 1.6, 0, 1) * 255).astype(np.uint8)).save(out_dir / 'cyclist-preview.png')
