"""
Paints the contact section's particle scene: two people shaking hands on a
field of dunes (RGBA WebP), above "Let's have a word?".

Like the hero's scene (scripts/paint-hero-launch.py), it is a picture made for
the site's sampler (src/particles/imageShape.js): dots go where it is opaque
(density ~ alpha ^ alphaPower) and each takes its pixel's colour. So this
paints DENSITY + COLOUR:
  - two figures, drawn here from simple body shapes: the right one nearer and
    bright, the left one further back and fainter, their hands meeting in the
    middle of the picture,
  - dunes: a wave field seen in perspective, drawn as flowing dotted lines,
    brightest around the figures and thinning out to the sides and the bottom
    (the bottom ~30% of the picture sits behind the panel's frosted glass),
  - dust lifting off the ridge they stand on,
with every dot ice white, teal or blue (lit = white, shadow = teal / blue).

Picture layout (fractions of its height): the figures' feet stand at ~0.69,
just above the line where the panel's top edge crosses the picture (0.70 — see
.closing-scene in src/styles/site.css).

Needs numpy + Pillow. Run from anywhere:
    python3 scripts/paint-contact-handshake.py               # writes public/assets/contact-handshake.webp
    python3 scripts/paint-contact-handshake.py --preview DIR # …plus a preview (picture | simulated dots)
The random seed is fixed: the same settings paint the same picture.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / 'public' / 'assets' / 'contact-handshake.webp'

W, H = 2400, 560
HORIZON = 0.40          # where the dunes meet the sky (fraction of H)
FEET = 0.688            # the nearer figure's feet (fraction of H)
TALL = 0.485            # the nearer figure's height (fraction of H)
FAR = 0.88              # the further figure, as a share of the nearer one's size
MEET = 0.5              # where the hands meet (fraction of W)

# The three dot colours, before the engine's boost (it lightens them)
WHITE = np.array([0.80, 0.88, 0.95])
TEAL = np.array([0.12, 0.44, 0.68])
BLUE = np.array([0.17, 0.34, 0.84])

rng = np.random.default_rng(23)
ys, xs = np.mgrid[0:H, 0:W].astype(np.float64)

# density (union of everything painted) and "light" (0 = shadow … 1 = lit), density-weighted
A = np.zeros((H, W))
Lsum = np.zeros((H, W))
Wsum = np.zeros((H, W))


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def layer(a, light):
    """Composite a full-size density layer with its light (array or number)."""
    global A
    A = 1 - (1 - A) * (1 - a)
    Lsum[...] += light * a
    Wsum[...] += a


def dots(px, py, a, light, clump=0.0):
    """Single-pixel dots at (px, py) arrays; a `clump` share of them as 2×2 clumps."""
    px = np.asarray(px).astype(int); py = np.asarray(py).astype(int)
    a = np.broadcast_to(a, px.shape); light = np.broadcast_to(light, px.shape)
    if clump > 0 and len(px):
        big = rng.random(len(px)) < clump
        for ox, oy in ((1, 0), (0, 1), (1, 1)):
            dots(px[big] + ox, py[big] + oy, a[big], light[big])
    ok = (px >= 0) & (px < W) & (py >= 0) & (py < H)
    px, py, a, light = px[ok], py[ok], a[ok], light[ok]
    A[py, px] = 1 - (1 - A[py, px]) * (1 - a)
    np.add.at(Lsum, (py, px), light * a)
    np.add.at(Wsum, (py, px), a)


# ── 1. Dunes: a wave field in perspective, as flowing dotted lines ──
# Screen row y = horizon + K (1 - h) / z for a point at depth z (z = 1 is the
# bottom edge) and height h; column x = cx + K · xw / z.
yh = HORIZON * H
K = H - yh
cx = MEET * W
# Dunes are ridges ringed round two far-off centres on the ground (x, z), so
# their crests cross the picture as long sweeping arcs, plus one broad swell.
# (The site's stand-in for this picture — duneField in src/particles/procedural.js —
# draws the same arcs: keep its HORIZON, centres and ring radii in step with these.)
RINGS = [((-5.2, 1.2), 1.05, 0.120, 0.6), ((6.5, 7.5), 0.80, 0.085, 2.2)]   # (centre, rings per unit, height, phase)
SWELL = (0.42, 0.75, 0.05, 0.9)


def height(xw, z):
    xw = np.asarray(xw, dtype=np.float64); z = np.asarray(z, dtype=np.float64)
    h = np.zeros_like(xw); dh = np.zeros_like(xw)
    for (c0, c1), freq, amp, ph in RINGS:
        r = np.hypot(xw - c0, z - c1) + 1e-6
        arg = freq * 2 * np.pi * r / 2.2 + ph
        h += amp * np.sin(arg)
        dh += amp * np.cos(arg) * (freq * 2 * np.pi / 2.2) * (xw - c0) / r     # slope across the screen, for the light
    kx, kz, amp, ph = SWELL
    h += amp * np.sin(kx * xw + kz * z + ph)
    dh += amp * kx * np.cos(kx * xw + kz * z + ph)
    return h, dh


def ground(sx_px, z):
    """Screen row of the dunes' surface at screen column sx_px and depth z."""
    h, _ = height((sx_px - cx) / K * z, z)
    return yh + K * (1 - float(h)) / z


def arcs(centre, radii, strength, seed):
    """Dotted arcs on the ground around `centre`, drawn where they cross the picture."""
    r_ = np.random.default_rng(seed)
    for k, rad in enumerate(radii):
        th = np.linspace(0, 2 * np.pi, int(2600 * rad) + 400)
        xw = centre[0] + rad * np.cos(th)
        z = centre[1] + rad * np.sin(th)
        ok = z > 0.92
        xw, z, th_ = xw[ok], z[ok], th[ok]
        if not len(z):
            continue
        h, dh = height(xw, z)
        px = cx + K * xw / z
        py = yh + K * (1 - h) / z
        uu = px / W
        crest = np.clip(0.5 + 3.0 * dh, 0, 1)                                 # the side of a dune facing the light
        centre_glow = 0.26 + 0.74 * np.exp(-((uu - MEET) / 0.20) ** 2)        # brightest around the figures
        far = smoothstep(-0.02, 0.14, (py - yh) / K)                           # far arcs melt into the horizon haze
        low = 1 - 0.72 * smoothstep(0.70, 0.96, py / H)                        # quiet where the panel's glass sits over it
        dash = r_.random(len(z)) > 0.22
        a_ = np.clip(centre_glow * (0.30 + 0.70 * crest ** 1.4) * (0.4 + 0.6 * far) * low * strength, 0, 1) * dash
        near = z < 3.2                                                          # nearer arcs a touch thicker
        dots(px, np.round(py), a_, 0.2 + 0.6 * crest * centre_glow)
        dots(px[near], np.round(py[near]) + 1, a_[near] * 0.7, 0.2 + 0.6 * crest[near] * centre_glow[near])


# rings spaced a little wider with distance from their centre
arcs(RINGS[0][0], 2.4 + np.cumsum(0.085 + 0.012 * np.arange(64)), 1.35, 1)
arcs(RINGS[1][0], 3.0 + np.cumsum(0.14 + 0.02 * np.arange(34)), 0.85, 2)

# soft left / right edges for the dunes (the picture can be narrower than the screen)
A *= smoothstep(0, 0.07, xs / W) * smoothstep(1, 0.93, xs / W)

# ── 2. The two figures ──
# Body shapes in units of the figure's own height: x forward (the way it
# faces), y up from the ground. Drawn 3× oversized, then scaled down.
SS = 3


def draw_figure(cx_px, ground_px, tall_px, facing, lean=0.0):
    """Returns a full-size 0..1 mask of one figure. facing: +1 = looks right, -1 = looks left."""
    img = Image.new('L', (W * SS, H * SS), 0)
    d = ImageDraw.Draw(img)

    def P(x, y):
        return ((cx_px + facing * (x + lean * y) * tall_px) * SS, (ground_px - y * tall_px) * SS)

    def blob(x, y, rx, ry):
        (px, py) = P(x, y)
        d.ellipse([px - rx * tall_px * SS, py - ry * tall_px * SS, px + rx * tall_px * SS, py + ry * tall_px * SS], fill=255)

    def limb(pts, widths):
        """A chain of tapered segments with round joints."""
        for (a, b, wa, wb) in zip(pts[:-1], pts[1:], widths[:-1], widths[1:]):
            (ax, ay), (bx, by) = P(*a), P(*b)
            dx, dy = bx - ax, by - ay
            ln = (dx * dx + dy * dy) ** 0.5 or 1
            nx, ny = -dy / ln, dx / ln
            ra, rb = wa * tall_px * SS / 2, wb * tall_px * SS / 2
            d.polygon([(ax + nx * ra, ay + ny * ra), (bx + nx * rb, by + ny * rb), (bx - nx * rb, by - ny * rb), (ax - nx * ra, ay - ny * ra)], fill=255)
            d.ellipse([ax - ra, ay - ra, ax + ra, ay + ra], fill=255)
            d.ellipse([bx - rb, by - rb, bx + rb, by + rb], fill=255)

    # head + neck
    blob(0.014, 0.918, 0.054, 0.066)
    limb([(0.004, 0.868), (0.0, 0.815)], [0.062, 0.074])
    # torso, seen three-quarters on (a jacket's outline: broad shoulders, straight sides)
    d.polygon([P(-0.108, 0.796), P(-0.070, 0.828), P(0.058, 0.826), P(0.098, 0.792), P(0.104, 0.690), P(0.086, 0.560),
               P(0.090, 0.490), P(-0.094, 0.490), P(-0.084, 0.570), P(-0.116, 0.705)], fill=255)
    blob(-0.080, 0.792, 0.036, 0.036)
    blob(0.070, 0.790, 0.036, 0.036)
    # legs + feet
    limb([(-0.044, 0.500), (-0.054, 0.270), (-0.062, 0.040)], [0.104, 0.082, 0.062])
    limb([(0.046, 0.500), (0.060, 0.275), (0.072, 0.040)], [0.104, 0.082, 0.062])
    blob(-0.030, 0.018, 0.064, 0.020)
    blob(0.104, 0.018, 0.064, 0.020)
    # the far arm hangs by the side
    limb([(-0.098, 0.786), (-0.120, 0.628), (-0.104, 0.474)], [0.062, 0.052, 0.042])
    blob(-0.102, 0.440, 0.024, 0.032)
    # the near arm reaches forward to shake hands
    limb([(0.088, 0.782), (0.200, 0.662), (0.356, 0.638)], [0.062, 0.052, 0.042])
    blob(0.392, 0.634, 0.030, 0.023)
    return np.asarray(img.resize((W, H), Image.LANCZOS), dtype=np.float64) / 255


REACH = 0.392                                            # hand centre, in body heights from the body's centre line
tall_r = TALL * H
x_r = MEET * W + REACH * tall_r                          # the nearer figure stands right of the meeting point
# its depth: where the dunes' surface, at its column, is on the FEET row
zs = np.linspace(1.2, 6, 4000)
z_r = zs[np.argmin(np.abs(np.array([ground(x_r, z) for z in zs]) - FEET * H))]
feet_r = ground(x_r, z_r)
hand_y = feet_r - 0.634 * tall_r                         # the height the hands meet at

# The further figure: FAR × the size, so its feet must stand at this row for
# its hand to meet the other — find the depth where the dunes are there.
tall_l = tall_r * FAR
x_l = MEET * W - REACH * tall_l
z_l = zs[np.argmin(np.abs(np.array([ground(x_l, z) for z in zs]) - (hand_y + 0.634 * tall_l)))]
feet_l = ground(x_l, z_l)
tall_l = (feet_l - hand_y) / 0.634                       # (exact, whatever the scan's step left over)
x_l = MEET * W - REACH * tall_l

right = draw_figure(x_r, feet_r, tall_r, -1, lean=-0.01)
left = draw_figure(x_l, feet_l, tall_l, +1, lean=0.012)


def soften(m, edge_noise):
    """A dotted, slightly soft edge instead of a cut-out."""
    im = Image.fromarray((m * 255).astype(np.uint8)).filter(__import__('PIL.ImageFilter', fromlist=['GaussianBlur']).GaussianBlur(1.6))
    b = np.asarray(im, dtype=np.float64) / 255
    return np.clip(b ** 1.15 * (1 - edge_noise * (1 - b) * 2.0), 0, 1)


grain = rng.random((H, W))
# The figures stand in front of the dunes: thin the dunes out behind them
A *= 1 - 0.85 * np.maximum(soften(right, 0), 0.7 * soften(left, 0))
# nearer figure: dense and lit from the upper right; further one: fainter, in half shadow
lit_r = 0.62 + 0.38 * smoothstep(x_r - 0.12 * tall_r, x_r + 0.10 * tall_r, xs) * smoothstep(feet_r, feet_r - tall_r, ys) ** 0.3
layer(soften(right, grain) * 0.98, lit_r)
layer(soften(left, grain) * 0.60, 0.42 + 0.2 * smoothstep(feet_l, feet_l - tall_l, ys))

# ── 3. Dust: lifting off the ridge around their feet, and a little around the figures ──
n = 2600
du = rng.normal(MEET, 0.10, n)
dv = FEET + rng.normal(-0.012, 0.035, n)                 # a loose drift along the ridge, not a pile
dots(du * W, dv * H, rng.uniform(0.4, 0.85, n), 0.8, clump=0.25)
n = 1600
du = rng.normal(MEET, 0.07, n)
dv = rng.uniform(0.16, FEET, n)
dots(du * W, dv * H, rng.uniform(0.4, 0.8, n), 0.9)

# ── Colour: every dot is ice white, teal or blue (lit = white, shadow = teal / blue) ──
light = Lsum / (Wsum + 1e-9)
pick = rng.random((H, W))
p_white = 0.28 + 0.50 * smoothstep(0.22, 0.80, light)   # (the three colours are mixed everywhere, like the hero's)
col = np.where((pick < p_white)[..., None], WHITE, np.where((pick < p_white + (1 - p_white) * 0.55)[..., None], TEAL, BLUE))
# shadowed dots a touch dimmer — in a few steps, and the density in 32:
# the dots can't show finer than that, and the file compresses far better
col = col * (0.72 + 0.28 * np.round(light[..., None] * 4) / 4)
A = np.round(np.clip(A, 0, 1) * 32) / 32
A[A < 0.28] = 0                                          # below the sampler's cut-off anyway (alphaMin 0.3)
col = np.clip(col, 0, 1) * (A[..., None] > 0)

Image.fromarray((np.dstack([col, A]) * 255 + 0.5).astype(np.uint8), 'RGBA').save(OUT, 'WEBP', lossless=True, quality=100, method=6)
dens = np.where(A >= 0.3, A ** 2, 0)
fig = (np.maximum(right, left) > 0.5)
print(f'{OUT.name} ({OUT.stat().st_size // 1024} KB) · dots on the figures {dens[fig].sum() / dens.sum():.0%} · '
      f'figures {tall_r:.0f}px and {tall_l:.0f}px tall, feet at {feet_r / H:.3f} and {feet_l / H:.3f}')

if '--preview' in sys.argv:
    out_dir = Path(sys.argv[sys.argv.index('--preview') + 1]); out_dir.mkdir(parents=True, exist_ok=True)
    r2 = np.random.default_rng(3)
    idx = r2.choice(dens.size, size=60000, p=(dens / dens.sum()).ravel())
    sim = np.zeros((H, W, 3)); yy, xx = np.unravel_index(idx, A.shape)
    np.add.at(sim, (yy, xx), np.clip(col[yy, xx] * 1.8, 0, 1))
    sheet = np.concatenate([col * A[..., None], np.clip(sim, 0, 1)], axis=0)
    crop = sheet[:, W // 2 - 800:W // 2 + 800]
    Image.fromarray((crop * 255).astype(np.uint8)).save(out_dir / 'handshake-preview.png')
