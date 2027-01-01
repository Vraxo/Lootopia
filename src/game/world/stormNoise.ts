import * as THREE from 'three';
import { byte01 } from '../../engine/core/math';
import { createRng } from './terrainHeight';

const NOISE_SIZE = 256;

/**
 * Tileable storm-cloud texture: billow density, relief lighting, wind streaks
 * and a slow large-scale mass, generated once into a DataTexture.
 */

/**
 * Tileable storm clouds: billow density, the same billows lit as relief from above, soft
 * wind-drawn streaks and a slow large-scale mass.
 */
export function createStormNoise() {
  const rng = createRng(90417);
  const lattice = new Float32Array(64 * 64).map(() => rng());
  const wrap = (v: number, period: number) => ((v % period) + period) % period;
  const cell = (i: number, j: number, px: number, py: number, salt: number) =>
    lattice[((wrap(j, py) * 7 + salt * 13) % 64) * 64 + ((wrap(i, px) + salt * 29) % 64)];
  const noise = (x: number, y: number, px: number, py: number, salt: number) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const top = cell(ix, iy, px, py, salt) * (1 - ux) + cell(ix + 1, iy, px, py, salt) * ux;
    const bottom =
      cell(ix, iy + 1, px, py, salt) * (1 - ux) + cell(ix + 1, iy + 1, px, py, salt) * ux;
    return top * (1 - uy) + bottom * uy;
  };
  const fbm = (u: number, v: number, px: number, py: number, octaves: number, salt: number) => {
    let sum = 0;
    let amp = 0.5;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      const k = 1 << o;
      sum += amp * noise(u * px * k, v * py * k, px * k, py * k, salt + o);
      norm += amp;
      amp *= 0.52;
    }
    return sum / norm;
  };
  /** Rounded bumps with creases between them: one jittered dome per cell. */
  const puffs = (u: number, v: number, period: number, salt: number) => {
    const x = u * period;
    const y = v * period;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    let best = 2;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const dx = ix + i + cell(ix + i, iy + j, period, period, salt) - x;
        const dy = iy + j + cell(ix + i, iy + j, period, period, salt + 5) - y;
        best = Math.min(best, dx * dx + dy * dy);
      }
    }
    return 1 - Math.min(1, best);
  };

  const N = NOISE_SIZE;
  const density = new Float32Array(N * N);
  const warped = new Float32Array(N * N * 2);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = x / N;
      const v = y / N;
      // Warping the domain by its own noise is what curls the billows over
      const wu = u + (fbm(u, v, 4, 4, 2, 3) - 0.5) * 0.12;
      const wv = v + (fbm(u, v, 4, 4, 2, 11) - 0.5) * 0.12;
      const at = y * N + x;
      warped[at * 2] = wu;
      warped[at * 2 + 1] = wv;
      const heap =
        puffs(wu, wv, 4, 2) * 0.56 + puffs(wu, wv, 9, 9) * 0.31 + puffs(wu, wv, 18, 17) * 0.13;
      density[at] = heap * 0.76 + fbm(wu, wv, 2, 3, 3, 21) * 0.5;
    }
  }
  const data = new Uint8Array(N * N * 4);
  const byte = byte01;
  const sample = (x: number, y: number) => density[wrap(y, N) * N + wrap(x, N)];
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const at = y * N + x;
      // Slope at two sizes: whole billows, and the lumps on them
      const dx =
        (sample(x + 9, y) - sample(x - 9, y)) * 1.5 + (sample(x + 3, y) - sample(x - 3, y)) * 1.3;
      const dy =
        (sample(x, y + 9) - sample(x, y - 9)) * 1.5 + (sample(x, y + 3) - sample(x, y - 3)) * 1.3;
      const relief = (0.36 - dx * 0.42 - dy * 0.95) / Math.hypot(dx, dy, 0.8);
      let around = 0;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        around += sample(x + Math.round(Math.cos(a) * 12), y + Math.round(Math.sin(a) * 12)) / 8;
      }
      const crease = Math.max(0, around - density[at]) * 1.5;
      const u = warped[at * 2];
      const v = warped[at * 2 + 1];
      const streak = fbm(u, v, 2, 9, 3, 31);
      data[at * 4] = byte((density[at] - 0.46) * 1.45);
      data[at * 4 + 1] = byte(0.1 + relief * 0.82 - crease);
      data[at * 4 + 2] = byte((streak - 0.42) * 2.9);
      data[at * 4 + 3] = byte((fbm(u, v, 2, 3, 3, 51) - 0.2) * 1.7);
    }
  }
  const texture = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
