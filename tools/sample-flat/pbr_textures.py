"""
Seamless PBR texture sets for the synthetic Aarvasa scenes, generated with numpy (bundled with Blender).

Every map tiles exactly: noise is band-limited white noise shaped in the frequency domain, which is
periodic by construction, and every pattern repeats a whole number of times across the image. Each
set is (albedo, roughness, height) as float32 arrays in 0..1; normal maps are derived from height.

Albedo maps are mostly near-white "detail" maps, multiplied by a material's own colour, so one image
serves every fabric, every wood veneer and so on. Generated here, so nothing is copied from anywhere.
"""

import numpy as np


def _grid(n):
    f = np.fft.fftfreq(n) * n
    return np.meshgrid(f, f, indexing="xy")


def noise(n, beta=2.0, seed=0, stretch=(1.0, 1.0), lo=1.0, hi=None):
    """Periodic fractal noise in 0..1. `beta` sets roughness (higher = smoother); `stretch` (x, y)
    elongates features; frequencies outside [lo, hi] (cycles per tile) are removed."""
    rng = np.random.default_rng(seed)
    fx, fy = _grid(n)
    r = np.sqrt((fx / stretch[0]) ** 2 + (fy / stretch[1]) ** 2)
    amp = np.where(r >= lo, 1.0 / np.maximum(r, 1e-6) ** (beta / 2), 0.0)
    if hi is not None:
        amp = np.where(r <= hi, amp, 0.0)
    phase = rng.uniform(0, 2 * np.pi, (n, n))
    spec = amp * np.exp(1j * phase)
    img = np.real(np.fft.ifft2(spec))
    img -= img.min()
    return (img / max(img.max(), 1e-9)).astype(np.float32)


def warp_sample(img, dx, dy):
    """Samples `img` at (x + dx, y + dy) pixels, wrapping, with bilinear filtering."""
    n = img.shape[0]
    y, x = np.mgrid[0:n, 0:n].astype(np.float32)
    xs = (x + dx) % n
    ys = (y + dy) % n
    x0 = np.floor(xs).astype(int)
    y0 = np.floor(ys).astype(int)
    fx = xs - x0
    fy = ys - y0
    x1 = (x0 + 1) % n
    y1 = (y0 + 1) % n
    a = img[y0, x0] * (1 - fx) + img[y0, x1] * fx
    b = img[y1, x0] * (1 - fx) + img[y1, x1] * fx
    return a * (1 - fy) + b * fy


def normal_from_height(h, strength):
    """Tangent-space normal map (OpenGL, +Y up, as glTF and Blender expect) from a periodic height map."""
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5
    nx = -dx * strength
    ny = dy * strength  # image rows run downwards; +V is up
    nz = np.ones_like(h)
    length = np.sqrt(nx * nx + ny * ny + nz * nz)
    return np.stack([nx / length * 0.5 + 0.5, ny / length * 0.5 + 0.5, nz / length * 0.5 + 0.5], axis=-1).astype(np.float32)


def _gray(a):
    return np.repeat(a[..., None], 3, axis=-1)


# ── Sets ─────────────────────────────────────────────────────────────────────


def weave(n=512, threads=96, seed=1):
    """Upholstery weave: `threads` threads per tile each way, with slubs and a soft mottle."""
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n
    warp = np.sin(2 * np.pi * threads * x) ** 2
    weft = np.sin(2 * np.pi * threads * y) ** 2
    checker = (np.floor(threads * x * 2) + np.floor(threads * y * 2)) % 2
    h = np.where(checker > 0, warp, weft) * 0.7 + 0.3 * noise(n, 1.2, seed, lo=40)
    mottle = noise(n, 2.6, seed + 1, lo=1, hi=24)
    slub = noise(n, 1.0, seed + 2, stretch=(1, 30), lo=8)
    albedo = 0.86 + 0.08 * h + 0.06 * (mottle - 0.5) - 0.05 * np.clip(slub - 0.7, 0, 1)
    rough = 0.86 + 0.1 * (1 - h)
    return _gray(np.clip(albedo, 0, 1)), np.clip(rough, 0, 1), h


def linen(n=512, seed=3):
    """Bed linen and curtains: fine plain weave, irregular slub threads, soft creasing."""
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n
    fine = (np.sin(2 * np.pi * 160 * x) * np.sin(2 * np.pi * 160 * y)) * 0.5 + 0.5
    slubs = noise(n, 1.0, seed, stretch=(1, 40), lo=12)
    crease = noise(n, 3.0, seed + 1, stretch=(4, 1), lo=1, hi=10)
    h = 0.35 * fine + 0.25 * slubs + 0.4 * crease
    albedo = 0.92 + 0.05 * (slubs - 0.5) + 0.04 * (crease - 0.5)
    return _gray(np.clip(albedo, 0, 1)), np.clip(0.9 + 0.06 * (1 - fine), 0, 1), h


def wool(n=512, seed=5):
    """Loop-pile rug."""
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n
    loops = (np.sin(2 * np.pi * 64 * x) * np.sin(2 * np.pi * 64 * (y + 0.5 * x))) * 0.5 + 0.5
    fuzz = noise(n, 0.8, seed, lo=60)
    mottle = noise(n, 2.4, seed + 1, lo=1, hi=16)
    h = 0.55 * loops + 0.45 * fuzz
    albedo = 0.84 + 0.1 * h + 0.08 * (mottle - 0.5)
    return _gray(np.clip(albedo, 0, 1)), np.full((n, n), 0.97, np.float32), h


def veneer(n=512, seed=7, figure=1.0):
    """Sliced-wood veneer, grain running along V. Detail map: multiply by the wood's colour."""
    grain = noise(n, 1.6, seed, stretch=(1, 28), lo=3)
    rays = noise(n, 1.0, seed + 1, stretch=(1, 60), lo=30)
    wob = noise(n, 3.0, seed + 2, lo=1, hi=6) * 18
    rings = warp_sample(grain, wob, 0)
    figure_map = np.sin(2 * np.pi * (rings * 3.0 + noise(n, 3.0, seed + 3, lo=1, hi=4))) * 0.5 + 0.5
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n
    bands = np.sin(2 * np.pi * (x * 5 + noise(n, 3.2, seed + 4, lo=1, hi=5) * 1.2)) * 0.5 + 0.5
    tone = 0.62 + 0.28 * rings + 0.07 * bands + 0.12 * figure * (figure_map - 0.5) + 0.07 * (rays - 0.5)
    h = 0.6 * rings + 0.4 * rays
    rough = 0.46 + 0.14 * (1 - rings)
    return _gray(np.clip(tone, 0, 1)), np.clip(rough, 0, 1), h


def oak_planks(n=1024, tile_m=2.0, plank_m=0.19, seed=11, base=(0.70, 0.56, 0.41)):
    """Engineered oak floor: planks along V, staggered butt joints, per-plank tone, bevelled edges.
    Coloured (not a detail map): the floor's own oak tone is baked in."""
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n
    planks = int(round(tile_m / plank_m))
    col = np.floor(x * planks).astype(int)
    rng = np.random.default_rng(seed)
    offsets = rng.uniform(0, 1, planks)
    lengths = rng.choice([0.5, 1.0], planks)  # plank length as a fraction of the tile (1 or 2 m)
    along = (y + offsets[col]) % lengths[col] / lengths[col]
    piece = np.floor((y + offsets[col]) / lengths[col]).astype(int)
    tone_rng = np.random.default_rng(seed + 1)
    tones = tone_rng.normal(0, 0.06, (planks, 8))
    plank_tone = tones[col, piece % 8]
    grain = noise(n, 1.5, seed + 2, stretch=(1, 22), lo=4)
    grain2 = noise(n, 1.0, seed + 3, stretch=(1, 50), lo=40)
    knots = np.clip(noise(n, 2.2, seed + 4, lo=6, hi=40) - 0.82, 0, 1) * 4
    across = (x * planks) % 1.0
    edge = np.minimum(across, 1 - across) * plank_m
    end = np.minimum(along, 1 - along) * lengths[col] * tile_m
    bevel = np.clip(np.minimum(edge, end) / 0.0025, 0, 1)
    shade = 1.0 + plank_tone + 0.14 * (grain - 0.5) + 0.05 * (grain2 - 0.5) - 0.25 * knots
    shade = shade * (0.55 + 0.45 * bevel)
    albedo = np.stack([np.clip(base[i] * shade, 0, 1) for i in range(3)], axis=-1)
    h = 0.5 * bevel + 0.3 * grain + 0.2 * grain2
    rough = np.clip(0.42 + 0.12 * (1 - grain) + 0.25 * (1 - bevel), 0, 1)
    return albedo.astype(np.float32), rough.astype(np.float32), h


def marble(n=1024, seed=13, vein=(0.46, 0.46, 0.48), base=(0.94, 0.93, 0.91), soft=1.0):
    """Honed Carrara-like stone: two or three thin veins crossing each tile on a diagonal, meandering,
    with faint branches over a soft cloud. The vein field is a periodic phase (integer wave numbers
    plus periodic warp), so the slab tiles without seams. Coloured."""
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n
    warp = (noise(n, 3.4, seed, lo=1, hi=4) - 0.5) * 0.55 + (noise(n, 2.2, seed + 1, lo=4, hi=24) - 0.5) * 0.06
    phase = (x * 2 + y * 1 + warp) % 1.0
    main = np.exp(-(np.sin(np.pi * phase) ** 2) / (0.0018 * soft))
    phase2 = (x * 3 - y * 2 + warp * 1.6 + 0.37) % 1.0
    gate = np.clip(noise(n, 2.6, seed + 2, lo=1, hi=6) - 0.45, 0, 1) * 2.2
    branch = np.exp(-(np.sin(np.pi * phase2) ** 2) / (0.0006 * soft)) * gate
    haze = np.exp(-(np.sin(np.pi * phase) ** 2) / 0.03) * 0.18
    fine = noise(n, 1.8, seed + 3, lo=20, hi=200)
    veins = np.clip(main * 0.8 + branch * 0.5 + haze, 0, 1) * (0.65 + 0.35 * fine)
    cloud = noise(n, 2.8, seed + 4, lo=1, hi=12)
    albedo = np.stack([base[i] * (0.975 + 0.035 * (cloud - 0.5)) * (1 - veins) + vein[i] * veins for i in range(3)], axis=-1)
    rough = 0.1 + 0.05 * veins + 0.03 * fine
    return np.clip(albedo, 0, 1).astype(np.float32), rough.astype(np.float32), 0.1 * veins


def quartz(n=512, seed=17):
    """Engineered quartz worktop: near-white with fine sparkle and grey flecks. Detail map."""
    fleck = np.clip(noise(n, 0.4, seed, lo=60) - 0.86, 0, 1) * 5
    cloud = noise(n, 2.6, seed + 1, lo=1, hi=10)
    albedo = 0.97 - 0.25 * fleck + 0.02 * (cloud - 0.5)
    return _gray(np.clip(albedo, 0, 1)), np.full((n, n), 0.14, np.float32) + 0.05 * fleck, 0.05 * fleck


def plaster(n=512, seed=19):
    """Matt painted plaster: very faint mottle and a fine roller texture. Detail map."""
    mottle = noise(n, 2.8, seed, lo=1, hi=10)
    roller = noise(n, 0.9, seed + 1, lo=60)
    albedo = 0.985 + 0.02 * (mottle - 0.5)
    return _gray(np.clip(albedo, 0, 1)), np.full((n, n), 0.9, np.float32), 0.6 * roller + 0.4 * mottle


def tiles(n=1024, tile_m=1.2, size_m=0.6, grout_m=0.003, seed=23, stone=None):
    """Large-format porcelain tiles (`size_m` square) with grout lines. Coloured from `stone` (a marble
    set) when given, else a plain warm grey."""
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n
    k = tile_m / size_m
    gx = np.minimum((x * k) % 1, 1 - (x * k) % 1) * size_m
    gy = np.minimum((y * k) % 1, 1 - (y * k) % 1) * size_m
    joint = np.clip(np.minimum(gx, gy) / grout_m, 0, 1)
    if stone is None:
        cloud = noise(n, 2.6, seed, lo=1, hi=14)
        alb = np.stack([np.full((n, n), c) * (0.98 + 0.05 * (cloud - 0.5)) for c in (0.82, 0.8, 0.77)], axis=-1)
        rough = np.full((n, n), 0.32, np.float32)
    else:
        alb, rough, _ = stone
    grout = np.array([0.62, 0.6, 0.57], np.float32)
    albedo = alb * joint[..., None] + grout * (1 - joint[..., None])
    rough = rough * joint + 0.8 * (1 - joint)
    return albedo.astype(np.float32), rough.astype(np.float32), joint


def brushed(n=512, seed=29):
    """Brushed metal: streaks along U. Detail map."""
    streak = noise(n, 1.0, seed, stretch=(80, 1), lo=20)
    albedo = 0.9 + 0.1 * streak
    return _gray(albedo), (0.28 + 0.14 * streak).astype(np.float32), 0.3 * streak


def leather(n=512, seed=31):
    cells = noise(n, 1.4, seed, lo=40, hi=160)
    pores = np.clip(noise(n, 0.6, seed + 1, lo=120) - 0.7, 0, 1) * 3
    albedo = 0.88 + 0.08 * cells - 0.1 * pores
    return _gray(np.clip(albedo, 0, 1)), (0.5 + 0.15 * cells).astype(np.float32), 0.7 * cells - 0.3 * pores


# Exterior sets (the tower). Coloured.


def travertine(n=1024, tile_m=2.4, panel=(1.2, 0.6), seed=37):
    """Honed travertine cladding in 1.2 × 0.6 m panels with open joints."""
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n
    kx, ky = tile_m / panel[0], tile_m / panel[1]
    row = np.floor(y * ky)
    xs = (x * kx + 0.5 * (row % 2)) % 1
    ys = (y * ky) % 1
    joint = np.clip(np.minimum(np.minimum(xs, 1 - xs) * panel[0], np.minimum(ys, 1 - ys) * panel[1]) / 0.006, 0, 1)
    bands = noise(n, 2.2, seed, stretch=(10, 1), lo=2, hi=60)
    pits = np.clip(noise(n, 0.8, seed + 1, lo=80) - 0.8, 0, 1) * 4
    cloud = noise(n, 2.8, seed + 2, lo=1, hi=10)
    piece = noise(n, 3.0, seed + 3, lo=1, hi=3)
    shade = 0.92 + 0.1 * bands + 0.06 * (cloud - 0.5) + 0.05 * (piece - 0.5) - 0.18 * pits
    base = np.array([0.80, 0.74, 0.64], np.float32)
    albedo = (base * shade[..., None]) * joint[..., None] + np.array([0.3, 0.28, 0.25]) * (1 - joint[..., None])
    return np.clip(albedo, 0, 1).astype(np.float32), (0.62 + 0.1 * pits).astype(np.float32), 0.6 * joint + 0.2 * bands - 0.2 * pits


def concrete(n=512, seed=41, base=(0.74, 0.73, 0.70)):
    cloud = noise(n, 2.6, seed, lo=1, hi=16)
    spots = np.clip(noise(n, 0.6, seed + 1, lo=90) - 0.75, 0, 1) * 3
    shade = 0.96 + 0.08 * (cloud - 0.5) - 0.1 * spots
    albedo = np.array(base, np.float32) * shade[..., None]
    return np.clip(albedo, 0, 1).astype(np.float32), (0.78 + 0.1 * spots).astype(np.float32), 0.5 * cloud - 0.3 * spots


def decking(n=1024, tile_m=2.0, board_m=0.14, seed=43):
    a, r, h = oak_planks(n, tile_m, board_m, seed, base=(0.52, 0.38, 0.27))
    return a, np.clip(r + 0.2, 0, 1), h


def pool_mosaic(n=512, tile_m=0.5, chip_m=0.025, seed=47):
    y, x = np.mgrid[0:n, 0:n].astype(np.float32) / n
    k = tile_m / chip_m
    joint = np.clip(np.minimum(np.minimum((x * k) % 1, 1 - (x * k) % 1), np.minimum((y * k) % 1, 1 - (y * k) % 1)) / 0.08, 0, 1)
    rng = np.random.default_rng(seed)
    cells = rng.normal(0, 0.06, (int(k) + 1, int(k) + 1))
    var = cells[np.floor(y * k).astype(int) % cells.shape[0], np.floor(x * k).astype(int) % cells.shape[1]]
    base = np.array([0.36, 0.66, 0.74], np.float32)
    albedo = (base * (1 + var)[..., None]) * joint[..., None] + 0.85 * (1 - joint[..., None])
    return np.clip(albedo, 0, 1).astype(np.float32), np.full((n, n), 0.2, np.float32), joint


def ripples(n=512, seed=53):
    """Gentle water surface: height for a normal map only."""
    h = noise(n, 2.6, seed, lo=3, hi=40)
    return _gray(np.full((n, n), 1.0, np.float32)), np.full((n, n), 0.03, np.float32), h


def foliage(n=512, seed=59):
    """Leaf clumps: dark gaps and lit leaf faces, for canopies and shrubs. Coloured."""
    leaves = noise(n, 0.9, seed, lo=40, hi=200)
    clump = noise(n, 2.4, seed + 1, lo=2, hi=20)
    t = np.clip(leaves * 0.7 + clump * 0.5 - 0.2, 0, 1)
    dark = np.array([0.08, 0.15, 0.06], np.float32)
    lit = np.array([0.36, 0.48, 0.2], np.float32)
    albedo = dark + (lit - dark) * t[..., None]
    return albedo, np.full((n, n), 0.75, np.float32), t
