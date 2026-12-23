import * as THREE from 'three';
import {
  buildGrassClipmap,
  buildLeafyBushes,
  buildTrailPebbles,
  buildWildflowerLayers,
} from './foliage/foliageLayers';
import { createRng } from './terrainHeight';

export interface FoliageSystem {
  update: (elapsed: number, playerPos: THREE.Vector3 | null) => void;
}

/**
 * Builds:
 *  - Dense shadow-receiving GPU grass clipmap (~76,800 slender blades following the player)
 *  - Shadow-receiving buttercup yellow & lavender wildflower drifts
 *  - Alpha-cutout leaf-card shrubs with outward spherical normals
 *  - Scattered 3D sandstone pebbles along dirt trails and road shoulders
 */
export function buildFoliage(group: THREE.Group): FoliageSystem {
  const rng = createRng(202604);
  const uniforms = {
    uTime: { value: 0 },
    uPlayerPos: { value: new THREE.Vector3(0, -100, 0) },
    uCenterXZ: { value: new THREE.Vector2(0, 0) },
  };
  const dummy = new THREE.Object3D();
  const cTmp = new THREE.Color();

  buildGrassClipmap(group, rng, uniforms);
  buildWildflowerLayers(group, rng, uniforms, dummy, cTmp);
  buildLeafyBushes(group, rng, dummy, cTmp);
  buildTrailPebbles(group, rng, dummy, cTmp);

  return {
    update(elapsed: number, playerPos: THREE.Vector3 | null) {
      uniforms.uTime.value = elapsed;
      if (playerPos) {
        uniforms.uPlayerPos.value.copy(playerPos);
        uniforms.uCenterXZ.value.set(playerPos.x, playerPos.z);
      }
    },
  };
}
