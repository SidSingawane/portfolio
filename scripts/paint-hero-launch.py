"""
Paints the hero's particle scene, "launch from the sea" (RGBA WebP).

The site's sampler (src/particles/imageShape.js) puts dots where a picture is
opaque (density ~ alpha ^ alphaPower) and colours each from its pixel. So this
paints DENSITY + COLOUR:
  - a billowing exhaust plume rising off the sea at the right, thinning as it
    climbs and arcing over the headline to the rocket's nozzle,
  - a cloud bank rolling out along the water from its base,
  - dust dispersing from the plume down into the sea,
  - a sea of flowing dotted lines across the whole bottom — a wave field seen
    in perspective, sweeping up toward the plume's base,
with every dot one of three colours (ice white, teal, blue): lit tops are
mostly white, shadowed sides and the sea mostly teal / blue.

The rocket itself is NOT in the picture: the site draws a tiny craft with a
star of light at the nozzle (src/scene/HeroRocket.js); only a small bright
knot of dots is painted there.

Two versions: wide (16:9, desktop) and tall (3:5, portrait screens — the scene
sits below the headline there, because phones stack the copy high).

The trail's centre line (curve) and the waterline (horizon) also drive the
dots' flow and place the rocket: keep them in step with
config.models.launch.flow (src/config.js).

Needs numpy + Pillow. Run from anywhere:
    python3 scripts/paint-hero-launch.py               # writes public/assets/hero-launch(-tall).webp
    python3 scripts/paint-hero-launch.py --preview DIR # …plus a preview of each (picture | simulated dots)
The random seed is fixed: the same settings paint the same picture.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ASSETS = Path(__file__).resolve().parent.parent / 'public' / 'assets'

# ── The three dot colours, before the engine's boost (it lightens them) ──
WHITE = np.array([0.80, 0.88, 0.95])
TEAL = np.array([0.12, 0.44, 0.68])
BLUE = np.array([0.17, 0.34, 0.84])

# ── Composition (fractions of the picture's width u / height v) ──
VERSIONS = {
    'wide': dict(
        size=(1600, 900),
        horizon=0.70,
        # cubic Bezier: base on the sea (right) -> up the right side -> over the top -> nozzle
        curve=[(0.88, 0.70), (0.99, 0.42), (0.814, 0.133), (0.58, 0.06)],   # (a rounded arc; its last stretch climbs gently, ~10°: the craft heads left and a little up)
        radius=(0.074, 0.0022),     # plume radius at the base / at the tip (fraction of the width)
        bank=(0.05, 1.03),          # how far the cloud bank rolls out along the water (u range)
        bank_shape=(0.115, 0.27),   # its height at the plume's base (fraction of H) and how fast it thins out (u)
        lines=40,                   # sea lines
        slope=0.17,                 # how much the sea's lines sweep up toward the right
        puffs=340,
        bank_puffs=280,
        fan=(15000, (0.10, 0.56)),  # dust dots, and how far left / how high the fan may reach (u, v)
        quiet=((0.10, 0.90), (0.865, 0.945)),   # the stats row's box: the sea is thinned there
        # Extra sea on both sides (px), so the scene reaches the edges of wide
        # screens. Every fraction here still refers to the 1600-wide middle; the
        # site's copy of the curve (config.js) is in fractions of the whole picture.
        pad=500,
        # the dots thin out toward the left / right edge: (where it starts, in
        # fractions of the middle; the fade's power — higher = holds on longer)
        side_fade=((0.30, 0.93), 1.6),
        out='hero-launch.webp',
    ),
    'tall': dict(
        size=(900, 1500),
        horizon=0.80,
        # up the right edge beside the stats row, then left through the gap under the headline
        curve=[(0.89, 0.80), (1.0, 0.62), (0.62, 0.495), (0.30, 0.455)],
        radius=(0.07, 0.0035),
        bank=(0.0, 1.05),
        bank_shape=(0.055, 0.34),
        lines=30,
        slope=0.10,
        puffs=300,
        bank_puffs=170,
        fan=(4200, (0.05, 0.765)),
        quiet=None,                 # the stats sit above the sea on phones
        pad=0,
        side_fade=None,             # always exactly as wide as the screen
        out='hero-launch-tall.webp',
    ),
}


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def paint(v):
    W, H = v['size']
    PAD = v['pad']                # extra columns on each side; x = 0 … W is still the middle
    WF = W + 2 * PAD
    HORIZON = v['horizon']
    R_BASE, R_TIP = v['radius']
    rng = np.random.default_rng(11)
    ys, xs_grid = np.mgrid[0:H, 0:WF].astype(np.float64)
    xs_grid -= PAD

    # Two layers: density (union of everything painted) and "light" (0 = in
    # shadow … 1 = lit), density-weighted. Light picks each dot's colour at the end.
    A = np.zeros((H, WF))
    Lsum = np.zeros((H, WF))
    Wsum = np.zeros((H, WF))

    def add(a, light, y0=0, x0=0):
        """Composite a density patch `a` (h×w) with its light (h×w or a number) at (y0, x0)."""
        h, w = a.shape
        x0 += PAD
        ya, yb, xa, xb = max(0, y0), min(H, y0 + h), max(0, x0), min(WF, x0 + w)
        if ya >= yb or xa >= xb:
            return
        pa = a[ya - y0:yb - y0, xa - x0:xb - x0]
        pl = light[ya - y0:yb - y0, xa - x0:xb - x0] if np.ndim(light) == 2 else light
        A[ya:yb, xa:xb] = 1 - (1 - A[ya:yb, xa:xb]) * (1 - pa)
        Lsum[ya:yb, xa:xb] += pl * pa
        Wsum[ya:yb, xa:xb] += pa

    def dots(px, py, a, light, clump=0.0):
        """Single-pixel dots at (px, py) arrays; a `clump` share of them as 2×2 clumps."""
        px = np.floor(np.asarray(px)).astype(int); py = np.asarray(py).astype(int)
        if clump > 0 and len(px):
            a = np.broadcast_to(a, px.shape); light = np.broadcast_to(light, px.shape)
            big = rng.random(len(px)) < clump
            for ox, oy in ((1, 0), (0, 1), (1, 1)):
                dots(px[big] + ox, py[big] + oy, a[big], light[big])
        ok = (px >= -PAD) & (px < W + PAD) & (py >= 0) & (py < H)
        px, py, a = px[ok] + PAD, py[ok], np.broadcast_to(a, ok.shape)[ok]
        light = np.broadcast_to(light, ok.shape)[ok]
        A[py, px] = 1 - (1 - A[py, px]) * (1 - a)
        np.add.at(Lsum, (py, px), light * a)
        np.add.at(Wsum, (py, px), a)

    def fbm(scale_px, octaves=4, seed=0):
        r = np.random.default_rng(seed)
        out = np.zeros((H, WF)); amp = 1.0; tot = 0.0; s = scale_px
        for _ in range(octaves):
            g = r.random((max(2, int(H / s) + 2), max(2, int(WF / s) + 2))).astype(np.float32)
            up = np.asarray(Image.fromarray(g, 'F').resize((WF, H), Image.BICUBIC), dtype=np.float64)
            out += up * amp; tot += amp; amp *= 0.5; s = max(2, s / 2)
        return out / tot

    P = [np.array(p) * [W, H] for p in v['curve']]

    def bezier(t):
        t = np.asarray(t)[..., None]
        return ((1 - t) ** 3) * P[0] + 3 * ((1 - t) ** 2) * t * P[1] + 3 * (1 - t) * t * t * P[2] + t ** 3 * P[3]

    def tangent(t):
        d = bezier(min(t + 1e-3, 1)) - bezier(max(t - 1e-3, 0))
        return d / (np.linalg.norm(d) + 1e-9)

    def radius(t):
        return (R_BASE * (1 - t) ** 1.7 + R_TIP) * W

    sun = np.array([0.45, -0.62, 0.64]); sun /= np.linalg.norm(sun)   # light from the upper right

    def puff(cx, cy, rho, squash=1.0, strength=1.0):
        """A lit billow: a sphere seen from the front, denser where it faces the light."""
        r = int(rho * 1.05) + 2
        y, x = np.mgrid[-r:r + 1, -r:r + 1].astype(np.float64)
        dx, dy = x / rho, y / (rho * squash)
        d2 = dx * dx + dy * dy
        nz = np.sqrt(np.clip(1 - d2, 0, 1))
        shade = np.clip(dx * sun[0] + dy * sun[1] + nz * sun[2], 0, 1)
        edge = smoothstep(1.0, 0.78, np.sqrt(d2))
        on_sea = smoothstep(HORIZON + 0.03, HORIZON - 0.004, (cy + y) / H)   # billows sit ON the water
        # a cloud's lump: bright on its lit side and along its rim, nearly empty in its own shadow
        rim = smoothstep(0.62, 0.95, np.sqrt(d2)) * (0.35 + 0.65 * shade)
        a = np.where(d2 < 1, edge * (0.13 + 0.60 * shade ** 1.7 + 0.34 * rim) * strength * on_sea, 0)
        # A billow is a solid lump: it hides what is behind it, so its own
        # shadowed side stays dark and the cloud keeps its bumpy outline
        # (adding lump on lump would fill every hollow in).
        y0, x0 = int(round(cy)) - r, int(round(cx)) - r + PAD
        ya, yb, xa, xb = max(0, y0), min(H, y0 + a.shape[0]), max(0, x0), min(WF, x0 + a.shape[1])
        if ya < yb and xa < xb:
            hide = 1 - 0.72 * (edge * (d2 < 1) * on_sea * min(strength, 1.0))[ya - y0:yb - y0, xa - x0:xb - x0]
            A[ya:yb, xa:xb] *= hide; Lsum[ya:yb, xa:xb] *= hide; Wsum[ya:yb, xa:xb] *= hide
        add(a, shade ** 1.3, int(round(cy)) - r, int(round(cx)) - r)

    base = bezier(0.0)
    ub = base[0] / W

    # ── 1. Sea: a wave field in perspective, drawn as flowing dotted lines ──
    # Screen row y = horizon + K (1 - h) / z for a point at depth z (z = 1 is
    # the bottom edge) and height h; column x = cx + K · xw / z. Each line is
    # z = z_k / (1 - slope · sx): straight on the water, sweeping up toward
    # the right on screen. All lines ride the same swells (h), so they bunch
    # on the crests and never cross.
    yh = HORIZON * H
    K = H - yh
    cx = 0.5 * W
    sx = (np.arange(-PAD, W + PAD, 0.4) - cx) / K
    u = np.arange(-PAD, W + PAD, 0.4) / W
    swell_dirs = [(0.55, 0.9, 0.105, 0.3), (-0.35, 1.7, 0.060, 1.9), (0.9, 2.9, 0.030, 4.1), (1.6, 5.3, 0.012, 0.7)]

    def height(xw, z):
        h = np.zeros_like(xw); dh = np.zeros_like(xw)
        for kx, kz, amp, ph in swell_dirs:
            arg = kx * xw + kz * z + ph
            h += amp * np.sin(arg)
            dh += amp * kx * np.cos(arg)          # slope across the screen, for the crest light
        return h, dh

    # The sea is the same stream as the plume: where the exhaust lands it
    # spreads over the water as a slow spiral — arms of dots winding out of
    # the plume's base, like a galaxy seen from low above its disc. (Ground
    # plane: the spiral's centre is SWIRL_Z deep, at the plume's column.)
    SWIRL_Z = 2.6
    xw0 = (ub * W - cx) / K * SWIRL_Z
    n_arms = 4                                                    # few arms, well apart, so each reads on its own
    for k in range(n_arms):
        m = 40000
        r = 0.2 + 26 * rng.random(m) ** 1.7                       # most dots near the centre, thinning outward
        th = 2 * np.pi * k / n_arms + 2.1 * np.log(r / 0.2) + rng.normal(0, 0.02, m)
        spread = 0.025 + 0.034 * r                                  # the arms loosen as they wind out
        xw = xw0 + r * np.cos(th) + rng.normal(0, 1, m) * spread
        z = SWIRL_Z + r * np.sin(th) + rng.normal(0, 1, m) * spread
        ok = z > 1.0
        xw, z, r = xw[ok], z[ok], r[ok]
        h, dh = height(xw, z)
        px = cx + K * xw / z
        py = yh + K * (1 - 0.5 * h) / z
        far = smoothstep(-0.02, 0.16, (py - yh) / K)               # the far side melts into the horizon haze
        near_fade = 1 - 0.8 * smoothstep(0.80, 1.0, py / H)        # …and the near side thins out toward the bottom edge
        a_dot = np.clip((0.35 + 0.65 * np.exp(-r / 9)) * (0.45 + 0.55 * far) * near_fade * rng.uniform(0.6, 1.0, len(r)), 0, 1)
        dots(px, np.round(py), a_dot, np.clip(0.5 + 4.5 * dh, 0, 1) * 0.6 + 0.3 * rng.random(len(r)))
    print(f"   swirl centre in fractions of the whole picture: ({(PAD + ub * W) / WF:.4f}, {HORIZON + (1 - HORIZON) / SWIRL_Z:.4f}), squash {1 / SWIRL_Z:.3f}")

    # glitter riding the swells, mostly near the base
    n_glit = int(900 * (WF * H) / (1600 * 900))
    gu = rng.normal(ub - 0.12, 0.42, n_glit)
    gv = HORIZON + (1 - HORIZON) * rng.random(n_glit) ** 1.5
    dots(gu * W, gv * H, 0.8, 0.95)

    # loose dots between and beyond the lines, all the way down: fewer and fewer
    # with distance from the plume, so the lines never read as separate bands
    # with empty water between them
    n_loose = int(15000 * (WF * H) / (1600 * 900))
    lu = rng.uniform(-PAD / W, 1 + PAD / W, n_loose)
    lv = HORIZON + (1 - HORIZON) * rng.random(n_loose) ** 0.85
    reach = np.exp(-np.hypot((lu - ub) / 0.75, (lv - HORIZON) / 0.42) ** 1.3)
    keep = rng.random(n_loose) < 0.04 + 0.30 * reach              # (few: the dark lanes between the arms are what draws them)
    dots(lu[keep] * W, lv[keep] * H, rng.uniform(0.4, 0.8, keep.sum()), rng.uniform(0.2, 0.9, keep.sum()))

    # ── 2. Cloud bank: a ground cloud rolling out along the water from the
    #       plume's base — tall at the base, lower the further it rolls ──
    b0, b1 = v['bank']
    bank_h, bank_reach = v['bank_shape']

    def bank_height(u_):                       # how high the bank stands above the waterline (fraction of H)
        return bank_h * np.exp(-((u_ - ub) / bank_reach) ** 2) + 0.012

    for _ in range(v['bank_puffs']):
        u_ = ub + rng.normal(0, bank_reach * 0.9)
        if not (b0 < u_ < b1):
            continue
        hb = bank_height(u_)
        up = rng.random() ** 1.6               # most billows low, a few high
        rho = (0.25 + 0.55 * rng.random()) * hb * H * (0.55 + 0.45 * (1 - up)) + 0.006 * W
        puff(u_ * W, (HORIZON + 0.004 - up * hb * 0.85) * H, rho, squash=0.62,
             strength=0.6 + 0.4 * np.exp(-((u_ - ub) / 0.2) ** 2))
    # low mounds all along the horizon, so its line is never a hard edge
    for _ in range(v['bank_puffs'] // 3 * WF // W):
        u_ = rng.uniform(b0 - PAD / W, b1 + PAD / W)
        puff(u_ * W, (HORIZON + 0.004 - rng.random() * 0.008) * H, (0.006 + 0.012 * rng.random()) * W, squash=0.45, strength=0.42)

    # ── 3. The plume: billows along the curve, thick at the base, thin at the top ──
    # (drawn from the top of the trail down to the base, so the big low billows sit in front)
    for t in np.sort(rng.random(v['puffs']) ** 1.5 * 0.84)[::-1]:
        c = bezier(t); tg = tangent(t); nrm = np.array([-tg[1], tg[0]])
        r = radius(t)
        off = nrm * rng.normal(0, 0.5) * r + tg * rng.normal(0, 0.25) * r
        puff(c[0] + off[0], c[1] + off[1], r * rng.uniform(0.42, 0.9), strength=0.95)

    # the thin upper trail: a continuous bright core, brightest right behind the rocket
    for t in np.linspace(0.52, 1.0, 1100):
        c = bezier(t); r = max(1.3, radius(t) * 0.55)
        rr = int(r) + 2
        y, x = np.mgrid[-rr:rr + 1, -rr:rr + 1].astype(np.float64)
        a = smoothstep(1.0, 0.3, np.sqrt(x * x + y * y) / r) * (0.5 + 0.5 * t ** 2)
        add(a, 0.55 + 0.45 * t, int(c[1]) - rr, int(c[0]) - rr)

    # break the plume's edges up a little (smoke, not cut-outs) — above the water only
    tex = fbm(28, 4, seed=5)
    sky = smoothstep(HORIZON + 0.012, HORIZON - 0.02, ys / H)
    A *= 1 - sky * (1 - np.clip(0.72 + 0.55 * (tex - 0.5) * 2, 0.35, 1.0))

    # ── 4. Dust: a fan dispersing from the plume down into the sea, plus spray around the plume ──
    n_fan, (fan_u, fan_v) = v['fan']
    # 4a. streaks: sparse dotted lines from the plume's lower half toward the water, like the sea's lines lifting off
    n_streaks = 64
    for i in range(n_streaks):
        t0 = 0.04 + 0.5 * rng.random() ** 1.3
        start = bezier(t0) + np.array([-radius(t0) * 0.7, 0])
        ang = np.deg2rad(rng.uniform(196, 232))                 # down and to the left
        length = (0.22 + 0.55 * rng.random()) * W
        m = int(length / 2.2)
        dist = np.linspace(0, 1, m) ** 1.15 * length
        bend = (dist / length) ** 2 * 0.10 * length             # the streaks sag toward the water
        px = start[0] + np.cos(ang) * dist
        py = start[1] - np.sin(ang) * dist + bend
        keep = rng.random(m) < (0.7 * (1 - dist / length) ** 1.2 + 0.06)
        ok = keep & (px / W > fan_u) & ((py / H > fan_v) | (px / W > 0.87)) & (py / H < HORIZON + 0.06)
        dots(px[ok], py[ok], rng.uniform(0.5, 0.95, ok.sum()), 0.9, clump=0.5)
    # 4b. loose dust between them, thinning with distance from the plume
    made = 0
    while made < n_fan:
        t0 = 0.03 + 0.6 * rng.random(4000) ** 1.2
        c = bezier(t0)
        ang = np.deg2rad(rng.uniform(186, 250, 4000))
        dist = rng.exponential(0.19 * W, 4000)
        px = c[:, 0] + np.cos(ang) * dist
        py = c[:, 1] - np.sin(ang) * dist
        ok = (px / W > fan_u) & ((py / H > fan_v) | (px / W > 0.87)) & (py / H < HORIZON + 0.10)
        dots(px[ok], py[ok], rng.uniform(0.45, 0.9, ok.sum()), 0.85, clump=0.4)
        made += int(ok.sum())
    # 4c. spray on the plume's outer, lit side
    for _ in range(int(1600 * (W * H) / (1600 * 900))):
        t = rng.random() ** 1.2 * 0.95
        c = bezier(t); tg = tangent(t); nrm = np.array([-tg[1], tg[0]])
        r = radius(t)
        side = 1 if rng.random() < 0.7 else -1
        p = c + nrm * side * r * (0.9 + abs(rng.normal(0, 1.1))) + tg * rng.normal(0, 0.6) * r
        dots([p[0]], [p[1]], rng.uniform(0.45, 0.9), 1.0)

    # ── 5. The nozzle: a small bright knot of dots (the craft + its star are drawn by the site) ──
    nz = bezier(1.0)
    for rad, strength in ((7, 1.0), (20, 0.45)):
        y, x = np.mgrid[-rad:rad + 1, -rad:rad + 1].astype(np.float64)
        add(smoothstep(rad, rad * 0.15, np.sqrt(x * x + y * y)) * strength, 1.0, int(nz[1]) - rad, int(nz[0]) - rad)

    # soft side edges
    if v['side_fade']:
        (left, right), power = v['side_fade']
        uu = xs_grid / W
        edge = PAD / W
        A *= np.clip((uu + edge) / (left + edge), 0, 1) ** (1 / power) * np.clip((1 + edge - uu) / (1 + edge - right), 0, 1) ** (1 / power)

    # ── Colour: every dot is ice white, teal or blue. The more lit, the more
    # likely white; in shadow and on the water, teal and blue. ──
    light = Lsum / (Wsum + 1e-9)
    pick = rng.random((H, WF))
    # (white, teal and blue are mixed everywhere: lit parts lean white, the water leans teal / blue — never one colour alone)
    p_white = 0.30 + 0.42 * smoothstep(0.22, 0.80, light)
    teal_share = 0.55
    col = np.where((pick < p_white)[..., None], WHITE,
                   np.where((pick < p_white + (1 - p_white) * teal_share)[..., None], TEAL, BLUE))
    # shadowed dots a touch dimmer — in a few steps, and the density in 32:
    # the dots can't show finer than that, and the file compresses far better
    col = col * (0.72 + 0.28 * np.round(light[..., None] * 4) / 4)
    A = np.round(np.clip(A, 0, 1) * 32) / 32
    A[A < 0.28] = 0                                   # below the sampler's cut-off anyway (alphaMin 0.3)
    return np.clip(col, 0, 1) * (A[..., None] > 0), A


def preview(col, alpha, n, path):
    """The picture over black | the dots the sampler would roughly place (density ~ alpha^2)."""
    rng = np.random.default_rng(3)
    dens = np.where(alpha >= 0.3, alpha ** 2, 0)
    idx = rng.choice(dens.size, size=n, p=(dens / dens.sum()).ravel())
    sim = np.zeros(alpha.shape + (3,))
    yy, xx = np.unravel_index(idx, alpha.shape)
    np.add.at(sim, (yy, xx), np.clip(col[yy, xx] * 1.8, 0, 1))
    sheet = np.concatenate([col * alpha[..., None], np.clip(sim, 0, 1)], axis=1)
    Image.fromarray((sheet * 255).astype(np.uint8)).resize((sheet.shape[1] // 2, sheet.shape[0] // 2), Image.LANCZOS).save(path)
    H = alpha.shape[0]
    share = dens.sum(axis=1)
    return share


if __name__ == '__main__':
    preview_dir = Path(sys.argv[sys.argv.index('--preview') + 1]) if '--preview' in sys.argv else None
    for name, v in VERSIONS.items():
        col, alpha = paint(v)
        if v['pad']:
            W_, P_ = v['size'][0], v['pad']
            print('   curve in fractions of the whole picture:', [(round((P_ + u_ * W_) / (W_ + 2 * P_), 4), v_) for u_, v_ in v['curve']])
        out = ASSETS / v['out']
        Image.fromarray((np.dstack([col, alpha]) * 255 + 0.5).astype(np.uint8), 'RGBA').save(out, 'WEBP', lossless=True, quality=100, method=6)
        dens = np.where(alpha >= 0.3, alpha ** 2, 0)
        rows = dens.sum(axis=1)
        cut = int((v['horizon'] + 0.02) * alpha.shape[0])
        print(f"{name}: {out.name} ({out.stat().st_size // 1024} KB) · dots below the waterline {rows[cut:].sum() / rows.sum():.0%}")
        if preview_dir:
            preview_dir.mkdir(parents=True, exist_ok=True)
            preview(col, alpha, 48000 if name == 'wide' else 18000, preview_dir / f'{name}-preview.png')
