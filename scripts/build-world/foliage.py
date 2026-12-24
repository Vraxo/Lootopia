"""Composes the 2048px foliage atlas (4x4 cells) from rectified painted leaves and drawn needles.

Every leaf is placed as a tilted, cupped surface, so the atlas carries matching per-leaf
normals, translucency and layered occlusion. Output: foliage_{a,n,r}.png
  a = albedo + coverage   n = tangent normal (XXX,Y)   r = translucency (RGB) + occlusion (A)
"""
import sys
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from pbr import smooth, noise

SRC, OUT = sys.argv[1], sys.argv[2]
CELL, SS = 512, 2
S = CELL * SS
sprig = np.asarray(Image.open(f'{SRC}/leaves_oak.jpg').convert('RGB'), np.float32) / 255
# Fill the magenta key with the nearest leaf colour before sampling.
key = sprig[..., 2] > sprig[..., 1] * 0.72
key = ndi.binary_dilation(key, iterations=3)
near = ndi.distance_transform_edt(key, return_distances=False, return_indices=True)
sprig = sprig[near[0], near[1]]
K = sprig.shape[0] / 1568.0

# (base, tip, half width) of unobstructed leaves in the source sprig.
LEAVES = [((705, 632), (450, 712), 66), ((665, 530), (405, 463), 58), ((612, 402), (367, 332), 58), ((588, 1047), (341, 1172), 58),
          ((1040, 875), (1300, 950), 62), ((1133, 772), (1355, 768), 42), ((955, 508), (1192, 414), 52), ((645, 1022), (661, 754), 64),
          ((930, 1168), (1003, 930), 60), ((868, 1268), (1026, 1402), 54), ((966, 1207), (1187, 1317), 54), ((655, 375), (744, 131), 58)]
TH, TW = 192, 96


def profile(t, p=0.62, tip=1.15):
    return np.sin(np.pi * np.clip(t, 0, 1) ** p) ** (tip * 0.8)


def rectify(b, t, w):
    b, t = np.array(b, float) * K, np.array(t, float) * K
    d = t - b
    n = np.array([-d[1], d[0]]) / np.hypot(*d)
    v, u = np.mgrid[0:TH, 0:TW]
    tt = 0.03 + 0.93 * v / (TH - 1)
    ss = (u / (TW - 1) * 2 - 1) * 0.9
    ww = w * K * np.maximum(profile(tt, 0.72, 0.95), 0.05)
    x = b[0] + d[0] * tt + n[0] * ss * ww
    y = b[1] + d[1] * tt + n[1] * ss * ww
    c = np.stack([ndi.map_coordinates(sprig[..., i], [y, x], order=1) for i in range(3)], -1)
    # keep vein/shade detail, drop the baked highlight gradient
    l = c.mean(-1, keepdims=True)
    lo = np.stack([ndi.gaussian_filter(c[..., i], 16) for i in range(3)], -1)
    return np.clip(0.55 * c + 0.45 * c * (l.mean() / np.maximum(lo.mean(-1, keepdims=True), 0.05)), 0, 1)


TEX = [rectify(*l) for l in LEAVES]
MEAN = np.mean([t.reshape(-1, 3).mean(0) for t in TEX], 0)
yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)


class Card:
    def __init__(self):
        self.rgb = np.zeros((S, S, 3), np.float32)
        self.a = np.zeros((S, S), np.float32)
        self.n = np.zeros((S, S, 3), np.float32)
        self.n[..., 2] = 1
        self.tr = np.full((S, S), 0.9, np.float32)
        self.ao = np.ones((S, S), np.float32)

    def put(self, box, m, rgb, nrm, tr, shadow=0.42, spread=9, ao=1.0):
        y0, y1, x0, x1 = box
        if shadow:
            p = int(spread * 3)
            Y0, Y1, X0, X1 = max(0, y0 - p), min(S, y1 + p), max(0, x0 - p), min(S, x1 + p)
            big = np.zeros((Y1 - Y0, X1 - X0), np.float32)
            big[y0 - Y0:y1 - Y0, x0 - X0:x1 - X0] = m
            self.ao[Y0:Y1, X0:X1] *= 1 - shadow * ndi.gaussian_filter(big, spread)
        k = m[..., None]
        sl = (slice(y0, y1), slice(x0, x1))
        self.rgb[sl] = self.rgb[sl] * (1 - k) + rgb * k
        self.n[sl] = self.n[sl] * (1 - k) + nrm * k
        self.tr[sl] = self.tr[sl] * (1 - m) + tr * m
        self.ao[sl] = self.ao[sl] * (1 - m) + ao * m
        self.a[sl] = np.maximum(self.a[sl], m)

    def leaf(self, x, y, ang, length, width, r, tilt=0.0, roll=0.0, tint=(1, 1, 1), shape=(0.62, 1.15), serrate=0.0, val=1.0, droop=0.5, ao=1.0, shadow=0.42, tex=None):
        """ang: growth direction (0 = up); tilt foreshortens toward/away; roll banks the blade."""
        L = length * np.cos(tilt)
        d = np.array([np.sin(ang), -np.cos(ang)])
        n = np.array([d[1], -d[0]])
        W = width * max(0.35, np.cos(roll))
        R = L + W + 3
        x0, x1 = int(max(0, x + min(0, d[0] * L) - W - 3)), int(min(S, x + max(0, d[0] * L) + W + 4))
        y0, y1 = int(max(0, y + min(0, d[1] * L) - W - 3)), int(min(S, y + max(0, d[1] * L) + W + 4))
        if x1 - x0 < 3 or y1 - y0 < 3:
            return
        px, py = xx[y0:y1, x0:x1] - x, yy[y0:y1, x0:x1] - y
        t = (px * d[0] + py * d[1]) / L
        s = px * n[0] + py * n[1]
        s = s - np.sin(np.clip(t, 0, 1) * np.pi) * W * 0.12 * np.sign(roll + 1e-3)
        w = W * profile(t, *shape)
        if serrate:
            w = w * (1 - serrate * (np.abs((t * 13) % 1 - 0.5) * 2) ** 1.5)
        q = s / np.maximum(w, 1e-3)
        m = np.clip((w - np.abs(s)) * 0.9 + 0.5, 0, 1) * ((t > 0) & (t < 1))
        tx = TEX[r.integers(len(TEX))] if tex is None else tex
        c = np.stack([ndi.map_coordinates(tx[..., i], [np.clip(t, 0, 1) * (TH - 1), (np.clip(q, -1, 1) * 0.5 + 0.5) * (TW - 1)], order=1) for i in range(3)], -1)
        c = np.clip(c * np.array(tint) * val, 0, 1)
        c *= (1 - 0.16 * np.exp(-((np.abs(q) - 1) / 0.12) ** 2))[..., None] * (0.86 + 0.14 * smooth(0, 0.35, t))[..., None]
        # cupped cross-section + tip droop, then bank/tilt the whole blade
        ns = 0.55 * q + 0.55 * np.sin(roll)
        nt = -0.35 * np.sin(tilt) + droop * (np.clip(t, 0, 1) - 0.4)
        nx, ny = n[0] * ns + d[0] * nt, -(n[1] * ns + d[1] * nt)
        nz = np.ones_like(nx) * 0.95
        nn = np.stack([nx, ny, nz], -1)
        nn /= np.linalg.norm(nn, axis=-1, keepdims=True)
        vein = np.exp(-(q / 0.10) ** 2)
        self.put((y0, y1, x0, x1), m.astype(np.float32), c, nn, 0.95 - 0.35 * vein, shadow, max(4, width * 0.22), ao)

    def twig(self, p0, p1, w0, w1, col=(0.36, 0.27, 0.19), shadow=0.25):
        p0, p1 = np.array(p0, float), np.array(p1, float)
        d = p1 - p0
        L = np.hypot(*d) + 1e-6
        d /= L
        W = max(w0, w1) + 2
        x0, x1 = int(max(0, min(p0[0], p1[0]) - W)), int(min(S, max(p0[0], p1[0]) + W + 1))
        y0, y1 = int(max(0, min(p0[1], p1[1]) - W)), int(min(S, max(p0[1], p1[1]) + W + 1))
        if x1 <= x0 or y1 <= y0:
            return
        px, py = xx[y0:y1, x0:x1] - p0[0], yy[y0:y1, x0:x1] - p0[1]
        t = np.clip((px * d[0] + py * d[1]) / L, 0, 1)
        ex, ey = px - d[0] * L * t, py - d[1] * L * t
        s = ex * d[1] - ey * d[0]
        w = w0 + (w1 - w0) * t
        m = np.clip(w - np.hypot(ex, ey) + 0.5, 0, 1)
        q = np.clip(s / np.maximum(w, 0.5), -1, 1)
        nn = np.stack([d[1] * q * 0.8, d[0] * q * 0.8, np.sqrt(1 - 0.64 * q * q)], -1)
        self.put((y0, y1, x0, x1), m.astype(np.float32), np.array(col) * (0.8 + 0.3 * (1 - np.abs(q)))[..., None], nn, 0.25, shadow, 5)

    def finish(self):
        """Premultiplied downsample + colour bleed so mips never pick up a halo."""
        a = self.a
        pm = np.dstack([self.rgb * a[..., None], a, self.n * a[..., None], self.tr * a, self.ao * a])
        q = pm.reshape(CELL, SS, CELL, SS, -1).mean((1, 3))
        al = q[..., 3]
        fill, acc, w = np.zeros_like(q), np.zeros_like(q), np.zeros_like(al)
        for s in (2, 6, 18, 60):
            b = np.stack([ndi.gaussian_filter(q[..., i], s) for i in range(q.shape[-1])], -1)
            k = np.clip(1 - w, 0, 1) * np.clip(b[..., 3] * 40, 0, 1)
            fill += b / np.maximum(b[..., 3:4], 1e-4) * k[..., None]
            w += k
        fill /= np.maximum(w, 1e-4)[..., None]
        o = np.where(al[..., None] > 0.02, q / np.maximum(al[..., None], 1e-3), fill)
        n = o[..., 4:7]
        n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-3)
        return o[..., :3], al, n, o[..., 7], o[..., 8]


def tint_to(target, r, var=0.1):
    t = np.array(target) / 255.0 / MEAN
    return t * (1 + (r.random(3) - 0.5) * var) * (0.88 + r.random() * 0.24)


def cluster(seed, count, L, W, target, tipcol, radius, shape=(0.62, 1.15), serrate=0.0, hang=0.0, open_=0.0):
    """End-of-branch rosette: outer leaves first, young bright leaves on top at the centre."""
    r = np.random.default_rng(seed)
    c = Card()
    cx, cy = S * 0.5, S * 0.53
    tips = []
    for i in range(7):
        a = i / 7 * 2 * np.pi + r.random() * 0.6
        q = radius * (0.55 + 0.35 * r.random())
        p = (cx + np.sin(a) * q, cy - np.cos(a) * q * 0.95)
        c.twig((cx, cy + S * 0.05), p, 7, 3)
        tips.append((p, a))
    order = []
    for i in range(count):
        ring = (1 - i / count)
        a = i * 2.39996 + r.normal() * 0.25
        rad = radius * (0.10 + 0.78 * ring ** 0.75) * (0.85 + 0.3 * r.random())
        order.append((ring, a, rad))
    for ring, a, rad in order:
        x, y = cx + np.sin(a) * rad, cy - np.cos(a) * rad * 0.96
        g = a + r.normal() * 0.42
        if hang:
            g = np.arctan2(np.sin(g) * (1 - hang), np.cos(g) * (1 - hang) - hang)
        young = np.clip(1.15 - ring * 1.2 + r.normal() * 0.18, 0, 1)
        col = np.array(target) * (1 - young) + np.array(tipcol) * young
        ln = L * (0.72 + 0.4 * r.random()) * (0.80 + 0.28 * ring)
        c.leaf(x, y, g, ln, W * ln / L * (0.88 + 0.24 * r.random()), r, tilt=0.15 + (1 - ring) * 0.75 * r.random(), roll=r.normal() * 0.55,
               tint=tint_to(col, r), shape=shape, serrate=serrate, val=0.80 + 0.26 * (1 - ring), ao=0.72 + 0.28 * (1 - ring) ** 0.6)
    return c


def spray(seed, L, W, target, tipcol, n=13, hang=0.35, shape=(0.62, 1.15), serrate=0.0, side=5):
    """Flat side branch with alternating leaves along forked twigs (base at bottom centre)."""
    r = np.random.default_rng(seed)
    c = Card()
    base = np.array([S * 0.5, S * 0.97])
    top = np.array([S * (0.5 + r.normal() * 0.05), S * 0.20])
    ax = [(base + (top - base) * t + np.array([np.sin(t * 5) * S * 0.02, 0]), 0.0) for t in np.linspace(0, 1, 9)]
    stems = [(ax[0][0], ax[-1][0], 9, 3)]
    for i in range(side):
        t = 0.12 + 0.72 * i / side
        p = base + (top - base) * t
        sgn = 1 if i % 2 else -1
        a = sgn * (0.95 - 0.35 * t + r.normal() * 0.08)
        ln = S * (0.40 - 0.18 * t)
        stems.append((p, p + np.array([np.sin(a), -np.cos(a)]) * ln, 6, 2.5))
    for p, q, a, b in stems:
        c.twig(p, q, a, b)
    todo = []
    for p, q, *_ in stems:
        d = q - p
        ln = np.hypot(*d)
        a = np.arctan2(d[0], -d[1])
        k = max(4, int(ln / S * n * 1.7))
        for i in range(k):
            t = 0.22 + 0.78 * (i + 0.5) / k
            todo.append((t, p + d * t, a + (1 if i % 2 else -1) * (0.85 - 0.35 * t) + r.normal() * 0.15))
        todo.append((1.0, q, a))
    r.shuffle(todo)
    todo.sort(key=lambda e: e[1][1] < S * 0.55 and r.random() < 0.5)
    for t, p, a in todo:
        a = np.arctan2(np.sin(a), np.cos(a) - hang * 0.8)
        young = np.clip(t * 0.9 - 0.25 + r.normal() * 0.2, 0, 1)
        col = np.array(target) * (1 - young) + np.array(tipcol) * young
        ln = L * (0.75 + 0.4 * r.random())
        c.leaf(p[0], p[1], a, ln, W * ln / L, r, tilt=abs(r.normal()) * 0.4, roll=r.normal() * 0.5, tint=tint_to(col, r), shape=shape, serrate=serrate,
               val=0.86 + 0.2 * r.random(), ao=0.78 + 0.22 * r.random())
    return c


def needles(c, p, q, a0, ln, step, r, dark, light, wid=2.7, spread=0.95, two=True):
    d = np.array(q) - np.array(p)
    L = np.hypot(*d)
    a = np.arctan2(d[0], -d[1])
    k = int(L / step)
    for i in range(k):
        t = i / k
        b = np.array(p) + d * t
        for sgn in ((-1, 1) if two else (r.choice([-1, 1]),)):
            aa = a + sgn * (spread - 0.45 * t + r.normal() * 0.14)
            l = ln * (0.75 + 0.4 * r.random()) * (1 - 0.35 * t)
            e = b + np.array([np.sin(aa), -np.cos(aa)]) * l
            m = np.clip(r.random() * 0.8 + 0.25 * t, 0, 1)
            c.twig(b, e, wid, wid * 0.45, np.array(dark) * (1 - m) + np.array(light) * m, shadow=0.10)
    for sgn in range(3):
        aa = a + (sgn - 1) * 0.25
        e = np.array(q) + np.array([np.sin(aa), -np.cos(aa)]) * ln * 0.7
        c.twig(q, e, wid, wid * 0.45, light, shadow=0.05)


def bough(seed, dark, light, droop=0.35):
    """Conifer branch: central rib, drooping side shoots, dense two-ranked needles."""
    r = np.random.default_rng(seed)
    c = Card()
    base, tip = np.array([S * 0.5, S * 0.985]), np.array([S * 0.5, S * 0.10])
    c.twig(base, tip, 10, 3, (0.33, 0.24, 0.17))
    shoots = []
    for i in range(15):
        t = 0.05 + 0.86 * i / 15
        p = base + (tip - base) * t
        for sgn in (-1, 1):
            a = sgn * (1.02 - 0.28 * t + r.normal() * 0.07)
            ln = S * (0.44 * (1 - t) ** 0.8 + 0.07) * (0.85 + 0.25 * r.random()) * min(1, 0.6 + t * 3)
            q = p + np.array([np.sin(a), -np.cos(a) + droop * 0.5]) * ln
            shoots.append((p, q, ln))
    for p, q, ln in shoots:
        c.twig(p, q, 4.5, 2, (0.34, 0.25, 0.17))
        if ln > S * 0.2:
            for u in (0.4, 0.66):
                m = p + (q - p) * u
                aa = np.arctan2((q - p)[0], -(q - p)[1])
                for sgn in (-1, 1):
                    e = m + np.array([np.sin(aa + sgn * 0.7), -np.cos(aa + sgn * 0.7)]) * ln * 0.34
                    needles(c, m, e, 0, 34, 5.5, r, dark, light)
        needles(c, p, q, 0, 38, 5.0, r, dark, light)
    needles(c, base + (tip - base) * 0.15, tip, 0, 40, 5.0, r, dark, light)
    return c


def pine_tuft(seed, dark, light):
    """Scots pine: a burst of short upturned shoots, each a brush of long paired needles."""
    r = np.random.default_rng(seed)
    c = Card()
    mid = np.array([S * 0.5, S * 0.53])
    shoots = []
    for ring, n, reach in ((0, 9, 0.27), (1, 7, 0.17), (2, 4, 0.07)):
        for i in range(n):
            a = (i + ring * 0.5 + r.random() * 0.45) / n * 2 * np.pi
            shoots.append((ring, a, S * reach * (0.82 + 0.36 * r.random())))
    for ring, a, ln in shoots:
        tip = mid + np.array([np.sin(a), -np.cos(a) * 0.94]) * ln
        c.twig(mid, tip, 6, 3, (0.42, 0.27, 0.17))
        k = 0.72 + 0.16 * ring
        for pas in range(3):
            lo, hi = np.array(dark) * (k + 0.1 * pas), np.array(light) * (k + 0.1 * pas)
            needles(c, mid + (tip - mid) * 0.25, tip, 0, S * (0.150 - 0.018 * pas), 9.0, r, lo, hi, wid=3.4, spread=1.12 - 0.26 * pas)
        # needles crowd into a rosette at the bud
        for j in range(22):
            aa = a + r.normal() * 0.85
            l = S * 0.125 * (0.7 + 0.45 * r.random())
            m = r.random()
            c.twig(tip, tip + np.array([np.sin(aa), -np.cos(aa)]) * l, 3.4, 1.4, (np.array(dark) * (1 - m) + np.array(light) * m) * (k + 0.25), shadow=0.10)
    return c


def fern(seed):
    r = np.random.default_rng(seed)
    c = Card()
    base, tip = np.array([S * 0.5, S * 0.98]), np.array([S * 0.52, S * 0.05])
    c.twig(base, tip, 7, 2, (0.30, 0.36, 0.14))
    for i in range(24):
        t = 0.10 + 0.88 * i / 24
        p = base + (tip - base) * t
        ln = S * 0.40 * np.sin(np.pi * (0.16 + 0.84 * t) ** 0.8) ** 0.8 * (0.94 + 0.12 * r.random())
        for sgn in (-1, 1):
            a = sgn * (1.18 - 0.35 * t)
            d = np.array([np.sin(a), -np.cos(a)])
            c.twig(p, p + d * ln, 2.5, 1.2, (0.34, 0.42, 0.16), 0.1)
            k = max(3, int(ln / 17))
            for j in range(k):
                u = (j + 0.4) / k
                m = p + d * ln * u
                for s2 in (-1, 1):
                    l = 42 * (1 - u * 0.62) * (0.7 + 0.3 * np.sin(np.pi * t))
                    c.leaf(m[0], m[1], a + s2 * 0.95, l, l * 0.30, r, roll=s2 * 0.3, tint=tint_to((74 + 24 * u, 118 + 20 * u, 44), r), val=0.95, shadow=0.16)
    return c


def bloom(c, cx, cy, R, petals, col, core, r, rows=1, shape=(0.95, 0.7), wid=0.36, corer=0.24):
    flat = np.ones((TH, TW, 3), np.float32)
    v, u = np.mgrid[0:TH, 0:TW] / np.array([TH, TW])[:, None, None]
    flat *= (0.82 + 0.18 * v + 0.05 * np.sin(u * 40))[..., None]
    for k in range(rows):
        rr = R * (1 - k * 0.24)
        for i in range(petals):
            a = (i + 0.5 * k) / petals * 2 * np.pi + r.normal() * 0.06
            t = np.array(col) / 255 * (0.90 + 0.16 * r.random())
            c.leaf(cx + np.sin(a) * rr * 0.10, cy - np.cos(a) * rr * 0.10, a, rr * 0.92, rr * wid, r, tilt=0.1 + 0.25 * k, roll=r.normal() * 0.25, tint=t, shape=shape, tex=flat, droop=0.9, shadow=0.30)
    for i in range(70):
        a, q = r.random() * 6.283, np.sqrt(r.random()) * R * corer
        x, y = cx + np.cos(a) * q, cy + np.sin(a) * q
        f = 1 - q / (R * corer) * 0.45
        c.twig((x, y), (x + 0.1, y), R * 0.045, R * 0.045, np.array(core) / 255 * f, 0.25)


def blooms(seed):
    r = np.random.default_rng(seed)
    c = Card()
    H = S // 2
    bloom(c, H * 0.5, H * 0.5, H * 0.46, 8, (250, 204, 34), (214, 132, 20), r, rows=2, wid=0.34)
    bloom(c, H * 1.5, H * 0.5, H * 0.46, 5, (255, 220, 60), (228, 160, 30), r, rows=2, wid=0.44)
    bloom(c, H * 0.5, H * 1.5, H * 0.46, 15, (246, 246, 240), (240, 184, 40), r, rows=1, wid=0.17, corer=0.27)
    bloom(c, H * 1.5, H * 1.5, H * 0.46, 7, (214, 116, 196), (250, 214, 96), r, rows=2, wid=0.36, corer=0.18)
    return c


def lupin(seed):
    r = np.random.default_rng(seed)
    c = Card()
    flat = np.ones((TH, TW, 3), np.float32) * (0.75 + 0.25 * np.linspace(0, 1, TH))[:, None, None]
    c.twig((S * 0.5, S * 0.99), (S * 0.5, S * 0.06), 9, 4, (0.36, 0.44, 0.22))
    for i in range(26):
        t = i / 26
        y = S * (0.70 - 0.62 * t)
        w = S * 0.17 * (1 - t * 0.82) + 10
        for j in range(7):
            f = (j / 6 * 2 - 1)
            f = f + r.normal() * 0.08
            a = f * 1.25
            col = np.array([150, 92, 214]) * (1 - t) + np.array([206, 136, 236]) * t
            if r.random() < 0.18:
                col = np.array([236, 170, 226])
            c.leaf(S * 0.5 + f * w * 0.25, y + abs(f) * 10, a, w * (0.85 + 0.3 * r.random()), w * 0.34, r, tilt=0.2, roll=-f * 0.8, tint=col / 255 * (0.8 + 0.3 * r.random()), shape=(0.9, 0.7), tex=flat, shadow=0.3)
    for sgn in (-1, 1):
        for k in range(3):
            c.leaf(S * 0.5, S * (0.95 - k * 0.07), sgn * (1.0 - 0.15 * k), S * 0.26, S * 0.035, r, roll=sgn * 0.3, tint=tint_to((84, 138, 60), r))
    return c


def dock(seed):
    r = np.random.default_rng(seed)
    c = Card()
    for i, (a, l) in enumerate([(-0.62, 0.72), (0.66, 0.70), (-0.32, 0.86), (0.34, 0.84), (0.02, 0.94)]):
        c.leaf(S * 0.5 + a * 20, S * 0.985, a, S * l, S * 0.13, r, roll=a, tint=tint_to((92, 146, 52), r), shape=(0.8, 0.8), val=0.95)
    return c


def seedgrass(seed):
    """Tall flowering grass: thin arching stems with feathery ochre seed heads."""
    r = np.random.default_rng(seed)
    c = Card()
    for i in range(26):
        a = (i / 25 - 0.5) * 1.15 + r.normal() * 0.05
        h = S * (0.62 + 0.34 * r.random()) * (1 - abs(a) * 0.3)
        p = np.array([S * 0.5 + a * 60, S * 0.99])
        pts = [p + np.array([np.sin(a * (0.35 + 1.3 * t)) * h * t, -np.cos(a * 0.8 * t) * h * t]) for t in np.linspace(0, 1, 9)]
        head = r.random() < 0.55
        g = np.array([0.42, 0.50, 0.20]) * (0.8 + 0.3 * r.random())
        o = np.array([0.78, 0.66, 0.38]) * (0.85 + 0.25 * r.random())
        for k in range(8):
            t = k / 8
            c.twig(pts[k], pts[k + 1], 5.5 * (1 - t) + 1.8, 5.5 * (1 - t - 0.12) + 1.8, g * (1 - t) + o * t, 0.12)
        if head:
            for k in range(26):
                t = 0.70 + 0.30 * k / 26
                j = min(7, int(t * 8)); u = t * 8 - j
                b = pts[j] * (1 - u) + pts[j + 1] * u
                aa = a * 1.6 + (1 if k % 2 else -1) * 0.5
                c.leaf(b[0], b[1], aa, 26 * (1.3 - t * 0.6), 5.5, r, tint=o / MEAN * 0.85, shadow=0.1)
    return c


OAK, OAKT = (60, 100, 36), (118, 158, 52)
BIR, BIRT = (88, 128, 44), (154, 182, 66)
SHR, SHRT = (54, 92, 38), (104, 148, 56)
cards = [
    cluster(1, 104, S * 0.165, S * 0.056, OAK, OAKT, S * 0.37),
    cluster(2, 88, S * 0.180, S * 0.060, OAK, OAKT, S * 0.36),
    spray(3, S * 0.150, S * 0.050, OAK, OAKT, n=20, side=7),
    cluster(4, 130, S * 0.118, S * 0.046, BIR, BIRT, S * 0.41, shape=(0.5, 1.2), serrate=0.10, hang=0.25),
    spray(5, S * 0.110, S * 0.042, BIR, BIRT, n=28, hang=0.6, shape=(0.5, 1.2), serrate=0.10, side=9),
    bough(6, (0.10, 0.20, 0.10), (0.28, 0.42, 0.16)),
    pine_tuft(7, (0.13, 0.23, 0.12), (0.42, 0.54, 0.24)),
    cluster(8, 150, S * 0.112, S * 0.042, SHR, SHRT, S * 0.42, shape=(0.75, 0.9)),
    spray(9, S * 0.105, S * 0.040, SHR, SHRT, n=30, hang=0.1, shape=(0.75, 0.9), side=8),
    fern(10),
    dock(11),
    seedgrass(12),
    blooms(13),
    lupin(14),
    cluster(15, 96, S * 0.150, S * 0.064, (156, 92, 34), (208, 142, 50), S * 0.385, shape=(0.5, 1.2), serrate=0.14),
    spray(16, S * 0.135, S * 0.055, (160, 90, 34), (212, 146, 52), n=22, shape=(0.5, 1.2), serrate=0.14),
]
A = np.zeros((2048, 2048, 4)); Nn = np.zeros((2048, 2048, 4)); R = np.zeros((2048, 2048, 4))
for i, c in enumerate(cards):
    rgb, al, n, tr, ao = c.finish()
    sl = (slice((i // 4) * CELL, (i // 4 + 1) * CELL), slice((i % 4) * CELL, (i % 4 + 1) * CELL))
    # guard band keeps neighbouring cells from bleeding through the mip chain
    edge = np.minimum.reduce([np.arange(CELL)[None].repeat(CELL, 0), np.arange(CELL)[::-1][None].repeat(CELL, 0), np.arange(CELL)[:, None].repeat(CELL, 1), np.arange(CELL)[::-1][:, None].repeat(CELL, 1)])
    al = al * smooth(1, 5, edge)
    A[sl] = np.dstack([rgb, al])
    x, y = n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5
    Nn[sl] = np.dstack([x, x, x, y])
    R[sl] = np.dstack([tr, tr, tr, ao])
    print(i, 'coverage %.2f' % (al > 0.5).mean(), end=' ')
u8 = lambda x: (np.clip(x, 0, 1) * 255 + 0.5).astype(np.uint8)
Image.fromarray(u8(A), 'RGBA').save(f'{OUT}/foliage_a.png')
Image.fromarray(u8(Nn), 'RGBA').resize((1024, 1024), Image.LANCZOS).save(f'{OUT}/foliage_n.png')
Image.fromarray(u8(R), 'RGBA').resize((1024, 1024), Image.LANCZOS).save(f'{OUT}/foliage_r.png')
