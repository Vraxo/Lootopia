import * as THREE from 'three';
import { createRng } from '../terrainHeight';
import { setupTexture } from './common';

/** Soft stylized snow texture with cool periwinkle wind ripples and subtle frost sparkles. */
export function createSnowTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rng = createRng(1337);

  ctx.fillStyle = '#e5f0fb';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 180; i++) {
    const x = rng() * size;
    const y = rng() * size;
    ctx.fillStyle = rng() < 0.5 ? '#ffffff' : rng() < 0.8 ? '#c3dbf4' : '#b2cce9';
    ctx.globalAlpha = 0.24 + rng() * 0.14;
    const rx = 20 + rng() * 48;
    const ry = 6 + rng() * 14;
    const ang = (rng() - 0.5) * 0.35;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (x + ox + rx < 0 || x + ox - rx > size || y + oy + rx < 0 || y + oy - rx > size)
          continue;
        ctx.beginPath();
        ctx.ellipse(x + ox, y + oy, rx, ry, ang, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  // Tiny icy crystalline glint flecks
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 240; i++) {
    ctx.globalAlpha = 0.45 + rng() * 0.5;
    ctx.fillRect(rng() * size, rng() * size, 1.5, 1.5);
  }
  ctx.globalAlpha = 1;
  return setupTexture(c, 2, 2, true);
}

/** Tileable wind-swept snowdrift ripple normal map for soft sculptural relief. */
export function createSnowNormalTexture(): THREE.CanvasTexture {
  const size = 256;
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const wave =
        Math.sin(u * 2 + Math.sin(v * 2) * 0.9) * 0.4 +
        Math.sin(v * 3 + u * 1) * 0.25 +
        Math.cos((u - v) * 4) * 0.15;
      height[y * size + x] = wave * 0.5 + 0.5;
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const strength = 2.4;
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
  return setupTexture(canvas, 2, 2, false);
}

/** Soft glowing circular snowflake sprite (eliminates harsh square point pixels). */
export function createSnowflakeTexture(): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  grad.addColorStop(0.32, 'rgba(236,247,255,0.9)');
  grad.addColorStop(0.68, 'rgba(198,228,255,0.32)');
  grad.addColorStop(1.0, 'rgba(180,220,255,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Stylized cracked translucent glacial ice texture for frozen ponds & ice monoliths. */
export function createFrozenIceTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rng = createRng(6061);

  const grad = ctx.createRadialGradient(128, 128, 16, 128, 128, 132);
  grad.addColorStop(0.0, '#4ea6e8');
  grad.addColorStop(0.62, '#6ec2f5');
  grad.addColorStop(0.88, '#bfe7fc');
  grad.addColorStop(1.0, '#eaf5fd');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Soft swirling subsurface frost clouds
  for (let i = 0; i < 65; i++) {
    ctx.fillStyle = rng() < 0.55 ? 'rgba(255,255,255,0.22)' : 'rgba(24,104,188,0.18)';
    ctx.beginPath();
    ctx.ellipse(
      rng() * size,
      rng() * size,
      14 + rng() * 34,
      8 + rng() * 20,
      rng() * Math.PI,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }

  // Crisp bright internal ice fractures
  ctx.strokeStyle = 'rgba(240,250,255,0.72)';
  ctx.lineWidth = 1.6;
  for (let i = 0; i < 18; i++) {
    let x = rng() * size;
    let y = rng() * size;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 4; s++) {
      x += (rng() - 0.5) * 48;
      y += (rng() - 0.5) * 48;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return setupTexture(c, 1, 1, true);
}

/** Stylized horizontal timber log-cabin siding texture with chinking seams. */
export function createLogCabinTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rng = createRng(9941);

  const logs = 8;
  const h = size / logs;
  for (let i = 0; i < logs; i++) {
    const y = i * h;
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0.0, '#3a2416');
    g.addColorStop(0.12, '#69442a');
    g.addColorStop(0.45, i % 2 === 0 ? '#91613b' : '#855835');
    g.addColorStop(0.84, '#603d24');
    g.addColorStop(1.0, '#2c1b10');
    ctx.fillStyle = g;
    ctx.fillRect(0, y, size, h);
    // Subtle grain streaks
    ctx.fillStyle = 'rgba(42,24,12,0.22)';
    for (let s = 0; s < 10; s++) {
      ctx.fillRect(rng() * size, y + 6 + rng() * (h - 12), 20 + rng() * 48, 2);
    }
  }
  return setupTexture(c, 1, 1, true);
}
