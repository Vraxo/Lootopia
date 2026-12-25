/**
 * Ground-surface classification shared by footsteps and ambience.
 *
 * Reuses the same ecological masks the terrain, vegetation and materials read,
 * so a footstep lands on the surface the player is actually standing on:
 * snow crunches near Frosty Peaks, asphalt rings on the road, and grass
 * rustles in the meadow. Pure math, no assets, no allocation per call.
 */
import {
  poiYardFactor,
  roadDistance,
  ROAD_WIDTH,
  seaDistance,
  snowFactor,
  trailDistance,
} from '../game/world/terrainHeight';
import { woodlandFactor } from '../game/world/biomes';

export type Surface = 'grass' | 'dirt' | 'road' | 'wood' | 'metal' | 'snow' | 'wade';

/** Signed distance to open water: negative means the point is below the shoreline. */
function waterAt(x: number, z: number) {
  return seaDistance(x, z) < 1.4;
}

/**
 * Classify the ground under a point. Order matters: water, then snow, then the
 * built/trodden surfaces, then the natural ground beneath.
 */
export function surfaceAt(x: number, z: number): Surface {
  // Wade shelf at the coast and the frozen pond both read as water footing.
  if (waterAt(x, z)) return 'wade';
  if (snowFactor(x, z) > 0.55) return 'snow';
  // Asphalt road core.
  if (roadDistance(x, z) < ROAD_WIDTH * 0.42) return 'road';
  // Village courtyards and timber decks read as wood.
  if (poiYardFactor(x, z) > 0.55) return 'wood';
  // Trodden dirt trails cut through the meadow.
  if (trailDistance(x, z) < 1.9) return 'dirt';
  // Dense woodland floor is softer, littered leaf litter under the canopy.
  if (woodlandFactor(x, z) > 0.62) return 'dirt';
  return 'grass';
}

/**
 * Fraction of open, wind-exposed ground (0..1): meadows and clearings carry
 * more wind than a closed forest floor. Used to shape the ambient wind bed.
 */
export function exposureAt(x: number, z: number) {
  const open = 1 - woodlandFactor(x, z);
  const meadow = 1 - poiYardFactor(x, z);
  return Math.min(1, open * 0.7 + meadow * 0.3);
}
