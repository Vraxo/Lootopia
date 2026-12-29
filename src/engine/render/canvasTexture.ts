import * as THREE from 'three';

/**
 * Procedural canvas textures: the create-canvas → draw → `CanvasTexture`
 * boilerplate that lobby windows, snow sprites, chest glow, cottage glass
 * and world labels each repeated with slightly different wrap/colour-space
 * settings. Drawing stays at the call site; sizing and texture state do not.
 */

export interface CanvasTextureOptions {
  /** Defaults to sRGB; pass `srgb: false` (or an explicit space) for data masks. */
  srgb?: boolean;
  colorSpace?: THREE.ColorSpace;
  wrap?: 'repeat' | 'clamp';
  anisotropy?: number;
}

/** A bare 2D canvas + context (offscreen drawing surfaces that are not textures). */
export function makeCanvas(
  width: number,
  height: number,
): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return [canvas, canvas.getContext('2d')!];
}

export function makeCanvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
  options: CanvasTextureOptions = {},
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const tex = new THREE.CanvasTexture(canvas);
  if (options.wrap === 'repeat') {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  } else if (options.wrap === 'clamp') {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  tex.colorSpace =
    options.colorSpace ?? (options.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace);
  if (options.anisotropy !== undefined) tex.anisotropy = options.anisotropy;
  return tex;
}

/** Centered radial gradient fill (soft sprites, glows, flakes). */
export function radialGlowTexture(
  size: number,
  stops: ReadonlyArray<readonly [number, string]>,
  options: CanvasTextureOptions & { innerRadius?: number } = {},
): THREE.CanvasTexture {
  return makeCanvasTexture(
    size,
    size,
    (ctx) => {
      const c = size / 2;
      const grad = ctx.createRadialGradient(c, c, options.innerRadius ?? 0, c, c, c);
      for (const [offset, color] of stops) grad.addColorStop(offset, color);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    },
    options,
  );
}
