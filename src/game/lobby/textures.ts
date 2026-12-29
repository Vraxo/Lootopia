import {
  makeCanvasTexture,
  radialGlowTexture as glowTexture,
} from '../../engine/render/canvasTexture';

/**
 * Procedural canvas textures for the lobby stage: lit building windows,
 * neon sign lettering, and the soft radial glow used under party pads.
 * Canvas/texture boilerplate lives in `engine/render/canvasTexture`.
 */
export function windowsTexture() {
  return makeCanvasTexture(
    256,
    512,
    (x) => {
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
    },
    { wrap: 'repeat' },
  );
}

export function neonTexture(text: string, color: string) {
  return makeCanvasTexture(
    1024,
    256,
    (x) => {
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
    },
    { anisotropy: 4 },
  );
}

export function radialGlowTexture() {
  return glowTexture(
    256,
    [
      [0, 'rgba(140,225,255,0.9)'],
      [0.45, 'rgba(90,190,255,0.35)'],
      [1, 'rgba(60,160,255,0)'],
    ],
    { innerRadius: 8 },
  );
}
