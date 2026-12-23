import * as THREE from 'three';
import { createRng } from '../terrainHeight';
import { setupTexture } from './common';

/**
 * Painterly Chapter 4 grass albedo texture with lush emerald blades,
 * sunlit lime strokes, soft clover flecks, and subtle earthy recesses.
 * Tileable by wrapping drawn strokes across edges.
 */
export function createGrassAlbedoTexture(): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rng = createRng(4011);

  ctx.fillStyle = '#477e2c';
  ctx.fillRect(0, 0, size, size);

  // Soft painterly background blotches (wrapped for seamless tiling)
  const blotches = ['#3c6f25', '#528e34', '#336020', '#639e3b', '#4d7a2d', '#5c7232'];
  for (let i = 0; i < 180; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 18 + rng() * 54;
    ctx.fillStyle = blotches[Math.floor(rng() * blotches.length)];
    ctx.globalAlpha = 0.24 + rng() * 0.22;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (x + ox + r < 0 || x + ox - r > size || y + oy + r < 0 || y + oy - r > size) continue;
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Dense painted grass blade strokes with subtle golden-olive warmth
  const blades = ['#27551a', '#356c23', '#4b862e', '#629e38', '#78af42', '#224a16', '#8a9c46'];
  ctx.lineCap = 'round';
  for (let i = 0; i < 3600; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = 7 + rng() * 14;
    const lean = (rng() - 0.5) * 9;
    const w = 1.6 + rng() * 2.2;
    ctx.strokeStyle = blades[Math.floor(rng() * blades.length)];
    ctx.globalAlpha = 0.42 + rng() * 0.42;
    ctx.lineWidth = w;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (x + ox + 16 < 0 || x + ox - 16 > size || y + oy + 16 < 0 || y + oy - 16 > size)
          continue;
        ctx.beginPath();
        ctx.moveTo(x + ox, y + oy);
        ctx.quadraticCurveTo(
          x + ox + lean * 0.45,
          y + oy - len * 0.55,
          x + ox + lean,
          y + oy - len,
        );
        ctx.stroke();
      }
    }
  }

  // Subtle tiny wildflowers / bright clover hints woven into the turf
  ctx.globalAlpha = 0.5;
  for (let i = 0; i < 120; i++) {
    const x = rng() * size;
    const y = rng() * size;
    ctx.fillStyle = rng() < 0.72 ? '#a9e35a' : '#eef7be';
    ctx.beginPath();
    ctx.arc(x, y, 1.1 + rng() * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  return setupTexture(c, 1, 1, true);
}

/**
 * Tileable tangent-space normal map derived from a stylized turf height field
 * so sunlit rolling hills pick up crisp painted micro-relief.
 */
export function createGrassNormalTexture(): THREE.CanvasTexture {
  const size = 256;
  const height = new Float32Array(size * size);
  const rng = createRng(9931);

  for (let i = 0; i < 1400; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const len = 5 + rng() * 10;
    const lean = (rng() - 0.5) * 6;
    const val = 0.35 + rng() * 0.65;
    for (let s = 0; s <= 6; s++) {
      const t = s / 6;
      const px = Math.round(x + lean * t) & (size - 1);
      const py = Math.round(y - len * t) & (size - 1);
      const idx = py * size + px;
      height[idx] = Math.min(1, height[idx] + val * 0.45 * (1 - t * 0.35));
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const strength = 2.6;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const hL = height[y * size + ((x - 1 + size) & (size - 1))];
      const hR = height[y * size + ((x + 1) & (size - 1))];
      const hU = height[((y - 1 + size) & (size - 1)) * size + x];
      const hD = height[((y + 1) & (size - 1)) * size + x];
      const dx = (hL - hR) * strength;
      const dy = (hU - hD) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);
      const i = (y * size + x) * 4;
      img.data[i] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
      img.data[i + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      img.data[i + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return setupTexture(canvas, 1, 1, false);
}

/** Warm golden-brown packed soil & pebble dirt texture for trails and shoulders. */
export function createDirtAlbedoTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rng = createRng(7331);

  ctx.fillStyle = '#a48155';
  ctx.fillRect(0, 0, size, size);

  const patches = ['#8e6d45', '#b89464', '#9a784e', '#c6a270', '#7e5f3b'];
  for (let i = 0; i < 200; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 8 + rng() * 28;
    ctx.fillStyle = patches[Math.floor(rng() * patches.length)];
    ctx.globalAlpha = 0.25;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        if (x + ox + r < 0 || x + ox - r > size || y + oy + r < 0 || y + oy - r > size) continue;
        ctx.beginPath();
        ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Stylized small pebbles
  for (let i = 0; i < 320; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const rx = 1.4 + rng() * 3.8;
    const ry = 1.0 + rng() * 2.5;
    ctx.fillStyle = rng() < 0.5 ? '#c7b293' : '#73583a';
    ctx.globalAlpha = 0.45 + rng() * 0.35;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  return setupTexture(c, 1, 1, true);
}

/**
 * Stylized Fortnite Chapter 4 asphalt road texture:
 * U runs across the road width (dirt shoulder -> crisp edge -> dark slate asphalt -> dashed yellow center line).
 * V runs continuously along the road length.
 */
export function createRoadTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const rng = createRng(5501);

  // Outer dirt/gravel shoulders blending softly into grass
  ctx.clearRect(0, 0, w, h);
  const shoulderGrad = ctx.createLinearGradient(0, 0, w, 0);
  shoulderGrad.addColorStop(0.0, 'rgba(132, 106, 68, 0.0)');
  shoulderGrad.addColorStop(0.08, 'rgba(148, 118, 76, 0.92)');
  shoulderGrad.addColorStop(0.14, 'rgba(166, 134, 86, 1.0)');
  shoulderGrad.addColorStop(0.18, '#3f454d');
  shoulderGrad.addColorStop(0.82, '#3f454d');
  shoulderGrad.addColorStop(0.86, 'rgba(166, 134, 86, 1.0)');
  shoulderGrad.addColorStop(0.92, 'rgba(148, 118, 76, 0.92)');
  shoulderGrad.addColorStop(1.0, 'rgba(132, 106, 68, 0.0)');
  ctx.fillStyle = shoulderGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle worn tire track bands
  ctx.fillStyle = 'rgba(28, 32, 38, 0.28)';
  ctx.fillRect(w * 0.27, 0, w * 0.14, h);
  ctx.fillRect(w * 0.59, 0, w * 0.14, h);

  // Stylized asphalt grain speckles
  for (let i = 0; i < 4500; i++) {
    const x = w * (0.14 + rng() * 0.72);
    const y = rng() * h;
    const isAsphalt = x > w * 0.175 && x < w * 0.825;
    ctx.fillStyle = isAsphalt
      ? rng() < 0.5
        ? 'rgba(255,255,255,0.06)'
        : 'rgba(15,18,22,0.16)'
      : rng() < 0.5
        ? 'rgba(218,188,136,0.22)'
        : 'rgba(90,68,42,0.25)';
    ctx.fillRect(x, y, 2 + rng() * 2, 2 + rng() * 2);
  }

  // Soft painterly cracks/seams
  ctx.strokeStyle = 'rgba(24, 28, 33, 0.35)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 10; i++) {
    let cx = w * (0.24 + rng() * 0.52);
    let cy = rng() * h;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let s = 0; s < 5; s++) {
      cx += (rng() - 0.5) * 18;
      cy += 8 + rng() * 16;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }

  // Crisp slightly-weathered white edge stripes
  ctx.fillStyle = 'rgba(242, 238, 224, 0.82)';
  ctx.fillRect(w * 0.195, 0, w * 0.018, h);
  ctx.fillRect(w * 0.787, 0, w * 0.018, h);

  // Iconic bright warm golden-yellow dashed center line
  ctx.fillStyle = 'rgba(247, 198, 52, 0.92)';
  const dashCount = 4;
  const dashStep = h / dashCount;
  for (let i = 0; i < dashCount; i++) {
    ctx.fillRect(w * 0.487, i * dashStep + 22, w * 0.026, dashStep * 0.52);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Smooth feathered radial dirt trail texture (U across width, V along trail). */
export function createTrailTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const rng = createRng(8123);

  ctx.clearRect(0, 0, w, h);
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0.0, 'rgba(170,136,88,0.0)');
  grad.addColorStop(0.2, 'rgba(178,144,92,0.75)');
  grad.addColorStop(0.36, 'rgba(196,162,106,0.96)');
  grad.addColorStop(0.64, 'rgba(196,162,106,0.96)');
  grad.addColorStop(0.8, 'rgba(178,144,92,0.75)');
  grad.addColorStop(1.0, 'rgba(170,136,88,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 420; i++) {
    const x = w * (0.14 + rng() * 0.72);
    const y = rng() * h;
    const edgeFade = Math.sin(Math.min(1, Math.max(0, x / w)) * Math.PI);
    ctx.fillStyle = rng() < 0.5 ? '#d8b77e' : '#8d6c43';
    ctx.globalAlpha = 0.45 * edgeFade;
    ctx.beginPath();
    ctx.ellipse(x, y, 2 + rng() * 4, 1.5 + rng() * 3, rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
