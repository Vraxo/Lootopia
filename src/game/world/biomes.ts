import { clamp01 } from '../../engine/core/math';
import { fbm2D, meadowGrassFactor, POI_CENTERS, seaDistance, smoothstep } from './terrainHeight';

/**
 * Shared ecology masks. Terrain splatting, tree groves, understory and flower drifts all
 * read these, so forest floor always lies under trees and meadows stay open.
 */

/** Woodland density (0..1): organic groves with open glades between them. */
export function woodlandFactor(x: number, z: number) {
  const r = Math.hypot(x, z);
  const n = fbm2D(x * 0.031 + 21.4, z * 0.031 - 8.6, 3);
  let grove = smoothstep(0.47, 0.64, n);
  // Pinewatch is a forest village; its surroundings are always wooded.
  const [wx, wz] = POI_CENTERS[2];
  grove = Math.max(grove, 1 - smoothstep(15, 27, Math.hypot(x - wx, z - wz)));
  // Spawn keeps its open vista.
  grove *= smoothstep(13, 24, r);
  if (r > 84) grove *= smoothstep(6, -8, seaDistance(x, z));
  return grove;
}

/** Fraction of conifers in a grove: they take over the cooler north-east and high ground. */
export function coniferFactor(x: number, z: number) {
  const n = fbm2D(x * 0.018 - 14.2, z * 0.018 + 6.9, 2);
  const cold = smoothstep(-10, -46, z) * 0.55 + smoothstep(30, 70, x) * 0.25;
  return clamp01(smoothstep(0.42, 0.62, n) * 0.8 + cold);
}

/** Tall-grass drifts and seeding stalks along glade edges (0..1). */
export function tallGrassFactor(x: number, z: number) {
  const n = fbm2D(x * 0.062 - 3.3, z * 0.062 + 27.1, 3);
  return smoothstep(0.5, 0.7, n) * meadowGrassFactor(x, z);
}
