import * as THREE from 'three';
import { createRng } from '../terrainHeight';

/** Soft round flake sprite. */
export function createSnowflakeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  grad.addColorStop(0.32, 'rgba(236,247,255,0.9)');
  grad.addColorStop(0.68, 'rgba(198,228,255,0.32)');
  grad.addColorStop(1.0, 'rgba(180,220,255,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Billowing chimney smoke sprite built from overlapping soft puffs. */
export function createSmokeTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rng = createRng(4141);
  for (let i = 0; i < 26; i++) {
    const a = rng() * Math.PI * 2;
    const d = Math.sqrt(rng()) * 30;
    const x = 64 + Math.cos(a) * d;
    const y = 64 + Math.sin(a) * d;
    const r = 14 + rng() * 18;
    const g = ctx.createRadialGradient(x, y - r * 0.2, 1, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.20)');
    g.addColorStop(1, 'rgba(214,224,238,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Lake ice: depth gradient, clouded lenses, branching fractures and trapped bubbles. */
export function createIceTexture(): THREE.CanvasTexture {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rng = createRng(6061);
  const depth = ctx.createRadialGradient(480, 520, 40, 512, 512, 520);
  depth.addColorStop(0, '#1f5f8c');
  depth.addColorStop(0.5, '#3f8bb4');
  depth.addColorStop(0.82, '#8fc3da');
  depth.addColorStop(1, '#dcecf4');
  ctx.fillStyle = depth;
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 260; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = 18 + rng() * 80;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const white = rng() < 0.5;
    g.addColorStop(0, white ? 'rgba(226,242,250,0.16)' : 'rgba(12,58,96,0.14)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const crack = (x: number, y: number, a: number, length: number, width: number) => {
    const points: Array<[number, number]> = [[x, y]];
    for (let d = 0; d < length; d += 14) {
      a += (rng() - 0.5) * 0.42;
      x += Math.cos(a) * 14;
      y += Math.sin(a) * 14;
      points.push([x, y]);
      if (width > 0.9 && rng() < 0.1)
        crack(x, y, a + (rng() < 0.5 ? 1 : -1) * (0.5 + rng() * 0.7), length * 0.36, width * 0.55);
    }
    for (const [w, alpha] of [
      [width * 7, 0.07],
      [width * 2.6, 0.22],
      [width, 0.8],
    ]) {
      ctx.strokeStyle = `rgba(238,249,255,${alpha})`;
      ctx.lineWidth = w;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      points.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.stroke();
    }
  };
  for (let i = 0; i < 15; i++)
    crack(rng() * size, rng() * size, rng() * 6.28, 260 + rng() * 460, 1.1 + rng() * 1.5);
  for (let i = 0; i < 420; i++) {
    ctx.fillStyle = `rgba(240,250,255,${0.12 + rng() * 0.3})`;
    ctx.beginPath();
    ctx.arc(rng() * size, rng() * size, 0.8 + rng() * 3, 0, 7);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
