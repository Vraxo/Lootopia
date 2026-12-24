"""Shared image helpers for the world texture pipeline (tileable float32 images)."""
import numpy as np
from scipy import ndimage as ndi

rng = np.random.default_rng(20260)


def blur(a, s):
    """Gaussian blur with wrap-around so results stay tileable."""
    if a.ndim == 3:
        return np.stack([ndi.gaussian_filter(a[..., i], s, mode='wrap') for i in range(a.shape[2])], -1)
    return ndi.gaussian_filter(a, s, mode='wrap')


def lum(rgb):
    return rgb @ np.array([0.2126, 0.7152, 0.0722], np.float32)


def norm01(a, lo=1.0, hi=99.0):
    p, q = np.percentile(a, [lo, hi])
    return np.clip((a - p) / max(q - p, 1e-6), 0, 1).astype(np.float32)


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    if np.ndim(t) == 2 and np.ndim(b) != 2:
        t = t[..., None]
    return a * (1 - t) + b * t


def seamless(img):
    """Moisan periodic-plus-smooth decomposition: removes the border step without blurring."""
    out = np.empty_like(img)
    h, w = img.shape[:2]
    cy = np.cos(2 * np.pi * np.arange(h) / h)[:, None]
    cx = np.cos(2 * np.pi * np.arange(w) / w)[None, :]
    den = 2 * cx + 2 * cy - 4
    den[0, 0] = 1
    for c in range(img.shape[2]):
        u = img[..., c].astype(np.float64)
        v = np.zeros_like(u)
        v[0] += u[-1] - u[0]
        v[-1] += u[0] - u[-1]
        v[:, 0] += u[:, -1] - u[:, 0]
        v[:, -1] += u[:, 0] - u[:, -1]
        s = np.fft.fft2(v) / den
        s[0, 0] = 0
        out[..., c] = u - np.fft.ifft2(s).real
    return out


def noise(size, beta=1.8, lo=1, hi=None, stretch=(1.0, 1.0), seed=0):
    """Tileable spectral noise in [0,1]; `stretch`>1 elongates features along (x, y)."""
    r = np.random.default_rng(seed)
    f = np.fft.fft2(r.standard_normal((size, size)))
    ky = np.fft.fftfreq(size)[:, None] * size * stretch[1]
    kx = np.fft.fftfreq(size)[None, :] * size * stretch[0]
    k = np.hypot(kx, ky)
    amp = np.where(k > 0, np.maximum(k, 1e-6) ** (-beta), 0)
    amp *= 1 / (1 + (lo / np.maximum(k, 1e-6)) ** 4)
    if hi:
        amp *= np.exp(-((k / hi) ** 2))
    n = np.fft.ifft2(f * amp).real
    return norm01(n, 0.2, 99.8)


def normal_from_height(h, strength):
    """Multi-scale tangent-space normal (OpenGL, +Y up). `strength` is height-in-pixels."""
    out = np.zeros(h.shape + (2,), np.float32)
    for sig, w in ((0.6, 0.55), (1.6, 0.30), (4.0, 0.15)):
        b = blur(h, sig)
        gx = (np.roll(b, -1, 1) - np.roll(b, 1, 1)) * 0.5
        gy = (np.roll(b, -1, 0) - np.roll(b, 1, 0)) * 0.5
        k = strength * w * (1 + sig * 0.5)
        out[..., 0] -= gx * k
        out[..., 1] += gy * k
    n = np.concatenate([out, np.ones(h.shape + (1,), np.float32)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True)


def ao_from_height(h, amount=1.0):
    """Cavity occlusion: how far a texel sits below its multi-scale neighbourhood."""
    occ = np.zeros_like(h)
    for s, w in ((3, 0.45), (8, 0.35), (20, 0.2)):
        occ += np.clip(blur(h, s) - h, 0, 1) * w
    return np.clip(1 - occ * 3.2 * amount, 0.12, 1).astype(np.float32)


def height_from_luma(rgb, bands, gain=None):
    """Band-weighted height reconstruction from painted cavity shading."""
    l = lum(rgb)
    h = np.zeros_like(l)
    prev = l
    for sig, w in bands:
        b = blur(l, sig)
        h += (prev - b) * w
        prev = b
    return norm01(h, 0.5, 99.5)


def delight(rgb, sigma, amount):
    """Flatten low-frequency brightness so the tile reads evenly under real lighting."""
    l = lum(rgb)
    b = blur(l, sigma)
    k = (b.mean() / np.maximum(b, 1e-3)) ** amount
    return np.clip(rgb * k[..., None], 0, 1)


def regrade(rgb, target, sat=1.0, contrast=1.0):
    """Shift the tile's mean colour (sRGB 0-255) to `target` keeping its variation."""
    m = rgb.reshape(-1, 3).mean(0)
    d = (rgb - m) * contrast
    g = lum(d)[..., None]
    d = g + (d - g) * sat
    return np.clip(np.array(target) / 255.0 + d, 0, 1)
