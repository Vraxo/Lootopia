import * as THREE from 'three';
import { createRng } from '../terrainHeight';
import { setupTexture } from './common';

/** Stylized warm cedar/oak bark texture with vertical organic grooves. */
export function createBarkTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rng = createRng(6217);

  ctx.fillStyle = '#6f4b32';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 120; i++) {
    const x = rng() * size;
    const w = 3 + rng() * 10;
    ctx.fillStyle = rng() < 0.5 ? '#543723' : '#8a6042';
    ctx.globalAlpha = 0.35 + rng() * 0.3;
    ctx.fillRect(x, 0, w, size);
  }

  ctx.strokeStyle = '#3f2818';
  for (let i = 0; i < 45; i++) {
    let x = rng() * size;
    ctx.lineWidth = 1.5 + rng() * 2.5;
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    for (let y = 0; y <= size; y += 24) {
      x += (rng() - 0.5) * 6;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return setupTexture(c, 1, 2, true);
}

/** Sculpted stylized limestone/slate boulder texture with warm & cool painterly facets. */
export function createRockTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rng = createRng(2147);

  ctx.fillStyle = '#8b8a84';
  ctx.fillRect(0, 0, size, size);

  const tones = ['#737470', '#9e9c94', '#7e8180', '#a9a496', '#636667'];
  for (let i = 0; i < 240; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rx = 10 + rng() * 34;
    const ry = 6 + rng() * 18;
    ctx.fillStyle = tones[Math.floor(rng() * tones.length)];
    ctx.globalAlpha = 0.28 + rng() * 0.2;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, (rng() - 0.5) * 0.7, 0, Math.PI * 2);
    ctx.fill();
  }

  // Soft stratification cracks
  ctx.strokeStyle = 'rgba(48, 50, 52, 0.35)';
  ctx.lineWidth = 1.8;
  for (let i = 0; i < 24; i++) {
    let x = rng() * size;
    let y = rng() * size;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 4; s++) {
      x += 12 + rng() * 24;
      y += (rng() - 0.5) * 14;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return setupTexture(c, 1, 1, true);
}

/** Stylized wooden split-rail plank texture for roadside fences. */
export function createWoodTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rng = createRng(3311);

  ctx.fillStyle = '#8b6440';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 80; i++) {
    const y = rng() * size;
    ctx.fillStyle = rng() < 0.5 ? '#6e4c2e' : '#a47a50';
    ctx.globalAlpha = 0.32;
    ctx.fillRect(0, y, size, 2 + rng() * 6);
  }
  ctx.globalAlpha = 1;
  return setupTexture(c, 1, 1, true);
}

/**
 * Alpha-cutout painted leaf cluster texture for lush Fortnite-style trees & bushes.
 * Gaps between clusters let bright blue sky peek through naturally.
 */
export function createLeafClusterTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rng = createRng(4242);

  ctx.clearRect(0, 0, size, size);

  const drawLeaf = (
    cx: number,
    cy: number,
    len: number,
    wid: number,
    ang: number,
    fill: string,
    vein: string,
  ) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(0, -len * 0.5);
    ctx.bezierCurveTo(wid, -len * 0.18, wid * 0.85, len * 0.34, 0, len * 0.55);
    ctx.bezierCurveTo(-wid * 0.85, len * 0.34, -wid, -len * 0.18, 0, -len * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = vein;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -len * 0.38);
    ctx.lineTo(0, len * 0.42);
    ctx.stroke();
    ctx.restore();
  };

  // Neutral-bright stylized greens (tinted cleanly by vertex/instance colors per tree species!)
  const backPalette = ['#5e8f48', '#6a9c4d', '#548240'];
  const midPalette = ['#7eb553', '#8bc259', '#73a84a'];
  const topPalette = ['#a2d864', '#b4e46f', '#97cc5c'];

  // Inner backing leaves (forms solid core while keeping feathered outer silhouette)
  for (let i = 0; i < 34; i++) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * 76;
    const lx = 128 + Math.cos(a) * r;
    const ly = 128 + Math.sin(a) * r;
    const len = 46 + rng() * 32;
    const wid = len * (0.38 + rng() * 0.12);
    drawLeaf(lx, ly, len, wid, a + (rng() - 0.5) * 1.1, backPalette[i % 3], 'rgba(40,68,26,0.35)');
  }
  // Mid-layer bright overlapping leaves
  for (let i = 0; i < 30; i++) {
    const a = rng() * Math.PI * 2;
    const r = Math.sqrt(rng()) * 86;
    const lx = 128 + Math.cos(a) * r;
    const ly = 128 + Math.sin(a) * r;
    const len = 40 + rng() * 28;
    const wid = len * (0.36 + rng() * 0.12);
    drawLeaf(lx, ly, len, wid, a + (rng() - 0.5) * 1.2, midPalette[i % 3], 'rgba(60,96,34,0.32)');
  }
  // Highlighted tip leaves catching sky/sunlight around the outer crown
  for (let i = 0; i < 18; i++) {
    const a = rng() * Math.PI * 2;
    const r = 34 + rng() * 62;
    const lx = 128 + Math.cos(a) * r;
    const ly = 128 + Math.sin(a) * r;
    const len = 34 + rng() * 22;
    const wid = len * 0.36;
    drawLeaf(
      lx,
      ly,
      len,
      wid,
      a + (rng() - 0.5) * 0.9,
      topPalette[i % 3],
      'rgba(220,250,145,0.45)',
    );
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Pale white birch bark texture with horizontal dark lenticels (like Chapter 4 birches). */
export function createBirchBarkTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rng = createRng(7077);

  ctx.fillStyle = '#e7e2d6';
  ctx.fillRect(0, 0, size, size);

  // Soft vertical warm-beige shading variations
  for (let i = 0; i < 36; i++) {
    ctx.fillStyle = rng() < 0.5 ? '#d6cfc0' : '#f3efe6';
    ctx.globalAlpha = 0.45;
    ctx.fillRect(rng() * size, 0, 8 + rng() * 24, size);
  }

  // Crisp dark horizontal birch bark knots & lenticels
  ctx.globalAlpha = 0.85;
  for (let i = 0; i < 90; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const w = 10 + rng() * 34;
    const h = 2 + rng() * 5;
    ctx.fillStyle = rng() < 0.7 ? '#3b3530' : '#655c54';
    ctx.fillRect(x, y, w, h);
    if (rng() < 0.25) {
      ctx.fillStyle = '#26211e';
      ctx.beginPath();
      ctx.ellipse(x + w * 0.5, y + h * 0.5, 6 + rng() * 8, 4 + rng() * 4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  return setupTexture(c, 1, 2, true);
}

/** Tileable rock micro-relief normal map for sunlit weathered boulders. */
export function createRockNormalTexture(): THREE.CanvasTexture {
  const size = 256;
  const height = new Float32Array(size * size);
  const rng = createRng(5521);
  for (let i = 0; i < 160; i++) {
    const cx = rng() * size;
    const cy = rng() * size;
    const r = 10 + rng() * 28;
    const val = (rng() - 0.3) * 0.5;
    const r2 = r * r;
    for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) {
      for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
        const d2 = dx * dx + dy * dy;
        if (d2 >= r2) continue;
        const px = (Math.round(cx) + dx + size * 2) & (size - 1);
        const py = (Math.round(cy) + dy + size * 2) & (size - 1);
        const falloff = 1 - d2 / r2;
        height[py * size + px] += val * falloff * falloff;
      }
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const strength = 2.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = height[y * size + ((x - 1 + size) & (size - 1))];
      const hR = height[y * size + ((x + 1) & (size - 1))];
      const hU = height[((y - 1 + size) & (size - 1)) * size + x];
      const hD = height[((y + 1) & (size - 1)) * size + x];
      const dx = (hL - hR) * strength;
      const dy = (hU - hD) * strength;
      const invLen = 1 / Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      img.data[i] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      img.data[i + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      img.data[i + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return setupTexture(canvas, 1, 1, false);
}
