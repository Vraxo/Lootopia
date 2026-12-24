"""Builds the tiling PBR surface sets (albedo+height, normal, roughness+AO).

Source art lives in assets/world-src; procedural surfaces are authored height-first so
their normals and occlusion are exact. Output: <out>/<name>_{a,n,r}.png
"""
import sys
import numpy as np
from PIL import Image
from scipy.spatial import cKDTree
from pbr import *  # noqa: F403

SRC, OUT = sys.argv[1], sys.argv[2]
N = 1024


def load(name, size=N):
    im = Image.open(f'{SRC}/{name}.jpg').convert('RGB').resize((size, size), Image.LANCZOS)
    return np.clip(seamless(np.asarray(im, np.float32) / 255.0), 0, 1).astype(np.float32)


def save(name, rgb, h, rough, nstrength, ao=1.0, nsize=None):
    a = np.dstack([rgb, h])
    n = normal_from_height(h, nstrength)
    occ = ao_from_height(h, ao)
    to8 = lambda x: (np.clip(x, 0, 1) * 255 + 0.5).astype(np.uint8)
    Image.fromarray(to8(a), 'RGBA').save(f'{OUT}/{name}_a.png')
    nx, ny = n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5
    nim = Image.fromarray(to8(np.dstack([nx, nx, nx, ny])), 'RGBA')
    if nsize:
        nim = nim.resize((nsize, nsize), Image.LANCZOS)
    nim.save(f'{OUT}/{name}_n.png')
    r = Image.fromarray(to8(np.dstack([rough, rough, rough, occ])), 'RGBA')
    r.resize((512, 512), Image.LANCZOS).save(f'{OUT}/{name}_r.png')
    print(name, 'mean', (rgb.reshape(-1, 3).mean(0) * 255).round(), 'rough', rough.mean().round(2))


yy, xx = np.mgrid[0:N, 0:N].astype(np.float32) / N


def cells(points):
    """Tileable F1/F2 distances + owning cell id for a jittered point set in [0,1)^2."""
    off = np.array([[i, j] for i in (-1, 0, 1) for j in (-1, 0, 1)])
    allp = (points[None] + off[:, None]).reshape(-1, 2)
    d, i = cKDTree(allp).query(np.dstack([xx, yy]).reshape(-1, 2), k=2)
    d = d.reshape(N, N, 2)
    return d[..., 0], d[..., 1], (i[:, 0] % len(points)).reshape(N, N)


def relax(points, it=3):
    for _ in range(it):
        _, _, cid = cells(points)
        for k in range(len(points)):
            m = cid == k
            if not m.any():
                continue
            dx = (xx[m] - points[k, 0] + 0.5) % 1 - 0.5
            dy = (yy[m] - points[k, 1] + 0.5) % 1 - 0.5
            points[k] = (points[k] + [dx.mean(), dy.mean()]) % 1
    return points


# --- Surface set -----------------------------------------------------------------------
g = delight(load('grass_top'), 60, 0.85)
h = height_from_luma(g, [(2, 0.6), (6, 1.0), (20, 0.8)])
g = regrade(g, (66, 104, 42), sat=0.85, contrast=0.8)
save('grass', g, h, np.clip(0.78 + 0.16 * (1 - h), 0, 1), 9, 0.9)

f = delight(load('forest'), 70, 0.7)
h = height_from_luma(f, [(2, 0.8), (6, 1.0), (18, 0.9)])
save('forest', regrade(f, (92, 76, 45), sat=0.9, contrast=0.9), h, 0.82 + 0.14 * (1 - h), 11, 1.0)

d = delight(load('dirt'), 50, 0.8)
h = norm01(height_from_luma(d, [(1.5, 0.7), (5, 1.0), (16, 0.7)]) * 0.8 + noise(N, 1.6, 3, 40, seed=4) * 0.45)
save('dirt', regrade(d, (134, 98, 66), sat=0.72, contrast=1.0), h, 0.84 + 0.12 * (1 - h), 10, 0.9)

v = delight(load('gravel'), 60, 0.8)
h = height_from_luma(v, [(1.5, 0.35), (5, 1.0), (14, 1.0)])
save('gravel', regrade(v, (124, 110, 94), sat=0.75, contrast=0.95), h, 0.70 + 0.24 * (1 - h), 15, 1.2)

r = delight(load('rock'), 90, 0.6)
h = norm01(height_from_luma(r, [(1.5, 0.45), (6, 1.0), (24, 1.1), (60, 0.7)]) + noise(N, 1.3, 12, 160, seed=9) * 0.14)
save('rock', regrade(r, (136, 126, 113), sat=0.95, contrast=0.85), h, 0.68 + 0.22 * (1 - h) + 0.08 * noise(N, 1.4, 6, seed=2), 15, 0.9)

ripple = np.sin((yy * 9 + 0.35 * noise(N, 2.0, 1, 8, seed=30) * 6) * 2 * np.pi) * 0.5 + 0.5
ripple = noise(N, 2.2, 5, 26, stretch=(0.45, 1.6), seed=31) * 0.8 + 0.2 * noise(N, 0.8, 60, seed=32)
grain = noise(N, 0.35, 120, seed=33)
h = norm01(ripple * 0.85 + grain * 0.18)
sand = mix(np.array([196, 168, 122]) / 255.0, np.array([222, 198, 154]) / 255.0, h)
sand = sand * (0.9 + 0.2 * grain[..., None])
save('sand', np.clip(sand, 0, 1).astype(np.float32), h, 0.86 + 0.1 * grain, 7, 0.6)

h = norm01(noise(N, 2.1, 3, 30, seed=40) * 0.8 + noise(N, 1.2, 40, 220, seed=41) * 0.2)
snow = mix(np.array([214, 226, 242]) / 255.0, np.array([244, 248, 252]) / 255.0, h)
save('snow', snow.astype(np.float32), h, 0.62 + 0.25 * (1 - h) - 0.25 * (noise(N, 0.2, 200, seed=42) > 0.86), 6, 0.5)

a = delight(load('asphalt'), 40, 0.8)
h = norm01(height_from_luma(a, [(1.2, 0.8), (4, 1.0), (12, 0.6)]))
save('asphalt', regrade(a, (104, 101, 97), sat=0.9, contrast=0.85), h, 0.74 + 0.16 * (1 - h), 5, 0.8)

# --- Structure set ---------------------------------------------------------------------
for nm, tgt, sat, ns, bands in (
    ('bark_oak', (108, 84, 62), 0.75, 16, [(2, 0.5), (8, 1.0), (24, 0.9)]),
    ('bark_birch', (206, 200, 186), 0.8, 8, [(2, 0.6), (8, 1.0), (24, 0.5)]),
    ('bark_pine', (112, 78, 60), 0.75, 16, [(2, 0.5), (8, 1.0), (24, 0.9)]),
):
    b = delight(load(nm), 80, 0.5)
    h = height_from_luma(b, bands)
    save(nm, regrade(b, tgt, sat=sat, contrast=0.95), h, 0.76 + 0.18 * (1 - h), ns, 1.0, 512)

# Hewn timber: long warped grain around knots, drying checks, soft adze facets.
warp = noise(N, 2.4, 1, 6, stretch=(1.0, 3.5), seed=50) * 0.07
u = xx + warp
knots = np.zeros((N, N), np.float32)
kr = np.random.default_rng(6)
for _ in range(7):
    kx, ky, ks = kr.random(), kr.random(), 0.012 + kr.random() * 0.02
    dx = (xx - kx + 0.5) % 1 - 0.5
    dy = ((yy - ky + 0.5) % 1 - 0.5) * 0.42
    q = np.hypot(dx, dy) / ks
    u += np.sign(dx) * 0.022 * np.exp(-(q ** 2) / 9)
    knots = np.maximum(knots, np.exp(-(q ** 2) * 1.2))
rings = np.sin(u * 2 * np.pi * 22) * 0.5 + 0.5
fibre = noise(N, 0.9, 30, stretch=(1.0, 24.0), seed=51)
fine = noise(N, 0.3, 120, stretch=(1.0, 16.0), seed=52)
checks = smooth(0.80, 0.93, noise(N, 1.1, 14, stretch=(1.0, 30.0), seed=53))
facets = noise(N, 2.4, 3, 9, stretch=(1.0, 1.7), seed=54)
h = norm01(rings * 0.24 + fibre * 0.42 + fine * 0.16 + facets * 0.5 - checks * 0.85 - knots * 0.3)
wood = mix(np.array([92, 72, 54]) / 255.0, np.array([152, 126, 98]) / 255.0, norm01(rings * 0.35 + fibre * 0.6 + facets * 0.25))
wood = mix(wood, np.array([52, 38, 28]) / 255.0, np.clip(checks * 0.85 + knots * 0.6, 0, 1))
wood = mix(wood, np.array([140, 136, 128]) / 255.0, smooth(0.45, 0.9, noise(N, 1.9, 2, 10, seed=55)) * 0.35)
save('wood', wood.astype(np.float32), h, 0.74 + 0.2 * (1 - h), 10, 0.9)

# Painted siding: thin paint over faint grain with worn flecks; tinted per building.
grain = noise(N, 0.8, 20, stretch=(24.0, 1.0), seed=60)
wear = smooth(0.80, 0.97, noise(N, 1.3, 8, stretch=(4.0, 1.0), seed=61)) * smooth(0.35, 0.8, grain)
h = norm01(grain * 0.5 + noise(N, 1.8, 3, 20, seed=62) * 0.3 - wear * 0.7)
paint = mix(np.array([214, 212, 206]) / 255.0, np.array([240, 239, 235]) / 255.0, norm01(grain * 0.6 + noise(N, 1.8, 2, 12, seed=63) * 0.6))
paint = mix(paint, np.array([150, 132, 110]) / 255.0, wear * 0.75)
save('paint', paint.astype(np.float32), h, 0.5 + 0.2 * noise(N, 1.6, 4, seed=64) + 0.25 * wear, 4, 0.5, 512)

# Split shakes: staggered rows; each shake has its own tone, tilt, chipped butt edge.
rows, cols = 8, 7
ry = yy * rows
row = np.floor(ry).astype(int)
sr = np.random.default_rng(71)
tone = np.zeros((N, N), np.float32); lift = np.zeros_like(tone); edge = np.zeros_like(tone)
for rr in range(rows):
    ws = 0.6 + sr.random(cols) * 0.8
    xs = np.concatenate([[0], np.cumsum(ws / ws.sum())]) + sr.random() * 0.5
    band = row == rr
    for cidx in range(cols):
        x0, x1 = xs[cidx], xs[cidx + 1]
        t = ((xx - x0) % 1) / (x1 - x0)
        m = band & (t < 1)
        tone[m] = sr.random(); lift[m] = sr.random() * 0.25
        edge[m] = np.minimum(t[m], 1 - t[m]) * (x1 - x0) * N
butt = (ry - row) + (noise(N, 1.1, 20, 120, stretch=(1, 4.0), seed=72) - 0.5) * 0.07
grain = noise(N, 0.9, 24, stretch=(1.0, 20.0), seed=73)
gap = smooth(1.5, 5.0, edge)
drop = 1 - smooth(0.93, 0.985, butt)
h = np.clip(0.25 + 0.55 * butt + lift + grain * 0.22, 0, 1.2) * gap * drop
h = norm01(h, 0, 100)
sh = mix(np.array([54, 56, 61]) / 255.0, np.array([100, 100, 103]) / 255.0, np.clip(tone * 0.75 + grain * 0.4 - 0.1, 0, 1))
sh = mix(sh, np.array([92, 84, 74]) / 255.0, smooth(0.6, 0.95, tone) * 0.45)
sh = mix(sh, np.array([74, 92, 44]) / 255.0, smooth(0.62, 0.85, noise(N, 1.7, 4, 40, seed=74)) * 0.5 * smooth(0.5, 1, butt))
sh *= (0.25 + 0.75 * np.minimum(gap, drop))[..., None]
save('shingles', np.clip(sh, 0, 1).astype(np.float32), h, 0.72 + 0.2 * (1 - h), 20, 1.0)

# Fieldstone: relaxed cells with rounded profile, per-stone tone, recessed mortar.
pts = relax(np.random.default_rng(81).random((46, 2)))
wx = (noise(N, 1.7, 4, 40, seed=82) - 0.5) * 0.02
d1, d2, cid = cells(pts)
e = (d2 - d1) + wx
st = smooth(0.006, 0.052, e)
cr = np.random.default_rng(83)
ct = cr.random((46, 3))
pal = np.array([[142, 134, 122], [120, 118, 116], [158, 142, 118], [104, 100, 96], [134, 120, 104]]) / 255.0
base = pal[(ct[:, 0] * 5).astype(int)][cid] * (0.82 + 0.36 * ct[:, 1][cid])[..., None]
rough_n = noise(N, 1.3, 8, 200, seed=84)
h = norm01(st * (0.72 + 0.28 * ct[:, 2][cid]) + rough_n * 0.2 * st + 0.08 * noise(N, 0.6, 80, seed=85), 0, 100)
stone = base * (0.78 + 0.4 * rough_n[..., None])
mort = np.array([112, 102, 88]) / 255.0 * (0.8 + 0.3 * noise(N, 0.7, 60, seed=86)[..., None])
stone = mix(mort, stone, smooth(0.012, 0.024, e))
save('fieldstone', np.clip(stone, 0, 1).astype(np.float32), h, 0.76 + 0.18 * (1 - h), 20, 1.0)

# Running-bond brick with chipped arrises.
rows, cols = 12, 4
wob = (noise(N, 1.4, 10, 90, seed=91) - 0.5)
by = yy * rows + wob * 0.10
row = np.floor(by).astype(int) % rows
bx = xx * cols + (row % 2) * 0.5 + wob * 0.04
col = np.floor(bx).astype(int) % cols
fx, fy = bx - np.floor(bx), by - np.floor(by)
e = np.minimum(np.minimum(fx, 1 - fx) * (N / cols), np.minimum(fy, 1 - fy) * (N / rows))
bt = np.random.default_rng(92).random((rows, cols, 2))[row, col]
bn = noise(N, 1.2, 8, seed=93)
st = smooth(2.5, 9, e + (bn - 0.5) * 6)
brick = mix(np.array([118, 60, 44]) / 255.0, np.array([168, 96, 70]) / 255.0, np.clip(bt[..., 0] * 0.8 + bn * 0.4 - 0.1, 0, 1))
brick = mix(brick, np.array([92, 66, 58]) / 255.0, (bt[..., 1] > 0.8) * 0.6)
brick = mix(np.array([150, 138, 122]) / 255.0 * (0.8 + 0.3 * noise(N, 0.7, 60, seed=94)[..., None]), brick, st)
h = norm01(st * (0.8 + 0.2 * bt[..., 1]) + bn * 0.16, 0, 100)
save('brick', np.clip(brick, 0, 1).astype(np.float32), h, 0.78 + 0.16 * (1 - h), 14, 0.9, 512)
