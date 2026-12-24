"""Raymarches a cumulus deck + cirrus sheet into a hemispherical panorama.

R = sun transmittance, G = ambient visibility (cloud tops vs bases), B = cirrus density, A = cumulus coverage.
u = azimuth (0..2pi from +X towards +Z), v = 0 at zenith .. 1 at 2 degrees below the horizon.
"""
import sys
import numpy as np
from numba import njit, prange
from PIL import Image

OUT = sys.argv[1]
W, H = int(sys.argv[2]) if len(sys.argv) > 2 else 4096, int(sys.argv[3]) if len(sys.argv) > 3 else 1024
SUN = np.array([-32.0, 52.0, 25.0]); SUN /= np.linalg.norm(SUN)
SUN = np.array([SUN[0], 0.52, SUN[2]]); SUN /= np.linalg.norm(SUN)  # slightly lower key light: longer internal shading


@njit(inline='always')
def h3(x, y, z):
    n = (x * 374761393 + y * 668265263 + z * 1274126177) & 0x7fffffff
    n = ((n ^ (n >> 13)) * 1274126177) & 0x7fffffff
    return ((n ^ (n >> 16)) & 0xffff) / 65535.0


@njit(inline='always')
def vnoise(x, y, z):
    ix, iy, iz = int(np.floor(x)), int(np.floor(y)), int(np.floor(z))
    fx, fy, fz = x - ix, y - iy, z - iz
    fx, fy, fz = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy), fz * fz * (3 - 2 * fz)
    a = h3(ix, iy, iz) * (1 - fx) + h3(ix + 1, iy, iz) * fx
    b = h3(ix, iy + 1, iz) * (1 - fx) + h3(ix + 1, iy + 1, iz) * fx
    c = h3(ix, iy, iz + 1) * (1 - fx) + h3(ix + 1, iy, iz + 1) * fx
    d = h3(ix, iy + 1, iz + 1) * (1 - fx) + h3(ix + 1, iy + 1, iz + 1) * fx
    return (a * (1 - fy) + b * fy) * (1 - fz) + (c * (1 - fy) + d * fy) * fz


@njit(inline='always')
def worley(x, y, z):
    ix, iy, iz = int(np.floor(x)), int(np.floor(y)), int(np.floor(z))
    m = 9.0
    for a in range(-1, 2):
        for b in range(-1, 2):
            for c in range(-1, 2):
                px = ix + a + h3(ix + a, iy + b, iz + c)
                py = iy + b + h3(ix + a + 71, iy + b, iz + c)
                pz = iz + c + h3(ix + a, iy + b + 53, iz + c)
                d = (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2
                if d < m:
                    m = d
    return np.sqrt(m)


@njit(inline='always')
def density(x, y, z, detail):
    """Slab y in [0,1]; x/z in cloud units (one large cumulus is ~3 units wide)."""
    if y < 0 or y > 1:
        return 0.0
    cov = 0.62 * vnoise(x * 0.23 + 7.3, 0.5, z * 0.23 - 3.1) + 0.38 * vnoise(x * 0.55 - 2.7, 4.5, z * 0.55 + 8.8)
    cov = (cov - 0.43) / 0.27
    if cov <= 0:
        return 0.0
    cov = min(cov, 1.0)
    # flat-ish bases, domed tops whose height follows local coverage
    top = 0.22 + 0.78 * cov
    prof = min(y / 0.07, 1.0) * max(0.0, 1.0 - (y / top) ** 2.4)
    if prof <= 0:
        return 0.0
    b = 1.0 - worley(x * 1.05, y * 1.25, z * 1.05)
    b = 0.62 * b + 0.38 * (1.0 - worley(x * 2.3 + 3.0, y * 2.7, z * 2.3))
    d = b * prof * (0.42 + 0.75 * cov) - 0.27
    if d <= 0:
        return 0.0
    if detail:
        e = 0.55 * worley(x * 5.1, y * 5.6, z * 5.1) + 0.30 * worley(x * 11.0, y * 11.5, z * 11.0) + 0.15 * vnoise(x * 24, y * 24, z * 24)
        d -= e * 0.175 * (1.0 - min(d * 2.0, 0.8))
    return max(d, 0.0)


@njit(parallel=True, fastmath=True)
def render(W, H, sx, sy, sz):
    out = np.zeros((H, W, 4), np.float32)
    BASE, THICK, SCALE = 1.0, 0.80, 1.12
    for j in prange(H):
        el = (1 - (j + 0.5) / H) ** 1.45 * (np.pi / 2 + 0.03) - 0.03
        dy = np.sin(el); r = np.cos(el)
        for i in range(W):
            az = (i + 0.5) / W * 2 * np.pi
            dx, dz = np.cos(az) * r, np.sin(az) * r
            # curved shell so distant banks stack up on the horizon instead of smearing out
            R = 26.0
            by = dy * R
            t0 = -by + np.sqrt(by * by + 2 * R * BASE + BASE * BASE)
            t1 = -by + np.sqrt(by * by + 2 * R * (BASE + THICK) + (BASE + THICK) ** 2)
            n = int(min(110, 46 + (t1 - t0) * 14))
            dt = (t1 - t0) / n
            T, L, A = 1.0, 0.0, 0.0
            t = t0 + dt * h3(i, j, 7)
            for s in range(n):
                px, py, pz = dx * t, dy * t, dz * t
                alt = np.sqrt(px * px + (py + R) ** 2 + pz * pz) - R
                y = (alt - BASE) / THICK
                X, Z = px * SCALE + 11.0, pz * SCALE - 5.0
                d = density(X, y, Z, t < 14)
                if d > 0.002:
                    tau = 0.0
                    ls = 0.05
                    lx, ly, lz = X, y, Z
                    for k in range(6):
                        lx += sx * ls * SCALE; ly += sy * ls / THICK; lz += sz * ls * SCALE
                        tau += density(lx, ly, lz, k < 2) * ls * SCALE
                        ls *= 1.45
                    beer = np.exp(-tau * 15.0) * 0.74 + np.exp(-tau * 3.2) * 0.26
                    powder = 1 - 0.45 * np.exp(-d * 9.0)
                    a = 1 - np.exp(-d * dt * SCALE * 30.0)
                    L += T * a * beer * powder
                    A += T * a * (0.25 + 0.75 * min(max(y * 1.25, 0.0), 1.0))
                    T *= 1 - a
                    if T < 0.01:
                        break
                t += dt
            al = 1 - T
            out[j, i, 0] = L / max(al, 1e-3)
            out[j, i, 1] = A / max(al, 1e-3)
            out[j, i, 3] = al
            # cirrus: stretched, domain-warped filaments on a higher shell
            q = 2.6 / (max(dy, 0.0) + 0.16)
            cx, cz = dx * q, dz * q
            wx = vnoise(cx * 0.7, 1.5, cz * 0.7) * 1.6; wz = vnoise(cx * 0.7, 6.5, cz * 0.7) * 1.6
            u, w = (cx * 0.8 + cz * 0.6) * 0.42 + wx, (cz * 0.8 - cx * 0.6) * 1.6 + wz
            f, am = 0.0, 0.5
            for k in range(6):
                f += am * vnoise(u, 20.5 + k, w); u *= 2.05; w *= 2.25; am *= 0.52
            m = vnoise(cx * 0.35 + 4, 33.5, cz * 0.35)
            out[j, i, 2] = max(0.0, min(1.0, (f - 0.42) * 2.6)) * max(0.0, min(1.0, (m - 0.30) * 2.4))
    return out


img = render(W, H, *SUN)
a = img[..., 3]
# bleed lighting outward so filtered edges never go dark
from scipy import ndimage as ndi
for c in (0, 1):
    v = img[..., c]
    acc, w = v * a, a.copy()
    for s in (3, 12, 48):
        b = ndi.gaussian_filter(v * a, s, mode=('nearest', 'wrap')); bw = ndi.gaussian_filter(a, s, mode=('nearest', 'wrap'))
        k = np.clip(1 - w, 0, 1); f = np.where(bw > 1e-4, b / np.maximum(bw, 1e-4), 0.8)
        acc += f * k * np.clip(bw * 30, 0, 1); w += k * np.clip(bw * 30, 0, 1)
    img[..., c] = acc / np.maximum(w, 1e-3)
print('coverage', a.mean(), 'light', img[..., 0][a > 0.5].min(), img[..., 0][a > 0.5].max(), img[..., 0][a > 0.5].mean())
Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA').save(f'{OUT}/clouds_l.png')
