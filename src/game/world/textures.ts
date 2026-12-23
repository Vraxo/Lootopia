import * as THREE from 'three';
import { createRng } from './terrainHeight';

function setupTexture(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1, isColor = true) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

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
