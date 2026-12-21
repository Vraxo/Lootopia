import * as THREE from 'three';

/**
 * Procedural canvas textures for the lobby stage: lit building windows,
 * neon sign lettering, and the soft radial glow used under party pads.
 */
export function windowsTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const x = c.getContext('2d')!;
  x.fillStyle = '#0c1120';
  x.fillRect(0, 0, 256, 512);
  const lit = ['#ffd9a0', '#a8dcff', '#fff1cf', '#7fe0ff', '#ffb3d9'];
  for (let row = 0; row < 16; row++) {
    for (let col = 0; col < 8; col++) {
      const px = 10 + col * 31;
      const py = 12 + row * 31;
      if (Math.random() < 0.55) {
        x.globalAlpha = 0.35 + Math.random() * 0.65;
        x.fillStyle = lit[Math.floor(Math.random() * lit.length)];
      } else {
        x.globalAlpha = 1;
        x.fillStyle = '#141b2e';
      }
      x.fillRect(px, py, 19, 22);
    }
  }
  x.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function neonTexture(text: string, color: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const x = c.getContext('2d')!;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = '900 128px "Barlow Condensed", Arial, sans-serif';
  x.shadowColor = color;
  x.shadowBlur = 42;
  x.strokeStyle = color;
  x.lineWidth = 7;
  for (let i = 0; i < 3; i++) x.strokeText(text, 512, 134);
  x.shadowBlur = 16;
  x.strokeStyle = '#ffffff';
  x.lineWidth = 2.2;
  x.strokeText(text, 512, 134);
  x.shadowBlur = 28;
  x.globalAlpha = 0.16;
  x.fillStyle = color;
  x.fillText(text, 512, 134);
  x.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function radialGlowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const x = c.getContext('2d')!;
  const grad = x.createRadialGradient(128, 128, 8, 128, 128, 128);
  grad.addColorStop(0, 'rgba(140,225,255,0.9)');
  grad.addColorStop(0.45, 'rgba(90,190,255,0.35)');
  grad.addColorStop(1, 'rgba(60,160,255,0)');
  x.fillStyle = grad;
  x.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
